import { DEFAULT_CALL_POLICY } from "../../protocol/lophn-agent/call-policy.ts";
import { appPanelBindingId } from "../../protocol/shell/keybindings.ts";
import type {
  ObjectDeclarations,
  SettingsReference,
} from "../object-graph/declare.ts";
import { callPolicySetting } from "./setting-declarations.ts";
import {
  appPanelFloatRectsSetting,
  fileViewersSetting,
  keybindingsSetting,
  sidebarPanelsOffSetting,
  syncAppPoliciesSetting,
  trayOffSetting,
  trayOrderSetting,
} from "./shell-settings.ts";

// 사람이 쓰는 설정에서 앱을 가리키는 것이다. 없는 앱은 shell이 그릴 때 건너뛰지만, 같은 slug의 새 앱이 배포 설정이나 float 위치를
// 물려받지 않게 앱을 지울 때 같이 지운다. 설정은 main thread에만 있어 `SettingsReference`로 commit 뒤에 바꾼다.
const isApp = (workspace: { kind: string; id?: string }, app: string) =>
  workspace.kind === "app" && workspace.id === app;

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

// 기여 목록(`[{ app, contribution }]`)을 가진 세 설정이 같은 꼴이다.
function contributionList(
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

function keybindingsOfApp(
  name: string,
  findMatch: (key: string, app: string) => boolean,
  removeMatch: (key: string, app: string) => boolean,
  handledByOtherReference?: (key: string, app: string) => boolean,
): SettingsReference {
  return ofApp(name, keybindingsSetting, {
    find(settings, app) {
      const value = settings.get(keybindingsSetting) ?? {};
      return Object.values(value)
        .flatMap((table) => Object.keys(table ?? {}))
        .filter((key) => findMatch(key, app)).length;
    },
    remove(settings, app) {
      const value = settings.get(keybindingsSetting) ?? {};
      const keys = Object.values(value).flatMap((table) =>
        Object.keys(table ?? {}),
      );
      if (
        !keys.some((key) => findMatch(key, app)) ||
        keys.some((key) => handledByOtherReference?.(key, app))
      )
        return [];
      const next = Object.fromEntries(
        Object.entries(value).map(([platform, table]) => [
          platform,
          Object.fromEntries(
            Object.entries(table ?? {}).filter(
              ([key]) => !removeMatch(key, app),
            ),
          ),
        ]),
      );
      return [{ key: keybindingsSetting.key, action: "set", value: next }];
    },
  });
}

const isAppContribution = (id: string, app: string) =>
  id.startsWith(`app.${app}.`);
const isAppPanel = (id: string, app: string) => id === appPanelBindingId(app);
const isAppBinding = (id: string, app: string) =>
  isAppContribution(id, app) || isAppPanel(id, app);

export const CONFIG_OBJECT_REFERENCES: ObjectDeclarations = {
  settings: [
    ofApp("config.shell.app_panel_float_rects", appPanelFloatRectsSetting, {
      find: (settings, app) =>
        Object.keys(settings.get(appPanelFloatRectsSetting) ?? {}).filter(
          (key) => key === app,
        ).length,
      remove(settings, app) {
        const rects = settings.get(appPanelFloatRectsSetting) ?? {};
        return !Object.hasOwn(rects, app)
          ? []
          : [
              {
                key: appPanelFloatRectsSetting.key,
                action: "set",
                value: Object.fromEntries(
                  Object.entries(rects).filter(([key]) => key !== app),
                ),
              },
            ];
      },
    }),
    contributionList(
      "config.shell.sidebar_panels_off",
      sidebarPanelsOffSetting,
    ),
    contributionList("config.shell.tray_off", trayOffSetting),
    contributionList("config.shell.tray_order", trayOrderSetting),
    ofApp("config.shell.file_viewers.app", fileViewersSetting, {
      find: (settings, app) =>
        Object.values(settings.get(fileViewersSetting) ?? {}).filter((id) =>
          isAppContribution(id, app),
        ).length,
      remove(settings, app) {
        const entries = Object.entries(settings.get(fileViewersSetting) ?? {});
        const kept = entries.filter(([, id]) => !isAppContribution(id, app));
        return kept.length === entries.length
          ? []
          : [
              {
                key: fileViewersSetting.key,
                action: "set",
                value: Object.fromEntries(kept),
              },
            ];
      },
    }),
    // 두 참조가 같은 설정을 쓰므로 앱 panel key와 command key를 함께 지운다.
    keybindingsOfApp(
      "config.shell.keybindings.app_panel",
      isAppPanel,
      isAppBinding,
    ),
    keybindingsOfApp(
      "config.shell.keybindings.app",
      isAppContribution,
      isAppContribution,
      isAppPanel,
    ),
    // key는 앱 id다. slug로 적힌 key(`appSyncOverride`가 slug도 읽는다)는 지운 앱의 slug를 알 길이 없어 남긴다.
    ofApp("folder.sync.app_policies", syncAppPoliciesSetting, {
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
