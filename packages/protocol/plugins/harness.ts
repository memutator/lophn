import { z } from "zod";
import { ERROR_CODES } from "../../base/mod.ts";
import type {
  AcpRewindPreview,
  HarnessCatalogResult,
  HarnessGuiCarry,
  HarnessLaunchConfig,
  TuiCommand,
} from "../acp/gui-session.ts";
import { acpInputSchema } from "../acp/input.ts";
import { MENTION_SEARCH_LIMIT_MAX } from "../acp/mentions.ts";
import { acpModelGroupSchema } from "../acp/session.ts";
import { acpUpdateSchema } from "../acp/state.ts";
import { harnessIdSchema } from "../coding-agent/harness-id.ts";
import {
  acpCliSessionSchema,
  cliSessionActionSchema,
} from "../coding-agent/gui-harness.ts";
import { sideChatKindSchema } from "../coding-agent/side-chat.ts";

// `harness` 기여가 주고받는 메시지(adapter 메시지: ACP session, runtime)다. 이름은 `harness.<동작>`이다.
// `backend.ts`의 두 방향 union이 아래 두 목록을 펼쳐 싣는다. process를 건너는 계약이고, 내장 harness도 core 안에서 같은 메시지를 쓴다.
// `run`은 core가 start마다 짓는 id이고 `terminal`은 terminal_ref다. `call`이 있는 core → harness 메시지는 `harness.result`로 답한다.

// schema와 `gui-session.ts`의 type이 갈리면 tsc가 실패한다.
type Same<A, B extends A> = B;

const stringRecord = z.record(z.string(), z.string());

const carrySchema = z.strictObject({
  model: z.string().optional(),
  effort: z.string().optional(),
  mode: z.string().optional(),
  args: z.array(z.string()).readonly().optional(),
});
type _Carry = Same<HarnessGuiCarry, z.output<typeof carrySchema>>;

const launchSchema = z.strictObject({
  model: z.string().optional(),
  options: stringRecord.optional(),
});
type _Launch = Same<HarnessLaunchConfig, z.output<typeof launchSchema>>;

const tuiCommandSchema = z.union([
  z.strictObject({
    command: z.string().min(1),
    args: z.array(z.string()).readonly(),
    env: stringRecord.optional(),
    cwd: z.string().min(1).optional(),
  }),
  z.strictObject({ reason: z.string().min(1) }),
]);
type _TuiCommand = Same<TuiCommand, z.output<typeof tuiCommandSchema>>;

export const harnessCliSessionsSchema = z.array(acpCliSessionSchema);

const rewindPreviewSchema = z.strictObject({
  files: z.array(
    z.strictObject({
      path: z.string(),
      change: z.enum(["create", "update", "delete"]),
    }),
  ),
});
type _Rewind = Same<AcpRewindPreview, z.output<typeof rewindPreviewSchema>>;

export const harnessCatalogResultSchema = z.strictObject({
  models: z.array(acpModelGroupSchema),
  defaults: z.strictObject({
    model: z.string().nullable(),
    options: stringRecord,
  }),
});
type _Catalog = Same<
  HarnessCatalogResult,
  z.output<typeof harnessCatalogResultSchema>
>;

// 탭 하나의 지금 모양이다. harness 쪽은 이 값으로 `AcpTerminal`의 `state()`·`sessionId()`를 답한다.
export const harnessTerminalInfoSchema = z.strictObject({
  id: z.string().min(1),
  cwd: z.string(),
  harness: harnessIdSchema,
  env: stringRecord,
  state: z.enum(["shell", "idle", "running", "waiting", "unknown"]),
  session_id: z.string().nullable(),
});
export type HarnessTerminalInfo = z.output<typeof harnessTerminalInfoSchema>;

// 묻는 것의 답이다. 실패는 공통 오류 code 일곱이다.
export const harnessResultValueSchema = z.union([
  z.strictObject({ ok: z.literal(true), value: z.unknown() }),
  z.strictObject({
    ok: z.literal(false),
    error: z.strictObject({
      code: z.enum(ERROR_CODES),
      message: z.string(),
    }),
  }),
]);

// 묻는 것의 기한(ms)이다. 넘기면 `unavailable`이다. `write_image`는 harness 쪽이 core에 묻는 것이다.
export const HARNESS_ASK_MS = {
  start: 120_000,
  catalog: 30_000,
  stop: 8_000,
  exit_tui: 5_000,
  sessions: 10_000,
  session_action: 30_000,
  rewind_preview: 10_000,
  mention_items: 5_000,
  write_image: 10_000,
} as const;

const call = z.string().min(1);
const run = z.string().min(1);
const terminal = z.string().min(1);

export const HARNESS_CORE_TO_BACKEND = [
  z.strictObject({
    type: z.literal("harness.catalog"),
    call,
    harness: harnessIdSchema,
    cwd: z.string().nullable(),
    env: stringRecord,
  }),
  // 그 catalog를 멈춘다.
  z.strictObject({ type: z.literal("harness.cancel"), call }),
  z.strictObject({
    type: z.literal("harness.start"),
    call,
    run,
    harness: harnessIdSchema,
    terminal: harnessTerminalInfoSchema.nullable(),
    cwd: z.string(),
    resume: z.string().optional(),
    fork_from: z.string().optional(),
    side_chat: sideChatKindSchema.optional(),
    args: z.array(z.string()).readonly().optional(),
    carry: carrySchema.optional(),
    launch: launchSchema.optional(),
    member: z.literal(true).optional(),
    // core가 그 실행에 얹는 env다(탭의 hook env 위에 요청 env를 덮은 것). harness 쪽은 CLI를 띄울 때 자기 env 위에 얹는다.
    env: stringRecord,
  }),
  z.strictObject({
    type: z.literal("harness.input"),
    run,
    input: acpInputSchema,
  }),
  // 창이 handle을 닫았다.
  z.strictObject({ type: z.literal("harness.closed"), run }),
  // process가 끝났다.
  z.strictObject({ type: z.literal("harness.stop"), call, run }),
  z.strictObject({ type: z.literal("harness.sessions"), call, run }),
  z.strictObject({
    type: z.literal("harness.session_action"),
    call,
    run,
    action: cliSessionActionSchema,
  }),
  z.strictObject({
    type: z.literal("harness.rewind_preview"),
    call,
    run,
    message: z.string(),
  }),
  z.strictObject({
    type: z.literal("harness.mention_items"),
    call,
    run,
    query: z.string().max(200),
    limit: z.number().int().min(1).max(MENTION_SEARCH_LIMIT_MAX),
  }),
  z.strictObject({
    type: z.literal("harness.exit_tui"),
    call,
    harness: harnessIdSchema,
    terminal: harnessTerminalInfoSchema,
  }),
  // 탭 상태가 바뀌었다.
  z.strictObject({
    type: z.literal("harness.terminal"),
    terminal,
    state: harnessTerminalInfoSchema.shape.state,
    session_id: z.string().nullable(),
  }),
  z.strictObject({ type: z.literal("harness.foreground_exit"), terminal }),
  // `harness.write_image`의 답이다.
  z.strictObject({
    type: z.literal("harness.image_written"),
    call,
    path: z.string().nullable(),
  }),
] as const;

export const HARNESS_BACKEND_TO_CORE = [
  // 이 harness의 adapter가 섰다.
  z.strictObject({
    type: z.literal("harness.register"),
    harness: harnessIdSchema,
    handoff: z.enum(["restart", "shared"]),
    catalog_scope: z.enum(["global", "workspace"]),
    capabilities: z.strictObject({
      sessions: z.boolean(),
      session_actions: z.boolean().optional(),
      rewind_preview: z.boolean(),
      mention_items: z.boolean().optional(),
    }),
  }),
  // core가 물은 것의 답이다.
  z.strictObject({
    type: z.literal("harness.result"),
    call,
    result: harnessResultValueSchema,
  }),
  z.strictObject({
    type: z.literal("harness.publish"),
    run,
    update: acpUpdateSchema,
  }),
  // 한꺼번에 접는다(지난 대화의 replay).
  z.strictObject({
    type: z.literal("harness.commit"),
    run,
    updates: z.array(acpUpdateSchema).readonly(),
  }),
  // adapter가 handle을 닫는다.
  z.strictObject({ type: z.literal("harness.close"), run }),
  // run의 지금 값이다. core가 동기로 읽는 값이라 바뀔 때마다 민다.
  z.strictObject({
    type: z.literal("harness.run"),
    run,
    session_id: z.string().nullable(),
    tui_command: tuiCommandSchema,
    running: z.strictObject({
      turn: z.boolean(),
      tasks: z.number().int().min(0),
    }),
    carry: carrySchema.nullable(),
  }),
  // 탭에 친다.
  z.strictObject({
    type: z.literal("harness.terminal_type"),
    terminal,
    text: z.string(),
  }),
  // 탭 임시 폴더에 그림을 쓴다. `data`는 base64다.
  z.strictObject({
    type: z.literal("harness.write_image"),
    call,
    terminal,
    name: z.string(),
    data: z.string(),
  }),
] as const;

export type HarnessCoreMessage = z.output<
  (typeof HARNESS_CORE_TO_BACKEND)[number]
>;
export type HarnessBackendMessage = z.output<
  (typeof HARNESS_BACKEND_TO_CORE)[number]
>;
export type HarnessRegister = Omit<
  Extract<HarnessBackendMessage, { type: "harness.register" }>,
  "type"
>;
export type HarnessResultValue = z.output<typeof harnessResultValueSchema>;
