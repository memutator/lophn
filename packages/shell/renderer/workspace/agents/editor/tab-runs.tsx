// Runs on 탭(무엇으로 도나): runtime(lophn·custom·즐겨찾기 harness), model(lophn은 provider picker, harness는 CLI catalog picker),
// 받고 내는 것. 즐겨찾기 밖 지원 harness는 보조 menu로 고를 수 있고, 이미 저장된 runtime은 즐겨찾기에서 빠져도 보존한다.
import { t } from "@lophn/i18n";
import { Field, Input, SegmentedControl, Select } from "@lophn/ui/input";
import { Menu, MenuIcon } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import { useState } from "react";

import {
  DEFAULT_HARNESS_CHOICE,
  type HarnessRuntime,
  harnessChoiceKeySchema,
  isHarnessRuntime,
} from "../../../../../protocol/lophn-agent/agent-values.ts";
import { useFollowedRead } from "../../../desktop/connection/core-read.ts";
import { DEFAULT_CODING_PREFS } from "../../../desktop/settings/connections/prefs.ts";
import { commonIcons } from "../../../icons/mod.ts";
import { HarnessIcon } from "../../../parts/harnesses/harness-icon.tsx";
import {
  type HarnessList,
  harnessOfRuntime,
  runtimeChoices,
} from "../../../parts/harnesses/harnesses.ts";
import { useHarnesses } from "../../../parts/harnesses/use-harnesses.tsx";
import { runtimeLabel } from "../agent-glance.tsx";
import type {
  AgentDraft,
  AgentsSource,
  CodingChoices,
  ModelsView,
} from "../source.ts";
import styles from "./agent-editor.module.css";
import {
  type AgentFacts,
  type FormProps,
  issuesOf,
  withField,
} from "./editor-model.ts";
import { Group, Issues } from "./form-kit.tsx";
import { ModalityToggles } from "./modality-toggles.tsx";
import {
  HarnessModelField,
  type HarnessModelFieldSource,
  ModelField,
  type ModelFieldSource,
} from "./model-field.tsx";

type RunsTabSource = ModelFieldSource &
  HarnessModelFieldSource &
  Pick<AgentsSource, "codingChoices">;

interface RunsTabProps extends FormProps {
  readonly facts: AgentFacts;
  readonly models: ModelsView | null;
  readonly workspace: string | null;
  /** Model 칸과 runtime 즐겨찾기·harness catalog를 읽는 통로. */
  readonly source: RunsTabSource;
}

/**
 * 기본 runtime 선택지: 즐겨찾기한 지원 harness(즐겨찾기 순) + 지금 저장된 runtime이 즐겨찾기 밖이어도 보존한다.
 * 나머지 지원 harness는 감지된 것을 먼저 두고 보조 menu에 넣는다.
 */
function partitionHarnesses(
  choices: CodingChoices,
  current: AgentFacts["runtime"],
  list: HarnessList,
): {
  readonly primary: readonly HarnessRuntime[];
  readonly more: readonly HarnessRuntime[];
} {
  const options = runtimeChoices(list);
  const primary: HarnessRuntime[] = [];
  for (const harness of choices.favorites) {
    const rt = options.find((one) => one.harness === harness)?.runtime;
    if (rt !== undefined && !primary.includes(rt)) primary.push(rt);
  }
  if (isHarnessRuntime(current) && !primary.includes(current)) {
    primary.push(current);
  }
  const rest = options.filter((one) => !primary.includes(one.runtime));
  const detectedSet = new Set(choices.detected);
  const more = [
    ...rest.filter((one) => detectedSet.has(one.harness)),
    ...rest.filter((one) => !detectedSet.has(one.harness)),
  ].map((one) => one.runtime);
  return { primary, more };
}

const DEFAULT_CHOICES: CodingChoices = {
  favorites: DEFAULT_CODING_PREFS.favorites,
  detected: [],
};

export function RunsTab(props: RunsTabProps) {
  const { detail, definition, facts, models, workspace, onChange } = props;
  const { lophn, coding, runtime, harness } = facts;
  const [newChoice, setNewChoice] = useState("");
  const savedChoices = definition.harness_choices ?? {};
  const choiceKey = newChoice.trim();
  const canAddChoice =
    harnessChoiceKeySchema.safeParse(choiceKey).success &&
    choiceKey !== DEFAULT_HARNESS_CHOICE &&
    !Object.hasOwn(savedChoices, choiceKey);
  const issues = (name: Parameters<typeof issuesOf>[1]) =>
    issuesOf(props.issues, name);

  const choicesRead = useFollowedRead(
    () => props.source.codingChoices(),
    ["settings"],
    "",
  ).loaded;
  const choices =
    choicesRead.state === "ready" ? choicesRead.value : DEFAULT_CHOICES;
  const list = useHarnesses();
  const { primary, more } = partitionHarnesses(choices, runtime, list);

  const runtimeOptions = [
    { value: "lophn", label: t("agents.label.runtime-lophn") },
    { value: "custom", label: t("agents.label.runtime-custom") },
    ...primary.map((one) => ({
      value: one,
      label: runtimeLabel(one, list),
    })),
  ].map((one) => ({ ...one, disabled: coding }));

  // runtime을 바꾸면 새 runtime이 허용하지 않거나 뜻이 달라지는 칸(model, harness_config, tools, skills)을 함께 비운다.
  const setRuntime = (picked: string) => {
    if (picked === runtime) return;
    const next: Record<string, unknown> = { ...definition };
    if (isHarnessRuntime(picked as never)) {
      next.runtime = picked;
      delete next.model;
      delete next.tools;
      delete next.skills;
      delete next.harness_config;
    } else if (picked === "custom") {
      next.runtime = "custom";
      delete next.harness_config;
      delete next.open;
      delete next.harness_choices;
      delete next.default_harness_choice;
    } else {
      delete next.runtime;
      delete next.harness_config;
      delete next.open;
      delete next.harness_choices;
      delete next.default_harness_choice;
      delete next.tools;
      delete next.skills;
    }
    onChange(next as unknown as AgentDraft);
  };

  // 위 층이 정한 값을 따를 때 보이는 따르기 선택지.
  const inherited = detail.inheritedModel;
  const layer = inherited?.source === "project" ? "project" : "global";
  const inheritLabel =
    inherited === null
      ? t("project-workspace.label.agent-editor-model-unset")
      : t("agents.label.model-inherit", {
          layer,
          model: inherited.value.model_name,
        });

  return (
    <div className={styles.form}>
      {lophn ? null : (
        <Group name="runtime" heading={t("agents.heading.runtime")}>
          <SegmentedControl
            size="sm"
            label={t("agents.label.runtime")}
            value={runtime}
            options={runtimeOptions}
            onValueChange={setRuntime}
          />
          {!coding && more.length > 0 ? (
            <div className={styles.runtimeMoreRow} data-more-harnesses="">
              <Menu
                trigger={
                  <Button
                    size="sm"
                    variant="ghost"
                    trailingIcon={commonIcons.collapse}
                    data-action="more-harnesses"
                  >
                    {t("agents.button.more-harnesses")}
                  </Button>
                }
                items={more.map((one) => ({
                  id: one,
                  label: runtimeLabel(one, list),
                  data: { "data-more-runtime": one },
                  leading: (
                    <MenuIcon>
                      <HarnessIcon
                        harness={harnessOfRuntime(list, one)}
                        list={list}
                        size={14}
                      />
                    </MenuIcon>
                  ),
                }))}
                onSelect={(id) => setRuntime(id)}
              />
              <span className={styles.note}>
                {t("agents.notice.runtime-favorites-help")}
              </span>
            </div>
          ) : null}
          <p className={styles.note}>
            {coding
              ? t("agents.notice.fixed-coding")
              : t("agents.notice.runtime-help")}
          </p>
          <Issues issues={issues("runtime")} />
        </Group>
      )}

      {harness && isHarnessRuntime(runtime) ? (
        <>
          <HarnessModelField
            runtime={runtime}
            harness={harnessOfRuntime(list, runtime)}
            workspace={workspace}
            source={props.source}
            value={definition.harness_config}
            onChange={(next) =>
              onChange(withField(definition, "harness_config", next))
            }
          />
          <Issues issues={issues("model")} />
          {coding ? null : (
            <Group name="runtime" heading={t("agents.heading.harness-choices")}>
              {Object.entries(savedChoices).map(([key, choice]) => (
                <Group key={key} name="runtime" heading={key}>
                  <Field label={t("agents.label.harness")}>
                    <Select
                      value={choice.harness}
                      options={[
                        ...new Set([choice.harness, ...primary, ...more]),
                      ].map((one) => ({
                        value: one,
                        label: runtimeLabel(one, list),
                      }))}
                      onValueChange={(picked) =>
                        onChange(
                          withField(definition, "harness_choices", {
                            ...savedChoices,
                            [key]: { harness: picked },
                          }),
                        )
                      }
                    />
                  </Field>
                  <HarnessModelField
                    runtime={choice.harness}
                    harness={harnessOfRuntime(list, choice.harness)}
                    workspace={workspace}
                    source={props.source}
                    value={choice.config}
                    onChange={(config) =>
                      onChange(
                        withField(definition, "harness_choices", {
                          ...savedChoices,
                          [key]: { ...choice, config },
                        }),
                      )
                    }
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const remaining = { ...savedChoices };
                      delete remaining[key];
                      const updated = withField(
                        definition,
                        "harness_choices",
                        remaining,
                      );
                      onChange(
                        definition.default_harness_choice === key
                          ? withField(
                              updated,
                              "default_harness_choice",
                              undefined,
                            )
                          : updated,
                      );
                    }}
                  >
                    {t("agents.button.remove-harness-choice")}
                  </Button>
                </Group>
              ))}
              {Object.keys(savedChoices).length === 0 ? null : (
                <Field label={t("agents.label.default-harness-choice")}>
                  <Select
                    value={
                      definition.default_harness_choice ??
                      DEFAULT_HARNESS_CHOICE
                    }
                    options={[
                      {
                        value: DEFAULT_HARNESS_CHOICE,
                        label: t("agents.label.primary-harness-choice"),
                      },
                      ...Object.keys(savedChoices).map((key) => ({
                        value: key,
                        label: key,
                      })),
                    ]}
                    onValueChange={(picked) =>
                      onChange(
                        withField(
                          definition,
                          "default_harness_choice",
                          picked === DEFAULT_HARNESS_CHOICE
                            ? undefined
                            : picked,
                        ),
                      )
                    }
                  />
                </Field>
              )}
              <Field
                label={t("agents.label.harness-choice-name")}
                help={t("agents.notice.harness-choice-name")}
              >
                <div className={styles.runtimeMoreRow}>
                  <Input
                    value={newChoice}
                    maxLength={48}
                    onChange={(event) =>
                      setNewChoice(event.currentTarget.value)
                    }
                  />
                  <Button
                    size="sm"
                    disabled={!canAddChoice}
                    onClick={() => {
                      if (!canAddChoice) return;
                      onChange(
                        withField(definition, "harness_choices", {
                          ...savedChoices,
                          [choiceKey]: {
                            harness: runtime,
                            config: definition.harness_config,
                          },
                        }),
                      );
                      setNewChoice("");
                    }}
                  >
                    {t("agents.button.add-harness-choice")}
                  </Button>
                </div>
              </Field>
            </Group>
          )}
          <Group name="open" heading={t("agents.heading.session-open")}>
            <SegmentedControl
              size="sm"
              label={t("agents.label.session-open")}
              value={definition.open ?? (coding ? "tab" : "background")}
              options={[
                { value: "tab", label: t("agents.label.session-open-tab") },
                {
                  value: "background",
                  label: t("agents.label.session-open-background"),
                },
              ]}
              onValueChange={(picked) => {
                const defaultOpen = coding ? "tab" : "background";
                onChange(
                  withField(
                    definition,
                    "open",
                    picked === defaultOpen ? undefined : picked,
                  ),
                );
              }}
            />
            <p className={styles.note}>
              {t("agents.notice.session-open-help")}
            </p>
            <Issues issues={issues("open")} />
          </Group>
        </>
      ) : (
        <div className={styles.group} data-field="model">
          <ModelField
            models={models}
            source={props.source}
            label={t("project-workspace.heading.agent-editor-model")}
            inheritLabel={inheritLabel}
            inherited={inherited?.value ?? null}
            value={definition.model ?? null}
            layer={
              definition.model === undefined
                ? (inherited?.source ?? null)
                : "agent"
            }
            overrideNote={t("agents.label.model-overrides", { layer })}
            onChange={(choice) =>
              onChange(withField(definition, "model", choice ?? undefined))
            }
          />
          <Issues issues={issues("model")} />
          <p className={styles.note}>
            {t("project-workspace.notice.agent-editor-model-help")}
          </p>
        </div>
      )}

      <Group name="modality" heading={t("agents.heading.modality")}>
        <ModalityToggles
          definition={definition}
          onChange={(modality) =>
            onChange(withField(definition, "modality", modality))
          }
        />
        <p className={styles.note}>{t("agents.notice.modality-help")}</p>
        <Issues issues={issues("modality")} />
      </Group>
    </div>
  );
}
