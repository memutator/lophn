// agent, skill, project command, permission rules, workflow 정의를 다른 컴퓨터로 보내고 받은 쪽에서 사람이 검토해 적용하는 계약이다.
import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { defineMemory } from "../base/route.ts";
import { atSchema, sha256Schema } from "../base/values.ts";

export const SETTINGS_EXPORT_KINDS = [
  "agent",
  "skill",
  "project_command",
  "permission_rules",
  "workflow",
] as const;
export const settingsExportKindSchema = z.enum(SETTINGS_EXPORT_KINDS);
export type SettingsExportKind = z.infer<typeof settingsExportKindSchema>;

const SETTINGS_EXPORT_BODY_MAX_BYTES = 16 * 1024 * 1024;

export const settingsExportFileSchema = z.strictObject({
  rel_path: z.string().min(1).max(512),
  content: z.string(),
  sha256: sha256Schema,
});
export type SettingsExportFile = z.infer<typeof settingsExportFileSchema>;

export const settingsExportItemSchema = z.strictObject({
  kind: settingsExportKindSchema,
  id: z.string().min(1).max(256),
  title: z.string().min(1).max(256),
  files: z.array(settingsExportFileSchema).min(1).max(256),
  meta: z.record(z.string(), z.unknown()).optional(),
  locked_fields: z.array(z.string()).optional(),
});
export type SettingsExportItem = z.infer<typeof settingsExportItemSchema>;

const settingsExportRefSchema = z.strictObject({
  kind: settingsExportKindSchema,
  id: z.string().min(1).max(256),
});

// 내보낼 항목이 기대는 것이다. carried는 사람이 고른 항목, added는 기대는 것이라 같이 실은 항목,
// other_path는 다른 길로 가는 것(앱은 release와 folder sync), not_found는 이 컴퓨터에서 실을 것을 못 찾은 것이다.
export const settingsExportDependencyTargetSchema = z.strictObject({
  kind: z.enum(["agent", "skill", "app"]),
  id: z.string().min(1).max(256),
  label: z.string().optional(),
});
export type SettingsExportDependencyTarget = z.infer<
  typeof settingsExportDependencyTargetSchema
>;

export const settingsExportDependencySchema = z.strictObject({
  from: settingsExportRefSchema,
  to: settingsExportDependencyTargetSchema,
  state: z.enum(["carried", "added", "other_path", "not_found"]),
  // not_found인 까닭이다(폴더가 너무 크다, 읽지 못했다 …). 못 찾았을 뿐이면 없다.
  reason: z.string().optional(),
});
export type SettingsExportDependency = z.infer<
  typeof settingsExportDependencySchema
>;

// 보낸 쪽 환경에 기대는 줄이다. 글은 고치지 않고 찾아서 보이기만 한다.
export const environmentMarkSchema = z.strictObject({
  item: settingsExportRefSchema,
  rel_path: z.string().min(1).max(512),
  line: z.number().int().min(1),
  text: z.string().max(200),
  why: z.enum(["home_path", "absolute_path", "account"]),
});
export type EnvironmentMark = z.infer<typeof environmentMarkSchema>;

export const exportEnvironmentSchema = z.strictObject({
  os: z.string(),
  home: z.string(),
  marks: z.array(environmentMarkSchema).max(200),
  truncated: z.boolean(),
});
export type ExportEnvironment = z.infer<typeof exportEnvironmentSchema>;

export const stagedSettingsBatchSchema = z.strictObject({
  id: idSchema("stg"),
  from_machine: idSchema("mch"),
  from_name: z.string().min(1).max(128),
  to_machine: idSchema("mch"),
  project_identity: idSchema("pri").nullable(),
  items: z.array(settingsExportItemSchema).min(1),
  // 새 칸은 default를 가져 이미 받아 둔 batch file도 그대로 읽힌다.
  dependencies: z.array(settingsExportDependencySchema).default([]),
  environment: exportEnvironmentSchema.nullable().default(null),
  state: z.enum(["pending", "applied", "dismissed"]),
  delivery_state: z.enum(["queued", "held_at_hub", "delivered"]),
  note: z.string().nullable(),
  created_at: atSchema,
  updated_at: atSchema,
});
export type StagedSettingsBatch = z.infer<typeof stagedSettingsBatchSchema>;

export const settingsExportSend = defineMemory({
  body_max_bytes: SETTINGS_EXPORT_BODY_MAX_BYTES,
  resource: "settings_export",
  method: "send",
  name: "settings_export.send",
  input: z.strictObject({
    to: z.string().min(1).max(128),
    items: z
      .array(
        z.strictObject({
          kind: settingsExportKindSchema,
          id: z.string().min(1).max(256),
        }),
      )
      .min(1)
      .max(64)
      .optional(),
    raw_items: z.array(settingsExportItemSchema).min(1).max(64).optional(),
    project: z.string().min(1).optional(),
    note: z.string().max(4000).optional(),
  }),
  output: z.strictObject({
    batch: idSchema("stg"),
    to_machine: idSchema("mch"),
    delivery_state: z.enum(["queued", "held_at_hub", "delivered"]),
    item_count: z.number().int().min(1),
    dependencies: z.array(settingsExportDependencySchema),
    environment: exportEnvironmentSchema.nullable(),
  }),
  actors: ["user"],
  errors: [
    "invalid_input",
    "not_found",
    "forbidden",
    "conflict",
    "unavailable",
  ],
});

export const settingsExportStaged = defineMemory({
  resource: "settings_export",
  method: "staged",
  name: "settings_export.staged",
  input: z.strictObject({
    state: z.enum(["pending", "all"]).optional(),
  }),
  output: z.strictObject({
    batches: z.array(stagedSettingsBatchSchema),
  }),
  actors: ["user"],
  errors: ["invalid_input", "forbidden", "unavailable"],
});

export const settingsExportApply = defineMemory({
  resource: "settings_export",
  method: "apply",
  name: "settings_export.apply",
  input: z.strictObject({
    batch: idSchema("stg"),
    // `<kind>:<id>`로 고른다. id만으로는 같은 이름의 workflow와 skill을 가르지 못한다. 없으면 batch의 모든 항목이다.
    item_ids: z.array(z.string().min(1)).optional(),
    project: z.string().min(1).optional(),
    overwrite: z.boolean().optional(),
    // permission_rules와 locked field는 사람이 화면이나 --confirm-permissions로 직접 확인해야 적용한다.
    confirm_permissions: z.boolean().optional(),
  }),
  output: z.strictObject({
    applied: z.array(
      z.strictObject({
        kind: settingsExportKindSchema,
        id: z.string(),
        status: z.enum([
          "applied",
          "skipped_conflict",
          "requires_person_confirmation",
        ]),
      }),
    ),
    requires_permission_confirmation: z.boolean(),
    // 적용한 항목이 기대는데 이 컴퓨터에 없는 것. 막지 않고 알린다.
    missing: z.array(settingsExportDependencyTargetSchema),
    // 환경 표시나 missing이 있으면 그 workspace의 agent가 볼 follow-up이다.
    follow_up: idSchema("fup").nullable(),
  }),
  actors: ["user"],
  errors: [
    "invalid_input",
    "not_found",
    "forbidden",
    "conflict",
    "unavailable",
  ],
});

export const settingsExportDismiss = defineMemory({
  resource: "settings_export",
  method: "dismiss",
  name: "settings_export.dismiss",
  input: z.strictObject({
    batch: idSchema("stg"),
  }),
  output: z.strictObject({
    dismissed: z.boolean(),
  }),
  actors: ["user"],
  errors: ["invalid_input", "not_found", "forbidden", "unavailable"],
});

export const SETTINGS_EXPORT_ROUTES = [
  settingsExportSend,
  settingsExportStaged,
  settingsExportApply,
  settingsExportDismiss,
] as const;
