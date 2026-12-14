// agent memory를 file 셋(`home/memory.md`와 workspace의 `memory.md`, `agent-memory/<agt>.md`)에서 ledger의 항목 표로 옮기는
// wiring이다. 표는 ledger step이고, 옛 file은 data step이 항목으로 옮긴 뒤 지운다(data step은 migration 뒤, runtime이 열리기
// 전에 돈다). 표를 만드는 step이 낸 step 목록의 맨 끝에 붙어야 해서(schema-steps.lock.json) WIRINGS 맨 뒤에 둔다.

import process from "node:process";
import { err, type Result } from "../../../../base/mod.ts";
import { GRANTS_ERASE_WINDOW_STEP } from "../../../apps/permissions/schema.ts";
import { DECLARATION_ONE_SCREEN_STEP } from "../../../apps/releases/schema.ts";
import {
  COORDINATOR_AGENT_RUNTIMES_SCHEMA_STEP,
  COORDINATOR_START_OPTIONS_STEP,
  COORDINATOR_RUNS_SCHEMA_STEP,
} from "../../../coordinator/schema.ts";
import {
  FLOW_SDK_REVIEWS_WORKFLOW_ID_SCHEMA_STEP,
  FOLLOW_UP_MACHINE_STEP_SCHEMA_STEP,
} from "../../../follow-ups/mod.ts";
import { HARNESS_ACCOUNT_DEFAULTS_SCHEMA_STEP } from "../../../harness-accounts/schema.ts";
import { JOBS_DROP_WORKFLOW_START_STEP } from "../../../jobs/mod.ts";
import { importMemoryFiles } from "../../../lophn-agent/memory/import.ts";
import { MEMORY_SCHEMA_STEP } from "../../../lophn-agent/memory/schema.ts";
import {
  CODEX_SERVICE_TIERS_SCHEMA_STEP,
  providerCodexModelVersionSchemaSteps,
} from "../../../lophn-agent/providers/schema.ts";
import { CARRY_STEERING_STEP } from "../../../lophn-agent/run-loop/schema.ts";
import {
  SESSION_TURN_STATE_SCHEMA_STEP,
  TURN_FAILURE_SCHEMA_STEP,
} from "../../../lophn-agent/run-loop/turn-failure-schema.ts";
import { agentSessionSchemaSteps } from "../../../lophn-agent/session/agent-session-schema.ts";
import { HARNESS_LAUNCH_SCHEMA_STEP } from "../../../lophn-agent/session/harness-launch-schema.ts";
import { WORKFLOW_ORIGIN_DROP_SCHEMA_STEP } from "../../../lophn-agent/session/mod.ts";
import { openHarnessSchemaSteps } from "../../../lophn-agent/session/open-harness-schema.ts";
import { REMOTE_ORIGIN_SCHEMA_STEP } from "../../../lophn-agent/session/remote-origin-schema.ts";
import { workflowCallMessagesSchemaSteps } from "../../../lophn-agent/session/workflow-call-schema.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../../../object-graph/schema.ts";
import { PROJECT_DELETE_SCHEMA_STEP } from "../../../projects/registry/schema.ts";
import { WORKTREES_FOLDER_SCHEMA_STEP } from "../../../projects/worktrees/schema.ts";
import { DEVICES_PUSH_ALERTS_STEP } from "../../../remote/mod.ts";
import { AGENT_CALLS_WAIT_STEP } from "../../../router/schema.ts";
import { workflowCallSchemaSteps } from "../../../router/workflow-call-schema.ts";
import { openConnection } from "../../../storage/ledger/mod.ts";
import type { DataStep, DataStepDeps } from "../../../storage/migration/mod.ts";
import {
  WORKFLOW_DEFINITIONS_SCHEMA_STEP,
  WORKFLOW_ID_SCHEMA_STEP,
  WORKFLOW_WORKTREE_SCHEMA_STEP,
  WORKFLOWS_DROP_ENGINE_SCHEMA_STEP,
} from "../../../workflows/mod.ts";
import type { WiringFactory } from "./context.ts";

export const memoryFilesToEntriesStep: DataStep = {
  id: "agent-memory.files-to-entries",
  async run(root: string, { ids }: DataStepDeps): Promise<Result<void>> {
    const opened = openConnection(`${root}/lophn.db`);
    if (!opened.ok) return err(opened.error);
    try {
      return await importMemoryFiles(root, opened.value, ids, (event, fields) =>
        process.stderr.write(
          `${JSON.stringify({ level: "warn", component: "agent-memory", event, fields })}\n`,
        ),
      );
    } finally {
      opened.value.close();
    }
  },
};

export const agentMemoryWiring: WiringFactory = () => ({
  name: "agent-memory",
  // 뒤의 세 step은 workflow 정의에 id를 주는 일(workflows 소유)의 ledger 쪽이다. 같은 이유로 맨 끝에 붙는다.
  schemaStepsAfterTeams: [
    GRANTS_ERASE_WINDOW_STEP,
    MEMORY_SCHEMA_STEP,
    WORKFLOW_ID_SCHEMA_STEP,
    FLOW_SDK_REVIEWS_WORKFLOW_ID_SCHEMA_STEP,
    WORKFLOW_DEFINITIONS_SCHEMA_STEP,
    // plugin harness id를 `sessions.harness`가 받게 넓힌다(lophn-agent 소유). 낸 순서대로 맨 끝이다.
    ...openHarnessSchemaSteps,
    OBJECT_REMOVALS_SCHEMA_STEP,
    DECLARATION_ONE_SCREEN_STEP,
    ...providerCodexModelVersionSchemaSteps,
    // workflow step이 보통 call이 된다: agent_calls에 workflow·결과 칸, messages의 step 칸을 workflow call 칸으로.
    ...workflowCallSchemaSteps,
    ...workflowCallMessagesSchemaSteps,
    CODEX_SERVICE_TIERS_SCHEMA_STEP,
    // 대화 하나 = 기록 하나: harness session id를 사슬 표로, Recent 줄을 sessions의 카드 칸으로 옮긴다. 낸 순서대로 맨 끝이다.
    ...agentSessionSchemaSteps,
    // session의 마지막 종료 결과와 자동 전달 보류, 실패한 turn의 원인(lophn-agent 소유). 낸 순서대로 맨 끝이다.
    SESSION_TURN_STATE_SCHEMA_STEP,
    TURN_FAILURE_SCHEMA_STEP,
    // project별 managed worktree 루트(`worktrees_folder`). 낸 순서대로 맨 끝이다.
    WORKTREES_FOLDER_SCHEMA_STEP,
    HARNESS_ACCOUNT_DEFAULTS_SCHEMA_STEP,
    PROJECT_DELETE_SCHEMA_STEP,
    HARNESS_LAUNCH_SCHEMA_STEP,
    REMOTE_ORIGIN_SCHEMA_STEP,
    WORKFLOW_WORKTREE_SCHEMA_STEP,
    // follow-up origin `machine_step`(follow-ups 소유). 낸 순서대로 맨 끝이다.
    FOLLOW_UP_MACHINE_STEP_SCHEMA_STEP,
    // 기기 행의 보이는 알림 칸(remote 소유). 낸 순서대로 맨 끝이다.
    DEVICES_PUSH_ALERTS_STEP,
    // 행에서 결과를 기다리는 call(router 소유). 낸 순서대로 맨 끝이다.
    AGENT_CALLS_WAIT_STEP,
    // coordinator run 표(coordinator 소유). 낸 순서대로 맨 끝이다.
    COORDINATOR_RUNS_SCHEMA_STEP,
    // 엔진을 걷는다: workflow 표, workflow_start job. 낸 순서대로 맨 끝이다.
    WORKFLOWS_DROP_ENGINE_SCHEMA_STEP,
    JOBS_DROP_WORKFLOW_START_STEP,
    WORKFLOW_ORIGIN_DROP_SCHEMA_STEP,
    COORDINATOR_AGENT_RUNTIMES_SCHEMA_STEP,
    COORDINATOR_START_OPTIONS_STEP,
    CARRY_STEERING_STEP,
  ],
  dataSteps: [memoryFilesToEntriesStep],
});
