import {
  codingDeployedSkillsSetting,
  type HarnessDeployment,
} from "../../../protocol/lophn-agent/skill-settings.ts";
import type {
  ObjectDeclarations,
  SettingsReference,
} from "../../object-graph/declare.ts";
import { globalDeployedSkillsSetting } from "./settings.ts";

// 앱 skill의 배포 기록은 앱(id)을 가리키는 사본이다. 설정에 있는 둘(전역, harness)은 설정 참조로 앱을 지울 때 commit 뒤에 거둔다.
// workspace `extensions.json`과 agent 정의의 기록은 file이라 정리 `apps.skill-deployments`(`wiring/apps-delete.ts`)가 거둔다.
// 둘 다 보관한 앱의 기록은 그대로 둔다: 보관은 읽기가 아무에게도 닿지 않게 하고 되살리면 다시 닿는다(`wiring/skill-deploy.ts`).
function deployedSkills(
  name: string,
  setting: typeof globalDeployedSkillsSetting,
): SettingsReference {
  return {
    name,
    to: "app",
    by: "id",
    key: setting.key,
    on_delete: "cascade",
    find: (settings, app) =>
      (settings.get(setting) ?? []).filter(
        (one) => one.machine === undefined && one.app === app,
      ).length,
    remove(settings, app) {
      const deployed = settings.get(setting) ?? [];
      return deployed.some(
        (one) => one.machine === undefined && one.app === app,
      )
        ? [
            {
              key: setting.key,
              action: "set",
              value: deployed.filter(
                (one) => one.machine !== undefined || one.app !== app,
              ),
            },
          ]
        : [];
    },
  };
}

// coding agent에게 배포한 기록은 `{source, harness, scope, account}`다. 앱 skill 기록만 앱을 가리킨다(lophn 내장 skill 기록은 어느 앱도 가리키지 않는다).
const codingDeployedSkills: SettingsReference = {
  name: "coding-agent.deployed_skills",
  to: "app",
  by: "id",
  key: codingDeployedSkillsSetting.key,
  on_delete: "cascade",
  find: (settings, app) =>
    (settings.get(codingDeployedSkillsSetting) ?? []).filter(
      (one) => one.source.kind === "app" && one.source.app === app,
    ).length,
  remove(settings, app) {
    const deployed = settings.get(codingDeployedSkillsSetting) ?? [];
    const kept = deployed.filter(
      (one) => !(one.source.kind === "app" && one.source.app === app),
    );
    return kept.length === deployed.length
      ? []
      : [{ key: codingDeployedSkillsSetting.key, action: "set", value: kept }];
  },
};

// scope가 project이거나 계정을 가리키는 기록은 그 project나 계정을 지울 때 같이 거둔다.
function codingDeployedAt(
  name: string,
  to: "project" | "harness_account",
  points: (one: HarnessDeployment, target: string) => boolean,
): SettingsReference {
  return {
    name,
    to,
    by: "id",
    key: codingDeployedSkillsSetting.key,
    on_delete: "cascade",
    find: (settings, target) =>
      (settings.get(codingDeployedSkillsSetting) ?? []).filter((one) =>
        points(one, target),
      ).length,
    remove(settings, target) {
      const deployed = settings.get(codingDeployedSkillsSetting) ?? [];
      const kept = deployed.filter((one) => !points(one, target));
      return kept.length === deployed.length
        ? []
        : [
            {
              key: codingDeployedSkillsSetting.key,
              action: "set",
              value: kept,
            },
          ];
    },
  };
}

export const SKILL_DEPLOYMENT_SETTINGS: ObjectDeclarations = {
  settings: [
    deployedSkills(
      "lophn-agent.extensions.deployed_skills",
      globalDeployedSkillsSetting,
    ),
    codingDeployedSkills,
    codingDeployedAt(
      "coding-agent.deployed_skills.project",
      "project",
      (one, project) =>
        typeof one.scope === "object" && one.scope.project === project,
    ),
    codingDeployedAt(
      "coding-agent.deployed_skills.account",
      "harness_account",
      (one, account) => one.account === account,
    ),
  ],
};
