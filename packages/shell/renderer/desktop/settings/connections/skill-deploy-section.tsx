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
import { type ReactNode, useId, useMemo, useState } from "react";
import type { HarnessId } from "../../../../../protocol/coding-agent/harness-id.ts";
import type { HarnessDeployment } from "../../../../../protocol/lophn-agent/skill-settings.ts";
import { projectApi } from "../../../../../protocol/projects/project-api.ts";
import { AppTabIcon } from "../../../app-frame/app-icon.tsx";
import { actionIcons, commonIcons } from "../../../icons/mod.ts";
import { HarnessIcon } from "../../../parts/harnesses/harness-icon.tsx";
import type { DeployableList } from "../../../workspace/agents/views.ts";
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
  type LophnSkillChoice,
  readsAccountFolder,
  scopeText,
  type SkillChoice,
  skillChoices,
  withDeployed,
} from "./skill-deploy-model.ts";
import type { HarnessHookView, HarnessSettingsView } from "./source.ts";

interface SkillDeploySectionProps {
  readonly harnesses: readonly HarnessSettingsView[];
  readonly hooks: readonly HarnessHookView[];
  readonly records: readonly HarnessDeployment[];
  /** 즐겨찾기된 coding agent id 목록. skill 배포 대상은 이 목록에서만 고른다. */
  readonly favorites?: readonly HarnessId[];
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
  favorites = [],
  deployable,
  lophn,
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
  const choices = useMemo(
    () => skillChoices(lophn, deployable),
    [lophn, deployable],
  );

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
  const choice = choices.find((one) => one.id === skill) ?? null;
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
        choice,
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
        <div className={own.fieldRow}>
          <div className={own.pickerField}>
            <span className={styles.lineName}>
              {t("settings.label.coding-skill-pick")}
            </span>
            <SkillPicker
              choices={choices}
              selected={choice}
              onSelect={setSkill}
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

interface AppSkillGroup {
  readonly app: string;
  readonly appName: string;
  readonly items: readonly SkillChoice[];
}

function SkillPicker({
  choices,
  selected,
  onSelect,
}: {
  choices: readonly SkillChoice[];
  selected: SkillChoice | null;
  onSelect: (id: string) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (needle === "") return choices;
    return choices.filter(
      (one) =>
        one.skill.toLowerCase().includes(needle) ||
        one.description.toLowerCase().includes(needle) ||
        (one.appName?.toLowerCase().includes(needle) ??
          "lophn".includes(needle)),
    );
  }, [choices, needle]);

  const lophnGroup = filtered.filter((one) => one.source.kind === "lophn");
  const appGroups = useMemo(() => {
    const byApp = new Map<string, AppSkillGroup>();
    for (const one of filtered) {
      if (one.source.kind !== "app") continue;
      const existing = byApp.get(one.source.app);
      if (existing !== undefined) {
        byApp.set(one.source.app, {
          ...existing,
          items: [...existing.items, one],
        });
      } else {
        byApp.set(one.source.app, {
          app: one.source.app,
          appName: one.appName ?? one.source.app,
          items: [one],
        });
      }
    }
    return [...byApp.values()];
  }, [filtered]);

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
          data-skill-picker=""
        >
          <span className={own.pickerValue}>
            {selected === null ? (
              <span className={own.pickerPlaceholder}>
                {t("settings.placeholder.coding-skill-pick")}
              </span>
            ) : (
              <>
                {selected.source.kind === "app" ? (
                  <AppTabIcon app={selected.source.app} machine={null} />
                ) : null}
                <span>{selected.label}</span>
              </>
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
        <div className={own.pickerList} role="listbox">
          {lophnGroup.length === 0 && appGroups.length === 0 ? (
            <p className={own.pickerEmpty}>
              {t("settings.empty.coding-skill-search")}
            </p>
          ) : null}
          {lophnGroup.length > 0 ? (
            <>
              <div className={own.groupHeader}>
                <span>{t("settings.label.coding-skill-group-lophn")}</span>
              </div>
              {lophnGroup.map((one) => (
                <SkillOptionRow
                  key={one.id}
                  choice={one}
                  selected={selected?.id === one.id}
                  onSelect={() => {
                    onSelect(one.id);
                    setOpen(false);
                  }}
                />
              ))}
            </>
          ) : null}
          {appGroups.map((group) => (
            <div key={group.app}>
              <div className={own.groupHeader}>
                <AppTabIcon app={group.app} machine={null} />
                <span>{group.appName}</span>
              </div>
              {group.items.map((one) => (
                <SkillOptionRow
                  key={one.id}
                  choice={one}
                  selected={selected?.id === one.id}
                  onSelect={() => {
                    onSelect(one.id);
                    setOpen(false);
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </Popover>
  );
}

function SkillOptionRow({
  choice,
  selected,
  onSelect,
}: {
  choice: SkillChoice;
  selected: boolean;
  onSelect: () => void;
}): ReactNode {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-selected={selected ? "true" : undefined}
      data-skill-option={choice.id}
      className={own.skillOption}
      onClick={onSelect}
    >
      <span className={own.skillOptionText}>
        <span className={own.skillOptionName}>{choice.skill}</span>
        {choice.description !== "" ? (
          <span className={own.skillOptionDesc}>{choice.description}</span>
        ) : null}
      </span>
      {selected ? (
        <Icon
          icon={actionIcons.confirm}
          pixels={14}
          className={own.skillCheck}
        />
      ) : null}
    </button>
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
