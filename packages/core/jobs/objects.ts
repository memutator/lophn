import { ok } from "../../base/mod.ts";
import type {
  LedgerReference,
  ObjectDeclarations,
  Query,
} from "../object-graph/declare.ts";
import { jobsChanged } from "./ports.ts";
import { deleteJob } from "./store.ts";

// 앱에 묶인 job은 앱과 같이 지운다. 조건 넷이 한 job에 겹칠 수 있고, 그래프가 한 번만 지운다.
function ofApp(name: string, column: string, where: string): LedgerReference {
  const find = (q: Query, app: string) =>
    q
      .all(`SELECT id, title FROM jobs WHERE ${where} ORDER BY id`, [app])
      .map((row) => ({ id: String(row["id"]), label: String(row["title"]) }));
  return {
    name,
    from: "job",
    to: "app",
    by: "id",
    table: "jobs",
    column,
    on_delete: "cascade",
    // 보관한 앱에 묶인 job은 enabled를 건드리지 않고 `target_unavailable`로 건너뛴다(되살리면 재개).
    on_archive: "pause",
    find,
  };
}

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
  ],
};
