// module wiring이 서로를 import하지 않고 값을 주고받는 길. wiring을 아는 것은 assembly.ts와 core.ts뿐이고
// wiring은 이 file(과 module·protocol)만 가져간다.
//
// 구동 순서(core.ts의 open이 이 순서로 hook을 부른다. 같은 hook은 WIRINGS 순서대로다):
//   environment → assemble → schemaSteps·schemaStepsAfterTeams → migration → machine(machine.json) → dataSteps → operations
//   → prepare → openRuntime → records → build → API → start → ready → afterReady
// 종료 순서: closeIntake → server.stop → closeChildren → 감독 정지 → closeWork → runtime.close → stopped

import type { SdkPeer } from "../../../apps/sdk-status/status.ts";
import type { Clock, RandomSource, Result } from "../../../../base/mod.ts";
import type { AcpTabHandlers } from "../../../../protocol/acp/mod.ts";
import type { Frame, Id, Route } from "../../../../protocol/base/mod.ts";
import type {
  SettingDeclaration,
  SettingsReader,
} from "../../../../protocol/config/mod.ts";
import type { LophnEvents } from "../../../../protocol/events/lophn.ts";
import type { SharedProject } from "../../../../protocol/folder/mod.ts";
import type { ManifestBody } from "../../../../protocol/remote/carry.ts";
import type { RosterStatement } from "../../../../protocol/remote/roster.ts";
import type {
  SecretAttachPort,
  SecretStorePort,
} from "../../../../protocol/secrets/mod.ts";
import type {
  AuthenticatedContext,
  SchemaStep,
} from "../../../../protocol/server/mod.ts";
import type { BlobFieldDefinition } from "../../../../protocol/storage/mod.ts";
import type {
  ChildMessage,
  Diagnostic,
  RuntimeWakeKind,
} from "../../../../protocol/supervision/mod.ts";
import type { SessionActivities } from "../../../agent-sessions/activity.ts";
import type { AlwaysOn } from "../../../always-on/mod.ts";
import type { ApprovalsService } from "../../../approvals/approvals.ts";
import type { AnnotationDelivery } from "../../../apps/annotations/ports.ts";
import type { RemoteMachines } from "../../../apps/calls/forward.ts";
import type { createAppsControl } from "../../../apps/control.ts";
import type { EventDelivery } from "../../../apps/events/mod.ts";
import type {
  AppIntake,
  AppRewind,
  AppToolCallPath,
  AppViewSignal,
  BundleLocator,
  CallerDirectory,
  InvocationLedger,
} from "../../../apps/ports.ts";
import type { AppViews } from "../../../apps/views/mod.ts";
import type { AttentionCore } from "../../../attention/mod.ts";
import type { SettingsStore } from "../../../config/mod.ts";
import type { StatusSource, Telemetry } from "../../../diagnostics/mod.ts";
import type { ComponentCheck } from "../../../diagnostics/ports.ts";
import type { Bus, GatewayFrames } from "../../../events/mod.ts";
import type {
  CrossEvents,
  EventArrived,
  FolderReplica,
} from "../../../folder/ports.ts";
import type { HarnessAccountLaunch } from "../../../harness-accounts/launch.ts";
import type { HarnessRegistry } from "../../../harness-registry/mod.ts";
import type { HarnessHold, HostQueue } from "../../../host-queue/mod.ts";
import type { DataRoot } from "../../../install-and-update/mod.ts";
import type { createMcpAuthControl } from "../../../lophn-agent/extensions/mcp-auth-control.ts";
import type { createIssuerRequests } from "../../../lophn-agent/issuer-requests.ts";
import type { chooseCodexClientVersion } from "../../../lophn-agent/providers/codex-version.ts";
import type { LiveTurns } from "../../../lophn-agent/run-loop/live-turns.ts";
import type { Queue } from "../../../lophn-agent/run-loop/queue.ts";
import type { BodyPrepare } from "../../../lophn-agent/session/message-body.ts";
import type { RewindFilesDeps } from "../../../lophn-agent/session/rewind/files.ts";
import type { GuiSurfaces } from "../../../lophn-agent/surfaces/ports.ts";
import type { createQuestionWaits } from "../../../lophn-agent/tools/questions/mod.ts";
import type { MachineIdentity } from "../../../machine/mod.ts";
import type { ObjectGraphMain } from "../../../object-graph/ports.ts";
import type { PluginHooks } from "../../../plugins/hooks/mod.ts";
import type {
  PluginBackends,
  PluginFailures,
  PluginHost,
  PluginLogs,
  PluginReports,
  PluginValues,
} from "../../../plugins/mod.ts";
import type { ProjectCommandRuntime } from "../../../projects/commands/mod.ts";
import type { WorktreeService } from "../../../projects/worktrees/mod.ts";
import type { MailInbox } from "../../../remote/mail-entry.ts";
import type { PhoneLink, RemoteSkillSync } from "../../../remote/mod.ts";
import type { RunService } from "../../../runs/mod.ts";
import type { BrowserVault, SecretStore } from "../../../secrets/mod.ts";
import type { ShellCapabilities } from "../../../server/control/capability.ts";
import type {
  CredentialRegistry,
  OperationPolicy,
} from "../../../server/identity/mod.ts";
import type {
  ApiServer,
  FileStreamHandler,
  HostLink,
  MemoryHandler,
  ReadHandler,
  UploadHandler,
} from "../../../server/mod.ts";
import type {
  BlobPrepareCall,
  BlobPrepareRelay,
  BufferGauge,
  PreparedRelayResult,
} from "../../../storage/blobs/prepare-relay.ts";
import type { KnownSecretMatch, Writer } from "../../../storage/ledger/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import type { createSupervisor } from "../../../supervision/responsiveness/mod.ts";
import type { HarnessMembers } from "../../../terminal-agents/member.ts";
import type {
  HarnessCatalogManager,
  HarnessSettings,
  TerminalAgents,
} from "../../../terminal-agents/mod.ts";
import type { TerminalView } from "../../../terminal-view/mod.ts";
import type { PersonEnv, Terminals } from "../../../terminals/ports.ts";
import type { FlowEventRegistry } from "../../../workflows/event-subscriptions.ts";
import type { createWorkflowService } from "../../../workflows/mod.ts";
import type { WorkflowFlows } from "../../../workflows/ports.ts";
import type { CoreOptions } from "../core.ts";
import type { Assembled } from "../registration.ts";
import type { CoreRuntime } from "../runtime.ts";
import type { FolderEnvironment, FolderPorts } from "./folder.ts";
import type { NoticeRecorder } from "./notices.ts";

// core가 켜질 때 한 번, 제품 판을 data root의 마지막 판과 견준 결과다(notices wiring이 afterReady에서 낸다).
// changed: 판이 바뀐 기동(`lophn_updated` 기록을 남겼다). from: 바뀌기 전 판, 모르면(새 data root, 판을 적지 않던 옛 data root) null.
// sdksChanged: 설치된 SDK 판이 마지막 기동과 달랐다(제품 판이 같아도 true일 수 있다).
export type ProductStart = {
  version: string;
  from: string | null;
  changed: boolean;
  sdksChanged: boolean;
};
export type ProductStartListener = (
  start: ProductStart,
) => Promise<void> | void;

export { createProductRedactor } from "../../../../base/redaction/mod.ts";
// worker 통로와 제품 redactor를 가져오는 단일 import 지점이다. 위치가 옮겨지면 여기 두 줄만 고친다.
export { createWorkerChannel } from "../../../supervision/responsiveness/mod.ts";

export type Supervisor = ReturnType<typeof createSupervisor>;
export type AppsControl = Awaited<ReturnType<typeof createAppsControl>>;
export type McpAuthControl = ReturnType<typeof createMcpAuthControl>;
export type IssuerRequests = ReturnType<typeof createIssuerRequests>;
export type { BlobPrepareCall, CoreRuntime, RewindFilesDeps };

export type BlobRead = {
  deps: {
    fields: readonly BlobFieldDefinition[];
    read(
      hash: string,
      offset: number,
      length: number,
    ): Promise<Result<{ hash: string; sizeBytes: number; bytes: Uint8Array }>>;
  };
  use(read: BlobPrepareRelay["readBytes"]): void;
};

// blob 준비·읽기 중계. I/O worker로 바이트를 넘기고 준비 결과를 writer에도 알린다.
export type BlobRelay = {
  callbacks: {
    onMessage(message: ChildMessage): void;
    onFrame(frame: Frame): void;
  };
  failPending(message: string): void;
  prune(nowMs: number): void;
  live: BlobPrepareRelay["live"];
  prepare(call: BlobPrepareCall): Promise<Result<PreparedRelayResult>>;
  readBytes: BlobPrepareRelay["readBytes"];
};

// 종료 단계가 관측한 정지 조건. 세 개가 모두 참일 때만 정지 유지보수가 돈다.
export type StoppedConditions = {
  preparationsBlocked: boolean;
  commandsBlocked: boolean;
  writerStopped: boolean;
};

// platform/io child가 보내는 message·frame을 받는 쪽. 여러 wiring이 하나씩 올린다.
export type IoListener = {
  onMessage?(message: ChildMessage): void;
  onFrame?(frame: Frame): void;
  onEnd?(): void;
};
export const IO_ENDED = "I/O worker가 끝나 요청이 끝나지 못했다";

export type Built = {
  // 쓰기 앞 처리기. WIRINGS 순서로 접는다(앞이 안쪽).
  writer?: (inner: Writer) => Writer;
  memory?: Iterable<readonly [string, MemoryHandler]>;
  uploads?: Iterable<readonly [string, UploadHandler]>;
  fileStreams?: Iterable<readonly [string, FileStreamHandler]>;
  // `overlayReads` 같은 덧씌우기. runtime이 연 read 등록에 더한다.
  reads?: (reads: Map<string, ReadHandler>) => void;
};

type Wiring = {
  name: string;
  // migration에 더한다. 팀 schema보다 앞(ledger, credential)과 뒤(settings, secret). 순서가 이력이다.
  schemaSteps?: readonly SchemaStep[];
  schemaStepsAfterTeams?: readonly SchemaStep[];
  // ledger 밖 data root 파일의 모양을 바꾸는 step. 소유 concern이 낸다. id로 적용 여부를 본다.
  dataSteps?: readonly DataStep[];
  // assemble(options.teams, env)의 환경에 합쳐 넘긴다.
  environment?(ctx: WiringContext): Record<string, unknown>;
  // CredentialRegistry의 operation 정책.
  operations?(
    ctx: WiringContext,
  ): readonly OperationPolicy[] | Promise<readonly OperationPolicy[]>;
  // runtime이 열리기 전에 ctx의 칸(io, registry, blobRead, statusSource 등)을 채운다.
  prepare?(ctx: WiringContext): void;
  // runtime이 열린 뒤 ledger에 기록할 core 안 machine 자격. 하나라도 실패하면 구동기가 runtime을 닫는다.
  records?(ctx: WiringContext): readonly AuthenticatedContext[];
  // runtime이 열린 뒤, API를 열기 전.
  build?(ctx: WiringContext): Result<Built> | Promise<Result<Built>>;
  // API와 platform/io가 뜬 뒤. 실패하면 구동기가 API와 runtime을 닫고 오류를 돌려준다.
  start?(ctx: WiringContext): Promise<Result<void>>;
  // ready가 참이 된 뒤.
  afterReady?(ctx: WiringContext): Promise<void>;
  // 종료 1단계: server.stop 앞. 구독·감시·worker 통로를 정리한다.
  closeIntake?(): Promise<void> | void;
  // 종료 2단계: server.stop 뒤, 감독 정지 앞.
  closeChildren?(): Promise<void> | void;
  // 종료 3단계: 감독 정지 뒤, writer 닫기 앞. timer와 진행 중 일을 마친다.
  closeWork?(): Promise<void> | void;
  // 종료 마지막: writer가 닫힌 뒤. "handled"를 돌려주면 뒤 wiring은 부르지 않는다.
  stopped?(
    ctx: WiringContext,
    conditions: StoppedConditions,
  ): Promise<"handled" | void>;
};
// wiring마다 core 한 번의 기동에 쓸 상태를 닫힘 안에 가진다.
export type WiringFactory = () => Wiring;

// 늦게 생기는 칸. 읽을 때 아직 없으면 오류가 난다. 채우는 쪽은 `provide`, 있을 때만 보려면 `peek`.
type Late = {
  assembled: Assembled;
  allRoutes: readonly Route[];
  schemaSteps: readonly SchemaStep[];
  // 이번 기동에서 migration이 적용한 step 수.
  migrationsApplied: number;
  ledgerId: string;
  // 기동이 data step 전에 낸다.
  machine: MachineIdentity;
  epoch: string;
  eventNames: readonly string[];
  operations: readonly OperationPolicy[];
  statusSource: StatusSource;
  // I/O worker의 diagnostics ingress에 한 줄 쓴다. 기한 안에 받아 적었으면 true, 못 썼으면 false다.
  diagnosticsWrite: (diagnostic: Diagnostic) => Promise<boolean>;
  blobRead: BlobRead;
  registry: CredentialRegistry;
  io: Supervisor;
  appsSupervision: Supervisor;
  runtime: CoreRuntime;
  // control `connect {client: shell}`이 발급한 capability. shell main만 받는 값 route(logins/release)가 확인한다.
  shellCapabilities: ShellCapabilities;
  knownSecrets: KnownSecretMatch;
  blobRelay: BlobRelay;
  blobBuffer: BufferGauge;
  bodyPrepare: BodyPrepare;
  prepareRelay: (call: BlobPrepareCall) => Promise<Result<PreparedRelayResult>>;
  appsControl: AppsControl;
  rewindFiles: RewindFilesDeps;
  // ui-surfaces가 낸다. harness GUI 탭 session의 surface가 지나는 길.
  guiSurfaces: GuiSurfaces;
  mcpAuthControl: McpAuthControl;
  // OAuth 발급자 요청 대기열이다. provider 로그인 wiring이 내고 MCP OAuth와 provider 갱신이 같이 쓴다.
  issuerRequests: IssuerRequests;
  codexClient: ReturnType<typeof chooseCodexClientVersion>;
  // provider 로그인 wiring이 낸다. 이을 provider id(끊은 정의는 같은 id)다. agent의 provider 요청이 쓴다.
  providerFreshId: (
    who: AuthenticatedContext,
    key: string,
  ) => Promise<Result<string>>;
  server: ApiServer;
  // 모든 wiring의 bytes route handler. API server와 기기 `call`(remote)이 같은 것을 쓴다.
  uploads: ReadonlyMap<string, UploadHandler>;
  fileStreams: ReadonlyMap<string, FileStreamHandler>;
  shutdown: () => Promise<void>;
  // config가 낸다. 선언 목록은 assembly.ts가 각 단위의 선언을 모아 넣는다.
  settings: SettingsReader;
  settingDeclarations: readonly SettingDeclaration[];
  // config가 낸다. 사람의 결정이 Settings 값을 고칠 때만 쓴다.
  settingsUpdate: SettingsStore["update"];
  // secrets가 낸다.
  secretStore: SecretStorePort &
    Pick<SecretStore, "hold" | "release" | "names">;
  secretAttach: SecretAttachPort;
  // secrets가 낸다. browser profile 정의와 저장 login metadata(`browser-vault.json`).
  browserVault: BrowserVault;
  // secrets가 낸다. 다른 컴퓨터가 낸 vault(`browser_vault/exchange`의 답)를 login 값 쓰기와 한 줄로 합친다.
  mergeBrowserVault: (answer: unknown) => Promise<Result<boolean>>;
  // secrets가 낸다. 이 컴퓨터의 browser vault(값 포함)를 carry 암호화 봉투용으로 읽는다.
  exportBrowserVault: () => Promise<Result<unknown>>;
  // events가 낸다.
  bus: Bus;
  // Bus 밖 frame을 연결된 Gateway client 하나에 보낸다.
  gateway: GatewayFrames;
  // approvals가 낸다. tool gate와 turn 안 request.
  approvals: ApprovalsService;
  // apps가 받는 것. callerDirectory는 apps가 lophn-agent session 표로 채우고, releases(bundleLocator)가 채운다.
  // 없으면 apps wiring이 "아직 없음"이나 대체 구현으로 돈다.
  callerDirectory: CallerDirectory;
  // 다른 컴퓨터의 event로 연 job의 session을 열기 직전에 표시한다(jobRunStarted가 표에 쓰기 전에 turn이 도는 틈을 닫는다).
  markRemoteSession: (session: Id<"ses">) => void;
  bundleLocator: BundleLocator;
  appViewSignal: AppViewSignal;
  // apps가 낸다. releases-problems(activation)와 workspaces-sessions(rewind)가 쓴다.
  appIntake: AppIntake;
  // 앱 tool 호출 길. runs가 앱 tool을 부른다.
  appCallPath: AppToolCallPath;
  // apps가 낸다. 앱 화면의 view 표. remote가 폰 연결이 닫힐 때 그 기기의 view를 지운다.
  appViews: AppViews;
  // apps가 낸다. 앱 event(와 core가 낼 event `lophn`)를 구독 앱에 넘긴다.
  eventDelivery: EventDelivery;
  // `lophn-events` wiring가 낸다. route 밖에서 `lophn` event를 내는 곳이 쓴다.
  lophnEvents: LophnEvents;
  invocationLedger: InvocationLedger;
  appRewind: AppRewind;
  // annotations가 받는 것. Router(workspaces-sessions)가 annotationDelivery를 채운다. 없으면 보내기는 unavailable이다.
  annotationDelivery: AnnotationDelivery;
  // lophn-agent runtime이 낸다. 메모리 queue 하나를 Router와 turn source가 나눠 쓴다.
  queue: Queue;
  // lophn-agent runtime이 낸다. 대기 pump에 새 일이 생겼음을 감독 pipe로 알린다.
  wakeAgentRuntime: (kind: RuntimeWakeKind) => void;
  // host-queue wiring이 낸다. core가 shell에 시킬 일(탭 열기·닫기·보이기, browser 호출)의 메모리 queue다.
  hostQueue: HostQueue;
  // host-queue wiring이 낸다. shell main과의 `/host-link` 연결이다. 다른 wiring이 붙었는지 보고 닫힘을 듣는다.
  hostLink: HostLink;
  // terminal-agents wiring이 낸다. 터미널 coding agent의 tracker, GUI handle, coding session 목록과 대화다. acp·session-lifecycle·
  // 터미널 보기·extension host(`acpOpened`)가 쓴다.
  terminalAgents: TerminalAgents;
  // terminal-agents wiring이 낸다. Settings › Coding agents의 harness 감지 결과다. agent의 TUI handoff가 설치된 것만 고르는 데 쓴다.
  codingDetection: HarnessSettings;
  // terminal-view wiring이 낸다. 폰이 보는 coding session 터미널의 최신 화면과 보는 principal의 lease다.
  terminalView: TerminalView;
  // terminals wiring이 낸다. core가 띄운 PTY host의 터미널이다. route handler, coding agent tracker, 폰의 터미널 보기가 쓴다.
  terminals: Terminals;
  // terminals wiring이 낸다. 사람의 login shell env와 `lophn` 경로다. 터미널과 extension host가 띄우는 CLI가 쓴다.
  personEnv: PersonEnv;
  // harness-runners wiring이 낸다. 터미널 coding agent의 GUI 전환 handler와 daemon-level catalog cache다.
  harnessGuiTabs: () => AcpTabHandlers | null;
  harnessCatalog: HarnessCatalogManager;
  // 폰이 터미널에 글을 칠 수 있는 principal인지 정한다. 기기마다의 허락을 아는 쪽이 채우고, 채워지지 않았으면 입력은 늘 forbidden이다.
  // `ctx.peek`로만 읽는다.
  terminalInputGrant: (principal: string) => boolean;
  // remote가 낸다. 기기 principal의 kind
  deviceKind: (principal: string) => "phone" | "computer" | null;
  // remote가 낸다. 명단에 있는 폰 목록(폰 carry custodian 표시용).
  phoneDevices: () => { id: Id<"dev">; name: string }[];
  // remote가 낸다. 오프라인 custodian 너머로 browser vault를 옮기는 종단간 암호화·복호화.
  vaultCarryCrypto: {
    recipients(): { device: Id<"dev">; key: string }[];
    encrypt(
      machine: Id<"mch">,
      writtenAt: string,
      payload: unknown,
    ): string | null;
    decrypt(origin: Id<"mch">, text: string): unknown | null;
  };
  // remote가 낸다. 기기에 `request`를 보내고 답을 기다린다. `primary()`는 기준 폰의 기기 id(없으면 null)다.
  phoneLink: {
    call: PhoneLink["call"];
    primary(): Promise<Result<string | null>>;
  };
  // harness wiring이 낸다. host-queue wiring이 `tabs/open`의 tui에서 부른다(판정과 hold).
  harnessHold: HarnessHold;
  // harness wiring이 낸다. 터미널 GUI 탭의 팀원 session을 열고 그 queue와 turn을 다룬다(terminal-agents가 쓴다). `isMember`는 화면에
  // 내는 Bus가 팀원 session의 event를 거르는 데 쓴다.
  harnessMembers: HarnessMembers & { isMember(session: string): boolean };
  // harness-accounts wiring이 낸다. lophn이 띄우는 Claude Code·Codex의 계정 폴더 env다.
  harnessAccounts: HarnessAccountLaunch;
  // terminal-agents가 prepare에서 낸다. 터미널 탭이 알아보고 hook을 놓고 신호를 읽는 harness의 목록(내장과 켜진 plugin의 것).
  harnessRegistry: HarnessRegistry;
  // approvals가 낸다. 답 없는 질문의 기다림(메모리).
  questionWaits: ReturnType<typeof createQuestionWaits>;
  // session 기록마다 접은 활동(roadmap `session-activity.md`). 탭(GUI·TUI)이 보고하고 snapshot·팀원 목록·자리 식별이 읽는다.
  sessionActivity: SessionActivities;
  // session-snapshots가 낸다. agent runtime이 보낸 쓰는 중인 model 글과 도는 turn의 active를 받아 snapshot의
  // `writing`·`elapsed`를 든다.
  liveTurns: LiveTurns;
  // API server가 쓰는 쓰기 앞 처리기를 모두 접은 writer다. core 안에서 command를 내는 곳은 날 writer(runtime.writer)가 아니라
  // 이것을 써야 사람이 낸 것과 같은 층(commit 뒤 Bus, 본문 준비, queue 적용)을 지난다. 층이 다 생긴 뒤에 채워지므로 부를 때 읽는다.
  writer: Writer;
  // runs와 workflows가 낸다. jobs가 차례마다 run을 열고 instance를 시작할 때 쓴다.
  runService: RunService;
  workflowService: ReturnType<typeof createWorkflowService>;
  // flows wiring이 낸다. workflows wiring이 먼저 만들어지므로 부를 때 읽는다.
  flowHost: WorkflowFlows;
  // jobs wiring이 낸다. 비영속 flow onEvent 메모리 구독 표다(flows wiring이 부를 때 읽는다).
  flowEvents: FlowEventRegistry;
  // notices wiring이 낸다. program이 사람에게 남기는 기록을 쓴다. 다른 wiring이 부를 때 읽는다.
  noticeRecorder: NoticeRecorder;
  // attention wiring이 낸다. 기기 목록과 push 보내기를 꽂고(`bindPush`) 기기가 끊길 때 보고를 지운다(`forgetReporter`). 터미널
  // coding agent의 계기(`signal`)와 못 본 끝 지우기(`dismiss`)는 terminal-agents가 부른다.
  attention: AttentionCore;
  // always-on wiring이 낸다. 이 기계의 "늘 켜 둠" 표시와 OS가 답한 사실. idle-exit가 표시를 읽는다.
  alwaysOn: AlwaysOn;
  // apps가 낸다. 폴더 교환이 앱 DB와 sync log에 닿는 길(받은 변경 적용, held 풀기, write 줄 쥐기).
  folderPorts: FolderPorts;
  // folder가 prepare에서 낸다. 뒤 계획이 `machine.environment`에 자기 section을 등록한다.
  folderEnvironment: FolderEnvironment;
  // remote가 낸다. 폴더의 명단 file이 싣는 이 컴퓨터의 명단 statement와, 다른 컴퓨터의 명단 file을 합치는 길. 주소(reach)는
  // 폴더로 오가지 않는다. remote가 꺼져 있거나 자기 항목이 없으면 statements는 null이다. 받은 것은 명단 규칙이 스스로 거른다.
  rosterCarry: {
    statements(): RosterStatement[] | null;
    receive(statements: readonly RosterStatement[]): Promise<Result<void>>;
  };
  // remote가 낸다. 이 컴퓨터의 명단 서명 key로 manifest 글을 만든다. key가 없으면 null이다.
  manifestSign: (body: ManifestBody) => string | null;
  // remote가 낸다. 앞에 없는 폰을 보이지 않는 push로 깨워 이 컴퓨터와 나르게 한다. folder가 자기 manifest를 새로 낼 때 부른다.
  phoneWake: () => void;
  // remote가 낸다. 명단 view에서 그 machine의 컴퓨터 항목이 하나뿐일 때 그 서명 key. 없거나 둘 이상이면 null이다.
  computerSigningKey: (machine: string) => string | null;
  // remote가 낸다. 그 machine의 컴퓨터가 이 컴퓨터에서 터미널 입력을 허락한 기기인가(명단 view에 그 machine의 컴퓨터 항목이 하나뿐일
  // 때만). 따라가기가 묻지 않는 컴퓨터를 가른다.
  computerGranted: (machine: string) => boolean;
  // remote가 낸다. 그 machine의 컴퓨터가 정해진 빼기로 빠졌고, 그 이름의 컴퓨터도 정해지지 않은 빼기도 지금 없다. 받는 자리가
  // 하위 폴더를 지우는 때다.
  computerRemoved: (machine: string) => boolean;
  // remote가 낸다. 그 machine의 컴퓨터가 이 컴퓨터의 명단에 더 없다: 정해진 빼기로 빠졌거나, 이 컴퓨터가 명단에서 빠져 옛 명단을
  // 버렸다. 명단을 아직 읽지 못했으면 거짓이다. 그 컴퓨터와 이어진 팀원과 낼 mail을 닫는 때다.
  computerGone: (machine: string) => boolean;
  // folder가 낸다. link·폰·거울이 가져온 file을 받는 `computers` 폴더의 자리.
  folderReplica: FolderReplica;
  // folder가 낸다. `computers` 폴더의 자기 하위 폴더에 file을 둔 다른 wiring(handoff note)이 나르기(manifest 쓰기와 거울)를 깨운다.
  folderCarry: { kick(): void };
  // folder가 낸다. 다른 기계에도 알릴 앱 event를 event file로 쓴다.
  crossEvents: CrossEvents;
  // folder가 낸다. 앱 process가 새로 떠 일을 받는다(apps가 시작 사실을 남긴 뒤 부른다). 앱이 없어서 물러난 그 앱의 폴더 내보내기와
  // 읽기를 바로 다시 한다.
  folderAppStarted: (app: Id<"app">) => void;
  // folder가 낸다. 다른 기계의 `across_machines` event를 이 기계가 냈다고 적는다(늦은 길과 연결이 한 표로 한 번만 낸다). 새 줄이면 true.
  crossSeen: (origin: Id<"mch">, app: Id<"app">, id: string) => Result<boolean>;
  // apps가 낸다. 다른 기계에서 온 event를 이 기계에서 낸다.
  eventArrived: EventArrived;
  // apps가 낸다. 다른 컴퓨터의 앱 event를 구독으로 선언한 active 앱(active release)과 그 컴퓨터 이름. remote가 그 컴퓨터에 구독을 건다.
  appMachineSubscriptions: () => { app: Id<"app">; machines: string[] }[];
  // remote가 낸다. 명단의 다른 컴퓨터를 부른다: 이름 풀기와 그 기계로 route 하나 넘기기(`by`는 부른 자격에서 정한 요청한 쪽이다).
  machineLinks: RemoteMachines;
  // remote가 낸다. 다른 컴퓨터 앱의 배포된 public skill 캐시를 동기화하고 정리한다.
  remoteSkills: RemoteSkillSync;
  // remote가 낸다. 붙은 그 컴퓨터가 이 컴퓨터의 carry file(path) 가운데 몇 개를 들었나. 붙어 있지 않거나 묻지 못하면 null이다.
  carryHeldBy: (
    machine: Id<"mch">,
    paths: readonly string[],
  ) => Promise<number | null>;
  // remote가 낸다. 이 기계의 정렬된 relay URL 목록(Hub 먼저, remote.relay 마지막). 기계 기록 `record.json`이 싣는다.
  remoteRelays: () => string[];
  // projects가 낸다. 기계 기록에 싣는 이 기계의 git project 목록과, 다른 컴퓨터의 목록이 바뀌었을 때 자동 match를 다시 돌리기.
  projectMatching: { shared(): SharedProject[]; peersChanged(): void };
  // folder가 낸다. 기계 기록을 다시 쓰기와, 폴더로 받은 다른 기계의 기록에 실린 git project 목록·lophn 판.
  machineRecords: {
    publish(): void;
    projects(): { machine: Id<"mch">; projects: SharedProject[] }[];
    lophnVersion(machine: Id<"mch">): string | null;
    // 같은 앱을 들인 다른 기계가 앱 기록에 실은 SDK 판과 home의 마지막 결정(SDK 상태가 읽는다).
    sdkPeers(app: string): SdkPeer[];
  };
  // mail이 낸다. 다른 컴퓨터에서 온 mail 하나를 적용하는 입구다. link의 `a2a/mail`과 폴더 길이 같이 쓴다. origin이 명단의 컴퓨터가
  // 아니면 forbidden이고, 그 컴퓨터의 터미널 입력 허락이 받은 session의 skip을 정한다.
  mailInbox: MailInbox;
  projectCommandRuntime: ProjectCommandRuntime;
  worktrees: WorktreeService;
  // object-graph wiring이 build에서 낸다. 정리(cleanup)와 owned 표는 다른 wiring이 build에서 등록한다.
  objects: ObjectGraphMain;
  // plugins가 낸다. 기계가 가진 plugin의 목록(켜진 것과 검사를 지난 기여), backend process, 실패·log file, 값의 메모리 표,
  // 창이 보고한 등록(`plugins/slots`가 읽는다).
  pluginHost: PluginHost;
  pluginBackends: PluginBackends;
  pluginFailures: PluginFailures;
  pluginLogs: PluginLogs;
  pluginValues: PluginValues;
  pluginReports: PluginReports;
  // 세 지점(`session.opening`, `turn.starting`, `tool.before`)의 hook이다. harness 탭·background와 열기가 부른다.
  pluginHooks: PluginHooks;
};

const LATE_KEYS: Record<keyof Late, true> = {
  assembled: true,
  allRoutes: true,
  schemaSteps: true,
  migrationsApplied: true,
  ledgerId: true,
  machine: true,
  epoch: true,
  eventNames: true,
  operations: true,
  statusSource: true,
  diagnosticsWrite: true,
  blobRead: true,
  registry: true,
  io: true,
  appsSupervision: true,
  runtime: true,
  shellCapabilities: true,
  knownSecrets: true,
  blobRelay: true,
  blobBuffer: true,
  bodyPrepare: true,
  prepareRelay: true,
  appsControl: true,
  rewindFiles: true,
  guiSurfaces: true,
  mcpAuthControl: true,
  issuerRequests: true,
  codexClient: true,
  providerFreshId: true,
  server: true,
  uploads: true,
  fileStreams: true,
  shutdown: true,
  settings: true,
  settingDeclarations: true,
  settingsUpdate: true,
  secretStore: true,
  secretAttach: true,
  browserVault: true,
  mergeBrowserVault: true,
  exportBrowserVault: true,
  phoneDevices: true,
  vaultCarryCrypto: true,
  bus: true,
  gateway: true,
  approvals: true,
  callerDirectory: true,
  markRemoteSession: true,
  bundleLocator: true,
  appViewSignal: true,
  appIntake: true,
  appCallPath: true,
  appViews: true,
  eventDelivery: true,
  lophnEvents: true,
  invocationLedger: true,
  appRewind: true,
  annotationDelivery: true,
  queue: true,
  wakeAgentRuntime: true,
  hostQueue: true,
  hostLink: true,
  terminalAgents: true,
  codingDetection: true,
  terminalView: true,
  terminals: true,
  personEnv: true,
  harnessGuiTabs: true,
  harnessCatalog: true,
  terminalInputGrant: true,
  deviceKind: true,
  phoneLink: true,
  harnessHold: true,
  harnessMembers: true,
  harnessAccounts: true,
  harnessRegistry: true,
  questionWaits: true,
  sessionActivity: true,
  liveTurns: true,
  writer: true,
  runService: true,
  workflowService: true,
  flowHost: true,
  flowEvents: true,
  noticeRecorder: true,
  attention: true,
  alwaysOn: true,
  folderPorts: true,
  folderEnvironment: true,
  rosterCarry: true,
  manifestSign: true,
  phoneWake: true,
  computerSigningKey: true,
  computerGranted: true,
  computerRemoved: true,
  computerGone: true,
  folderReplica: true,
  folderCarry: true,
  crossEvents: true,
  folderAppStarted: true,
  crossSeen: true,
  eventArrived: true,
  appMachineSubscriptions: true,
  machineLinks: true,
  remoteSkills: true,
  carryHeldBy: true,
  remoteRelays: true,
  projectMatching: true,
  machineRecords: true,
  mailInbox: true,
  projectCommandRuntime: true,
  worktrees: true,
  objects: true,
  pluginHost: true,
  pluginBackends: true,
  pluginFailures: true,
  pluginLogs: true,
  pluginValues: true,
  pluginReports: true,
  pluginHooks: true,
};

export type WiringContext = {
  readonly options: CoreOptions;
  readonly clock: Clock;
  readonly random: RandomSource;
  readonly root: DataRoot;
  readonly ledgerPath: string;
  // 이 process의 구조화 log·trace·metric. console.error 대신 telemetry.logger를 쓴다.
  readonly telemetry: Telemetry;
  // 구동기가 쓴다. status와 restore가 읽는다.
  ready: boolean;
  stopped: boolean;
  // platform/io child의 message를 받을 쪽. build에서 올리고 supervision이 io를 시작할 때 묶는다.
  readonly ioListeners: IoListener[];
  // 구성 요소 점검. owner마다 build에서 더하고 diagnostics가 status를 낼 때 모두 돌린다.
  readonly componentChecks: ComponentCheck[];
  // 제품 판을 견준 뒤 부를 쪽. 다른 wiring이 build·start에서 올리고 notices wiring이 afterReady에서 부른다(올린 순서대로, 하나가 던져도 나머지를 부른다).
  readonly productStartListeners: ProductStartListener[];
  readonly peek: Readonly<Partial<Late>>;
  provide<K extends keyof Late>(key: K, value: Late[K]): void;
} & Readonly<Late>;

export function createWiringContext(base: {
  options: CoreOptions;
  clock: Clock;
  random: RandomSource;
  root: DataRoot;
  ledgerPath: string;
  telemetry: Telemetry;
}): WiringContext {
  const slots: Partial<Late> = {};
  const ctx = {
    ...base,
    ready: false,
    stopped: false,
    ioListeners: [],
    componentChecks: [],
    productStartListeners: [],
    peek: slots,
    provide<K extends keyof Late>(key: K, value: Late[K]) {
      slots[key] = value;
    },
  };
  for (const key of Object.keys(LATE_KEYS) as (keyof Late)[]) {
    Object.defineProperty(ctx, key, {
      enumerable: true,
      get() {
        if (!(key in slots)) throw new Error(`wiring slot not ready: ${key}`);
        return slots[key];
      },
    });
  }
  return ctx as unknown as WiringContext;
}
