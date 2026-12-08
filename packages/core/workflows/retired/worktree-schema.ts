import type { SchemaStep } from "../../../protocol/server/mod.ts";

// workflow_instances에 run 단위 기본 worktree(worktree_id: wkt_... | NULL) 열을 더한다. 기존 행은 NULL로 남는다.
// 낸 step 목록의 맨 끝에 붙어야 해서(schema-steps.lock.json) WIRINGS 맨 뒤 wiring(agent-memory)의 schemaStepsAfterTeams 끝에서 잇는다.
export const WORKFLOW_WORKTREE_SCHEMA_STEP: SchemaStep = {
  id: "workflows.instances-worktree",
  sql: "ALTER TABLE workflow_instances ADD COLUMN worktree_id TEXT;",
};
