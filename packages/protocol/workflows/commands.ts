import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { defineCommand } from "../base/route.ts";
import { seqSchema } from "../base/values.ts";
import { harnessChoiceKeySchema } from "../lophn-agent/agent-values.ts";
import { remoteAddressSchema } from "../lophn-agent/calls.ts";
import { mailSchema } from "../lophn-agent/mail.ts";
import { permissionModeSchema } from "../lophn-agent/turn-values.ts";
import { agentAddressSchema } from "../lophn-agent/workspaces.ts";
import { workflowInputValuesSchema } from "./inputs.ts";
import {
  handResultSchema,
  instanceStepSchema,
  lineBySchema,
  notHandedReasonSchema,
  startedBySchema,
  taskAssigneeSchema,
  workflowCheckpointSchema,
  workflowEditSchema,
  workflowInstanceSchema,
} from "./instances.ts";
import {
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
  workflowNameSchema,
  workflowOutcomeErrorSchema,
  workflowRefsSchema,
  workflowTitleSchema,
  worktreeRefSchema,
} from "./values.ts";

// 받는 곳. CallAddressInput에 대입된다(맨 `{session}` 꼴은 plan이 만들지 않는다).
const deliveryToSchema = z.union([
  agentAddressSchema,
  agentAddressSchema.extend({
    session: idSchema("ses"),
    fallback: z.literal("new"),
  }),
]);

// step 메시지 본문은 blob이라 tx 안에서 만들 수 없다. 본문과 받는 곳은 command 앞(wf-service)이 정하고
// command는 그대로 Router에 넣는다. delivery와 unresolved는 정확히 하나가 있다.
export const handoffPlanSchema = z
  .strictObject({
    // 시작하는 task. YAML은 같은 command의 tasks.create나 이미 있는 pending·failed task, flow는 그 checkpoint key다.
    task: taskKeySchema,
    step: z.string(),
    participant: participantKeySchema.nullable(),
    // YAML task가 시작할 때 적는 맡은 쪽. 풀지 못했으면(unresolved) null이다. flow는 null이다.
    assignee: taskAssigneeSchema.nullable(),
    human_turn: z.boolean(),
    cause: z.enum(["start", "report", "edit", "retry"]),
    session: sessionChoiceSchema.nullable(),
    open: sessionOpenModeSchema.optional(),
    permission_mode: permissionModeSchema.optional(),
    worktree: worktreeRefSchema.optional(),
    worktree_id: idSchema("wkt").optional(),
    credential: z.string().min(1).max(200).optional(),
    harness_account: z.string().min(1).max(200).optional(),
    harness_choice: harnessChoiceKeySchema.optional(),
    // 이 컴퓨터의 받는 곳(to)이거나, 다른 컴퓨터의 받는 곳(remote: 명단의 그 컴퓨터와 기계를 건너는 주소)이다.
    delivery: z
      .union([
        z.strictObject({ to: deliveryToSchema, body: z.string() }),
        z.strictObject({
          remote: z.strictObject({
            machine: idSchema("mch"),
            computer: z.string().min(1),
            address: remoteAddressSchema,
          }),
          body: z.string(),
        }),
      ])
      .nullable(),
    unresolved: z
      .strictObject({
        reason: notHandedReasonSchema,
        message: z.string(),
      })
      .nullable(),
  })
  .refine((v) => (v.delivery === null) !== (v.unresolved === null), {
    message: "exactly one of delivery and unresolved",
  });
export type HandoffPlan = z.infer<typeof handoffPlanSchema>;

// 같은 tx에서 상태를 바꾸고, 줄을 남기고, delivery가 있으면 Router로 넣고, 결과를 handed나 not_handed 줄로 남긴다.
// Router가 err를 돌려주면 tx 전체가 되돌아가고 그 오류를 그대로 돌려준다.
export const workflowInstanceCreate = defineCommand({
  resource: "workflow_instances",
  method: "create",
  name: "CreateWorkflowInstance",
  changes: [{ name: "workflow_instances", id: (input) => input.id }],
  emits: [
    {
      event: "workflow.started",
      payload: (_input, output) => ({
        instance: output.instance.id,
        workflow: output.instance.workflow,
        project: output.instance.project,
        started_by: output.instance.started_by.kind,
        workspace: { kind: "project", id: output.instance.project },
      }),
    },
  ],
  input: z.strictObject({
    id: idSchema("wfi"),
    project: idSchema("prj"),
    workflow: workflowNameSchema,
    workflow_id: idSchema("wfl").nullable().optional(), // 정의에서 시작한 instance만. 일회성은 없다
    title: z.string().nullable().optional(),
    input: z.string(),
    inputs: workflowInputValuesSchema.optional(),
    participants: z.record(participantKeySchema, participantSchema),
    steps: z.array(instanceStepSchema),
    started_by: startedBySchema,
    code_snapshot: z.string().min(1).nullable().optional(),
    open_mode: sessionOpenModeSchema.nullable().optional(),
    participant_modes: z
      .record(participantKeySchema, permissionModeSchema)
      .optional(),
    one_off: z.boolean().optional(),
    overridden: z.boolean().optional(),
    flow_agent: z.string().min(1).nullable().optional(),
    editor_session: idSchema("ses").nullable().optional(),
    worktree_id: idSchema("wkt").nullable().optional(),
    handoff: handoffPlanSchema.nullable(), // null이면 flow다. 넘기지 않는다. 있으면 첫 task를 만든다
  }),
  output: z.object({
    instance: workflowInstanceSchema,
    handed: handResultSchema.nullable(),
  }),
  actors: ["machine"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
  ],
});

// 같은 command에서 새로 만드는 YAML task. 모두 pending으로 만들고 같은 key의 handoff가 있으면 바로 시작한다.
export const newTaskRowSchema = z.strictObject({
  key: taskKeySchema,
  step: stepNameSchema,
  kind: z.enum(["agent", "human"]),
  assignee: taskAssigneeSchema.nullable(),
  after: z.array(taskKeySchema),
  wait: stepJoinModeSchema,
  input: z.string().nullable(),
});
export type NewTaskRow = z.infer<typeof newTaskRowSchema>;

const changeSchema = z.discriminatedUnion("kind", [
  // next가 비지 않으면 task를 끝낸다(output은 글·refs·data). 비면 진행 메모다.
  z.strictObject({
    kind: z.literal("report"),
    step: stepNameSchema,
    task: taskKeySchema.nullable(),
    text: z.string().min(1),
    next: z.array(stepNextSchema),
    session: sessionChoiceSchema,
    refs: workflowRefsSchema.optional(),
    data: workflowDataSchema.optional(),
  }),
  z.strictObject({ kind: z.literal("edit"), edit: workflowEditSchema }),
  z.strictObject({ kind: z.literal("stop") }),
  // 켤 때 wf-service가 by lophn으로 부른다. task는 interrupted가 된다(이미 checkpoint로 적은 flow는 그대로).
  z.strictObject({
    kind: z.literal("lophn_restarted"),
    step: z.string(),
    task: taskKeySchema.nullable(),
    receiver: idSchema("ses"),
  }),
  // flow process가 끝나면 wf-service가 by lophn으로 부른다. 줄을 남기고 running이면 ended로 닫는다.
  z.strictObject({
    kind: z.literal("program_exited"),
    code: z.number().int().nullable(),
    stderr_tail: z.string(),
  }),
  // 켤 때 running인 flow instance마다 wf-service가 by lophn으로 부른다(process는 다시 띄우지 않는다).
  z.strictObject({ kind: z.literal("flow_restarted") }),
  // 명시적 완료(report) 없이 turn이 끝났고 열린 call도 없을 때 wf-service가 by lophn으로 부른다. YAML task는 interrupted가 된다.
  z.strictObject({
    kind: z.literal("step_stalled"),
    step: z.string(),
    task: taskKeySchema.nullable(),
    session: idSchema("ses").nullable(),
    reason: z.string().min(1).optional(),
    message: z.string().min(1).optional(),
  }),
  // 사람의 [Retry]: 기록된 같은 session에 이어서 하라는 입력(body)을 넣거나, session이 열리기 전(failed)이면 handoff로 다시 넘긴다.
  // YAML task는 다시 started가 된다.
  z.strictObject({
    kind: z.literal("retried"),
    step: z.string(),
    task: taskKeySchema.nullable(),
    session: idSchema("ses").nullable(),
    body: z.string().min(1).optional(),
  }),
  // 사람의 [Resume with updated code] 또는 agent의 instance 전용 code override: flow code snapshot을 갱신하고 code_updated 줄을 남긴다.
  z.strictObject({
    kind: z.literal("code_updated"),
    code_snapshot: z.string().min(1),
    flow_agent: z.string().min(1).nullable().optional(),
    overridden: z.boolean().optional(),
  }),
  // flow 또는 engine이 사람의 판단을 요청한다(escalated 줄 → derived_status: needs_you).
  z.strictObject({
    kind: z.literal("escalated"),
    step: z.string().nullable(),
    text: z.string().min(1),
  }),
  // durable flow의 agent()/human() 호출이 step 메시지와 workflow_origin을 session에 넘긴다.
  z.strictObject({
    kind: z.literal("handoff"),
  }),
  // 이 instance에 1:1 연결되는 on-demand lophn 편집 session을 기록한다.
  z.strictObject({
    kind: z.literal("set_editor_session"),
    session: idSchema("ses").nullable(),
  }),
]);

export const workflowInstanceApply = defineCommand({
  resource: "workflow_instances",
  method: "apply",
  name: "ApplyWorkflowChange",
  changes: [{ name: "workflow_instances", id: (input) => input.instance }],
  // 멈춘 instance에 늦게 온 report도 줄이 남으므로 낸다. 넘기기·끝·사람의 답은 handler가 낸다.
  emits: [
    {
      event: "workflow.reported",
      payload: (input, output) =>
        input.change.kind === "report"
          ? {
              instance: output.instance.id,
              workflow: output.instance.workflow,
              project: output.instance.project,
              step: input.change.step,
              started_by: output.instance.started_by.kind,
              workspace: { kind: "project", id: output.instance.project },
            }
          : null,
    },
    {
      event: "workflow.escalated",
      payload: (input, output) =>
        input.change.kind === "escalated"
          ? {
              instance: output.instance.id,
              workflow: output.instance.workflow,
              project: output.instance.project,
              step: input.change.step,
              started_by: output.instance.started_by.kind,
              workspace: { kind: "project", id: output.instance.project },
            }
          : null,
    },
  ],
  input: z.strictObject({
    instance: idSchema("wfi"),
    change: changeSchema,
    by: lineBySchema,
    // 시작하는 task마다 하나. 모두 한 transaction에서 넘긴다.
    handoffs: z.array(handoffPlanSchema).optional(),
    // YAML task 쓰기: 새 task(pending으로 만든다)와 취소할 열린 task(돌던 원격 call은 거둔다).
    tasks: z
      .strictObject({
        create: z.array(newTaskRowSchema).optional(),
        cancel: z.array(taskKeySchema).optional(),
      })
      .optional(),
    // 다른 컴퓨터의 참가자가 낸 report가 실려 온 reply mail. 같은 tx에서 본 것으로 적는다(한 번만 적용한다).
    mail: z
      .strictObject({
        mail: mailSchema,
        origin: z.strictObject({
          machine: idSchema("mch"),
          computer: z.string().min(1),
        }),
      })
      .optional(),
  }),
  output: z.object({
    instance: workflowInstanceSchema,
    line: seqSchema,
    handed: z.array(handResultSchema),
  }),
  compare: z.strictObject({ state_seq: seqSchema }),
  actors: ["machine"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
  ],
});

// durable 실행의 2단계 checkpoint(started -> completed | failed | interrupted)를 쓴다.
export const workflowCheckpointUpsert = defineCommand({
  resource: "workflow_tasks",
  method: "upsert",
  name: "UpsertWorkflowCheckpoint",
  changes: [{ name: "workflow_instances", id: (input) => input.instance }],
  input: z.strictObject({
    instance: idSchema("wfi"),
    key: z.string().min(1),
    kind: workflowCheckpointKindSchema,
    state: workflowCheckpointStateSchema,
    handle_ref: z.string().nullable().optional(),
    output: z.unknown().nullable().optional(),
    error: workflowOutcomeErrorSchema.nullable().optional(),
    // flow의 agent() 호출을 맡은 쪽과 그 계정이다. 처음 쓸 때만 task에 적는다.
    assignee: taskAssigneeSchema.optional(),
  }),
  output: z.object({
    checkpoint: workflowCheckpointSchema,
  }),
  actors: ["machine"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
  ],
});

// 사람이 workflow instance의 제목을 바꾼다. running·ended·stopped 모두 허용한다.
export const workflowInstanceRename = defineCommand({
  resource: "workflow_instances",
  method: "rename",
  name: "RenameWorkflowInstance",
  changes: [{ name: "workflow_instances", id: (input) => input.instance }],
  input: z.strictObject({
    instance: idSchema("wfi"),
    title: workflowTitleSchema,
  }),
  output: z.object({
    id: idSchema("wfi"),
    title: workflowTitleSchema,
    state_seq: seqSchema,
  }),
  actors: ["user"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "unavailable",
  ],
});

// 시작 직후 기본 model로 지은 제목을 적는다. 그 사이 사람이 이름을 바꿨으면(expected와 다르면) 덮어쓰지 않는다.
export const workflowInstanceSetAiTitle = defineCommand({
  resource: "workflow_instances",
  method: "set-ai-title",
  name: "SetWorkflowInstanceAiTitle",
  changes: [{ name: "workflow_instances", id: (input) => input.instance }],
  input: z.strictObject({
    instance: idSchema("wfi"),
    expected: z.string().nullable(),
    title: workflowTitleSchema,
  }),
  output: z.object({
    id: idSchema("wfi"),
    title: z.string().nullable(),
    changed: z.boolean(),
    state_seq: seqSchema,
  }),
  actors: ["machine"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "unavailable",
  ],
});

export const WORKFLOW_COMMAND_ROUTES = [
  workflowInstanceCreate,
  workflowInstanceApply,
  workflowCheckpointUpsert,
  workflowInstanceRename,
  workflowInstanceSetAiTitle,
] as const;
