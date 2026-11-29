import { ok } from "../../../base/mod.ts";
import { deleteSession } from "../../../protocol/lophn-agent/mod.ts";
import type { ObjectDeclarations } from "../../object-graph/declare.ts";
import { appWorkspaceSessions, loadSession } from "./model.ts";

// session 하나를 지우는 순서와 규칙은 `session.delete` 그대로다(도는 turn 닫기, blob 참조, 되돌리기 기록). 앱을 지울 때도 그 command를
// 같은 tx에서 불러 한 길만 둔다. session을 끝내는 일과 표를 `prepare`와 참조로 나누는 것은 `object-kinds-session`이 한다.
export const SESSION_OBJECTS: ObjectDeclarations = {
  kinds: [
    {
      kind: "session",
      lives: "ledger",
      lifecycle: ["archive", "delete", "rename"],
      label(q, id) {
        const session = loadSession({ sql: q }, id);
        return session === undefined ? null : (session.title ?? session.id);
      },
      status(q, id) {
        const session = loadSession({ sql: q }, id);
        if (session === undefined) return null;
        return session.lifecycle === "open" ? "active" : "archived";
      },
      erase(tx, id) {
        const session = loadSession(tx, id);
        if (session === undefined) return ok(undefined);
        const deleted = tx.call(
          deleteSession,
          { session: id },
          { state_seq: session.state_seq },
        );
        return deleted.ok ? ok(undefined) : deleted;
      },
    },
  ],
  references: [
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
  ],
};
