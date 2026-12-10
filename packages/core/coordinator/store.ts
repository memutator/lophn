import type {
  CoordinatorRun,
  ListedCoordinatorRun,
} from "../../protocol/coordinator/mod.ts";
import type { Sql } from "../../protocol/server/mod.ts";

const COLUMNS = "session, project, workflow_id, workflow, inputs, started_at";

function runOf(row: Record<string, unknown>): CoordinatorRun {
  return {
    session: String(row["session"]) as CoordinatorRun["session"],
    project: String(row["project"]) as CoordinatorRun["project"],
    workflow_id: String(row["workflow_id"]) as CoordinatorRun["workflow_id"],
    workflow: String(row["workflow"]),
    inputs: JSON.parse(String(row["inputs"])) as CoordinatorRun["inputs"],
    started_at: String(row["started_at"]),
  };
}

export function insertRun(sql: Pick<Sql, "run">, run: CoordinatorRun): void {
  sql.run(
    `INSERT INTO coordinator_runs (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      run.session,
      run.project,
      run.workflow_id,
      run.workflow,
      JSON.stringify(run.inputs),
      run.started_at,
    ],
  );
}

export function loadRun(
  sql: Pick<Sql, "get">,
  session: string,
): CoordinatorRun | null {
  const row = sql.get(
    `SELECT ${COLUMNS} FROM coordinator_runs WHERE session = ?`,
    [session],
  );
  return row === undefined ? null : runOf(row);
}

export const RUNS_LIST_MAX = 200;

export function listRuns(
  sql: Pick<Sql, "all">,
  project: string,
  workflowId?: string,
): ListedCoordinatorRun[] {
  const filter = workflowId === undefined ? "" : "AND r.workflow_id = ?";
  const rows = sql.all(
    `SELECT r.*, s.harness AS tab_harness, s.lifecycle AS tab_lifecycle
       FROM coordinator_runs r LEFT JOIN sessions s ON s.id = r.session AND s.in_tab = 1
      WHERE r.project = ? ${filter}
      ORDER BY r.started_at DESC, r.session DESC LIMIT ?`,
    workflowId === undefined
      ? [project, RUNS_LIST_MAX]
      : [project, workflowId, RUNS_LIST_MAX],
  );
  return rows.map((row) => ({
    ...runOf(row),
    ...(typeof row["tab_harness"] !== "string"
      ? {}
      : {
          coding_tab: {
            harness: row["tab_harness"] as NonNullable<
              ListedCoordinatorRun["coding_tab"]
            >["harness"],
            open: row["tab_lifecycle"] === "open",
          },
        }),
  }));
}
