import type { ObjectDeclarations } from "../object-graph/declare.ts";

// session을 지워도 그 session이 낸 run은 남는다(지난 일의 기록). run 목록은 session을 이어 읽지 않아 지운 session의 run은 제목 없이 보인다.
export const RUNS_OBJECTS: ObjectDeclarations = {
  references: [
    {
      name: "runs.runs.session",
      from: null,
      to: "session",
      by: "id",
      table: "runs",
      column: "session",
      on_delete: "keep",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all("SELECT id FROM runs WHERE session = ? ORDER BY id", [target])
          .map((row) => ({ id: String(row["id"]), label: String(row["id"]) })),
    },
  ],
};
