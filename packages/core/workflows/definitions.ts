import type { SchemaStep, Sql } from "../../protocol/server/mod.ts";

type Query = Pick<Sql, "get" | "all">;

// workflow 정의의 id 표다. 정의 폴더는 agent와 사람이 file로 만들고 복사하고 이름을 바꾸므로 id를 file 안에 두면 따라가지 못한다:
// 복사한 폴더가 원본의 id를 가져가고, agent가 workflow.yaml을 다시 쓰다 id 줄을 빼면 id가 바뀐다. 그래서 id는 ledger가 `(project, name)`에
// 묶어 두고, lophn이 처음 본 폴더에 한 번 주면 바뀌지 않는다. lophn 밖에서 이름을 바꾼 폴더는 새 정의로 보인다(옛 이름 key와 같다).
// 낸 step 목록의 끝에 붙어야 해서 WIRINGS 맨 뒤 wiring의 schemaStepsAfterTeams 끝에서 잇는다(schema-steps.lock.json).
export const WORKFLOW_DEFINITIONS_SCHEMA_STEP: SchemaStep = {
  id: "workflows.definitions",
  sql: `CREATE TABLE workflow_definitions (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (project, name)
);`,
};

export function hasDefinitionsTable(sql: Query): boolean {
  return (
    sql.get(
      "SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'workflow_definitions'",
      [],
    ) !== undefined
  );
}

// 폴더가 `(project, name)`인 정의의 id. lophn이 아직 못 본 폴더면 null이다.
export function definitionIdOf(
  sql: Query,
  project: string,
  name: string,
): string | null {
  if (!hasDefinitionsTable(sql)) return null;
  const row = sql.get(
    "SELECT id FROM workflow_definitions WHERE project = ? AND name = ?",
    [project, name],
  );
  return row === undefined ? null : String(row["id"]);
}

export function definitionPlace(
  sql: Query,
  id: string,
): { project: string; name: string } | null {
  if (!hasDefinitionsTable(sql)) return null;
  const row = sql.get(
    "SELECT project, name FROM workflow_definitions WHERE id = ?",
    [id],
  );
  return row === undefined
    ? null
    : { project: String(row["project"]), name: String(row["name"]) };
}

export function definitionRows(
  sql: Query,
): { id: string; project: string; name: string }[] {
  if (!hasDefinitionsTable(sql)) return [];
  return sql
    .all(
      "SELECT id, project, name FROM workflow_definitions ORDER BY project, name",
      [],
    )
    .map((row) => ({
      id: String(row["id"]),
      project: String(row["project"]),
      name: String(row["name"]),
    }));
}

// 있으면 그 id, 없으면 `newId`로 만들어 적는다. 한 번 준 id는 바뀌지 않는다.
export function ensureDefinitionId(
  sql: Pick<Sql, "get" | "run">,
  newId: () => string,
  project: string,
  name: string,
): string {
  const found = sql.get(
    "SELECT id FROM workflow_definitions WHERE project = ? AND name = ?",
    [project, name],
  );
  if (found !== undefined) return String(found["id"]);
  const id = newId();
  sql.run(
    "INSERT INTO workflow_definitions (id, project, name) VALUES (?, ?, ?)",
    [id, project, name],
  );
  return id;
}

// lophn이 폴더 이름을 바꾸면 id는 그대로 두고 이름 칸만 바꾼다. 폴더가 없어진 옛 이름의 행이 `to`를 쥐고 있으면 그 행을 버린다
// (폴더가 없는 행은 어떤 정의도 아니다).
export function renameDefinition(
  sql: Pick<Sql, "run">,
  project: string,
  from: string,
  to: string,
): void {
  sql.run("DELETE FROM workflow_definitions WHERE project = ? AND name = ?", [
    project,
    to,
  ]);
  sql.run(
    "UPDATE workflow_definitions SET name = ? WHERE project = ? AND name = ?",
    [to, project, from],
  );
}

export function eraseDefinition(sql: Pick<Sql, "run">, id: string): void {
  sql.run("DELETE FROM workflow_definitions WHERE id = ?", [id]);
}

// 엔진의 표를 지운다: instance, task, 줄, checkpoint. 지난 run의 step별 기록은 없어지고
// 그 run이 연 session의 대화는 남는다(`architecture/coordinator.md`). 자식 표를 먼저 지운다(FK).
// instance가 쥐던 code snapshot의 blob_refs 행은 둔다: 그 표는 지우기가 막혀 있어(immutable trigger) schema step이 지우지 못한다.
// 낸 step 목록의 끝에 붙어야 해서 WIRINGS 맨 뒤 wiring의 schemaStepsAfterTeams 끝에서 잇는다(schema-steps.lock.json).
export const WORKFLOWS_DROP_ENGINE_SCHEMA_STEP: SchemaStep = {
  id: "workflows.drop-engine",
  sql: `DROP TABLE IF EXISTS workflow_checkpoints;
DROP TABLE IF EXISTS workflow_task_moves;
DROP TABLE IF EXISTS workflow_tasks;
DROP TABLE IF EXISTS workflow_lines;
DROP TABLE IF EXISTS workflow_instances;`,
};
