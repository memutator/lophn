import { z } from "zod";
import type {
  AppPluginContribution,
  TraySize,
} from "../apps/declaration/types.ts";
import { jsonObjectSchema } from "../base/json-values.ts";
import type { HarnessAdapter } from "../coding-agent/harness-adapter.ts";
import { isChordText } from "../shell/keybindings.ts";
import {
  HOOK_ON_ERROR_DEFAULT,
  HOOK_ORDER_DEFAULT,
  HOOK_ORDER_MAX,
  HOOK_TIMEOUT_MS_DEFAULT,
  HOOK_TIMEOUT_MS_MAX,
  HOOK_TIMEOUT_MS_MIN,
  hookPointSchema,
} from "./hooks.ts";
import {
  contributionIdSchema,
  exportNameSchema,
  pluginIdSchema,
} from "./ids.ts";
import { pluginSettingValueSchema } from "./settings.ts";
import {
  conversationSlotSchema,
  pluginIconSchema,
  profilePlacementChoiceSchema,
  profilePlacementSchema,
  SLOTS,
  trayPositionSchema,
} from "./slots.ts";
import { valuePlaceSchema } from "./values.ts";

export {
  CONTRIBUTION_ID,
  type ContributionId,
  contributionIdSchema,
  EXPORT_NAME,
  type ExportName,
  exportNameSchema,
  PLUGIN_ID,
  type PluginId,
  pluginIdSchema,
} from "./ids.ts";

// plugin 선언. 주인이 둘이다.
// - 기계가 가진 plugin: 폴더 하나다. `<data root>/plugins/<id>/plugin.json`(선언), 선택 `ui` 입구, 선택 `backend` 입구, 그 밖 file.
// - 앱이 가진 plugin: 앱 선언 안의 칸(`appPluginSectionSchema`)이다. id와 판은 앱과 선언 판이 대신하고 ui·backend 칸이 없다.
// 선언은 JSON이다: 믿기 전에도 code를 돌리지 않고 읽어야 한다. 기여는 모두 `contributes` 한 목록에 `kind`로 둔다:
// 실패 한 줄이 기여 id 하나로 가리킨다.

// 계약 판은 하나다. plugin이 적는 판도, 옮기는 메모의 줄(`migrate-sdk`의 `plugin-<x.y.z>.md`)도 이 하나다.
export const PLUGIN_CONTRACT_VERSION = "4.7.0";

const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

function semver(text: string): [number, number, number] | null {
  const m = SEMVER.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// MAJOR가 3 이상이고 current보다 높지 않으면 true다(4.0.0의 harness terminal.skills 변경 외에는 하위 호환되며, 깨진 선언은 schema 검사에서 걸러진다). 읽지 못하는 판은 false다.
export function contractCompatible(declared: string, current: string): boolean {
  const d = semver(declared);
  const c = semver(current);
  if (!d || !c || d[0] < 3 || d[0] > c[0]) return false;
  if (d[0] < c[0]) return true;
  return d[1] < c[1] || (d[1] === c[1] && d[2] <= c[2]);
}

// 폴더 안 상대 경로다. 절대 경로와 `..` 마디를 거절한다.
function folderPath(extensions: readonly string[]) {
  return z
    .string()
    .min(1)
    .max(200)
    .refine(
      (path) =>
        !path.startsWith("/") &&
        !/^[A-Za-z]:/.test(path) &&
        !path.includes("\\") &&
        path
          .split("/")
          .every((part) => part !== "" && part !== "." && part !== ".."),
      { message: "must be a relative path inside the plugin folder" },
    )
    .refine((path) => extensions.some((ext) => path.endsWith(ext)), {
      message: `extension must be one of ${extensions.join(" ")}`,
    });
}

const titleSchema = z.string().min(1).max(80);

const machineBodySchema = z.strictObject({ component: exportNameSchema });
const appBodySchema = z.strictObject({
  app_screen: z.strictObject({ args: jsonObjectSchema.optional() }),
});

const workspacesSchema = z
  .array(z.enum(["project", "home", "app"]))
  .min(1)
  .max(3);

const commandCommon = {
  id: contributionIdSchema,
  title: titleSchema,
  key: z
    .strictObject({
      other: z.string().min(1),
      mac: z.string().min(1).optional(),
    })
    .optional(),
  context: z.string().min(1).optional(),
  where: z
    .array(z.enum(["window", "session_row"]))
    .min(1)
    .default(["window"]),
};

const fileMatchSchema = z.strictObject({
  // 점 없이 소문자.
  extensions: z.array(z.string().regex(/^[a-z0-9][a-z0-9_+-]*$/)).optional(),
  names: z.array(z.string().min(1)).optional(),
});

const sideSchema = z.union([
  z.number().positive(),
  z.strictObject({
    min: z.number().positive().optional(),
    max: z.number().positive().optional(),
  }),
]);
const traySizeSchema = z.strictObject({
  width: sideSchema.optional(),
  height: sideSchema.optional(),
});
// 앱 선언의 `TraySize`와 갈리면 tsc가 실패한다.
type AssertTraySize<T extends TraySize> = T;
export type PluginTraySize = AssertTraySize<z.output<typeof traySizeSchema>>;

// `HarnessAdapter`에서 `id`·`label`을 뺀 칸이다(`label`은 기여에 있다). 이름과 뜻이 같다.
const HOOK_SIGNAL_TYPES = [
  "SessionStarted",
  "TurnStarted",
  "TurnEnded",
  "PermissionRequested",
  "PermissionResolved",
  "SessionEnded",
  "SessionNamed",
  "ChildStarted",
  "ChildEnded",
] as const;

const harnessHookSchema = z.discriminatedUnion("format", [
  z.strictObject({
    format: z.literal("json"),
    path: z.string(),
    shape: z.enum(["nested", "flat", "copilot", "kiro", "named"]),
    timeout: z.number().optional(),
    matchers: z.record(z.string(), z.string()).optional(),
  }),
  z.strictObject({ format: z.literal("jsonc"), path: z.string() }),
  z.strictObject({
    format: z.literal("toml_block"),
    path: z.string(),
    timeout: z.number(),
    matchers: z.record(z.string(), z.string()).optional(),
  }),
  z.strictObject({
    format: z.literal("managed_json"),
    path: z.string(),
    settings: z.string(),
    timeout: z.number(),
  }),
  z.strictObject({
    format: z.literal("yaml_hooks"),
    path: z.string(),
    allowlist: z.string(),
    timeout: z.number(),
  }),
  z.strictObject({ format: z.literal("script_dir"), path: z.string() }),
  z.strictObject({ format: z.literal("plugin_file"), path: z.string() }),
]);

export const harnessTerminalSchema = z.strictObject({
  commands: z.array(z.string().min(1)).min(1),
  process: z.strictObject({
    names: z.array(z.string()).optional(),
    versioned: z.array(z.string()).optional(),
    packages: z.array(z.string()).optional(),
    code: z.string().optional(),
  }),
  version_probe: z.strictObject({ argv: z.array(z.string()) }).nullable(),
  interrupt_keys: z.array(z.enum(["escape", "ctrl-c"])),
  skills: z
    .strictObject({
      user: z.string().min(1),
      project: z.string().min(1).nullable(),
      account_home: z
        .string()
        .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
        .nullable(),
    })
    .nullable(),
  hook: harnessHookSchema.nullable(),
  events: z.record(z.string(), z.enum(HOOK_SIGNAL_TYPES)),
  stdout: z.record(z.string(), z.string()),
  session: z.strictObject({
    id: z.array(z.string()),
    name: z.array(z.string()),
    resume: z.array(z.string()).nullable(),
    prompt: z.array(z.string()).optional(),
  }),
});
// `HarnessAdapter`와 갈리면 tsc가 실패한다.
type AssertHarnessTerminal<T extends Omit<HarnessAdapter, "id" | "label">> = T;
export type HarnessTerminal = AssertHarnessTerminal<
  z.output<typeof harnessTerminalSchema>
>;

// `adapter: true`와 `acp.dialect: true`는 그 adapter와 방언이 backend process의 code라 backend가 있어야 한다(`checkDeclaration`).
// `acp.dialect: false`는 backend 없이 선다(core가 표준 ACP로 띄운다). 주고받는 메시지는 `harness.ts`다.
const harnessGuiSchema = z
  .union([
    z.strictObject({
      acp: z.strictObject({
        command: z.array(z.string().min(1)).min(1),
        dialect: z.boolean(),
      }),
    }),
    z.strictObject({ adapter: z.literal(true) }),
  ])
  .nullable();

const settingContribution = z.strictObject({
  kind: z.literal("setting"),
  // 값의 key다.
  id: contributionIdSchema,
  title: titleSchema,
  description: z.string().max(400).optional(),
  type: z.enum(["text", "number", "boolean", "choice"]),
  default: pluginSettingValueSchema,
  choices: z
    .array(z.strictObject({ value: z.string(), title: titleSchema }))
    .optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});

// 기계가 가진 plugin의 기여.
export const contributionSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("sidebar_panel"),
    id: contributionIdSchema,
    title: titleSchema,
    icon: pluginIconSchema.optional(),
    workspaces: workspacesSchema,
    body: machineBodySchema,
  }),
  // 탭 kind 이름은 `plugin.<plugin>.<id>`다.
  z.strictObject({
    kind: z.literal("tab_kind"),
    id: contributionIdSchema,
    title: titleSchema,
    icon: pluginIconSchema.optional(),
    body: machineBodySchema,
  }),
  // command id는 `plugin.<plugin>.<id>`다.
  z.strictObject({
    kind: z.literal("command"),
    ...commandCommon,
    run: z.strictObject({ ui: exportNameSchema }),
  }),
  z.strictObject({
    kind: z.literal("file_viewer"),
    id: contributionIdSchema,
    title: titleSchema,
    match: fileMatchSchema,
    body: machineBodySchema,
  }),
  z.strictObject({
    kind: z.literal("sidebar_view"),
    id: contributionIdSchema,
    title: titleSchema,
    view: exportNameSchema,
  }),
  // 값과 action은 backend가 맡는다.
  z.strictObject({
    kind: z.literal("value"),
    id: contributionIdSchema,
    place: valuePlaceSchema,
    title: titleSchema,
  }),
  z.strictObject({
    kind: z.literal("component"),
    id: contributionIdSchema,
    slot: conversationSlotSchema,
    title: titleSchema.optional(),
    export: exportNameSchema,
    // keyed slot.
    key: z.string().min(1).optional(),
    profile_placement: profilePlacementSchema.optional(),
    // chain slot.
    when: z
      .strictObject({ role: z.array(z.enum(["user", "agent"])).optional() })
      .optional(),
    priority: z.number().int().min(1).max(1000).default(100),
  }),
  // `lophn` event 이름이다. 목록은 계획 `lophn-events`다.
  z.strictObject({
    kind: z.literal("subscription"),
    id: contributionIdSchema,
    event: z.string().min(1),
  }),
  z.strictObject({
    kind: z.literal("hook"),
    id: contributionIdSchema,
    point: hookPointSchema,
    timeout_ms: z
      .number()
      .int()
      .min(HOOK_TIMEOUT_MS_MIN)
      .max(HOOK_TIMEOUT_MS_MAX)
      .default(HOOK_TIMEOUT_MS_DEFAULT),
    on_error: z.enum(["pass", "deny"]).default(HOOK_ON_ERROR_DEFAULT),
    order: z
      .number()
      .int()
      .min(0)
      .max(HOOK_ORDER_MAX)
      .default(HOOK_ORDER_DEFAULT),
  }),
  // icon은 plugin 폴더 안 svg다. 창은 `<img>`로만 그린다(DOM에 글로 펼치지 않는다).
  z.strictObject({
    kind: z.literal("harness"),
    id: contributionIdSchema,
    label: titleSchema,
    icon: folderPath([".svg"]).optional(),
    terminal: harnessTerminalSchema,
    gui: harnessGuiSchema,
    runtime: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("attachment_source"),
    id: contributionIdSchema,
    title: titleSchema,
    icon: pluginIconSchema.optional(),
    // 찾는 칸의 안내 글.
    hint: z.string().min(1).max(80).optional(),
  }),
  z.strictObject({
    kind: z.literal("tray"),
    id: contributionIdSchema,
    title: titleSchema,
    position: trayPositionSchema,
    body: machineBodySchema,
  }),
  settingContribution,
]);
export type Contribution = z.output<typeof contributionSchema>;

// 앱이 가진 plugin의 기여. 쓸 수 있는 종류가 줄고 `Body`는 `app_screen`뿐이다.
export const appContributionSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("sidebar_panel"),
    id: contributionIdSchema,
    title: titleSchema,
    icon: pluginIconSchema.optional(),
    workspaces: workspacesSchema,
    body: appBodySchema,
  }),
  // command id는 `app.<app>.<id>`다. `app_page`는 앱 page가 key를 받는 것이고(지금 `keys`), `app_command`는 앱 command를 부른다.
  z.strictObject({
    kind: z.literal("command"),
    ...commandCommon,
    run: z.union([
      z.strictObject({ app_page: z.literal(true) }),
      z.strictObject({ app_command: z.string().min(1) }),
    ]),
  }),
  // file 경로를 인자 `path`로 받는다.
  z.strictObject({
    kind: z.literal("file_viewer"),
    id: contributionIdSchema,
    title: titleSchema,
    match: fileMatchSchema,
    body: appBodySchema,
  }),
  // 값은 앱이 내고 action은 `on_action`의 앱 command로 간다(입력 `{target, action}`).
  z.strictObject({
    kind: z.literal("value"),
    id: contributionIdSchema,
    place: valuePlaceSchema,
    title: titleSchema,
    on_action: z.strictObject({ app_command: z.string().min(1) }).optional(),
  }),
  z.strictObject({
    kind: z.literal("attachment_source"),
    id: contributionIdSchema,
    title: titleSchema,
    icon: pluginIconSchema.optional(),
    hint: z.string().min(1).max(80).optional(),
    search: z.strictObject({ app_command: z.string().min(1) }),
    resolve: z.strictObject({ app_command: z.string().min(1) }),
  }),
  z.strictObject({
    kind: z.literal("tray"),
    id: contributionIdSchema,
    title: titleSchema,
    position: trayPositionSchema.optional(),
    app_screen: z.strictObject({
      args: jsonObjectSchema.optional(),
      size: traySizeSchema.optional(),
    }),
  }),
]);
type AssertAppContribution<
  Input extends AppPluginContribution,
  _Declaration extends Input,
  Output,
> = Output;
export type AppContribution = AssertAppContribution<
  z.input<typeof appContributionSchema>,
  AppPluginContribution,
  z.output<typeof appContributionSchema>
>;

export const pluginDeclarationSchema = z.strictObject({
  id: pluginIdSchema,
  name: titleSchema,
  description: z.string().max(400).optional(),
  // 이 plugin이 쓴 계약 판.
  contract: z.string().regex(SEMVER),
  // shell 창에서 도는 ESM 입구.
  ui: folderPath([".ts", ".tsx", ".js", ".mjs"]).optional(),
  // core가 띄우는 자식 process 입구.
  backend: folderPath([".ts", ".js", ".mjs"]).optional(),
  contributes: z.array(contributionSchema).min(1).max(200),
});
export type PluginDeclaration = z.output<typeof pluginDeclarationSchema>;

export const appPluginSectionSchema = z.strictObject({
  contributes: z.array(appContributionSchema).min(1).max(200),
});
export type AppPluginSection = z.output<typeof appPluginSectionSchema>;

export type DeclarationIssue = { path: string; message: string };

// schema를 읽은 뒤 id 겹침과 backend·ui, match, slot 규칙을 검사한다.
export function checkDeclaration(decl: unknown): DeclarationIssue[] {
  const parsed = pluginDeclarationSchema.safeParse(decl);
  if (!parsed.success) {
    return parsed.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
  }
  const issues: DeclarationIssue[] = [];
  const { ui, backend, contributes } = parsed.data;
  const seen = new Set<string>();
  contributes.forEach((contribution, index) => {
    const at = `contributes.${index}`;
    if (seen.has(contribution.id)) {
      issues.push({ path: `${at}.id`, message: "duplicate contribution id" });
    }
    seen.add(contribution.id);
    const needsBackend =
      contribution.kind === "value" ||
      contribution.kind === "subscription" ||
      contribution.kind === "hook" ||
      contribution.kind === "attachment_source";
    if (needsBackend && backend === undefined) {
      issues.push({
        path: at,
        message: `${contribution.kind} needs backend`,
      });
    }
    if (
      contribution.kind === "harness" &&
      contribution.gui !== null &&
      ("adapter" in contribution.gui || contribution.gui.acp.dialect) &&
      backend === undefined
    ) {
      issues.push({
        path: at,
        message: `${contribution.kind} needs backend`,
      });
    }
    const needsUi =
      contribution.kind === "component" ||
      contribution.kind === "sidebar_view" ||
      (contribution.kind === "command" && "ui" in contribution.run) ||
      ("body" in contribution && "component" in contribution.body);
    if (needsUi && ui === undefined) {
      issues.push({ path: at, message: `${contribution.kind} needs ui` });
    }
    if (
      contribution.kind === "file_viewer" &&
      (contribution.match.extensions?.length ?? 0) +
        (contribution.match.names?.length ?? 0) ===
        0
    ) {
      issues.push({ path: `${at}.match`, message: "match is empty" });
    }
    if (contribution.kind === "command" && contribution.key !== undefined) {
      for (const platform of ["other", "mac"] as const) {
        const chord = contribution.key[platform];
        if (chord !== undefined && !isChordText(chord)) {
          issues.push({
            path: `${at}.key.${platform}`,
            message: `"${chord}" is not a key chord (like Ctrl+Alt+KeyH)`,
          });
        }
      }
    }
    if (contribution.kind === "component") {
      const form = SLOTS[contribution.slot].form;
      if (contribution.key !== undefined && form !== "keyed") {
        issues.push({
          path: `${at}.key`,
          message: `${contribution.slot} is not a keyed slot`,
        });
      }
      if (contribution.when !== undefined && form !== "chain") {
        issues.push({
          path: `${at}.when`,
          message: `${contribution.slot} is not a chain slot`,
        });
      }
      const placement = contribution.profile_placement;
      if (placement === undefined) return;
      const path = `${at}.profile_placement`;
      if (contribution.slot !== "conversation.agent_profile") {
        issues.push({
          path,
          message: "profile_placement needs conversation.agent_profile",
        });
      } else if (typeof placement === "object") {
        const setting = contributes.find(
          (candidate) => candidate.id === placement.setting,
        );
        if (
          setting?.kind !== "setting" ||
          setting.type !== "choice" ||
          setting.choices === undefined ||
          !setting.choices.some(({ value }) => value === setting.default) ||
          !setting.choices.every(
            ({ value }) =>
              profilePlacementChoiceSchema.safeParse(value).success,
          )
        ) {
          issues.push({
            path,
            message:
              "profile placement needs a choice setting using header or left",
          });
        }
      }
    }
  });
  return issues;
}
