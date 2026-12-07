import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { atSchema, seqSchema } from "../base/values.ts";
import { accountRefSchema } from "../lophn-agent/agent-sessions.ts";
import {
  harnessChoiceKeySchema,
  harnessLaunchSchema,
} from "../lophn-agent/agent-values.ts";
import {
  callFailReasonSchema,
  callStateSchema,
  mailDeliverySchema,
} from "../lophn-agent/calls.ts";
import { permissionModeSchema } from "../lophn-agent/turn-values.ts";
import {
  workspaceNameSchema,
  workspaceOutputSchema,
} from "../lophn-agent/workspaces.ts";
import {
  workflowInputsSchema,
  workflowInputValuesSchema,
  workflowOutputsSchema,
} from "./inputs.ts";
import {
  derivedStatusSchema,
  participantKeySchema,
  participantSchema,
  sessionChoiceSchema,
  sessionOpenModeSchema,
  stepJoinModeSchema,
  stepNameSchema,
  stepNextSchema,
  taskKeySchema,
  workflowCheckpointKindSchema,
  workflowCheckpointStateSchema,
  workflowDataSchema,
  workflowDefaultWorktreeSchema,
  workflowNameSchema,
  workflowOutcomeErrorSchema,
  workflowRefsSchema,
  workflowStateSchema,
  workflowTaskStateSchema,
  workflowTextSchema,
  worktreePolicySchema,
  worktreeRefSchema,
} from "./values.ts";

export const lineBySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("user") }),
  z.strictObject({ kind: z.literal("agent"), session: idSchema("ses") }),
  z.strictObject({ kind: z.literal("lophn") }),
  z.strictObject({ kind: z.literal("program") }),
  // 다른 컴퓨터의 참가자가 낸 report. computer는 받은 때 이 기계 명단의 이름, name은 그 참가자의 이름이다.
  z.strictObject({
    kind: z.literal("remote"),
    machine: idSchema("mch"),
    computer: z.string(),
    name: z.string(),
  }),
  // 다른 컴퓨터의 lophn이 쓴 진행 줄: 그 컴퓨터에서 step을 가져간 turn이 report 없이 끝났다(실패, 멈춤, 재시작).
  z.strictObject({
    kind: z.literal("remote_lophn"),
    machine: idSchema("mch"),
    computer: z.string(),
  }),
]);
export type LineBy = z.infer<typeof lineBySchema>;

const userBy = z.strictObject({ kind: z.literal("user") });
const lophnBy = z.strictObject({ kind: z.literal("lophn") });

// 시작한 쪽: 사람(StartWorkflow), 승인된 job, 같은 project의 상위 workflow, 또는 사람 승인을 거친 agent
export const startedBySchema = z.discriminatedUnion("kind", [
  userBy,
  z.strictObject({ kind: z.literal("job"), job: idSchema("job") }),
  z.strictObject({ kind: z.literal("workflow"), instance: idSchema("wfi") }),
  z.strictObject({ kind: z.literal("agent"), session: idSchema("ses") }),
]);
export type StartedBy = z.infer<typeof startedBySchema>;

// in·out은 없으면 "", next 안은 stepName 또는 "end"다.
export const instanceStepSchema = z.strictObject({
  name: stepNameSchema,
  by: participantKeySchema,
  with: participantKeySchema.nullable(),
  prompt: z.string(),
  in: z.string(),
  out: z.string(),
  next: z.array(stepNextSchema),
  parallel: z.boolean().optional(),
  needs: z.array(stepNameSchema).optional(),
  join: stepJoinModeSchema.optional(),
  open: sessionOpenModeSchema.optional(),
  worktree: worktreePolicySchema.optional(),
  permission_mode: permissionModeSchema.optional(),
  // 이 step(participant)의 session이 쓸 provider 계정과 Claude Code·Codex 계정(id·이름·이메일). 계정 돌려쓰기 정책은 사람이
  // workflow로 짠다. 없으면 그때의 active다.
  credential: accountRefSchema.optional(),
  harness_account: accountRefSchema.optional(),
  harness_choice: harnessChoiceKeySchema.optional(),
});
export type InstanceStep = z.infer<typeof instanceStepSchema>;

export const workflowInstanceSchema = z
  .object({
    id: idSchema("wfi"),
    project: idSchema("prj"),
    workflow: workflowNameSchema, // 시작한 때의 이름(기록). 지금 이름은 workflow_id로 푼다
    // 정의에서 시작했으면 그 정의의 id. 일회성 instance와 id가 없던 때 시작한 instance는 null이다.
    workflow_id: idSchema("wfl").nullable().optional(),
    title: z.string().nullable().optional(),
    input: z.string(),
    inputs: workflowInputValuesSchema.optional(),
    state: workflowStateSchema,
    participants: z.record(participantKeySchema, participantSchema), // 시작할 때 선언에서 옮긴 것
    steps: z.array(instanceStepSchema), // step 정의(task의 종류). 순서 있음. agent가 고친다
    // 이 instance를 편집·조정하기 위해 사람이 on-demand로 연 lophn agent session.
    editor_session: idSchema("ses").nullable().optional(),
    // run 단위로 생성·연결된 기본 worktree(없으면 null = main checkout).
    worktree_id: idSchema("wkt").nullable().optional(),
    started_by: startedBySchema,
    code_snapshot: z.string().min(1).nullable().optional(),
    open_mode: sessionOpenModeSchema.nullable().optional(),
    participant_modes: z
      .record(participantKeySchema, permissionModeSchema)
      .optional(),
    one_off: z.boolean().optional(),
    overridden: z.boolean().optional(),
    flow_agent: z.string().min(1).nullable().optional(),
    created_at: atSchema,
    finished_at: atSchema.nullable(),
    state_seq: seqSchema,
  })
  .refine((v) => (v.finished_at !== null) === (v.state !== "running"), {
    message: "only finished instances have finished_at",
  });
export type WorkflowInstance = z.infer<typeof workflowInstanceSchema>;

export const NOT_HANDED_REASONS = [
  "unknown_step",
  "unknown_participant",
  "no_with",
  "unresolved",
  // 참가자의 on이 명단의 다른 컴퓨터 하나로 풀리지 않는다.
  "unknown_computer",
  // 다른 컴퓨터로 넘긴 step이 거기서 돌지 못했다(건너뜀, 만료, 옛 판, 거절, 없는 받는 곳, 그 기계의 재시작).
  "remote_failed",
  // step을 위한 새 worktree를 만들거나 이어받지 못했다.
  "worktree_failed",
] as const;
export const notHandedReasonSchema = z.enum(NOT_HANDED_REASONS);
export type NotHandedReason = z.infer<typeof notHandedReasonSchema>;

// task 하나를 맡은 쪽. role은 그 task가 채우는 참가자 자리(정의의 by, 사람 step이면 with)이고 participant는 그때 푼 agent다.
// 사람 step(human)이면 사람이 participant의 session에서 그 agent와 일한다. 만들 때 적고 고치지 않는다.
// override는 task를 더할 때 by로 고른 agent(또는 그런 조상에게서 이어받은 것)다. 그 갈래의 같은 자리 task가 이어받는다.
export const taskAssigneeSchema = z.strictObject({
  role: participantKeySchema,
  participant: z.strictObject({
    agent: z.string().min(1),
    workspace: workspaceNameSchema.optional(),
    on: z.string().min(1).optional(),
    open: sessionOpenModeSchema.optional(),
    worktree: worktreePolicySchema.optional(),
    // 이 task의 session이 쓰는 계정(지정 값). Run 화면과 task 행이 보인다.
    credential: accountRefSchema.optional(),
    harness_account: accountRefSchema.optional(),
    harness_choice: harnessChoiceKeySchema.optional(),
  }),
  human: z.boolean(),
  override: z.boolean(),
});
export type TaskAssignee = z.infer<typeof taskAssigneeSchema>;

// 일 한 번(occurrence). YAML은 step 정의 하나의 n번째 task이고 flow는 step(key)·primitive 호출 하나다.
// after의 task가 모두 끝나면(wait: any면 첫 완료) 시작한다. 빈 after는 바로 시작한다.
export const workflowTaskSchema = z.object({
  instance: idSchema("wfi"),
  key: taskKeySchema,
  // instance 안에서 더한 순서.
  seq: z.number().int().nonnegative(),
  kind: workflowCheckpointKindSchema,
  // YAML: step 정의 이름. flow task는 null이다.
  step: stepNameSchema.nullable(),
  assignee: taskAssigneeSchema.nullable(),
  after: z.array(taskKeySchema),
  wait: stepJoinModeSchema,
  state: workflowTaskStateSchema,
  // session id, 다른 컴퓨터로 보낸 call id, 자식 instance id.
  handle_ref: z.string().nullable(),
  harness_launch: harnessLaunchSchema.optional(),
  // 더할 때 준 글(redaction 뒤).
  input: z.string().nullable(),
  output: z.unknown().nullable(),
  error: workflowOutcomeErrorSchema.nullable(),
  added_at: atSchema,
  started_at: atSchema.nullable(),
  finished_at: atSchema.nullable(),
});
export type WorkflowTask = z.infer<typeof workflowTaskSchema>;

export const handResultSchema = z.discriminatedUnion("outcome", [
  z.object({
    task: taskKeySchema,
    step: z.string(),
    outcome: z.literal("handed"),
    // 다른 컴퓨터로 넘겼으면 null이다(그 session은 받은 뒤에 안다).
    receiver: idSchema("ses").nullable(),
    human_turn: z.boolean(),
  }),
  z.object({
    task: taskKeySchema,
    step: z.string(),
    outcome: z.literal("not_handed"),
    reason: notHandedReasonSchema,
    message: z.string(),
  }),
]);
export type HandResult = z.infer<typeof handResultSchema>;

// report·task 더하기가 대상마다 한 일. 시작했거나(handed), 못 넘겼거나, after를 기다리거나, 이미 기다리던 task에 붙었다.
const waitingForSchema = z.array(
  z.object({ task: taskKeySchema, state: workflowTaskStateSchema }),
);
export const taskOutcomeSchema = z.union([
  handResultSchema,
  z.object({
    task: taskKeySchema,
    step: z.string(),
    outcome: z.enum(["waiting", "attached"]),
    waiting_for: waitingForSchema,
  }),
  z.object({
    task: taskKeySchema,
    step: z.string(),
    outcome: z.literal("cancelled"),
  }),
]);
export type TaskOutcome = z.infer<typeof taskOutcomeSchema>;

// task 하나 더하기. step이 아직 없는 이름이면 prompt를 주어 그 정의를 함께 만든다(by가 참가자 key여야 한다).
// by는 참가자 key 또는 agent 이름이고 그 갈래에 붙는다(override). 없으면 after를 거슬러 같은 자리의 가장 가까운 override,
// 그것도 없으면 그때의 참가자다.
export const addTaskSchema = z.strictObject({
  op: z.literal("add_task"),
  step: stepNameSchema,
  by: z.string().min(1).optional(),
  after: z.array(taskKeySchema).optional(),
  wait: stepJoinModeSchema.optional(),
  text: workflowTextSchema.optional(),
  session: sessionChoiceSchema.optional(),
  prompt: z.string().min(1).optional(),
  with: participantKeySchema.optional(),
  in: z.string().optional(),
  out: z.string().optional(),
  next: z.array(stepNextSchema).optional(),
  open: sessionOpenModeSchema.optional(),
  worktree: worktreeRefSchema.optional(),
});
export type AddTask = z.infer<typeof addTaskSchema>;

const stepPatchSchema = z.strictObject({
  by: participantKeySchema.optional(),
  with: participantKeySchema.nullable().optional(),
  prompt: z.string().optional(),
  in: z.string().optional(),
  out: z.string().optional(),
  next: z.array(stepNextSchema).optional(),
  parallel: z.boolean().nullable().optional(),
  needs: z.array(stepNameSchema).nullable().optional(),
  join: stepJoinModeSchema.nullable().optional(),
  open: sessionOpenModeSchema.nullable().optional(),
  worktree: worktreePolicySchema.nullable().optional(),
});

// 없는 name의 update·remove는 not_found다. 가리키는 이름이 있는지는 보지 않는다.
// edit 줄의 detail, EditWorkflow 입력, ApplyWorkflowChange가 이 모양을 같이 쓴다.
const cancelTask = z.strictObject({
  op: z.literal("cancel_task"),
  task: taskKeySchema,
});
const updateStep = z.strictObject({
  op: z.literal("update_step"),
  name: stepNameSchema,
  patch: stepPatchSchema,
});
const removeStep = z.strictObject({
  op: z.literal("remove_step"),
  name: stepNameSchema,
});
const setParticipant = z.strictObject({
  op: z.literal("set_participant"),
  key: participantKeySchema,
  participant: participantSchema,
});
const removeParticipant = z.strictObject({
  op: z.literal("remove_participant"),
  key: participantKeySchema,
});

export const workflowEditSchema = z.discriminatedUnion("op", [
  addTaskSchema,
  cancelTask,
  updateStep,
  removeStep,
  setParticipant,
  removeParticipant,
]);
export type WorkflowEdit = z.infer<typeof workflowEditSchema>;
export const WORKFLOW_EDIT_OPS = [
  "add_task",
  "cancel_task",
  "update_step",
  "remove_step",
  "set_participant",
  "remove_participant",
] as const;

// EditWorkflow 입력: 위 합의 variant마다 instance를 더했다.
const instanceRef = { instance: idSchema("wfi") };
export const workflowEditInputSchema = z.discriminatedUnion("op", [
  addTaskSchema.extend(instanceRef),
  cancelTask.extend(instanceRef),
  updateStep.extend(instanceRef),
  removeStep.extend(instanceRef),
  setParticipant.extend(instanceRef),
  removeParticipant.extend(instanceRef),
]);

function line<K extends string, S extends z.ZodRawShape, B extends z.ZodType>(
  kind: K,
  by: B,
  shape: S,
) {
  return z.object({
    instance: idSchema("wfi"),
    seq: seqSchema, // instance 안에서 1부터 이어 센다
    at: atSchema,
    by,
    kind: z.literal(kind),
    ...shape,
  });
}

// 다른 컴퓨터로 넘긴 step: 그 컴퓨터(받은 때의 명단 이름)와 이 기계에 남은 call 행.
export const remoteHandSchema = z.strictObject({
  machine: idSchema("mch"),
  computer: z.string(),
  call: idSchema("cal"),
});

// 다른 컴퓨터로 넘긴 step call의 지금 상태. delivery는 끝나지 않은 동안만 있다(pending, unknown, held, running).
export const remoteStepSchema = z.object({
  call: idSchema("cal"),
  step: z.string(),
  machine: idSchema("mch"),
  computer: z.string(),
  state: callStateSchema,
  delivery: mailDeliverySchema.nullable(),
  fail_reason: callFailReasonSchema.nullable(),
  // 그 컴퓨터에서 step을 받은 session(알면). 이 기계의 session이 아니다.
  session: idSchema("ses").nullable(),
});
export type RemoteStep = z.infer<typeof remoteStepSchema>;

export const reportLineSchema = line("report", lineBySchema, {
  step: stepNameSchema,
  // 끝낸 task. flow program의 report는 task가 없다(null).
  task: taskKeySchema.nullable(),
  text: z.string(),
  // 이어서 더한 step들. 비면 진행 메모(task는 그대로 돈다), ["end"]는 끝내고 아무것도 더하지 않는다.
  next: z.array(stepNextSchema),
  session: sessionChoiceSchema,
  // 옛 줄에는 없다.
  refs: workflowRefsSchema.optional(),
  data: workflowDataSchema.optional(),
});
export type ReportLine = z.infer<typeof reportLineSchema>;

export const workflowLineSchema = z.discriminatedUnion("kind", [
  line("started", startedBySchema, {
    step: stepNameSchema.nullable(), // flow는 step이 없다
    text: z.string(),
  }),
  reportLineSchema,
  line("edit", lineBySchema, {
    op: z.enum(WORKFLOW_EDIT_OPS),
    step: z.string().nullable(),
    // 더하거나 취소한 task. 정의·참가자 고치기는 null이다.
    task: taskKeySchema.nullable(),
    detail: z.json(), // 고친 입력 그대로
  }),
  line("handed", lophnBy, {
    step: z.string(),
    task: taskKeySchema,
    // 메시지를 받은 agent의 참가자 자리. 사람 step이면 with의 key
    participant: participantKeySchema,
    // 다른 컴퓨터로 넘겼으면 null이고 remote가 있다.
    receiver: idSchema("ses").nullable(),
    human_turn: z.boolean(),
    cause: z.enum(["start", "report", "edit", "retry"]),
    session: sessionChoiceSchema.nullable(),
    // 옛 줄에는 없다(이 컴퓨터로 넘긴 step과 같다).
    remote: remoteHandSchema.nullable().optional(),
  }),
  line("not_handed", lophnBy, {
    step: z.string(),
    task: taskKeySchema,
    reason: notHandedReasonSchema,
    message: z.string(),
  }),
  line("ended", lophnBy, {}),
  line("stopped", userBy, {}),
  // 켤 때 넘긴 step 메시지가 turn에 가져가지 않았거나 restart로 끊긴 것을 남긴다.
  // flow instance는 넘긴 곳이 없어 step과 receiver가 null일 수 있다.
  line("lophn_restarted", lophnBy, {
    step: z.string().nullable(),
    task: taskKeySchema.nullable(),
    receiver: idSchema("ses").nullable(),
  }),
  // flow process가 끝났다. 신호로 죽으면 code가 null이다.
  line("program_exited", lophnBy, {
    code: z.number().int().nullable(),
    stderr_tail: z.string(),
  }),
  // 명시적 완료(report) 없이 turn이 끝났고 열린 call도 없다. 시도당 한 번, 사람 step은 제외한다.
  line("step_stalled", lophnBy, {
    step: z.string(),
    task: taskKeySchema.nullable(),
    session: idSchema("ses").nullable(),
    reason: z.string().optional(),
    message: z.string().optional(),
  }),
  // 사람의 [Retry] 또는 막힌 session에서 사람이 연 새 turn: 같은 session에 이어서 하게 했거나 넘기기를 다시 했다.
  line("retried", userBy, {
    step: z.string().nullable(),
    task: taskKeySchema.nullable(),
    session: idSchema("ses").nullable(),
  }),
  // escalate: 사람의 판단을 기다린다.
  line("escalated", lineBySchema, {
    step: z.string().nullable(),
    text: z.string(),
  }),
  // 사람이 [Resume with updated code] 또는 agent가 instance 전용 flow code override를 적용했다.
  line("code_updated", lineBySchema, {}),
]);
export type WorkflowLine = z.infer<typeof workflowLineSchema>;
export type HandedLine = Extract<WorkflowLine, { kind: "handed" }>;

// instance의 `workflow_origin`을 가진 session 한 줄이다. parent로 session tree를 이룬다(spawned_by).
export const workflowSessionNodeSchema = z.object({
  session: idSchema("ses"),
  parent: idSchema("ses").nullable(),
  agent: z.string(),
  workspace: workspaceOutputSchema.nullable(),
  // `workflow_origin.step`: 이 session이 가장 나중에 받은 step, spawn된 자식은 태어난 때 부모의 step이다. Run 화면이 step마다 session을 붙인다.
  step: z.string().nullable().optional(),
  state: z.enum(["running", "waiting", "idle", "unknown"]),
  waiting_for: z.enum(["approval", "question"]).nullable(),
  // 마지막 assistant 텍스트의 앞 160자(redaction 적용, LLM 요약 아님). 없으면 null.
  last_assistant_preview: z.string().nullable(),
  // 마지막 turn이 실패했으면 redaction된 이유. 아니면 null.
  last_error: z.string().nullable(),
  // GUI 터미널 팀원 session이면 Run 화면 [Open session]이 열린 터미널 탭과 대조할 때 쓴다.
  in_tab: z.boolean().optional(),
  harness: z.string().nullable().optional(),
  cli_session: z.string().nullable().optional(),
  worktree_id: idSchema("wkt").nullable().optional(),
});
export type WorkflowSessionNode = z.infer<typeof workflowSessionNodeSchema>;

// instance에 묶였거나 그 안의 session이 사용한 worktree 요약. Run 화면↔Source Control 연계에 쓴다.
export const workflowWorktreeSummarySchema = z.strictObject({
  id: idSchema("wkt"),
  branch: z.string().nullable(),
  label: z.string(),
  path: z.string(),
  status: z.enum(["creating", "ready", "missing", "removing", "removed"]),
  provenance: z.enum(["managed", "adopted"]),
});
export type WorkflowWorktreeSummary = z.infer<
  typeof workflowWorktreeSummarySchema
>;

export const workflowCheckpointSchema = z.object({
  instance: idSchema("wfi"),
  key: z.string().min(1),
  kind: workflowCheckpointKindSchema,
  state: workflowCheckpointStateSchema,
  handle_ref: z.string().nullable(),
  output: z.unknown().nullable(),
  error: workflowOutcomeErrorSchema.nullable(),
  started_at: atSchema,
  finished_at: atSchema.nullable(),
});
export type WorkflowCheckpoint = z.infer<typeof workflowCheckpointSchema>;

export const workflowChildSummarySchema = z.object({
  instance: idSchema("wfi"),
  workflow: workflowNameSchema,
  workflow_id: idSchema("wfl").nullable().optional(),
  title: z.string().nullable().optional(),
  state: workflowStateSchema,
  derived_status: derivedStatusSchema,
  started_at: atSchema,
  ended_at: atSchema.nullable(),
});
export type WorkflowChildSummary = z.infer<typeof workflowChildSummarySchema>;

export const WORKFLOW_DOC_MAX_BYTES = 32 * 1024;
export const WORKFLOW_FLOW_CODE_MAX_BYTES = 64 * 1024;

export const workflowEntrySchema = z
  .object({
    // ledger가 그 폴더에 준 정의 id. 이 칸이 없는 옛 판 컴퓨터의 목록도 읽는다.
    id: idSchema("wfl").optional(),
    key: z.string(), // 그 순간 project 이름으로 만든 보이는 글
    project: idSchema("prj"),
    name: workflowNameSchema,
    state: z.enum(["ok", "invalid"]),
    // coordinator는 엔진이 돌리지 않는다: `coordinator_runs/start`가 그 agent의 session 하나를 연다(`coordinator`가 그 handle).
    kind: z.enum(["agent", "flow", "coordinator"]).nullable(),
    coordinator: z.string().optional(),
    flow_sdk: z.string().nullable().optional(),
    flow_sdk_status: z
      .enum(["current", "available", "required"])
      .nullable()
      .optional(),
    startable: z.boolean(),
    problem: z
      .object({
        reason: z.enum([
          "no_declaration",
          "invalid_yaml",
          "invalid_declaration",
          "invalid_inputs",
          "no_flow_file",
          "broken_flow",
        ]),
        message: z.string(),
      })
      .nullable(),
    inputs: workflowInputsSchema.optional(),
    outputs: workflowOutputsSchema.optional(),
    folder: z.string().optional(),
    has_doc: z.boolean().optional(),
    doc: z.string().optional(),
    flow_code: z.string().optional(),
    default_step: stepNameSchema.optional(),
    open: sessionOpenModeSchema.optional(),
    worktree: workflowDefaultWorktreeSchema.optional(),
    participants: z.record(participantKeySchema, participantSchema).nullable(),
    steps: z
      .array(
        z.object({
          name: stepNameSchema,
          by: participantKeySchema,
          with: z.string().nullable(),
          prompt: z.string().optional(),
          in: z.string().optional(),
          out: z.string().optional(),
          next: z.array(stepNextSchema),
          parallel: z.boolean().optional(),
          needs: z.array(stepNameSchema).optional(),
          join: stepJoinModeSchema.optional(),
          open: sessionOpenModeSchema.optional(),
          worktree: worktreePolicySchema.optional(),
          credential: accountRefSchema.optional(),
          harness_account: accountRefSchema.optional(),
        }),
      )
      .nullable(),
    artifacts: z.object({ static: z.boolean(), instance: z.boolean() }),
  })
  .refine((v) => (v.problem !== null) === !v.startable, {
    message: "only unstartable workflows have a problem",
  });
export type WorkflowEntry = z.infer<typeof workflowEntrySchema>;

// StartBox의 agent 입력 필드 선택지용. ListWorkflows가 project에서 호출 가능한 agent 목록을 함께 돌려준다.
export const callableAgentOptionSchema = z.object({
  name: z.string().min(1),
  label: z.string().min(1).optional(),
  kind: z.string().min(1).optional(),
});
export type CallableAgentOption = z.infer<typeof callableAgentOptionSchema>;

export const listWorkflowsResponseSchema = z.object({
  workflows: z.array(workflowEntrySchema),
  callable_agents: z.array(callableAgentOptionSchema).optional(),
});
export type ListWorkflowsResponse = z.infer<typeof listWorkflowsResponseSchema>;

export const workflowInstanceSummarySchema = z.object({
  id: idSchema("wfi"),
  project: idSchema("prj"),
  workflow: workflowNameSchema,
  workflow_id: idSchema("wfl").nullable().optional(),
  title: z.string().nullable().optional(),
  state: workflowStateSchema,
  // 지금 열린 task(pending·started·failed·interrupted). 읽을 때 task 행에서 계산한다.
  open_tasks: z.array(
    z.object({
      task: taskKeySchema,
      step: z.string().nullable(),
      state: workflowTaskStateSchema,
      human_turn: z.boolean(),
    }),
  ),
  input: z.string(),
  inputs: workflowInputValuesSchema.optional(),
  started_by: startedBySchema,
  worktree_id: idSchema("wkt").nullable().optional(),
  one_off: z.boolean().optional(),
  overridden: z.boolean().optional(),
  created_at: atSchema,
  finished_at: atSchema.nullable(),
  last_line: workflowLineSchema.nullable(),
  // 읽을 때 계산한 상태. 2a 읽기가 채운다.
  derived_status: derivedStatusSchema.optional(),
});
export type WorkflowInstanceSummary = z.infer<
  typeof workflowInstanceSummarySchema
>;
