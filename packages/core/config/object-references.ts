import type {
  ObjectDeclarations,
  SettingsReference,
} from "../object-graph/declare.ts";
import {
  appLaunchSetting,
  quickLaunchSetting,
  sidebarPanelsOffSetting,
  trayOffSetting,
  trayOrderSetting,
} from "./shell-settings.ts";

// 사람이 쓰는 설정에서 앱을 가리키는 것이다. 없는 앱은 shell이 그릴 때 건너뛰지만, 같은 slug의 새 앱이 배포나 고정을
// 물려받지 않게 앱을 지울 때 같이 지운다. 설정은 main thread에만 있어 `SettingsReference`로 commit 뒤에 바꾼다.
const pinOf = (app: string) => `pin:${app}:`;

function ofApp(
  name: string,
  setting: { key: string },
  parts: Pick<SettingsReference, "find" | "remove">,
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
  ],
};
