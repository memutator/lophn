// workflow 화면의 새 run 칸. flow.ts와 단계형 정의 모두 한 모양의 입력 폼을 쓴다:
// Title(선택), Task / context note(선언적 inputs가 있으면 선택), Inputs 폼, 그리고 하나로 접힌 Participants & run options.
// 선언적 `inputs`는 제출 직전에 core와 같은 규칙으로 검증한다. 시작이 실패하면 적은 것을 지키고, 성공하면 비운다.

import { t } from "@lophn/i18n";
import {
  Field,
  Input,
  SegmentedControl,
  Select,
  Textarea,
} from "@lophn/ui/input";
import { Tooltip } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import { type MouseEvent, type ReactNode, useState } from "react";

import { DEFAULT_HARNESS_CHOICE } from "../../../protocol/lophn-agent/agent-values.ts";
import {
  PERMISSION_MODES,
  type PermissionMode,
} from "../../../protocol/lophn-agent/turn-values.ts";
import {
  resolveInputDefaults,
  validateWorkflowInputs,
  type WorkflowInputField,
} from "../../../protocol/workflows/inputs.ts";
import { actionIcons, commonIcons } from "../icons/mod.ts";
import { useHarnesses } from "../parts/harnesses/use-harnesses.tsx";
import { runtimeLabel } from "../workspace/agents/agent-glance.tsx";
import { formatHarnessModel } from "../workspace/agents/model-picker-data.ts";
import type {
  CallableAgentOptionView,
  WorkflowEntryView,
} from "../workspace/source.ts";
import { useAccountText } from "./account-text.ts";
import { InputsForm, visibleInputKeys } from "./inputs-form.tsx";
import {
  type FaceOf,
  type RichWorkflowEntryView,
  type RichWorkflowParticipantView,
  whoName,
  whoOf,
  workflowProblemText,
} from "./model.ts";
import styles from "./start-box.module.css";
import type {
  ParticipantHarnessSpec,
  ParticipantModeSpec,
} from "./use-workflow.ts";
import { WhoMark } from "./who.tsx";

type SessionOpenMode = "tab" | "background";

/** 접었다 펴는 설정 칸의 머리 단추와 지금 값 요약. */
function SettingsToggle({
  summary,
  open,
  onToggle,
}: {
  summary: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <span className={styles.settings}>
      {open || summary === "" ? null : (
        <span className={styles.summary}>{summary}</span>
      )}
      <Button
        size="sm"
        variant="ghost"
        icon={commonIcons.settings}
        trailingIcon={open ? commonIcons.collapse : commonIcons.expand}
        aria-expanded={open}
        onClick={onToggle}
        data-settings-toggle=""
      >
        {t("workflow.button.settings")}
      </Button>
    </span>
  );
}

/** 선언 기본값과 현재 입력값이 같은지 비교한다. */
function sameInputDefault(
  field: WorkflowInputField,
  saved: unknown,
  current: unknown,
): boolean {
  if (field.type === "multiselect") {
    const left = Array.isArray(saved) ? saved : [];
    const right = Array.isArray(current) ? current : [];
    return (
      left.length === right.length &&
      left.every((item, index) => item === right[index])
    );
  }
  if (field.type === "boolean") {
    return (saved === true) === (current === true);
  }
  if (saved === undefined) {
    return current === undefined || current === "";
  }
  return Object.is(saved, current);
}

/** 기본값으로 저장할 값으로 정규화한다. 빈 값으로 지웠으면 null(default 삭제), 유효하지 않으면 undefined. */
function defaultPayloadFor(
  field: WorkflowInputField,
  current: unknown,
  callableAgents: readonly CallableAgentOptionView[],
): { valid: true; value: unknown } | { valid: false } {
  if (current === undefined || current === "") {
    if (field.type === "string" || field.type === "text") {
      return current === undefined
        ? { valid: true, value: null }
        : field.default === undefined
          ? { valid: false }
          : { valid: true, value: null };
    }
    return field.default === undefined
      ? { valid: false }
      : { valid: true, value: null };
  }
  const checked = validateWorkflowInputs(
    { field: { ...field, required: false, when: undefined } },
    { field: current },
    callableAgents.length > 0
      ? { callableAgents: new Set(callableAgents.map((item) => item.name)) }
      : {},
  );
  if (!checked.ok) return { valid: false };
  return { valid: true, value: checked.value["field"] ?? null };
}

export function StartBox({
  entry,
  callableAgents = [],
  participantModes = [],
  participantHarnesses = [],
  faceOf,
  onStart,
  onCustomize,
  onSaveDefault,
  onSaveParticipantModeDefault,
}: {
  entry: RichWorkflowEntryView | WorkflowEntryView;
  callableAgents?: readonly CallableAgentOptionView[];
  stepModes?: Readonly<Record<string, PermissionMode>>;
  participantModes?: readonly ParticipantModeSpec[];
  participantHarnesses?: readonly ParticipantHarnessSpec[];
  faceOf?: FaceOf;
  /** 성공하면 true. */
  onStart: (
    text: string,
    step: string | undefined,
    inputs: Record<string, unknown> | undefined,
    options?: {
      readonly title?: string;
      readonly open?: SessionOpenMode;
      readonly stepOpen?: Record<string, SessionOpenMode>;
      readonly stepModes?: Record<string, PermissionMode>;
      readonly participantModes?: Record<string, PermissionMode>;
      readonly participantHarnessChoices?: Record<string, string>;
    },
  ) => Promise<boolean>;
  /** 이번 run에 한해 대화로 수정해 시작할 lophn 세션을 split으로 연다. 없으면 단추를 그리지 않는다. */
  onCustomize?: (() => void) | null;
  /** 바뀐 항목 하나를 workflow.yaml 기본값으로 저장한다. */
  onSaveDefault?: (patch: {
    readonly default_step?: string | null;
    readonly open?: SessionOpenMode | null;
    readonly step_open?: Readonly<Record<string, SessionOpenMode | null>>;
    readonly inputs?: Readonly<Record<string, unknown>>;
  }) => Promise<boolean>;
  onSaveStepModeDefault?: (
    step: string,
    mode: PermissionMode,
  ) => Promise<boolean>;
  /** 참가자 하나의 권한 단계를 `approvals.workflow_modes` 설정에 기본값으로 저장한다. */
  onSaveParticipantModeDefault?: (
    key: string,
    mode: PermissionMode,
  ) => Promise<boolean>;
}) {
  const accountText = useAccountText();
  const harnesses = useHarnesses();
  const isFlow = entry.kind === "flow";
  const steps = entry.steps ?? [];
  const declarations = entry.inputs ?? {};
  const inputKeys = Object.keys(declarations);
  const hasDeclaredInputs = inputKeys.length > 0;
  const savedDefaults = resolveInputDefaults(declarations);
  const savedStartStep =
    entry.default_step !== undefined &&
    steps.some((item) => item.name === entry.default_step)
      ? entry.default_step
      : (steps[0]?.name ?? "");
  const savedOpen: "default" | SessionOpenMode = entry.open ?? "default";

  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [startStep, setStartStep] = useState(savedStartStep);
  const [sessionOpen, setSessionOpen] = useState<"default" | SessionOpenMode>(
    savedOpen,
  );
  const [participantModeOverrides, setParticipantModeOverrides] = useState<
    Record<string, PermissionMode>
  >({});
  const [harnessOverrides, setHarnessOverrides] = useState<
    Record<string, string>
  >({});
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    resolveInputDefaults(declarations),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [resetCount, setResetCount] = useState(0);
  const [starting, setStarting] = useState(false);
  const [savingDefaultKey, setSavingDefaultKey] = useState<string | null>(null);

  const ready =
    entry.startable && (hasDeclaredInputs || text.trim() !== "") && !starting;
  const locked = !entry.startable || starting;

  const displayedValues = resolveInputDefaults(declarations, values);
  const visible = visibleInputKeys(declarations, displayedValues);

  const saveDefaultAction = (
    key: string,
    action: () => Promise<boolean>,
    onSaved?: () => void,
  ) => {
    if (savingDefaultKey !== null) return;
    setSavingDefaultKey(key);
    void action()
      .then((ok) => {
        if (ok) onSaved?.();
      })
      .finally(() => setSavingDefaultKey(null));
  };

  const saveDefault = (
    key: string,
    patch: Parameters<NonNullable<typeof onSaveDefault>>[0],
    onSaved?: () => void,
  ) => {
    if (onSaveDefault === undefined) return;
    saveDefaultAction(key, () => onSaveDefault(patch), onSaved);
  };

  const defaultButton = (
    key: string,
    onClick: (event: MouseEvent<HTMLButtonElement>) => void,
  ) => {
    const busy = savingDefaultKey === key;
    return (
      <Button
        size="sm"
        variant="ghost"
        disabled={locked || savingDefaultKey !== null}
        onClick={onClick}
        data-set-default={key}
      >
        {busy
          ? t("workflow.button.saving-default")
          : t("workflow.button.set-default")}
      </Button>
    );
  };

  const changeInput = (key: string, value: unknown) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (prev[key] === undefined) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const openLabel = (mode: SessionOpenMode) =>
    t(
      mode === "tab"
        ? "workflow.label.session-open-tab"
        : "workflow.label.session-open-background",
    );

  const permissionModeLabel = (mode: PermissionMode) =>
    t(`settings.label.mode-${mode}`);

  const permissionModeOptions = PERMISSION_MODES.map((mode) => ({
    value: mode,
    label: permissionModeLabel(mode),
  }));

  const setParticipantMode = (
    item: ParticipantModeSpec,
    mode: PermissionMode,
  ) =>
    setParticipantModeOverrides((prev) => {
      const updated = { ...prev };
      if (mode === item.mode) delete updated[item.key];
      else updated[item.key] = mode;
      return updated;
    });

  const renderInputAction = (key: string): ReactNode => {
    if (onSaveDefault === undefined) return null;
    const field = declarations[key];
    if (field === undefined) return null;
    const current = displayedValues[key];
    if (sameInputDefault(field, savedDefaults[key], current)) return null;
    const payload = defaultPayloadFor(field, current, callableAgents);
    if (!payload.valid) return null;
    return defaultButton(`input:${key}`, () =>
      saveDefault(`input:${key}`, { inputs: { [key]: payload.value } }, () => {
        setValues((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }),
    );
  };

  const start = () => {
    if (!ready) return;
    let normalizedInputs: Record<string, unknown> | undefined;
    if (hasDeclaredInputs) {
      const validated = validateWorkflowInputs(
        declarations,
        displayedValues,
        callableAgents.length > 0
          ? {
              callableAgents: new Set(callableAgents.map((item) => item.name)),
            }
          : {},
      );
      if (!validated.ok) {
        setErrors(validated.errors);
        return;
      }
      setErrors({});
      normalizedInputs = validated.value;
    }
    const trimmedTitle = title.trim();
    const titleOption = trimmedTitle === "" ? undefined : trimmedTitle;
    const openOption = sessionOpen !== "default" ? sessionOpen : undefined;
    const participantModesOption =
      Object.keys(participantModeOverrides).length > 0
        ? participantModeOverrides
        : undefined;
    const harnessChoices = Object.fromEntries(
      participantHarnesses.flatMap((item) => {
        const picked = harnessOverrides[item.key];
        return picked !== undefined &&
          item.choices.some((choice) => choice.key === picked)
          ? [[item.key, picked] as const]
          : [];
      }),
    );
    const options =
      titleOption !== undefined ||
      openOption !== undefined ||
      participantModesOption !== undefined ||
      Object.keys(harnessChoices).length > 0
        ? {
            ...(titleOption === undefined ? {} : { title: titleOption }),
            ...(openOption === undefined ? {} : { open: openOption }),
            ...(participantModesOption === undefined
              ? {}
              : { participantModes: participantModesOption }),
            ...(Object.keys(harnessChoices).length === 0
              ? {}
              : { participantHarnessChoices: harnessChoices }),
          }
        : undefined;
    setStarting(true);
    void onStart(
      text,
      isFlow || startStep === "" ? undefined : startStep,
      normalizedInputs,
      options,
    )
      .then((started) => {
        if (started) {
          setTitle("");
          setText("");
          setStartStep(savedStartStep);
          setSessionOpen(savedOpen);
          setParticipantModeOverrides({});
          setHarnessOverrides({});
          setValues(resolveInputDefaults(declarations));
          setErrors({});
          setOptionsOpen(false);
          setResetCount((count) => count + 1);
        }
      })
      .finally(() => setStarting(false));
  };

  const participantEntries = Object.entries(
    (entry.participants ?? {}) as Readonly<
      Record<string, RichWorkflowParticipantView>
    >,
  );
  const multiChoiceHarnesses = participantHarnesses.filter(
    (item) => item.choices.length > 1,
  );
  const canPickStartStep = !isFlow && steps.length > 1;
  const hasRunOptions =
    isFlow ||
    participantEntries.length > 0 ||
    participantModes.length > 0 ||
    multiChoiceHarnesses.length > 0 ||
    canPickStartStep;
  const runSummary = [
    ...(participantEntries.length > 0
      ? [
          participantEntries
            .map(([key]) => whoName(whoOf(entry.participants, key), faceOf))
            .join(", "),
        ]
      : []),
    ...(sessionOpen !== "default" ? [openLabel(sessionOpen)] : []),
    ...(participantModes.length === 1
      ? [
          permissionModeLabel(
            participantModeOverrides[participantModes[0]!.key] ??
              participantModes[0]!.mode,
          ),
        ]
      : []),
    ...(canPickStartStep && startStep !== "" && startStep !== steps[0]?.name
      ? [t("workflow.label.at-step", { step: startStep })]
      : []),
  ].join(" · ");

  const button = (
    <Button
      variant="primary"
      icon={actionIcons.run}
      disabled={!ready}
      onClick={start}
      data-start=""
    >
      {t("workflow.button.start")}
    </Button>
  );

  return (
    <section className={styles.box} data-start-box="">
      <Field label={t("workflow.label.run-title")}>
        <Input
          value={title}
          placeholder={t("workflow.placeholder.run-title")}
          disabled={!entry.startable}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              start();
            }
          }}
        />
      </Field>
      <Field
        label={t(
          hasDeclaredInputs
            ? "workflow.label.task-note-optional"
            : "workflow.label.task-note",
        )}
        help={t(
          isFlow ? "workflow.note.input-help-flow" : "workflow.note.input-help",
        )}
      >
        <Textarea
          rows={hasDeclaredInputs ? 2 : 3}
          value={text}
          placeholder={
            hasDeclaredInputs
              ? t("workflow.placeholder.task-note-optional")
              : undefined
          }
          disabled={!entry.startable}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              start();
            }
          }}
        />
      </Field>
      {inputKeys.some((key) => visible.has(key)) ? (
        <div data-inputs-form="">
          <InputsForm
            key={resetCount}
            declarations={declarations}
            values={displayedValues}
            errors={errors}
            callableAgents={callableAgents}
            disabled={locked}
            keys={inputKeys}
            onChange={changeInput}
            renderFieldAction={renderInputAction}
          />
        </div>
      ) : null}
      {hasRunOptions ? (
        <div className={styles.runSettings} data-run-settings="">
          <div className={styles.stageHead}>
            <span className={styles.runSettingsTitle}>
              {t("workflow.label.run-options")}
            </span>
            <span className={styles.stageSide}>
              <SettingsToggle
                summary={runSummary}
                open={optionsOpen}
                onToggle={() => setOptionsOpen((prev) => !prev)}
              />
            </span>
          </div>
          {optionsOpen ? (
            <div className={styles.panel} data-settings-panel="run">
              {participantEntries.length > 0 ? (
                <ul className={styles.participants} data-participants="">
                  {participantEntries.map(([key, participant]) => {
                    const who = whoOf(entry.participants, key);
                    const resolvedName = whoName(who, faceOf);
                    const worktree =
                      "worktree" in participant
                        ? participant.worktree
                        : undefined;
                    const openMode =
                      "open" in participant ? participant.open : undefined;
                    const account =
                      "credential" in participant &&
                      participant.credential !== undefined
                        ? ({
                            kind: "provider",
                            ref: participant.credential,
                          } as const)
                        : "harness_account" in participant &&
                            participant.harness_account !== undefined
                          ? ({
                              kind: "harness",
                              ref: participant.harness_account,
                            } as const)
                          : null;
                    return (
                      <li
                        key={key}
                        className={styles.participantRow}
                        data-participant={key}
                      >
                        <WhoMark who={who} faceOf={faceOf} />
                        <span className={styles.participantName}>
                          {resolvedName}
                        </span>
                        {resolvedName !== key ? (
                          <span className={styles.participantRole}>
                            ({key})
                          </span>
                        ) : null}
                        {worktree === undefined ? null : (
                          <span
                            className={styles.chip}
                            data-participant-worktree={worktree}
                          >
                            {t(
                              worktree === "new"
                                ? "workflow.label.worktree-new"
                                : "workflow.label.worktree-inherit",
                            )}
                          </span>
                        )}
                        {openMode === undefined ? null : (
                          <span className={styles.chip}>
                            {openLabel(openMode)}
                          </span>
                        )}
                        {account === null ? null : (
                          <span
                            className={styles.chip}
                            data-participant-account={account.kind}
                          >
                            {t("workflow.label.task-account", {
                              account: accountText(account),
                            })}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <div data-session-open-mode="">
                <Field
                  label={t("workflow.label.session-open")}
                  help={t("workflow.note.session-open-flow")}
                >
                  <div className={styles.controlRow}>
                    <SegmentedControl
                      size="sm"
                      label={t("workflow.label.session-open")}
                      value={sessionOpen}
                      options={[
                        {
                          value: "default",
                          label: t("workflow.label.session-open-default"),
                        },
                        { value: "tab", label: openLabel("tab") },
                        {
                          value: "background",
                          label: openLabel("background"),
                        },
                      ].map((option) => ({ ...option, disabled: locked }))}
                      onValueChange={(value) =>
                        setSessionOpen(value as "default" | SessionOpenMode)
                      }
                    />
                    {onSaveDefault !== undefined && sessionOpen !== savedOpen
                      ? defaultButton("open", () =>
                          saveDefault("open", {
                            open:
                              sessionOpen === "default" ? null : sessionOpen,
                          }),
                        )
                      : null}
                  </div>
                </Field>
              </div>
              {multiChoiceHarnesses.map((item) => {
                const value =
                  harnessOverrides[item.key] !== undefined &&
                  item.choices.some(
                    (choice) => choice.key === harnessOverrides[item.key],
                  )
                    ? harnessOverrides[item.key]!
                    : item.configured;
                return (
                  <div key={item.key} data-participant-harness={item.key}>
                    <Field
                      label={t("workflow.label.participant-runtime", {
                        participant: item.key,
                      })}
                    >
                      <Select
                        disabled={locked}
                        value={value}
                        options={item.choices.map((choice) => ({
                          value: choice.key,
                          label: [
                            choice.key === DEFAULT_HARNESS_CHOICE
                              ? t("agents.label.primary-harness-choice")
                              : choice.key,
                            runtimeLabel(choice.harness, harnesses),
                            formatHarnessModel(choice.config),
                          ]
                            .filter((part): part is string => part !== null)
                            .join(" · "),
                        }))}
                        onValueChange={(picked) =>
                          setHarnessOverrides((prev) => {
                            const next = { ...prev };
                            if (picked === item.configured) {
                              delete next[item.key];
                            } else {
                              next[item.key] = picked;
                            }
                            return next;
                          })
                        }
                      />
                    </Field>
                  </div>
                );
              })}
              {participantModes.map((item) => {
                const value = participantModeOverrides[item.key] ?? item.mode;
                const label =
                  participantModes.length === 1
                    ? t("workflow.label.step-permission-mode")
                    : t("workflow.label.step-permission-mode-of", {
                        step:
                          item.label !== item.key
                            ? `${item.key} (${item.label})`
                            : item.key,
                      });
                return (
                  <div key={item.key} data-participant-mode={item.key}>
                    <Field
                      label={label}
                      help={t("workflow.note.flow-permission-mode")}
                    >
                      <div className={styles.controlRow}>
                        <Select
                          disabled={locked}
                          value={value}
                          options={permissionModeOptions}
                          onValueChange={(next) =>
                            setParticipantMode(item, next as PermissionMode)
                          }
                        />
                        {onSaveParticipantModeDefault !== undefined &&
                        participantModeOverrides[item.key] !== undefined
                          ? defaultButton(
                              `participant_mode:${item.key}`,
                              () => {
                                const mode = participantModeOverrides[item.key];
                                if (mode === undefined) return;
                                saveDefaultAction(
                                  `participant_mode:${item.key}`,
                                  () =>
                                    onSaveParticipantModeDefault(
                                      item.key,
                                      mode,
                                    ),
                                  () => {
                                    setParticipantModeOverrides((prev) => {
                                      const next = { ...prev };
                                      delete next[item.key];
                                      return next;
                                    });
                                  },
                                );
                              },
                            )
                          : null}
                      </div>
                    </Field>
                  </div>
                );
              })}
              {canPickStartStep ? (
                <div data-start-at-step="">
                  <Field label={t("workflow.label.start-at-step")}>
                    <div className={styles.controlRow}>
                      <Select
                        disabled={locked}
                        value={startStep}
                        options={steps.map((item) => ({
                          value: item.name,
                          label: item.name,
                        }))}
                        onValueChange={(next) => setStartStep(next)}
                      />
                      {onSaveDefault !== undefined &&
                      startStep !== "" &&
                      startStep !== savedStartStep
                        ? defaultButton(`default_step:${startStep}`, () =>
                            saveDefault(`default_step:${startStep}`, {
                              default_step: startStep,
                            }),
                          )
                        : null}
                    </div>
                  </Field>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className={styles.row}>
        <span className={styles.actions}>
          {onCustomize != null && entry.startable ? (
            <Button
              variant="secondary"
              icon={actionIcons.edit}
              onClick={onCustomize}
              data-customize-with-lophn=""
            >
              {t("workflow.button.customize-run")}
            </Button>
          ) : null}
          {entry.startable ? (
            button
          ) : (
            <Tooltip
              content={
                entry.problem === null ? "" : workflowProblemText(entry.problem)
              }
            >
              <span className={styles.tipTarget} tabIndex={0} data-start-tip="">
                {button}
              </span>
            </Tooltip>
          )}
        </span>
      </div>
    </section>
  );
}
