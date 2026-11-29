import { ok } from "../../base/mod.ts";
import type { ObjectDeclarations } from "../object-graph/declare.ts";
import { deleteCallsSentByApp } from "./store.ts";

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
  ],
};
