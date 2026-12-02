// Settings › Coding agents의 skill 배포 칸. skill(앱 skill이나 lophn skill)을 고르고, 받을 coding agent(즐겨찾기)를 고르고,
// 어디에(user, project 하나) 둘지, 어느 계정에 둘지(기본 모두)를 골라 [Deploy]하면 배포 기록이 선다. 사본은 hook이 놓인 coding agent의
// skill 폴더에 놓인다(`lophn harness sync-skills`). 아래 표가 배포 기록이고 줄마다 거둘 수 있다.

import { t } from "@lophn/i18n";
import {
  Checkbox,
  FieldContext,
  SearchFilter,
  SegmentedControl,
  Select,
} from "@lophn/ui/input";
import { Popover } from "@lophn/ui/overlay";
import { Button, Icon } from "@lophn/ui/primitives";
import { Fragment, type ReactNode, useId, useMemo, useState } from "react";
import type { HarnessId } from "../../../../../protocol/coding-agent/harness-id.ts";
import type { HarnessDeployment } from "../../../../../protocol/lophn-agent/skill-settings.ts";
import { skillsRead } from "../../../../../protocol/lophn-agent/skill-settings.ts";
import { projectApi } from "../../../../../protocol/projects/project-api.ts";
import { actionIcons, commonIcons } from "../../../icons/mod.ts";
import { HarnessIcon } from "../../../parts/harnesses/harness-icon.tsx";
import {
  appSkillName,
  type SkillChoice,
  skillKey,
  skillMachineName,
  useSkillCatalog,
} from "../../../parts/skills/catalog.ts";
import {
  DeploymentSkillDocument,
  SkillNameButton,
} from "../../../parts/skills/document.tsx";
import { SkillPicker } from "../../../parts/skills/picker.tsx";
import { useCoreRead } from "../../connection/core-read.ts";
import styles from "../settings.module.css";
import {
  ACCOUNT_HARNESS,
  type DefaultAccountLabels,
  type HarnessAccount,
  useHarnessAccountCatalog,
} from "./harness-accounts.ts";
import { shown } from "./model.ts";
import own from "./skill-deploy.module.css";
import {
  accountText,
  readsAccountFolder,
  scopeText,
  withDeployed,
} from "./skill-deploy-model.ts";
import type { HarnessHookView, HarnessSettingsView } from "./source.ts";

interface SkillDeploySectionProps {
  readonly harnesses: readonly HarnessSettingsView[];
  readonly hooks: readonly HarnessHookView[];
  readonly records: readonly HarnessDeployment[];
  /** 즐겨찾기된 coding agent id 목록. skill 배포 대상은 이 목록에서만 고른다. */
  readonly favorites?: readonly HarnessId[];
  /** 바꾼 새 목록. 저장은 부르는 쪽이 한다. */
  readonly onChange: (next: readonly HarnessDeployment[]) => void;
}

export function SkillDeploySection({
  harnesses,
  hooks,
  records,
  favorites = [],
  onChange,
}: SkillDeploySectionProps): ReactNode {
  const { accounts, defaultLabels } = useHarnessAccountCatalog();
  const projects = useCoreRead(projectApi.list, {
    status: "active",
    limit: Number.MAX_SAFE_INTEGER,
  });
  const projectList =
    projects.loaded.state === "ready" ? projects.loaded.value.projects : [];
  const projectName = (id: string) =>
    projectList.find((one) => one.id === id)?.name ?? id;
  const catalog = useSkillCatalog();
  const listed = useCoreRead(skillsRead, {}).loaded;
  const builtins: SkillChoice[] =
    listed.state !== "ready"
      ? []
      : listed.value.skills
          .filter((row) => row.source === "builtin")
          .map((row) => ({
            source: { kind: "lophn", skill: row.name },
            label: `lophn / ${row.name}`,
            description: row.description,
          }));
  const choices = [...builtins, ...catalog.choices];
  const [preview, setPreview] = useState<string | null>(null);
  const [skill, setSkill] = useState<string | null>(null);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [where, setWhere] = useState<"user" | "project">("user");
  const [project, setProject] = useState<string | null>(null);
  const [account, setAccount] = useState<string>("all");
  const projectFieldId = useId();
  const accountFieldId = useId();

  // 즐겨찾기된 제품만 고를 수 있고, 그 가운데 찾은 제품이 앞이다.
  const favoriteSet = useMemo(() => new Set<string>(favorites), [favorites]);
  const favorited = useMemo(
    () =>
      harnesses
        .filter((h) => favoriteSet.has(h.harness_id))
        .sort((a, b) => Number(shown(b)) - Number(shown(a))),
    [harnesses, favoriteSet],
  );
  const effectivePicked = useMemo(
    () => picked.filter((id) => favoriteSet.has(id)),
    [picked, favoriteSet],
  );

  const accountOptions = pickedAccounts(effectivePicked, accounts);
  const choice = choices.find((one) => skillKey(one.source) === skill) ?? null;
  const chosenProject =
    where === "project" ? (project ?? projectList[0]?.id ?? null) : null;
  const ready =
    choice !== null &&
    effectivePicked.length > 0 &&
    (where === "user" || chosenProject !== null);

  const deploy = () => {
    if (choice === null) return;
    const scope: HarnessDeployment["scope"] =
      where === "user" ? "user" : { project: chosenProject as never };
    onChange(
      withDeployed(
        records,
        choice.source,
        effectivePicked,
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
  return (
    <section className={styles.groupBlock} data-deployed-apps="">
      <h2 className={styles.groupTitle}>
        {t("settings.label.coding-deployed-skills")}
      </h2>
      <p className={styles.lineHelp}>
        {t("settings.note.coding-deployed-skills")}
      </p>
      <div className={own.form} data-skill-deploy="">
        <div className={own.fieldRow}>
          <div className={own.pickerField}>
            <span className={styles.lineName}>
              {t("settings.label.coding-skill-pick")}
            </span>
            <SkillPicker
              choices={choices}
              selected={skill}
              onSelect={(picked) => setSkill(skillKey(picked.source))}
              trigger={
                <button
                  type="button"
                  className={own.pickerTrigger}
                  data-skill-picker=""
                  disabled={choices.length === 0}
                >
                  <span
                    className={
                      choice === null ? own.pickerPlaceholder : own.pickerValue
                    }
                  >
                    {choice?.label ??
                      t("settings.placeholder.coding-skill-pick")}
                  </span>
                  <Icon
                    icon={commonIcons.collapse}
                    pixels={14}
                    className={own.pickerChevron}
                  />
                </button>
              }
            />
          </div>
          <div
            className={own.pickerField}
            role="group"
            aria-label={t("settings.label.coding-skill-harnesses")}
          >
            <span className={styles.lineName}>
              {t("settings.label.coding-skill-harnesses")}
            </span>
            <HarnessPicker
              harnesses={favorited}
              picked={effectivePicked}
              onChange={setPicked}
            />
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
            <FieldContext.Provider
              value={{ id: projectFieldId, invalid: false }}
            >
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
            </FieldContext.Provider>
          ) : null}
          {where === "user" && accountOptions.length > 0 ? (
            <FieldContext.Provider
              value={{ id: accountFieldId, invalid: false }}
            >
              <Select
                size="sm"
                options={[
                  {
                    value: "all",
                    label: t("settings.label.coding-account-all"),
                  },
                  {
                    value: "default",
                    label: defaultSkillAccountOptionLabel(
                      effectivePicked,
                      defaultLabels,
                    ),
                  },
                  ...accountOptions.map((one) => ({
                    value: one.id,
                    label: one.label ?? one.email,
                  })),
                ]}
                value={account}
                onValueChange={setAccount}
              />
            </FieldContext.Provider>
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
                const accountName = accountText(
                  record,
                  accounts,
                  defaultLabels,
                );
                const key = JSON.stringify(record);
                const source = record.source;
                const sourceName =
                  source.kind === "lophn"
                    ? "lophn"
                    : [
                        appSkillName(catalog, source) ??
                          t("settings.label.coding-app-gone"),
                        skillMachineName(catalog, source),
                      ]
                        .filter(Boolean)
                        .join(" · ");
                return (
                  <Fragment key={key}>
                    <tr
                      data-deployed={`${record.harness}/${record.source.skill}`}
                    >
                      <td>
                        <SkillNameButton
                          expanded={preview === key}
                          onClick={() =>
                            setPreview(preview === key ? null : key)
                          }
                        >
                          {`${sourceName} / ${source.skill}`}
                        </SkillNameButton>
                      </td>
                      <td>{labelOf(record.harness)}</td>
                      <td>
                        {scopeText(record.scope, projectName)}
                        {accountName === null ? null : (
                          <span className={styles.caption}>
                            {" "}
                            · {accountName}
                          </span>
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
                    {preview === key ? (
                      <tr>
                        <td colSpan={5}>
                          <DeploymentSkillDocument source={source} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function HarnessPicker({
  harnesses,
  picked,
  onChange,
}: {
  harnesses: readonly HarnessSettingsView[];
  picked: readonly string[];
  onChange: (next: readonly string[]) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  if (harnesses.length === 0) {
    return (
      <p className={styles.lineHelp} data-skill-harnesses-empty="">
        {t("settings.empty.coding-skill-no-favorites")}
      </p>
    );
  }

  const filtered =
    needle === ""
      ? harnesses
      : harnesses.filter(
          (one) =>
            one.label.toLowerCase().includes(needle) ||
            one.harness_id.toLowerCase().includes(needle),
        );

  const summary =
    picked.length === 0
      ? null
      : picked.length <= 2
        ? picked
            .map(
              (id) =>
                harnesses.find((one) => one.harness_id === id)?.label ?? id,
            )
            .join(", ")
        : t("settings.label.coding-skill-harnesses-count", {
            count: picked.length,
          });

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
      placement="corner"
      trigger={
        <button
          type="button"
          className={own.pickerTrigger}
          data-skill-harnesses=""
        >
          <span className={own.pickerValue}>
            {summary === null ? (
              <span className={own.pickerPlaceholder}>
                {t("settings.placeholder.coding-skill-harnesses")}
              </span>
            ) : (
              <span>{summary}</span>
            )}
          </span>
          <Icon
            icon={commonIcons.collapse}
            pixels={14}
            className={own.pickerChevron}
          />
        </button>
      }
    >
      <div className={own.pickerPanel}>
        <div className={own.pickerSearch}>
          <SearchFilter value={query} onChange={setQuery} />
        </div>
        <div className={own.pickerList}>
          {filtered.length === 0 ? (
            <p className={own.pickerEmpty}>
              {t("settings.empty.coding-skill-harness-search")}
            </p>
          ) : (
            filtered.map((harness) => {
              const checked = picked.includes(harness.harness_id);
              return (
                <label
                  key={harness.harness_id}
                  className={own.harnessOption}
                  data-harness-option={harness.harness_id}
                >
                  <Checkbox
                    size="sm"
                    label=""
                    checked={checked}
                    onCheckedChange={(on) =>
                      onChange(
                        on
                          ? [...picked, harness.harness_id]
                          : picked.filter((id) => id !== harness.harness_id),
                      )
                    }
                  />
                  <span className={own.harnessLabel}>
                    <HarnessIcon
                      harness={harness.harness_id}
                      list={[harness]}
                      size={16}
                    />
                    <span>{harness.label}</span>
                  </span>
                </label>
              );
            })
          )}
        </div>
        <div className={own.pickerFooter}>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onChange(harnesses.map((one) => one.harness_id))}
          >
            {t("common.button.select-all")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onChange([])}>
            {t("common.button.clear")}
          </Button>
        </div>
      </div>
    </Popover>
  );
}

function defaultSkillAccountOptionLabel(
  picked: readonly string[],
  defaultLabels: DefaultAccountLabels,
): string {
  const harnesses = new Set(
    picked.filter(readsAccountFolder).map((id) => ACCOUNT_HARNESS[id]),
  );
  if (harnesses.size === 1) {
    const [only] = harnesses;
    if (only !== undefined && defaultLabels[only] !== undefined) {
      return defaultLabels[only]!;
    }
  }
  return t("settings.label.coding-skill-account-default");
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
