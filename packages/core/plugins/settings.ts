import {
  declareSetting,
  declareSettingFolder,
} from "../../protocol/config/mod.ts";
import {
  PLUGIN_SETTINGS_FOLDER,
  PLUGIN_SETTINGS_KEY,
  PLUGINS_OFF_KEY,
  PLUGINS_TRUST_KEY,
  pluginSettingValuesSchema,
  pluginsOffSettingSchema,
  pluginsTrustSettingSchema,
} from "../../protocol/plugins/mod.ts";

// plugin 설정 셋(`protocol/plugins/settings.ts`). 믿음은 사람만 바꾼다: agent가 쓴 code를 agent가 스스로 믿게 하지 않는다.
// `plugins.trust`는 `approvals.local_tool_trust`와 섞지 않는다.
export const pluginTrustSetting = declareSetting({
  key: PLUGINS_TRUST_KEY,
  type: pluginsTrustSettingSchema,
  default: [],
  description:
    "Plugins the person approved: the plugin id, the hash of its folder at approval time and when. A plugin that is not listed, or whose files changed since, loads nothing until the person approves its current content.",
  locked: true,
});

export const pluginOffSetting = declareSetting({
  key: PLUGINS_OFF_KEY,
  type: pluginsOffSettingSchema,
  default: [],
  description:
    "Plugin ids that are turned off. An off plugin loads nothing, trusted or not. Add an id to try without a plugin and remove it to turn the plugin back on.",
});

// 항목 `<id>`가 plugin 하나의 설정 값이다(`<data root>/plugin-settings/<id>.json`).
export const pluginSettingsFolder = declareSettingFolder({
  key: PLUGIN_SETTINGS_KEY,
  folder: PLUGIN_SETTINGS_FOLDER,
  type: pluginSettingValuesSchema,
  description:
    "Setting values of one plugin per entry: { <setting contribution id>: text | number | boolean }. Values that do not fit the plugin's declared setting are ignored and the default is used.",
});

export const pluginSettings = [pluginTrustSetting, pluginOffSetting] as const;
export const pluginSettingFolders = [pluginSettingsFolder] as const;
