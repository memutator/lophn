import { ok } from "../../../../base/mod.ts";
import { agentAvatarStep } from "../../../lophn-agent/agents/avatar-step.ts";
import { agentDropAppsPermissionsStep } from "../../../lophn-agent/agents/drop-apps-permissions-step.ts";
import { agentDropRemoteAppsStep } from "../../../lophn-agent/agents/drop-remote-apps-step.ts";
import { agentHandleStep } from "../../../lophn-agent/agents/handle-step.ts";
import { agentHarnessLaunchStep } from "../../../lophn-agent/agents/harness-launch-step.ts";
import { agentPermissionModeStep } from "../../../lophn-agent/agents/mod.ts";
import { agentRuntimeCustomStep } from "../../../lophn-agent/agents/runtime-custom-step.ts";
import { agentToolsNoCommandsStep } from "../../../lophn-agent/agents/tools-no-commands-step.ts";
import { agentToolsNoVisualStep } from "../../../lophn-agent/agents/tools-no-visual-step.ts";
import type { WiringFactory } from "./context.ts";

// agent 정의 파일의 옛 모양을 고치는 data step을 낸다. 정의를 schema로 읽는 다른 data step보다 앞서 돈다.
// 옛 앱 할당(`apps`, `permissions`, `remote_apps`)을 지우는 두 step이 가장 먼저다(새 schema는 이 칸들을 받지 않는다). handle 채우기가 그 뒤, runtime `bare`를 `custom`으로 옮기는 step, `tools`에서 명령 이름과 옛 surface tool을 빼는 두 step, `profile` 칸을 `avatar`로 옮기는 step, `skip`을 `permission_mode`로 옮기는 step, 기존 세션 실행 설정 보존 step이 그 뒤다.
export const agentHandleWiring: WiringFactory = () => ({
  name: "agent-handle",
  dataSteps: [
    agentDropAppsPermissionsStep,
    agentDropRemoteAppsStep,
    agentHandleStep,
    agentRuntimeCustomStep,
    agentToolsNoCommandsStep,
    agentToolsNoVisualStep,
    agentAvatarStep,
    agentPermissionModeStep,
    agentHarnessLaunchStep,
    // 0.23.293까지 `harness_choices`를 독립 preset 파일로 가르던 step이다. 0.23.294가 그 분리를 버렸지만, 이미 돌린
    // data root가 id를 기록하고 있어 목록에서 빼면 기동을 거절한다. 아직 돌리지 않은 root에서는 아무것도 하지 않는다.
    { id: "agents.harness-choices", run: () => Promise.resolve(ok(undefined)) },
  ],
});
