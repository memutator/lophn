import type { ObjectDeclarations } from "../../object-graph/declare.ts";
import { deleteAnnotations } from "./retention.ts";

const firstLine = (note: unknown) => String(note).split("\n")[0]!.slice(0, 80);

// annotation 하나가 kind다. artifact에 단 annotation은 그 artifact 없이는 뜻이 없어 artifact를 지우면 같이 지운다(`cascade`).
// 지우는 길은 그 밖에 sweep(`retention.ts`)이 있고 그래프를 지나지 않는다.
export const ANNOTATION_OBJECTS: ObjectDeclarations = {
  kinds: [
    {
      kind: "annotation",
      lives: "ledger",
      lifecycle: ["delete"],
      label(q, id) {
        const row = q.get("SELECT note FROM annotations WHERE id = ?", [id]);
        return row === undefined ? null : firstLine(row["note"]);
      },
      erase: (tx, id) => deleteAnnotations(tx, [id]),
    },
  ],
  references: [
    {
      name: "apps.annotation_batches.project",
      from: "annotation",
      to: "project",
      by: "id",
      table: "annotation_batches",
      column: "project",
      on_delete: "cascade",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all(
            `SELECT a.id, a.note FROM annotations a JOIN annotation_batches b ON b.id = a.batch
           WHERE b.project = ? ORDER BY a.id`,
            [target],
          )
          .map((row) => ({
            id: String(row["id"]),
            label: firstLine(row["note"]),
          })),
    },
    {
      name: "apps.annotation_batches.artifact",
      from: "annotation",
      to: "artifact",
      by: "id",
      table: "annotation_batches",
      column: "artifact",
      on_delete: "cascade",
      on_archive: "keep",
      // target은 `<그릇 id>/<name>`이다(`projects/artifacts/objects.ts`). feature module끼리 import하지 않아 여기서 자른다.
      // 그릇(앱이나 project)과 이름을 함께 맞춘다: 다른 workspace의 같은 이름 artifact에 단 annotation은 남아야 한다.
      find: (q, target) => {
        const slash = target.indexOf("/");
        const container = target.slice(0, slash);
        return q
          .all(
            `SELECT a.id, a.note FROM annotations a JOIN annotation_batches b ON b.id = a.batch
             WHERE b.target_kind = 'artifact' AND b.artifact = ?2
               AND (b.app = ?1 OR b.project = ?1)
             ORDER BY a.id`,
            [container, target.slice(slash + 1)],
          )
          .map((row) => ({
            id: String(row["id"]),
            label: firstLine(row["note"]),
          }));
      },
    },
  ],
};
