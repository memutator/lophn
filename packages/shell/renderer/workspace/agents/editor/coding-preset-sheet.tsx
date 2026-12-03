// Coding Preset 5칸 시트(Paseo 스타일): Identity · CLI Harness · Model & Effort · Default Account · When to use (+ Open in).
// 외부 CLI에 효력이 없는 Instructions · Memory · Permission mode · Skills · MCP · Modality와 옛 harness_choices는 두지 않는다.
import { t } from "@lophn/i18n";
import { Field, Input, SegmentedControl, Select } from "@lophn/ui/input";
import { Button } from "@lophn/ui/primitives";
import { useState } from "react";

import type { CleanUpMode } from "../../../../../protocol/base/follow-ups.ts";
import {
  type AgentWorkspace,
  HARNESS_RUNTIMES,
  type HarnessRuntime,
  isHarnessRuntime,
} from "../../../../../protocol/lophn-agent/agent-values.ts";
import { useFollowedRead } from "../../../desktop/connection/core-read.ts";
import {
  ACCOUNT_HARNESS,
  accountTitle,
  defaultAccountLabel,
  SYSTEM_DEFAULT_ACCOUNT,
  useHarnessAccountCatalog,
} from "../../../desktop/settings/connections/harness-accounts.ts";
import { DEFAULT_CODING_PREFS } from "../../../desktop/settings/connections/prefs.ts";
import { actionIcons } from "../../../icons/mod.ts";
import { Avatar, type AvatarLook } from "../../../parts/avatar/avatar.tsx";
import {
  type HarnessList,
  harnessOfRuntime,
  runtimeChoices,
} from "../../../parts/harnesses/harnesses.ts";
import { useHarnesses } from "../../../parts/harnesses/use-harnesses.tsx";
import { scopeLabel } from "../agent-card.tsx";
import { runtimeLabel } from "../agent-glance.tsx";
import { DeleteAgentDialog } from "../delete-agent-dialog.tsx";
import type { AgentDraft, AgentsSource, CodingChoices } from "../source.ts";
import styles from "./agent-editor.module.css";
import {
  type AgentFacts,
  type FormProps,
  issuesOf,
  type Ready,
  withField,
} from "./editor-model.ts";
import { Group, Issues } from "./form-kit.tsx";
import {
  HarnessModelField,
  type HarnessModelFieldSource,
} from "./model-field.tsx";
import { AvatarField } from "./parts.tsx";

const FOLLOW_ACTIVE_ACCOUNT = "__active__";

const DEFAULT_CHOICES: CodingChoices = {
  favorites: DEFAULT_CODING_PREFS.favorites,
  detected: [],
};

/** 설치·즐겨찾기된 harness를 앞에 두고, 지원되는 모든 CLI harness runtime 목록을 돌려준다. */
export function orderedHarnessRuntimes(
  choices: CodingChoices,
  current: string,
  list: HarnessList,
): readonly HarnessRuntime[] {
  const catalog = runtimeChoices(list);
  const all =
    catalog.length > 0
      ? catalog
      : HARNESS_RUNTIMES.map((runtime) => ({
          runtime,
          harness: runtime === "claude-code" ? "claude" : runtime,
          label: runtimeLabel(runtime, list),
        }));
  const detectedSet = new Set(choices.detected);
  const favoriteSet = new Set(choices.favorites);
  const out: HarnessRuntime[] = [];
  const push = (rt: HarnessRuntime) => {
    if (!out.includes(rt)) out.push(rt);
  };
  for (const item of all) {
    if (detectedSet.has(item.harness) || favoriteSet.has(item.harness)) {
      push(item.runtime);
    }
  }
  for (const item of all) push(item.runtime);
  if (isHarnessRuntime(current)) push(current);
  return out;
}

export type CodingPresetSource = HarnessModelFieldSource &
  Pick<AgentsSource, "codingChoices">;

export interface CodingPresetSheetProps extends FormProps {
  readonly facts: AgentFacts;
  readonly workspace: string | null;
  readonly source: CodingPresetSource;
  readonly copyOf: Ready["copyOf"];
  readonly shownAvatar: AvatarLook;
  readonly imageSrc: (image: string) => string;
  readonly onUpload: (file: File) => void;
  readonly onDelete: (cleanUp: CleanUpMode) => void;
}

export function CodingPresetSheet(props: CodingPresetSheetProps) {
  const { detail, definition, facts, workspace, onChange } = props;
  const { fresh, coding } = facts;
  const [askingDelete, setAskingDelete] = useState(false);

  const choicesRead = useFollowedRead(
    () => props.source.codingChoices(),
    ["settings"],
    "",
  ).loaded;
  const choices =
    choicesRead.state === "ready" ? choicesRead.value : DEFAULT_CHOICES;
  const list = useHarnesses();
  const accountCatalog = useHarnessAccountCatalog();

  const runtime: HarnessRuntime = isHarnessRuntime(definition.runtime)
    ? definition.runtime
    : (orderedHarnessRuntimes(choices, "", list)[0] ?? "claude-code");
  const harness = harnessOfRuntime(list, runtime);
  const runtimes = orderedHarnessRuntimes(choices, runtime, list);

  const issues = (name: Parameters<typeof issuesOf>[1]) =>
    issuesOf(props.issues, name);
  const set = (key: Parameters<typeof withField>[1], value: unknown) =>
    onChange(withField(definition, key, value));

  const avatar = definition.avatar ?? detail.effective.avatar.value;
  const name = definition.name ?? detail.effective.name.value;
  const here =
    detail.workspace.kind === "none" || detail.workspace.kind === "home"
      ? null
      : ({
          kind: detail.workspace.kind,
          id: detail.workspace.id,
        } as AgentWorkspace);

  // CLI harness를 바꾸면 이전 CLI의 model과 계정은 비운다.
  const selectRuntime = (picked: string) => {
    if (picked === runtime) return;
    const next: Record<string, unknown> = {
      ...definition,
      runtime: picked,
    };
    delete next.harness_config;
    delete next.harness_account;
    delete next.harness_choices;
    delete next.default_harness_choice;
    onChange(next as unknown as AgentDraft);
  };

  // Claude Code·Codex처럼 다중 계정을 지원하는 harness의 기본 계정 선택지.
  const accountHarness =
    ACCOUNT_HARNESS[harness] ??
    (runtime === "claude-code" || runtime === "codex" ? runtime : undefined);
  const harnessAccounts =
    accountHarness === undefined
      ? []
      : accountCatalog.accounts.filter((one) => one.harness === accountHarness);
  const activeAccount = harnessAccounts.find((one) => one.active);
  const systemLabel = defaultAccountLabel(
    accountHarness,
    accountCatalog.defaultLabels,
  );
  const activeSummary =
    activeAccount !== undefined ? accountTitle(activeAccount) : systemLabel;
  const savedAccount = definition.harness_account;
  const accountOptions =
    accountHarness === undefined && savedAccount === undefined
      ? null
      : (() => {
          const base = [
            {
              value: FOLLOW_ACTIVE_ACCOUNT,
              label:
                accountHarness === undefined
                  ? t("agents.label.account-follow-active")
                  : t("agents.label.account-follow-active-named", {
                      account: activeSummary,
                    }),
            },
            ...(accountHarness === undefined
              ? []
              : [
                  {
                    value: SYSTEM_DEFAULT_ACCOUNT,
                    label: systemLabel,
                  },
                  ...harnessAccounts.map((acc) => ({
                    value: acc.id,
                    label: accountTitle(acc),
                  })),
                ]),
          ];
          if (
            savedAccount !== undefined &&
            !base.some((opt) => opt.value === savedAccount)
          ) {
            base.push({ value: savedAccount, label: savedAccount });
          }
          return base;
        })();

  const defaultOpen = coding ? "tab" : "background";

  return (
    <div className={styles.sheet} data-agent-sheet="coding">
      {props.copyOf === undefined ? null : (
        <p className={styles.note} data-copy-of="">
          {t("agents.notice.copy-draft", { name: props.copyOf.name })}
        </p>
      )}

      <p className={styles.presetNotice} data-preset-external-note="">
        {t("agents.notice.coding-preset-external")}
      </p>

      <div className={styles.form}>
        {/* 1. Identity */}
        {coding ? (
          <Group
            name="avatar"
            heading={t("project-workspace.heading.agent-editor-avatar")}
          >
            <Avatar look={props.shownAvatar} size="lg" />
          </Group>
        ) : (
          <>
            <AvatarField
              value={avatar}
              preview={props.shownAvatar}
              defaultExpanded={false}
              imageSrc={props.imageSrc}
              canUpload={!fresh}
              onChange={(next) => set("avatar", next)}
              onUpload={props.onUpload}
            />
            <Issues issues={issues("avatar")} />
          </>
        )}

        <div data-field="name">
          <Field label={t("project-workspace.label.agent-editor-name")}>
            <Input
              value={name}
              aria-invalid={issues("name").length > 0 || undefined}
              onChange={(event) => set("name", event.currentTarget.value)}
            />
          </Field>
          <Issues issues={issues("name")} />
        </div>

        <div data-field="handle">
          <Field
            label={t("agents.label.handle")}
            help={
              coding
                ? t("agents.notice.fixed-coding")
                : t("agents.notice.handle-help")
            }
          >
            <Input
              value={definition.handle ?? detail.card?.handle ?? ""}
              readOnly={!fresh || coding}
              aria-invalid={issues("handle").length > 0 || undefined}
              onChange={(event) =>
                set(
                  "handle",
                  event.currentTarget.value === ""
                    ? undefined
                    : event.currentTarget.value,
                )
              }
            />
          </Field>
          <Issues issues={issues("handle")} />
        </div>

        {coding ||
        (here === null && definition.workspace === undefined) ? null : (
          <div data-field="workspace">
            <Field
              label={t("agents.label.workspace")}
              help={t("agents.notice.workspace-help")}
            >
              {fresh && here !== null ? (
                <SegmentedControl
                  size="sm"
                  label={t("agents.label.workspace")}
                  value={definition.workspace === undefined ? "global" : "here"}
                  options={[
                    {
                      value: "here",
                      label: scopeLabel(here, props.workspaceName),
                    },
                    { value: "global", label: scopeLabel(null, "") },
                  ]}
                  onValueChange={(choice) =>
                    set("workspace", choice === "here" ? here : undefined)
                  }
                />
              ) : (
                <Input
                  value={scopeLabel(definition.workspace, props.workspaceName)}
                  readOnly
                />
              )}
            </Field>
            <Issues issues={issues("workspace")} />
          </div>
        )}

        {/* 2. CLI Harness */}
        <div data-field="runtime">
          <Field
            label={t("agents.label.cli-harness")}
            help={coding ? t("agents.notice.fixed-coding") : undefined}
          >
            <Select
              value={runtime}
              disabled={coding}
              options={runtimes.map((one) => ({
                value: one,
                label: runtimeLabel(one, list),
              }))}
              onValueChange={selectRuntime}
            />
          </Field>
          <Issues issues={issues("runtime")} />
        </div>

        {/* 3. Model & Effort */}
        <div data-field="model">
          <HarnessModelField
            runtime={runtime}
            harness={harness}
            workspace={workspace}
            source={props.source}
            value={definition.harness_config}
            onChange={(next) => set("harness_config", next)}
          />
          <Issues issues={issues("model")} />
        </div>

        {/* 4. Default Account */}
        {accountOptions === null ? null : (
          <div data-field="harness_account">
            <Field
              label={t("agents.label.default-account")}
              help={t("agents.notice.default-account-help")}
            >
              <Select
                value={savedAccount ?? FOLLOW_ACTIVE_ACCOUNT}
                options={accountOptions}
                onValueChange={(picked) =>
                  set(
                    "harness_account",
                    picked === FOLLOW_ACTIVE_ACCOUNT ? undefined : picked,
                  )
                }
              />
            </Field>
            <Issues issues={issues("harness_account")} />
          </div>
        )}

        {/* 5. When to use / Description + Open in */}
        <div data-field="description">
          <Field
            label={t("agents.label.when-to-use")}
            help={t("agents.notice.when-to-use-help")}
          >
            <Input
              value={definition.description ?? ""}
              aria-invalid={issues("description").length > 0 || undefined}
              onChange={(event) =>
                set(
                  "description",
                  event.currentTarget.value === ""
                    ? undefined
                    : event.currentTarget.value,
                )
              }
            />
          </Field>
          <Issues issues={issues("description")} />
        </div>

        <Group name="open" heading={t("agents.heading.session-open")}>
          <SegmentedControl
            size="sm"
            label={t("agents.label.session-open")}
            value={definition.open ?? defaultOpen}
            options={[
              { value: "tab", label: t("agents.label.session-open-tab") },
              {
                value: "background",
                label: t("agents.label.session-open-background"),
              },
            ]}
            onValueChange={(picked) =>
              set("open", picked === defaultOpen ? undefined : picked)
            }
          />
          <p className={styles.note}>{t("agents.notice.session-open-help")}</p>
          <Issues issues={issues("open")} />
        </Group>

        <p className={styles.note}>{t("agents.notice.stored-in-lophn")}</p>

        {!fresh && !coding && detail.assignment !== null ? (
          <div className={styles.danger}>
            <Button
              icon={actionIcons.delete}
              onClick={() => setAskingDelete(true)}
            >
              {t("agents.button.delete-coding-preset")}
            </Button>
            {askingDelete ? (
              <DeleteAgentDialog
                agentId={detail.assignment}
                name={name}
                onCancel={() => setAskingDelete(false)}
                onConfirm={(cleanUp) => {
                  setAskingDelete(false);
                  props.onDelete(cleanUp);
                }}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
