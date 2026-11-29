import { z } from "zod";
import { agentRuntimeSchema } from "../lophn-agent/agent-values.ts";

// hook은 backend 메시지로 묻는다(`backend.ts`의 `hook`·`hook_result`). 거는 것은 기계가 가진 plugin의 backend뿐이다.
// hook이 허락해도 권한 규칙과 승인은 그대로다(더 막을 수만 있다). core 안의 hook runner가 지점마다 묻는다:
// 기한을 넘기거나 process가 죽으면 `on_error`대로 한다(`pass`는 건너뜀, `deny`는 막음). 여러 hook은 `order`, 그다음 plugin id 순으로
// 하나씩 묻고 다음 hook은 앞이 고친 입력을 받는다.

export const HOOK_POINTS = [
  "session.opening",
  "turn.starting",
  "tool.before",
] as const;
export const hookPointSchema = z.enum(HOOK_POINTS);
export type HookPoint = z.infer<typeof hookPointSchema>;

export const HOOK_TIMEOUT_MS_DEFAULT = 2000;
export const HOOK_TIMEOUT_MS_MIN = 100;
export const HOOK_TIMEOUT_MS_MAX = 10_000;
export const HOOK_ON_ERROR_DEFAULT = "pass";
export const HOOK_ORDER_DEFAULT = 100;
export const HOOK_ORDER_MAX = 1000;
export const HOOK_TEXT_MAX_BYTES = 8 * 1024;

// hook이 이 이름을 고치면 그 칸만 버리고 `contract`/`result_invalid`를 남긴다. 계정을 정하는 `CLAUDE_CONFIG_DIR`, `CODEX_HOME` 포함.
export const HOOK_LOCKED_ENV =
  /^(LOPHN_|LPN_|ELECTRON_|NODE_CHANNEL_FD$|CLAUDE_CONFIG_DIR$|CODEX_HOME$)/;

export function isLockedEnv(name: string): boolean {
  return HOOK_LOCKED_ENV.test(name);
}

// lophn agent의 runtime 값에 터미널 안 coding agent(`coding_agent`)를 더한 것이다.
export const hookRuntimeSchema = z.union([
  agentRuntimeSchema,
  z.literal("coding_agent"),
]);

const workspaceRefSchema = z.strictObject({
  kind: z.enum(["project", "home", "app"]),
  id: z.string(),
});

const textSchema = z
  .string()
  .refine(
    (text) => new TextEncoder().encode(text).length <= HOOK_TEXT_MAX_BYTES,
    {
      message: `over ${HOOK_TEXT_MAX_BYTES} bytes`,
    },
  );

const sessionOpeningInput = z.strictObject({
  session: z.string(),
  runtime: hookRuntimeSchema,
  harness: z.string().nullable(),
  agent: z.string().nullable(),
  workspace: workspaceRefSchema.nullable(),
  cwd: z.string().nullable(),
  args: z.array(z.string()),
  env_keys: z.array(z.string()),
});

const turnStartingInput = z.strictObject({
  session: z.string(),
  turn: z.string(),
  runtime: hookRuntimeSchema,
  sender: z.strictObject({ kind: z.string() }),
  text: z.string(),
});

const toolBeforeInput = z.strictObject({
  session: z.string(),
  turn: z.string(),
  tool_call: z.string(),
  tool: z.string(),
  input: z.unknown(),
});

// 출력은 칸 하나가 틀리면 그 칸만 버릴 수 있게 `.shape`의 칸마다 따로 검사한다. deny가 있으면 그 지점에서 멈춘다.
const sessionOpeningOutput = z.strictObject({
  deny: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
  // 뒤에 붙인다.
  args: z.array(z.string()).optional(),
  // lophn agent만.
  system_append: textSchema.optional(),
});

const turnStartingOutput = z.strictObject({
  deny: z.string().optional(),
  // agent에게 data로 붙인다.
  append: textSchema.optional(),
});

const toolBeforeOutput = z.strictObject({
  deny: z.string().optional(),
  // tool의 inputSchema로 다시 검사한다.
  input: z.unknown().optional(),
});

export const HOOK_INPUT = {
  "session.opening": sessionOpeningInput,
  "turn.starting": turnStartingInput,
  "tool.before": toolBeforeInput,
} as const satisfies Record<HookPoint, z.ZodType>;

export const HOOK_OUTPUT = {
  "session.opening": sessionOpeningOutput,
  "turn.starting": turnStartingOutput,
  "tool.before": toolBeforeOutput,
} as const satisfies Record<HookPoint, z.ZodType>;
