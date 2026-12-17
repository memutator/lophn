import {
  type CoordinatorActivity,
  type CoordinatorRun,
  type ListedCoordinatorRun,
  workflowRunDeskKey,
} from "../../protocol/coordinator/mod.ts";
import type { Sql } from "../../protocol/server/mod.ts";

const COLUMNS =
  "session, project, workflow_id, workflow, inputs, agent_runtimes, start_options, started_at";

function runOf(row: Record<string, unknown>): CoordinatorRun {
  const runtimes = JSON.parse(String(row["agent_runtimes"])) as NonNullable<
    CoordinatorRun["agent_runtimes"]
  >;
  return {
    session: String(row["session"]) as CoordinatorRun["session"],
    project: String(row["project"]) as CoordinatorRun["project"],
    workflow_id: String(row["workflow_id"]) as CoordinatorRun["workflow_id"],
    workflow: String(row["workflow"]),
    inputs: JSON.parse(String(row["inputs"])) as CoordinatorRun["inputs"],
    ...(Object.keys(runtimes).length === 0 ? {} : { agent_runtimes: runtimes }),
    ...(typeof row["start_options"] === "string"
      ? { start_options: JSON.parse(row["start_options"]) }
      : {}),
    started_at: String(row["started_at"]),
  };
}

export function insertRun(sql: Pick<Sql, "run">, run: CoordinatorRun): void {
  sql.run(
    `INSERT INTO coordinator_runs (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      run.session,
      run.project,
      run.workflow_id,
      run.workflow,
      JSON.stringify(run.inputs),
      JSON.stringify(run.agent_runtimes ?? {}),
      run.start_options === undefined
        ? null
        : JSON.stringify(run.start_options),
      run.started_at,
    ],
  );
}

const ANCESTORS = `WITH RECURSIVE ancestors(id) AS (
  SELECT ? UNION
  SELECT s.spawned_by FROM ancestors JOIN sessions s ON s.id = ancestors.id
   WHERE s.spawned_by IS NOT NULL
)`;

// 다른 project의 background 작업도 run에 속하지만, 그 project에 workflow desk를 만들지는 않는다.
export function runOrigin(sql: Pick<Sql, "get">, session: string) {
  const row = sql.get(
    `${ANCESTORS}
     SELECT r.session AS run_session, r.workflow_id, r.project = s.project AS same_project FROM ancestors
       JOIN coordinator_runs r ON r.session = ancestors.id
       JOIN sessions s ON s.id = ? LIMIT 1`,
    [session, session],
  );
  if (!row) return undefined;
  const run = row["run_session"] as CoordinatorRun["session"];
  const workflow = row["workflow_id"] as CoordinatorRun["workflow_id"];
  return {
    run,
    workflow,
    desk:
      Number(row["same_project"]) === 1
        ? workflowRunDeskKey(workflow, run)
        : undefined,
  };
}

export function runHarnessChoice(
  sql: Pick<Sql, "get">,
  parent: string,
  project: string,
  agent: string,
): string | undefined {
  const row = sql.get(
    `${ANCESTORS}
     SELECT choice.value AS runtime FROM ancestors
       JOIN coordinator_runs r ON r.session = ancestors.id
       JOIN json_each(r.agent_runtimes) choice ON choice.key = ?
      WHERE r.project = ? LIMIT 1`,
    [parent, agent, project],
  );
  const runtime = row?.["runtime"];
  return typeof runtime === "string" ? runtime : undefined;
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
  session?: string,
): ListedCoordinatorRun[] {
  const filter = [
    workflowId === undefined ? "" : "AND r.workflow_id = ?",
    session === undefined ? "" : "AND r.session = ?",
  ].join(" ");
  const rows = sql.all(
    `SELECT r.*, s.harness AS tab_harness, s.lifecycle AS tab_lifecycle
       FROM coordinator_runs r LEFT JOIN sessions s ON s.id = r.session AND s.in_tab = 1
      WHERE r.project = ? ${filter}
      ORDER BY r.started_at DESC, r.session DESC LIMIT ?`,
    [
      project,
      ...(workflowId ? [workflowId] : []),
      ...(session ? [session] : []),
      RUNS_LIST_MAX,
    ],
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

export function runActivity(
  sql: Pick<Sql, "all">,
  session: string,
  answer: (session: string) => string | null,
): CoordinatorActivity[] {
  const rows = sql.all(
    `WITH RECURSIVE team(id) AS (
       SELECT ? UNION
       SELECT s.id FROM sessions s JOIN team ON s.spawned_by = team.id
     )
     SELECT s.id, s.agent, s.title, s.lifecycle, s.harness, s.in_tab, s.harness_launch,
            json_extract(s.last_turn, '$.outcome') AS outcome
       FROM team JOIN sessions s ON s.id = team.id
      ORDER BY s.created_seq`,
    [session],
  );
  return rows.map((row) => ({
    session: row["id"] as CoordinatorActivity["session"],
    agent: String(row["agent"]),
    title: row["title"] as string | null,
    open: row["lifecycle"] === "open",
    harness: row["harness"] as CoordinatorActivity["harness"],
    launch:
      typeof row["harness_launch"] === "string"
        ? JSON.parse(row["harness_launch"])
        : null,
    in_tab: Number(row["in_tab"]) === 1,
    last_answer: answer(String(row["id"])),
    failed: row["outcome"] === "failed",
  }));
}
