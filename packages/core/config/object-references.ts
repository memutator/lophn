import type {
  ObjectDeclarations,
  SettingsReference,
} from "../object-graph/declare.ts";
import { idSchema } from "../../protocol/base/ids.ts";
import { DEFAULT_CALL_POLICY } from "../../protocol/lophn-agent/call-policy.ts";
import { callPolicySetting } from "./setting-declarations.ts";
import {
  appLaunchSetting,
  keybindingsSetting,
  quickLaunchSetting,
  sidebarPanelsOffSetting,
  syncAppPoliciesSetting,
  trayOffSetting,
  trayOrderSetting,
} from "./shell-settings.ts";

// 사람이 쓰는 설정에서 앱을 가리키는 것이다. 없는 앱은 shell이 그릴 때 건너뛰지만, 같은 slug의 새 앱이 배포나 고정을
// 물려받지 않게 앱을 지울 때 같이 지운다. 설정은 main thread에만 있어 `SettingsReference`로 commit 뒤에 바꾼다.
const pinOf = (app: string) => `pin:${app}:`;
const appPanelPrefix = (app: string) => `app.panel:${app}:`;
const isApp = (workspace: { kind: string; id?: string }, app: string) =>
  workspace.kind === "app" && workspace.id === app;

const appIdShape = idSchema("app");
// 값에서 앱 id 꼴인 것만 고아 찾기의 후보로 낸다(손으로 쓴 값과 slug는 남긴다).
const appIds = (values: Iterable<string>) =>
  [...values].filter((value) => appIdShape.safeParse(value).success);

function ofApp(
  name: string,
  setting: { key: string },
  parts: Pick<SettingsReference, "find" | "remove" | "targets">,
): SettingsReference {
  return {
    name,
    to: "app",
    by: "id",
    key: setting.key,
    on_delete: "cascade",
    ...parts,
  };
}

// 화면 목록(`[{ app, screen }]`)을 가진 세 설정이 같은 꼴이다.
function screenList(
  name: string,
  setting: typeof trayOffSetting,
): SettingsReference {
  return ofApp(name, setting, {
    targets: (settings) =>
      appIds((settings.get(setting) ?? []).map((item) => item.app)),
    find: (settings, app) =>
      (settings.get(setting) ?? []).filter((item) => item.app === app).length,
    remove(settings, app) {
      const off = settings.get(setting) ?? [];
      return off.some((item) => item.app === app)
        ? [
            {
              key: setting.key,
              action: "set",
              value: off.filter((item) => item.app !== app),
            },
          ]
        : [];
    },
  });
}

export const CONFIG_OBJECT_REFERENCES: ObjectDeclarations = {
  settings: [
    ofApp("config.shell.quick_launch", quickLaunchSetting, {
      targets(settings) {
        const quick = settings.get(quickLaunchSetting);
        return appIds([
          ...(quick?.apps ?? []).map((pin) => pin.app),
          ...[...(quick?.order ?? []), ...(quick?.hidden ?? [])]
            .filter((id) => id.startsWith("pin:"))
            .map((id) => id.split(":")[1] ?? ""),
        ]);
      },
      find(settings, app) {
        const quick = settings.get(quickLaunchSetting);
        if (quick === undefined) return 0;
        return (
          quick.apps.filter((pin) => pin.app === app).length +
          quick.order.filter((id) => id.startsWith(pinOf(app))).length +
          (quick.hidden ?? []).filter((id) => id.startsWith(pinOf(app))).length
        );
      },
      remove(settings, app) {
        const quick = settings.get(quickLaunchSetting) ?? {
          order: [],
          apps: [],
        };
        const pinned = pinOf(app);
        if (
          !quick.apps.some((pin) => pin.app === app) &&
          !quick.order.some((id) => id.startsWith(pinned)) &&
          !(quick.hidden ?? []).some((id) => id.startsWith(pinned))
        ) {
          return [];
        }
        return [
          {
            key: quickLaunchSetting.key,
            action: "set",
            value: {
              ...quick,
              order: quick.order.filter((id) => !id.startsWith(pinned)),
              apps: quick.apps.filter((pin) => pin.app !== app),
              ...(quick.hidden === undefined
                ? {}
                : {
                    hidden: quick.hidden.filter((id) => !id.startsWith(pinned)),
                  }),
            },
          },
        ];
      },
    }),
    ofApp("config.shell.app_launch", appLaunchSetting, {
      targets: (settings) =>
        appIds(
          Object.keys(settings.get(appLaunchSetting) ?? {}).map(
            (key) => key.split(":")[0] ?? "",
          ),
        ),
      find: (settings, app) =>
        Object.keys(settings.get(appLaunchSetting) ?? {}).filter((key) =>
          key.startsWith(`${app}:`),
        ).length,
      remove(settings, app) {
        const launch = settings.get(appLaunchSetting) ?? {};
        const launched = Object.keys(launch).filter((key) =>
          key.startsWith(`${app}:`),
        );
        return launched.length === 0
          ? []
          : [
              {
                key: appLaunchSetting.key,
                action: "set",
                value: Object.fromEntries(
                  Object.entries(launch).filter(
                    ([key]) => !launched.includes(key),
                  ),
                ),
              },
            ];
      },
    }),
    screenList("config.shell.sidebar_panels_off", sidebarPanelsOffSetting),
    screenList("config.shell.tray_off", trayOffSetting),
    screenList("config.shell.tray_order", trayOrderSetting),
    // 앱 panel 단축키의 key는 `app.panel:<앱 id>:<surface>`다(`protocol/shell/keybindings.ts`).
    ofApp("config.shell.keybindings.app_panel", keybindingsSetting, {
      targets(settings) {
        const value = settings.get(keybindingsSetting) ?? {};
        return appIds(
          [...Object.keys(value.mac ?? {}), ...Object.keys(value.other ?? {})]
            .filter((key) => key.startsWith("app.panel:"))
            .map((key) => key.split(":")[1] ?? ""),
        );
      },
      find(settings, app) {
        const value = settings.get(keybindingsSetting) ?? {};
        return [
          ...Object.keys(value.mac ?? {}),
          ...Object.keys(value.other ?? {}),
        ].filter((key) => key.startsWith(appPanelPrefix(app))).length;
      },
      remove(settings, app) {
        const value = settings.get(keybindingsSetting) ?? {};
        const prefix = appPanelPrefix(app);
        const without = (table: Record<string, string[]> | undefined) =>
          Object.fromEntries(
            Object.entries(table ?? {}).filter(
              ([key]) => !key.startsWith(prefix),
            ),
          );
        const changed = [value.mac, value.other].some((table) =>
          Object.keys(table ?? {}).some((key) => key.startsWith(prefix)),
        );
        if (!changed) return [];
        return [
          {
            key: keybindingsSetting.key,
            action: "set",
            value: {
              ...(value.mac === undefined ? {} : { mac: without(value.mac) }),
              ...(value.other === undefined
                ? {}
                : { other: without(value.other) }),
            },
          },
        ];
      },
    }),
    // key는 앱 id다. slug로 적힌 key(`appSyncOverride`가 slug도 읽는다)는 지운 앱의 slug를 알 길이 없어 남긴다.
    ofApp("folder.sync.app_policies", syncAppPoliciesSetting, {
      targets: (settings) =>
        appIds(Object.keys(settings.get(syncAppPoliciesSetting) ?? {})),
      find: (settings, app) =>
        app in (settings.get(syncAppPoliciesSetting) ?? {}) ? 1 : 0,
      remove(settings, app) {
        const policies = settings.get(syncAppPoliciesSetting) ?? {};
        if (!(app in policies)) return [];
        return [
          {
            key: syncAppPoliciesSetting.key,
            action: "set",
            value: Object.fromEntries(
              Object.entries(policies).filter(([key]) => key !== app),
            ),
          },
        ];
      },
    }),
    ofApp("lophn-agent.call_policy.app", callPolicySetting, {
      targets(settings) {
        const policy = settings.get(callPolicySetting) ?? DEFAULT_CALL_POLICY;
        return appIds(
          [
            ...policy.private,
            ...policy.workspaces.flatMap((rule) => [rule.from, rule.to]),
          ]
            .filter((workspace) => workspace.kind === "app")
            .map((workspace) => (workspace as { id: string }).id),
        );
      },
      find(settings, app) {
        const policy = settings.get(callPolicySetting) ?? DEFAULT_CALL_POLICY;
        return (
          policy.private.filter((one) => isApp(one, app)).length +
          policy.workspaces.filter(
            (rule) => isApp(rule.from, app) || isApp(rule.to, app),
          ).length
        );
      },
      remove(settings, app) {
        const policy = settings.get(callPolicySetting) ?? DEFAULT_CALL_POLICY;
        const private_ = policy.private.filter((one) => !isApp(one, app));
        const workspaces = policy.workspaces.filter(
          (rule) => !isApp(rule.from, app) && !isApp(rule.to, app),
        );
        if (
          private_.length === policy.private.length &&
          workspaces.length === policy.workspaces.length
        ) {
          return [];
        }
        return [
          {
            key: callPolicySetting.key,
            action: "set",
            value: { ...policy, private: private_, workspaces },
          },
        ];
      },
    }),
  ],
};
