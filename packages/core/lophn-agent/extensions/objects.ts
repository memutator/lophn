import { codingDeployedSkillsSetting } from "../../../protocol/lophn-agent/skill-settings.ts";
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

export const SKILL_DEPLOYMENT_SETTINGS: ObjectDeclarations = {
  settings: [
    deployedSkills(
      "lophn-agent.extensions.deployed_skills",
      globalDeployedSkillsSetting,
    ),
    deployedSkills("coding-agent.deployed_skills", codingDeployedSkillsSetting),
  ],
};
