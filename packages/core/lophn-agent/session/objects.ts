import { ok } from "../../../base/mod.ts";
import { MESSAGE_BODY_OWNER_KIND } from "../../../protocol/lophn-agent/mod.ts";
import type {
  LedgerReference,
  ObjectDeclarations,
  Query,
} from "../../object-graph/declare.ts";
import { eraseBlobRefs } from "../../storage/blobs/erase.ts";
import { deleteSessionTurns } from "../run-loop/erase.ts";
import { deleteSessionToolCalls } from "../tools/erase.ts";
import { deleteSessionModelCalls } from "../usage/erase.ts";
import { SESSION_END_DEPS } from "../workspaces/environment.ts";
import { endSession } from "../workspaces/lifecycle.ts";
import { appWorkspaceSessions, loadSession } from "./model.ts";
import { deleteSessionReverts } from "./rewind/erase.ts";

// session 하나를 지우는 순서는 이 선언 하나다(`session.delete`도 app·agent 지우기도 같은 길을 탄다). 순서는 `prepare`(끝내기) →
// 남의 참조(앱이 받은 답 글 행, router 선언) → 아래 자기 참조의 배열 순서 → `erase`(session 행)다. 도는 turn을 닫고 받은 열린 call을
// 닫는 일은 기록이 가기 전에 해야 해서 `prepare`에 둔다.

// session의 행 하나를 key(id)와 함께 찾는다.
const rowsOf =
  (sql: string) =>
  (q: Query, target: string): { id: string; label: string }[] =>
    q.all(sql, [target]).map((row) => ({
      id: String(row["key"]),
      label: String(row["key"]),
    }));

// 행을 지우는 자기 참조다. 이름은 "<module>.<표>.<칸>"이다.
function owned(
  name: string,
  table: string,
  column: string,
  find: LedgerReference["find"],
  erase: NonNullable<LedgerReference["erase"]>,
): LedgerReference {
  return {
    name,
    from: null,
    to: "session",
    by: "id",
    table,
    column,
    on_delete: "cascade",
    on_archive: "keep",
    find,
    erase,
  };
}

function sessionsWhere(
  q: Query,
  where: string,
  params: string[],
): { id: string; label: string }[] {
  return q
    .all(
      `select id, title from sessions where ${where} order by created_seq`,
      params,
    )
    .map((row) => ({
      id: String(row["id"]),
      label: String(row["title"] ?? row["id"]),
    }));
}

// session이 있는 turn의 id를 거쳐 찾는 표(tool call)와 turn에도 session에도 걸리는 표(model call: compact의 요약 호출은 turn이 없다).
const TURNS_OF = "select id from turns where session = ?1";

export const SESSION_OBJECTS: ObjectDeclarations = {
  kinds: [
    {
      kind: "session",
      lives: "ledger",
      // 되살림은 agent의 `resume`(`workspaces/directory.ts`의 `reopen`)이 하고 그래프의 `restore`를 부른다.
      lifecycle: ["archive", "restore", "delete"],
      label(q, id) {
        const session = loadSession({ sql: q }, id);
        return session === undefined ? null : (session.title ?? session.id);
      },
      status(q, id) {
        const session = loadSession({ sql: q }, id);
        if (session === undefined) return null;
        return session.lifecycle === "open" ? "active" : "archived";
      },
      prepare(tx, id) {
        const session = loadSession(tx, id);
        if (session === undefined) return ok(undefined);
        return endSession(tx, SESSION_END_DEPS, session, "deleted");
      },
      erase(tx, id) {
        tx.sql.run("delete from sessions where id = ?", [id]);
        return ok(undefined);
      },
    },
  ],
  references: [
    // 아래 여섯 개의 순서가 지우는 순서다. 되돌리기 기록과 checkpoint가 메시지를 가리키므로 메시지보다 먼저, 메시지 본문 blob 참조는
    // 메시지 행보다 먼저, tool call과 model call은 turn보다 먼저다.
    owned(
      "lophn-agent.reverts.session",
      "reverts",
      "session",
      rowsOf("select id as key from reverts where session = ?1"),
      // reverts·checkpoints와 그 자식 표(rewind_apps, revert_items, rewind_files)를 자식부터 한 번에 지운다.
      (tx, target) => deleteSessionReverts(tx, target),
    ),
    // 위가 이미 지워 지울 행이 없다. 칸을 선언해 두려고 둔다.
    owned(
      "lophn-agent.checkpoints.session",
      "checkpoints",
      "session",
      rowsOf("select message as key from checkpoints where session = ?"),
      (tx, target) => deleteSessionReverts(tx, target),
    ),
    owned(
      "lophn-agent.messages.session",
      "messages",
      "session",
      rowsOf("select id as key from messages where session = ?"),
      (tx, target) => {
        const bodies = eraseBlobRefs(
          tx,
          MESSAGE_BODY_OWNER_KIND,
          tx.sql
            .all("select id from messages where session = ?", [target])
            .map((row) => String(row["id"])),
        );
        if (!bodies.ok) return bodies;
        tx.sql.run("delete from messages where session = ?", [target]);
        return ok(undefined);
      },
    ),
    owned(
      "lophn-agent.tool_calls.turn",
      "tool_calls",
      "turn",
      rowsOf(`select id as key from tool_calls where turn in (${TURNS_OF})`),
      (tx, target) => deleteSessionToolCalls(tx, target, eraseBlobRefs),
    ),
    owned(
      "lophn-agent.model_calls.session",
      "model_calls",
      "session",
      rowsOf(
        `select id as key from model_calls
         where turn in (${TURNS_OF}) or (turn is null and session = ?1)`,
      ),
      (tx, target) => deleteSessionModelCalls(tx, target, eraseBlobRefs),
    ),
    owned(
      "lophn-agent.turns.session",
      "turns",
      "session",
      rowsOf("select id as key from turns where session = ?"),
      (tx, target) => deleteSessionTurns(tx, target, eraseBlobRefs),
    ),
    owned(
      "lophn-agent.session_compact_requests.session",
      "session_compact_requests",
      "session",
      rowsOf(
        "select request_seq as key from session_compact_requests where session = ?",
      ),
      (tx, target) => {
        tx.sql.run("delete from session_compact_requests where session = ?", [
          target,
        ]);
        return ok(undefined);
      },
    ),
    {
      name: "lophn-agent.sessions.app",
      from: "session",
      to: "app",
      by: "id",
      table: "sessions",
      column: "app",
      on_delete: "cascade",
      // 보관한 앱의 workspace에는 새 session을 열지 못한다(`conflict`).
      on_archive: "pause",
      find: (q, target) =>
        appWorkspaceSessions({ sql: q }, target).map((session) => ({
          id: session.id,
          label: session.title ?? session.id,
        })),
    },
    {
      name: "lophn-agent.sessions.project",
      from: "session",
      to: "project",
      by: "id",
      table: "sessions",
      column: "project",
      on_delete: "cascade",
      on_archive: "pause",
      find: (q, target) =>
        sessionsWhere(q, "workspace_kind = 'project' and workspace_id = ?", [
          target,
        ]),
    },
    {
      name: "lophn-agent.sessions.agent",
      from: "session",
      to: "agent",
      by: "id",
      table: "sessions",
      column: "agent",
      on_delete: "cascade",
      on_archive: "keep",
      // 보관한 session도 지운다.
      find: (q, target) =>
        q
          .all(
            "select id, title from sessions where agent = ? order by created_seq",
            [target],
          )
          .map((row) => ({
            id: String(row["id"]),
            label: String(row["title"] ?? row["id"]),
          })),
    },
    // workflow를 지워도 그 workflow의 instance가 연 session은 남는다(지난 일의 기록). origin은 instance(id)로 workflow를 가리킨다.
    {
      name: "lophn-agent.sessions.workflow_origin.$.instance",
      from: "session",
      to: "workflow",
      by: "id",
      table: "sessions",
      column: "workflow_origin.$.instance",
      on_delete: "keep",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all(
            `select id, title from sessions
             where json_extract(workflow_origin, '$.instance') in
               (select id from workflow_instances where workflow_id = ?)`,
            [target],
          )
          .map((row) => ({
            id: String(row["id"]),
            label: String(row["title"] ?? row["id"]),
          })),
    },
    // 부모가 지워져 끊긴 사슬은 남은 가장 위가 root다(`workspaces/lifecycle.ts`의 `checkSpawnSlot`).
    {
      name: "lophn-agent.sessions.spawned_by",
      from: "session",
      to: "session",
      by: "id",
      table: "sessions",
      column: "spawned_by",
      on_delete: "keep",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all("select id, title from sessions where spawned_by = ?", [target])
          .map((row) => ({
            id: String(row["id"]),
            label: String(row["title"] ?? row["id"]),
          })),
    },
    // fork 사본은 출처를 지워도 남는다.
    {
      name: "lophn-agent.sessions.forked_from_session",
      from: "session",
      to: "session",
      by: "id",
      table: "sessions",
      column: "forked_from_session",
      on_delete: "keep",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all("select id, title from sessions where forked_from_session = ?", [
            target,
          ])
          .map((row) => ({
            id: String(row["id"]),
            label: String(row["title"] ?? row["id"]),
          })),
    },
    // 앱이 다른 workspace에 연 session은 그 앱을 지워도 남는다(그 대화는 그 workspace의 것이다).
    {
      name: "lophn-agent.sessions.opened_by_app",
      from: "session",
      to: "app",
      by: "id",
      table: "sessions",
      column: "opened_by_app",
      on_delete: "keep",
      on_archive: "keep",
      find: (q, target) => sessionsWhere(q, "opened_by_app = ?", [target]),
    },
    // 다른 workspace의 session이 불러 열린 session은 부른 workspace를 남긴다. 부른 쪽이 지워져도 남는다.
    ...(["app", "project"] as const).map(
      (kind): LedgerReference => ({
        name: `lophn-agent.sessions.called_from_id.${kind}`,
        from: "session",
        to: kind,
        by: "id",
        table: "sessions",
        column: "called_from_id",
        on_delete: "keep",
        on_archive: "keep",
        find: (q, target) =>
          sessionsWhere(q, "called_from_kind = ? and called_from_id = ?", [
            kind,
            target,
          ]),
      }),
    ),
  ],
};
