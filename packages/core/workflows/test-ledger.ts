import type { DatabaseSync } from "node:sqlite";
import { WORKFLOW_CHECKPOINTS_SCHEMA_STEP } from "./checkpoint-schema.ts";
import { WORKFLOW_DEFINITIONS_SCHEMA_STEP } from "./definitions.ts";
import { WORKFLOW_INPUTS_SCHEMA_STEP } from "./inputs-schema.ts";
import { workflowLinesSchemaSteps } from "./lines-schema.ts";
import { WORKFLOW_ONEOFF_OVERRIDE_SCHEMA_STEP } from "./oneoff-override-schema.ts";
import { WORKFLOW_OPEN_MODE_SCHEMA_STEP } from "./open-mode-schema.ts";
import { WORKFLOW_PARALLEL_EDITOR_SCHEMA_STEP } from "./parallel-editor-schema.ts";
import { WORKFLOW_PARTICIPANT_MODES_SCHEMA_STEP } from "./participant-modes-schema.ts";
import { workflowsNoHarnessKindSteps, workflowsSchemaSteps } from "./schema.ts";
import { WORKFLOW_ID_SCHEMA_STEP } from "./store.ts";
import { WORKFLOW_TASKS_SCHEMA_STEP } from "./tasks-schema.ts";
import { WORKFLOW_TITLE_SCHEMA_STEP } from "./title-schema.ts";
import { WORKFLOW_WORKTREE_SCHEMA_STEP } from "./worktree-schema.ts";

// workflow 표만 올리는 test DB에 낸 순서의 workflow schema step을 돈다. task 표 step은 맡은 agent를 sessions 표에서 읽으므로,
// sessions 표가 없는 DB에서는 그 step 동안만 자리표(id, agent)를 두었다가 지운다(읽기 쪽이 sessions 표를 실제 모양으로 본다).
export function applyWorkflowSchema(
  db: Pick<DatabaseSync, "exec" | "prepare">,
): void {
  for (const step of [
    ...workflowsSchemaSteps,
    ...workflowsNoHarnessKindSteps,
    ...workflowLinesSchemaSteps,
    WORKFLOW_INPUTS_SCHEMA_STEP,
    WORKFLOW_CHECKPOINTS_SCHEMA_STEP,
    WORKFLOW_OPEN_MODE_SCHEMA_STEP,
    WORKFLOW_TITLE_SCHEMA_STEP,
    WORKFLOW_PARTICIPANT_MODES_SCHEMA_STEP,
    WORKFLOW_ONEOFF_OVERRIDE_SCHEMA_STEP,
    WORKFLOW_PARALLEL_EDITOR_SCHEMA_STEP,
    WORKFLOW_ID_SCHEMA_STEP,
    WORKFLOW_DEFINITIONS_SCHEMA_STEP,
    WORKFLOW_WORKTREE_SCHEMA_STEP,
  ]) {
    db.exec(step.sql);
  }
  const hasSessions =
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'",
      )
      .get() !== undefined;
  if (!hasSessions)
    db.exec("CREATE TABLE sessions (id TEXT PRIMARY KEY, agent TEXT NOT NULL)");
  db.exec(WORKFLOW_TASKS_SCHEMA_STEP.sql);
  if (!hasSessions) db.exec("DROP TABLE sessions");
}
