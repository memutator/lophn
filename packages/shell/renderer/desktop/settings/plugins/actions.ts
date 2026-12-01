// Settings › Plugins의 core 부르기. 믿음·켜고 끔은 route 하나씩이고, 설정 값은 저장된 값을 다시 읽어 바꾼 key 하나만 얹어 쓴다.
import type { z } from "zod";

import type { settingsList } from "../../../../../protocol/config/file.ts";
import {
  pluginsDelete,
  pluginsSetEnabled,
  pluginsTrust,
  pluginsUntrust,
} from "../../../../../protocol/plugins/routes.ts";
import {
  PLUGIN_SETTINGS_KEY,
  type PluginSettingValue,
} from "../../../../../protocol/plugins/settings.ts";
import type { CoreSource } from "../../connection/connection.ts";
import { call } from "../core-call.ts";
import { chooseSetting, folderOf } from "../declared.ts";
import type { SourceResult } from "../source.ts";

function memory(
  core: CoreSource,
  route: { readonly resource: string; readonly method: string },
  body: unknown,
): Promise<SourceResult<null>> {
  return call<unknown>(core, "memory", route.resource, route.method, body).then(
    (done) => (done.ok ? { ok: true, value: null } : done),
  );
}

export function setEnabled(
  core: CoreSource,
  plugin: string,
  enabled: boolean,
): Promise<SourceResult<null>> {
  return memory(core, pluginsSetEnabled, { plugin, enabled });
}

/** 목록에서 읽은 hash를 그대로 보낸다. 그 사이 내용이 바뀌었으면 `conflict`다. */
export function trust(
  core: CoreSource,
  plugin: string,
  sha256: string,
): Promise<SourceResult<null>> {
  return memory(core, pluginsTrust, { plugin, sha256 });
}

export function untrust(
  core: CoreSource,
  plugin: string,
): Promise<SourceResult<null>> {
  return memory(core, pluginsUntrust, { plugin });
}

export function deletePlugin(
  core: CoreSource,
  plugin: string,
): Promise<SourceResult<null>> {
  return memory(core, pluginsDelete, { plugin });
}

/**
 * 설정 값 하나를 쓴다. `PluginEntry.settings`(기본값이 채워진 값)를 통째로 쓰면 사람이 고르지 않은 값이 옛 기본값으로 굳으므로,
 * 쓰기 직전에 저장된 값을 다시 읽어(`declared.ts`의 `readEffective`와 같은 규칙) 바꾼 key만 얹는다.
 */
export async function setPluginSetting(
  core: CoreSource,
  plugin: string,
  id: string,
  value: PluginSettingValue,
): Promise<SourceResult<null>> {
  const read = await call<z.output<typeof settingsList.output>>(
    core,
    "memory",
    "settings",
    "list",
    { keys: [PLUGIN_SETTINGS_KEY] },
  );
  if (!read.ok) return read;
  const stored = folderOf(read.value, PLUGIN_SETTINGS_KEY).entries.find(
    (entry) => entry.id === plugin,
  )?.value;
  const base =
    typeof stored === "object" && stored !== null && !Array.isArray(stored)
      ? stored
      : {};
  return chooseSetting(core, `${PLUGIN_SETTINGS_KEY}.${plugin}`, {
    ...base,
    [id]: value,
  });
}
