import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { defineMemory, defineRead } from "../base/route.ts";
import { sha256Schema } from "../base/values.ts";
import { appIdSchema } from "../projects/values.ts";
import { harnessAccountHarnessSchema } from "./harness-accounts.ts";
import { harnessIdSchema } from "./harness-id.ts";

// Settings › Coding agents와 전역 hook 자동 설치다. core가 사람의 env로 harness를 찾고 전역 hook을 놓는다. token·경로 설정·credential은
// 여기 없다. 처음 알아본 harness에 hook이 없으면 묻지 않고 자동으로 놓으며(Settings에서 지운 harness는 opt-out으로 기억해 다시 놓지 않는다),
// 결과는 `HookInstallFinished`다.

export const harnessDiscoverySchema = z.enum([
  "unobserved",
  "detected",
  "absent",
  "unknown",
  "error",
]);
export type HarnessDiscovery = z.infer<typeof harnessDiscoverySchema>;

// Settings가 제품마다 보이는 값. 내장과 켜진 plugin의 harness(`plugin.<plugin>.<id>`)가 한 목록이다. 창·폰·다른 컴퓨터가 이름과 icon을
// 그 컴퓨터의 선언에서 받는다.
export const harnessSettingsViewSchema = z.strictObject({
  harness_id: harnessIdSchema,
  label: z.string(),
  owner: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("builtin") }),
    z.strictObject({
      kind: z.literal("plugin"),
      plugin: z.string().min(1),
      sha256: sha256Schema,
    }),
  ]),
  // plugin의 icon을 `<img>`가 그리는 data URL로 담았다. 내장은 null이다(창의 vendor icon).
  icon_svg: z.string().nullable(),
  // 실행 파일 이름. 첫 것이 터미널에 치는 기본 명령이다.
  commands: z.array(z.string()),
  // 첫 prompt를 주고 TUI를 띄우는 인자(handoff). null이면 handoff 대상이 아니다.
  session_prompt: z.array(z.string()).nullable(),
  // GUI(chat)가 있으면 TUI를 넘기는 길과 model catalog의 범위다.
  gui: z
    .strictObject({
      handoff: z.enum(["restart", "shared"]),
      catalog_scope: z.enum(["global", "workspace"]),
    })
    .nullable(),
  // agent 정의의 runtime 이름. runtime이 없는 harness는 null이다.
  runtime: z.string().nullable(),
  discovery: harnessDiscoverySchema,
  version: z.string().nullable(),
  version_result: z.enum(["verified", "unknown", "error"]),
  can_deliver_messages: z.boolean(),
  // 감지한 때. 감지 결과를 읽지 못했으면 없다.
  observed_at: z.string().optional(),
  // 찾은 실행 파일 경로. 못 찾았으면 없거나 null이다.
  executable: z.string().nullable().optional(),
});
export type HarnessSettingsView = z.infer<typeof harnessSettingsViewSchema>;

// `unsupported`는 hook이 없는 제품이거나 이 실행에서 hook command를 못 정한 것이고, `failed`는 설정 file을 읽거나 쓰지 못한 것이다.
export const hookInstallStatusSchema = z.enum([
  "installed",
  "missing",
  "unsupported",
  "failed",
]);
export type HookInstallStatus = z.infer<typeof hookInstallStatusSchema>;

export const harnessHookViewSchema = z.strictObject({
  harness_id: harnessIdSchema,
  status: hookInstallStatusSchema,
  // missing이면 놓을 file, installed를 막 놓았으면 쓴 file, 막 지웠으면 고친 file의 절대 경로다.
  files: z.array(z.string()),
});
export type HarnessHookView = z.infer<typeof harnessHookViewSchema>;

// 자동 hook 설치의 끝. 실패하면 message가 까닭이고 files는 알면 문제의 file이다. running은 이미 도는 harness를 알아보고
// 놓았다는 것이다: harness는 hook을 시작할 때 읽어서 그 실행에는 상태가 보이지 않는다. terminal은 감지된 터미널 참조(있으면 그 탭이 있는 창이 toast를 보인다).
export const hookResultSchema = z.strictObject({
  harness: z.string().min(1),
  label: z.string(),
  ok: z.boolean(),
  files: z.array(z.string()),
  message: z.string().optional(),
  running: z.boolean(),
  terminal: z.string().min(1).optional(),
});
export type HookResult = z.infer<typeof hookResultSchema>;

// 감지나 설치가 실패해도 오류가 아니라 값(discovery `unknown`·`error`, hook status `failed`)으로 보인다.
const errors = ["invalid_input", "unauthorized", "forbidden"] as const;

// 제품마다 감지 결과. 처음에만 감지하고 이후는 마지막 결과다.
export const codingAgentsList = defineRead({
  resource: "coding_agents",
  method: "list",
  name: "CodingAgentsList",
  input: z.strictObject({}),
  output: z.strictObject({ harnesses: z.array(harnessSettingsViewSchema) }),
  reads: ["plugins"],
  actors: ["user"],
  errors,
});

// 다시 감지한다. 사람이 [Detect again]을 누를 때만 부른다.
export const codingAgentsRefresh = defineMemory({
  resource: "coding_agents",
  method: "refresh",
  name: "CodingAgentsRefresh",
  changes: [],
  reads: ["plugins"],
  input: z.strictObject({}),
  output: z.strictObject({ harnesses: z.array(harnessSettingsViewSchema) }),
  actors: ["user"],
  errors,
});

// 제품마다 전역 hook이 놓였는지 본다(dry run이라 아무것도 쓰지 않는다).
export const codingAgentsHookStatus = defineRead({
  resource: "coding_agents",
  method: "hook_status",
  name: "CodingAgentsHookStatus",
  input: z.strictObject({}),
  output: z.strictObject({ hooks: z.array(harnessHookViewSchema) }),
  actors: ["user"],
  errors,
});

// 사람이 Settings에서 [Install hooks]를 누를 때만 부른다. 누른 것이 허락이라 다시 묻지 않는다. 실패는 결과의 status다.
export const codingAgentsInstallHooks = defineMemory({
  resource: "coding_agents",
  method: "install_hooks",
  name: "CodingAgentsInstallHooks",
  changes: [],
  input: z.strictObject({ harness: harnessIdSchema }),
  output: z.strictObject({ hook: harnessHookViewSchema }),
  actors: ["user"],
  errors,
});

// 사람이 Settings에서 [Uninstall hooks]를 누를 때만 부른다. 우리 항목만 지운다.
export const codingAgentsUninstallHooks = defineMemory({
  resource: "coding_agents",
  method: "uninstall_hooks",
  name: "CodingAgentsUninstallHooks",
  changes: [],
  input: z.strictObject({ harness: harnessIdSchema }),
  output: z.strictObject({ hook: harnessHookViewSchema }),
  actors: ["user"],
  errors,
});

const skillFileSchema = z.strictObject({ name: z.string(), text: z.string() });

// 내장 skill(`packages/core/agent-workspaces/skills/<이름>/`)의 SKILL.md와 그 옆의 `.md` file이다. lophn agent의 `skill.read`와 같은 폴더를
// 읽는다. 선언한 내장 skill(`BUILTIN_SKILLS`)이 아니거나 읽을 수 없는 이름은 오류 없이 뺀다. `harness sync-skills`가 lophn source 기록을 이것으로 읽는다.
export const codingAgentsBuiltinSkills = defineRead({
  resource: "coding_agents",
  method: "builtin_skills",
  name: "CodingAgentsBuiltinSkills",
  input: z.strictObject({ names: z.array(z.string().min(1).max(64)).max(64) }),
  output: z.strictObject({
    skills: z.array(
      z.strictObject({
        name: z.string().min(1).max(64),
        description: z.string().min(1),
        // 앱 skill의 release id에 해당하는 값이다. 내장 skill은 늘 `built-in`이다.
        release: z.string().min(1),
        skill_md: z.string(),
        files: z.array(skillFileSchema),
      }),
    ),
  }),
  actors: ["user"],
  errors,
});

// `harness sync-skills`가 사본을 둘 자리를 정하는 데 core에서만 아는 것이다: project마다 skill을 놓을 폴더들(등록 폴더와 준비된 lophn worktree),
// lophn이 가진 Claude Code·Codex 계정 폴더, 앱이 지금 있는지(`archived`면 사본을 거둔다. 목록에 없는 앱은 이 ledger가 모르는 것이라 사본을 그대로 둔다).
export const codingAgentsSkillPlaces = defineRead({
  resource: "coding_agents",
  method: "skill_places",
  name: "CodingAgentsSkillPlaces",
  input: z.strictObject({}),
  output: z.strictObject({
    projects: z.array(
      z.strictObject({
        id: idSchema("prj"),
        folders: z.array(z.string()),
      }),
    ),
    accounts: z.array(
      z.strictObject({
        id: idSchema("hac"),
        harness: harnessAccountHarnessSchema,
        folder: z.string(),
      }),
    ),
    apps: z.array(z.strictObject({ id: appIdSchema, archived: z.boolean() })),
  }),
  actors: ["user"],
  errors,
});

export const CODING_AGENT_ROUTES = [
  codingAgentsList,
  codingAgentsRefresh,
  codingAgentsHookStatus,
  codingAgentsInstallHooks,
  codingAgentsUninstallHooks,
  codingAgentsBuiltinSkills,
  codingAgentsSkillPlaces,
] as const;
