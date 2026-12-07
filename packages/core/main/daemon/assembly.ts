// core 조립 목록. lead가 고치는 유일한 조립 file이다. main.ts는 이 세 목록만 core에 넘긴다.

import { createCoreRegistration as createApprovalsRegistration } from "../../approvals/registration.ts";
import { createCoreRegistration as createAnnotationsRegistration } from "../../apps/annotations/register.ts";
import { createLedgerRegistration as createAppsRegistration } from "../../apps/register.ts";
import { createLedgerRegistration as createHarnessAccountsRegistration } from "../../harness-accounts/register.ts";
import { createCoreRegistration as createHostQueueRegistration } from "../../host-queue/register.ts";
// 최상위 팀마다 등록 파일 하나.
import { platformEntryUrl } from "../../install-and-update/mod.ts";
import { createLedgerRegistration as createJobsRegistration } from "../../jobs/register.ts";
import { createCoreRegistration as createUiSurfacesRegistration } from "../../lophn-agent/surfaces/register.ts";
import { createCoreRegistration as createPluginsRegistration } from "../../plugins/registration.ts";
import { createLedgerRegistration } from "../../projects/register.ts";
import { createLedgerRegistration as createCoordinatorRegistration } from "../../coordinator/register.ts";
import { createLedgerRegistration as createRunsRegistration } from "../../runs/register.ts";
import { createLedgerRegistration as createWorkflowsRegistration } from "../../workflows/register.ts";
import { a2aListsWiring } from "./wiring/a2a-lists.ts";
import { acpWiring } from "./wiring/acp.ts";
import { createCoreRegistration as createAcpRegistration } from "./wiring/acp-registration.ts";
import { acpWidgetsWiring } from "./wiring/acp-widgets.ts";
import { agentDeleteWiring } from "./wiring/agent-delete.ts";
import { agentHandleWiring } from "./wiring/agent-handle.ts";
import { agentMemoryWiring } from "./wiring/agent-memory.ts";
import { alwaysOnWiring } from "./wiring/always-on.ts";
import { annotationsWiring } from "./wiring/annotations.ts";
import { appCallsWiring } from "./wiring/app-calls.ts";
import { appPluginStepsWiring } from "./wiring/app-plugin-steps.ts";
import { appScreenStepsWiring } from "./wiring/app-screen-steps.ts";
import { approvalsWiring } from "./wiring/approvals.ts";
import { appsWiring } from "./wiring/apps.ts";
import { appsDeleteWiring } from "./wiring/apps-delete.ts";
import { createCoreRegistration as createUsageRegistration } from "./wiring/apps-usage.ts";
import { artifactMoveWiring } from "./wiring/artifact-move.ts";
import {
  assignmentFileWiring,
  createCoreRegistration as createAssignmentRegistration,
} from "./wiring/assignment-file.ts";
import {
  attentionWiring,
  createCoreRegistration as createAttentionRegistration,
} from "./wiring/attention.ts";
import { bundleFileSharingWiring } from "./wiring/bundle-file-sharing.ts";
import { cascadeWiring } from "./wiring/cascade.ts";
import { configWiring } from "./wiring/config.ts";
import { contactsWiring } from "./wiring/contacts.ts";
import { createCoreRegistration as createContactsRegistration } from "./wiring/contacts-registration.ts";
import type { WiringFactory } from "./wiring/context.ts";
import { diagnosticsWiring } from "./wiring/diagnostics.ts";
import { domainsRetireWiring } from "./wiring/domains-retire.ts";
import { eventsWiring } from "./wiring/events.ts";
import { flowsWiring } from "./wiring/flows.ts";
import { folderWiring } from "./wiring/folder.ts";
import { globalFloatsTabsWiring } from "./wiring/global-floats-tabs.ts";
import { handoffWiring } from "./wiring/handoff.ts";
import { harnessWiring } from "./wiring/harness.ts";
import { harnessAccountsWiring } from "./wiring/harness-accounts.ts";
import { harnessRunnersWiring } from "./wiring/harness-runners.ts";
import { hostQueueWiring } from "./wiring/host-queue.ts";
import { idleWiring } from "./wiring/idle.ts";
import { inputRequestWiring } from "./wiring/input-request.ts";
import { jobsWiring } from "./wiring/jobs.ts";
import { createCoreRegistration as createJobsCoreRegistration } from "./wiring/jobs-registration.ts";
import { keybindingsExtStepWiring } from "./wiring/keybindings-ext-step.ts";
import {
  lophnAgentProviderLoginWiring,
  lophnAgentWiring,
} from "./wiring/lophn-agent.ts";
import { lophnAgentExtensionsWiring } from "./wiring/lophn-agent-extensions.ts";
import { createCoreRegistration as createWorkspaceRegistration } from "./wiring/lophn-agent-registration.ts";
import { lophnAgentRuntimeWiring } from "./wiring/lophn-agent-runtime.ts";
import {
  lophnAgentRewindWiring,
  lophnAgentSessionWiring,
} from "./wiring/lophn-agent-session.ts";
import {
  createLedgerRegistration as createLophnAgentRegistration,
  lophnAgentDefinitions,
} from "./wiring/lophn-agent-team.ts";
import { lophnEventsWiring } from "./wiring/lophn-events.ts";
import { lophnSplitWiring } from "./wiring/lophn-split.ts";
import { machineWiring } from "./wiring/machine.ts";
import { mailWiring } from "./wiring/mail.ts";
import { mentionsWiring } from "./wiring/mentions.ts";
import { noticesWiring } from "./wiring/notices.ts";
import {
  createCoreRegistration as createObjectGraphRegistration,
  objectGraphWiring,
} from "./wiring/object-graph.ts";
import { pluginsWiring } from "./wiring/plugins.ts";
import {
  createCoreRegistration as createProjectCloneRegistration,
  projectCloneWiring,
} from "./wiring/project-clone.ts";
import {
  createCoreRegistration as createProjectCommandsRegistration,
  projectCommandsWiring,
} from "./wiring/project-commands.ts";
import { projectsWiring } from "./wiring/projects.ts";
import {
  createCoreRegistration as createRemoteRegistration,
  remoteWiring,
} from "./wiring/remote.ts";
import { routerWiring } from "./wiring/router.ts";
import { createCoreRegistration as createRouterRegistration } from "./wiring/router-registration.ts";
import { coordinatorWiring } from "./wiring/coordinator.ts";
import { runsWiring } from "./wiring/runs.ts";
import { sdkInstallWiring } from "./wiring/sdk-install.ts";
import { sealedMarkerWiring } from "./wiring/sealed-marker.ts";
import { secretsWiring } from "./wiring/secrets.ts";
import { serverWiring } from "./wiring/server.ts";
import { sessionLifecycleWiring } from "./wiring/session-lifecycle.ts";
import { sessionSnapshotsWiring } from "./wiring/session-snapshots.ts";
import { settingDeclarationsWiring } from "./wiring/setting-declarations.ts";
import { createCoreRegistration as createShareRequestsRetiredRegistration } from "./wiring/share-requests-retired.ts";
import { shellAgentTabsWiring } from "./wiring/shell-agent-tabs.ts";
import { shellLayoutFloatsWiring } from "./wiring/shell-layout-floats.ts";
import { createSkillsOffWiring } from "./wiring/skills-off.ts";
import { stateChangesWiring } from "./wiring/state-changes.ts";
import { storageWiring } from "./wiring/storage.ts";
import { supervisionWiring } from "./wiring/supervision.ts";
import { terminalAgentsWiring } from "./wiring/terminal-agents.ts";
import { terminalViewWiring } from "./wiring/terminal-view.ts";
import { terminalsWiring } from "./wiring/terminals.ts";
import { turnResultWiring } from "./wiring/turn-result.ts";
import { uiSurfacesWiring } from "./wiring/ui-surfaces.ts";
import { updatesWiring } from "./wiring/updates.ts";
import { waitsWiring } from "./wiring/waits.ts";
import { createCoreRegistration as createWaitsRegistration } from "./wiring/waits-registration.ts";
import { windowEventsWiring } from "./wiring/window-events.ts";
import { workflowsWiring } from "./wiring/workflows.ts";
import { workspaceDataMoveWiring } from "./wiring/workspace-data-move.ts";
import { workspaceReaderWiring } from "./wiring/workspace-reader.ts";
import { workspaceRenameWiring } from "./wiring/workspace-rename.ts";
import {
  createCoreRegistration as createWorktreesRegistration,
  worktreesWiring,
} from "./wiring/worktrees.ts";

export const TEAMS = [
  { createLedgerRegistration },
  { createLedgerRegistration: createAppsRegistration },
  { createLedgerRegistration: createRunsRegistration },
  { createLedgerRegistration: createCoordinatorRegistration },
  { createLedgerRegistration: createWorkflowsRegistration },
  { createLedgerRegistration: createJobsRegistration },
  { createCoreRegistration: createJobsCoreRegistration },
  { lophnAgentDefinitions },
  { createLedgerRegistration: createLophnAgentRegistration },
  { createCoreRegistration: createApprovalsRegistration },
  { createCoreRegistration: createHostQueueRegistration },
  { createCoreRegistration: createRouterRegistration },
  { createCoreRegistration: createAnnotationsRegistration },
  { createCoreRegistration: createWorkspaceRegistration },
  { createCoreRegistration: createUsageRegistration },
  { createCoreRegistration: createAssignmentRegistration },
  // 걷어낸 share-requests의 옛 ledger step 자리다(빼면 기동을 거절한다).
  { createCoreRegistration: createShareRequestsRetiredRegistration },
  { createCoreRegistration: createAcpRegistration },
  { createCoreRegistration: createAttentionRegistration },
  { createCoreRegistration: createContactsRegistration },
  { createCoreRegistration: createRemoteRegistration },
  { createCoreRegistration: createProjectCloneRegistration },
  { createCoreRegistration: createProjectCommandsRegistration },
  { createCoreRegistration: createWorktreesRegistration },
  { createCoreRegistration: createWaitsRegistration },
  { createLedgerRegistration: createHarnessAccountsRegistration },
  { createCoreRegistration: createUiSurfacesRegistration },
  { createCoreRegistration: createObjectGraphRegistration },
  { createCoreRegistration: createPluginsRegistration },
];

// writer·reader Worker가 다시 import할 등록 묶음.
// 팀 등록과 rewind·instruction reader 등록을 `team-modules.ts` 한 파일에 모아 설치본에서는 한 번의 bundle 로드로 끝낸다.
// 동기 file API는 reader Worker 안에서만 쓰므로 core가 정적으로 import하지 않는다.
export const TEAM_MODULES = [
  platformEntryUrl(import.meta.url, "teamModules").href,
];

// module마다의 wiring. 순서가 뜻을 가진다.
// - hook은 이 순서로 불린다(구동 순서는 wiring/context.ts). schema step의 순서는 migration 이력이다.
// - 쓰기 앞 처리기는 앞이 안쪽이다. 안쪽에서 바깥으로: message body → apps → trace export → rewind files → provider login → revocation sweep.
// - 읽는 쪽 wiring은 쓰는 쪽보다 뒤다: agent runtime은 extensions 뒤다. 순서가 틀리면 wiring 칸을 읽을 때 오류가 난다.
// - supervision은 다른 start보다 앞이다(platform/io 위에서 다른 worker가 뜬다).
// - runs는 router 뒤다. 켤 때 router가 돌던 turn을 닫은 뒤에 run을 맞춰야 그 turn의 끝을 본다.
// - workflows는 runs와 같은 이유로 router 뒤다.
// - turn-result는 router 뒤다. 켤 때 router가 돌던 turn을 닫은 뒤에 TurnEnded를 구독한다. harness도 같은 이유로 router 뒤다.
// - flows는 workflows 뒤, jobs 앞이다. runs·workflows가 build에서 낸 service를 쓰고, job이 시작한 flow를 띄운다.
// - jobs는 runs·workflows 뒤다. 켤 때 둘을 맞춘 뒤에 첫 claim이 돈다.
export const WIRINGS: readonly WiringFactory[] = [
  supervisionWiring,
  diagnosticsWiring,
  machineWiring,
  storageWiring,
  settingDeclarationsWiring,
  configWiring,
  sdkInstallWiring,
  secretsWiring,
  eventsWiring,
  stateChangesWiring,
  // build에서 `ctx.objects`를 낸다. 정리와 owned 표를 build에서 등록하는 wiring(approvals, router, harness-accounts, apps-delete 등)보다
  // 앞이고, 쓰기 앞 처리기로는 지우기 처리기들보다 안쪽이다(바깥 처리기가 응답을 받기 전에 정리가 끝난다).
  objectGraphWiring,
  projectsWiring,
  projectCloneWiring,
  lophnAgentSessionWiring,
  lophnAgentWiring,
  // data step은 이 순서로 돈다. agent-handle이 가장 먼저 handle을 채운다(뒤 step들이 정의를 schema로 읽는다). skills-off가 먼저 `skills`를 옮겨야 assignment-file이 엄격한 schema로 agent 파일을 읽는다.
  agentHandleWiring,
  createSkillsOffWiring,
  approvalsWiring,
  assignmentFileWiring,
  // artifact·skill·문서 옮기기는 domains 표를 읽는다. 표를 거두는 data step(domains-retire, 맨 끝)보다 앞에 둔다.
  // 같은 domain 폴더의 rewind 기록을 나눠 고치므로 artifact가 먼저, 그 뒤에 skill과 문서다.
  artifactMoveWiring,
  workspaceDataMoveWiring,
  // artifact-move가 `shell/places`의 판 8을 판 9로 옮긴 뒤에 그 파일을 `shell/workspaces`로 옮긴다.
  workspaceRenameWiring,
  // shell 파일의 모양을 옮기는 data step이다. 다른 step과 순서 의존이 없다.
  globalFloatsTabsWiring,
  // workspace-rename이 layout을 판 10으로, global-floats-tabs가 전역 float을 판 2로 올린 뒤에 두 파일에서 Agent 탭을 걷어낸다.
  shellAgentTabsWiring,
  appScreenStepsWiring,
  // app-screen-steps가 layout 판 15와 float 파일 판 5로 올린 뒤에 desk float을 float 파일로 옮긴다.
  shellLayoutFloatsWiring,
  appPluginStepsWiring,
  keybindingsExtStepWiring,
  routerWiring,
  // 쓰기 앞 처리기(계정 지우기)이고, 뒤의 터미널·harness wiring이 띄울 때 계정 폴더 env를 읽는다.
  harnessAccountsWiring,
  appsWiring,
  // apps가 낸 eventDelivery에 `lophn` event를 낸다.
  lophnEventsWiring,
  // app.delete의 지우기 앞 검사(쓰기 앞 처리기)와 앱의 commit 뒤 정리 등록(`ctx.objects.cleanup`)이다. tx 안 지우기는 object graph가 한다.
  appsDeleteWiring,
  // 설정을 읽으므로 config 뒤, event 전달(apps)을 쓰는 plugin-events가 뒤에 붙으므로 apps 뒤다.
  pluginsWiring,
  agentDeleteWiring,
  workspaceReaderWiring,
  updatesWiring,
  cascadeWiring,
  sealedMarkerWiring,
  // 봉인 표지를 보고 사본을 고르므로 sealed-marker 뒤다.
  bundleFileSharingWiring,
  lophnAgentRewindWiring,
  lophnAgentProviderLoginWiring,
  annotationsWiring,
  runsWiring,
  // host queue를 부를 때 읽는다(탭 요청). workflows의 정의 file reader를 같이 쓴다.
  coordinatorWiring,
  turnResultWiring,
  harnessWiring,
  hostQueueWiring,
  // host queue와 lophn-events 뒤다: host link의 창 알림을 lophn event로 낸다.
  windowEventsWiring,
  // host queue 뒤다: 탭을 넣는다. idle이 도는 터미널을 일로 본다.
  terminalsWiring,
  // approvals·secrets와 host queue 뒤다: 대기열과 알려진 값, 탭 표를 쓴다.
  inputRequestWiring,
  // approvals와 host queue 뒤다: harness host와 harness-gui를 바로 띄운다.
  harnessRunnersWiring,
  // 터미널과 harness-runners 뒤다: 터미널마다 hook env를 꽂고 harness-gui가 연 handle을 쥔다.
  terminalAgentsWiring,
  // terminalAgentsWiring 뒤다: harness 탭의 cwd와 mentionItems를 쓴다.
  mentionsWiring,
  acpWidgetsWiring,
  workflowsWiring,
  flowsWiring,
  jobsWiring,
  // waits는 jobs 뒤다. event 전달과 다른 컴퓨터 명단, 터미널 route가 선 뒤에 걸린 기다림을 이어 건다.
  waitsWiring,
  lophnAgentExtensionsWiring,
  lophnAgentRuntimeWiring,
  sessionSnapshotsWiring,
  sessionLifecycleWiring,
  attentionWiring,
  terminalViewWiring,
  appCallsWiring,
  folderWiring,
  acpWiring,
  alwaysOnWiring,
  idleWiring,
  serverWiring,
  // 표를 합치는 schema step이 낸 step 목록의 맨 끝이어야 해서 이 위치다(schema-steps.lock.json).
  noticesWiring,
  // 전역 lophn을 workspace마다로 나눈다. data step이 기존 `agents.*`·`approvals.*` step(전역 lophn.md를 본다) 뒤에 돌아야 하고,
  // ledger step은 낸 step 목록의 끝에만 붙는다(schema-steps.lock.json). projects·apps 표가 있어야 해서 팀 schema 뒤다.
  lophnSplitWiring,
  // data step이 마지막이어야 한다. 앞선 옮기기 step이 다 끝난 뒤에 domains 표와 폴더를 거둔다.
  domainsRetireWiring,
  // router 뒤다: mail 명령의 본문 준비는 router의 쓰기 앞 처리기가 한다. 명단과 link(remote)는 부를 때 읽는다.
  mailWiring,
  a2aListsWiring,
  handoffWiring,
  // 기기 표의 ledger step이 낸 step 목록의 맨 끝이다(schema-steps.lock.json). data step(host key의 machine 표지)은 앞 step과 상관없다.
  remoteWiring,
  // project commands 표의 ledger step이 낸 step 목록의 맨 끝이다(schema-steps.lock.json). terminals·approvals·remote 뒤다.
  projectCommandsWiring,
  // worktrees 표와 sessions.worktree_id step을 낸다. projectCommandsWiring 뒤다.
  worktreesWiring,
  // 위치마다 연락처 file을 쓴다. ledger step이 없어 worktrees 뒤 어디든 된다.
  contactsWiring,
  // ui_surfaces 표의 ledger step을 낸다. surface 쓰기 앞 처리기(redaction, 본문 준비)는 가장 바깥이다(뒤의 agentMemoryWiring은 쓰기 앞 처리기가 없다).
  uiSurfacesWiring,
  // 목록 맨 뒤 wiring이라 새 ledger step을 낸다(schema-steps.lock.json의 끝과 같은 순서): grants 지우는 창, memory 항목, workflow 정의 id, sessions.harness 넓히기. 옛 memory file을 항목으로 옮기는 data step도 낸다.
  agentMemoryWiring,
];
