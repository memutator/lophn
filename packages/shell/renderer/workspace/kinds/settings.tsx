// settings 탭 kind. 어느 workspace(Home, project, 앱)에서든 desk마다 하나이고, layout 파일에는
// 열어 둔 항목(`pane`)만 남긴다. 본문은 이 컴퓨터의 SettingsTabView이고 안에서 다른 기계를 고를 수 있다.
import { t } from "@lophn/i18n";

import {
  DEFAULT_PANE,
  isSettingsPane,
  type SettingsPane,
} from "../../desktop/settings/model.ts";
import { SettingsTabView } from "../../desktop/settings/settings-tab-view.tsx";
import { settingsEntryIcon } from "../../icons/mod.ts";
import type { TabItem } from "../model.ts";
import type { TabHost } from "./host.ts";
import type { TabKindDef } from "./kind.ts";

// 고정 key라 다시 열면 열려 있는 탭을 고른다.
const SETTINGS_KEY = "settings";

/** 탭이 열어 둔 Settings 항목. 없거나 모르는 값이면 기본 항목(General)이다. */
export function settingsPaneOf(tab: TabItem): SettingsPane {
  const pane = tab.fields?.pane;
  return isSettingsPane(pane) ? pane : DEFAULT_PANE;
}

/** Settings 탭을 연다. 이미 열려 있으면 고르고, 항목(`pane`)을 주면 그 항목으로 옮긴다. */
export function openSettingsTab(host: TabHost, pane?: SettingsPane): void {
  host.openTab({
    key: SETTINGS_KEY,
    kind: "settings",
    title: t("settings.title.screen"),
    ...(pane === undefined ? {} : { fields: { pane } }),
  });
  if (pane !== undefined) {
    host.patchTab(SETTINGS_KEY, (current) => ({
      fields: { ...current.fields, pane },
    }));
  }
}

export const settingsKind: TabKindDef = {
  kind: "settings",
  labelKey: "settings.title.screen",
  icon: settingsEntryIcon,
  noDetach: true,
  anyWorkspace: true,
  fromStored(stored, { key }) {
    const { pane } = stored;
    return {
      key,
      kind: "settings",
      title: t("settings.title.screen"),
      ...(isSettingsPane(pane) ? { fields: { pane } } : {}),
    };
  },
  toStored(tab) {
    if (tab.key !== SETTINGS_KEY) return null;
    const pane = tab.fields?.pane;
    return {
      kind: "settings",
      key: tab.key,
      ...(isSettingsPane(pane) && pane !== DEFAULT_PANE ? { pane } : {}),
    };
  },
  render(tab, _active, host) {
    const root = host.machineData(null);
    return (
      <SettingsTabView
        pane={settingsPaneOf(tab)}
        onPane={(next) =>
          host.patchTab(tab.key, (current) => ({
            fields: { ...current.fields, pane: next },
          }))
        }
        settings={root.settings}
        settingsPanels={root.settingsPanels}
      />
    );
  },
};
