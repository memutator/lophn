// plugin의 설정 값(`PluginEntry.settings`). loader가 `plugins/list`를 읽을 때마다 채우고, 설정만 바뀌면 등록은 두고 이 값만 바뀐다.
// 창 하나에 하나인 module 값이다(window-slots.ts의 `windowSlots`와 같은 까닭).
import { useSyncExternalStore } from "react";

import type {
  PluginId,
  PluginSettingValues,
} from "../../../protocol/plugins/mod.ts";

const EMPTY: PluginSettingValues = {};
let values: Record<string, PluginSettingValues> = {};
const listeners = new Set<() => void>();

export function setPluginSettings(
  next: Record<string, PluginSettingValues>,
): void {
  // 값이 같은 plugin은 옛 object를 둔다: 읽을 때마다 새 object가 와서 그리는 쪽이 매번 다시 그리지 않게 한다.
  const merged: Record<string, PluginSettingValues> = {};
  let same = Object.keys(next).length === Object.keys(values).length;
  for (const [plugin, now] of Object.entries(next)) {
    const before = values[plugin];
    if (
      before !== undefined &&
      JSON.stringify(before) === JSON.stringify(now)
    ) {
      merged[plugin] = before;
    } else {
      merged[plugin] = now;
      same = false;
    }
  }
  if (same) return;
  values = merged;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePluginSettings(plugin: PluginId): PluginSettingValues {
  return useSyncExternalStore(subscribe, () => values[plugin] ?? EMPTY);
}
