import { ok } from "../../base/mod.ts";
import type { ObjectDeclarations } from "../object-graph/declare.ts";
import { deleteAppCallsReceivedBy, deleteCallsSentByApp } from "./store.ts";

// 앱이 보낸 call 행은 받은 session이 앱 밖이어도 답 글이 남지 않게 앱과 같이 지운다. from_app은 `<앱 id>|<slug>`다.
export const ROUTER_OBJECTS: ObjectDeclarations = {
  references: [
    {
      name: "router.agent_calls.from_app",
      from: null,
      to: "app",
      by: "id",
      table: "agent_calls",
      column: "from_app",
      on_delete: "cascade",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all(
            "select call from agent_calls where substr(from_app, 1, ?) = ?",
            [target.length + 1, `${target}|`],
          )
          .map((row) => ({
            id: String(row["call"]),
            label: String(row["call"]),
          })),
      erase: (tx, target) => {
        const erased = deleteCallsSentByApp(tx, target);
        return erased.ok ? ok(undefined) : erased;
      },
    },
    // 앱이 받은 답 글은 받은 session의 기록과 함께 간다. 앱이 보낸 행만 글을 담는다(agent가 보낸 행은 글이 없다).
    {
      name: "router.agent_calls.receiver_session",
      from: null,
      to: "session",
      by: "id",
      table: "agent_calls",
      column: "receiver_session",
      on_delete: "cascade",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all(
            "select call from agent_calls where from_app is not null and receiver_session = ?",
            [target],
          )
          .map((row) => ({
            id: String(row["call"]),
            label: String(row["call"]),
          })),
      erase: (tx, target) => deleteAppCallsReceivedBy(tx, target),
    },
  ],
};
