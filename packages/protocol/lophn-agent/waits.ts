import { z } from "zod";
import { withReadCommon } from "../base/envelope.ts";
import { idSchema } from "../base/ids.ts";
import { defineCommand, defineRead } from "../base/route.ts";
import { atSchema } from "../base/values.ts";
import { TUI_REGEX_MAX } from "./terminal-use.ts";

// agent session이 걸어 두는 기다림이다. 시간, event, job 한 번, 터미널 탭의 줄·끝 가운데 하나가 일어나면 그 session을 한 번 깨운다.
// 새 session을 열지 않는다. 일어나거나, 시간을 넘기거나, 취소되거나, 멈추면 끝나고 그때마다 그 session에 입력이 하나 간다.
export const WAIT_MAX_ACTIVE = 3;
export const WAIT_MIN_MS = 1_000;
export const WAIT_MAX_MS = 24 * 3_600_000;

export const WAIT_KINDS = ["timer", "event", "job", "terminal"] as const;
export const WAIT_STATES = [
  "active",
  "fired",
  "expired",
  "cancelled",
  "stopped",
] as const;
export type WaitState = (typeof WAIT_STATES)[number];

// 받는 꼴. event의 source는 앱 id·slug·이름이거나 core의 `lophn`, machine은 다른 컴퓨터 이름이나 id다. core가 만들 때 푼다.
export const waitSpecInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("timer") }),
  z.strictObject({
    kind: z.literal("event"),
    source: z.string().trim().min(1).max(200),
    event: z.string().trim().min(1).max(200),
    machine: z.string().trim().min(1).max(200).optional(),
  }),
  z.strictObject({ kind: z.literal("job"), job: idSchema("job") }),
  z.strictObject({
    kind: z.literal("terminal"),
    tab: idSchema("tab"),
    match: z.string().min(1).max(TUI_REGEX_MAX).optional(),
  }),
]);
export type WaitSpecInput = z.infer<typeof waitSpecInputSchema>;

// 저장하는 꼴. event는 푼 앱 id(core event면 null)와 컴퓨터 id(이 컴퓨터면 null)를 갖는다.
export const waitSpecSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("timer") }),
  z.strictObject({
    kind: z.literal("event"),
    app: idSchema("app").nullable(),
    event: z.string().min(1),
    machine: idSchema("mch").nullable(),
  }),
  z.strictObject({ kind: z.literal("job"), job: idSchema("job") }),
  z.strictObject({
    kind: z.literal("terminal"),
    tab: idSchema("tab"),
    match: z.string().min(1).nullable(),
  }),
]);
export type WaitSpec = z.infer<typeof waitSpecSchema>;

export const waitSchema = z.strictObject({
  id: idSchema("wai"),
  session: idSchema("ses"),
  spec: waitSpecSchema,
  // 사람과 agent가 읽는 한 줄(무엇을 기다리나).
  label: z.string(),
  note: z.string().nullable(),
  created_at: atSchema,
  // timer는 깨울 시각, 그 밖은 저절로 풀리는 시각이다.
  due_at: atSchema,
  state: z.enum(WAIT_STATES),
  ended_at: atSchema.nullable(),
});
export type Wait = z.infer<typeof waitSchema>;

const errors = [
  "invalid_input",
  "unauthorized",
  "forbidden",
  "unavailable",
  "not_found",
  "conflict",
] as const;

export const waitCreate = defineCommand({
  resource: "waits",
  method: "create",
  name: "wait.create",
  changes: ["session_waits"],
  input: z.strictObject({
    spec: waitSpecInputSchema,
    // timer는 이만큼 뒤에 깨운다. 그 밖은 이만큼 안에 일이 없으면 풀린다(없으면 최대).
    after_ms: z.number().int().min(WAIT_MIN_MS).max(WAIT_MAX_MS).optional(),
    note: z.string().trim().min(1).max(2_000).optional(),
  }),
  output: z.object({ wait: waitSchema }),
  compare: z.strictObject({}),
  actors: ["agent"],
  errors,
});

// agent는 자기 session의 것만, 사람은 어느 것이든 거둔다. 사람이 거두면 그 session을 깨운다(쥐고 있던 결과가 나가게).
export const waitCancel = defineCommand({
  resource: "waits",
  method: "cancel",
  name: "wait.cancel",
  changes: ["session_waits"],
  input: z.strictObject({ wait: idSchema("wai") }),
  output: z.object({ wait: waitSchema }),
  compare: z.strictObject({}),
  actors: ["agent", "user"],
  errors,
});

// core가 기다림을 끝내거나(end) 끝내지 않고 알리기만 한다(end null: 꺼져 있던 동안의 안내). 끝난 기다림에는 아무것도 하지 않는다.
export const waitDeliver = defineCommand({
  resource: "waits",
  method: "deliver",
  name: "wait.deliver",
  changes: ["session_waits"],
  input: z.strictObject({
    wait: idSchema("wai"),
    end: z.enum(["fired", "expired", "stopped"]).nullable(),
    text: z.string().min(1).max(4_000),
    // 바깥에서 온 글(앱 event payload, 터미널 화면). 지시가 아닌 data로 감싸 싣는다.
    data: z.string().max(8_000).optional(),
    // 끝내기만 하고 session에 입력을 넣지 않는다(session이 끝나 기다림을 거둘 때).
    quiet: z.boolean().optional(),
  }),
  output: z.object({ delivered: z.boolean() }),
  compare: z.strictObject({}),
  actors: ["machine"],
  errors,
});

// agent는 자기 session의 것, 사람은 고른 session의 것(없으면 모든 session의 걸린 것), machine은 모든 걸린 것.
export const waitList = defineRead({
  resource: "waits",
  method: "list",
  name: "wait.list",
  input: z.strictObject({
    session: idSchema("ses").optional(),
    active: z.boolean().optional(),
  }),
  output: withReadCommon(z.object({ waits: z.array(waitSchema) })),
  reads: ["session_waits"],
  actors: ["agent", "user", "machine"],
  errors: ["invalid_input", "unauthorized", "forbidden", "unavailable"],
});

export const WAIT_ROUTES = [
  waitCreate,
  waitCancel,
  waitDeliver,
  waitList,
] as const;
