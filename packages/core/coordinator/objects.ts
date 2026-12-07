import type { ObjectDeclarations } from "../object-graph/declare.ts";

// session을 지우거나 보관해도 run 행은 남는다(runs와 같다). run 목록을 그리는 쪽이 session이 없는 행을 뺀다.
export const COORDINATOR_OBJECTS: ObjectDeclarations = {
  references: [
    {
      name: "coordinator.runs.session",
      from: null,
      to: "session",
      by: "id",
      table: "coordinator_runs",
      column: "session",
      on_delete: "keep",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all("SELECT session FROM coordinator_runs WHERE session = ?", [
            target,
          ])
          .map((row) => ({
            id: String(row["session"]),
            label: String(row["session"]),
          })),
    },
  ],
};
