// app_panel 탭 kind. 앱의 데스크톱 화면을 탭에 연다. 탭의 기계의 앱을 연다. 이
// 컴퓨터에 같은 앱이 있어도 탭의 기계의 것이다.

import { AppTabIcon } from "../../app-frame/app-icon.tsx";
import { AppViewsProvider } from "../../app-frame/app-views.tsx";
import { findMatchingAppPanelTab } from "../../app-frame/machine-app-source.ts";
import { workspaceIcons } from "../../icons/mod.ts";
import type { Desk } from "../../shell/desk-model.ts";
import { AppPanelTab } from "../app-panel-tab.tsx";
import { tabMachineOf } from "../sidebar/move-tab.ts";
import type { TabHost } from "./host.ts";
import type { TabKindDef } from "./kind.ts";

const TAB_KEY = /^[A-Za-z0-9._:-]+$/;
const APP_ID = /^app_[0-7][0-9a-hjkmnp-tv-z]{25}$/;

let appPanelCount = 0;

export const newKey = () =>
  `app-panel-${Date.now().toString(36)}-${++appPanelCount}`;

/**
 * 같은 기계·앱의 panel 탭을 고른다. desk를 지정하면 그 desk의 붙은 탭만 본다.
 */
export function openAppPanelTab(
  host: TabHost,
  app: string,
  title: string,
  { machine, desk }: { machine?: string; desk?: Desk } = {},
): void {
  const open = findMatchingAppPanelTab(
    desk?.tabs ?? host.windowTabs(),
    app,
    machine,
    host.machine,
    host.thisComputer ?? null,
  );
  const tab = open ?? {
    key: newKey(),
    kind: "app_panel" as const,
    title,
    app,
    ...(machine === undefined ? {} : { machine }),
  };
  host.openTab(tab, desk === undefined ? undefined : { desk: desk.key });
}

export const appPanelKind: TabKindDef = {
  kind: "app_panel",
  labelKey: "project-workspace.label.kind-app-panel",
  icon: workspaceIcons.appPanel,
  anyWorkspace: true,
  // 앱이 선언한 icon이 있으면 그것이다. 저장하지 않고 그릴 때 읽는다.
  iconOf: (tab, host) => (
    <AppViewsProvider
      value={host.machineData(tab.machine ?? host.machine).appViews}
    >
      <AppTabIcon app={tab.app} machine={tab.machine ?? host.machine} />
    </AppViewsProvider>
  ),
  fromStored(stored, { key }) {
    const { app, title } = stored;
    if (typeof app !== "string" || !APP_ID.test(app)) return null;
    return {
      key,
      kind: "app_panel",
      title: typeof title === "string" ? title : "",
      app,
    };
  },
  toStored(tab) {
    if (
      tab.app === undefined ||
      !APP_ID.test(tab.app) ||
      !TAB_KEY.test(tab.key)
    )
      return null;
    return {
      kind: "app_panel",
      key: tab.key,
      ...(tab.title.length > 0 ? { title: tab.title.slice(0, 200) } : {}),
      app: tab.app,
    };
  },
  hasAppView: (tab) => tab.app !== undefined,
  // 앱 패널은 고르지 않아도 칸에 남아 view를 숨긴 채 둔다. 닫으면 빠져 view가 폐기된다.
  keep(tab, shown, host) {
    // 앱 공간은 탭의 기계의 것이다. 다른 기계 workspace에 둔 이 컴퓨터 탭의 id는 이 컴퓨터(undefined)로 정규화한다.
    const machine =
      tabMachineOf(tab, host.machine, host.thisComputer ?? null) ?? undefined;
    const onOpenApp =
      host.props.onOpenApp === undefined
        ? undefined
        : (app: string) => host.props.onOpenApp?.(app, machine);
    if (tab.app === undefined) return null;
    const { app } = tab;
    return (
      <AppPanelTab
        app={app}
        shown={shown}
        keepKey={tab.key}
        onOpenAppSpace={onOpenApp}
      />
    );
  },
};
