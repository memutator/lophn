import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { defineMemory, defineRead } from "../base/route.ts";
import { workflowOriginSchema } from "../base/workflow-origin.ts";
import {
  type AcpRewindPreview,
  acpCliSessionSchema,
  cliSessionActionSchema,
} from "./gui-harness.ts";
import { sideChatKindSchema } from "./side-chat.ts";
import { terminalProjectSchema, terminalRefSchema } from "./terminals.ts";

// coding session: 사람 터미널 탭에서 도는 coding agent CLI 하나다. core가 터미널과 tracker, GUI handle과 그 ACP 상태를 원본으로
// 메모리에 둔다. 탭을 부르는 주소는 `terminal`(`trm_`)이고 대화는 `acp/snapshot`·`acp/send`·`AcpUpdated`를 그 탭으로 읽고 쓴다.
// 탭이 쥔 대화의 기록(`session`, `ses_`)은 harness가 session id를 알린 뒤에 있다. 그 전이면 null이다.
// 기록에 묶인 응답의 이름과 소속은 그 기록에서, 활동 상태는 core의 session activity에서 읽는다.

// switch가 지금 막힌 까닭이다. no_session: CLI session id를 몰라 GUI로 다시 열 수 없다. not_running: 터미널에 GUI가 되는 coding
// agent가 돌지 않는다.
const switchBlockedSchema = z.enum(["no_session", "not_running"]);

export const codingSessionSchema = z.strictObject({
  // 탭이 쥔 대화의 기록. harness가 session id를 알리기 전이면 null.
  session: idSchema("ses").nullable(),
  // 터미널 탭 참조(`trm_…`).
  terminal: terminalRefSchema,
  harness: z.string().min(1),
  // harness의 보이는 이름(`Claude Code`). 모르는 harness면 id 그대로다.
  label: z.string(),
  // custom harness agent 프로필로 열린 GUI 탭이면 그 agent id와 보이는 이름. 내장 coding agent나 일반 터미널은 없다.
  agent: idSchema("agt").optional(),
  agent_name: z.string().min(1).optional(),
  side_chat: sideChatKindSchema.optional(),
  // workflow step 또는 그 팀 자식으로 열린 GUI 탭이면 원 workflow 출처.
  workflow_origin: workflowOriginSchema.optional(),
  // Home의 터미널은 `home`이다.
  project: terminalProjectSchema,
  cwd: z.string().nullable(),
  title: z.string().nullable(),
  state: z.enum(["running", "waiting", "idle", "unknown"]),
  // 지금 탭이 보이는 것. gui면 대화가 폰에 오고, tui면 터미널 화면뿐이다.
  view: z.enum(["gui", "tui"]),
  // GUI로 넘길 때 CLI를 다시 띄우나(restart) 같은 대화를 나눠 보나(shared). GUI가 되지 않으면 null.
  handoff: z.enum(["restart", "shared"]).nullable(),
  // 지금 harness session id(기록의 사슬 마지막 고리). 모르면 null.
  harness_session: z.string().nullable(),
  last_active_at: z.string().nullable(),
  // null이면 다른 view로 바꿀 수 있다.
  switch: z.strictObject({ blocked: switchBlockedSchema }).nullable(),
});
export type CodingSession = z.infer<typeof codingSessionSchema>;

const errors = [
  "invalid_input",
  "unauthorized",
  "forbidden",
  "not_found",
  "conflict",
  "unavailable",
] as const;

// 목록은 desktop 앱이 떠 있는지와 상관없다.
export const codingSessionsList = defineRead({
  resource: "coding_sessions",
  method: "list",
  name: "CodingSessionsList",
  input: z.strictObject({ project: terminalProjectSchema.optional() }),
  output: z.strictObject({
    sessions: z.array(codingSessionSchema),
  }),
  reads: ["coding_sessions"],
  actors: ["user"],
  errors: ["invalid_input", "unauthorized", "forbidden"],
});

const switchStopsSchema = z.strictObject({
  turn: z.boolean(),
  tasks: z.number().int().nonnegative(),
  queued: z.number().int().nonnegative(),
});
export type SwitchStops = z.infer<typeof switchStopsSchema>;

// 바꾸기 전에 사람에게 보일 것: 어느 쪽으로 가고 무엇이 멈추나. tui→gui는 도는 CLI를 끝내고 다시 띄우므로 도는 turn이 끊긴다.
// gui→tui는 GUI 대화의 도는 turn, 도는 background task, 줄 선 메시지가 멈춘다.
export const codingSessionsSwitchPlan = defineRead({
  resource: "coding_sessions",
  method: "switch_plan",
  name: "CodingSessionsSwitchPlan",
  input: z.strictObject({ terminal: terminalRefSchema }),
  output: z.strictObject({
    to: z.enum(["gui", "tui"]),
    stops: switchStopsSchema,
    blocked: switchBlockedSchema.nullable(),
  }),
  reads: [{ name: "coding_sessions", id: (input) => input.terminal }],
  actors: ["user"],
  errors: ["invalid_input", "unauthorized", "forbidden", "not_found"],
});

// 탭의 view를 바꾼다. 도는 turn이 끊기고 desktop 탭도 바뀌는 일이라 사람이 확인한 뒤에만 부른다: `confirmed: true`가 없으면
// `invalid_input`이다. 이미 그 view거나, 사람이 본 `stops` 계획과 지금 멈출 일이 다르면 conflict다. 바꾸지 못하면
// `details.reason`(no_session|not_running는 invalid_input, failed|failed_after_stop은 unavailable, stale_plan은
// conflict)이다. 같은 key는 한 번만 바꾼다.
export const codingSessionsSwitch = defineMemory({
  resource: "coding_sessions",
  method: "switch",
  name: "CodingSessionsSwitch",
  changes: [{ name: "coding_sessions", id: (input) => input.terminal }],
  input: z.strictObject({
    terminal: terminalRefSchema,
    to: z.enum(["gui", "tui"]),
    confirmed: z.literal(true),
    key: z.string().min(1).max(200),
    stops: switchStopsSchema.optional(),
  }),
  output: z.strictObject({ ok: z.literal(true) }),
  actors: ["user"],
  errors,
});

// project에 coding session을 컴퓨터의 새 터미널에서 GUI(chat)로 연다(창이 없어도 열리고, 그 project를 보이는 창이 있으면 탭으로 보인다). harness는 GUI가 되는 coding agent(`HARNESS_ADAPTERS`의 id:
// claude, codex, opencode, omp)이고 아니면 invalid_input이다. resume은 그 project의 harness agent ledger session이고 그 CLI session을
// 이어 연다: 없거나 다른 project면 not_found, harness agent session이 아니거나 harness가 다르거나 CLI session id가 없으면
// invalid_input, 그 CLI session이 이미 터미널에서 돌거나(목록에 있다) TUI로 열려 있거나 headless turn이 돌면 conflict다.
// GUI handler가 아직 준비되지 않았으면 터미널을 열지 않고 unavailable이다. 터미널을 열지 못하면 그
// code다. 성공하면 연 터미널 탭(`trm_…`)이다. 같은 key는 한 번만 연다.
export const codingSessionsOpen = defineMemory({
  resource: "coding_sessions",
  method: "open",
  name: "CodingSessionsOpen",
  changes: ["coding_sessions"],
  input: z.strictObject({
    project: terminalProjectSchema,
    harness: z.string().min(1).max(64),
    // custom harness agent 프로필로 열 때 지정한다(project workspace만, resume과 함께 쓰지 않는다).
    agent: idSchema("agt").optional(),
    resume: z.strictObject({ session: idSchema("ses") }).optional(),
    side: z
      .strictObject({
        terminal: terminalRefSchema,
        kind: sideChatKindSchema,
        prompt: z.string().trim().min(1).max(100_000).optional(),
      })
      .optional(),
    // 이 worktree에서 연다(cwd와 worktree env). 없으면 원래 폴더다.
    worktree_id: idSchema("wkt").optional(),
    key: z.string().min(1).max(200),
  }),
  output: z.strictObject({ terminal: terminalRefSchema }),
  actors: ["user"],
  errors,
});

// 그 탭의 CLI가 이 폴더에서 가진 지난 session, 최근 순이다. GUI의 run이 없거나 못 주면 비어 있다.
export const codingSessionsCliSessions = defineRead({
  resource: "coding_sessions",
  method: "cli_sessions",
  name: "CodingSessionsCliSessions",
  input: z.strictObject({ terminal: terminalRefSchema }),
  output: z.strictObject({
    sessions: z.array(acpCliSessionSchema),
  }),
  actors: ["user"],
  errors: ["invalid_input", "unauthorized", "forbidden", "not_found"],
});

export const codingSessionsCliSessionAction = defineMemory({
  resource: "coding_sessions",
  method: "cli_session_action",
  name: "CodingSessionsCliSessionAction",
  input: z.strictObject({
    terminal: terminalRefSchema,
    action: cliSessionActionSchema,
  }),
  output: z.null(),
  actors: ["user"],
  errors: [...errors, "internal"],
});

// 그 사람 메시지로 rewind하면 되돌아갈 file이다. GUI의 run이 없거나 못 주면 null이다.
export const codingSessionsRewindPreview = defineRead({
  resource: "coding_sessions",
  method: "rewind_preview",
  name: "CodingSessionsRewindPreview",
  input: z.strictObject({
    terminal: terminalRefSchema,
    message: z.string().min(1),
  }),
  output: z.strictObject({
    preview: (
      z.strictObject({
        files: z.array(
          z.strictObject({
            path: z.string(),
            change: z.enum(["create", "update", "delete"]),
          }),
        ),
      }) satisfies z.ZodType<AcpRewindPreview>
    ).nullable(),
  }),
  actors: ["user"],
  errors: ["invalid_input", "unauthorized", "forbidden", "not_found"],
});

// 사람이 사이드바 Recent에서 coding session 줄을 지웠다(X). 그 session 기록(`ses_`)을 보관해 Recent에서 빼고 더는 부를 수 없게 한다.
// GUI가 없는 harness의 줄도 같다. 기록이 없거나 이미 보관했으면 `archived: 0`이다. 터미널과 그 CLI의 대화는 그대로다.
export const codingSessionsForget = defineMemory({
  resource: "coding_sessions",
  method: "forget",
  name: "CodingSessionsForget",
  changes: ["sessions", "terminal_saved_sessions"],
  input: z.strictObject({ session: idSchema("ses") }),
  output: z.strictObject({ archived: z.number().int().nonnegative() }),
  actors: ["user"],
  errors,
});

export const CODING_RELAY_ROUTES = [
  codingSessionsList,
  codingSessionsSwitchPlan,
  codingSessionsSwitch,
  codingSessionsOpen,
  codingSessionsCliSessions,
  codingSessionsCliSessionAction,
  codingSessionsRewindPreview,
  codingSessionsForget,
] as const;
