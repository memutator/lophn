import type { CoordinatorRun } from "../../protocol/coordinator/mod.ts";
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
): CoordinatorRun[] {
  const rows =
    workflowId === undefined
      ? sql.all(
          `SELECT ${COLUMNS} FROM coordinator_runs WHERE project = ?
           ORDER BY started_at DESC, session DESC LIMIT ?`,
          [project, RUNS_LIST_MAX],
        )
      : sql.all(
          `SELECT ${COLUMNS} FROM coordinator_runs WHERE project = ? AND workflow_id = ?
           ORDER BY started_at DESC, session DESC LIMIT ?`,
          [project, workflowId, RUNS_LIST_MAX],
        );
  return rows.map(runOf);
}
