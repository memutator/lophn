import { ok } from "../../base/mod.ts";
import type {
  LedgerReference,
  ObjectDeclarations,
  Query,
} from "../object-graph/declare.ts";
import { jobsChanged } from "./ports.ts";
import { deleteJob } from "./store.ts";

// job을 가리키는 참조의 공통 꼴이다. 조건 여럿이 한 job에 겹칠 수 있고, 그래프가 한 번만 지운다.
// `jobs` 표만 읽는다(다른 module의 표를 SQL로 읽지 않는다).
function ofJob(
  name: string,
  to: LedgerReference["to"],
  column: string,
  where: string,
  policy: Pick<LedgerReference, "on_delete" | "on_archive">,
): LedgerReference {
  const find = (q: Query, target: string) =>
    q
      .all(`SELECT id, title FROM jobs WHERE ${where} ORDER BY id`, [target])
      .map((row) => ({ id: String(row["id"]), label: String(row["title"]) }));
  return {
    name,
    from: "job",
    to,
    by: "id",
    table: "jobs",
    column,
    ...policy,
    find,
  };
}

// 앱에 묶인 job은 앱과 같이 지우고, 보관한 앱에 묶인 job은 enabled를 건드리지 않고 `target_unavailable`로 건너뛴다(되살리면 재개).
// `isJobTargetUnavailable`은 만든 workspace를 보지 않아 `creator_workspace`만 `keep`이다.
const ofApp = (
  name: string,
  column: string,
  where: string,
  on_archive: LedgerReference["on_archive"] = "pause",
) => ofJob(name, "app", column, where, { on_delete: "cascade", on_archive });

// agent를 지우면 그 agent가 만든 job과 그 agent를 부르는 `agent_run` job이 같이 간다. `action.agent`는 만들 때 푼 agent id다.
const ofAgent = (name: string, column: string, where: string) =>
  ofJob(name, "agent", column, where, {
    on_delete: "cascade",
    on_archive: "keep",
  });

// workflow를 지우면 그 workflow를 시작하는 job이 같이 간다(job run도 `deleteJob`이 같이 지운다). `workflow_id`가 없는 job은 이 참조에 걸리지 않는다.
const ofWorkflow = (name: string, column: string, where: string) =>
  ofJob(name, "workflow", column, where, {
    on_delete: "cascade",
    on_archive: "keep",
  });

// project는 지울 수 없어 `keep`이다. 보관하면 쉬는 것은 `isJobTargetUnavailable`이 보는 action의 project뿐이다.
const ofProject = (
  name: string,
  column: string,
  where: string,
  on_archive: LedgerReference["on_archive"],
) => ofJob(name, "project", column, where, { on_delete: "keep", on_archive });

export const JOB_OBJECTS: ObjectDeclarations = {
  kinds: [
    {
      kind: "job",
      lives: "ledger",
      lifecycle: ["delete"],
      label(q, id) {
        const row = q.get("SELECT title FROM jobs WHERE id = ?", [id]);
        return row === undefined ? null : String(row["title"]);
      },
      // job의 run 기록도 같이 지운다(`deleteJob`).
      erase(tx, id) {
        deleteJob(tx.sql, id);
        jobsChanged(tx);
        return ok(undefined);
      },
    },
  ],
  references: [
    ofApp(
      "jobs.jobs.creator_workspace",
      "creator_workspace",
      "creator_workspace = ?1",
      "keep",
    ),
    ofApp(
      "jobs.jobs.trigger.$.app",
      "trigger.$.app",
      "json_extract(trigger, '$.app') = ?1 AND json_extract(trigger, '$.source_machine') IS NULL",
    ),
    ofApp(
      "jobs.jobs.action.$.app",
      "action.$.app",
      "json_extract(action, '$.kind') = 'tool_run' AND json_extract(action, '$.app') = ?1",
    ),
    ofApp(
      "jobs.jobs.action.$.agent_workspace.id",
      "action.$.agent_workspace.id",
      `json_extract(action, '$.kind') = 'agent_run'
       AND json_extract(action, '$.agent_workspace.kind') = 'app'
       AND json_extract(action, '$.agent_workspace.id') = ?1`,
    ),
    ofAgent("jobs.jobs.creator_agent", "creator_agent", "creator_agent = ?1"),
    ofAgent(
      "jobs.jobs.action.$.agent",
      "action.$.agent",
      "json_extract(action, '$.kind') = 'agent_run' AND json_extract(action, '$.agent') = ?1",
    ),
    ofProject(
      "jobs.jobs.action.$.project",
      "action.$.project",
      "json_extract(action, '$.kind') = 'workflow_start' AND json_extract(action, '$.project') = ?1",
      "pause",
    ),
    ofWorkflow(
      "jobs.jobs.action.$.workflow_id",
      "action.$.workflow_id",
      "json_extract(action, '$.kind') = 'workflow_start' AND json_extract(action, '$.workflow_id') = ?1",
    ),
    // job run은 session을 이어 읽지 않는다. 지운 session의 run 기록은 남는다.
    {
      name: "jobs.job_runs.session",
      from: null,
      to: "session",
      by: "id",
      table: "job_runs",
      column: "session",
      on_delete: "keep",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all("SELECT id FROM job_runs WHERE session = ? ORDER BY id", [
            target,
          ])
          .map((row) => ({ id: String(row["id"]), label: String(row["id"]) })),
    },
    ofProject(
      "jobs.jobs.action.$.agent_workspace.project",
      "action.$.agent_workspace.id",
      `json_extract(action, '$.kind') = 'agent_run'
       AND json_extract(action, '$.agent_workspace.kind') = 'project'
       AND json_extract(action, '$.agent_workspace.id') = ?1`,
      "pause",
    ),
    // `creator_workspace` 칸은 `prj_`나 `app_` id를 담는다(앞의 `ofApp` 참조가 앱 쪽이다).
    ofProject(
      "jobs.jobs.creator_workspace.project",
      "creator_workspace",
      "creator_workspace = ?1",
      "keep",
    ),
  ],
};
