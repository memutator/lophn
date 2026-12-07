import type { Result } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/mod.ts";
import type { RemoteWorkspace } from "../../protocol/lophn-agent/calls.ts";
import type {
  PermissionMode,
  TurnOutcome,
} from "../../protocol/lophn-agent/mod.ts";
import type { AgentAddress } from "../../protocol/lophn-agent/workspaces.ts";
import type { Input, Output } from "../../protocol/server/mod.ts";
import type {
  CallableAgentOption,
  SessionOpenMode,
  WorkflowCheckpoint,
  WorkflowExportFile,
  WorkflowInstance,
  WorkflowTask,
  workflowCheckpointUpsert,
  workflowInstanceApply,
  workflowInstanceCreate,
  workflowInstanceRead,
} from "../../protocol/workflows/mod.ts";

// workflows 폴더의 하위 폴더 하나. declaration은 workflow.yaml의 글(없으면 null)이다.
export type DefinitionFile = {
  name: string;
  id?: string; // ledger가 이 폴더에 준 정의 id(`workflow_definitions`)
  folder?: string; // workflow 폴더의 절대 경로(편집기 탭에서 workflow.md·flow.ts·workflow.yaml을 열 때 쓴다)
  declaration: string | null;
  flow: boolean; // flow.ts가 있다
  has_doc?: boolean; // workflow.md가 있다
  doc?: string | null;
  flow_code?: string | null;
  artifacts: { static: boolean; instance: boolean };
};

// 설치된 @lophn/flow SDK의 최신 판과 지원 하한.
export type FlowSdkInfo = {
  current: string;
  supported_from: string;
};

// 정의 id를 푸는 동기 reader다. id는 ledger 표(`workflow_definitions`)에 있다. writer·reader Worker 안의 선언(`workflowObjects`)과 tx port가 쓴다.
// 구현은 조립(wiring/workflows-files.ts)이 끼운다.
export type WorkflowDirectory = {
  // (project id, 이름)의 정의 id. lophn이 아직 못 본 폴더면 null.
  idOf(project: string, name: string): string | null;
  // id의 정의 자리. 없으면 null. 폴더가 아직 있는지는 보지 않는다.
  where(id: string): { project: string; name: string } | null;
  // project의 이름(사람이 보는 `<project 이름>/<name>`의 앞). 모르면 null.
  projectName(project: string): string | null;
  // 폴더가 있는 정의 전부(declaration은 workflow.yaml의 글, 못 읽으면 건너뛴다). file 안의 값을 찾는 선언이 쓴다.
  definitions(): readonly {
    id: string;
    project: string;
    name: string;
    declaration: string;
  }[];
};

// 정의 id를 쓰는 길이다(main thread). 구현은 조립이 ledger를 짧게 열어 끼운다.
export type WorkflowDefinitions = {
  // 폴더가 있는 정의에 id를 준다. 이미 준 이름은 그 id 그대로다.
  ensure(
    project: string,
    names: readonly string[],
  ): Result<Record<string, string>>;
  // 폴더 이름을 바꾼 뒤 id의 이름 칸을 맞춘다.
  rename(project: string, from: string, to: string): Result<void>;
  // id의 정의 자리. 없으면 null.
  where(id: string): { project: string; name: string } | null;
};

// 구현은 wf-decl-reader가 끼운다.
export type WorkflowFiles = {
  list(project: Id<"prj">): Promise<Result<DefinitionFile[]>>;
  flowSdkInfo?(): Promise<FlowSdkInfo>;
  rename?(project: Id<"prj">, from: string, to: string): Promise<Result<void>>;
  remove?(project: Id<"prj">, name: string): Promise<Result<void>>;
  exportBundle?(
    project: Id<"prj">,
    name: string,
  ): Promise<Result<WorkflowExportFile[]>>;
  importBundle?(
    project: Id<"prj">,
    name: string,
    files: readonly WorkflowExportFile[],
    options?: { overwrite?: boolean },
  ): Promise<Result<{ files_written: number }>>;
  writeDeclaration?(
    project: Id<"prj">,
    name: string,
    declaration: string,
  ): Promise<Result<void>>;
};

export type WorkflowProjects = {
  // prj id 또는 project 이름. 없으면 not_found, 이름이 여럿이면 invalid_input.
  resolve(ref: string): Promise<Result<{ id: Id<"prj">; name: string }>>;
  nameOf(project: Id<"prj">): Promise<Result<string>>;
};

export type StepTurn = {
  // null이면 아직 가져가지 않았다.
  turn: Id<"trn"> | null;
  state: "running" | "finished" | null;
  outcome: TurnOutcome | null;
};

export type WorkflowTurns = {
  // 그 session에서 도는 turn이 있으면 멈춘다. 이미 끝났으면 ok.
  stopSession(session: Id<"ses">): Promise<Result<void>>;
  // 그 session이 받은 이 instance·task의 workflow call 가운데 가장 나중 것. 그런 call이 없으면 null.
  stepTurn(
    session: Id<"ses">,
    instance: Id<"wfi">,
    task: string,
  ): Promise<Result<StepTurn | null>>;
  // 그 session이 그 task를 하고 있는데 열린 call 행이 없다(재시작, 사람이 멈춘 session을 다시 돌림). 그 turn의 끝 결과가 task를 끝내도록 행을 다시 만든다.
  // 이미 열린 행이 있으면 아무것도 하지 않는다.
  adoptCall?(input: {
    session: Id<"ses">;
    instance: Id<"wfi">;
    task: string;
    unattended: boolean;
  }): Promise<Result<void>>;
  // 그 session이 보낸 열린(accepted) agent_calls 개수. worker 응답을 기다리는 중에는 stall로 보지 않는다.
  openOutgoingCalls(session: Id<"ses">): Promise<Result<number>>;
  // 선택: 그 session의 가장 최근 turn 상태(재시작 시 human step turn이 끊겼는지 판별하는 데 쓴다).
  lastTurn?(session: Id<"ses">): Promise<Result<StepTurn | null>>;
  // 선택: 그 session에 실행 중인 turn이 있는지.
  isTurnRunning?(session: Id<"ses">): Promise<Result<boolean>>;
  // 선택: 그 session에 다음 turn을 열 미소비 메시지가 대기 중인지.
  hasPendingMessages?(session: Id<"ses">): Promise<Result<boolean>>;
};

// 세 command를 machine 자격으로 부른다.
export type WorkflowStore = {
  create(
    input: Input<typeof workflowInstanceCreate>,
  ): Promise<Result<Output<typeof workflowInstanceCreate>>>;
  apply(
    input: Input<typeof workflowInstanceApply>,
    compare: { state_seq: string },
  ): Promise<Result<Output<typeof workflowInstanceApply>>>;
  // ReadWorkflowInstance 전체 줄.
  read(
    instance: Id<"wfi">,
  ): Promise<Result<Output<typeof workflowInstanceRead>>>;
  // 모든 project의 running instance.
  running(): Promise<Result<WorkflowInstance[]>>;
  // Phase 4: durable checkpoint 저장·조회 및 직계 자식 sub-workflow 조회(선택적 — 옛 test fake 호환).
  upsertCheckpoint?(
    input: Input<typeof workflowCheckpointUpsert>,
  ): Promise<Result<Output<typeof workflowCheckpointUpsert>>>;
  checkpoints?(instance: Id<"wfi">): Promise<Result<WorkflowCheckpoint[]>>;
  // 그 session이 맡은 task들(어느 instance든). turn이 끝날 때 볼 instance만 고른다.
  sessionTasks?(session: Id<"ses">): Promise<Result<WorkflowTask[]>>;
  children?(parent: Id<"wfi">): Promise<Result<WorkflowInstance[]>>;
};

// flow 폴더 또는 인라인 파일 맵을 content-addressed blob으로 고정해 manifest JSON을 만든다.
export type WorkflowSnapshots = {
  capture(project: Id<"prj">, workflow: string): Promise<Result<string>>;
  captureFiles?(
    files: Readonly<Record<string, string>>,
  ): Promise<Result<string>>;
  readFiles?(manifestJson: string): Promise<Result<Record<string, string>>>;
  readFolderFiles?(
    project: Id<"prj">,
    workflow: string,
  ): Promise<Result<Record<string, string>>>;
};

// 일회성·instance override flow 파일을 실행/승인 전에 type-check한다.
export type WorkflowFlowChecker = (
  files: Readonly<Record<string, string>>,
) => Promise<Result<{ errors: string[]; sdkVersion?: string }>>;

// agent가 일회성/override workflow를 실행·패치할 때 사람 승인 게이트(tool_gate/check)에 묻는 port.
export type WorkflowRunApprovalRequest = {
  readonly project: Id<"prj">;
  readonly mode: "one_off" | "override" | "override_code";
  readonly workflow: string;
  readonly execution: "agent" | "flow";
  readonly lines: readonly string[];
  readonly toolCall?: string;
};

export type WorkflowRunApprover = (
  request: WorkflowRunApprovalRequest,
) => Promise<Result<void>>;

// 다른 컴퓨터의 참가자. 구현은 workflows wiring이 명단(machine links)과 Router의 mail 명령으로 끼운다.
export type WorkflowRemote = {
  // 참가자의 on을 명단의 다른 컴퓨터 하나로 푼다(`spawn --on`과 같은 풀이). 이 컴퓨터, 없거나 여럿인 이름은 오류다.
  computer(ref: string): Result<{ machine: Id<"mch">; computer: string }>;
  // 참가자의 workspace 이름(없으면 instance의 project)을 기계를 건너는 이름으로 바꾼다.
  workspace(
    name: AgentAddress["workspace"],
    project: Id<"prj">,
  ): Result<RemoteWorkspace>;
  // 이 컴퓨터가 다른 컴퓨터로 넘긴 step call의 instance와 step. 없으면 null이다.
  handOf(call: string): Result<{ instance: Id<"wfi">; step: string } | null>;
};

// project workspace에서 호출 가능한 agent 목록과 agent별 기본 session 열기 방식.
export type WorkflowAgents = {
  listCallable(project: Id<"prj">): Promise<Result<CallableAgentOption[]>>;
  defaultOpen?(address: AgentAddress): Promise<SessionOpenMode | undefined>;
};

// workflow의 worktree 생성·조회·해석 port.
export type CreatedWorkflowWorktree = {
  id: Id<"wkt">;
  branch: string | null;
  path: string;
  label: string;
};

export type WorkflowWorktrees = {
  create(input: {
    project: Id<"prj">;
    branch?: string;
    base?: string;
    label?: string;
    branchSeed?: string;
  }): Promise<Result<CreatedWorkflowWorktree>>;
  sessionWorktree(session: Id<"ses">): Id<"wkt"> | null;
  resolveReady(
    project: Id<"prj">,
    worktreeId: Id<"wkt">,
  ): Result<{ id: Id<"wkt"> }>;
};

// workflow participant 권한 단계 해석 port. 기억된 단계(approvals.workflow_modes), agent 정의 기본 단계,
// 전역 기본 단계(approvals.default_mode), harness runtime 판별을 조립(wiring/workflows.ts)이 꽂는다.
export type WorkflowPermissionModes = {
  rememberedModesOf?(
    project: Id<"prj">,
    workflow: string,
  ):
    | Promise<Record<string, PermissionMode> | undefined>
    | Record<string, PermissionMode>
    | undefined;
  agentDefaultModeOf?(
    agent: string,
    project?: Id<"prj">,
  ): Promise<PermissionMode | undefined> | PermissionMode | undefined;
  globalDefaultMode?():
    | Promise<PermissionMode | undefined>
    | PermissionMode
    | undefined;
  isHarnessAgent?(
    agent: string,
    project?: Id<"prj">,
  ): Promise<boolean> | boolean;
};

// flow process를 띄우고 멈춘다. 구현은 flows wiring이 끼운다.
export type WorkflowFlows = {
  // err이면 service가 programExited로 instance를 닫는다.
  launch(start: {
    instance: Id<"wfi">;
    project: Id<"prj">;
    workflow: string; // 시작한 때의 이름(기록)
    // 정의 id. 코드 snapshot 없이 도는 flow는 이 id로 지금 폴더를 찾는다(이름을 바꿨을 수 있다).
    workflow_id?: string;
    input: string;
    inputs?: Record<string, unknown>;
    // flow의 앱 tool 호출을 맡는 agent 이름(선언의 agent, 없으면 lophn).
    agent: string;
    // Phase 4 durable replay: 저장된 checkpoint 목록과 고정 code snapshot manifest.
    checkpoints?: WorkflowCheckpoint[];
    codeSnapshot?: string | null;
    // run 단위 기본 worktree id(없으면 null = main checkout).
    worktreeId?: Id<"wkt"> | null;
  }): Promise<Result<void>>;
  // process를 죽이고 그 instance가 연 run을 취소한다. process가 없으면 ok.
  stop(instance: Id<"wfi">): Promise<Result<void>>;
};
