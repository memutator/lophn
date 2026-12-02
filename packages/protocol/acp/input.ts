import { z } from "zod";
import { turnRequestChoiceSchema } from "../approvals/turn-request.ts";
import { askAnswer } from "../lophn-agent/ask-tool.ts";
import { contentBlocksSchema } from "../lophn-agent/content-block.ts";
import { inputDeliverySchema } from "../lophn-agent/inputs.ts";
import { uiActionInputSchema } from "../lophn-agent/message-content.ts";
import { acpSurfaceSchema } from "./items.ts";
import { idSchema } from "../base/ids.ts";
import { acpAddressShapes } from "./address.ts";

// 화면이 ACP로 보내는 것. 대화 조작과 session 조작(model, mode, 명령, rewind, fork, compact, 이름)이다.
// route로 보내는 입력(`acpSendInputSchema`)은 어느 대화인지(`session`이나 `terminal`, `address.ts`)를 싣는다. 받는 곳(core)이 기존
// route로 옮기고, source가 가진 기능은 `session.capabilities`가 알린다. handle(탭의 GUI 화면)이 받는 입력(`acpInputSchema`)은 주소가
// 없다: handle이 곧 그 탭이다.

const message = idSchema("msg");

// ACP 쪽 승인 결정. core 승인 선택지(`once`, `session`, `always`, `reject`)에 harness의 plan 승인(`mode`)을 더한다.
export const acpDecideChoiceSchema = z.discriminatedUnion("kind", [
  ...turnRequestChoiceSchema.options,
  // plan 승인. 그 subject의 `modes` id 하나. plan subject에만 쓰고 다른 subject면 받는 쪽이 `invalid_input`이다.
  z.strictObject({ kind: z.literal("mode"), mode: z.string().min(1) }),
]);
export type AcpDecideChoice = z.infer<typeof acpDecideChoiceSchema>;

const acpInputs = <A extends z.ZodRawShape>(at: A) =>
  z.discriminatedUnion("type", [
    /** 보내기. 앱 context는 `resource` block이다. id와 key는 같은 값으로 다시 보내도 한 번만 접수된다. */
    z.strictObject({
      type: z.literal("send"),
      ...at,
      id: message,
      key: z.string().min(1),
      content: contentBlocksSchema,
      delivery: inputDeliverySchema,
      /** 앱 화면이 보낸 것이면 그 앱(shell main이 보낸 view에서 정해 덮는다. 이름표일 뿐이다). */
      via_app: idSchema("app").optional(),
      /** 이 화면이 아는 마지막 사람 메시지(null은 하나도 못 봄). 그 뒤에 다른 기기의 사람 메시지가 있으면 거절된다. 없으면 검사하지 않는다. */
      seen: message.nullable().optional(),
      /** surface의 단추를 누른 메시지면 그 단추와 묶인 값. 글(content)은 화면이 만든 한 줄이다. */
      ui_action: uiActionInputSchema.optional(),
    }),
    /**
     * core가 CLI `lophn ui show|update`를 GUI(harness) 탭 handle에 넘긴다. 화면이 보내는 입력이 아니다: lophn
     * session의 `AcpSend`와 앱 bridge가 받으면 `invalid_input`이다.
     */
    z.strictObject({
      type: z.literal("post_surface"),
      ...at,
      key: z.string().min(1),
      surface: acpSurfaceSchema,
    }),
    /** 도는 turn을 멈춘다. */
    z.strictObject({
      type: z.literal("stop"),
      ...at,
      turn: idSchema("trn"),
      key: z.string().min(1),
    }),
    /** 실패한 turn의 입력을 같은 session에 다시 보낸다. */
    z.strictObject({
      type: z.literal("retry"),
      ...at,
      turn: idSchema("trn"),
      key: z.string().min(1),
    }),
    /** 질문 묶음에 답한다. 질문 순서대로 하나씩이다. */
    z.strictObject({
      type: z.literal("answer"),
      ...at,
      tool_call: idSchema("tcl"),
      answers: askAnswer.input.shape.answers,
    }),
    /** 승인 카드를 결정한다. 거절은 이유를 한 줄 적을 수 있다. */
    z.strictObject({
      type: z.literal("decide"),
      ...at,
      request: idSchema("apr"),
      choice: acpDecideChoiceSchema,
    }),
    /** Esc로 보류된 대화의 자동 전달을 다시 연다. 줄에 선 입력부터 turn을 연다. core가 받고 handle에 넘기지 않는다. */
    z.strictObject({ type: z.literal("resume"), ...at }),
    // 다음 turn 줄 고치기.
    z.strictObject({ type: z.literal("send_queued"), ...at, message }),
    z.strictObject({ type: z.literal("remove_queued"), ...at, message }),
    z.strictObject({
      type: z.literal("edit_queued"),
      ...at,
      message,
      content: contentBlocksSchema,
    }),
    z.strictObject({
      type: z.literal("move_queued"),
      ...at,
      message,
      direction: z.enum(["up", "down"]),
    }),
    // session 조작. `key`는 `stop`과 같이 같은 값으로 다시 보내도 한 번만 접수된다.
    z.strictObject({
      type: z.literal("set_model"),
      ...at,
      key: z.string().min(1),
      model: z.string().min(1),
      /** 축 id → 값. */
      options: z.record(z.string(), z.string()),
    }),
    z.strictObject({
      type: z.literal("set_mode"),
      ...at,
      key: z.string().min(1),
      mode: z.string().min(1),
    }),
    z.strictObject({
      type: z.literal("run_command"),
      ...at,
      key: z.string().min(1),
      name: z.string().min(1),
      argument: z.string(),
    }),
    /** `files`·`apps`는 lophn `RewindChoice`와 같은 칸이다. */
    z.strictObject({
      type: z.literal("rewind"),
      ...at,
      key: z.string().min(1),
      message,
      files: z.boolean(),
      apps: z.array(idSchema("app")),
    }),
    /** `message`가 null이면 마지막 확정 메시지까지다. */
    z.strictObject({
      type: z.literal("fork"),
      ...at,
      key: z.string().min(1),
      message: message.nullable(),
    }),
    z.strictObject({
      type: z.literal("compact"),
      ...at,
      key: z.string().min(1),
    }),
    z.strictObject({
      type: z.literal("rename"),
      ...at,
      key: z.string().min(1),
      title: z.string().min(1),
    }),
    // subagent, background task, 켜고 끄기, goal, role. source가 가졌는지는 capability가 알린다.
    z.strictObject({
      type: z.literal("stop_child"),
      ...at,
      key: z.string().min(1),
      child: z.string().min(1),
    }),
    z.strictObject({
      type: z.literal("steer_child"),
      ...at,
      key: z.string().min(1),
      child: z.string().min(1),
      text: z.string().min(1),
    }),
    z.strictObject({
      type: z.literal("stop_task"),
      ...at,
      key: z.string().min(1),
      task: z.string().min(1),
    }),
    /** 지금 도는 root tool(Bash·Agent 등)을 background로 보낸다. tool id를 싣지 않는다(adapter가 고른다). */
    z.strictObject({
      type: z.literal("background_tool"),
      ...at,
      key: z.string().min(1),
    }),
    z.strictObject({
      type: z.literal("set_toggle"),
      ...at,
      key: z.string().min(1),
      id: z.string().min(1),
      on: z.boolean(),
    }),
    /** `objective`가 null이면 goal을 지운다. `paused`는 멈추기·다시 하기. */
    z.strictObject({
      type: z.literal("set_goal"),
      ...at,
      key: z.string().min(1),
      objective: z.string().min(1).nullable(),
      paused: z.boolean(),
    }),
    /** 사람이 친 `!` 뒤의 글(앞 `!`는 뺀다)을 명령으로 돌린다. */
    z.strictObject({
      type: z.literal("run_shell"),
      ...at,
      key: z.string().min(1),
      command: z.string().min(1),
    }),
    /** `run_shell`이 만든 사람 쪽 tool item(`item`) 하나만 멈춘다. 그 줄은 `cancelled`로 끝난다. 도는 turn은 건드리지 않는다. */
    z.strictObject({
      type: z.literal("stop_shell"),
      ...at,
      item: z.string().min(1),
    }),
    /** 그 CLI의 다른 session으로 같은 탭에서 바꾼다. */
    z.strictObject({
      type: z.literal("open_session"),
      ...at,
      key: z.string().min(1),
      cli_session: z.string().min(1),
    }),
    /** 이 session만 그 role의 model로 바꾼다(omp `/switch @role`). */
    z.strictObject({
      type: z.literal("use_role"),
      ...at,
      key: z.string().min(1),
      role: z.string().min(1),
    }),
    /** 최신 사용량·구독 한도를 다시 읽는다(`/usage` 등). */
    z.strictObject({
      type: z.literal("refresh_usage"),
      ...at,
      key: z.string().min(1),
    }),
  ]);

// handle가 받는 입력(주소 없음).
export const acpInputSchema = acpInputs({});
export type AcpInput = z.infer<typeof acpInputSchema>;

// route(`acp/send`)로 보내는 입력. 그 대화를 `session`(기록 `ses_`: lophn 대화, background run)이나 `terminal`(탭 `trm_`: 탭의 GUI 화면)으로 부른다.
export const acpSendInputSchema = z.union([
  acpInputs(acpAddressShapes.session),
  acpInputs(acpAddressShapes.terminal),
]);
export type AcpSendInput = z.infer<typeof acpSendInputSchema>;
