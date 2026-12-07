import { Buffer } from "node:buffer";
import { z } from "zod";
import {
  type Clock,
  err,
  type IdSource,
  type Logger,
  ok,
  type Result,
} from "../../base/mod.ts";
import type { Id, JsonValue } from "../../protocol/base/mod.ts";
import type { Mail } from "../../protocol/lophn-agent/mail.ts";
import {
  type AgentAddress,
  type AgentRuntime,
  agentHandleKey,
  blocksText,
  CODING_BUILTINS,
  DEFAULT_PERMISSION_MODE,
  HARNESS_RUNTIMES,
  isHarnessRuntime,
  LOPHN_AGENT_HANDLE,
  minPermissionMode,
  type PermissionMode,
  permissionModeSchema,
  type TurnOutcome,
} from "../../protocol/lophn-agent/mod.ts";
import type { Input, Output } from "../../protocol/server/mod.ts";
import {
  type FlowAgentMode,
  type HandoffPlan,
  type HandResult,
  type InstanceStep,
  type LineBy,
  type SessionChoice,
  type SessionOpenMode,
  type StartedBy,
  stepNameSchema,
  type stepNextSchema,
  type TaskOutcome,
  validateWorkflowInputs,
  WORKFLOW_DECLARATION_FILE,
  WORKFLOW_DOC_FILE,
  WORKFLOW_FLOW_FILE,
  type WorkflowCheckpoint,
  type WorkflowExportFile,
  type WorkflowOutcomeReason,
  type WorkflowSoftOutput,
  type WorkflowTask,
  type WorkflowTitleRequest,
  type WorktreeRef,
  type workflowCheckpointUpsert,
  type workflowDataSchema,
  type workflowDelete,
  type workflowEdit,
  type workflowExport,
  type workflowImport,
  type workflowInstanceApply,
  type workflowInstanceRead,
  type workflowList,
  type workflowOverrideCode,
  type workflowRename,
  type workflowResume,
  type workflowRetry,
  type workflowRun,
  type workflowSave,
  type workflowSetDefaults,
  type workflowStart,
  type workflowStop,
} from "../../protocol/workflows/mod.ts";
import type { ObjectGraphMain } from "../object-graph/ports.ts";
import {
  type AgentHandOffInput,
  type AgentPrimitivePorts,
  type AgentRemoteHandOffInput,
  type AgentReportEvent,
  type AgentStalledInfo,
  runAgentPrimitive,
  type WorkflowOutcome,
} from "./agent-primitive.ts";
import { checkpointOfTask, checkpointToOutcome } from "./checkpoints.ts";
import {
  DEFAULT_FLOW_SDK_INFO,
  entryOf,
  flowStepsOf,
  parseDeclaration,
  participantsOf,
  patchWorkflowDeclarationYaml,
  stepsOf,
} from "./declaration.ts";
import {
  applyRunOverrides,
  buildOneOffApprovalLines,
  buildOverrideApprovalLines,
  buildOverrideCodeApprovalLines,
  hasFlowEntryFile,
  normalizeInlineSteps,
  serializeInstanceToYaml,
  summarizeFileChanges,
} from "./oneoff-override.ts";
import { planHandoff, retryContinueBody } from "./plan.ts";
import type {
  CreatedWorkflowWorktree,
  FlowSdkInfo,
  WorkflowAgents,
  WorkflowDefinitions,
  WorkflowFiles,
  WorkflowFlowChecker,
  WorkflowFlows,
  WorkflowPermissionModes,
  WorkflowProjects,
  WorkflowRemote,
  WorkflowRunApprover,
  WorkflowSnapshots,
  WorkflowStore,
  WorkflowTurns,
  WorkflowWorktrees,
} from "./ports.ts";
import { deriveWorkflowStatus } from "./reads.ts";
import { mergeWorkflowFiles } from "./snapshot.ts";
import { STATUS_LINE_KINDS, type StatusLineKind } from "./store.ts";
import {
  chooseAssignee,
  isFlowInstance,
  isOpenTask,
  nextTaskKey,
  planAdd,
  planCancel,
  planReport,
  receivedFor,
  reporterOf,
  sameSessionFor,
  type TaskPlan,
  taskByKey,
} from "./tasks.ts";
import { autoWorkflowTitle, renameWorkflowTitle } from "./title-schema.ts";
import {
  parentPermissionCeiling,
  runSubWorkflowCall,
  type SubWorkflowRequest,
} from "./workflow-call.ts";

type State = Output<typeof workflowInstanceRead>;
type ApplyInput = Input<typeof workflowInstanceApply>;

// workflow가 보낸 call의 결과다: turn 끝 마지막 글(text)과 받은 session이 `lophn result`로 적은 메타데이터.
export type WorkflowResult = {
  instance: string;
  task: string;
  text: string;
  // 없으면 그 task만 끝낸다(["end"]).
  next?: z.output<typeof stepNextSchema>[];
  session?: SessionChoice;
  refs?: string[];
  data?: z.output<typeof workflowDataSchema>;
};

type WorkflowResultOutcome = {
  line: string;
  task: string | null;
  tasks: TaskOutcome[];
  instance_state: Output<typeof workflowInstanceRead>["instance"]["state"];
};

const STATUS_KIND_SET: ReadonlySet<string> = new Set(STATUS_LINE_KINDS);

// coordinator workflow는 엔진이 돌리지 않는다. 시작하는 길은 `coordinator_runs/start`다.
const COORDINATOR_START_TEXT =
  "this is a coordinator workflow; start it from its page (coordinator_runs/start), not as an engine run";

const fail = (
  code: "invalid_input" | "not_found" | "conflict" | "unavailable",
  message: string,
): Result<never> => err({ code, message });

function abortMessage(signal: AbortSignal): string {
  const reason: unknown = signal.reason;
  if (reason instanceof Error && reason.message !== "") return reason.message;
  if (typeof reason === "string" && reason !== "") return reason;
  return "cancelled";
}

// 그 참가자가 이 instance에서 마지막으로 step 메시지를 받은 session이다. 다른 컴퓨터로 넘겼으면 그 컴퓨터에서 받은 session(알면)이다.
function sameSessionIn(state: Pick<State, "lines" | "remote_steps">) {
  return (participant: string): Id<"ses"> | null => {
    const line = state.lines.findLast(
      (l) => l.kind === "handed" && l.participant === participant,
    );
    if (line?.kind !== "handed") return null;
    if (line.receiver !== null) return line.receiver as Id<"ses">;
    const call = line.remote?.call;
    const sent = state.remote_steps.find((each) => each.call === call);
    return (sent?.session ?? null) as Id<"ses"> | null;
  };
}

function latestStatusKindFromLines(
  lines: State["lines"],
): StatusLineKind | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const kind = lines[i]!.kind;
    if (STATUS_KIND_SET.has(kind)) return kind as StatusLineKind;
  }
  return null;
}

// 이 session이 맡아 지금 도는(started) non-human YAML task. 그 시도에서 report도 stall도 없었다는 뜻이다(있었으면 상태가 바뀌었다).
function stalledTaskFor(state: State, session: Id<"ses">): WorkflowTask | null {
  if (state.instance.state !== "running") return null;
  if (isFlowInstance(state.instance, state.lines)) return null;
  return (
    state.tasks.findLast(
      (t) =>
        t.state === "started" &&
        t.handle_ref === session &&
        t.assignee?.human !== true,
    ) ?? null
  );
}

// 이 session이 맡은 task가 stall·재시작으로 막혀 있으면 그 task. 사람이 그 session에서 새 turn을 열면 이어진다.
// flow는 task를 고치지 않으므로 그 session의 가장 나중 task가 stall로 실패했거나 끊긴 것이다.
function stalledToResumeFor(
  state: State,
  session: Id<"ses">,
): WorkflowTask | null {
  if (state.instance.state !== "running") return null;
  const mine = state.tasks.filter(
    (t) => t.handle_ref === session && t.assignee?.human !== true,
  );
  const last = mine.at(-1);
  if (last === undefined || last.kind === "human") return null;
  if (last.state === "interrupted") return last;
  if (
    isFlowInstance(state.instance, state.lines) &&
    last.state === "failed" &&
    last.error?.reason === "stalled"
  ) {
    return last;
  }
  return null;
}

type RetryTarget =
  | { mode: "re_handoff"; task: WorkflowTask }
  | { mode: "same_session"; task: WorkflowTask; session: Id<"ses"> };

// [Retry]의 대상: 막힌(failed·interrupted) task 하나. task key로 고르고, 주지 않으면 가장 나중에 막힌 task다.
function retryTargetOf(
  state: State,
  ref: string | undefined,
): Result<RetryTarget> {
  const { instance, tasks } = state;
  if (instance.state !== "running") {
    return fail("conflict", `workflow instance is ${instance.state}`);
  }
  const blocked = (t: WorkflowTask) =>
    t.state === "failed" || t.state === "interrupted";
  let task: WorkflowTask | undefined;
  if (ref !== undefined) {
    const found = taskByKey(tasks, ref);
    if (!found.ok) return found;
    task = found.value;
  } else {
    task = tasks.findLast(blocked);
    if (task === undefined) {
      return fail("conflict", "workflow instance has no blocked task to retry");
    }
  }
  if (!blocked(task)) {
    return fail("conflict", `task ${task.key} is not blocked`);
  }
  const ref_ = task.handle_ref;
  if (ref_ !== null && ref_.startsWith("ses_")) {
    return ok({ mode: "same_session", task, session: ref_ as Id<"ses"> });
  }
  // 아직 session이 열리지 않았거나(not_handed) 다른 컴퓨터의 step이 돌지 못했다: 넘기기를 다시 한다.
  if (task.state === "failed" && task.step !== null) {
    return ok({ mode: "re_handoff", task });
  }
  return fail("conflict", `task ${task.key} cannot be retried from here`);
}

// report·task 더하기의 결과를 대상마다 한 줄로 모은다.
function taskOutcomesOf(
  plan: TaskPlan,
  handed: readonly HandResult[],
): TaskOutcome[] {
  const out: TaskOutcome[] = [];
  const seen = new Set<string>();
  const byKey = new Map(plan.tasks.map((t) => [t.key, t]));
  const push = (key: string, fallback: () => TaskOutcome | null) => {
    if (seen.has(key)) return;
    seen.add(key);
    const hand = handed.find((h) => h.task === key);
    const item = hand ?? fallback();
    if (item !== null) out.push(item);
  };
  const waitingFor = (key: string) =>
    (byKey.get(key)?.after ?? []).flatMap((dep) => {
      const t = byKey.get(dep);
      return t === undefined ||
        t.state === "completed" ||
        t.state === "cancelled"
        ? []
        : [{ task: dep, state: t.state }];
    });
  for (const target of plan.targets) {
    push(target.task, () =>
      target.outcome === "started"
        ? null
        : {
            task: target.task,
            step: target.step,
            outcome: target.outcome,
            waiting_for: waitingFor(target.task),
          },
    );
  }
  for (const key of plan.start) push(key, () => null);
  for (const key of plan.cancel) {
    push(key, () => ({
      task: key,
      step: byKey.get(key)?.step ?? key,
      outcome: "cancelled",
    }));
  }
  return out;
}

export type RunAgentCallRequest = {
  instance: Id<"wfi">;
  step: string;
  key: string;
  participant?: string;
  agent?: AgentAddress;
  mode?: FlowAgentMode;
  prompt: string;
  input?: JsonValue;
  schema?: Record<string, JsonValue>;
  session?: SessionChoice | Id<"ses">;
  open?: SessionOpenMode;
  worktree?: WorktreeRef;
  credential?: string;
  harness_account?: string;
  harness_choice?: string;
  on?: string;
  signal?: AbortSignal;
};

export type RunHumanStepRequest = {
  instance: Id<"wfi">;
  step: string;
  key: string;
  participant?: string;
  with?: AgentAddress;
  prompt: string;
  input?: JsonValue;
  session?: SessionChoice | Id<"ses">;
  open?: SessionOpenMode;
  worktree?: WorktreeRef;
  signal?: AbortSignal;
};

export type CreateFlowWorktreeRequest = {
  instance: Id<"wfi">;
  key: string;
  branch?: string;
  base?: string;
  label?: string;
};

export function createWorkflowService(
  deps: {
    files: WorkflowFiles;
    projects: WorkflowProjects;
    agents?: WorkflowAgents;
    turns: WorkflowTurns;
    store: WorkflowStore;
    flows: WorkflowFlows;
    remote: WorkflowRemote;
    snapshots?: WorkflowSnapshots;
    flowChecker?: WorkflowFlowChecker;
    // workflow 지우기가 부르는 그래프다(`ObjectGraphMain.remove`). 없으면 지우는 길이 폴더만 지운다.
    objects?: Pick<ObjectGraphMain, "remove">;
    // instance의 정의 id를 지금 폴더 이름으로 푼다. 없으면 instance가 기록한 이름으로 찾는다(테스트).
    definitions?: Pick<WorkflowDefinitions, "where">;
    worktrees?: WorkflowWorktrees;
    agentPorts?: AgentPrimitivePorts;
    onTitleNeeded?: (request: WorkflowTitleRequest) => void;
    clock?: Clock;
    ids: IdSource;
    logger: Logger;
  } & WorkflowPermissionModes,
) {
  const {
    files,
    projects,
    agents,
    turns,
    store,
    flows,
    remote,
    snapshots,
    flowChecker,
    objects,
    definitions,
    worktrees,
    rememberedModesOf,
    agentDefaultModeOf,
    globalDefaultMode,
    isHarnessAgent,
    onTitleNeeded,
    ids,
    logger,
  } = deps;
  let agentPorts = deps.agentPorts;

  // in-process 알림 hub: call 결과(report 줄) 도착과 instance 상태 전이를 runAgentCall·runHumanStep·runSubWorkflow에 즉시 알린다.
  const reportListeners = new Set<(event: AgentReportEvent) => void>();
  const instanceUpdateListeners = new Map<string, Set<() => void>>();
  // 실행 중인 durable primitive의 AbortController와 session을 instance별로 추적해 StopWorkflow 시 즉시 취소한다.
  const activeControllers = new Map<string, Set<AbortController>>();
  const activeSessions = new Map<string, Set<Id<"ses">>>();

  function subscribeReports(fn: (event: AgentReportEvent) => void): () => void {
    reportListeners.add(fn);
    return () => {
      reportListeners.delete(fn);
    };
  }

  function emitReport(event: AgentReportEvent): void {
    for (const fn of [...reportListeners]) {
      try {
        fn(event);
      } catch {
        // 개별 listener 오류가 report 기록을 막지 않는다.
      }
    }
  }

  function subscribeInstanceUpdated(
    instance: Id<"wfi">,
    fn: () => void,
  ): () => void {
    let set = instanceUpdateListeners.get(instance);
    if (set === undefined) {
      set = new Set();
      instanceUpdateListeners.set(instance, set);
    }
    set.add(fn);
    return () => {
      const current = instanceUpdateListeners.get(instance);
      if (current !== undefined) {
        current.delete(fn);
        if (current.size === 0) instanceUpdateListeners.delete(instance);
      }
    };
  }

  function notifyInstanceUpdated(instance: string): void {
    const set = instanceUpdateListeners.get(instance);
    if (set === undefined) return;
    for (const fn of [...set]) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
  }

  function trackController(
    instance: string,
    outerSignal?: AbortSignal,
  ): { controller: AbortController; release: () => void } {
    const controller = new AbortController();
    let set = activeControllers.get(instance);
    if (set === undefined) {
      set = new Set();
      activeControllers.set(instance, set);
    }
    set.add(controller);
    const onOuterAbort = () => {
      if (!controller.signal.aborted) {
        controller.abort(outerSignal?.reason ?? "cancelled");
      }
    };
    if (outerSignal !== undefined) {
      if (outerSignal.aborted) {
        controller.abort(outerSignal.reason ?? "cancelled");
      } else {
        outerSignal.addEventListener("abort", onOuterAbort, { once: true });
      }
    }
    return {
      controller,
      release() {
        outerSignal?.removeEventListener("abort", onOuterAbort);
        const cur = activeControllers.get(instance);
        if (cur !== undefined) {
          cur.delete(controller);
          if (cur.size === 0) activeControllers.delete(instance);
        }
      },
    };
  }

  function trackSession(instance: string, session: Id<"ses">): () => void {
    let set = activeSessions.get(instance);
    if (set === undefined) {
      set = new Set();
      activeSessions.set(instance, set);
    }
    set.add(session);
    return () => {
      const cur = activeSessions.get(instance);
      if (cur !== undefined) {
        cur.delete(session);
        if (cur.size === 0) activeSessions.delete(instance);
      }
    };
  }

  const skip = (id: string, code: string): void => {
    logger.warn({
      component: "workflows",
      event: "skipped",
      fields: { instance: id, code },
    });
  };

  async function resolveWorktreeTargetProject(
    workspace: AgentAddress["workspace"],
    defaultProject: Id<"prj">,
  ): Promise<Result<Id<"prj">>> {
    if (workspace === undefined) return ok(defaultProject);
    if ("project" in workspace) {
      if (workspace.project.startsWith("prj_")) {
        return ok(workspace.project as Id<"prj">);
      }
      const resolved = await projects.resolve(workspace.project);
      if (!resolved.ok) return resolved;
      return ok(resolved.value.id);
    }
    return fail("invalid_input", "worktree requires a project workspace");
  }

  function previousStepSessionOf(
    lines: State["lines"],
    fromSession?: Id<"ses"> | null,
  ): Id<"ses"> | null {
    if (fromSession !== undefined && fromSession !== null) return fromSession;
    const lastHanded = lines.findLast(
      (l) => l.kind === "handed" && l.receiver !== null,
    );
    return lastHanded?.kind === "handed" && lastHanded.receiver !== null
      ? (lastHanded.receiver as Id<"ses">)
      : null;
  }

  // `worktree: "new" | "inherit" | wkt_...`와 instance 단위 기본 worktree를 concrete `worktree_id`로 푼다. 실패하면 `not_handed(worktree_failed)`로 바꿔 step을 blocked로 둔다.
  async function materializePlanWorktree(
    plan: HandoffPlan,
    ctx: {
      project: Id<"prj">;
      workflow: string;
      title: string | null;
      lines: State["lines"];
      fromSession?: Id<"ses"> | null;
      instanceWorktreeId?: Id<"wkt"> | null;
    },
    createdByStep: Map<string, Id<"wkt">>,
  ): Promise<HandoffPlan> {
    if (
      plan.unresolved !== null ||
      plan.delivery === null ||
      "remote" in plan.delivery ||
      plan.worktree_id !== undefined
    ) {
      return plan;
    }
    if ("session" in plan.delivery.to) {
      return plan;
    }
    // 명시적 worktree 지정이 없으면 run 단위 기본 worktree를 같은 project의 로컬 step에 자동 상속한다.
    if (plan.worktree === undefined) {
      if (ctx.instanceWorktreeId == null || worktrees === undefined) {
        return plan;
      }
      const targetProject = await resolveWorktreeTargetProject(
        plan.delivery.to.workspace,
        ctx.project,
      );
      if (!targetProject.ok || targetProject.value !== ctx.project) {
        return plan;
      }
      const ready = worktrees.resolveReady(ctx.project, ctx.instanceWorktreeId);
      if (!ready.ok) {
        return {
          ...plan,
          delivery: null,
          unresolved: {
            reason: "worktree_failed",
            message: ready.error.message,
          },
        };
      }
      return { ...plan, worktree_id: ready.value.id };
    }
    // 명시적 worktree id 배정(`wkt_...`)
    if (plan.worktree !== "inherit" && plan.worktree !== "new") {
      if (worktrees === undefined) {
        return {
          ...plan,
          delivery: null,
          unresolved: {
            reason: "worktree_failed",
            message: "worktrees are not configured",
          },
        };
      }
      const targetProject = await resolveWorktreeTargetProject(
        plan.delivery.to.workspace,
        ctx.project,
      );
      if (!targetProject.ok) {
        return {
          ...plan,
          delivery: null,
          unresolved: {
            reason: "worktree_failed",
            message: targetProject.error.message,
          },
        };
      }
      const ready = worktrees.resolveReady(
        targetProject.value,
        plan.worktree as Id<"wkt">,
      );
      if (!ready.ok) {
        return {
          ...plan,
          delivery: null,
          unresolved: {
            reason: "worktree_failed",
            message: ready.error.message,
          },
        };
      }
      return { ...plan, worktree_id: ready.value.id };
    }
    if (plan.worktree === "inherit") {
      const sourceSession = previousStepSessionOf(ctx.lines, ctx.fromSession);
      const inherited =
        (sourceSession !== null && worktrees !== undefined
          ? worktrees.sessionWorktree(sourceSession)
          : null) ??
        ctx.instanceWorktreeId ??
        null;
      if (inherited === null) return plan;
      if (worktrees === undefined) {
        return {
          ...plan,
          delivery: null,
          unresolved: {
            reason: "worktree_failed",
            message: "worktrees are not configured",
          },
        };
      }
      const targetProject = await resolveWorktreeTargetProject(
        plan.delivery.to.workspace,
        ctx.project,
      );
      if (!targetProject.ok) {
        return {
          ...plan,
          delivery: null,
          unresolved: {
            reason: "worktree_failed",
            message: targetProject.error.message,
          },
        };
      }
      const ready = worktrees.resolveReady(targetProject.value, inherited);
      if (!ready.ok) {
        return {
          ...plan,
          delivery: null,
          unresolved: {
            reason: "worktree_failed",
            message: ready.error.message,
          },
        };
      }
      return { ...plan, worktree_id: ready.value.id };
    }
    // worktree === "new"
    const cached = createdByStep.get(plan.task);
    if (cached !== undefined) {
      return { ...plan, worktree_id: cached };
    }
    const targetProject = await resolveWorktreeTargetProject(
      plan.delivery.to.workspace,
      ctx.project,
    );
    if (!targetProject.ok) {
      return {
        ...plan,
        delivery: null,
        unresolved: {
          reason: "worktree_failed",
          message: targetProject.error.message,
        },
      };
    }
    if (worktrees === undefined) {
      return {
        ...plan,
        delivery: null,
        unresolved: {
          reason: "worktree_failed",
          message: "worktrees are not configured",
        },
      };
    }
    const seed = ctx.title?.trim() || ctx.workflow;
    const created = await worktrees.create({
      project: targetProject.value,
      branchSeed: seed,
    });
    if (!created.ok) {
      return {
        ...plan,
        delivery: null,
        unresolved: {
          reason: "worktree_failed",
          message: created.error.message,
        },
      };
    }
    createdByStep.set(plan.task, created.value.id);
    return { ...plan, worktree_id: created.value.id };
  }

  // 상태를 읽어 command 입력을 만들고 state_seq로 건다. conflict면 다시 읽어 state_seq가 바뀌었을 때만
  // 최대 8번 건다(Promise.all 병렬 agent() handoff 경합 허용). 안 바뀌었으면 진짜 conflict다.
  async function apply(
    instance: string,
    make: (state: State) => Result<ApplyInput>,
  ): Promise<Result<Output<typeof workflowInstanceApply>>> {
    let seen: string | null = null;
    let last: Result<never> | null = null;
    const createdWorktrees = new Map<string, Id<"wkt">>();
    for (let attempt = 0; ; attempt++) {
      const read = await store.read(instance as Id<"wfi">);
      if (!read.ok) return read;
      const state = read.value;
      if (seen === state.instance.state_seq) return last!;
      const input = make(state);
      if (!input.ok) return input;
      // worktree: inherit는 그 task가 기다린(after) 첫 task의 session에서, 없으면 report를 낸 session에서 이어받는다.
      const reporterSession =
        input.value.change.kind === "report" && input.value.by.kind === "agent"
          ? (input.value.by.session as Id<"ses">)
          : null;
      const created = input.value.tasks?.create ?? [];
      const fromSessionOf = (task: string): Id<"ses"> | null => {
        const after =
          created.find((t) => t.key === task)?.after ??
          state.tasks.find((t) => t.key === task)?.after ??
          [];
        const first = state.tasks.find((t) => t.key === after[0]);
        return first?.handle_ref?.startsWith("ses_") === true
          ? (first.handle_ref as Id<"ses">)
          : reporterSession;
      };
      let materializedInput = input.value;
      if (
        materializedInput.handoffs !== undefined &&
        materializedInput.handoffs.length > 0
      ) {
        const nextHandoffs: HandoffPlan[] = [];
        for (const h of materializedInput.handoffs) {
          nextHandoffs.push(
            await materializePlanWorktree(
              h,
              {
                project: state.instance.project as Id<"prj">,
                workflow: state.instance.workflow,
                title: state.instance.title ?? null,
                lines: state.lines,
                fromSession: fromSessionOf(h.task),
                instanceWorktreeId:
                  (state.instance.worktree_id as
                    | Id<"wkt">
                    | null
                    | undefined) ?? null,
              },
              createdWorktrees,
            ),
          );
        }
        materializedInput = { ...materializedInput, handoffs: nextHandoffs };
      }
      const done = await store.apply(materializedInput, {
        state_seq: state.instance.state_seq,
      });
      if (done.ok) {
        notifyInstanceUpdated(instance);
        return done;
      }
      if (done.error.code !== "conflict" || attempt >= 7) {
        return done;
      }
      seen = state.instance.state_seq;
      last = done;
    }
  }

  async function upsertCheckpoint(
    input: Input<typeof workflowCheckpointUpsert>,
  ): Promise<Result<Output<typeof workflowCheckpointUpsert>>> {
    if (store.upsertCheckpoint === undefined) {
      return fail("unavailable", "workflow checkpoints are not configured");
    }
    return await store.upsertCheckpoint(input);
  }

  async function loadCheckpointsOf(
    instance: Id<"wfi">,
  ): Promise<Result<WorkflowCheckpoint[]>> {
    if (store.checkpoints !== undefined) {
      return await store.checkpoints(instance);
    }
    const read = await store.read(instance);
    return read.ok
      ? ok(
          read.value.tasks.flatMap((t) => {
            const cp = checkpointOfTask(t);
            return cp === null ? [] : [cp];
          }),
        )
      : read;
  }

  // 지금 시작할 task들의 handoff plan. 맡은 쪽을 풀지 못한 task는 그 이유로 not_handed가 된다.
  function startPlansOf(
    state: State,
    steps: readonly InstanceStep[],
    plan: Pick<TaskPlan, "start" | "tasks">,
    cause: HandoffPlan["cause"],
    session: SessionChoice,
  ): HandoffPlan[] {
    return plan.start.flatMap((key) => {
      const task = plan.tasks.find((t) => t.key === key);
      if (task === undefined || task.step === null) return [];
      return [taskHandoff(state, steps, plan.tasks, task, cause, session)];
    });
  }

  function taskHandoff(
    state: State,
    steps: readonly InstanceStep[],
    tasks: readonly WorkflowTask[],
    task: WorkflowTask,
    cause: HandoffPlan["cause"],
    session: SessionChoice,
  ): HandoffPlan {
    const instance = { ...state.instance, steps: [...steps] };
    const def = steps.find((s) => s.name === task.step);
    const why =
      task.assignee === null && def !== undefined
        ? chooseAssignee({ instance, tasks, def, after: task.after })
        : null;
    const unresolved =
      why !== null && why.ok && why.value.assignee === null
        ? why.value.unresolved
        : undefined;
    return planHandoff({
      instance,
      task: task.key,
      step: task.step!,
      assignee: task.assignee,
      ...(unresolved !== undefined ? { unresolved } : {}),
      cause,
      session,
      received: receivedFor(task, tasks, state.instance.input),
      same:
        session === "same" && task.assignee !== null
          ? sameSessionFor({
              tasks,
              after: task.after,
              agent: task.assignee.participant.agent,
              remoteSteps: state.remote_steps,
            })
          : null,
      remote,
    });
  }

  // 시작 step의 첫 task(`<step>#1`)를 넘기는 plan.
  async function firstHandoff(input: {
    id: Id<"wfi">;
    project: Id<"prj">;
    workflow: string;
    title: string | null;
    participants: State["instance"]["participants"];
    steps: InstanceStep[];
    step: string;
    text: string;
    inputs?: Record<string, unknown>;
    instanceWorktreeId?: Id<"wkt"> | null;
  }): Promise<HandoffPlan> {
    const def = input.steps.find((s) => s.name === input.step)!;
    const choice = chooseAssignee({
      instance: { participants: input.participants },
      tasks: [],
      def,
      after: [],
    });
    const unresolved =
      choice.ok && choice.value.assignee === null
        ? choice.value.unresolved
        : undefined;
    return await materializePlanWorktree(
      planHandoff({
        instance: { id: input.id, project: input.project, steps: input.steps },
        task: nextTaskKey([], input.step),
        step: input.step,
        assignee: choice.ok ? choice.value.assignee : null,
        ...(unresolved !== undefined ? { unresolved } : {}),
        cause: "start",
        session: null,
        received: input.text,
        ...(input.inputs !== undefined ? { inputs: input.inputs } : {}),
        same: null,
        remote,
      }),
      {
        project: input.project,
        workflow: input.workflow,
        title: input.title,
        lines: [],
        instanceWorktreeId: input.instanceWorktreeId ?? null,
      },
      new Map(),
    );
  }

  // commit 뒤: 취소된 task의 이 컴퓨터 session turn을 멈춘다.
  async function stopCancelledSessions(
    state: State,
    cancelled: readonly string[],
  ): Promise<void> {
    for (const key of cancelled) {
      const ref = state.tasks.find((t) => t.key === key)?.handle_ref;
      if (ref?.startsWith("ses_") === true) {
        await turns.stopSession(ref as Id<"ses">);
      }
    }
  }

  // instance가 시작한 정의의 지금 폴더 이름이다. id가 있으면 id로 푼다(이름을 바꿔도 따라가고, 그 이름의 새 폴더에 끌려가지 않는다).
  // 정의가 없어졌으면 null이다. id가 없는 instance(일회성, 옛 행)는 기록한 이름이 폴더 이름이다.
  function folderNameOf(instance: {
    project: string;
    workflow: string;
    workflow_id?: string | null;
  }): string | null {
    if (instance.workflow_id == null || definitions === undefined) {
      return instance.workflow;
    }
    const at = definitions.where(instance.workflow_id);
    return at !== null && at.project === instance.project ? at.name : null;
  }

  async function resolveFlowAgentName(
    project: Id<"prj">,
    workflow: string | null,
    storedFlowAgent?: string | null,
  ): Promise<string> {
    if (
      storedFlowAgent !== undefined &&
      storedFlowAgent !== null &&
      storedFlowAgent !== ""
    ) {
      return storedFlowAgent;
    }
    if (
      workflow === null ||
      files === undefined ||
      typeof files.list !== "function"
    ) {
      return LOPHN_AGENT_HANDLE;
    }
    const listed = await files.list(project);
    if (!listed.ok) return LOPHN_AGENT_HANDLE;
    const file = listed.value.find((f) => f.name === workflow);
    if (file === undefined) return LOPHN_AGENT_HANDLE;
    const parsed = parseDeclaration(file);
    return parsed.ok
      ? (parsed.declaration.agent ?? LOPHN_AGENT_HANDLE)
      : LOPHN_AGENT_HANDLE;
  }

  // 재시작 뒤에도 session이 그 task를 하고 있다면(쉬던 사람 task) turn의 끝 결과가 task를 끝내도록 call 행을 다시 만든다.
  async function adoptCall(
    session: Id<"ses">,
    instance: Id<"wfi">,
    task: string,
    human: boolean,
  ): Promise<void> {
    if (turns.adoptCall === undefined) return;
    const adopted = await turns.adoptCall({
      session,
      instance,
      task,
      unattended: !human,
    });
    if (!adopted.ok) skip(instance, adopted.error.code);
  }

  async function wasSessionInterruptedOnRestart(
    session: Id<"ses">,
    instance: Id<"wfi">,
    task: string,
  ): Promise<boolean> {
    if (turns.lastTurn !== undefined) {
      const last = await turns.lastTurn(session);
      if (last.ok && last.value !== null) {
        if (
          last.value.outcome?.kind === "interrupted" &&
          last.value.outcome.reason === "restarted"
        ) {
          return true;
        }
      }
    }
    if (typeof turns.stepTurn === "function") {
      const found = await turns.stepTurn(session, instance, task);
      if (found.ok && found.value !== null) {
        const turn = found.value;
        if (
          turn.turn === null ||
          (turn.outcome?.kind === "interrupted" &&
            turn.outcome.reason === "restarted")
        ) {
          return true;
        }
      }
    }
    return false;
  }

  async function appendRestartLine(
    instance: Id<"wfi">,
    step: string | null,
    receiver: Id<"ses"> | null,
    task: string | null,
  ): Promise<void> {
    const done = await apply(instance, ({ instance: inst }) =>
      ok({
        instance: inst.id,
        change:
          step !== null && receiver !== null
            ? { kind: "lophn_restarted", step, task, receiver }
            : { kind: "flow_restarted" },
        by: { kind: "lophn" },
      }),
    );
    if (!done.ok) skip(instance, done.error.code);
  }

  async function programExited(input: {
    instance: Id<"wfi">;
    code: number | null;
    stderr_tail: string;
  }): Promise<Result<void>> {
    const done = await apply(input.instance, ({ instance }) =>
      ok({
        instance: instance.id,
        change: {
          kind: "program_exited",
          code: input.code,
          stderr_tail: input.stderr_tail,
        },
        by: { kind: "lophn" },
      }),
    );
    return done.ok ? ok(undefined) : done;
  }

  async function resolveFlowSdkInfo(): Promise<FlowSdkInfo> {
    if (files !== undefined && typeof files.flowSdkInfo === "function") {
      return await files.flowSdkInfo();
    }
    return DEFAULT_FLOW_SDK_INFO;
  }

  function isBuiltinHarnessAgent(agent: string): boolean {
    const key = agentHandleKey(agent);
    if ((HARNESS_RUNTIMES as readonly string[]).includes(key)) return true;
    return CODING_BUILTINS.some(
      (b) => agentHandleKey(b.harness) === key || agentHandleKey(b.id) === key,
    );
  }

  async function resolveParticipantModes(input: {
    project: Id<"prj">;
    workflow: string;
    participants: ReturnType<typeof participantsOf>;
    steps?: readonly {
      readonly name: string;
      readonly by: string;
      readonly with: string | null;
    }[];
    explicit: Record<string, PermissionMode> | undefined;
    explicitSteps: Record<string, PermissionMode> | undefined;
    by: StartedBy;
    maxMode: PermissionMode | undefined;
    callableRuntimeByName: Map<string, string | undefined> | undefined;
  }): Promise<
    Result<{
      participantModes: Record<string, PermissionMode> | undefined;
      stepModes: Record<string, PermissionMode> | undefined;
    }>
  > {
    if (input.explicit !== undefined) {
      for (const [key, value] of Object.entries(input.explicit)) {
        if (!permissionModeSchema.safeParse(value).success) {
          return fail(
            "invalid_input",
            `invalid permission mode for participant '${key}'`,
          );
        }
      }
    }
    if (input.explicitSteps !== undefined) {
      for (const [stepName, value] of Object.entries(input.explicitSteps)) {
        if (!permissionModeSchema.safeParse(value).success) {
          return fail(
            "invalid_input",
            `invalid permission mode for step '${stepName}'`,
          );
        }
      }
    }
    const entries = Object.entries(input.participants);
    if (entries.length === 0) {
      return ok({ participantModes: undefined, stepModes: undefined });
    }

    let runtimeByName = input.callableRuntimeByName;
    if (
      runtimeByName === undefined &&
      isHarnessAgent === undefined &&
      agents !== undefined
    ) {
      const callable = await agents.listCallable(input.project);
      if (callable.ok) {
        runtimeByName = new Map(
          callable.value.map((a) => [agentHandleKey(a.name), a.kind]),
        );
      }
    }

    let maxMode = input.maxMode;
    if (maxMode === undefined && input.by.kind === "workflow") {
      const parentRead = await store.read(input.by.instance as Id<"wfi">);
      if (parentRead.ok) {
        // 부모가 지금 돌리는 task의 step(가장 나중에 시작한 것)의 단계가 상한이다.
        const running = parentRead.value.tasks.findLast(
          (t) => t.state === "started" && t.step !== null,
        );
        maxMode = parentPermissionCeiling(
          parentRead.value.instance,
          undefined,
          running?.step ?? undefined,
        );
      }
    }

    const remembered =
      rememberedModesOf !== undefined
        ? await rememberedModesOf(input.project, input.workflow)
        : undefined;
    const globalDefault =
      (globalDefaultMode !== undefined
        ? await globalDefaultMode()
        : undefined) ?? DEFAULT_PERMISSION_MODE;

    const resolved: Record<string, PermissionMode> = {};
    const agentDefaults = new Map<string, PermissionMode | undefined>();
    const lophnParticipants = new Set<string>();
    for (const [key, participant] of entries) {
      if ("kind" in participant) continue;
      if (isBuiltinHarnessAgent(participant.agent)) continue;
      if (isHarnessAgent !== undefined) {
        if (await isHarnessAgent(participant.agent, input.project)) continue;
      } else if (runtimeByName !== undefined) {
        const kind = runtimeByName.get(agentHandleKey(participant.agent));
        if (isHarnessRuntime(kind as AgentRuntime | undefined)) continue;
      }

      lophnParticipants.add(key);
      const explicitMode =
        input.by.kind === "user" ? input.explicit?.[key] : undefined;
      const rememberedMode = remembered?.[key];
      const agentDefault =
        agentDefaultModeOf !== undefined
          ? await agentDefaultModeOf(participant.agent, input.project)
          : undefined;
      agentDefaults.set(key, agentDefault);
      let mode: PermissionMode =
        explicitMode ?? rememberedMode ?? agentDefault ?? globalDefault;
      if (maxMode !== undefined) {
        mode = minPermissionMode(maxMode, mode);
      }
      resolved[key] = mode;
    }

    const resolvedSteps: Record<string, PermissionMode> = {};
    if (input.steps !== undefined) {
      for (const step of input.steps) {
        const byParticipant = input.participants[step.by];
        const effectiveKey =
          byParticipant !== undefined &&
          "kind" in byParticipant &&
          byParticipant.kind === "human"
            ? step.with
            : step.by;
        if (effectiveKey === null || !lophnParticipants.has(effectiveKey)) {
          continue;
        }
        const explicitStep =
          input.by.kind === "user"
            ? input.explicitSteps?.[step.name]
            : undefined;
        const explicitParticipant =
          input.by.kind === "user" ? input.explicit?.[effectiveKey] : undefined;
        const rememberedStep = remembered?.[`step:${step.name}`];
        const rememberedParticipant = remembered?.[effectiveKey];
        let mode: PermissionMode =
          explicitStep ??
          explicitParticipant ??
          rememberedStep ??
          rememberedParticipant ??
          agentDefaults.get(effectiveKey) ??
          globalDefault;
        if (maxMode !== undefined) {
          mode = minPermissionMode(maxMode, mode);
        }
        resolvedSteps[step.name] = mode;
      }
    }

    return ok({
      participantModes: Object.keys(resolved).length > 0 ? resolved : undefined,
      stepModes:
        Object.keys(resolvedSteps).length > 0 ? resolvedSteps : undefined,
    });
  }

  async function start(
    input: z.output<typeof workflowStart.input>,
    by: StartedBy,
    options?: { maxMode?: PermissionMode },
  ) {
    const [projectRef, name] = input.workflow.split("/") as [string, string];
    const project = await projects.resolve(projectRef);
    if (!project.ok) return project;
    const listed = await files.list(project.value.id);
    if (!listed.ok) return listed;
    const file = listed.value.find((f) => f.name === name);
    if (file === undefined) {
      return fail("not_found", "workflow not found");
    }
    const sdkInfo = await resolveFlowSdkInfo();
    const entry = entryOf(project.value.id, input.workflow, file, sdkInfo);
    const parsed = parseDeclaration(file);
    if (!entry.startable || !parsed.ok) {
      return fail(
        "conflict",
        entry.problem?.message ?? "workflow cannot be started",
      );
    }
    if (entry.kind === "coordinator") {
      return fail("conflict", COORDINATOR_START_TEXT);
    }
    const hasDeclaredInputs =
      parsed.declaration.inputs !== undefined &&
      Object.keys(parsed.declaration.inputs).length > 0;
    if (!hasDeclaredInputs && input.text.trim().length === 0) {
      return fail("invalid_input", "workflow start text is required");
    }
    let validatedInputs: Record<string, unknown> | undefined;
    let callableRuntimeByName: Map<string, string | undefined> | undefined;
    if (parsed.declaration.inputs !== undefined) {
      let callableAgents: ReadonlySet<string> | undefined;
      const needsAgents = Object.values(parsed.declaration.inputs).some(
        (field) => field.type === "agent",
      );
      if (needsAgents && agents !== undefined) {
        const callable = await agents.listCallable(project.value.id);
        if (!callable.ok) return callable;
        callableAgents = new Set(callable.value.map((a) => a.name));
        callableRuntimeByName = new Map(
          callable.value.map((a) => [agentHandleKey(a.name), a.kind]),
        );
      }
      const checked = validateWorkflowInputs(
        parsed.declaration.inputs,
        input.inputs ?? {},
        callableAgents === undefined ? {} : { callableAgents },
      );
      if (!checked.ok) {
        const summary = Object.entries(checked.errors)
          .map(([field, msg]) => `${field}: ${msg}`)
          .join("; ");
        return fail("invalid_input", `invalid workflow inputs: ${summary}`);
      }
      if (Object.keys(checked.value).length > 0) {
        validatedInputs = checked.value;
      }
    } else if (
      input.inputs !== undefined &&
      Object.keys(input.inputs).length > 0
    ) {
      validatedInputs = input.inputs;
    }

    let explicitTitle: string | null = null;
    if (input.title !== undefined) {
      const checkedTitle = renameWorkflowTitle(input.title);
      if (!checkedTitle.ok) return checkedTitle;
      explicitTitle = checkedTitle.value;
    }

    const participants = participantsOf(parsed.declaration);
    for (const [role, choice] of Object.entries(
      input.participant_harness_choices ?? {},
    )) {
      const participant = Object.hasOwn(participants, role)
        ? participants[role]
        : undefined;
      if (
        participant === undefined ||
        "kind" in participant ||
        participant.on !== undefined
      ) {
        return fail(
          "invalid_input",
          `harness choice requires a local agent participant: ${role}`,
        );
      }
      participants[role] = { ...participant, harness_choice: choice };
    }
    const declaredSteps = file.flow ? undefined : stepsOf(parsed.declaration);
    const modesResolved = await resolveParticipantModes({
      project: project.value.id,
      workflow: name,
      participants,
      steps: declaredSteps,
      explicit: input.participant_modes,
      explicitSteps: input.step_modes,
      by,
      maxMode: options?.maxMode,
      callableRuntimeByName,
    });
    if (!modesResolved.ok) return modesResolved;
    const { participantModes, stepModes } = modesResolved.value;

    const initialTitleForWorktree =
      explicitTitle ?? autoWorkflowTitle(input.text, validatedInputs);
    const requestedWorktree: z.output<typeof workflowStart.input>["worktree"] =
      input.worktree ??
      (parsed.declaration.worktree === "new" ? { mode: "new" } : undefined);
    let runWorktreeId: Id<"wkt"> | null = null;
    if (requestedWorktree?.mode === "new") {
      if (worktrees === undefined) {
        return fail("unavailable", "worktrees are not configured");
      }
      const createdWt = await worktrees.create({
        project: project.value.id,
        ...(requestedWorktree.branch !== undefined
          ? { branch: requestedWorktree.branch }
          : {}),
        ...(requestedWorktree.base !== undefined
          ? { base: requestedWorktree.base }
          : {}),
        ...(requestedWorktree.label !== undefined
          ? { label: requestedWorktree.label }
          : {}),
        branchSeed: initialTitleForWorktree?.trim() || name,
      });
      if (!createdWt.ok) return createdWt;
      runWorktreeId = createdWt.value.id;
    } else if (requestedWorktree?.mode === "existing") {
      if (worktrees === undefined) {
        return fail("unavailable", "worktrees are not configured");
      }
      const readyWt = worktrees.resolveReady(
        project.value.id,
        requestedWorktree.worktree_id as Id<"wkt">,
      );
      if (!readyWt.ok) return readyWt;
      runWorktreeId = readyWt.value.id;
    }

    // 실행 모드는 오직 flow.ts 파일 유무로 결정한다.
    if (file.flow) {
      if (input.step !== undefined) {
        return fail("invalid_input", "a flow has no step to start from");
      }
      let codeSnapshot: string | undefined;
      if (snapshots !== undefined) {
        const captured = await snapshots.capture(project.value.id, name);
        if (!captured.ok) return captured;
        codeSnapshot = captured.value;
      }
      const id = ids.newId("wfi") as Id<"wfi">;
      const initialTitle = initialTitleForWorktree;
      const flowSteps = flowStepsOf(parsed.declaration).map((s) => {
        const override = input.step_open?.[s.name];
        return override !== undefined ? { ...s, open: override } : s;
      });
      const effectiveOpen = input.open ?? parsed.declaration.open;
      const created = await store.create({
        id,
        project: project.value.id,
        workflow: name,
        ...(file.id != null ? { workflow_id: file.id } : {}),
        ...(initialTitle !== null ? { title: initialTitle } : {}),
        input: input.text,
        ...(validatedInputs !== undefined ? { inputs: validatedInputs } : {}),
        ...(codeSnapshot !== undefined ? { code_snapshot: codeSnapshot } : {}),
        ...(effectiveOpen !== undefined ? { open_mode: effectiveOpen } : {}),
        ...(participantModes !== undefined
          ? { participant_modes: participantModes }
          : {}),
        ...(parsed.declaration.agent !== undefined
          ? { flow_agent: parsed.declaration.agent }
          : {}),
        ...(runWorktreeId !== null ? { worktree_id: runWorktreeId } : {}),
        participants,
        steps: flowSteps,
        started_by: by,
        handoff: null,
      });
      if (!created.ok) return created;
      if (explicitTitle === null) {
        onTitleNeeded?.({
          instance: id,
          workflow: name,
          input: created.value.instance.input,
          ...(created.value.instance.inputs !== undefined
            ? { inputs: created.value.instance.inputs }
            : {}),
          expected: created.value.instance.title ?? null,
        });
      }
      // process 인자에는 redaction을 거친 instance.input·instance.inputs를 넘긴다.
      const launched = await flows.launch({
        instance: id,
        project: project.value.id,
        workflow: name,
        ...(file.id != null ? { workflow_id: file.id } : {}),
        input: created.value.instance.input,
        ...(created.value.instance.inputs !== undefined
          ? { inputs: created.value.instance.inputs }
          : {}),
        agent: parsed.declaration.agent ?? LOPHN_AGENT_HANDLE,
        checkpoints: [],
        ...(created.value.instance.code_snapshot !== undefined
          ? { codeSnapshot: created.value.instance.code_snapshot }
          : {}),
        worktreeId: runWorktreeId,
      });
      if (launched.ok) return created;
      // 시작은 성공이다. 이유가 program_exited 줄로 남아 blocked 상태가 되어 사람이 본다.
      await programExited({
        instance: id,
        code: null,
        stderr_tail: launched.error.message,
      });
      const again = await store.read(id);
      return ok({
        instance: again.ok ? again.value.instance : created.value.instance,
        handed: null,
      });
    }

    const steps = (declaredSteps ?? stepsOf(parsed.declaration)).map((s) => {
      const override = input.step_open?.[s.name] ?? input.open;
      const stepMode = stepModes?.[s.name];
      return {
        ...s,
        ...(override !== undefined ? { open: override } : {}),
        ...(stepMode !== undefined ? { permission_mode: stepMode } : {}),
      };
    });
    const defaultStep =
      parsed.declaration.default_step !== undefined &&
      steps.some((s) => s.name === parsed.declaration.default_step)
        ? parsed.declaration.default_step
        : steps[0]!.name;
    const step = input.step ?? defaultStep;
    if (!steps.some((s) => s.name === step)) {
      return fail("not_found", "step not found");
    }
    const id = ids.newId("wfi") as Id<"wfi">;
    const initialTitle = initialTitleForWorktree;
    const startHandoff = await firstHandoff({
      id,
      project: project.value.id,
      workflow: name,
      title: initialTitle,
      participants,
      steps,
      step,
      text: input.text,
      ...(validatedInputs !== undefined ? { inputs: validatedInputs } : {}),
      instanceWorktreeId: runWorktreeId,
    });
    const created = await store.create({
      id,
      project: project.value.id,
      workflow: name,
      ...(file.id != null ? { workflow_id: file.id } : {}),
      ...(initialTitle !== null ? { title: initialTitle } : {}),
      input: input.text,
      ...(validatedInputs !== undefined ? { inputs: validatedInputs } : {}),
      ...(input.open !== undefined ? { open_mode: input.open } : {}),
      ...(participantModes !== undefined
        ? { participant_modes: participantModes }
        : {}),
      ...(runWorktreeId !== null ? { worktree_id: runWorktreeId } : {}),
      participants,
      steps,
      started_by: by,
      handoff: startHandoff,
    });
    if (created.ok && explicitTitle === null) {
      onTitleNeeded?.({
        instance: id,
        workflow: name,
        input: created.value.instance.input,
        ...(created.value.instance.inputs !== undefined
          ? { inputs: created.value.instance.inputs }
          : {}),
        expected: created.value.instance.title ?? null,
      });
    }
    return created;
  }

  async function stopRecursive(
    instanceId: Id<"wfi">,
    by: LineBy,
    visited: Set<string>,
  ): Promise<Result<{ instance: State["instance"] }>> {
    if (visited.has(instanceId)) {
      const read = await store.read(instanceId);
      return read.ok ? ok({ instance: read.value.instance }) : read;
    }
    visited.add(instanceId);

    const sessions = new Set<string>();
    const done = await apply(instanceId, ({ instance, lines, tasks }) => {
      if (instance.state === "stopped") {
        return fail("conflict", "workflow instance is stopped");
      }
      for (const l of lines) {
        if (l.kind === "handed" && l.receiver !== null) {
          sessions.add(l.receiver);
        }
      }
      for (const t of tasks) {
        if (t.handle_ref !== null && t.handle_ref.startsWith("ses_")) {
          sessions.add(t.handle_ref);
        }
      }
      return ok({
        instance: instance.id,
        change: { kind: "stop" },
        by,
      });
    });
    if (!done.ok) return done;

    // 진행 중이던 in-process durable primitive들을 즉시 취소한다.
    const controllers = activeControllers.get(instanceId);
    if (controllers !== undefined) {
      for (const controller of [...controllers]) {
        if (!controller.signal.aborted) {
          controller.abort("workflow stopped");
        }
      }
    }
    const trackedSessions = activeSessions.get(instanceId);
    if (trackedSessions !== undefined) {
      for (const ses of trackedSessions) sessions.add(ses);
    }

    // 멈춘 기록이 먼저다. 못 멈춘 session은 기록에 남기지 않는다(CancelRun과 같다).
    for (const session of sessions) {
      await turns.stopSession(session as Id<"ses">);
    }
    // process를 죽인다. 늦게 오는 program_exited는 stopped라 줄만 남는다. 못 죽여도 기록하지 않는다.
    await flows.stop(instanceId);

    // 실행 중인 모든 자식 sub-workflow instance를 연쇄로 중지한다.
    if (store.children !== undefined) {
      const kids = await store.children(instanceId);
      if (kids.ok) {
        for (const child of kids.value) {
          if (child.state === "running" && !visited.has(child.id)) {
            await stopRecursive(
              child.id as Id<"wfi">,
              { kind: "user" },
              visited,
            );
          }
        }
      }
    }
    notifyInstanceUpdated(instanceId);
    return ok({ instance: done.value.instance });
  }

  async function runAgentCall(
    req: RunAgentCallRequest,
  ): Promise<WorkflowOutcome<WorkflowSoftOutput>> {
    const existingList = await loadCheckpointsOf(req.instance);
    if (existingList.ok) {
      const existing = existingList.value.find((cp) => cp.key === req.key);
      if (existing !== undefined) {
        const replayed = checkpointToOutcome<WorkflowSoftOutput>(existing);
        if (replayed !== null) return replayed;
      }
    }

    if (req.signal?.aborted) {
      return {
        ok: false,
        reason: "cancelled",
        message: abortMessage(req.signal),
      };
    }
    if (agentPorts === undefined) {
      return {
        ok: false,
        reason: "unavailable",
        message: "agent primitive ports are not configured",
      };
    }

    const read = await store.read(req.instance);
    if (!read.ok) {
      return {
        ok: false,
        reason: read.error.code,
        message: read.error.message,
      };
    }
    const state = read.value;
    if (state.instance.state === "stopped") {
      return {
        ok: false,
        reason: "cancelled",
        message: "workflow instance is stopped",
      };
    }

    let targetAgent: AgentAddress;
    let targetOn: string | undefined = req.on;
    let participantOpen: SessionOpenMode | undefined;
    if (req.agent !== undefined) {
      targetAgent = {
        ...req.agent,
        workspace: req.agent.workspace ?? { project: state.instance.project },
      };
    } else if (req.participant !== undefined) {
      const p = state.instance.participants[req.participant];
      if (p === undefined) {
        return {
          ok: false,
          reason: "not_found",
          message: `participant ${req.participant} not found`,
        };
      }
      if ("kind" in p) {
        return {
          ok: false,
          reason: "invalid_input",
          message: `participant ${req.participant} is human; use human() instead`,
        };
      }
      targetAgent = {
        agent: p.agent,
        workspace: p.workspace ?? { project: state.instance.project },
      };
      targetOn = req.on ?? p.on;
      participantOpen = p.open;
    } else {
      return {
        ok: false,
        reason: "invalid_input",
        message: "agent or participant is required",
      };
    }

    let sameSession: Id<"ses"> | null = null;
    if (req.session === "same") {
      if (req.participant !== undefined) {
        sameSession = sameSessionIn(state)(req.participant);
      }
      if (sameSession === null) {
        const lastHanded = state.lines.findLast(
          (l) =>
            l.kind === "handed" &&
            l.receiver !== null &&
            (l.participant === (req.participant ?? targetAgent.agent) ||
              l.step === req.step),
        );
        if (lastHanded?.kind === "handed" && lastHanded.receiver !== null) {
          sameSession = lastHanded.receiver as Id<"ses">;
        }
      }
    }

    // flow의 `step(key, () => agent(...))`은 step을 적지 않으면 key가 `review/agent#1`이다. 그 앞머리가 선언한 step 이름이다.
    const declaredStep =
      state.instance.steps.find((s) => s.name === req.step) ??
      state.instance.steps.find((s) => s.name === req.key.split("/")[0]);
    // 참가자는 호출에 적은 것, 없으면 선언한 step을 맡은 참가자다. 맡은 참가자는 그 agent를 부를 때만 계정을 물려준다.
    const participantKey = req.participant ?? declaredStep?.by;
    const declared =
      participantKey !== undefined
        ? state.instance.participants[participantKey]
        : undefined;
    const declaredAgent =
      declared !== undefined &&
      !("kind" in declared) &&
      (req.participant !== undefined || declared.agent === targetAgent.agent)
        ? declared
        : undefined;
    // 계정은 호출에 적은 것, 선언의 step, 참가자 순이다. task 행에 적어 Run 화면이 보인다.
    const credential =
      req.credential ?? declaredStep?.credential ?? declaredAgent?.credential;
    const harnessChoice =
      req.harness_choice ??
      declaredStep?.harness_choice ??
      declaredAgent?.harness_choice;
    const harnessAccount =
      req.harness_account ??
      declaredStep?.harness_account ??
      declaredAgent?.harness_account;

    await upsertCheckpoint({
      instance: req.instance,
      key: req.key,
      kind: "agent",
      state: "started",
      handle_ref: null,
      ...(credential !== undefined ||
      harnessAccount !== undefined ||
      harnessChoice !== undefined
        ? {
            assignee: {
              role: req.participant ?? targetAgent.agent,
              participant: {
                agent: targetAgent.agent,
                ...(credential !== undefined ? { credential } : {}),
                ...(harnessChoice === undefined
                  ? {}
                  : { harness_choice: harnessChoice }),
                ...(harnessAccount !== undefined
                  ? { harness_account: harnessAccount }
                  : {}),
              },
              human: false,
              override: false,
            },
          }
        : {}),
    });

    const { controller, release } = trackController(req.instance, req.signal);
    let activeSession: Id<"ses"> | null = null;
    let untrackSession: (() => void) | undefined;

    const basePorts = agentPorts;
    const wrappedPorts: AgentPrimitivePorts = {
      ...basePorts,
      async handOff(handInput: AgentHandOffInput) {
        const handed = await basePorts.handOff({ ...handInput, task: req.key });
        if (handed.ok) {
          activeSession = handed.session;
          untrackSession = trackSession(req.instance, handed.session);
          await upsertCheckpoint({
            instance: req.instance,
            key: req.key,
            kind: "agent",
            state: "started",
            handle_ref: handed.session,
          });
        }
        return handed;
      },
      subscribeReport(fn) {
        const offBase = basePorts.subscribeReport(fn);
        const offLocal = subscribeReports(fn);
        return () => {
          offBase();
          offLocal();
        };
      },
      ...(basePorts.handOffRemote !== undefined
        ? {
            handOffRemote: (remoteInput: AgentRemoteHandOffInput) =>
              basePorts.handOffRemote!({ ...remoteInput, task: req.key }),
          }
        : {}),
      ...(basePorts.onStalled !== undefined
        ? {
            onStalled: (info: AgentStalledInfo) =>
              basePorts.onStalled!({ ...info, task: req.key }),
          }
        : {}),
    };

    const declaredStepOpen = declaredStep?.open;
    const effectiveOpen: SessionOpenMode | undefined =
      state.instance.open_mode ??
      declaredStepOpen ??
      req.open ??
      participantOpen;
    const effectiveWorktreeRef: WorktreeRef | undefined =
      req.worktree ?? declaredStep?.worktree ?? declaredAgent?.worktree;
    const instanceWorktreeId =
      (state.instance.worktree_id as Id<"wkt"> | null | undefined) ?? null;
    let resolvedWorktreeId: Id<"wkt"> | undefined;
    if (
      targetOn === undefined &&
      sameSession === null &&
      (req.session === undefined || req.session === "new")
    ) {
      if (effectiveWorktreeRef === undefined) {
        if (instanceWorktreeId !== null && worktrees !== undefined) {
          const targetProject = await resolveWorktreeTargetProject(
            targetAgent.workspace,
            state.instance.project as Id<"prj">,
          );
          if (
            targetProject.ok &&
            targetProject.value === (state.instance.project as Id<"prj">)
          ) {
            const ready = worktrees.resolveReady(
              targetProject.value,
              instanceWorktreeId,
            );
            if (!ready.ok) {
              const failedOut: WorkflowOutcome<WorkflowSoftOutput> = {
                ok: false,
                reason: ready.error.code,
                message: ready.error.message,
              };
              await upsertCheckpoint({
                instance: req.instance,
                key: req.key,
                kind: "agent",
                state: "failed",
                handle_ref: null,
                error: {
                  reason: failedOut.reason,
                  message: failedOut.message,
                },
              });
              release();
              return failedOut;
            }
            resolvedWorktreeId = ready.value.id;
          }
        }
      } else if (
        effectiveWorktreeRef !== "inherit" &&
        effectiveWorktreeRef !== "new"
      ) {
        const targetProject = await resolveWorktreeTargetProject(
          targetAgent.workspace,
          state.instance.project as Id<"prj">,
        );
        if (!targetProject.ok) {
          const failedOut: WorkflowOutcome<WorkflowSoftOutput> = {
            ok: false,
            reason: targetProject.error.code,
            message: targetProject.error.message,
          };
          await upsertCheckpoint({
            instance: req.instance,
            key: req.key,
            kind: "agent",
            state: "failed",
            handle_ref: null,
            error: {
              reason: failedOut.reason,
              message: failedOut.message,
            },
          });
          release();
          return failedOut;
        }
        if (worktrees === undefined) {
          const failedOut: WorkflowOutcome<WorkflowSoftOutput> = {
            ok: false,
            reason: "unavailable",
            message: "worktrees are not configured",
          };
          await upsertCheckpoint({
            instance: req.instance,
            key: req.key,
            kind: "agent",
            state: "failed",
            handle_ref: null,
            error: {
              reason: failedOut.reason,
              message: failedOut.message,
            },
          });
          release();
          return failedOut;
        }
        const ready = worktrees.resolveReady(
          targetProject.value,
          effectiveWorktreeRef as Id<"wkt">,
        );
        if (!ready.ok) {
          const failedOut: WorkflowOutcome<WorkflowSoftOutput> = {
            ok: false,
            reason: ready.error.code,
            message: ready.error.message,
          };
          await upsertCheckpoint({
            instance: req.instance,
            key: req.key,
            kind: "agent",
            state: "failed",
            handle_ref: null,
            error: {
              reason: failedOut.reason,
              message: failedOut.message,
            },
          });
          release();
          return failedOut;
        }
        resolvedWorktreeId = ready.value.id;
      } else if (effectiveWorktreeRef === "inherit") {
        const prevSession = previousStepSessionOf(state.lines);
        const inherited =
          (prevSession !== null && worktrees !== undefined
            ? worktrees.sessionWorktree(prevSession)
            : null) ?? instanceWorktreeId;
        if (inherited !== null) {
          const targetProject = await resolveWorktreeTargetProject(
            targetAgent.workspace,
            state.instance.project as Id<"prj">,
          );
          if (!targetProject.ok) {
            const failedOut: WorkflowOutcome<WorkflowSoftOutput> = {
              ok: false,
              reason: targetProject.error.code,
              message: targetProject.error.message,
            };
            await upsertCheckpoint({
              instance: req.instance,
              key: req.key,
              kind: "agent",
              state: "failed",
              handle_ref: null,
              error: {
                reason: failedOut.reason,
                message: failedOut.message,
              },
            });
            release();
            return failedOut;
          }
          const ready = worktrees!.resolveReady(targetProject.value, inherited);
          if (!ready.ok) {
            const failedOut: WorkflowOutcome<WorkflowSoftOutput> = {
              ok: false,
              reason: ready.error.code,
              message: ready.error.message,
            };
            await upsertCheckpoint({
              instance: req.instance,
              key: req.key,
              kind: "agent",
              state: "failed",
              handle_ref: null,
              error: {
                reason: failedOut.reason,
                message: failedOut.message,
              },
            });
            release();
            return failedOut;
          }
          resolvedWorktreeId = ready.value.id;
        }
      } else if (effectiveWorktreeRef === "new") {
        const targetProject = await resolveWorktreeTargetProject(
          targetAgent.workspace,
          state.instance.project as Id<"prj">,
        );
        if (!targetProject.ok) {
          const failedOut: WorkflowOutcome<WorkflowSoftOutput> = {
            ok: false,
            reason: targetProject.error.code,
            message: targetProject.error.message,
          };
          await upsertCheckpoint({
            instance: req.instance,
            key: req.key,
            kind: "agent",
            state: "failed",
            handle_ref: null,
            error: {
              reason: failedOut.reason,
              message: failedOut.message,
            },
          });
          release();
          return failedOut;
        }
        if (worktrees === undefined) {
          const failedOut: WorkflowOutcome<WorkflowSoftOutput> = {
            ok: false,
            reason: "unavailable",
            message: "worktrees are not configured",
          };
          await upsertCheckpoint({
            instance: req.instance,
            key: req.key,
            kind: "agent",
            state: "failed",
            handle_ref: null,
            error: {
              reason: failedOut.reason,
              message: failedOut.message,
            },
          });
          release();
          return failedOut;
        }
        const createdWt = await worktrees.create({
          project: targetProject.value,
          branchSeed: state.instance.title?.trim() || state.instance.workflow,
        });
        if (!createdWt.ok) {
          const failedOut: WorkflowOutcome<WorkflowSoftOutput> = {
            ok: false,
            reason: createdWt.error.code,
            message: createdWt.error.message,
          };
          await upsertCheckpoint({
            instance: req.instance,
            key: req.key,
            kind: "agent",
            state: "failed",
            handle_ref: null,
            error: {
              reason: failedOut.reason,
              message: failedOut.message,
            },
          });
          release();
          return failedOut;
        }
        resolvedWorktreeId = createdWt.value.id;
      }
    }
    const participantMode =
      state.instance.participant_modes?.[req.participant ?? targetAgent.agent];

    try {
      const outcome = await runAgentPrimitive(wrappedPorts, {
        agent: targetAgent,
        prompt: req.prompt,
        ...(req.input !== undefined ? { input: req.input } : {}),
        ...(req.schema !== undefined ? { schema: req.schema } : {}),
        mode: req.mode ?? "turn",
        ...(req.session !== undefined ? { session: req.session } : {}),
        ...(effectiveOpen !== undefined ? { open: effectiveOpen } : {}),
        ...(participantMode !== undefined
          ? { permissionMode: participantMode }
          : {}),
        ...(resolvedWorktreeId !== undefined
          ? { worktreeId: resolvedWorktreeId }
          : {}),
        ...(credential !== undefined ? { credential } : {}),
        ...(harnessAccount !== undefined ? { harnessAccount } : {}),
        ...(harnessChoice === undefined ? {} : { harnessChoice }),
        sameSession,
        origin: {
          project: state.instance.project as Id<"prj">,
          workflow: state.instance.workflow,
          instance: req.instance,
          step: req.step,
        },
        ...(targetOn !== undefined ? { on: targetOn } : {}),
        human: false,
        signal: controller.signal,
      });

      if (outcome.ok) {
        await upsertCheckpoint({
          instance: req.instance,
          key: req.key,
          kind: "agent",
          state: "completed",
          handle_ref: activeSession,
          output: outcome.result,
        });
      } else {
        await upsertCheckpoint({
          instance: req.instance,
          key: req.key,
          kind: "agent",
          state: "failed",
          handle_ref: outcome.session ?? activeSession,
          error: {
            reason: outcome.reason,
            message: outcome.message,
            ...(outcome.session !== undefined
              ? { session: outcome.session }
              : {}),
          },
        });
      }
      return outcome;
    } finally {
      untrackSession?.();
      release();
    }
  }

  async function waitExistingHumanReport(input: {
    instance: Id<"wfi">;
    step: string;
    key: string;
    session: Id<"ses">;
    signal?: AbortSignal;
  }): Promise<WorkflowOutcome<WorkflowSoftOutput>> {
    const { controller, release } = trackController(
      input.instance,
      input.signal,
    );
    const untrack = trackSession(input.instance, input.session);
    try {
      if (controller.signal.aborted) {
        const msg = abortMessage(controller.signal);
        const cancelled: WorkflowOutcome<WorkflowSoftOutput> = {
          ok: false,
          reason: "cancelled",
          message: msg,
          session: input.session,
        };
        await upsertCheckpoint({
          instance: input.instance,
          key: input.key,
          kind: "human",
          state: "failed",
          handle_ref: input.session,
          error: { reason: "cancelled", message: msg, session: input.session },
        });
        return cancelled;
      }

      const outcome = await new Promise<WorkflowOutcome<WorkflowSoftOutput>>(
        (resolve) => {
          let settled = false;
          const unsubs: Array<() => void> = [];
          const finish = (out: WorkflowOutcome<WorkflowSoftOutput>) => {
            if (settled) return;
            settled = true;
            controller.signal.removeEventListener("abort", onAbort);
            for (const u of unsubs.splice(0)) {
              try {
                u();
              } catch {
                // ignore
              }
            }
            resolve(out);
          };
          const onReport = (event: AgentReportEvent) => {
            if (
              event.instance !== input.instance ||
              event.step !== input.step ||
              event.session !== input.session
            ) {
              return;
            }
            finish({
              ok: true,
              result: {
                summary: event.summary,
                ...(event.refs !== undefined ? { refs: event.refs } : {}),
                ...(event.data !== undefined ? { data: event.data } : {}),
              },
            });
          };
          const onAbort = () => {
            const msg = abortMessage(controller.signal);
            finish({
              ok: false,
              reason: "cancelled",
              message: msg,
              session: input.session,
            });
          };
          controller.signal.addEventListener("abort", onAbort, { once: true });
          unsubs.push(subscribeReports(onReport));
          if (agentPorts !== undefined) {
            unsubs.push(agentPorts.subscribeReport(onReport));
          }
        },
      );

      if (outcome.ok) {
        await upsertCheckpoint({
          instance: input.instance,
          key: input.key,
          kind: "human",
          state: "completed",
          handle_ref: input.session,
          output: outcome.result,
        });
      } else {
        await upsertCheckpoint({
          instance: input.instance,
          key: input.key,
          kind: "human",
          state: "failed",
          handle_ref: input.session,
          error: {
            reason: outcome.reason,
            message: outcome.message,
            session: input.session,
          },
        });
      }
      return outcome;
    } finally {
      untrack();
      release();
    }
  }

  async function runHumanStep(
    req: RunHumanStepRequest,
  ): Promise<WorkflowOutcome<WorkflowSoftOutput>> {
    const existingList = await loadCheckpointsOf(req.instance);
    if (existingList.ok) {
      const existing = existingList.value.find((cp) => cp.key === req.key);
      if (existing !== undefined) {
        const replayed = checkpointToOutcome<WorkflowSoftOutput>(existing);
        if (replayed !== null) return replayed;
        // 재시작을 넘긴 idle human 대기(state === "started" && handle_ref !== null):
        // prompt를 다시 보내지 않고 기존 session에 다시 붙어 그 turn의 결과만 기다린다.
        if (existing.state === "started" && existing.handle_ref !== null) {
          return await waitExistingHumanReport({
            instance: req.instance,
            step: req.step,
            key: req.key,
            session: existing.handle_ref as Id<"ses">,
            signal: req.signal,
          });
        }
      }
    }

    if (req.signal?.aborted) {
      return {
        ok: false,
        reason: "cancelled",
        message: abortMessage(req.signal),
      };
    }
    if (agentPorts === undefined) {
      return {
        ok: false,
        reason: "unavailable",
        message: "agent primitive ports are not configured",
      };
    }

    const read = await store.read(req.instance);
    if (!read.ok) {
      return {
        ok: false,
        reason: read.error.code,
        message: read.error.message,
      };
    }
    const state = read.value;
    if (state.instance.state === "stopped") {
      return {
        ok: false,
        reason: "cancelled",
        message: "workflow instance is stopped",
      };
    }

    let targetAgent: AgentAddress;
    if (req.with !== undefined) {
      targetAgent = {
        ...req.with,
        workspace: req.with.workspace ?? { project: state.instance.project },
      };
    } else if (req.participant !== undefined) {
      const p = state.instance.participants[req.participant];
      if (p === undefined) {
        return {
          ok: false,
          reason: "not_found",
          message: `participant ${req.participant} not found`,
        };
      }
      if ("kind" in p) {
        return {
          ok: false,
          reason: "invalid_input",
          message: "human() needs an agent participant to converse with",
        };
      }
      targetAgent = {
        agent: p.agent,
        workspace: p.workspace ?? { project: state.instance.project },
      };
    } else {
      return {
        ok: false,
        reason: "invalid_input",
        message: "participant or with agent is required for human()",
      };
    }

    const sameSession =
      req.session === "same" && req.participant !== undefined
        ? sameSessionIn(state)(req.participant)
        : null;

    await upsertCheckpoint({
      instance: req.instance,
      key: req.key,
      kind: "human",
      state: "started",
      handle_ref: null,
    });

    const { controller, release } = trackController(req.instance, req.signal);
    let activeSession: Id<"ses"> | null = null;
    let untrackSession: (() => void) | undefined;

    const basePorts = agentPorts;
    const wrappedPorts: AgentPrimitivePorts = {
      ...basePorts,
      async handOff(handInput: AgentHandOffInput) {
        const handed = await basePorts.handOff({ ...handInput, task: req.key });
        if (handed.ok) {
          activeSession = handed.session;
          untrackSession = trackSession(req.instance, handed.session);
          await upsertCheckpoint({
            instance: req.instance,
            key: req.key,
            kind: "human",
            state: "started",
            handle_ref: handed.session,
          });
        }
        return handed;
      },
      subscribeReport(fn) {
        const offBase = basePorts.subscribeReport(fn);
        const offLocal = subscribeReports(fn);
        return () => {
          offBase();
          offLocal();
        };
      },
      ...(basePorts.handOffRemote !== undefined
        ? {
            handOffRemote: (remoteInput: AgentRemoteHandOffInput) =>
              basePorts.handOffRemote!({ ...remoteInput, task: req.key }),
          }
        : {}),
      ...(basePorts.onStalled !== undefined
        ? {
            onStalled: (info: AgentStalledInfo) =>
              basePorts.onStalled!({ ...info, task: req.key }),
          }
        : {}),
    };

    const declaredStep = state.instance.steps.find((s) => s.name === req.step);
    const role = req.participant ?? declaredStep?.with;
    const participant =
      role == null ? undefined : state.instance.participants[role];
    const harnessChoice =
      declaredStep?.harness_choice ??
      (participant !== undefined &&
      !("kind" in participant) &&
      participant.agent === targetAgent.agent
        ? participant.harness_choice
        : undefined);
    const declaredStepOpen = declaredStep?.open;
    const effectiveOpen: SessionOpenMode =
      state.instance.open_mode ?? declaredStepOpen ?? req.open ?? "tab";
    const participantMode =
      state.instance.participant_modes?.[req.participant ?? targetAgent.agent];
    const effectiveWorktreeRef: WorktreeRef | undefined =
      req.worktree ??
      declaredStep?.worktree ??
      (participant !== undefined && !("kind" in participant)
        ? participant.worktree
        : undefined);
    const instanceWorktreeId =
      (state.instance.worktree_id as Id<"wkt"> | null | undefined) ?? null;
    let resolvedWorktreeId: Id<"wkt"> | undefined;
    if (
      sameSession === null &&
      (req.session === undefined || req.session === "new")
    ) {
      const failHumanWorktree = async (
        reason: WorkflowOutcomeReason,
        message: string,
      ): Promise<WorkflowOutcome<WorkflowSoftOutput>> => {
        await upsertCheckpoint({
          instance: req.instance,
          key: req.key,
          kind: "human",
          state: "failed",
          handle_ref: null,
          error: { reason, message },
        });
        release();
        return { ok: false, reason, message };
      };
      if (effectiveWorktreeRef === undefined) {
        if (instanceWorktreeId !== null && worktrees !== undefined) {
          const targetProject = await resolveWorktreeTargetProject(
            targetAgent.workspace,
            state.instance.project as Id<"prj">,
          );
          if (
            targetProject.ok &&
            targetProject.value === (state.instance.project as Id<"prj">)
          ) {
            const ready = worktrees.resolveReady(
              targetProject.value,
              instanceWorktreeId,
            );
            if (!ready.ok) {
              return await failHumanWorktree(
                ready.error.code,
                ready.error.message,
              );
            }
            resolvedWorktreeId = ready.value.id;
          }
        }
      } else if (
        effectiveWorktreeRef !== "inherit" &&
        effectiveWorktreeRef !== "new"
      ) {
        const targetProject = await resolveWorktreeTargetProject(
          targetAgent.workspace,
          state.instance.project as Id<"prj">,
        );
        if (!targetProject.ok) {
          return await failHumanWorktree(
            targetProject.error.code,
            targetProject.error.message,
          );
        }
        if (worktrees === undefined) {
          return await failHumanWorktree(
            "unavailable",
            "worktrees are not configured",
          );
        }
        const ready = worktrees.resolveReady(
          targetProject.value,
          effectiveWorktreeRef as Id<"wkt">,
        );
        if (!ready.ok) {
          return await failHumanWorktree(ready.error.code, ready.error.message);
        }
        resolvedWorktreeId = ready.value.id;
      } else if (effectiveWorktreeRef === "inherit") {
        const prevSession = previousStepSessionOf(state.lines);
        const inherited =
          (prevSession !== null && worktrees !== undefined
            ? worktrees.sessionWorktree(prevSession)
            : null) ?? instanceWorktreeId;
        if (inherited !== null && worktrees !== undefined) {
          const targetProject = await resolveWorktreeTargetProject(
            targetAgent.workspace,
            state.instance.project as Id<"prj">,
          );
          if (!targetProject.ok) {
            return await failHumanWorktree(
              targetProject.error.code,
              targetProject.error.message,
            );
          }
          const ready = worktrees.resolveReady(targetProject.value, inherited);
          if (!ready.ok) {
            return await failHumanWorktree(
              ready.error.code,
              ready.error.message,
            );
          }
          resolvedWorktreeId = ready.value.id;
        }
      } else if (effectiveWorktreeRef === "new") {
        const targetProject = await resolveWorktreeTargetProject(
          targetAgent.workspace,
          state.instance.project as Id<"prj">,
        );
        if (!targetProject.ok) {
          return await failHumanWorktree(
            targetProject.error.code,
            targetProject.error.message,
          );
        }
        if (worktrees === undefined) {
          return await failHumanWorktree(
            "unavailable",
            "worktrees are not configured",
          );
        }
        const createdWt = await worktrees.create({
          project: targetProject.value,
          branchSeed: state.instance.title?.trim() || state.instance.workflow,
        });
        if (!createdWt.ok) {
          return await failHumanWorktree(
            createdWt.error.code,
            createdWt.error.message,
          );
        }
        resolvedWorktreeId = createdWt.value.id;
      }
    }

    try {
      const outcome = await runAgentPrimitive(wrappedPorts, {
        agent: targetAgent,
        prompt: req.prompt,
        ...(req.input !== undefined ? { input: req.input } : {}),
        mode: "report",
        ...(req.session !== undefined ? { session: req.session } : {}),
        open: effectiveOpen,
        ...(harnessChoice === undefined ? {} : { harnessChoice }),
        ...(participantMode !== undefined
          ? { permissionMode: participantMode }
          : {}),
        ...(resolvedWorktreeId !== undefined
          ? { worktreeId: resolvedWorktreeId }
          : {}),
        sameSession,
        origin: {
          project: state.instance.project as Id<"prj">,
          workflow: state.instance.workflow,
          instance: req.instance,
          step: req.step,
        },
        // human step은 stall 판정에서 제외한다.
        human: true,
        signal: controller.signal,
      });

      if (outcome.ok) {
        await upsertCheckpoint({
          instance: req.instance,
          key: req.key,
          kind: "human",
          state: "completed",
          handle_ref: activeSession,
          output: outcome.result,
        });
      } else {
        await upsertCheckpoint({
          instance: req.instance,
          key: req.key,
          kind: "human",
          state: "failed",
          handle_ref: outcome.session ?? activeSession,
          error: {
            reason: outcome.reason,
            message: outcome.message,
            ...(outcome.session !== undefined
              ? { session: outcome.session }
              : {}),
          },
        });
      }
      return outcome;
    } finally {
      untrackSession?.();
      release();
    }
  }

  async function runSubWorkflow(
    req: SubWorkflowRequest,
  ): Promise<WorkflowOutcome<WorkflowSoftOutput>> {
    const { controller, release } = trackController(
      req.parentInstance,
      req.signal,
    );
    try {
      return await runSubWorkflowCall(
        {
          store,
          projects,
          start,
          stop: (stopInput, by) =>
            stopRecursive(stopInput.instance, by, new Set()),
          subscribeInstanceUpdated,
          loadCheckpoints: loadCheckpointsOf,
        },
        { ...req, signal: controller.signal },
      );
    } finally {
      release();
    }
  }

  async function escalate(input: {
    instance: Id<"wfi">;
    step?: string | null;
    reason: string;
  }): Promise<Result<{ line: string }>> {
    const done = await apply(input.instance, ({ instance }) => {
      if (instance.state === "stopped") {
        return fail("conflict", "workflow instance is stopped");
      }
      return ok({
        instance: instance.id,
        change: {
          kind: "escalated",
          step: input.step ?? null,
          text: input.reason,
        },
        by: { kind: "program" },
      });
    });
    return done.ok ? ok({ line: done.value.line }) : done;
  }

  // flow code의 `createWorktree()` durable primitive. 같은 key의 완료 checkpoint가 있으면 중복 생성하지 않고 저장된 결과를 돌려준다.
  async function createFlowWorktree(
    req: CreateFlowWorktreeRequest,
  ): Promise<WorkflowOutcome<CreatedWorkflowWorktree>> {
    const existingList = await loadCheckpointsOf(req.instance);
    if (existingList.ok) {
      const existing = existingList.value.find((cp) => cp.key === req.key);
      if (existing !== undefined) {
        const replayed = checkpointToOutcome<CreatedWorkflowWorktree>(existing);
        if (replayed !== null) return replayed;
      }
    }
    const read = await store.read(req.instance);
    if (!read.ok) {
      return {
        ok: false,
        reason: read.error.code,
        message: read.error.message,
      };
    }
    const state = read.value;
    if (state.instance.state === "stopped") {
      return {
        ok: false,
        reason: "cancelled",
        message: "workflow instance is stopped",
      };
    }
    if (worktrees === undefined) {
      return {
        ok: false,
        reason: "unavailable",
        message: "worktrees are not configured",
      };
    }
    await upsertCheckpoint({
      instance: req.instance,
      key: req.key,
      kind: "tool",
      state: "started",
      handle_ref: null,
    });
    const created = await worktrees.create({
      project: state.instance.project as Id<"prj">,
      ...(req.branch !== undefined ? { branch: req.branch } : {}),
      ...(req.base !== undefined ? { base: req.base } : {}),
      ...(req.label !== undefined ? { label: req.label } : {}),
      branchSeed: state.instance.title?.trim() || state.instance.workflow,
    });
    if (!created.ok) {
      await upsertCheckpoint({
        instance: req.instance,
        key: req.key,
        kind: "tool",
        state: "failed",
        handle_ref: null,
        error: {
          reason: created.error.code,
          message: created.error.message,
        },
      });
      return {
        ok: false,
        reason: created.error.code,
        message: created.error.message,
      };
    }
    await upsertCheckpoint({
      instance: req.instance,
      key: req.key,
      kind: "tool",
      state: "completed",
      handle_ref: created.value.id,
      output: created.value,
    });
    return { ok: true, result: created.value };
  }

  async function resume(
    input: z.output<typeof workflowResume.input>,
  ): Promise<Result<z.output<typeof workflowResume.output>>> {
    const read = await store.read(input.instance as Id<"wfi">);
    if (!read.ok) return read;
    const state = read.value;
    const { instance, lines } = state;
    if (instance.state !== "running") {
      return fail("conflict", `workflow instance is ${instance.state}`);
    }
    const checkpoints = state.tasks.flatMap((t) => {
      const cp = checkpointOfTask(t);
      return cp === null ? [] : [cp];
    });
    const derivedStatus =
      state.derived_status ??
      deriveWorkflowStatus({
        state: instance.state,
        flow: isFlowInstance(instance, lines),
        latestStatusLine: latestStatusKindFromLines(lines),
        sessions: state.sessions ?? [],
        remoteSteps: state.remote_steps ?? [],
        tasks: state.tasks,
      });
    if (derivedStatus !== "blocked") {
      return fail("conflict", "workflow instance is not blocked");
    }

    const useLatest = input.use_latest_code === true;
    const flowInstance = isFlowInstance(instance, lines);
    if (!flowInstance && !useLatest) {
      return fail("conflict", "only flow workflows can be resumed");
    }

    let codeSnapshot = instance.code_snapshot ?? null;
    let agent = LOPHN_AGENT_HANDLE;

    if (useLatest) {
      if (instance.one_off === true) {
        return fail(
          "conflict",
          "one-off workflow has no folder on disk; use workflow override-code to patch this instance",
        );
      }
      // 이름을 바꿨으면 지금 이름의 폴더다. 정의가 없어졌으면 같은 이름의 새 정의로 가지 않고 없다고 한다.
      const folder = folderNameOf(instance);
      if (folder === null) return fail("not_found", "workflow not found");
      const listed = await files.list(instance.project as Id<"prj">);
      if (!listed.ok) return listed;
      const file = listed.value.find((f) => f.name === folder);
      if (file === undefined || !file.flow) {
        return fail("invalid_input", "flow.ts is missing for workflow");
      }
      const parsed = parseDeclaration(file);
      if (!parsed.ok) {
        return fail("invalid_input", parsed.problem.message);
      }
      agent = parsed.declaration.agent ?? LOPHN_AGENT_HANDLE;
      if (snapshots === undefined) {
        return fail("unavailable", "workflow snapshots are not configured");
      }
      const captured = await snapshots.capture(
        instance.project as Id<"prj">,
        folder,
      );
      if (!captured.ok) {
        return captured.error.code === "not_found"
          ? fail("invalid_input", captured.error.message)
          : captured;
      }
      const updated = await apply(instance.id, ({ instance: fresh }) =>
        ok({
          instance: fresh.id,
          change: {
            kind: "code_updated",
            code_snapshot: captured.value,
            ...(parsed.declaration.agent !== undefined
              ? { flow_agent: parsed.declaration.agent }
              : {}),
          },
          by: { kind: "user" },
        }),
      );
      if (!updated.ok) return updated;
      codeSnapshot = captured.value;
    } else {
      if (codeSnapshot === null) {
        return fail(
          "conflict",
          "workflow instance has no code snapshot; resume with use_latest_code",
        );
      }
      agent = await resolveFlowAgentName(
        instance.project as Id<"prj">,
        folderNameOf(instance),
        instance.flow_agent,
      );
    }

    const launched = await flows.launch({
      instance: instance.id as Id<"wfi">,
      project: instance.project as Id<"prj">,
      workflow: instance.workflow,
      ...(instance.workflow_id != null
        ? { workflow_id: instance.workflow_id }
        : {}),
      input: instance.input,
      ...(instance.inputs !== undefined ? { inputs: instance.inputs } : {}),
      agent,
      checkpoints,
      codeSnapshot,
      worktreeId:
        (instance.worktree_id as Id<"wkt"> | null | undefined) ?? null,
    });
    if (!launched.ok) return launched;

    const refreshed = await store.read(instance.id as Id<"wfi">);
    return ok({
      instance: refreshed.ok ? refreshed.value.instance : instance,
    });
  }

  async function handOffStep(input: {
    instance: Id<"wfi">;
    plan: HandoffPlan;
  }): Promise<Result<Output<typeof workflowInstanceApply>>> {
    return await apply(input.instance, ({ instance }) => {
      if (instance.state === "stopped") {
        return fail("conflict", "workflow instance is stopped");
      }
      return ok({
        instance: instance.id,
        change: { kind: "handoff" },
        by: { kind: "program" },
        handoffs: [input.plan],
      });
    });
  }

  // flow의 agent()가 report 없이 멈춘 session을 적는다(그 task의 결과는 agent()가 stalled 실패 값으로 checkpoint에 적는다).
  async function recordStall(input: {
    instance: Id<"wfi">;
    step: string;
    task?: string;
    session: Id<"ses"> | null;
    reason?: string;
    message?: string;
  }): Promise<Result<void>> {
    let alreadyStalled = false;
    const done = await apply(input.instance, (state) => {
      const lastStalled = state.lines.findLast(
        (l) => l.kind === "step_stalled" && l.session === input.session,
      );
      if (
        input.session !== null &&
        lastStalled !== undefined &&
        !state.lines.some(
          (l) =>
            Number(l.seq) > Number(lastStalled.seq) &&
            ((l.kind === "retried" && l.session === input.session) ||
              (l.kind === "handed" && l.receiver === input.session)),
        )
      ) {
        alreadyStalled = true;
        return fail("conflict", "step already stalled");
      }
      return ok({
        instance: state.instance.id,
        change: {
          kind: "step_stalled",
          step: input.step,
          task: input.task ?? null,
          session: input.session,
          ...(input.reason !== undefined ? { reason: input.reason } : {}),
          ...(input.message !== undefined ? { message: input.message } : {}),
        },
        by: { kind: "lophn" },
      });
    });
    return done.ok || alreadyStalled ? ok(undefined) : done;
  }

  async function reconcileOne(id: Id<"wfi">): Promise<{
    relaunch?: {
      instance: State["instance"];
      checkpoints: WorkflowCheckpoint[];
    };
  }> {
    const read = await store.read(id);
    if (!read.ok) {
      skip(id, read.error.code);
      return {};
    }
    const { instance, lines, tasks } = read.value;
    const checkpoints = tasks.flatMap((t) => {
      const cp = checkpointOfTask(t);
      return cp === null ? [] : [cp];
    });
    const flowInstance = isFlowInstance(instance, lines);

    if (flowInstance) {
      const hasSnapshot =
        instance.code_snapshot !== undefined && instance.code_snapshot !== null;
      // Pre-Phase-4 running flow instance(code_snapshot 없고 checkpoint 없음):
      // lophn_restarted 줄을 남기고 blocked로 둔다(replay하지 않는다).
      if (!hasSnapshot && checkpoints.length === 0) {
        const alreadyMarked = lines.some((l) => l.kind === "lophn_restarted");
        if (!alreadyMarked) {
          await appendRestartLine(id, null, null, null);
        }
        return {};
      }

      let interruptedAny = false;
      let restartStep: string | null = null;
      let restartReceiver: Id<"ses"> | null = null;
      let restartTask: string | null = null;

      for (const cp of checkpoints) {
        if (cp.state !== "started") continue;
        if (cp.kind === "workflow" || cp.kind === "step") {
          // sub-workflow는 기존 자식 instance id에 재부착한다.
          continue;
        }
        const sessionRef =
          cp.handle_ref !== null && cp.handle_ref.startsWith("ses_")
            ? (cp.handle_ref as Id<"ses">)
            : null;
        if (cp.kind === "human") {
          // idle human 대기(turn이 재시작으로 끊기지 않음)는 started(needs_you)를 그대로 유지한다.
          const interrupted =
            sessionRef === null
              ? true
              : await wasSessionInterruptedOnRestart(sessionRef, id, cp.key);
          if (!interrupted) {
            if (sessionRef !== null)
              await adoptCall(sessionRef, id, cp.key, true);
            continue;
          }
        }
        // agent / tool / 끊긴 human: 절대 자동 재실행하지 않고 interrupted로 확정한다.
        await upsertCheckpoint({
          instance: id,
          key: cp.key,
          kind: cp.kind,
          state: "interrupted",
          handle_ref: cp.handle_ref,
          error: {
            reason: "interrupted",
            message: `lophn restarted while ${cp.kind} was running`,
            ...(sessionRef !== null ? { session: sessionRef } : {}),
          },
        });
        interruptedAny = true;
        if (restartReceiver === null && sessionRef !== null) {
          restartStep = cp.key;
          restartReceiver = sessionRef;
          restartTask = cp.key;
        }
      }

      if (interruptedAny) {
        await appendRestartLine(id, restartStep, restartReceiver, restartTask);
      }

      if (hasSnapshot) {
        const latestCheckpoints = await loadCheckpointsOf(id);
        return {
          relaunch: {
            instance,
            checkpoints: latestCheckpoints.ok
              ? latestCheckpoints.value
              : checkpoints,
          },
        };
      }
      return {};
    }

    // YAML running instance: 절대 자동 재넘기기하지 않는다. 돌던 task는 interrupted가 되고(command가 고친다) lophn_restarted 줄이 남는다.
    // 쉬던 사람 task와 다른 컴퓨터로 보낸 task(거기서 계속 돈다)는 그대로다.
    for (const task of tasks) {
      if (task.state !== "started" || task.step === null) continue;
      const session = task.handle_ref;
      if (session === null || !session.startsWith("ses_")) continue;
      if (task.assignee?.human === true || task.kind === "human") {
        const interrupted = await wasSessionInterruptedOnRestart(
          session as Id<"ses">,
          id,
          task.key,
        );
        if (!interrupted) {
          await adoptCall(session as Id<"ses">, id, task.key, true);
          continue;
        }
      }
      await appendRestartLine(id, task.step, session as Id<"ses">, task.key);
    }
    return {};
  }

  async function enrichEntry(
    project: { id: Id<"prj">; name: string },
    file: Parameters<typeof entryOf>[2],
    sdkInfo: Awaited<ReturnType<typeof resolveFlowSdkInfo>>,
  ) {
    let enrichedFile = file;
    if (
      (file.doc === undefined || (file.flow && file.flow_code === undefined)) &&
      snapshots?.readFolderFiles !== undefined
    ) {
      const folderFiles = await snapshots.readFolderFiles(
        project.id,
        file.name,
      );
      if (folderFiles.ok) {
        enrichedFile = {
          ...file,
          ...(file.doc === undefined
            ? { doc: folderFiles.value[WORKFLOW_DOC_FILE] ?? null }
            : {}),
          ...(file.flow && file.flow_code === undefined
            ? { flow_code: folderFiles.value[WORKFLOW_FLOW_FILE] ?? null }
            : {}),
        };
      }
    }
    const entry = entryOf(
      project.id,
      `${project.name}/${enrichedFile.name}`,
      enrichedFile,
      sdkInfo,
    );
    if (entry.steps === null || entry.participants === null) {
      return entry;
    }
    const participants = entry.participants;
    const steps = await Promise.all(
      entry.steps.map(async (step) => {
        if (step.open !== undefined) return step;
        const by = participants[step.by];
        if (by === undefined) {
          return entry.kind === "agent"
            ? { ...step, open: "tab" as const }
            : step;
        }
        if ("kind" in by) {
          return { ...step, open: "tab" as const };
        }
        if (by.open !== undefined) {
          return { ...step, open: by.open };
        }
        if (agents?.defaultOpen === undefined) return step;
        const resolved = await agents.defaultOpen({
          agent: by.agent,
          workspace: by.workspace ?? { project: project.id },
        });
        return resolved === undefined ? step : { ...step, open: resolved };
      }),
    );
    return { ...entry, steps };
  }

  return {
    programExited,
    upsertCheckpoint,
    loadCheckpoints: loadCheckpointsOf,
    runAgentCall,
    runHumanStep,
    createFlowWorktree,
    runSubWorkflow,
    escalate,
    resume,
    handOffStep,
    recordStall,
    subscribeReports,
    notifyInstanceUpdated,
    setAgentPorts(ports: AgentPrimitivePorts) {
      agentPorts = ports;
    },

    async list(
      input: z.output<typeof workflowList.input>,
      defaultProject: string | null,
    ): Promise<Result<z.output<typeof workflowList.output>>> {
      const ref = input.project ?? defaultProject;
      if (ref === null) {
        return fail("invalid_input", "give a project");
      }
      const project = await projects.resolve(ref);
      if (!project.ok) return project;
      const listed = await files.list(project.value.id);
      if (!listed.ok) return listed;
      const sdkInfo = await resolveFlowSdkInfo();
      const workflows = await Promise.all(
        listed.value.map((file) => enrichEntry(project.value, file, sdkInfo)),
      );
      if (agents === undefined) {
        return ok({ workflows });
      }
      const callable = await agents.listCallable(project.value.id);
      if (!callable.ok) return callable;
      return ok({
        workflows,
        callable_agents: callable.value,
      });
    },

    async rename(
      input: z.output<typeof workflowRename.input>,
      defaultProject: string | null,
    ): Promise<Result<z.output<typeof workflowRename.output>>> {
      const ref = input.project ?? defaultProject;
      if (ref === null) {
        return fail("invalid_input", "give a project");
      }
      const project = await projects.resolve(ref);
      if (!project.ok) return project;
      if (input.from === input.to) {
        return fail(
          "conflict",
          "target workflow name must differ from current name",
        );
      }
      const listed = await files.list(project.value.id);
      if (!listed.ok) return listed;
      if (!listed.value.some((f) => f.name === input.from)) {
        return fail("not_found", "workflow not found");
      }
      if (listed.value.some((f) => f.name === input.to)) {
        return fail("conflict", `workflow '${input.to}' already exists`);
      }
      if (typeof files.rename !== "function") {
        return fail("unavailable", "workflow rename is not configured");
      }
      const renamed = await files.rename(
        project.value.id,
        input.from,
        input.to,
      );
      if (!renamed.ok) return renamed;
      // 가리키는 쪽(job, instance, SDK 검토 기록, 창 배치)은 바뀌지 않는 정의 id를 쓰므로 고칠 것이 없다.
      return ok({
        project: project.value.id,
        from: input.from,
        to: input.to,
      });
    },

    async remove(
      input: z.output<typeof workflowDelete.input>,
      defaultProject: string | null,
    ): Promise<Result<z.output<typeof workflowDelete.output>>> {
      const ref = input.project ?? defaultProject;
      if (ref === null) {
        return fail("invalid_input", "give a project");
      }
      const project = await projects.resolve(ref);
      if (!project.ok) return project;
      const listed = await files.list(project.value.id);
      if (!listed.ok) return listed;
      const definition = listed.value.find((f) => f.name === input.name);
      if (definition === undefined) {
        return fail("not_found", "workflow not found");
      }
      if (typeof files.remove !== "function") {
        return fail("unavailable", "workflow delete is not configured");
      }
      // 정의 id가 없는 폴더(workflow.yaml이 없거나 읽히지 않는다)는 가리키는 쪽이 없다. 폴더만 지운다.
      const workflowId = definition.id ?? null;
      const running = await store.running();
      if (!running.ok) return running;
      for (const inst of running.value) {
        if (
          inst.project === project.value.id &&
          (workflowId === null
            ? inst.workflow === input.name && inst.workflow_id == null
            : inst.workflow_id === workflowId)
        ) {
          const stopped = await stopRecursive(
            inst.id as Id<"wfi">,
            { kind: "user" },
            new Set(),
          );
          if (!stopped.ok && stopped.error.code !== "conflict") {
            return stopped;
          }
        }
      }
      // 그 workflow를 시작하는 job과 SDK 검토 기록은 그래프가 같은 tx에서 지우고 창 배치는 commit 뒤 정리가 지운다. 폴더는 그 뒤에 지운다.
      let erasedJobs = 0;
      if (workflowId !== null && objects !== undefined) {
        const graph = await objects.remove({
          kind: "workflow",
          id: workflowId,
        });
        if (!graph.ok) return graph;
        erasedJobs = graph.value.removed.filter(
          (one) => one.kind === "job",
        ).length;
      }
      const removed = await files.remove(project.value.id, input.name);
      if (!removed.ok) return removed;
      return ok({
        project: project.value.id,
        name: input.name,
        erased_jobs: erasedJobs,
        follow_ups: [],
        handoff_session: null,
      });
    },

    async exportWorkflow(
      input: z.output<typeof workflowExport.input>,
    ): Promise<Result<z.output<typeof workflowExport.output>>> {
      const project = await projects.resolve(input.project);
      if (!project.ok) return project;
      if (typeof files.exportBundle !== "function") {
        return fail("unavailable", "workflow export is not configured");
      }
      const exported = await files.exportBundle(project.value.id, input.name);
      if (!exported.ok) return exported;
      return ok({
        project: project.value.id,
        name: input.name,
        files: exported.value,
      });
    },

    async importWorkflow(
      input: z.output<typeof workflowImport.input>,
    ): Promise<Result<z.output<typeof workflowImport.output>>> {
      const project = await projects.resolve(input.project);
      if (!project.ok) return project;
      if (typeof files.importBundle !== "function") {
        return fail("unavailable", "workflow import is not configured");
      }
      const imported = await files.importBundle(
        project.value.id,
        input.name,
        input.files,
        { overwrite: input.overwrite === true },
      );
      if (!imported.ok) return imported;
      return ok({
        project: project.value.id,
        name: input.name,
        files_written: imported.value.files_written,
      });
    },

    async setDefaults(
      input: z.output<typeof workflowSetDefaults.input>,
    ): Promise<Result<z.output<typeof workflowSetDefaults.output>>> {
      if (
        input.default_step === undefined &&
        input.open === undefined &&
        input.worktree === undefined &&
        (input.step_open === undefined ||
          Object.keys(input.step_open).length === 0) &&
        (input.inputs === undefined || Object.keys(input.inputs).length === 0)
      ) {
        return fail("invalid_input", "no default changes provided");
      }
      const project = await projects.resolve(input.project);
      if (!project.ok) return project;
      if (typeof files.writeDeclaration !== "function") {
        return fail(
          "unavailable",
          "workflow declaration write is not configured",
        );
      }
      const listed = await files.list(project.value.id);
      if (!listed.ok) return listed;
      const file = listed.value.find((f) => f.name === input.workflow);
      if (file === undefined) return fail("not_found", "workflow not found");
      if (file.declaration === null) {
        return fail("conflict", "workflow.yaml is missing");
      }
      const parsed = parseDeclaration(file);
      if (!parsed.ok) return fail("conflict", parsed.problem.message);

      if (file.flow) {
        if (input.default_step !== undefined) {
          return fail("invalid_input", "a flow has no default_step");
        }
      }

      if (
        input.inputs !== undefined &&
        Object.keys(input.inputs).length > 0 &&
        agents !== undefined
      ) {
        const declarations = parsed.declaration.inputs ?? {};
        const needsCallable = Object.entries(input.inputs).some(
          ([key, value]) =>
            declarations[key]?.type === "agent" &&
            value !== null &&
            value !== undefined,
        );
        if (needsCallable) {
          const callable = await agents.listCallable(project.value.id);
          if (!callable.ok) return callable;
          const allowed = new Set(callable.value.map((a) => a.name));
          for (const [key, value] of Object.entries(input.inputs)) {
            if (
              declarations[key]?.type === "agent" &&
              value !== null &&
              value !== undefined
            ) {
              if (typeof value !== "string" || !allowed.has(value)) {
                return fail(
                  "invalid_input",
                  `inputs.${key}: unknown or uncallable agent '${String(value)}'`,
                );
              }
            }
          }
        }
      }

      const patched = patchWorkflowDeclarationYaml(file.declaration, {
        ...(input.default_step !== undefined
          ? { default_step: input.default_step }
          : {}),
        ...(input.open !== undefined ? { open: input.open } : {}),
        ...(input.worktree !== undefined ? { worktree: input.worktree } : {}),
        ...(input.step_open !== undefined
          ? { step_open: input.step_open }
          : {}),
        ...(input.inputs !== undefined ? { inputs: input.inputs } : {}),
      });
      if (!patched.ok) return patched;

      const updatedFile = { ...file, declaration: patched.value };
      const rechecked = parseDeclaration(updatedFile);
      if (!rechecked.ok) {
        return fail("invalid_input", rechecked.problem.message);
      }

      const written = await files.writeDeclaration(
        project.value.id,
        input.workflow,
        patched.value,
      );
      if (!written.ok) return written;

      const sdkInfo = await resolveFlowSdkInfo();
      const entry = await enrichEntry(project.value, updatedFile, sdkInfo);
      return ok({ entry });
    },

    start,

    // 일회성 workflow(base 없음) 또는 기존 workflow의 instance 전용 override(base + override)를 시작한다.
    // agent 호출이면 검증·flow type-check 뒤에 approver(사람 전용 승인 카드)를 거친다.
    async run(
      input: z.output<typeof workflowRun.input>,
      by: StartedBy,
      options?: {
        defaultProject?: string | null;
        scopedProject?: string | null;
        approver?: WorkflowRunApprover;
        // 다른 컴퓨터의 mail이 연 session(또는 그 자손)은 다른 컴퓨터로 향하는 workflow를 돌리지 못한다.
        forbidRemote?: boolean;
      },
    ): Promise<Result<z.output<typeof workflowRun.output>>> {
      let explicitTitle: string | null = null;
      if (input.title !== undefined) {
        const checkedTitle = renameWorkflowTitle(input.title);
        if (!checkedTitle.ok) return checkedTitle;
        explicitTitle = checkedTitle.value;
      }

      if (input.workflow === undefined) {
        // ---------- 일회성(one-off) 모드 ----------
        if (input.override !== undefined) {
          return fail(
            "invalid_input",
            "override requires a base workflow key (<project>/<name>)",
          );
        }
        const projectRef =
          input.project ?? options?.defaultProject ?? undefined;
        if (projectRef === undefined || projectRef === "") {
          return fail(
            "invalid_input",
            "project is required for a one-off workflow",
          );
        }
        const project = await projects.resolve(projectRef);
        if (!project.ok) return project;
        if (
          options?.scopedProject !== undefined &&
          options.scopedProject !== null &&
          project.value.id !== options.scopedProject
        ) {
          return err({
            code: "forbidden",
            message: "an agent can only run workflows in its own project",
          });
        }

        const isFlow = hasFlowEntryFile(input.files);
        if (input.files !== undefined && !isFlow) {
          return fail(
            "invalid_input",
            `files must include ${WORKFLOW_FLOW_FILE}`,
          );
        }

        const workflowName = input.name ?? "one-off";
        const participants = input.participants ?? {};
        if (
          options?.forbidRemote === true &&
          Object.values(participants).some(
            (p) => !("kind" in p) && p.on !== undefined,
          )
        ) {
          return err({
            code: "forbidden",
            message:
              "a session opened by mail from another computer cannot run a workflow on another computer",
          });
        }
        let steps: ReturnType<typeof stepsOf> = [];
        let checkedFiles: Record<string, string> | undefined;

        if (isFlow) {
          if (input.step !== undefined) {
            return fail("invalid_input", "a flow has no step to start from");
          }
          const validatedFiles = mergeWorkflowFiles({}, input.files!);
          if (!validatedFiles.ok) return validatedFiles;
          checkedFiles = validatedFiles.value;
          if (flowChecker !== undefined) {
            const checked = await flowChecker(checkedFiles);
            if (!checked.ok) return checked;
            if (checked.value.errors.length > 0) {
              return fail(
                "invalid_input",
                `flow.ts has type errors:\n${checked.value.errors.join("\n")}`,
              );
            }
          }
          if (input.steps !== undefined && input.steps.length > 0) {
            const normalized = normalizeInlineSteps(input.steps);
            if (!normalized.ok) return normalized;
            steps = normalized.value;
          }
        } else {
          if (
            Object.keys(participants).length === 0 ||
            input.steps === undefined ||
            input.steps.length === 0
          ) {
            return fail(
              "invalid_input",
              "a one-off YAML workflow requires participants and at least one step (or provide files with flow.ts)",
            );
          }
          const normalized = normalizeInlineSteps(input.steps);
          if (!normalized.ok) return normalized;
          steps = normalized.value;
          if (
            input.step !== undefined &&
            !steps.some((s) => s.name === input.step)
          ) {
            return fail("not_found", "step not found");
          }
        }

        const flowAgent = isFlow
          ? (input.agent ?? LOPHN_AGENT_HANDLE)
          : undefined;
        if (options?.approver !== undefined) {
          const lines = buildOneOffApprovalLines({
            projectName: project.value.name,
            workflow: workflowName,
            execution: isFlow ? "flow" : "agent",
            participants,
            steps,
            ...(checkedFiles !== undefined ? { files: checkedFiles } : {}),
            ...(flowAgent !== undefined ? { flowAgent } : {}),
            ...(input.open !== undefined ? { open: input.open } : {}),
            text: input.text,
          });
          const approved = await options.approver({
            project: project.value.id,
            mode: "one_off",
            workflow: workflowName,
            execution: isFlow ? "flow" : "agent",
            lines,
            ...(input.tool_call !== undefined
              ? { toolCall: input.tool_call }
              : {}),
          });
          if (!approved.ok) return approved;
        }

        const validatedInputs =
          input.inputs !== undefined && Object.keys(input.inputs).length > 0
            ? input.inputs
            : undefined;
        const modesResolved = await resolveParticipantModes({
          project: project.value.id,
          workflow: workflowName,
          participants,
          steps: isFlow ? undefined : steps,
          explicit: undefined,
          explicitSteps: undefined,
          by,
          maxMode: undefined,
          callableRuntimeByName: undefined,
        });
        if (!modesResolved.ok) return modesResolved;
        const { participantModes, stepModes } = modesResolved.value;

        if (isFlow) {
          if (snapshots === undefined || snapshots.captureFiles === undefined) {
            return fail("unavailable", "workflow snapshots are not configured");
          }
          const captured = await snapshots.captureFiles(checkedFiles!);
          if (!captured.ok) return captured;
          const id = ids.newId("wfi") as Id<"wfi">;
          const initialTitle =
            explicitTitle ?? autoWorkflowTitle(input.text, validatedInputs);
          const flowSteps = steps.map((s) => {
            const override = input.step_open?.[s.name];
            return override !== undefined ? { ...s, open: override } : s;
          });
          const created = await store.create({
            id,
            project: project.value.id,
            workflow: workflowName,
            ...(initialTitle !== null ? { title: initialTitle } : {}),
            input: input.text,
            ...(validatedInputs !== undefined
              ? { inputs: validatedInputs }
              : {}),
            code_snapshot: captured.value,
            ...(input.open !== undefined ? { open_mode: input.open } : {}),
            ...(participantModes !== undefined
              ? { participant_modes: participantModes }
              : {}),
            one_off: true,
            flow_agent: flowAgent!,
            ...(by.kind === "agent" ? { editor_session: by.session } : {}),
            participants,
            steps: flowSteps,
            started_by: by,
            handoff: null,
          });
          if (!created.ok) return created;
          if (explicitTitle === null) {
            onTitleNeeded?.({
              instance: id,
              workflow: workflowName,
              input: created.value.instance.input,
              ...(created.value.instance.inputs !== undefined
                ? { inputs: created.value.instance.inputs }
                : {}),
              expected: created.value.instance.title ?? null,
            });
          }
          const launched = await flows.launch({
            instance: id,
            project: project.value.id,
            workflow: workflowName,
            input: created.value.instance.input,
            ...(created.value.instance.inputs !== undefined
              ? { inputs: created.value.instance.inputs }
              : {}),
            agent: flowAgent!,
            checkpoints: [],
            codeSnapshot:
              created.value.instance.code_snapshot ?? captured.value,
          });
          if (launched.ok) return created;
          await programExited({
            instance: id,
            code: null,
            stderr_tail: launched.error.message,
          });
          const again = await store.read(id);
          return ok({
            instance: again.ok ? again.value.instance : created.value.instance,
            handed: null,
          });
        }

        const effectiveSteps = steps.map((s) => {
          const override = input.step_open?.[s.name] ?? input.open;
          const stepMode = stepModes?.[s.name];
          return {
            ...s,
            ...(override !== undefined ? { open: override } : {}),
            ...(stepMode !== undefined ? { permission_mode: stepMode } : {}),
          };
        });
        const firstStep = input.step ?? effectiveSteps[0]!.name;
        const id = ids.newId("wfi") as Id<"wfi">;
        const initialTitle =
          explicitTitle ?? autoWorkflowTitle(input.text, validatedInputs);
        if (!effectiveSteps.some((s) => s.name === firstStep)) {
          return fail("not_found", "step not found");
        }
        const oneOffHandoff = await firstHandoff({
          id,
          project: project.value.id,
          workflow: workflowName,
          title: initialTitle,
          participants,
          steps: effectiveSteps,
          step: firstStep,
          text: input.text,
          ...(validatedInputs !== undefined ? { inputs: validatedInputs } : {}),
        });
        const created = await store.create({
          id,
          project: project.value.id,
          workflow: workflowName,
          ...(initialTitle !== null ? { title: initialTitle } : {}),
          input: input.text,
          ...(validatedInputs !== undefined ? { inputs: validatedInputs } : {}),
          ...(input.open !== undefined ? { open_mode: input.open } : {}),
          ...(participantModes !== undefined
            ? { participant_modes: participantModes }
            : {}),
          one_off: true,
          ...(by.kind === "agent" ? { editor_session: by.session } : {}),
          participants,
          steps: effectiveSteps,
          started_by: by,
          handoff: oneOffHandoff,
        });
        if (created.ok && explicitTitle === null) {
          onTitleNeeded?.({
            instance: id,
            workflow: workflowName,
            input: created.value.instance.input,
            ...(created.value.instance.inputs !== undefined
              ? { inputs: created.value.instance.inputs }
              : {}),
            expected: created.value.instance.title ?? null,
          });
        }
        return created;
      }

      // ---------- 기존 workflow의 instance 전용 override 모드 ----------
      if (
        input.name !== undefined ||
        input.participants !== undefined ||
        input.steps !== undefined ||
        input.files !== undefined ||
        input.agent !== undefined
      ) {
        return fail(
          "invalid_input",
          "use the override object when customizing an existing workflow",
        );
      }
      const [projectRef, name] = input.workflow.split("/") as [string, string];
      const project = await projects.resolve(projectRef);
      if (!project.ok) return project;
      if (
        options?.scopedProject !== undefined &&
        options.scopedProject !== null &&
        project.value.id !== options.scopedProject
      ) {
        return err({
          code: "forbidden",
          message: "an agent can only run workflows in its own project",
        });
      }
      const listed = await files.list(project.value.id);
      if (!listed.ok) return listed;
      const file = listed.value.find((f) => f.name === name);
      if (file === undefined) {
        return fail("not_found", "workflow not found");
      }
      const sdkInfo = await resolveFlowSdkInfo();
      const entry = entryOf(project.value.id, input.workflow, file, sdkInfo);
      const parsed = parseDeclaration(file);
      if (!entry.startable || !parsed.ok) {
        return fail(
          "conflict",
          entry.problem?.message ?? "workflow cannot be started",
        );
      }
      if (entry.kind === "coordinator") {
        return fail("conflict", COORDINATOR_START_TEXT);
      }

      let validatedInputs: Record<string, unknown> | undefined;
      let callableRuntimeByName: Map<string, string | undefined> | undefined;
      if (parsed.declaration.inputs !== undefined) {
        let callableAgents: ReadonlySet<string> | undefined;
        const needsAgents = Object.values(parsed.declaration.inputs).some(
          (field) => field.type === "agent",
        );
        if (needsAgents && agents !== undefined) {
          const callable = await agents.listCallable(project.value.id);
          if (!callable.ok) return callable;
          callableAgents = new Set(callable.value.map((a) => a.name));
          callableRuntimeByName = new Map(
            callable.value.map((a) => [agentHandleKey(a.name), a.kind]),
          );
        }
        const checked = validateWorkflowInputs(
          parsed.declaration.inputs,
          input.inputs ?? {},
          callableAgents === undefined ? {} : { callableAgents },
        );
        if (!checked.ok) {
          const summary = Object.entries(checked.errors)
            .map(([field, msg]) => `${field}: ${msg}`)
            .join("; ");
          return fail("invalid_input", `invalid workflow inputs: ${summary}`);
        }
        if (Object.keys(checked.value).length > 0) {
          validatedInputs = checked.value;
        }
      } else if (
        input.inputs !== undefined &&
        Object.keys(input.inputs).length > 0
      ) {
        validatedInputs = input.inputs;
      }

      const baseParticipants = participantsOf(parsed.declaration);
      const baseSteps = file.flow
        ? flowStepsOf(parsed.declaration)
        : stepsOf(parsed.declaration);
      const applied = applyRunOverrides({
        baseParticipants,
        baseSteps,
        override: input.override,
      });
      if (!applied.ok) return applied;
      const { participants, steps: overriddenSteps, diffLines } = applied.value;
      if (
        options?.forbidRemote === true &&
        Object.values(participants).some(
          (p) => !("kind" in p) && p.on !== undefined,
        )
      ) {
        return err({
          code: "forbidden",
          message:
            "a session opened by mail from another computer cannot run a workflow on another computer",
        });
      }

      const filePatches = input.override?.files;
      const effectiveIsFlow = file.flow
        ? !(
            filePatches !== undefined &&
            Object.hasOwn(filePatches, WORKFLOW_FLOW_FILE) &&
            filePatches[WORKFLOW_FLOW_FILE] === null
          )
        : hasFlowEntryFile(filePatches);

      let mergedFiles: Record<string, string> | undefined;
      let fileChanges: string[] = [];
      if (effectiveIsFlow) {
        if (input.step !== undefined) {
          return fail("invalid_input", "a flow has no step to start from");
        }
        if (filePatches !== undefined) {
          let baseFolderFiles: Record<string, string> = {};
          if (file.flow) {
            if (
              snapshots === undefined ||
              snapshots.readFolderFiles === undefined
            ) {
              return fail(
                "unavailable",
                "workflow folder snapshot read is not configured",
              );
            }
            const loadedFolder = await snapshots.readFolderFiles(
              project.value.id,
              name,
            );
            if (!loadedFolder.ok) return loadedFolder;
            baseFolderFiles = loadedFolder.value;
          }
          const merged = mergeWorkflowFiles(baseFolderFiles, filePatches);
          if (!merged.ok) return merged;
          if (!Object.hasOwn(merged.value, WORKFLOW_FLOW_FILE)) {
            return fail(
              "invalid_input",
              `${WORKFLOW_FLOW_FILE} is required for a flow workflow`,
            );
          }
          mergedFiles = merged.value;
          fileChanges = summarizeFileChanges(baseFolderFiles, filePatches);
          if (flowChecker !== undefined) {
            const checked = await flowChecker(mergedFiles);
            if (!checked.ok) return checked;
            if (checked.value.errors.length > 0) {
              return fail(
                "invalid_input",
                `flow.ts has type errors:\n${checked.value.errors.join("\n")}`,
              );
            }
          }
        }
      } else {
        if (filePatches !== undefined) {
          return fail(
            "invalid_input",
            `override.files must include ${WORKFLOW_FLOW_FILE} for a flow workflow`,
          );
        }
        if (
          Object.keys(participants).length === 0 ||
          overriddenSteps.length === 0
        ) {
          return fail(
            "invalid_input",
            "YAML workflow requires participants and at least one step after overrides",
          );
        }
      }

      const flowAgent = effectiveIsFlow
        ? (input.override?.agent ??
          parsed.declaration.agent ??
          LOPHN_AGENT_HANDLE)
        : undefined;
      const isOverridden =
        input.override !== undefined ||
        input.open !== undefined ||
        (input.step_open !== undefined &&
          Object.keys(input.step_open).length > 0);

      if (options?.approver !== undefined) {
        const lines = buildOverrideApprovalLines({
          projectName: project.value.name,
          workflow: name,
          execution: effectiveIsFlow ? "flow" : "agent",
          diffLines,
          fileChanges,
          ...(input.override?.agent !== undefined
            ? { flowAgentOverride: input.override.agent }
            : {}),
          ...(input.open !== undefined ? { openOverride: input.open } : {}),
          text: input.text,
        });
        const approved = await options.approver({
          project: project.value.id,
          mode: "override",
          workflow: name,
          execution: effectiveIsFlow ? "flow" : "agent",
          lines,
          ...(input.tool_call !== undefined
            ? { toolCall: input.tool_call }
            : {}),
        });
        if (!approved.ok) return approved;
      }

      const modesResolved = await resolveParticipantModes({
        project: project.value.id,
        workflow: name,
        participants,
        steps: effectiveIsFlow ? undefined : overriddenSteps,
        explicit: undefined,
        explicitSteps: undefined,
        by,
        maxMode: undefined,
        callableRuntimeByName,
      });
      if (!modesResolved.ok) return modesResolved;
      const { participantModes, stepModes } = modesResolved.value;

      if (effectiveIsFlow) {
        let codeSnapshot: string | undefined;
        if (mergedFiles !== undefined) {
          if (snapshots === undefined || snapshots.captureFiles === undefined) {
            return fail("unavailable", "workflow snapshots are not configured");
          }
          const captured = await snapshots.captureFiles(mergedFiles);
          if (!captured.ok) return captured;
          codeSnapshot = captured.value;
        } else if (snapshots !== undefined) {
          const captured = await snapshots.capture(project.value.id, name);
          if (!captured.ok) return captured;
          codeSnapshot = captured.value;
        }
        const id = ids.newId("wfi") as Id<"wfi">;
        const initialTitle =
          explicitTitle ?? autoWorkflowTitle(input.text, validatedInputs);
        const flowSteps = overriddenSteps.map((s) => {
          const override = input.step_open?.[s.name];
          return override !== undefined ? { ...s, open: override } : s;
        });
        const effectiveOpen = input.open ?? parsed.declaration.open;
        const created = await store.create({
          id,
          project: project.value.id,
          workflow: name,
          ...(file.id != null ? { workflow_id: file.id } : {}),
          ...(initialTitle !== null ? { title: initialTitle } : {}),
          input: input.text,
          ...(validatedInputs !== undefined ? { inputs: validatedInputs } : {}),
          ...(codeSnapshot !== undefined
            ? { code_snapshot: codeSnapshot }
            : {}),
          ...(effectiveOpen !== undefined ? { open_mode: effectiveOpen } : {}),
          ...(participantModes !== undefined
            ? { participant_modes: participantModes }
            : {}),
          ...(isOverridden ? { overridden: true } : {}),
          ...(flowAgent !== undefined ? { flow_agent: flowAgent } : {}),
          ...(by.kind === "agent" ? { editor_session: by.session } : {}),
          participants,
          steps: flowSteps,
          started_by: by,
          handoff: null,
        });
        if (!created.ok) return created;
        if (explicitTitle === null) {
          onTitleNeeded?.({
            instance: id,
            workflow: name,
            input: created.value.instance.input,
            ...(created.value.instance.inputs !== undefined
              ? { inputs: created.value.instance.inputs }
              : {}),
            expected: created.value.instance.title ?? null,
          });
        }
        const launched = await flows.launch({
          instance: id,
          project: project.value.id,
          workflow: name,
          input: created.value.instance.input,
          ...(created.value.instance.inputs !== undefined
            ? { inputs: created.value.instance.inputs }
            : {}),
          agent: flowAgent!,
          checkpoints: [],
          ...(created.value.instance.code_snapshot !== undefined
            ? { codeSnapshot: created.value.instance.code_snapshot }
            : {}),
        });
        if (launched.ok) return created;
        await programExited({
          instance: id,
          code: null,
          stderr_tail: launched.error.message,
        });
        const again = await store.read(id);
        return ok({
          instance: again.ok ? again.value.instance : created.value.instance,
          handed: null,
        });
      }

      const steps = overriddenSteps.map((s) => {
        const override = input.step_open?.[s.name] ?? input.open;
        const stepMode = stepModes?.[s.name];
        return {
          ...s,
          ...(override !== undefined ? { open: override } : {}),
          ...(stepMode !== undefined ? { permission_mode: stepMode } : {}),
        };
      });
      const defaultStep =
        parsed.declaration.default_step !== undefined &&
        steps.some((s) => s.name === parsed.declaration.default_step)
          ? parsed.declaration.default_step
          : steps[0]!.name;
      const step = input.step ?? defaultStep;
      if (!steps.some((s) => s.name === step)) {
        return fail("not_found", "step not found");
      }
      const id = ids.newId("wfi") as Id<"wfi">;
      const initialTitle =
        explicitTitle ?? autoWorkflowTitle(input.text, validatedInputs);
      const overrideHandoff = await firstHandoff({
        id,
        project: project.value.id,
        workflow: name,
        title: initialTitle,
        participants,
        steps,
        step,
        text: input.text,
        ...(validatedInputs !== undefined ? { inputs: validatedInputs } : {}),
      });
      const created = await store.create({
        id,
        project: project.value.id,
        workflow: name,
        ...(file.id != null ? { workflow_id: file.id } : {}),
        ...(initialTitle !== null ? { title: initialTitle } : {}),
        input: input.text,
        ...(validatedInputs !== undefined ? { inputs: validatedInputs } : {}),
        ...(input.open !== undefined ? { open_mode: input.open } : {}),
        ...(participantModes !== undefined
          ? { participant_modes: participantModes }
          : {}),
        ...(isOverridden ? { overridden: true } : {}),
        ...(by.kind === "agent" ? { editor_session: by.session } : {}),
        participants,
        steps,
        started_by: by,
        handoff: overrideHandoff,
      });
      if (created.ok && explicitTitle === null) {
        onTitleNeeded?.({
          instance: id,
          workflow: name,
          input: created.value.instance.input,
          ...(created.value.instance.inputs !== undefined
            ? { inputs: created.value.instance.inputs }
            : {}),
          expected: created.value.instance.title ?? null,
        });
      }
      return created;
    },

    // 실행 중·막힌 flow instance 하나의 code_snapshot만 패치한다(원본 workflow 폴더는 건드리지 않는다).
    async overrideCode(
      input: z.output<typeof workflowOverrideCode.input>,
      by: LineBy,
      options?: {
        scopedProject?: string | null;
        approver?: WorkflowRunApprover;
      },
    ): Promise<Result<z.output<typeof workflowOverrideCode.output>>> {
      const read = await store.read(input.instance as Id<"wfi">);
      if (!read.ok) return read;
      const state = read.value;
      const { instance, lines } = state;
      if (
        options?.scopedProject !== undefined &&
        options.scopedProject !== null &&
        instance.project !== options.scopedProject
      ) {
        return err({
          code: "forbidden",
          message: "an agent can only override workflows in its own project",
        });
      }
      if (instance.state !== "running") {
        return fail("conflict", `workflow instance is ${instance.state}`);
      }
      if (!isFlowInstance(instance, lines)) {
        return fail(
          "conflict",
          "only flow workflow instances support code overrides",
        );
      }
      const checkpoints: WorkflowCheckpoint[] = state.tasks.flatMap((t) => {
        const cp = checkpointOfTask(t);
        return cp === null ? [] : [cp];
      });
      const hasInFlight = checkpoints.some(
        (cp) =>
          (cp.kind === "agent" || cp.kind === "tool") && cp.state === "started",
      );
      if (hasInFlight) {
        return fail(
          "conflict",
          "cannot override code while an agent or tool step is actively running",
        );
      }
      if (snapshots === undefined || snapshots.captureFiles === undefined) {
        return fail("unavailable", "workflow snapshots are not configured");
      }
      let currentFiles: Record<string, string>;
      if (
        instance.code_snapshot !== undefined &&
        instance.code_snapshot !== null
      ) {
        if (snapshots.readFiles === undefined) {
          return fail(
            "unavailable",
            "workflow snapshot read is not configured",
          );
        }
        const loaded = await snapshots.readFiles(instance.code_snapshot);
        if (!loaded.ok) return loaded;
        currentFiles = loaded.value;
      } else if (
        instance.one_off !== true &&
        snapshots.readFolderFiles !== undefined
      ) {
        const folder = folderNameOf(instance);
        if (folder === null) return fail("not_found", "workflow not found");
        const loaded = await snapshots.readFolderFiles(
          instance.project as Id<"prj">,
          folder,
        );
        if (!loaded.ok) return loaded;
        currentFiles = loaded.value;
      } else {
        return fail("conflict", "workflow instance has no code snapshot");
      }

      const merged = mergeWorkflowFiles(currentFiles, input.files);
      if (!merged.ok) return merged;
      if (!Object.hasOwn(merged.value, WORKFLOW_FLOW_FILE)) {
        return fail(
          "invalid_input",
          `${WORKFLOW_FLOW_FILE} cannot be removed from a flow instance`,
        );
      }
      if (flowChecker !== undefined) {
        const checked = await flowChecker(merged.value);
        if (!checked.ok) return checked;
        if (checked.value.errors.length > 0) {
          return fail(
            "invalid_input",
            `flow.ts has type errors:\n${checked.value.errors.join("\n")}`,
          );
        }
      }

      const shouldResume = input.resume !== false;
      const fileChanges = summarizeFileChanges(currentFiles, input.files);
      if (options?.approver !== undefined) {
        const approvalLines = buildOverrideCodeApprovalLines({
          instance: instance.id,
          workflow: instance.workflow,
          fileChanges,
          ...(input.agent !== undefined
            ? { flowAgentOverride: input.agent }
            : {}),
          resume: shouldResume,
        });
        const approved = await options.approver({
          project: instance.project as Id<"prj">,
          mode: "override_code",
          workflow: instance.workflow,
          execution: "flow",
          lines: approvalLines,
          ...(input.tool_call !== undefined
            ? { toolCall: input.tool_call }
            : {}),
        });
        if (!approved.ok) return approved;
      }

      const captured = await snapshots.captureFiles(merged.value);
      if (!captured.ok) return captured;

      await flows.stop(instance.id as Id<"wfi">);
      const updated = await apply(instance.id, ({ instance: fresh }) => {
        if (fresh.state !== "running") {
          return fail("conflict", `workflow instance is ${fresh.state}`);
        }
        return ok({
          instance: fresh.id,
          change: {
            kind: "code_updated",
            code_snapshot: captured.value,
            overridden: true,
            ...(input.agent !== undefined ? { flow_agent: input.agent } : {}),
          },
          by,
        });
      });
      if (!updated.ok) return updated;

      if (shouldResume) {
        const latestCheckpoints = await loadCheckpointsOf(
          instance.id as Id<"wfi">,
        ).then((r) => (r.ok ? r.value : checkpoints));
        const agent = await resolveFlowAgentName(
          instance.project as Id<"prj">,
          folderNameOf(instance),
          input.agent ?? instance.flow_agent,
        );
        const launched = await flows.launch({
          instance: instance.id as Id<"wfi">,
          project: instance.project as Id<"prj">,
          workflow: instance.workflow,
          ...(instance.workflow_id != null
            ? { workflow_id: instance.workflow_id }
            : {}),
          input: updated.value.instance.input,
          ...(updated.value.instance.inputs !== undefined
            ? { inputs: updated.value.instance.inputs }
            : {}),
          agent,
          checkpoints: latestCheckpoints,
          codeSnapshot: captured.value,
        });
        if (!launched.ok) {
          await programExited({
            instance: instance.id as Id<"wfi">,
            code: null,
            stderr_tail: launched.error.message,
          });
        }
      }

      const refreshed = await store.read(instance.id as Id<"wfi">);
      return ok({
        instance: refreshed.ok
          ? refreshed.value.instance
          : updated.value.instance,
      });
    },

    // 일회성 또는 override된 instance를 project의 정식 workflow 폴더로 저장(승격)한다.
    async save(
      input: z.output<typeof workflowSave.input>,
      options?: { scopedProject?: string | null },
    ): Promise<Result<z.output<typeof workflowSave.output>>> {
      if (typeof files.importBundle !== "function") {
        return fail("unavailable", "workflow save is not configured");
      }
      const read = await store.read(input.instance as Id<"wfi">);
      if (!read.ok) return read;
      const { instance, lines } = read.value;
      if (
        options?.scopedProject !== undefined &&
        options.scopedProject !== null &&
        instance.project !== options.scopedProject
      ) {
        return err({
          code: "forbidden",
          message: "an agent can only save workflows in its own project",
        });
      }

      const flow = isFlowInstance(instance, lines);
      const bundle: WorkflowExportFile[] = [];
      const encode = (text: string) =>
        Buffer.from(text, "utf8").toString("base64");

      if (flow) {
        let sourceFiles: Record<string, string> = {};
        if (
          instance.code_snapshot !== undefined &&
          instance.code_snapshot !== null
        ) {
          if (snapshots === undefined || snapshots.readFiles === undefined) {
            return fail(
              "unavailable",
              "workflow snapshot read is not configured",
            );
          }
          const loaded = await snapshots.readFiles(instance.code_snapshot);
          if (!loaded.ok) return loaded;
          sourceFiles = loaded.value;
        } else if (
          instance.one_off !== true &&
          snapshots?.readFolderFiles !== undefined
        ) {
          const folder = folderNameOf(instance);
          if (folder === null) return fail("not_found", "workflow not found");
          const loaded = await snapshots.readFolderFiles(
            instance.project as Id<"prj">,
            folder,
          );
          if (!loaded.ok) return loaded;
          sourceFiles = loaded.value;
        }
        if (!Object.hasOwn(sourceFiles, WORKFLOW_FLOW_FILE)) {
          return fail(
            "conflict",
            "flow instance has no flow.ts snapshot to save",
          );
        }
        const sdkInfo = await resolveFlowSdkInfo();
        const hasDecl = Object.hasOwn(sourceFiles, WORKFLOW_DECLARATION_FILE);
        for (const [path, content] of Object.entries(sourceFiles).sort(
          ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0),
        )) {
          bundle.push({ path, content_base64: encode(content) });
        }
        if (!hasDecl) {
          bundle.unshift({
            path: WORKFLOW_DECLARATION_FILE,
            content_base64: encode(
              serializeInstanceToYaml({
                instance,
                isFlow: true,
                flowSdkVersion: sdkInfo.current,
              }),
            ),
          });
        }
      } else {
        bundle.push({
          path: WORKFLOW_DECLARATION_FILE,
          content_base64: encode(
            serializeInstanceToYaml({
              instance,
              isFlow: false,
            }),
          ),
        });
      }

      const written = await files.importBundle(
        instance.project as Id<"prj">,
        input.name,
        bundle,
        { overwrite: input.overwrite === true },
      );
      if (!written.ok) return written;
      return ok({
        project: instance.project as Id<"prj">,
        name: input.name,
        kind: flow ? "flow" : "agent",
        files_written: written.value.files_written,
      });
    },

    // workflow가 보낸 call의 결과가 돌아왔다(`WORKFLOW_CALL_SETTLED_TOPIC`). 그 task를 끝내고 next의 task를 더한다.
    // next가 없는 결과는 그 task만 끝낸다(["end"]).
    async report(
      input: WorkflowResult,
      by: LineBy,
    ): Promise<Result<WorkflowResultOutcome>> {
      if (input.next?.includes("end") && input.next.length > 1) {
        return fail("invalid_input", "end cannot be combined with steps");
      }
      let next: string[] = input.next ?? [];
      let stalled = false;
      let plan: TaskPlan | null = null;
      let reporterKey: string | null = null;
      let reporterStep = input.task;
      let before: State | null = null;
      const done = await apply(input.instance as Id<"wfi">, (state) => {
        const { instance, lines } = state;
        before = state;
        plan = null;
        reporterKey = null;
        stalled = false;
        next = input.next ?? [];
        const session = input.session ?? "new";
        const base = {
          kind: "report" as const,
          text: input.text,
          session,
          ...(input.refs !== undefined ? { refs: input.refs } : {}),
          ...(input.data !== undefined ? { data: input.data } : {}),
        };
        // flow의 step session이 낸 report는 줄만 남는다(그 결과는 agent()·human()이 받는다).
        if (isFlowInstance(instance, lines)) {
          const flowStep = stepNameSchema.safeParse(input.task.split("/")[0]);
          if (!flowStep.success) {
            return fail("invalid_input", `invalid step: ${input.task}`);
          }
          reporterStep = flowStep.data;
          return ok({
            instance: instance.id,
            change: { ...base, step: flowStep.data, task: null, next },
            by,
          });
        }
        const reporter = reporterOf(
          state.tasks,
          input.task,
          by.kind === "agent" ? by.session : null,
        );
        if (!reporter.ok) return reporter;
        const task = reporter.value;
        reporterKey = task.key;
        reporterStep = task.step ?? input.task;
        if (instance.state === "stopped") {
          // 멈춘 run: 늦게 온 report의 줄만 남는다.
          return ok({
            instance: instance.id,
            change: { ...base, step: reporterStep, task: task.key, next },
            by,
          });
        }
        if (task.state === "pending") {
          return fail(
            "conflict",
            `task ${task.key} has not started; it waits for ${task.after.join(", ")}`,
          );
        }
        if (task.state === "completed" || task.state === "cancelled") {
          return fail(
            "conflict",
            `task ${task.key} is already ${task.state}; add a new task with lophn workflow add`,
          );
        }
        // 결과에 next가 없으면 마지막 step(선언한 next가 `[end]` 하나)만 그 task로 끝난다. 아니면 어디로 가는지 정하지 않았으므로 끝내지 않고
        // stall로 사람에게 보인다(`lophn result --next end`는 늘 끝낸다).
        if (input.next === undefined) {
          const declared = instance.steps.find((s) => s.name === task.step);
          if (declared?.next.length === 1 && declared.next[0] === "end") {
            next = ["end"];
          } else {
            stalled = true;
            return ok({
              instance: instance.id,
              change: {
                kind: "step_stalled" as const,
                step: reporterStep,
                task: task.key,
                session: by.kind === "agent" ? (by.session as Id<"ses">) : null,
                reason: "no_next",
                message: `the turn ended without \`lophn result --next\`; step ${reporterStep} lists ${declared?.next.join(", ") ?? "its next steps"}. Choose one with \`lophn result --next <step>\` (or end) and retry`,
              },
              by: { kind: "lophn" as const },
            });
          }
        }
        if (next.length === 0) {
          return ok({
            instance: instance.id,
            change: { ...base, step: reporterStep, task: task.key, next },
            by,
          });
        }
        const planned = planReport({
          instance,
          tasks: state.tasks,
          reporter: task.key,
          output: {
            summary: input.text,
            ...(input.refs !== undefined ? { refs: input.refs } : {}),
            ...(input.data !== undefined ? { data: input.data } : {}),
          },
          next,
        });
        if (!planned.ok) return planned;
        plan = planned.value;
        return ok({
          instance: instance.id,
          change: { ...base, step: reporterStep, task: task.key, next },
          by,
          tasks: { create: plan.create, cancel: plan.cancel },
          handoffs: startPlansOf(
            state,
            instance.steps,
            plan,
            "report",
            session,
          ),
        });
      });
      if (!done.ok) return done;
      const finalPlan = plan as TaskPlan | null;
      if (finalPlan !== null && before !== null) {
        await stopCancelledSessions(before, finalPlan.cancel);
      }
      // flow의 agent(mode: "report") / human() 대기자에게 즉시 알린다.
      if (by.kind === "agent" && !stalled) {
        emitReport({
          instance: input.instance as Id<"wfi">,
          step: reporterStep,
          session: by.session as Id<"ses">,
          summary: input.text,
          ...(input.refs !== undefined ? { refs: input.refs } : {}),
          ...(input.data !== undefined ? { data: input.data } : {}),
        });
      }
      return ok({
        line: done.value.line,
        task: reporterKey,
        tasks:
          finalPlan === null
            ? []
            : taskOutcomesOf(finalPlan, done.value.handed),
        instance_state: done.value.instance.state,
      });
    },

    // 다른 컴퓨터의 참가자가 낸 결과(reply mail). mail 입구가 부른다. 그 call로 넘긴 step이 없으면 null이다(Router의 보통 길로 간다).
    // 본 기록, report 줄, 다음 넘기기가 ApplyWorkflowChange 하나에서 된다. 그 기계로 보낸 열린 step이 아니거나 이미 본 mail이면 conflict다.
    // 결과는 그 task를 끝내고 next가 없으면 그 task만 끝난다.
    async remoteReport(
      mail: Extract<Mail, { kind: "reply" }>,
      origin: { machine: string; computer: string },
    ): Promise<Result<null | { line: string | null }>> {
      const report = mail.report;
      const hand = remote.handOf(mail.call);
      if (report === undefined || mail.body === null || !hand.ok) {
        return hand.ok ? ok(null) : hand;
      }
      if (hand.value === null) return ok(null);
      const { instance: id, step } = hand.value;
      const machine = origin.machine as Id<"mch">;
      let plan: TaskPlan | null = null;
      let before: State | null = null;
      const text = blocksText(mail.body);
      const done = await apply(id, (state) => {
        const { instance } = state;
        before = state;
        plan = null;
        const task = state.tasks.find((t) => t.handle_ref === mail.call);
        // next가 없거나 고를 수 없는 step이면 끝내지 않고 stall로 둔다(마지막 step만 next 없이 끝난다).
        const declared = instance.steps.find((s) => s.name === step);
        const terminal =
          declared?.next.length === 1 && declared.next[0] === "end";
        const next =
          report.next !== null
            ? [report.next]
            : terminal
              ? ["end"]
              : ([] as string[]);
        const reportBy: LineBy = {
          kind: "remote",
          machine,
          computer: origin.computer,
          name: mail.from.name,
        };
        const change = {
          kind: "report" as const,
          step,
          task: task?.key ?? null,
          text,
          next,
          session: report.session,
        };
        if (
          task === undefined ||
          instance.state === "stopped" ||
          !isOpenTask(task) ||
          task.state === "pending"
        ) {
          return ok({
            instance: instance.id,
            change,
            by: reportBy,
            mail: { mail, origin },
          });
        }
        if (next.length === 0) {
          return ok({
            instance: instance.id,
            change,
            by: reportBy,
            mail: { mail, origin },
          });
        }
        const planned = planReport({
          instance,
          tasks: state.tasks,
          reporter: task.key,
          output: { summary: text },
          next,
        });
        if (!planned.ok) {
          // 그 컴퓨터가 고를 수 없는 next(없는 step)는 끝내지 않고 stall로 둔다.
          return ok({
            instance: instance.id,
            change: { ...change, next: [] },
            by: reportBy,
            mail: { mail, origin },
          });
        }
        plan = planned.value;
        return ok({
          instance: instance.id,
          change,
          by: reportBy,
          tasks: { create: plan.create, cancel: plan.cancel },
          handoffs: startPlansOf(
            state,
            instance.steps,
            plan,
            "report",
            report.session,
          ),
          mail: { mail, origin },
        });
      });
      if (done.ok) {
        const finalPlan = plan as TaskPlan | null;
        if (finalPlan !== null && before !== null) {
          await stopCancelledSessions(before, finalPlan.cancel);
        }
        if (mail.from.session !== undefined) {
          emitReport({
            instance: id,
            step,
            session: mail.from.session as Id<"ses">,
            summary: text,
          });
        }
        return ok({ line: done.value.line });
      }
      // 다시 읽어 걸어도 instance가 계속 바뀌었다. 본 것으로 적지 않고 그 컴퓨터가 같은 mail을 다시 보내게 한다.
      return done.error.code === "conflict"
        ? err({ code: "unavailable", message: done.error.message })
        : done;
    },

    async edit(
      input: z.output<typeof workflowEdit.input>,
      by: LineBy,
      options?: { forbidRemote?: boolean },
    ): Promise<Result<z.output<typeof workflowEdit.output>>> {
      const { instance: id, ...edit } = input;
      if (
        options?.forbidRemote === true &&
        edit.op === "set_participant" &&
        !("kind" in edit.participant) &&
        edit.participant.on !== undefined
      ) {
        return err({
          code: "forbidden",
          message:
            "a session opened by mail from another computer cannot direct a workflow to another computer",
        });
      }
      let plan: TaskPlan | null = null;
      let before: State | null = null;
      const done = await apply(id, (state) => {
        const { instance, lines } = state;
        before = state;
        plan = null;
        if (instance.state === "stopped") {
          return fail("conflict", "workflow instance is stopped");
        }
        const flow = isFlowInstance(instance, lines);
        if (flow && (edit.op === "add_task" || edit.op === "cancel_task")) {
          return fail(
            "conflict",
            "tasks are added and cancelled only on YAML workflow instances",
          );
        }
        let steps = instance.steps;
        let session: SessionChoice = "new";
        if (edit.op === "add_task") {
          let def = steps.find((s) => s.name === edit.step);
          let by_ = edit.by;
          if (def === undefined) {
            if (edit.prompt === undefined) {
              return fail(
                "invalid_input",
                `no step '${edit.step}'; give a prompt to define it, or use one of: ${steps.map((s) => s.name).join(", ")}`,
              );
            }
            const owner =
              edit.by === undefined
                ? undefined
                : instance.participants[edit.by];
            if (owner === undefined) {
              return fail(
                "invalid_input",
                `a new step needs by: a participant key (${Object.keys(instance.participants).join(", ")})`,
              );
            }
            if ("kind" in owner && edit.with === undefined) {
              return fail("invalid_input", "a human step needs with");
            }
            def = {
              name: edit.step,
              by: edit.by!,
              with: edit.with ?? null,
              prompt: edit.prompt,
              in: edit.in ?? "",
              out: edit.out ?? "",
              next: edit.next ?? [],
              ...(edit.open !== undefined ? { open: edit.open } : {}),
              ...(edit.worktree === "new" || edit.worktree === "inherit"
                ? { worktree: edit.worktree }
                : {}),
            };
            steps = [...steps, def];
            // 새 정의의 by는 그 step의 기본 참가자일 뿐이다. task를 그 자리에 묶지 않는다.
            by_ = undefined;
          } else if (
            edit.prompt !== undefined ||
            edit.with !== undefined ||
            edit.in !== undefined ||
            edit.out !== undefined ||
            edit.next !== undefined
          ) {
            return fail(
              "invalid_input",
              `step '${edit.step}' exists; change its definition with update_step`,
            );
          }
          const planned = planAdd({
            instance: { ...instance, steps },
            tasks: state.tasks,
            add: {
              step: edit.step,
              ...(by_ !== undefined ? { by: by_ } : {}),
              ...(edit.after !== undefined ? { after: edit.after } : {}),
              ...(edit.wait !== undefined ? { wait: edit.wait } : {}),
              ...(edit.text !== undefined ? { text: edit.text } : {}),
            },
            def,
          });
          if (!planned.ok) return planned;
          plan = planned.value;
          session = edit.session ?? "new";
        } else if (edit.op === "cancel_task") {
          const planned = planCancel({
            instance,
            tasks: state.tasks,
            task: edit.task,
          });
          if (!planned.ok) return planned;
          plan = planned.value;
        } else if (edit.op === "remove_step") {
          const open = state.tasks.filter(
            (t) => t.step === edit.name && isOpenTask(t),
          );
          if (open.length > 0) {
            return fail(
              "conflict",
              `step '${edit.name}' has open tasks (${open.map((t) => t.key).join(", ")}); cancel them first`,
            );
          }
        }
        const current = plan as TaskPlan | null;
        const rawHandoffs =
          current !== null
            ? startPlansOf(state, steps, current, "edit", session)
            : undefined;
        const addedTaskKey =
          edit.op === "add_task" ? current?.create[0]?.key : undefined;
        const handoffs =
          rawHandoffs !== undefined &&
          edit.op === "add_task" &&
          edit.worktree !== undefined &&
          addedTaskKey !== undefined
            ? rawHandoffs.map((h) =>
                h.task === addedTaskKey ? { ...h, worktree: edit.worktree } : h,
              )
            : rawHandoffs;
        if (options?.forbidRemote === true && current !== null) {
          const touchesRemote =
            (handoffs ?? []).some(
              (h) => h.delivery !== null && "remote" in h.delivery,
            ) ||
            current.create.some(
              (t) => t.assignee?.participant.on !== undefined,
            );
          if (touchesRemote) {
            return err({
              code: "forbidden",
              message:
                "a session opened by mail from another computer cannot hand a workflow step to another computer",
            });
          }
        }
        return ok({
          instance: id,
          change: { kind: "edit", edit },
          by,
          ...(current !== null
            ? {
                tasks: { create: current.create, cancel: current.cancel },
                handoffs,
              }
            : {}),
        });
      });
      if (!done.ok) return done;
      const finalPlan = plan as TaskPlan | null;
      if (finalPlan !== null && before !== null) {
        await stopCancelledSessions(before, finalPlan.cancel);
      }
      return ok({
        line: done.value.line,
        tasks:
          finalPlan === null
            ? []
            : taskOutcomesOf(finalPlan, done.value.handed),
        instance_state: done.value.instance.state,
      });
    },

    async setEditorSession(
      instanceId: Id<"wfi">,
      session: Id<"ses"> | null,
    ): Promise<Result<State["instance"]>> {
      const done = await apply(instanceId, ({ instance }) =>
        ok({
          instance: instance.id,
          change: { kind: "set_editor_session", session },
          by: { kind: "user" },
        }),
      );
      return done.ok ? ok(done.value.instance) : done;
    },

    async retry(input: z.output<typeof workflowRetry.input>) {
      let seen: string | null = null;
      let last: Result<never> | null = null;
      const retryWorktrees = new Map<string, Id<"wkt">>();
      for (let attempt = 0; ; attempt++) {
        const read = await store.read(input.instance as Id<"wfi">);
        if (!read.ok) return read;
        const state = read.value;
        if (seen === state.instance.state_seq) return last!;
        const target = retryTargetOf(state, input.task);
        if (!target.ok) return target;
        const { task } = target.value;
        const step = task.step ?? task.key;
        let applyInput: ApplyInput;
        if (target.value.mode === "re_handoff") {
          const retryHandoff = await materializePlanWorktree(
            taskHandoff(
              state,
              state.instance.steps,
              state.tasks,
              task,
              "retry",
              "new",
            ),
            {
              project: state.instance.project as Id<"prj">,
              workflow: state.instance.workflow,
              title: state.instance.title ?? null,
              lines: state.lines,
              instanceWorktreeId:
                (state.instance.worktree_id as Id<"wkt"> | null | undefined) ??
                null,
            },
            retryWorktrees,
          );
          applyInput = {
            instance: state.instance.id,
            change: { kind: "retried", step, task: task.key, session: null },
            by: { kind: "user" },
            handoffs: [retryHandoff],
          };
        } else {
          const stepDef =
            state.instance.steps.find((s) => s.name === task.step) ?? null;
          applyInput = {
            instance: state.instance.id,
            change: {
              kind: "retried",
              step,
              task: task.key,
              session: target.value.session,
              body: retryContinueBody(stepDef, task.key),
            },
            by: { kind: "user" },
          };
        }
        const done = await store.apply(applyInput, {
          state_seq: state.instance.state_seq,
        });
        if (done.ok) {
          notifyInstanceUpdated(state.instance.id);
          return ok({ instance: done.value.instance, line: done.value.line });
        }
        if (done.error.code !== "conflict" || attempt >= 2) return done;
        seen = state.instance.state_seq;
        last = done;
      }
    },

    // 사람이 막힌(stall·재시작) task의 session에 직접 새 turn을 시작하면 중복 입력 없이 retried 줄을 남겨 working 상태로 즉시 복구한다.
    async sessionResumed(session: Id<"ses">): Promise<void> {
      const running = await store.running();
      if (!running.ok) return;
      for (const item of running.value) {
        const read = await store.read(item.id as Id<"wfi">);
        if (!read.ok) {
          skip(item.id, read.error.code);
          continue;
        }
        if (stalledToResumeFor(read.value, session) === null) continue;
        let alreadyResolved = false;
        let resumed: string | null = null;
        const done = await apply(item.id, (freshState) => {
          const task = stalledToResumeFor(freshState, session);
          if (task === null) {
            alreadyResolved = true;
            return fail("conflict", "task already resumed");
          }
          resumed = task.key;
          return ok({
            instance: freshState.instance.id,
            change: {
              kind: "retried",
              step: task.step ?? task.key,
              task: task.key,
              session,
            },
            by: { kind: "user" },
          });
        });
        if (!done.ok && !alreadyResolved) skip(item.id, done.error.code);
        // 사람이 다시 돌린 session이 그 task를 하고 있다: 그 turn의 끝 결과가 task를 끝내도록 call 행을 다시 만든다.
        if (done.ok && resumed !== null) {
          await adoptCall(session, item.id as Id<"wfi">, resumed, false);
        }
      }
    },

    // local non-human YAML task를 받은 session의 turn이 실패하거나 멈춰 끝났을 때, 열린 하위 call·대기 중 입력·후속 turn이
    // 모두 없으면 그 시도에 한 번 step_stalled 줄을 남기고 task를 interrupted로 둔다. 정상으로 끝난 turn의 결과는 turn-result가
    // call의 결과로 보내고(결과 글이 없어도 task는 끝난다) 하위 call이나 대기를 쥐고 있으면 그 결과를 나중에 보낸다: stall이 아니다.
    async turnEnded(event: {
      session: Id<"ses">;
      turn?: Id<"trn">;
      outcome: TurnOutcome;
      error?: { code: string; message: string } | null;
    }): Promise<void> {
      if (event.outcome.kind === "completed") return;
      // 재시작으로 끊긴 turn은 reconcile()이 lophn_restarted 줄을 남긴다.
      if (
        event.outcome.kind === "interrupted" &&
        event.outcome.reason === "restarted"
      ) {
        return;
      }
      const owners =
        store.sessionTasks !== undefined
          ? await store.sessionTasks(event.session)
          : null;
      if (owners !== null && !owners.ok) return;
      const instances =
        owners !== null
          ? [
              ...new Set(
                owners.value
                  .filter((t) => t.state === "started")
                  .map((t) => t.instance),
              ),
            ]
          : await store
              .running()
              .then((r) => (r.ok ? r.value.map((i) => i.id) : []));
      let reason: string | undefined;
      let message: string | undefined;
      if (event.outcome.kind === "failed") {
        reason = event.outcome.reason;
        message =
          event.error?.message !== undefined && event.error.message !== ""
            ? event.error.message
            : event.outcome.reason.replaceAll("_", " ");
      } else if (event.outcome.kind === "interrupted") {
        reason = event.outcome.reason;
        message = event.outcome.reason.replaceAll("_", " ");
      }
      for (const instanceId of instances) {
        const read = await store.read(instanceId as Id<"wfi">);
        if (!read.ok) {
          skip(instanceId, read.error.code);
          continue;
        }
        if (stalledTaskFor(read.value, event.session) === null) continue;
        const open = await turns.openOutgoingCalls(event.session);
        if (!open.ok) {
          skip(instanceId, open.error.code);
          continue;
        }
        if (open.value > 0) continue;
        // 직전 turn 실행 중 마지막 worker 응답 등이 도착해 대기 중이거나 이미 후속 turn이 열렸으면 stall이 아니다.
        // 상태 전이(open call -> pending message -> running turn -> newer turn) 순서대로 확인해 틈을 없앤다.
        if (turns.hasPendingMessages !== undefined) {
          const pending = await turns.hasPendingMessages(event.session);
          if (!pending.ok) {
            skip(instanceId, pending.error.code);
            continue;
          }
          if (pending.value) continue;
        }
        if (turns.isTurnRunning !== undefined) {
          const active = await turns.isTurnRunning(event.session);
          if (!active.ok) {
            skip(instanceId, active.error.code);
            continue;
          }
          if (active.value) continue;
        }
        if (event.turn !== undefined && turns.lastTurn !== undefined) {
          const latest = await turns.lastTurn(event.session);
          if (!latest.ok) {
            skip(instanceId, latest.error.code);
            continue;
          }
          if (latest.value !== null && latest.value.turn !== event.turn) {
            continue;
          }
        }
        let alreadyResolved = false;
        const done = await apply(instanceId, (freshState) => {
          const task = stalledTaskFor(freshState, event.session);
          if (task === null) {
            alreadyResolved = true;
            return fail("conflict", "task already resolved");
          }
          return ok({
            instance: freshState.instance.id,
            change: {
              kind: "step_stalled",
              step: task.step ?? task.key,
              task: task.key,
              session: event.session,
              ...(reason !== undefined ? { reason } : {}),
              ...(message !== undefined ? { message } : {}),
            },
            by: { kind: "lophn" },
          });
        });
        if (!done.ok && !alreadyResolved) skip(instanceId, done.error.code);
      }
    },

    async stop(input: z.output<typeof workflowStop.input>, by: LineBy) {
      return await stopRecursive(input.instance as Id<"wfi">, by, new Set());
    },

    // 켤 때 한 번(router가 돌던 turn을 닫은 뒤).
    // 1단계: 모든 running instance의 checkpoint·lophn_restarted를 확정(idle human은 started 유지, 끊긴 agent/tool/human은 interrupted).
    // 2단계: code_snapshot이 있는 durable flow instance를 replay로 다시 띄운다(자식까지 모두 정리된 뒤 실행).
    async reconcile(): Promise<void> {
      const running = await store.running();
      if (!running.ok) return;
      const toRelaunch: Array<{
        instance: State["instance"];
        checkpoints: WorkflowCheckpoint[];
      }> = [];
      for (const { id } of running.value) {
        try {
          const result = await reconcileOne(id as Id<"wfi">);
          if (result.relaunch !== undefined) {
            toRelaunch.push(result.relaunch);
          }
        } catch (e) {
          logger.error({
            component: "workflows",
            event: "reconcile_failed",
            message: `workflows: could not reconcile ${id}`,
            fields: { error: String(e) },
          });
        }
      }
      for (const item of toRelaunch) {
        try {
          const agent = await resolveFlowAgentName(
            item.instance.project as Id<"prj">,
            folderNameOf(item.instance),
            item.instance.flow_agent,
          );
          const launched = await flows.launch({
            instance: item.instance.id as Id<"wfi">,
            project: item.instance.project as Id<"prj">,
            workflow: item.instance.workflow,
            ...(item.instance.workflow_id != null
              ? { workflow_id: item.instance.workflow_id }
              : {}),
            input: item.instance.input,
            ...(item.instance.inputs !== undefined
              ? { inputs: item.instance.inputs }
              : {}),
            agent,
            checkpoints: item.checkpoints,
            codeSnapshot: item.instance.code_snapshot ?? null,
            worktreeId:
              (item.instance.worktree_id as Id<"wkt"> | null | undefined) ??
              null,
          });
          if (!launched.ok) {
            await programExited({
              instance: item.instance.id as Id<"wfi">,
              code: null,
              stderr_tail: launched.error.message,
            });
          }
        } catch (e) {
          logger.error({
            component: "workflows",
            event: "reconcile_launch_failed",
            message: `workflows: could not relaunch ${item.instance.id}`,
            fields: { error: String(e) },
          });
        }
      }
    },
  };
}

export type WorkflowService = ReturnType<typeof createWorkflowService>;
