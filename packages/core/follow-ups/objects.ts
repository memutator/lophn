import { ok } from "../../base/mod.ts";
import type {
  LedgerReference,
  ObjectDeclarations,
} from "../object-graph/declare.ts";

// workflow의 flow SDK 검토 기록은 그 workflow(정의 id)와 같이 간다. 항목(`follow_up_items`)은 workspace를 가리키므로 여기에 없다.
export const FLOW_SDK_REVIEW_OBJECTS: ObjectDeclarations = {
  references: [
    ...(
      [
        ["flow_sdk_reviews", "project", "project = ?"],
        [
          "follow_up_items",
          "workspace_id",
          "workspace_kind = 'project' AND workspace_id = ?",
        ],
      ] as const
    ).map(
      ([table, column, where]): LedgerReference => ({
        name: `follow-ups.${table}.${column}.project`,
        from: null,
        to: "project",
        by: "id",
        table,
        column,
        on_delete: "cascade",
        on_archive: "keep",
        find: (q, target) =>
          q
            .all(`SELECT id FROM ${table} WHERE ${where} ORDER BY id`, [target])
            .map((row) => ({
              id: String(row["id"]),
              label: String(row["id"]),
            })),
        erase(tx, target) {
          tx.sql.run(`DELETE FROM ${table} WHERE ${where}`, [target]);
          return ok(undefined);
        },
      }),
    ),
    {
      name: "follow-ups.flow_sdk_reviews.workflow_id",
      from: null,
      to: "workflow",
      by: "id",
      table: "flow_sdk_reviews",
      column: "workflow_id",
      on_delete: "cascade",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all(
            "select id from flow_sdk_reviews where workflow_id = ? order by id",
            [target],
          )
          .map((row) => ({ id: String(row["id"]), label: String(row["id"]) })),
      erase(tx, target) {
        tx.sql.run("delete from flow_sdk_reviews where workflow_id = ?", [
          target,
        ]);
        return ok(undefined);
      },
    },
  ],
};
