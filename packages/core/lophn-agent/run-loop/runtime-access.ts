import {
  assignmentGet,
  toolGateCheck,
} from "../../../protocol/approvals/mod.ts";
import {
  appSkills,
  appTools,
} from "../../../protocol/apps/declaration/read.ts";
import { appGet, appList, appRuntime } from "../../../protocol/apps/mod.ts";
import { settingsList } from "../../../protocol/config/mod.ts";
import { eventsList } from "../../../protocol/events/mod.ts";
import { askWait } from "../../../protocol/lophn-agent/ask-tool.ts";
import { messageImagePath } from "../../../protocol/lophn-agent/message-images.ts";
import {
  agentList,
  agentRead,
  checkpointTurn,
  compactSession,
  decideToolCall,
  failSessionCompact,
  finishModelCall,
  finishRewindSummary,
  finishToolCall,
  finishTurn,
  instructionsGet,
  issuerRequestDone,
  issuerRequestTake,
  mcpToolsRequestDone,
  mcpToolsRequestTake,
  memoryList,
  messageBody,
  messagesList,
  modelCallList,
  modelDefaultRead,
  providerList,
  providerRead,
  receivedMessageList,
  recordMessage,
  recordToolRequest,
  requestSessionCompact,
  rewindList,
  sessionSummary,
  setSessionAiTitle,
  startModelCall,
  startToolCall,
  startTurn,
  takeRewindSummaryRequest,
  toolCallList,
  toolCallRead,
  turnBody,
  turnList,
  turnRead,
  userModelInfoRead,
  workspaceExtensionSettingsRead,
  workspaceModelRead,
  workspaceSessionCompactRequests,
  workspaceSessionRead,
} from "../../../protocol/lophn-agent/mod.ts";
import { projectApi } from "../../../protocol/projects/mod.ts";
import {
  showSurface,
  updateSurface,
} from "../../../protocol/lophn-agent/ui-surfaces.ts";
import {
  sourceControlMessageRequestDone,
  sourceControlMessageRequestTake,
} from "../../../protocol/projects/source-control.ts";
import { pluginsHook } from "../../../protocol/plugins/mod.ts";
import { machinesAppTools } from "../../../protocol/remote/mod.ts";
import {
  workflowInstanceSetAiTitle,
  workflowTitleRequestTake,
} from "../../../protocol/workflows/mod.ts";
import { EXTERNAL_TOOL_CONTRACT } from "../extensions/mod.ts";
import { APP_TOOL_CONTRACT } from "../tools/mod.ts";

// agent runtime이 core loopback을 부르는 길이다. machine 자격은 아래 route만 열고 목록에 없는 경로는
// 요청하지 않는다. turn의 agent 자격은 core가 그 credential의 scope로 막으므로 경로를 고르지 않는다.
// core(발급 상한과 hello의 machine credential)와 runtime(열린 route)이 같은 목록을 쓰도록 이 package에 둔다.

export const RUNTIME_MACHINE_ROUTES = [
  eventsList,
  providerList,
  turnList,
  turnRead,
  agentRead,
  providerRead,
  // 사람이 적은 custom model 정보(catalog user 층). model resolver가 turn마다 읽는다.
  userModelInfoRead,
  modelDefaultRead,
  // workspace 층 model. 전역 기본 → workspace → agent 정의 → session 순으로 쌓는다.
  workspaceModelRead,
  workspaceSessionRead,
  // Compact를 끝낸다: 열린 요청을 읽고, 앞 구간의 요약 본문을 읽고, 요약 call을 잇거나 요청을 닫는다.
  // 이전 대화가 커진 session은 다음 turn 전에 runtime이 요청을 연다.
  workspaceSessionCompactRequests,
  requestSessionCompact,
  sessionSummary,
  // 숨기거나 접은 구간은 이후 call의 입력에 들지 않는다: 되돌리기 기록에서 그 구간을 읽는다.
  rewindList,
  compactSession,
  failSessionCompact,
  // 첫 요청의 제목 call이 지은 제목을 session에 쓴다. 이 목록에 없으면 runtime이 요청을 보내지 않아 제목이 자른 자동
  // 제목으로 남는다.
  setSessionAiTitle,
  settingsList,
  // workspace 층 설정(MCP server, 끈 이름, 배포한 앱 skill). 이 route가 없으면 workspace 층은 말없이 빠진다.
  workspaceExtensionSettingsRead,
  // 사람 지침(LOPHN.md)과 agent 지침. turn을 시작할 때 층마다 한 번 읽는다.
  instructionsGet,
  startTurn,
  checkpointTurn,
  finishTurn,
  turnBody,
  startModelCall,
  finishModelCall,
  modelCallList,
  messagesList,
  messageBody,
  // 이 session이 받은 메시지. turn이 이전 대화를 읽는다.
  receivedMessageList,
  recordMessage,
  recordToolRequest,
  decideToolCall,
  startToolCall,
  finishToolCall,
  toolCallRead,
  toolCallList,
  // OAuth 발급자 호출(MCP, provider)을 core 대신 보낸다: core에는 외부 fetch가 없다.
  issuerRequestTake,
  issuerRequestDone,
  // Grants의 MCP tool 목록을 core 대신 서버에 연결해 읽는다: MCP 연결은 runtime의 몫이다.
  mcpToolsRequestTake,
  mcpToolsRequestDone,
  // "Summarize from here"의 요약 요청을 가져가고 끝난 요약 call을 돌려준다.
  takeRewindSummaryRequest,
  finishRewindSummary,
  // tool의 정의 재료(활성 release 선언과 다른 컴퓨터 앱 할당)를 읽는다. `lophn <slug> <command>`가 slug를 앱으로 풀 때 활성 앱 목록도 읽는다.
  appTools,
  appList,
  // 배포 기록이 가리킨 앱의 public skill(공유 skill). turn마다 읽는다.
  appSkills,
  appGet,
  assignmentGet,
  // session 첫 turn에 prompt로 싣는 memory 항목과, 항목 글 안 id의 지금 이름(app은 appGet, project, agent)을 읽는다.
  memoryList,
  projectApi.get,
  agentList,
  // 할당한 다른 기계의 앱의 command 목록. 이 route가 없으면 turn이 `configuration_unavailable`로 끝난다.
  machinesAppTools,
  // confirm 재검사의 프로세스 nonce. agent credential은 turn이 running일 때만 있다.
  appRuntime,
  // workflow instance 시작 직후 전역 기본 model로 제목을 짓는다.
  workflowTitleRequestTake,
  workflowInstanceSetAiTitle,
  // Source Control의 AI 커밋 메시지 요청을 가져가 기본 model로 짓고 돌려준다.
  sourceControlMessageRequestTake,
  sourceControlMessageRequestDone,
  // agent가 `lophn ui show|update`로 대화에 surface를 올린다.
  showSurface,
  updateSurface,
  // plugin hook(`session.opening`, `turn.starting`, `tool.before`)을 core 안의 runner에 묻는다. loop는 runtime 자식 process라 직접 부르지 못한다.
  pluginsHook,
] as const;

// machine credential이 가져야 하는 operation 이름이다.
// 이 목록이 core가 runtime에 주는 machine credential의 scope 기준이다.
export const RUNTIME_MACHINE_OPERATIONS: readonly string[] = [
  ...new Set(RUNTIME_MACHINE_ROUTES.map((route) => route.name)),
];

// 외부 MCP tool이 쓰는 operation이다.
export const EXTERNAL_TOOL_OPERATIONS: readonly string[] = [
  EXTERNAL_TOOL_CONTRACT,
];

// Gate가 걸리는 tool과 `ask`가 사람의 결정을 기다리는 입구다. 기다림은 core가 쥐고 호출 하나가 결과가 날 때까지 열려 있다.
// 사람이 답하는 입구가 아니라 turn의 agent 자격이 묻는 쪽이므로 모든 workspace 종류의 상한에 더한다.
const HUMAN_WAIT_ROUTES: readonly string[] = [toolGateCheck.name, askWait.name];
// image.read가 사람이 붙인 이미지(`attachment:<id>`)를 파일 경로로 푼다. session은 core가 credential로 가른다.
const MESSAGE_IMAGE_ROUTES: readonly string[] = [messageImagePath.name];

// 어느 workspace 종류든 상한에 드는 operation이다. 앱 command 통로(`app.connect`)는 범위를 agent 할당과 tool 목록이
// 정하고, 외부 MCP tool과 사람 결정 기다림은 turn의 agent 자격이 부른다. workspace 종류 몫은 workspace 층이 더한다.
export const AGENT_BASE_OPERATIONS: readonly string[] = [
  APP_TOOL_CONTRACT,
  ...EXTERNAL_TOOL_OPERATIONS,
  ...HUMAN_WAIT_ROUTES,
  ...MESSAGE_IMAGE_ROUTES,
];
