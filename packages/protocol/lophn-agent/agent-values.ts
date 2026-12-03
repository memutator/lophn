import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { harnessIdSchema } from "../coding-agent/harness-id.ts";
import { avatarOutputSchema, avatarSchema } from "./agent-avatar.ts";
import { mcpServerSchema } from "./mcp-settings.ts";
import {
  INSTRUCTION_FILE_MAX_BYTES,
  modelChoiceOutputSchema,
  modelChoiceSchema,
} from "./models.ts";
import { deployedSkillsSchema } from "./skill-settings.ts";
import { permissionModeSchema } from "./turn-values.ts";
import { CODING_BUILTINS } from "./workspaces.ts";

export * from "./agent-avatar.ts";

// agent 정의의 값. 정의와 설정은 app data의 Markdown 파일이고,
// 파일에는 사람이 바꾼 칸만 있다. 그래서 칸은 모두 optional(없음 = 아래 층을 따름)이고 null을 받지 않는다.

const nonblankSchema = z.string().refine((value) => value.trim().length > 0, {
  message: "expected nonblank text",
});

function unique<T>(values: readonly T[]): boolean {
  return new Set(values).size === values.length;
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

// agent의 주소는 handle이다. 만들 때 정해 바뀌지 않고 범위 있는 agent를 포함해 전역에 하나다.
// 앞뒤 공백과 영문 대소문자를 무시해 견주는 열쇠다. `lophn`은 내장 agent의 handle이라 다른 agent가 쓸 수 없다.
// name은 보이는 이름이라 겹쳐도 된다(주소가 아니다).
export function agentHandleKey(handle: string): string {
  return handle.trim().toLowerCase();
}

// 새로 만드는 handle의 모양. 옛 정의는 name을 그대로 handle로 옮겨 이 모양이 아닐 수 있어 파일 schema는 더 넓게 받는다.
export const NEW_AGENT_HANDLE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

// 지침 파일 하나(agent 정의 본문 포함)의 상한이다.
export const AGENT_BODY_MAX_BYTES = INSTRUCTION_FILE_MAX_BYTES;

// 자리 설정이 놓이는 자리. 전역(global)은 자리가 아니다.
export const agentWorkspaceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("project"), id: idSchema("prj") }),
  z.strictObject({ kind: z.literal("app"), id: idSchema("app") }),
]);
export const agentWorkspaceOutputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("project"), id: idSchema("prj") }),
  z.object({ kind: z.literal("app"), id: idSchema("app") }),
]);
export type AgentWorkspace = z.infer<typeof agentWorkspaceSchema>;

// 끈 MCP. original_tool을 생략하면 그 서버 전체다.
const mcpOffFields = {
  server_name: nonblankSchema,
  original_tool: nonblankSchema.optional(),
};
const mcpOffSchema = z.strictObject(mcpOffFields);
const mcpOffOutputSchema = z.object(mcpOffFields);
export type McpOff = z.infer<typeof mcpOffSchema>;

// 외부 MCP tool 하나다. resolved agent의 켜진 MCP가 이 모양을 쓴다.
const mcpToolFields = {
  server_name: nonblankSchema,
  original_tool: nonblankSchema,
};
const mcpToolSchema = z.strictObject(mcpToolFields);
export type McpTool = z.infer<typeof mcpToolSchema>;

export const agentNameSchema = nonblankSchema;
export const agentHandleSchema = nonblankSchema.refine(
  (value) => value === value.trim(),
  { message: "expected no surrounding whitespace" },
);
const bodySchema = z
  .string()
  .refine((value) => utf8Bytes(value) <= AGENT_BODY_MAX_BYTES, {
    message: "body is over the instruction file limit",
  });

function mcpKey(entry: { server_name: string; original_tool?: string }) {
  return `${entry.server_name}\0${entry.original_tool ?? ""}`;
}

const skillsSchema = z.array(nonblankSchema).refine(unique, {
  message: "duplicate skill",
});
const mcpOffListSchema = z
  .array(mcpOffSchema)
  .refine((entries) => unique(entries.map(mcpKey)), {
    message: "duplicate mcp entry",
  });
const mcpOffListOutputSchema = z
  .array(mcpOffOutputSchema)
  .refine((entries) => unique(entries.map(mcpKey)), {
    message: "duplicate mcp entry",
  });

// agent 층 MCP 서버. 이름이 같은 서버는 둘 수 없다.
const mcpServersSchema = z
  .array(mcpServerSchema)
  .max(32)
  .refine(
    (servers) =>
      new Set(servers.map((server) => server.name)).size === servers.length,
    { message: "mcp server names must be unique" },
  );

// runtime: 없으면 lophn이다. custom은 정의 본문과 `tools`, `skills`가 고른 것만 싣는다. 그 밖의 이름은 third-party harness의
// CLI가 도는 agent다(run-loop는 돌리지 않는다). 이름은 harness id의 꼴이고(`claude-code`, plugin은 `plugin.<plugin>.<id>`),
// 그 runtime이 지금 쓸 수 있는지는 session을 열 때 core의 `HarnessRegistry.byRuntime`이 정한다: 그래서 plugin을 끈 동안에도
// 정의 file은 읽힌다. `HARNESS_RUNTIMES`는 내장 다섯이다. 다섯 모두 터미널 GUI 탭(harness-gui)이 팀원 session으로 돌리고,
// harness는 GUI와 headless 실행에서 같은 id를 쓴다.
export { HARNESS_RUNTIMES } from "../coding-agent/harness-adapter.ts";
export const harnessRuntimeSchema = harnessIdSchema;
export type HarnessRuntime = string;
export const agentRuntimeSchema = harnessRuntimeSchema;
export type AgentRuntime = string;

export function isHarnessRuntime(
  runtime: string | undefined,
): runtime is HarnessRuntime {
  return (
    runtime !== undefined &&
    runtime !== "" &&
    runtime !== "lophn" &&
    runtime !== "custom"
  );
}

// harness runtime agent가 CLI를 띄울 때 넘기는 값. `model`은 그 harness catalog의 model id, `options`는 model 축(effort 등)의 값이다.
// lophn의 `model`(provider 선택)과는 따로이고 runtime이 harness일 때만 쓴다. lophn은 값을 해석하지 않는다.
export const harnessConfigSchema = z.strictObject({
  model: nonblankSchema.optional(),
  options: z.record(nonblankSchema, nonblankSchema).optional(),
});
export type HarnessConfig = z.infer<typeof harnessConfigSchema>;

export const DEFAULT_HARNESS_CHOICE = "default";
export const harnessChoiceKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,47}$/);
export const harnessChoiceSchema = z.strictObject({
  harness: harnessRuntimeSchema.refine(isHarnessRuntime),
  config: harnessConfigSchema.optional(),
});
export const harnessChoicesSchema = z.record(
  harnessChoiceKeySchema.refine((key) => key !== DEFAULT_HARNESS_CHOICE),
  harnessChoiceSchema,
);
export const harnessLaunchSchema = harnessChoiceSchema.extend({
  key: harnessChoiceKeySchema,
});
export type HarnessLaunch = z.infer<typeof harnessLaunchSchema>;
export type HarnessChoices = z.infer<typeof harnessChoicesSchema>;

export function harnessLaunchOf(
  profile: {
    runtime?: AgentRuntime;
    harness_config?: HarnessConfig;
    harness_choices?: HarnessChoices;
    default_harness_choice?: string;
  },
  key = profile.default_harness_choice ?? DEFAULT_HARNESS_CHOICE,
): HarnessLaunch | undefined {
  if (!isHarnessRuntime(profile.runtime)) return undefined;
  if (key === DEFAULT_HARNESS_CHOICE) {
    return {
      key,
      harness: profile.runtime,
      ...(profile.harness_config === undefined
        ? {}
        : { config: profile.harness_config }),
    };
  }
  const choices = profile.harness_choices;
  const choice =
    choices !== undefined && Object.hasOwn(choices, key)
      ? choices[key]
      : undefined;
  return choice === undefined ? undefined : { key, ...choice };
}

export function harnessLaunchesOf(
  profile: Parameters<typeof harnessLaunchOf>[0] | null,
): HarnessLaunch[] {
  if (profile === null) return [];
  const primary = harnessLaunchOf(profile, DEFAULT_HARNESS_CHOICE);
  return primary === undefined
    ? []
    : [
        primary,
        ...Object.entries(profile.harness_choices ?? {}).map(
          ([key, choice]) => ({ key, ...choice }),
        ),
      ];
}

// session을 여는 방식. tab은 보이는 탭(project의 harness는 GUI 터미널 탭, lophn/custom은 workflow desk의 Agent 탭)으로 열고,
// background는 탭을 자동으로 열지 않고 뒤에서 돌린다(harness는 headless background ACP). 없으면 기본 규칙을 따른다.
export const SESSION_OPEN_MODES = ["tab", "background"] as const;
export const sessionOpenModeSchema = z.enum(SESSION_OPEN_MODES);
export type SessionOpenMode = z.infer<typeof sessionOpenModeSchema>;

// 한 줄 목적. 목록 카드와 다른 agent가 읽는 한 줄이라 줄바꿈과 긴 글을 받지 않는다.
export const AGENT_DESCRIPTION_MAX_CHARS = 200;
const descriptionSchema = nonblankSchema.refine(
  (value) =>
    !/[\r\n]/.test(value) && value.length <= AGENT_DESCRIPTION_MAX_CHARS,
  { message: "expected one line within the description limit" },
);

// 받고(input) 내는(output) 내용 종류. 칸이나 값이 없으면 셋 다다.
export const MODALITIES = ["text", "image", "file"] as const;
export const modalitySchema = z.enum(MODALITIES);
export type Modality = z.infer<typeof modalitySchema>;
const modalityListSchema = z.array(modalitySchema).refine(unique, {
  message: "duplicate modality",
});
const modalityFieldSchema = z.strictObject({
  input: modalityListSchema.optional(),
  output: modalityListSchema.optional(),
});

// custom이 고른 tool 이름(내장 tool, lophn 명령, `<slug>.<command>`, `mcp__<server>__<tool>`). runtime이 custom일 때만 쓴다.
const toolPicksSchema = z.array(nonblankSchema).refine(unique, {
  message: "duplicate tool",
});

// agent가 `tab open --url`로 여는 탭의 browser profile(core의 browser profile 목록의 id). 없거나 지운 profile이면 기본 profile이다.
// 사람만 쓰는 칸이다. protocol/shell을 import하지 못해 id 꼴만 쓴다.
const browserProfileSchema = idSchema("bpf");

// Coding Preset이 기본으로 고정할 harness 계정(`default` 또는 계정 id·이름·이메일). 없으면 그 harness의 active 계정을 따른다.
const harnessAccountRefSchema = nonblankSchema.refine(
  (value) => value === value.trim() && value.length <= 200,
  {
    message:
      "expected account reference up to 200 characters without surrounding whitespace",
  },
);

// 정의 칸. 모든 agent가 같은 칸을 갖는다. lophn의 name·avatar·`runtime: custom` 잠금, `tools`·`skills`와 runtime의 짝, 사람만 쓰는 칸(`mcp_servers`, `browser_profile`, `permission_mode`)과 deploy 명령만 쓰는 칸(`deployed_skills`)의
// 거절은 저장하는 쪽(core)이 본다.
const frontmatterFields = {
  handle: agentHandleSchema,
  name: agentNameSchema,
  workspace: agentWorkspaceSchema.optional(),
  avatar: avatarSchema.optional(),
  runtime: agentRuntimeSchema.optional(),
  description: descriptionSchema.optional(),
  tools: toolPicksSchema.optional(),
  skills: skillsSchema.optional(),
  modality: modalityFieldSchema.optional(),
  model: modelChoiceSchema.optional(),
  harness_config: harnessConfigSchema.optional(),
  harness_account: harnessAccountRefSchema.optional(),
  harness_choices: harnessChoicesSchema.optional(),
  default_harness_choice: harnessChoiceKeySchema
    .refine((key) => key !== DEFAULT_HARNESS_CHOICE)
    .optional(),
  open: sessionOpenModeSchema.optional(),
  skills_off: skillsSchema.optional(),
  mcp_off: mcpOffListSchema.optional(),
  mcp_servers: mcpServersSchema.optional(),
  deployed_skills: deployedSkillsSchema.optional(),
  browser_profile: browserProfileSchema.optional(),
  permission_mode: permissionModeSchema.optional(),
};
const frontmatterOutputFields = {
  handle: agentHandleSchema,
  name: agentNameSchema,
  workspace: agentWorkspaceOutputSchema.optional(),
  avatar: avatarOutputSchema.optional(),
  runtime: agentRuntimeSchema.optional(),
  description: descriptionSchema.optional(),
  tools: toolPicksSchema.optional(),
  skills: skillsSchema.optional(),
  modality: modalityFieldSchema.optional(),
  model: modelChoiceOutputSchema.optional(),
  harness_config: harnessConfigSchema.optional(),
  harness_account: harnessAccountRefSchema.optional(),
  harness_choices: harnessChoicesSchema.optional(),
  default_harness_choice: harnessChoiceKeySchema
    .refine((key) => key !== DEFAULT_HARNESS_CHOICE)
    .optional(),
  open: sessionOpenModeSchema.optional(),
  skills_off: skillsSchema.optional(),
  mcp_off: mcpOffListOutputSchema.optional(),
  mcp_servers: mcpServersSchema.optional(),
  deployed_skills: deployedSkillsSchema.optional(),
  browser_profile: browserProfileSchema.optional(),
  permission_mode: permissionModeSchema.optional(),
};

// AgentDefinition: 정의 파일 하나의 값. 본문이 그 agent의 지침이다.
export const agentDefinitionSchema = z.strictObject({
  ...frontmatterFields,
  body: bodySchema,
});
export const agentDefinitionOutputSchema = z.object({
  ...frontmatterOutputFields,
  body: bodySchema,
});
export type AgentDefinition = z.infer<typeof agentDefinitionSchema>;

// 값이 어느 층에서 왔나. workspace와 definition은 그 층의 자리를 함께 적는다.
// 저장과 읽기의 전체 검사가 항목별로 알리는 이유다. field는 점 경로(`skills.1`, `model.api_key`)이고
// 파일 자체가 깨졌으면 `frontmatter`다.

// 오류 details에 싣는 항목별 이유의 모양이다. 저장 거절(invalid_input)의 details가 이것이다.

// 칸마다 그 값을 준 층. resolved agent와 run 기준이 같은 모양을 쓴다.

// run을 준비할 때 한 번 만들어 run 기준에 고정하는 값이다. 같은 파일과 설정이면 같은 값과 hash가 나오고
// hash는 hash를 뺀 나머지 값의 canonical JSON의 sha256이다.

const countSchema = z.number().int().nonnegative();

// 카드의 "n skills · n MCP". resolve 결과의 켜진 개수다.
// 파일이 틀려 resolve하지 못한 행은 셀 수 없어 null이다.
export const agentCountsSchema = z.object({
  skills: countSchema.nullable(),
  mcp: countSchema.nullable(),
});
export type AgentCounts = z.infer<typeof agentCountsSchema>;

// 목록의 정본은 assignment다. issues가 비어 있지 않으면 파일이 틀려 그 agent만 시작하지 않는다.
// `lophn`은 workspace마다 있는 내장 lophn의 handle이고 사람이 만든 agent에게는 예약이다. 이름의 기본값도 `lophn`이며 사람이 workspace마다 바꿀 수 있다.
export const LOPHN_AGENT_HANDLE = "lophn";
export const LOPHN_AGENT_NAME = "lophn";

// 내장 coding agent의 handle(harness id)도 예약이다. 사람이나 agent가 새로 만드는 agent가 쓰지 못한다.
const RESERVED_HANDLE_KEYS = new Set([
  LOPHN_AGENT_HANDLE,
  ...CODING_BUILTINS.map((builtin) => builtin.harness),
]);
export function isReservedHandle(handle: string): boolean {
  return RESERVED_HANDLE_KEYS.has(agentHandleKey(handle));
}
