import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { accountRefSchema } from "../lophn-agent/agent-sessions.ts";
import {
  harnessChoiceKeySchema,
  SESSION_OPEN_MODES,
  type SessionOpenMode,
  sessionOpenModeSchema,
} from "../lophn-agent/agent-values.ts";
import { workspaceNameSchema } from "../lophn-agent/workspaces.ts";
import {
  type WorkflowOrigin,
  workflowNameSchema,
  workflowOriginSchema,
} from "./origin.ts";

export {
  SESSION_OPEN_MODES,
  type SessionOpenMode,
  sessionOpenModeSchema,
  type WorkflowOrigin,
  workflowNameSchema,
  workflowOriginSchema,
};

// workflow instance 제목의 글자는 사람이 보는 글자(grapheme cluster)다. 자동 제목은 앞 60자, 사람 rename은 120자 이하다.
export const WORKFLOW_TITLE_AUTO_MAX = 60;
export const WORKFLOW_TITLE_MAX = 120;

const titleSegmenter = new Intl.Segmenter(undefined, {
  granularity: "grapheme",
});

function workflowTitleLength(text: string): number {
  let count = 0;
  for (const _ of titleSegmenter.segment(text)) count += 1;
  return count;
}

export const workflowTitleSchema = z
  .string()
  .refine((value) => value.trim().length > 0, {
    message: "expected a nonblank title",
  })
  .refine((value) => workflowTitleLength(value.trim()) <= WORKFLOW_TITLE_MAX, {
    message: "title is longer than 120 characters",
  });

// 사람과 agent가 보는 이름 `<project 이름>/<name>`이다. 저장하지 않고 도착할 때 project id로 푼다.
export const workflowKeySchema = z.string().refine(
  (s) => {
    const parts = s.split("/");
    return (
      parts.length === 2 &&
      parts[0] !== "" &&
      workflowNameSchema.safeParse(parts[1]).success
    );
  },
  { message: "workflow key must be <project name>/<name>" },
);

// next 안에서 workflow를 끝내는 예약 이름이다.
export const STEP_END = "end";

export const stepNameSchema = z
  .string()
  .max(63)
  .regex(/^[a-z][a-z0-9_-]*$/)
  .refine((s) => s !== STEP_END, { message: "end is reserved" });

export const stepNextSchema = z.union([stepNameSchema, z.literal(STEP_END)]);

export const participantKeySchema = z.string().min(1).max(63);

export const WORKTREE_POLICIES = ["new", "inherit"] as const;
export const worktreePolicySchema = z.enum(WORKTREE_POLICIES);
export type WorktreePolicy = z.infer<typeof worktreePolicySchema>;

// step·agent 호출·task 더하기가 받는 worktree 지정: 새 worktree, 이어받기, 또는 이미 있는 worktree id.
export const worktreeRefSchema = z.union([
  worktreePolicySchema,
  idSchema("wkt"),
]);
export type WorktreeRef = z.infer<typeof worktreeRefSchema>;

// workflow.yaml 최상위 기본 worktree 정책(없으면 main checkout).
export const WORKFLOW_DEFAULT_WORKTREES = ["main", "new"] as const;
export const workflowDefaultWorktreeSchema = z.enum(WORKFLOW_DEFAULT_WORKTREES);
export type WorkflowDefaultWorktree = z.infer<
  typeof workflowDefaultWorktreeSchema
>;

// StartWorkflow에서 사람이 고르는 run 단위 workspace/worktree.
export const workflowStartWorktreeSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("main") }),
  z.strictObject({
    mode: z.literal("new"),
    branch: z.string().trim().min(1).max(200).optional(),
    base: z.string().trim().min(1).max(200).optional(),
    label: z.string().trim().min(1).max(120).optional(),
  }),
  z.strictObject({
    mode: z.literal("existing"),
    worktree_id: idSchema("wkt"),
  }),
]);
export type WorkflowStartWorktree = z.infer<typeof workflowStartWorktreeSchema>;

// step을 받는 참가자다. agent 이름과 workspace 이름(없으면 instance의 project)이거나,
// with의 참가자 session에 사람 차례를 적는 human이다. harness agent는 이름이 있는 agent라 agent 참가자다.
// on은 그 agent가 있는 사람의 다른 컴퓨터(명단의 이름이나 `mch_`)다. 넘길 때마다 푼다.
export const participantSchema = z.union([
  z.strictObject({
    agent: z.string().min(1),
    workspace: workspaceNameSchema.optional(),
    on: z.string().min(1).optional(),
    open: sessionOpenModeSchema.optional(),
    worktree: worktreePolicySchema.optional(),
    // 이 step(participant)의 session이 쓸 provider 계정과 Claude Code·Codex 계정(id·이름·이메일). 계정 돌려쓰기 정책은 사람이
    // workflow로 짠다. 없으면 그때의 active다.
    credential: accountRefSchema.optional(),
    harness_account: accountRefSchema.optional(),
    harness_choice: harnessChoiceKeySchema.optional(),
  }),
  z.strictObject({ kind: z.literal("human") }),
]);
export type Participant = z.infer<typeof participantSchema>;

export const SESSION_CHOICES = ["new", "same"] as const;
export const sessionChoiceSchema = z.enum(SESSION_CHOICES);
export type SessionChoice = z.infer<typeof sessionChoiceSchema>;

// task가 after의 task들을 기다리는 규칙. all은 모두 끝난 뒤 시작, any는 첫 완료로 시작하고 남은 것을 취소한다.
// step 정의의 join(선언한 needs 합류)도 같은 값이다.
export const STEP_JOIN_MODES = ["all", "any"] as const;
export const stepJoinModeSchema = z.enum(STEP_JOIN_MODES);
export type StepJoinMode = z.infer<typeof stepJoinModeSchema>;

// 한 task(일 한 번)의 상태. pending은 after를 기다린다. failed는 넘기지 못했거나(YAML) primitive가 실패한 것(flow),
// interrupted는 report 없이 끊긴 것(stall, 재시작)이다. completed·cancelled만 끝난 것이다.
export const WORKFLOW_TASK_STATES = [
  "pending",
  "started",
  "completed",
  "failed",
  "interrupted",
  "cancelled",
] as const;
export const workflowTaskStateSchema = z.enum(WORKFLOW_TASK_STATES);
export type WorkflowTaskState = z.infer<typeof workflowTaskStateSchema>;

// YAML task key: step 이름, 두 번째부터는 `<step>#<n>`. flow task key는 step(key) 그대로다.
export const taskKeySchema = z.string().min(1).max(200);

// report 글은 다음 step 메시지 본문에 그대로 실리고 화면이 줄마다 읽는 짧은 메모다.
export const WORKFLOW_TEXT_MAX_BYTES = 8192;
const encoder = new TextEncoder();
export const workflowTextSchema = z
  .string()
  .min(1)
  .refine((s) => encoder.encode(s).length <= WORKFLOW_TEXT_MAX_BYTES, {
    message: `text is over ${WORKFLOW_TEXT_MAX_BYTES} bytes`,
  });

// flow instance의 step `by`. flow는 참가자가 없다.
export const FLOW_STEP_BY = "program";

export const WORKFLOW_STATES = ["running", "ended", "stopped"] as const;
export const workflowStateSchema = z.enum(WORKFLOW_STATES);
export type WorkflowState = z.infer<typeof workflowStateSchema>;

export const WORKFLOW_LINE_KINDS = [
  "started",
  "report",
  "edit",
  "handed",
  "not_handed",
  "ended",
  "stopped",
  "lophn_restarted",
  "program_exited",
  // 2a: 명시적 완료 없이 끝난 step, 사람의 [Retry], escalate 대기, 사람이 고른 최신 code 적용.
  "step_stalled",
  "retried",
  "escalated",
  "code_updated",
] as const;
export type WorkflowLineKind = (typeof WORKFLOW_LINE_KINDS)[number];

// 저장하지 않고 읽을 때 계산하는 상태다(저장 상태는 WORKFLOW_STATES 셋뿐이다).
export const DERIVED_STATUSES = [
  "working",
  "needs_you",
  "blocked",
  "ended",
  "stopped",
] as const;
export const derivedStatusSchema = z.enum(DERIVED_STATUSES);
export type DerivedStatus = z.infer<typeof derivedStatusSchema>;

// 명시적으로 report한 산출물 경로 목록과 선택적 구조화 값이다. 경로는 lophn이 판정하지 않고 적힌 대로 둔다.
export const workflowRefsSchema = z.array(z.string().min(1).max(1024)).max(100);
export const workflowDataSchema = z.json();

// @lophn/flow와 durable 실행의 실패 사유. 경계 오류 코드 일곱에 실행 사유 넷을 더한다.
export const WORKFLOW_OUTCOME_REASONS = [
  "invalid_input",
  "not_found",
  "forbidden",
  "unauthorized",
  "conflict",
  "unavailable",
  "internal",
  "cancelled",
  "interrupted",
  "stalled",
  "model_error",
] as const;
export const workflowOutcomeReasonSchema = z.enum(WORKFLOW_OUTCOME_REASONS);
export type WorkflowOutcomeReason = z.infer<typeof workflowOutcomeReasonSchema>;

// Soft I/O 출력 모양: 자연어 요약, 명시적 산출물 경로(refs), 선택적 구조화 값(data).
export const workflowSoftOutputSchema = z.object({
  summary: z.string(),
  refs: workflowRefsSchema.optional(),
  data: z.unknown().optional(),
});
export type WorkflowSoftOutput = z.infer<typeof workflowSoftOutputSchema>;

// durable primitive 실패 값과 checkpoint error_json 모양.
export const workflowOutcomeErrorSchema = z.object({
  reason: workflowOutcomeReasonSchema,
  message: z.string(),
  session: idSchema("ses").optional(),
});
export type WorkflowOutcomeError = z.infer<typeof workflowOutcomeErrorSchema>;

export const WORKFLOW_CHECKPOINT_KINDS = [
  "step",
  "agent",
  "human",
  "workflow",
  "tool",
] as const;
export const workflowCheckpointKindSchema = z.enum(WORKFLOW_CHECKPOINT_KINDS);
export type WorkflowCheckpointKind = z.infer<
  typeof workflowCheckpointKindSchema
>;

// flow 통로(@lophn/flow)의 checkpoint 상태. task 상태의 부분집합이다.
export const WORKFLOW_CHECKPOINT_STATES = [
  "started",
  "completed",
  "failed",
  "interrupted",
] as const;
export const workflowCheckpointStateSchema = z.enum(WORKFLOW_CHECKPOINT_STATES);
export type WorkflowCheckpointState = z.infer<
  typeof workflowCheckpointStateSchema
>;
