import { ok } from "../../../../base/mod.ts";
import { codingDeployedSkillsSetting } from "../../../../protocol/lophn-agent/skill-settings.ts";
import {
  approvalSettings,
  migrateShellRulesDataStep,
} from "../../../approvals/mod.ts";
import {
  diagnosticsTraceSetting,
  teamSetting,
} from "../../../config/setting-declarations.ts";
import { agentContactsSetting } from "../../../contacts/book.ts";
import {
  destinationsSetting,
  sharedFolderSetting,
} from "../../../folder/destinations.ts";
import { lophnAgentSettings } from "../../../lophn-agent/register.ts";
import { pluginSettings } from "../../../plugins/settings.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import {
  appearanceThemeStyleStep,
  appearanceThemeSurfacesStep,
  appearanceThemesStep,
} from "./appearance-themes.ts";
import { dropRetiredPolicySettingStep } from "./call-policy-drop.ts";
import { codingGuiFlagStep } from "./coding-gui-flag.ts";
import type { WiringFactory } from "./context.ts";
import { dropRetiredModelAttemptsSettingStep } from "./model-attempts-drop.ts";
import { placesDefaultOnStep } from "./places-default-on.ts";
import { dropRetiredProjectsSettingsStep } from "./projects-settings-drop.ts";
import { sharedAppsSettingDropStep } from "./share-requests-retired.ts";

// 이미 적용한 data root가 id를 기록하고 있어 목록에서 뺄 수 없는 옛 data step이다. 설정 key는 `settings.call-policy-drop`이 지운다.
const retired = (id: string): DataStep => ({
  id,
  run: () => Promise.resolve(ok(undefined)),
});

// 각 module이 선언한 설정을 `settingDeclarations` 칸에 모으고 설정 data step을 낸다. config wiring이 build에서 읽으므로 그보다 앞에 둔다.
export const settingDeclarationsWiring: WiringFactory = () => ({
  name: "setting-declarations",
  dataSteps: [
    retired("settings.call-policy-private"),
    placesDefaultOnStep,
    appearanceThemesStep,
    codingGuiFlagStep,
    sharedAppsSettingDropStep,
    migrateShellRulesDataStep,
    retired("settings.call-policy-no-agents"),
    dropRetiredPolicySettingStep,
    dropRetiredModelAttemptsSettingStep,
    dropRetiredProjectsSettingsStep,
    appearanceThemeStyleStep,
    appearanceThemeSurfacesStep,
  ],
  prepare(ctx) {
    ctx.provide("settingDeclarations", [
      ...lophnAgentSettings,
      ...approvalSettings,
      ...pluginSettings,
      codingDeployedSkillsSetting,
      teamSetting,
      agentContactsSetting,
      diagnosticsTraceSetting,
      destinationsSetting(ctx.root.path),
      sharedFolderSetting(ctx.root.path),
    ]);
  },
});
