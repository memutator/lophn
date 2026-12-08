import type { SchemaStep } from "../../../protocol/server/mod.ts";
import {
  HARNESS_ACCOUNT_DEFAULTS_SCHEMA_STEP,
  HARNESS_ACCOUNTS_SCHEMA_STEP,
} from "../../harness-accounts/schema.ts";
import { SESSION_TURN_STATE_SCHEMA_STEP } from "../run-loop/turn-failure-schema.ts";
import { UI_SURFACES_SCHEMA_STEP } from "../surfaces/schema.ts";
import { agentSessionSchemaSteps } from "./agent-session-schema.ts";
import { SESSION_CREDENTIALS_SCHEMA_STEP } from "./credential-pin.ts";
import { guiMemberSchemaSteps } from "./gui-member-schema.ts";
import { HARNESS_LAUNCH_SCHEMA_STEP } from "./harness-launch-schema.ts";
import { REMOTE_ORIGIN_SCHEMA_STEP } from "./remote-origin-schema.ts";
import { conversationSchemaSteps } from "./model.ts";
import { SESSION_OPENER_TEST_STEP } from "./opener-column-schema.ts";
import {
  appMessagesSchemaSteps,
  sessionOpenerSchemaSteps,
} from "./opener-schema.ts";
import {
  memberRunsOnSchemaSteps,
  remoteSenderMessagesSchemaSteps,
} from "./remote-sender-schema.ts";
import { workflowCallMessagesSchemaSteps } from "./workflow-call-schema.ts";
import { WORKFLOW_ORIGIN_DROP_SCHEMA_STEP } from "./workflow-origin-drop-schema.ts";
import { workflowOriginSchemaSteps } from "./workflow-origin-schema.ts";

// 대화 표(session·message)를 직접 만드는 test가 같이 쓰는 step 목록이다. session 표의 뒤 step(`opened_by_app`, `in_tab`)까지 들어 있어 새 열이 생겨도
// test마다 목록을 고치지 않는다.
export const conversationBaseTestSteps: readonly SchemaStep[] = [
  ...conversationSchemaSteps,
  ...appMessagesSchemaSteps,
  ...sessionOpenerSchemaSteps,
  ...guiMemberSchemaSteps,
  ...remoteSenderMessagesSchemaSteps,
  ...memberRunsOnSchemaSteps,
  ...workflowOriginSchemaSteps,
  SESSION_OPENER_TEST_STEP,
  ...workflowCallMessagesSchemaSteps,
  {
    // turns 표 없이 conversationTestSteps만 돌리는 test에서도 sessions.permission_mode 열이 있게 한다.
    id: "lophn-agent.session-permission-mode.test-sessions",
    sql: `
alter table sessions add column permission_mode text not null default 'workspace'
  check (permission_mode in ('read_only', 'ask', 'workspace', 'full'));
update sessions set permission_mode = 'full' where skip = 1;`,
  },
  {
    // projects.worktrees step 없이 conversationTestSteps만 돌리는 test에서도 sessions.worktree_id 열이 있게 한다.
    id: "lophn-agent.sessions.worktree-id.test-sessions",
    sql: `
alter table sessions add column worktree_id text;
create trigger sessions_worktree_id_immutable
before update of worktree_id on sessions
begin
  select raise(abort, 'session worktree_id is immutable');
end;`,
  },
  HARNESS_ACCOUNTS_SCHEMA_STEP,
  HARNESS_ACCOUNT_DEFAULTS_SCHEMA_STEP,
  SESSION_CREDENTIALS_SCHEMA_STEP,
  UI_SURFACES_SCHEMA_STEP,
];

// 위 목록 뒤에 실제 step 목록의 `lophn-agent.sessions.in-tab`과 같은 이름 바꾸기를 붙인 것이다. `harness-ids` step(`agentSessionSchemaSteps`)을
// 같이 돌리는 test는 그 step이 옛 칸 이름 `harness_gui`를 읽으므로 이름을 바꾸기 앞의 위 목록(`conversationBaseTestSteps`) 뒤에 붙인다.
export const conversationTestSteps: readonly SchemaStep[] = [
  ...conversationBaseTestSteps,
  {
    id: "lophn-agent.sessions.in-tab.test-sessions",
    sql: "alter table sessions rename column harness_gui to in_tab;",
  },
  SESSION_TURN_STATE_SCHEMA_STEP,
  HARNESS_LAUNCH_SCHEMA_STEP,
  REMOTE_ORIGIN_SCHEMA_STEP,
  WORKFLOW_ORIGIN_DROP_SCHEMA_STEP,
];

export const conversationHarnessTestSteps: readonly SchemaStep[] = [
  ...conversationBaseTestSteps,
  ...agentSessionSchemaSteps,
  SESSION_TURN_STATE_SCHEMA_STEP,
  HARNESS_LAUNCH_SCHEMA_STEP,
  REMOTE_ORIGIN_SCHEMA_STEP,
  WORKFLOW_ORIGIN_DROP_SCHEMA_STEP,
];
