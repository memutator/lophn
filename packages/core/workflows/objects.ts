import { ok } from "../../base/mod.ts";
import type { ObjectDeclarations, Query } from "../object-graph/declare.ts";
import { eraseDefinition } from "./definitions.ts";
import type { WorkflowDirectory } from "./ports.ts";

// workflow의 id는 ledger 표(`workflow_definitions`)가 `(project, name)`에 묶어 두고, 그 id가 object id다. 내용은 정의 폴더
// (`<data>/projects/<prj>/workflows/<name>/`)에 있다.
// 폴더는 `workflows/delete` route가 그래프가 끝난 뒤 지운다: tx 안에서 지우면 뒤 참조의 실패로 tx가 되돌아가도 폴더만 사라진다.
// 이름을 바꾸는 일은 그래프를 지나지 않는다: 가리키는 쪽이 모두 id이고 id는 이름을 바꿔도 그대로다.
export function workflowObjects(deps: {
  directory: (sql: Query) => WorkflowDirectory;
}): ObjectDeclarations {
  return {
    kinds: [
      {
        kind: "workflow",
        lives: "ledger",
        lifecycle: ["delete", "rename"],
        viaObjectsRemove: true,
        label(q, id) {
          const directory = deps.directory(q);
          const at = directory.where(id);
          return at === null
            ? null
            : `${directory.projectName(at.project) ?? at.project}/${at.name}`;
        },
        // id 행만 지운다. 폴더는 route가 그래프 뒤에 지운다.
        erase(tx, id) {
          eraseDefinition(tx.sql, id);
          return ok(undefined);
        },
      },
    ],
    references: [
      {
        name: "workflows.workflow_definitions.project",
        from: "workflow",
        to: "project",
        by: "id",
        table: "workflow_definitions",
        column: "project",
        on_delete: "cascade",
        on_archive: "keep",
        find: (q, target) =>
          q
            .all(
              "SELECT id, name FROM workflow_definitions WHERE project = ?",
              [target],
            )
            .map((row) => ({
              id: String(row["id"]),
              label: String(row["name"]),
            })),
      },
    ],
  };
}
