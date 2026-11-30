import type { PermissionRule } from "../../protocol/approvals/mod.ts";
import type {
  ObjectDeclarations,
  SettingsReference,
} from "../object-graph/declare.ts";
import {
  permissionRulesSetting,
  workflowModesSetting,
} from "./permission-rules/settings.ts";

// 앱 tool 규칙의 pattern은 `<앱 id>/<tool>`이나 `<앱 id>/*`다(`gate/judge.ts`가 `call.app`(앱 id)과 tool을 이어 맞춘다).
const isOfApp = (rule: PermissionRule, app: string) =>
  rule.category === "app_tool" && rule.pattern.startsWith(`${app}/`);

// 설정에 든 규칙의 `targets`는 달지 않는다: 다른 컴퓨터 앱의 규칙도 같은 꼴이라 이 컴퓨터에 없는 앱 id가 고아라는 보장이 없고,
// 사람이 손으로 쓴 규칙을 잃는다. 지울 때의 `remove`는 지운 앱 id만 맞추므로 안전하다.
const appToolRules: SettingsReference = {
  name: "approvals.permission_rules.app_tool",
  to: "app",
  by: "id",
  key: permissionRulesSetting.key,
  on_delete: "cascade",
  find(settings, app) {
    const rules = settings.get(permissionRulesSetting);
    if (rules === undefined) return 0;
    return [rules.global, ...Object.values(rules.projects)].reduce(
      (count, list) => count + list.filter((rule) => isOfApp(rule, app)).length,
      0,
    );
  },
  remove(settings, app) {
    const rules = settings.get(permissionRulesSetting);
    if (rules === undefined) return [];
    const keep = (list: readonly PermissionRule[]) =>
      list.filter((rule) => !isOfApp(rule, app));
    const global = keep(rules.global);
    const projects = Object.fromEntries(
      Object.entries(rules.projects).map(([project, list]) => [
        project,
        keep(list),
      ]),
    );
    const changed =
      global.length !== rules.global.length ||
      Object.entries(rules.projects).some(
        ([project, list]) => projects[project]!.length !== list.length,
      );
    return changed
      ? [
          {
            key: permissionRulesSetting.key,
            action: "set",
            value: { ...rules, global, projects },
          },
        ]
      : [];
  },
};

// 키는 workflow 정의 id다. 이름이 아니라 id라 이름을 바꿔도 따라갈 것이 없고, 지우면 그 workflow의 기억된 mode가 같이 간다.
const workflowModes: SettingsReference = {
  name: "approvals.workflow_modes",
  to: "workflow",
  by: "id",
  key: workflowModesSetting.key,
  on_delete: "cascade",
  targets: (settings) =>
    Object.keys(settings.get(workflowModesSetting) ?? {}).filter((key) =>
      key.startsWith("wfl_"),
    ),
  find: (settings, workflow) =>
    workflow in (settings.get(workflowModesSetting) ?? {}) ? 1 : 0,
  remove(settings, workflow) {
    const modes = settings.get(workflowModesSetting) ?? {};
    if (!(workflow in modes)) return [];
    return [
      {
        key: workflowModesSetting.key,
        action: "set",
        value: Object.fromEntries(
          Object.entries(modes).filter(([key]) => key !== workflow),
        ),
      },
    ];
  },
};

export const APPROVALS_OBJECTS: ObjectDeclarations = {
  settings: [appToolRules, workflowModes],
};
