// Settings › Coding agents의 skill 배포 칸. skill(앱 skill이나 lophn skill)을 고르고, 받을 coding agent를 체크하고, 어디에(user, project 하나) 둘지,
// 어느 계정에 둘지(기본 모두)를 골라 [Deploy]하면 배포 기록이 선다. 사본은 hook이 놓인 coding agent의 skill 폴더에 놓인다(`lophn harness sync-skills`).
// 아래 표가 배포 기록이고 줄마다 거둘 수 있다.

import { t } from "@lophn/i18n";
import { Checkbox, Field, SegmentedControl, Select } from "@lophn/ui/input";
import { Button } from "@lophn/ui/primitives";
import { type ReactNode, useMemo, useState } from "react";
import type { HarnessDeployment } from "../../../../../protocol/lophn-agent/skill-settings.ts";
import { projectApi } from "../../../../../protocol/projects/project-api.ts";
import { actionIcons } from "../../../icons/mod.ts";
import type { DeployableList } from "../../../workspace/agents/views.ts";
import { useCoreRead } from "../../connection/core-read.ts";
import styles from "../settings.module.css";
import {
  ACCOUNT_HARNESS,
  type HarnessAccount,
  useHarnessAccounts,
} from "./harness-accounts.ts";
import { shown } from "./model.ts";
import own from "./skill-deploy.module.css";
import {
  accountText,
  type LophnSkillChoice,
  readsAccountFolder,
  scopeText,
  skillChoices,
  withDeployed,
} from "./skill-deploy-model.ts";
import type { HarnessHookView, HarnessSettingsView } from "./source.ts";

interface SkillDeploySectionProps {
  readonly harnesses: readonly HarnessSettingsView[];
  readonly hooks: readonly HarnessHookView[];
  readonly records: readonly HarnessDeployment[];
  /** 앱 skill. 읽는 중이거나 읽지 못했으면 null이다. */
  readonly deployable: DeployableList | null;
  /** lophn 내장 skill. 읽는 중이거나 읽지 못했으면 null이다. */
  readonly lophn: readonly LophnSkillChoice[] | null;
  /** 바꾼 새 목록. 저장은 부르는 쪽이 한다. */
  readonly onChange: (next: readonly HarnessDeployment[]) => void;
}

export function SkillDeploySection({
  harnesses,
  hooks,
  records,
  deployable,
  lophn,
  onChange,
}: SkillDeploySectionProps): ReactNode {
  const accounts = useHarnessAccounts();
  const projects = useCoreRead(projectApi.list, {
    status: "active",
    limit: Number.MAX_SAFE_INTEGER,
  });
  const projectList =
    projects.loaded.state === "ready" ? projects.loaded.value.projects : [];
  const projectName = (id: string) =>
    projectList.find((one) => one.id === id)?.name ?? id;
  const choices = useMemo(
    () => skillChoices(lophn, deployable),
    [lophn, deployable],
  );

  const [skill, setSkill] = useState<string | null>(null);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [where, setWhere] = useState<"user" | "project">("user");
  const [project, setProject] = useState<string | null>(null);
  const [account, setAccount] = useState<string>("all");

  // 찾은 제품이 앞이다. 못 찾은 제품도 hook이 놓이면 받으므로 고를 수 있다.
  const sorted = [...harnesses].sort(
    (a, b) => Number(shown(b)) - Number(shown(a)),
  );
  const accountOptions = pickedAccounts(picked, accounts);
  const choice = choices.find((one) => one.id === skill) ?? null;
  const chosenProject =
    where === "project" ? (project ?? projectList[0]?.id ?? null) : null;
  const ready =
    choice !== null &&
    picked.length > 0 &&
    (where === "user" || chosenProject !== null);

  const deploy = () => {
    if (choice === null) return;
    const scope: HarnessDeployment["scope"] =
      where === "user" ? "user" : { project: chosenProject as never };
    onChange(
      withDeployed(
        records,
        choice,
        picked,
        scope,
        accountOptions.some((one) => one.id === account)
          ? (account as never)
          : account === "default"
            ? "default"
            : "all",
      ),
    );
    setPicked([]);
  };
  const statusOf = (harness: string) =>
    hooks.find((hook) => hook.harness_id === harness)?.status;
  const labelOf = (harness: string) =>
    harnesses.find((one) => one.harness_id === harness)?.label ?? harness;
  const sourceText = (record: HarnessDeployment): string =>
    record.source.kind === "lophn"
      ? `lophn: ${record.source.skill}`
      : `${
          deployable?.appNames?.get(record.source.app) ??
          t("settings.label.coding-app-gone")
        }: ${record.source.skill}`;

  return (
    <section className={styles.groupBlock} data-deployed-apps="">
      <h2 className={styles.groupTitle}>
        {t("settings.label.coding-deployed-skills")}
      </h2>
      <p className={styles.lineHelp}>
        {t("settings.note.coding-deployed-skills")}
      </p>
      <div className={own.form} data-skill-deploy="">
        <Field label={t("settings.label.coding-skill-pick")}>
          <Select
            size="sm"
            options={choices.map((one) => ({
              value: one.id,
              label: one.label,
            }))}
            value={skill ?? undefined}
            placeholder={t("settings.placeholder.coding-skill-pick")}
            onValueChange={setSkill}
          />
        </Field>
        <div
          role="group"
          aria-label={t("settings.label.coding-skill-harnesses")}
        >
          <span className={styles.lineName}>
            {t("settings.label.coding-skill-harnesses")}
          </span>
          <div className={own.checks} data-skill-harnesses="">
            {sorted.map((harness) => (
              <Checkbox
                key={harness.harness_id}
                size="sm"
                label={harness.label}
                checked={picked.includes(harness.harness_id)}
                onCheckedChange={(on) =>
                  setPicked(
                    on
                      ? [...picked, harness.harness_id]
                      : picked.filter((id) => id !== harness.harness_id),
                  )
                }
              />
            ))}
          </div>
        </div>
        <div className={own.where}>
          <SegmentedControl
            size="sm"
            label={t("settings.label.coding-skill-scope")}
            value={where}
            onValueChange={(next) => setWhere(next as "user" | "project")}
            options={[
              { value: "user", label: t("settings.label.coding-scope-user") },
              {
                value: "project",
                label: t("settings.label.coding-scope-project-pick"),
              },
            ]}
          />
          {where === "project" ? (
            <Select
              size="sm"
              options={projectList.map((one) => ({
                value: one.id,
                label: one.name,
              }))}
              value={chosenProject ?? undefined}
              placeholder={t("settings.placeholder.coding-skill-project")}
              onValueChange={setProject}
            />
          ) : null}
          {where === "user" && accountOptions.length > 0 ? (
            <Select
              size="sm"
              options={[
                {
                  value: "all",
                  label: t("settings.label.coding-account-all"),
                },
                {
                  value: "default",
                  label: t("settings.label.coding-skill-account-default"),
                },
                ...accountOptions.map((one) => ({
                  value: one.id,
                  label: one.label ?? one.email,
                })),
              ]}
              value={account}
              onValueChange={setAccount}
            />
          ) : null}
        </div>
        <div className={own.formEnd}>
          <Button
            icon={actionIcons.add}
            disabled={!ready}
            data-action="deploy-skill"
            onClick={deploy}
          >
            {t("settings.button.coding-skill-deploy")}
          </Button>
        </div>
      </div>
      {records.length === 0 ? (
        <p className={styles.lineHelp} data-deployed-empty="">
          {t("settings.empty.coding-deployed-skills")}
        </p>
      ) : (
        <div className={styles.tableScroll} data-deployed-list="">
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{t("settings.label.coding-skill-pick")}</th>
                <th scope="col">{t("settings.label.coding-col-product")}</th>
                <th scope="col">{t("settings.label.coding-skill-scope")}</th>
                <th scope="col">{t("settings.label.coding-skill-state")}</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {records.map((record) => {
                const state = statusOf(record.harness);
                const accountName = accountText(record, accounts);
                return (
                  <tr
                    key={JSON.stringify(record)}
                    data-deployed={`${record.harness}/${record.source.skill}`}
                  >
                    <td>{sourceText(record)}</td>
                    <td>{labelOf(record.harness)}</td>
                    <td>
                      {scopeText(record.scope, projectName)}
                      {accountName === null ? null : (
                        <span className={styles.caption}> · {accountName}</span>
                      )}
                    </td>
                    <td>
                      <span className={styles.dim}>
                        {state === "installed"
                          ? t("settings.label.coding-skill-active")
                          : t("settings.label.coding-skill-waiting")}
                      </span>
                    </td>
                    <td>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={actionIcons.remove}
                        data-action="undeploy-skill"
                        onClick={() =>
                          onChange(records.filter((one) => one !== record))
                        }
                      >
                        {t("settings.button.coding-skill-undeploy")}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** 고른 harness 가운데 계정 폴더마다 skill을 읽는 것(Claude Code)의 lophn 계정이다. */
function pickedAccounts(
  picked: readonly string[],
  accounts: readonly HarnessAccount[],
): HarnessAccount[] {
  const names = new Set(
    picked.filter(readsAccountFolder).map((id) => ACCOUNT_HARNESS[id]),
  );
  return accounts.filter((one) => names.has(one.harness));
}
