import { codingDeployedSkillsSetting } from "../../../../protocol/lophn-agent/skill-settings.ts";
import {
  approvalSettings,
  migrateShellRulesDataStep,
} from "../../../approvals/mod.ts";
import {
  callPolicySetting,
  diagnosticsTraceSetting,
  teamSetting,
} from "../../../config/setting-declarations.ts";
import {
  destinationsSetting,
  sharedFolderSetting,
} from "../../../folder/destinations.ts";
import { lophnAgentSettings } from "../../../lophn-agent/register.ts";
import { pluginSettings } from "../../../plugins/settings.ts";
import { projectsFolderSetting } from "../../../projects/clone/mod.ts";
import { projectsWorktreesFolderSetting } from "../../../projects/worktrees/mod.ts";
import { appearanceThemesStep } from "./appearance-themes.ts";
import { callPolicyNoAgentsStep } from "./call-policy-no-agents.ts";
import { callPolicyPrivateStep } from "./call-policy-private.ts";
import { codingGuiFlagStep } from "./coding-gui-flag.ts";
import type { WiringFactory } from "./context.ts";
import { placesDefaultOnStep } from "./places-default-on.ts";
import { sharedAppsSettingDropStep } from "./share-requests-retired.ts";

// 각 module이 선언한 설정을 `settingDeclarations` 칸에 모으고 call 정책과 권한 설정의 data step을 낸다. config wiring이 build에서 읽으므로 그보다 앞에 둔다.
export const settingDeclarationsWiring: WiringFactory = () => ({
  name: "setting-declarations",
  dataSteps: [
    callPolicyPrivateStep,
    placesDefaultOnStep,
    appearanceThemesStep,
    codingGuiFlagStep,
    sharedAppsSettingDropStep,
    migrateShellRulesDataStep,
    callPolicyNoAgentsStep,
  ],
  prepare(ctx) {
    ctx.provide("settingDeclarations", [
      ...lophnAgentSettings,
      ...approvalSettings,
      ...pluginSettings,
      codingDeployedSkillsSetting,
      callPolicySetting,
      teamSetting,
      diagnosticsTraceSetting,
      projectsFolderSetting,
      projectsWorktreesFolderSetting,
      destinationsSetting(ctx.root.path),
      sharedFolderSetting(ctx.root.path),
    ]);
  },
});
