import {
  commandsForCaller,
  commandsForWorkspace,
} from "../../cli/commands/mod.ts";
import { annotationsGet } from "../../protocol/apps/annotation.ts";
import {
  appToolIndex,
  appTools,
} from "../../protocol/apps/declaration/read.ts";
import { appGet, appList, packagesList } from "../../protocol/apps/mod.ts";
import { appUsage } from "../../protocol/apps/usage.ts";
import { a2aSessionList } from "../../protocol/lophn-agent/a2a.ts";
import { agentCallRead } from "../../protocol/lophn-agent/calls.ts";
import {
  agentList,
  recordRewindWrite,
  stageRewindFile,
  WORKSPACE_KINDS,
  type WorkspaceKind,
} from "../../protocol/lophn-agent/mod.ts";
import { workspaceToolNames } from "../../protocol/lophn-agent/tool-lists.ts";
import { projectApi } from "../../protocol/projects/mod.ts";
import { AGENT_BASE_OPERATIONS } from "../lophn-agent/run-loop/mod.ts";
import {
  runOperations,
  selectTools,
  type ToolDefinition,
} from "../lophn-agent/tools/mod.ts";

// prompt의 workspace 정보(project·앱·부를 수 있는 agent)를 읽는 route의 operation이다. turn의 agent
// 자격으로 읽으므로 모든 workspace 종류의 상한에 읽기로만 더한다. 어느 대상을 보는지는 core가 credential의 scope로 정한다.
// `workspace/workspace-data.ts`가 읽는 route와 같아야 한다.
const WORKSPACE_READS: readonly string[] = [
  projectApi.get.name,
  projectApi.list.name,
  appGet.name,
  appList.name,
  appTools.name,
  // lophn의 앱 목록: 공개 tool, 사용 관계, 앱이 주인인 package 목록. 사용 관계는 lophn session만 받는다.
  appToolIndex.name,
  appUsage.name,
  packagesList.name,
  a2aSessionList.name,
  // `spawn --wait`가 자기가 보낸 call의 끝과 결과를 읽는다.
  agentCallRead.name,
  // 아직 session이 없는 상대도 부를 수 있는 목록의 후보(agent 목록).
  agentList.name,
];

const REWIND_WRITE_TOOLS: readonly string[] = ["file.write", "file.edit"];

function isWorkspaceKind(kind: string): kind is WorkspaceKind {
  return (WORKSPACE_KINDS as readonly string[]).includes(kind);
}

// workspace 종류가 닿을 수 있는 operation의 상한. workspace 종류가 고정한 tool 목록이 부르는 route와 보조 operation이다.
// runtime은 turn마다 이 안에서 agent credential을 청하고, core는 같은 상한으로 요청을 대조한다.
export function workspaceOperations(
  kind: string,
  definitions: readonly ToolDefinition[],
): readonly string[] {
  if (!isWorkspaceKind(kind)) return [];
  const tools = selectTools(
    workspaceToolNames(kind),
    {
      input_media: ["image"],
    },
    definitions,
  );
  return [
    ...new Set([
      ...runOperations(tools),
      // `lophn` tool이 그 workspace 종류에서 부를 수 있는 명령의 route다. 명령이 정의한 route만 더해 binary 전용 명령의 route는 닿지 않는다.
      ...commandsForWorkspace(kind).flatMap((command) =>
        command.routes.map((route) => route.name),
      ),
      // 쓰는 tool(file.write, file.edit)이 쓰기 전후에 core에 pre-image를 남기는 route다.
      ...(tools.some((tool) => REWIND_WRITE_TOOLS.includes(tool.name))
        ? [stageRewindFile.name, recordRewindWrite.name]
        : []),
      ...WORKSPACE_READS,
      // image.read가 annotation screenshot 경로를 읽는다. workspace 종류만으로는 그릇 id를 알 수 없어 범위는
      // 읽기 쪽이 자격의 app·project 조건으로 닫는다(둘 다 없으면 forbidden).
      ...(kind === "app" || kind === "project" ? [annotationsGet.name] : []),
      ...AGENT_BASE_OPERATIONS,
    ]),
  ];
}

// harness가 자기 shell에서 부르는 `lophn` 명령이 닿는 route다. 명령 표가 kind마다 보여 줄 명령을 정하고, 그 명령의 route가 agent를
// 허락하는지는 route의 `actors`가 정한다. 허락 목록을 따로 두지 않으므로 명령을 더해도 이 file을 고치지 않는다. agent를 허락하지 않은 route는
// 빠져서, 그 명령은 harness에게 `forbidden`이다(사람만 부르는 명령).
export function harnessRoutes(kind: string): readonly string[] {
  if (!isWorkspaceKind(kind)) return [];
  return [
    ...new Set(
      commandsForCaller(kind).flatMap((command) =>
        command.routes
          .filter((route) => route.actors.includes("agent"))
          .map((route) => route.name),
      ),
    ),
  ];
}

// harness agent credential의 고정 조건이다. session에만 묶인다(turn은 credential에 없다: turn이 필요한 명령은 그 session의 현재 turn을 core 상태에서 읽는다). app workspace는 그 앱을 `app` 조건으로 고정한다: 다른 앱·project와
// 그 앱이 아닌 release·앱 log·invocation 같은 자료는 요청 범위 밖이라 없는 자료와 같은 답이다. project workspace는 그 project를
// `project` 조건으로 고정한다(annotation 읽기가 이 조건을 읽는다). home은 조건이 없다. 앱 호출을 해도 되는지는
// Gate와 agent 할당이 가른다.
export function agentConditions(input: {
  session: string;
  process: string;
  workspace: { kind: string; id: string } | null;
}): {
  session: string;
  process: string;
  app?: string;
  project?: string;
} {
  const base = { session: input.session, process: input.process };
  if (input.workspace?.kind === "app") {
    return { ...base, app: input.workspace.id };
  }
  if (input.workspace?.kind === "project") {
    return { ...base, project: input.workspace.id };
  }
  return base;
}
