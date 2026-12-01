import { z } from "zod";
import { jsonObjectSchema } from "../base/json-values.ts";
import { defineMemory, defineRead } from "../base/route.ts";
import { atSchema, sha256Schema } from "../base/values.ts";
import { appIdSchema } from "../projects/values.ts";
import { ATTACHMENT_ITEMS_MAX, attachmentItemSchema } from "./attachments.ts";
import { appContributionSchema, contributionSchema } from "./declaration.ts";
import {
  failureCodeSchema,
  failureInputSchema,
  failureKindSchema,
  logInputSchema,
  pluginFailureSchema,
  pluginLogLineSchema,
} from "./failures.ts";
import { HOOK_INPUT, HOOK_OUTPUT } from "./hooks.ts";
import {
  contributionIdSchema,
  pluginEntryIdSchema,
  pluginIdSchema,
} from "./ids.ts";
import { pluginSettingValuesSchema } from "./settings.ts";
import { SLOT_FORMS, slotNameSchema } from "./slots.ts";
import {
  pluginActionInputSchema,
  pluginSetValueInputSchema,
  pluginValueSchema,
  valuePlaceSchema,
} from "./values.ts";

// resource `plugins`. 기계가 가진 plugin과 앱이 가진 plugin을 같은 목록으로 읽는다.
// handler는 core의 `plugin-body`가 단다(`plugins/hook`은 `plugin-hook-points`). 달기 전에는 부르면 core가 모른다고 답한다.
// 기기(연결된 컴퓨터)와 창과 shell main은 모두 actor `user`다. 사람만의 route를 기기가 부르는 것은 handler가 거절한다(`forbidden`).

export const PLUGIN_CLI_COMMANDS = [
  "list",
  "status",
  "trust",
  "untrust",
  "delete",
  "enable",
  "disable",
  "reload",
  "failures",
  "logs",
  "slots",
] as const;

export const issueSchema = z.strictObject({
  path: z.string(),
  message: z.string(),
});
export type Issue = z.infer<typeof issueSchema>;

// 싣는 규칙: plugin은 `enabled`이고 `state`가 `on`일 때만 무엇이든 싣는다(ui 묶음, backend, 값, hook, 구독).
// `enabled: false`면 믿음이나 검사와 상관없이 아무것도 싣지 않고 `state`는 `off`다(`off`가 `untrusted`·`changed`·`invalid`보다 앞선다).
// `enabled`는 따로 실어 Settings가 `state`에서 켜짐을 짐작하지 않게 한다.
export const pluginEntrySchema = z.strictObject({
  id: pluginEntryIdSchema,
  owner: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("machine") }),
    z.strictObject({
      kind: z.literal("app"),
      app: z.string().min(1),
      release: z.string().min(1),
    }),
  ]),
  name: z.string(),
  description: z.string().nullable(),
  contract: z.string().nullable(),
  // `plugins.off`에 없다.
  enabled: z.boolean(),
  bundled: z.boolean().optional(),
  state: z.enum(["on", "off", "untrusted", "changed", "invalid"]),
  sha256: sha256Schema.nullable(),
  trusted_sha256: sha256Schema.nullable(),
  // on이고 ui가 있을 때만이다.
  ui: z.strictObject({ url: z.string() }).nullable(),
  // 검사를 지난 것이다.
  contributes: z.array(z.union([contributionSchema, appContributionSchema])),
  settings: pluginSettingValuesSchema,
  // 사람에게 보이는 한 줄이다.
  problem: z
    .strictObject({
      kind: failureKindSchema,
      code: failureCodeSchema,
      message: z.string(),
      at: atSchema,
    })
    .nullable(),
});
export type PluginEntry = z.infer<typeof pluginEntrySchema>;

const stateInSchema = z.enum(["on", "fallback", "off"]);
const liveSchema = z.strictObject({
  plugin: pluginIdSchema,
  contribution: z.string(),
  state: stateInSchema,
});

const userAgent = ["user", "agent"] as const;
const LIMIT_MAX = 1000;
const limitSchema = z.number().int().min(1).max(LIMIT_MAX);

export const pluginsList = defineRead({
  resource: "plugins",
  method: "list",
  name: "plugins.list",
  input: z.strictObject({}),
  output: z.object({ plugins: z.array(pluginEntrySchema) }),
  reads: ["plugins"],
  actors: userAgent,
  errors: ["invalid_input"],
});

export const pluginsStatus = defineRead({
  resource: "plugins",
  method: "status",
  name: "plugins.status",
  input: z.strictObject({ plugin: pluginEntryIdSchema }),
  output: pluginEntrySchema.extend({
    contributions: z.array(
      z.strictObject({
        id: contributionIdSchema,
        kind: z.string(),
        state: stateInSchema,
      }),
    ),
    backend: z.enum(["none", "running", "restarting", "failed"]),
    recent: z.array(pluginFailureSchema),
  }),
  reads: ["plugins"],
  actors: userAgent,
  errors: ["invalid_input", "not_found"],
});

// 믿음은 지금 hash를 사람이 승인한 것이다. 지금 hash와 다르면 `conflict`다.
export const pluginsTrust = defineMemory({
  resource: "plugins",
  method: "trust",
  name: "plugins.trust",
  input: z.strictObject({ plugin: pluginEntryIdSchema, sha256: sha256Schema }),
  output: z.object({ trusted: z.literal(true) }),
  changes: ["plugins"],
  actors: ["user"],
  errors: [
    "invalid_input",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
  ],
});

export const pluginsUntrust = defineMemory({
  resource: "plugins",
  method: "untrust",
  name: "plugins.untrust",
  input: z.strictObject({ plugin: pluginEntryIdSchema }),
  output: z.object({ trusted: z.literal(false) }),
  changes: ["plugins"],
  actors: ["user"],
  errors: ["invalid_input", "forbidden", "not_found", "unavailable"],
});

export const pluginsDelete = defineMemory({
  resource: "plugins",
  method: "delete",
  name: "plugins.delete",
  input: z.strictObject({ plugin: pluginEntryIdSchema }),
  output: z.object({ deleted: z.literal(true) }),
  changes: ["plugins"],
  actors: ["user"],
  errors: ["invalid_input", "forbidden", "not_found", "unavailable"],
});

// `"*"`는 기계가 가진 plugin 전부다. 결과는 바꾼 뒤의 `plugins.off`다.
export const pluginsSetEnabled = defineMemory({
  resource: "plugins",
  method: "set_enabled",
  name: "plugins.set_enabled",
  input: z.strictObject({
    plugin: z.union([pluginEntryIdSchema, z.literal("*")]),
    enabled: z.boolean(),
  }),
  output: z.object({ plugins: z.array(pluginIdSchema) }),
  changes: ["plugins"],
  actors: userAgent,
  errors: ["invalid_input", "not_found", "unavailable"],
});

export const pluginsReload = defineMemory({
  resource: "plugins",
  method: "reload",
  name: "plugins.reload",
  input: z.strictObject({ plugin: pluginEntryIdSchema }),
  output: z.object({
    check: z.array(issueSchema),
    bundle: z.union([z.enum(["ok", "none"]), pluginFailureSchema]),
    backend: z.union([z.enum(["started", "none"]), pluginFailureSchema]),
    render: z
      .strictObject({
        windows: z.number().int().min(0),
        failures: z.array(pluginFailureSchema),
      })
      .nullable(),
  }),
  changes: ["plugins"],
  actors: userAgent,
  errors: ["invalid_input", "not_found"],
});

export const pluginsFailures = defineRead({
  resource: "plugins",
  method: "failures",
  name: "plugins.failures",
  input: z.strictObject({
    plugin: pluginIdSchema.optional(),
    since: atSchema.optional(),
    limit: limitSchema.optional(),
  }),
  output: z.object({
    failures: z.array(pluginFailureSchema),
    truncated: z.boolean(),
  }),
  reads: ["plugins"],
  actors: userAgent,
  errors: ["invalid_input", "not_found"],
});

export const pluginsLogs = defineRead({
  resource: "plugins",
  method: "logs",
  name: "plugins.logs",
  input: z.strictObject({
    plugin: pluginIdSchema,
    source: z.enum(["ui", "backend"]).optional(),
    since: atSchema.optional(),
    limit: limitSchema.optional(),
  }),
  output: z.object({
    lines: z.array(pluginLogLineSchema),
    truncated: z.boolean(),
  }),
  reads: ["plugins"],
  actors: userAgent,
  errors: ["invalid_input", "not_found"],
});

// agent가 plugin을 만들 때 읽는다: 어느 slot이 있고 무엇을 받는지(`props`는 JSON Schema).
export const pluginsSlots = defineRead({
  resource: "plugins",
  method: "slots",
  name: "plugins.slots",
  input: z.strictObject({}),
  output: z.object({
    slots: z.array(
      z.strictObject({
        name: slotNameSchema,
        form: z.enum(SLOT_FORMS),
        place: z.enum(["add", "change"]),
        owners: z.array(z.enum(["machine", "app"])),
        props: jsonObjectSchema,
        live: z.array(liveSchema),
      }),
    ),
  }),
  reads: ["plugins"],
  actors: userAgent,
  errors: ["invalid_input"],
});

export const pluginsValues = defineRead({
  resource: "plugins",
  method: "values",
  name: "plugins.values",
  input: z.strictObject({ place: valuePlaceSchema.optional() }),
  output: z.object({ values: z.array(pluginValueSchema) }),
  reads: ["plugin_values"],
  actors: ["user"],
  errors: ["invalid_input", "forbidden"],
});

export const pluginsSetValue = defineMemory({
  resource: "plugins",
  method: "set_value",
  name: "plugins.set_value",
  input: pluginSetValueInputSchema,
  output: z.object({ set: z.literal(true) }),
  changes: [],
  actors: ["app"],
  errors: ["invalid_input", "forbidden", "not_found", "conflict"],
});

// surface의 단추가 누른 것을 owner에게 보낸다. 값은 상태가 아니라 `changes`가 없다.
export const pluginsAction = defineMemory({
  resource: "plugins",
  method: "action",
  name: "plugins.action",
  input: pluginActionInputSchema,
  output: z.object({}),
  changes: [],
  actors: ["user"],
  errors: ["invalid_input", "forbidden", "not_found", "unavailable"],
});

// shell main이 읽는다. 켜진 plugin의 지금 hash만 내준다.
export const pluginsBundle = defineRead({
  resource: "plugins",
  method: "bundle",
  name: "plugins.bundle",
  input: z.strictObject({
    plugin: pluginIdSchema,
    sha256: sha256Schema,
    file: z.enum(["ui.js", "ui.css"]),
  }),
  output: z.object({ content_type: z.string(), text: z.string() }),
  reads: ["plugins"],
  actors: ["user"],
  errors: ["invalid_input", "forbidden", "not_found"],
});

// 창이 올린 보고다. `changes`를 비운다: 보고가 `StateChanged plugins`를 내면 창이 다시 읽고 다시 보고하는 고리가 된다.
export const pluginsReport = defineMemory({
  resource: "plugins",
  method: "report",
  name: "plugins.report",
  input: z.strictObject({
    window: z.string().min(1),
    failures: z.array(failureInputSchema),
    logs: z.array(logInputSchema),
    registrations: z
      .array(
        z.strictObject({
          slot: z.string(),
          plugin: pluginIdSchema,
          contribution: z.string(),
          state: stateInSchema,
        }),
      )
      .optional(),
    rendered: z
      .strictObject({
        plugin: pluginIdSchema,
        sha256: sha256Schema,
        ok: z.boolean(),
      })
      .optional(),
  }),
  output: z.object({}),
  changes: [],
  actors: ["user"],
  errors: ["invalid_input", "forbidden"],
});

const hookAppliedSchema = z.strictObject({
  plugin: pluginIdSchema,
  hook: contributionIdSchema,
  action: z.enum(["pass", "deny", "change"]),
});

// lophn agent의 loop가 hook을 묻는 길이다. loop는 agent runtime 자식 process에서 돌아 core 안의 hook runner를 직접 부르지 못하고
// machine 자격의 loopback으로만 core에 닿는다. agent runtime이 아닌 자격은 `forbidden`이다.
// `tool_input_schema`는 `tool.before`만, 그 tool의 입력 JSON Schema다(바뀐 입력을 다시 검사한다).
export const pluginsHook = defineMemory({
  resource: "plugins",
  method: "hook",
  name: "plugins.hook",
  input: z.discriminatedUnion("point", [
    z.strictObject({
      point: z.literal("session.opening"),
      input: HOOK_INPUT["session.opening"],
    }),
    z.strictObject({
      point: z.literal("turn.starting"),
      input: HOOK_INPUT["turn.starting"],
    }),
    z.strictObject({
      point: z.literal("tool.before"),
      input: HOOK_INPUT["tool.before"],
      tool_input_schema: jsonObjectSchema.optional(),
    }),
  ]),
  output: z.object({
    output: z.union([
      HOOK_OUTPUT["session.opening"],
      HOOK_OUTPUT["turn.starting"],
      HOOK_OUTPUT["tool.before"],
    ]),
    applied: z.array(hookAppliedSchema),
  }),
  changes: [],
  actors: ["machine"],
  errors: ["invalid_input", "forbidden"],
});

const attachmentSearchInput = {
  contribution: contributionIdSchema,
  query: z.string().max(200),
  limit: z.number().int().min(1).max(ATTACHMENT_ITEMS_MAX),
};
const attachmentResolveInput = {
  contribution: contributionIdSchema,
  id: z.string().min(1).max(512),
};

// 사람이 앉은 컴퓨터의 켜진 plugin `attachment_source`에 후보를 묻는다. 기기 자격은 handler가 `forbidden`으로 거절한다.
export const pluginsAttachmentSearch = defineRead({
  resource: "plugins",
  method: "attachment_search",
  name: "SearchPluginAttachments",
  input: z.union([
    z.strictObject({ plugin: pluginIdSchema, ...attachmentSearchInput }),
    z.strictObject({ app: appIdSchema, ...attachmentSearchInput }),
  ]),
  output: z.strictObject({
    items: z.array(attachmentItemSchema).max(ATTACHMENT_ITEMS_MAX),
  }),
  actors: ["user"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "unavailable",
  ],
});

// 고른 plugin 첨부 항목의 본문을 푼다. core가 16 KiB(UTF-8, 글자 경계)에서 자르고 `uri`를 정한다. 기기 자격은 `forbidden`이다.
export const pluginsAttachmentResolve = defineRead({
  resource: "plugins",
  method: "attachment_resolve",
  name: "ResolvePluginAttachment",
  input: z.union([
    z.strictObject({ plugin: pluginIdSchema, ...attachmentResolveInput }),
    z.strictObject({ app: appIdSchema, ...attachmentResolveInput }),
  ]),
  output: z.strictObject({
    text: z.string(),
    title: z.string().min(1).max(200),
    uri: z.string().min(1).max(4096),
    truncated: z.boolean(),
  }),
  actors: ["user"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "unavailable",
  ],
});

export const PLUGIN_ROUTES = [
  pluginsList,
  pluginsStatus,
  pluginsTrust,
  pluginsUntrust,
  pluginsDelete,
  pluginsSetEnabled,
  pluginsReload,
  pluginsFailures,
  pluginsLogs,
  pluginsSlots,
  pluginsValues,
  pluginsSetValue,
  pluginsAction,
  pluginsBundle,
  pluginsReport,
  pluginsHook,
  pluginsAttachmentSearch,
  pluginsAttachmentResolve,
] as const;
