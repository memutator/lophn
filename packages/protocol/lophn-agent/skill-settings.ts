import { z } from "zod";
import { withReadCommon } from "../base/envelope.ts";
import { idSchema } from "../base/ids.ts";
import { defineCommand, defineMemory, defineRead } from "../base/route.ts";
import { sha256Schema } from "../base/values.ts";
import { harnessIdSchema } from "../coding-agent/harness-id.ts";
import { declareSetting } from "../config/declaration.ts";
import { machineIdSchema } from "../machine/mod.ts";
import { machineRefSchema } from "../machine/requester.ts";
import { appIdSchema, slugSchema } from "../projects/values.ts";
import type { WorkspaceKind } from "./workspaces.ts";

// 끈 skill의 정확한 이름이다(전역 설정, project `extensions.json`, agent 정의의 `skills_off`가 같은 규칙을 쓴다).
// 지금 발견되지 않는 이름도 그대로 둔다: 그 skill이 다시 나타나도 끈 채다. 와일드카드·패턴은 이름 규칙이 거절한다.
export const skillNameSchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const SKILLS_OFF_MAX = 256;

// 배포 기록 하나: 앱(id)의 public skill 하나를 이 자리에 배포했다. 앱은 id로 가리킨다: 지운 앱의 기록이 같은 slug의 새 앱에 닿지 않게 한다(id는
// 다시 쓰지 않는다). `machine`이 있으면 다른 컴퓨터의 앱이고, skill 사본은 link로 받아 `<data>/remote-skills/`에 둔다. 명령과 화면은 slug와 컴퓨터 이름을
// 받고 보이고, 기록으로 옮기는 것은 가장자리의 일이다. 자리는 전역 설정, workspace `extensions.json`, agent 정의의 `deployed_skills`, (harness 자리는 아래 `harnessDeploymentSchema`다)이고
// 앞의 셋은 MCP·`skills_off`와 같다. 이 컴퓨터 앱의 skill 본문은 층에 복사하지 않는다: 앱의 active release bundle이 봉한 사본이고 기록은 그것을 가리킨다.
export const skillDeploymentSchema = z.strictObject({
  app: appIdSchema,
  skill: skillNameSchema,
  machine: machineIdSchema.optional(),
});
export type SkillDeployment = z.infer<typeof skillDeploymentSchema>;

// 다른 컴퓨터 앱의 public skill 사본 캐시 메타 파일(`<data>/remote-skills/<machine>/<app>/meta.json`).
export const REMOTE_SKILL_META_FILE = "meta.json";
export const remoteSkillMetaSchema = z.strictObject({
  machine: machineIdSchema,
  machine_name: z.string().min(1).max(64).optional(),
  app: appIdSchema,
  slug: slugSchema,
  release: idSchema("rel"),
  skills: z.array(z.string().min(1).max(64)),
  updated_at: z.string().min(1),
});
export type RemoteSkillMeta = z.infer<typeof remoteSkillMetaSchema>;
// coding agent(터미널의 harness)에게 배포한 skill의 설정 key다. 값은 `{source, harness, scope, account}` 목록이다(아래 `harnessDeploymentSchema`).
// 사본은 `lophn harness sync-skills`가 harness의 skill 폴더에 쓴다. 바꾸는 길은 Settings › Coding agents와 `lophn skill deploy --to harness:<id>`다.
export const CODING_DEPLOYED_SKILLS_SETTING_KEY =
  "coding-agent.deployed_skills";
export const DEPLOYED_SKILLS_MAX = 256;
export const deployedSkillsSchema = z
  .array(skillDeploymentSchema)
  .max(DEPLOYED_SKILLS_MAX)
  .refine(
    (entries) =>
      new Set(
        entries.map(
          (entry) => `${entry.machine ?? ""}/${entry.app}/${entry.skill}`,
        ),
      ).size === entries.length,
    { message: "duplicate deployed skill" },
  );

// coding agent에게 배포하는 skill의 출처다: 앱의 public skill(앱 id) 또는 lophn 내장 skill(`packages/core/agent-workspaces/skills/<이름>/`).
// 앱 skill은 앱 id로 가리킨다: 지운 앱의 기록이 같은 slug의 새 앱에 닿지 않게 한다.
const harnessSkillSourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("app"),
    app: appIdSchema,
    skill: skillNameSchema,
    // 다른 컴퓨터의 앱이면 그 컴퓨터의 id다. 사본은 `<data>/remote-skills/`의 읽기 전용 캐시에서 읽는다.
    machine: machineIdSchema.optional(),
  }),
  z.strictObject({ kind: z.literal("lophn"), skill: skillNameSchema }),
]);
export type HarnessSkillSource = z.infer<typeof harnessSkillSourceSchema>;

// scope는 harness 쪽 층이다: 사람 home의 user 자리거나, 한 project의 폴더들(등록 폴더마다, lophn worktree마다)이다. 받는 쪽 층
// (global|workspace|agent|harness)과 말이 겹치지 않게 layer가 아니라 scope라 부른다.
// account는 user scope에서만 뜻이 있다: `all`은 사람의 기본 폴더와 lophn 계정 폴더 모두, `default`는 기본 폴더만, 계정 id는 그 계정 폴더만이다.
const harnessScopeSchema = z.union([
  z.literal("user"),
  z.strictObject({ project: idSchema("prj") }),
]);
const harnessAccountRefSchema = z.union([
  z.literal("all"),
  z.literal("default"),
  idSchema("hac"),
]);

export const harnessDeploymentSchema = z.strictObject({
  source: harnessSkillSourceSchema,
  harness: harnessIdSchema,
  scope: harnessScopeSchema,
  account: harnessAccountRefSchema,
});
export type HarnessDeployment = z.infer<typeof harnessDeploymentSchema>;

export const HARNESS_DEPLOYED_SKILLS_MAX = 1024;
export const harnessDeployedSkillsSchema = z
  .array(harnessDeploymentSchema)
  .max(HARNESS_DEPLOYED_SKILLS_MAX)
  .refine(
    (entries) =>
      new Set(entries.map((entry) => JSON.stringify(entry))).size ===
      entries.length,
    { message: "duplicate harness deployment" },
  );

export const sameHarnessDeployment = (
  a: HarnessDeployment,
  b: HarnessDeployment,
): boolean => JSON.stringify(a) === JSON.stringify(b);

// hook을 처음 놓을 때 그 harness의 user scope·모든 계정에 넣는 lophn skill이다: 바닥(`lophn-agent-protocol`)과 team 정책.
export const INITIAL_HARNESS_SKILLS = [
  "lophn-agent-protocol",
  "lophn-team",
] as const;

export const initialHarnessDeployments = (
  harness: string,
): HarnessDeployment[] =>
  INITIAL_HARNESS_SKILLS.map((skill) => ({
    source: { kind: "lophn", skill },
    harness,
    scope: "user",
    account: "all",
  }));

// coding agent에게 배포한 skill(harness 자리). 바꾸는 길은 `lophn skill deploy --to harness:<id>`와 Settings다.
export const codingDeployedSkillsSetting = declareSetting({
  key: CODING_DEPLOYED_SKILLS_SETTING_KEY,
  type: harnessDeployedSkillsSchema,
  default: [],
  description:
    "Skills deployed to coding agents in the terminal: the source (an app skill or a lophn skill), the harness, the scope (user or one project) and the account. lophn copies each into the skill folder of the harness whose lophn hook is installed.",
  locked: true,
});

// skill의 층은 내장, 전역, project·app, workspace-data이고 공유 skill(shared)이 더해진다. 끄기는 전역, workspace(Home, project, 앱), agent 세 층에서 한다.
// 같은 이름은 마지막 층이 덮는다. project·app은 그 workspace 폴더의 `.lophn/skills`, workspace-data는 Home·project·앱 그릇 자리의 `skills/`(폴더 없는 project도 받는다),
// shared는 그 session에 닿는 배포 기록(전역, workspace, agent)이 가리킨 앱 skill이고 앱의 active release가 내놓은 public skill이다.
export const SKILL_SOURCES = [
  "builtin",
  "global",
  "project",
  "app",
  "workspace-data",
  "shared",
] as const;
const skillSourceSchema = z.enum(SKILL_SOURCES);
export type SkillSource = z.infer<typeof skillSourceSchema>;

// 내장 skill 선언이다. 모두 끌 수 없다. 설명은 SKILL.md frontmatter에 있다. `menu`는 사람이 `/`로 부르는 skill인지이고
// prompt 목록에는 닿지 않는다. `workspaces`는 lophn agent가 그 skill을 보는 workspace 종류이고, coding agent는 배포로 받으므로 닿지 않는다.
// `lophn-screens`, `lophn-apps`, `lophn-memory`는 lophn agent에게 이미 prompt(화면, 앱 command 규칙)와 native tool(앱 command, `agent.memory`)이 있어
// 어느 workspace에도 보이지 않고 배포로만 간다.
export const BUILTIN_SKILLS: readonly {
  name: string;
  workspaces: readonly WorkspaceKind[];
  can_disable: false;
  menu: boolean;
}[] = [
  {
    name: "new-app",
    workspaces: ["home"],
    can_disable: false,
    menu: true,
  },
  {
    name: "repair-app",
    workspaces: ["home"],
    can_disable: false,
    menu: true,
  },
  {
    name: "update",
    workspaces: ["home"],
    can_disable: false,
    menu: true,
  },
  {
    name: "connect-computers",
    workspaces: ["home"],
    can_disable: false,
    menu: false,
  },
  {
    name: "write-artifact",
    workspaces: ["project", "app"],
    can_disable: false,
    menu: false,
  },
  {
    name: "write-workflow",
    workspaces: ["project"],
    can_disable: false,
    menu: false,
  },
  {
    name: "design-app",
    workspaces: ["app"],
    can_disable: false,
    menu: false,
  },
  {
    name: "migrate-sdk",
    workspaces: ["home", "project", "app"],
    can_disable: false,
    menu: false,
  },
  {
    name: "publish-package",
    workspaces: ["app"],
    can_disable: false,
    menu: false,
  },
  {
    name: "write-plugin",
    workspaces: ["home"],
    can_disable: false,
    menu: true,
  },
  {
    name: "write-skill",
    workspaces: ["home", "project", "app"],
    can_disable: false,
    menu: true,
  },
  {
    name: "deploy-skill",
    workspaces: ["home", "project", "app"],
    can_disable: false,
    menu: true,
  },
  {
    name: "lophn-agent-protocol",
    workspaces: ["home", "project", "app"],
    can_disable: false,
    menu: false,
  },
  {
    name: "lophn-team",
    workspaces: ["home", "project", "app"],
    can_disable: false,
    menu: false,
  },
  {
    name: "lophn-workflow",
    workspaces: ["project"],
    can_disable: false,
    menu: false,
  },
  {
    name: "lophn-computers",
    workspaces: ["home", "project", "app"],
    can_disable: false,
    menu: false,
  },
  {
    name: "lophn-browser",
    workspaces: ["home", "project", "app"],
    can_disable: false,
    menu: false,
  },
  {
    name: "lophn-terminal",
    workspaces: ["home", "project"],
    can_disable: false,
    menu: false,
  },
  {
    name: "lophn-screens",
    workspaces: [],
    can_disable: false,
    menu: false,
  },
  {
    name: "lophn-apps",
    workspaces: [],
    can_disable: false,
    menu: false,
  },
  {
    name: "lophn-automation",
    workspaces: ["home", "project", "app"],
    can_disable: false,
    menu: false,
  },
  {
    name: "lophn-project",
    workspaces: ["home", "project"],
    can_disable: false,
    menu: false,
  },
  {
    name: "lophn-memory",
    workspaces: [],
    can_disable: false,
    menu: false,
  },
];

const skillEntrySchema = z.object({
  name: z.string().min(1).max(64),
  description: z.string().min(1).max(1024),
  source: skillSourceSchema,
  enabled: z.boolean(),
  can_disable: z.boolean(),
});
export type SkillEntry = z.infer<typeof skillEntrySchema>;

// agent 설정 화면이 보는 skill 목록이다. `workspace`를 주면 전역과 내장에 그 workspace(Home, project, 앱)의 층을 더하고 안 주면
// 전역만이다(Settings). 같은 이름은 마지막 층이 덮고 가려진 쪽은 목록에 두지 않는다. 끈 skill도 목록에 남고 enabled만 false다.
// can_disable이 false인 내장 skill은 끌 수 없다.
// 열쇠는 mcp-settings의 `workspaceKeySchema`와 같다. mcp-settings가 이 파일을 import해서 여기서는 다시 적는다.
const skillsReadInputSchema = z.strictObject({
  workspace: z
    .union([z.literal("home"), idSchema("prj"), idSchema("app")])
    .optional(),
});

export const skillsRead = defineRead({
  resource: "skills",
  method: "read",
  name: "ReadSkills",
  input: skillsReadInputSchema,
  output: withReadCommon(
    z.object({
      skills: z.array(skillEntrySchema),
      skills_off: z.array(z.string()),
    }),
  ),
  reads: ["settings", "extension_settings"],
  actors: ["user", "machine"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "unavailable",
  ],
});

export const SKILL_DOCUMENT_MAX_BYTES = 24 * 1024;

export const skillDocumentFileSchema = z
  .string()
  .regex(/^(?![.])[^/\\:\p{Cc}]+[.]md$/u);

const skillDocumentInput = {
  ...skillsReadInputSchema.shape,
  name: skillNameSchema,
  source: skillSourceSchema,
  file: skillDocumentFileSchema,
};

const skillDocumentErrors = [
  "invalid_input",
  "unauthorized",
  "forbidden",
  "not_found",
  "unavailable",
] as const;

export const skillDocumentRead = defineRead({
  resource: "skills",
  method: "document",
  name: "ReadSkillDocument",
  input: z.strictObject(skillDocumentInput),
  output: withReadCommon(
    z.object({
      text: z.string(),
      files: z.array(z.string()),
      revision: sha256Schema.nullable(),
    }),
  ),
  actors: ["user"],
  errors: [...skillDocumentErrors],
});

export const skillDocumentSave = defineCommand({
  resource: "skills",
  method: "save_document",
  name: "SaveSkillDocument",
  input: z.strictObject({
    ...skillDocumentInput,
    text: z.string().max(SKILL_DOCUMENT_MAX_BYTES),
  }),
  compare: z.strictObject({ revision: sha256Schema }),
  output: z.object({ revision: sha256Schema }),
  changes: ["extension_settings"],
  actors: ["user"],
  errors: [...skillDocumentErrors, "conflict"],
});

const skillListEntrySchema = skillEntrySchema.extend({
  path: z.string().min(1),
});
export type SkillListEntry = z.infer<typeof skillListEntrySchema>;

const skillSkippedSchema = z.object({
  path: z.string().min(1),
  reason: z.string().min(1),
});
export type SkillSkippedEntry = z.infer<typeof skillSkippedSchema>;

// `lophn skill list`가 부르는 읽기 전용 route다. session workspace(사람 자격이면 --project/--app 또는 Home)에서
// 보이는 skill(경로 포함)과 발견에서 빠진 skipped 목록을 함께 돌려준다.
export const skillsList = defineMemory({
  resource: "skills",
  method: "list",
  name: "ListSkills",
  input: z.strictObject({
    project: z.string().min(1).optional(),
    app: z.string().min(1).optional(),
  }),
  output: z.object({
    skills: z.array(skillListEntrySchema),
    skipped: z.array(skillSkippedSchema),
  }),
  actors: ["user", "agent"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "unavailable",
  ],
});

export const SKILL_CHECK_ERROR_CODES = [
  "missing_manifest",
  "symlink_forbidden",
  "size_exceeded",
  "invalid_frontmatter",
  "name_dir_mismatch",
  "builtin_name_collision",
  "empty_body",
  "angle_brackets_in_description",
  "unfinished_todo",
  "unclosed_code_fence",
  "missing_companion",
] as const;
export type SkillCheckErrorCode = (typeof SKILL_CHECK_ERROR_CODES)[number];

export const SKILL_CHECK_WARNING_CODES = [
  "description_long",
  "body_long",
  "nested_subdirs_ignored",
  "auxiliary_file",
  "non_md_companion",
  "shadows_existing",
] as const;
export type SkillCheckWarningCode = (typeof SKILL_CHECK_WARNING_CODES)[number];

const skillCheckIssueSchema = z.object({
  code: z.string().min(1),
  file: z.string().min(1),
  message: z.string().min(1),
});
export type SkillCheckIssue = z.infer<typeof skillCheckIssueSchema>;

const skillCheckResultSchema = z.object({
  ok: z.boolean(),
  name: z.string().nullable(),
  bytes: z.object({
    manifest: z.number().int().nonnegative(),
    companions: z.record(z.string(), z.number().int().nonnegative()),
  }),
  errors: z.array(skillCheckIssueSchema),
  warnings: z.array(skillCheckIssueSchema),
});
export type SkillCheckResult = z.infer<typeof skillCheckResultSchema>;

// `lophn skill check <path>`가 부르는 읽기 전용 검사 route다. agent 자격은 그 session의 읽기 범위 안 폴더만 검사한다.
export const skillsCheck = defineMemory({
  resource: "skills",
  method: "check",
  name: "CheckSkill",
  input: z.strictObject({
    path: z.string().min(1),
    project: z.string().min(1).optional(),
    app: z.string().min(1).optional(),
  }),
  output: skillCheckResultSchema,
  actors: ["user", "agent"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "unavailable",
  ],
});

// `lophn skill deploy|undeploy|deployments`. 배포는 앱의 public skill 하나(앱 slug 대신 `lophn`이면 lophn 내장 skill 하나)를 자리 하나에 기록하는 일이다.
// `to`는 `global`, `workspace`(부른 session의 workspace), `workspace:<project 이름·id, 앱 slug·id, home>`, `agent:<handle>`,
// `harness:<id>[@<scope>][#<account>]`이다(scope는 `user`(기본) 또는 `project:<이름·id>`, account는 `all`(기본)·`default`·계정 id).
// `on`을 주면 다른 컴퓨터의 앱을 이 컴퓨터의 자리에 배포한다(`--to harness:...`와 같이 쓸 수 있다). lophn 내장 skill은 harness 자리만 받고 `on`과 같이 못 쓴다.
// 사람은 모두 하고, agent는 자기 앱 workspace의 이 컴퓨터 앱 skill과 Home lophn이면 묻지 않고 한다(harness 자리는 늘 묻는다).
// 그 밖의 agent는 사람에게 묻고(`tool_call`이 그 카드를 연다) 사람이 없는 실행은 거절한다.
const deployTargetInput = {
  app: slugSchema, // 앱 slug이거나 lophn 내장 skill을 가리키는 `lophn`(예약 slug)이다.
  skill: skillNameSchema,
  to: z.string().min(1).max(200),
  on: machineRefSchema.optional(),
  tool_call: idSchema("tcl").optional(),
};
const deployErrors = [
  "invalid_input",
  "unauthorized",
  "forbidden",
  "not_found",
  "unavailable",
] as const;

export const skillsDeploy = defineMemory({
  resource: "skills",
  method: "deploy",
  name: "DeploySkill",
  input: z.strictObject(deployTargetInput),
  output: z.object({ deployed: z.boolean() }),
  actors: ["user", "agent"],
  errors: [...deployErrors],
});

export const skillsUndeploy = defineMemory({
  resource: "skills",
  method: "undeploy",
  name: "UndeploySkill",
  input: z.strictObject(deployTargetInput),
  output: z.object({ removed: z.boolean() }),
  actors: ["user", "agent"],
  errors: [...deployErrors],
});

const deploymentRowSchema = z.object({
  // 앱 slug다. 앱이 이미 없으면 기록의 id이고, lophn 내장 skill이면 `lophn`이다.
  app: z.string().min(1),
  skill: skillNameSchema,
  // 다른 컴퓨터의 앱이면 그 컴퓨터의 이름(명단에 없으면 id)과 id다. 이 컴퓨터의 앱이면 없다.
  machine: z.string().min(1).optional(),
  machine_id: machineIdSchema.optional(),
  layer: z.enum(["global", "harness", "workspace", "agent"]),
  // workspace 층이면 그 workspace의 이름이고(project 이름, 앱 slug, `home`), agent 층이면 handle이다. harness 층이면 `<harness>@<scope>#<account>`다. 전역은 없다.
  at: z.string().nullable(),
  // 그 앱이 지금 그 skill을 내놓아 받는 쪽에 닿는가: 앱의 active release가 public으로 내놓고 앱이 보관되지 않았다. 아니면 받는 쪽은 말없이 뺀다.
  // 보관한 앱이 아니면 "앱이 더는 내놓지 않는 기록"이다. 거두거나 바꿀 수 있다.
  provided: z.boolean(),
  // 그 앱이 보관돼 있다. 기록은 그대로이고 앱을 되살리면 다시 닿는다.
  archived: z.boolean(),
});
export type SkillDeploymentRow = z.infer<typeof deploymentRowSchema>;

export const skillsDeployments = defineMemory({
  resource: "skills",
  method: "deployments",
  name: "ListSkillDeployments",
  input: z.strictObject({
    app: slugSchema.optional(),
    on: machineRefSchema.optional(),
  }),
  output: z.object({
    deployments: z.array(deploymentRowSchema),
    // 자기 앱을 물은 앱 session에게: 다른 자리 중 그 skill을 받는 곳의 수(이름은 없다).
    others: z.number().int().nonnegative(),
    // 읽지 못해 이 목록에 없을 수 있는 자리의 수.
    unreadable: z.number().int().nonnegative(),
  }),
  actors: ["user", "agent"],
  errors: [...deployErrors],
});
