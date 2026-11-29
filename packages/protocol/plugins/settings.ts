import { z } from "zod";
import { atSchema, sha256Schema } from "../base/values.ts";
import type { Contribution } from "./declaration.ts";
import { pluginIdSchema } from "./ids.ts";

// plugin 설정 key 셋의 값. 선언(`declareSetting`)은 core가 한다.
//
// - `plugins.trust`: `locked: true`(사람만). `approvals.local_tool_trust`와 섞지 않는다(`/permissions` 화면과 plugin 목록이 서로의 줄을 보인다).
// - `plugins.off`: agent도 바꾼다("빼고 다시 해 보기"). 믿지 않은 plugin은 켜도 서지 않는다.
// - `plugins.settings`: folder 설정. 항목 `<id>.json`이 plugin 하나의 값이다.
//
// plugin의 `sha256`(구현은 `plugin-body`): 폴더 안 file(점으로 시작하는 것 빼고)의 상대 경로와 내용 hash를 경로 순으로 이어 만든 hash다.
// 폴더 밖을 가리키는 symlink가 있으면 그 plugin은 `invalid`다.
export const PLUGINS_TRUST_KEY = "plugins.trust";
export const PLUGINS_OFF_KEY = "plugins.off";
export const PLUGIN_SETTINGS_KEY = "plugins.settings";
export const PLUGIN_SETTINGS_FOLDER = "plugin-settings";

export const pluginTrustEntrySchema = z.strictObject({
  plugin: pluginIdSchema,
  sha256: sha256Schema,
  trusted_at: atSchema,
});
export type PluginTrustEntry = z.infer<typeof pluginTrustEntrySchema>;

export const pluginsTrustSettingSchema = z.array(pluginTrustEntrySchema);
export const pluginsOffSettingSchema = z.array(pluginIdSchema);

export const pluginSettingValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
]);
export type PluginSettingValue = z.infer<typeof pluginSettingValueSchema>;
// plugin 하나의 값(`plugin-settings/<id>.json`). 기여 `setting`의 id가 key다.
export const pluginSettingValuesSchema = z.record(
  z.string(),
  pluginSettingValueSchema,
);
export type PluginSettingValues = z.infer<typeof pluginSettingValuesSchema>;

function fits(
  setting: Extract<Contribution, { kind: "setting" }>,
  value: unknown,
): value is PluginSettingValue {
  switch (setting.type) {
    case "text":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        (setting.min === undefined || value >= setting.min) &&
        (setting.max === undefined || value <= setting.max)
      );
    case "choice":
      return (
        typeof value === "string" &&
        (setting.choices ?? []).some((choice) => choice.value === value)
      );
  }
}

// 선언한 `setting`마다 저장된 값이 맞으면 그 값, 없거나 안 맞으면 기본값이다. 선언에 없는 key는 버린다.
export function effectiveSettings(
  contributions: readonly Contribution[],
  stored: Readonly<Record<string, unknown>>,
): PluginSettingValues {
  const values: PluginSettingValues = {};
  for (const contribution of contributions) {
    if (contribution.kind !== "setting") continue;
    const value = stored[contribution.id];
    values[contribution.id] = fits(contribution, value)
      ? value
      : contribution.default;
  }
  return values;
}
