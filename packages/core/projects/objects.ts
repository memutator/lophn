import type { ObjectDeclarations } from "../object-graph/declare.ts";
import { projectStatusOf } from "./lookups.ts";

// project는 지우지 못하고 보관하고 되살린다. 다른 object의 참조가 "있는 project인가", "보관됐나"를 묻는 길이다
// (예: memory 항목 글 안의 prj_ id). 보관과 되살림 자체는 projects 명령이 하고, 이 선언은 상태를 읽어 줄 뿐이다.
export const PROJECT_OBJECTS: ObjectDeclarations = {
  kinds: [
    {
      kind: "project",
      lives: "ledger",
      lifecycle: ["archive", "restore"],
      label(q, id) {
        const row = q.get("select title from projects where id = ?", [id]);
        return row === undefined ? null : String(row["title"]);
      },
      status: (q, id) => projectStatusOf(q, id),
    },
  ],
};
