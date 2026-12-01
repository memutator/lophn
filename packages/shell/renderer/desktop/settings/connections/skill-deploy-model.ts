// Settings › Coding agents의 skill 배포 칸의 순수 계산: 고를 수 있는 skill, 고른 것으로 만드는 기록, 기록 한 줄의 글.
import { t } from "@lophn/i18n";

import { adapterOf } from "../../../../../protocol/coding-agent/harness-adapter.ts";
import {
  type HarnessDeployment,
  INITIAL_HARNESS_SKILLS,
  sameHarnessDeployment,
} from "../../../../../protocol/lophn-agent/skill-settings.ts";
import type { DeployableList } from "../../../workspace/agents/views.ts";
import {
  ACCOUNT_HARNESS,
  accountTitle,
  type HarnessAccount,
} from "./harness-accounts.ts";

/** lophn 내장 skill 하나(앞 task 전에는 두 초기 skill의 설명이 없다). */
export interface LophnSkillChoice {
  readonly skill: string;
  readonly description: string;
}

/** 고를 수 있는 skill: lophn skill이 앞이고 앱 skill이 뒤다. `id`는 고르는 칸의 값이다. */
export interface SkillChoice {
  readonly id: string;
  readonly source: HarnessDeployment["source"];
  readonly label: string;
}

export function skillChoices(
  lophn: readonly LophnSkillChoice[] | null,
  apps: DeployableList | null,
): SkillChoice[] {
  const names = new Set([
    ...INITIAL_HARNESS_SKILLS,
    ...(lophn ?? []).map((one) => one.skill),
  ]);
  return [
    ...[...names].map((skill) => ({
      id: `lophn/${skill}`,
      source: { kind: "lophn", skill } as const,
      label: `lophn: ${skill}`,
    })),
    ...(apps ?? []).map((one) => ({
      id: `${one.app}/${one.skill}`,
      source: { kind: "app", app: one.app, skill: one.skill } as const,
      label: `${one.appName}: ${one.skill}`,
    })),
  ];
}

/** 이 harness가 계정 폴더마다 skill을 따로 읽는가(`skills.account_home`이 있고 lophn 계정을 두는 harness). */
export function readsAccountFolder(harness: string): boolean {
  return (
    ACCOUNT_HARNESS[harness] !== undefined &&
    adapterOf(harness)?.skills?.account_home != null
  );
}

/** 고른 harness마다 기록 하나를 만들어 목록에 더한다. 이미 있는 것은 두 번 넣지 않는다. */
export function withDeployed(
  held: readonly HarnessDeployment[],
  choice: SkillChoice,
  harnesses: readonly string[],
  scope: HarnessDeployment["scope"],
  account: HarnessDeployment["account"],
): HarnessDeployment[] {
  const next = [...held];
  for (const harness of harnesses) {
    const record: HarnessDeployment = {
      source: choice.source,
      harness,
      // 계정은 user scope에서만 뜻이 있다.
      scope,
      account:
        scope === "user" && readsAccountFolder(harness) ? account : "all",
    };
    if (!next.some((one) => sameHarnessDeployment(one, record))) {
      next.push(record);
    }
  }
  return next;
}

export function scopeText(
  scope: HarnessDeployment["scope"],
  projectName: (id: string) => string,
): string {
  return scope === "user"
    ? t("settings.label.coding-scope-user")
    : t("settings.label.coding-scope-project", {
        project: projectName(scope.project),
      });
}

export function accountText(
  record: HarnessDeployment,
  accounts: readonly HarnessAccount[],
): string | null {
  if (record.scope !== "user" || !readsAccountFolder(record.harness)) {
    return null;
  }
  if (record.account === "all") return t("settings.label.coding-account-all");
  if (record.account === "default") {
    return t("settings.label.coding-skill-account-default");
  }
  const found = accounts.find((one) => one.id === record.account);
  return found === undefined ? record.account : accountTitle(found);
}
