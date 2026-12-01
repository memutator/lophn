import { ok } from "../../base/mod.ts";
import type { ObjectDeclarations } from "../object-graph/declare.ts";
import { projectStatusOf } from "./lookups.ts";

export const PROJECT_OBJECTS: ObjectDeclarations = {
  kinds: [
    {
      kind: "project",
      lives: "ledger",
      lifecycle: ["archive", "restore", "delete"],
      label(q, id) {
        const row = q.get("select title from projects where id = ?", [id]);
        return row === undefined ? null : String(row["title"]);
      },
      status: (q, id) => projectStatusOf(q, id),
      erase(tx, id) {
        tx.sql.run("DELETE FROM project_icons WHERE project = ?", [id]);
        tx.sql.run("DELETE FROM project_folders WHERE project = ?", [id]);
        tx.sql.run("DELETE FROM projects WHERE id = ?", [id]);
        return ok(undefined);
      },
    },
  ],
  references: [
    {
      name: "projects.project_worktrees.project_id.in_progress",
      from: null,
      to: "project",
      by: "id",
      table: "project_worktrees",
      column: "project_id",
      on_delete: "block",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all(
            "SELECT id, label FROM project_worktrees WHERE project_id = ? AND status IN ('creating', 'removing')",
            [target],
          )
          .map((row) => ({
            id: String(row["id"]),
            label: String(row["label"]),
          })),
    },
  ],
};
