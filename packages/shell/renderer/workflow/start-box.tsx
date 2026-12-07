// workflow 화면의 새 run 칸. 입력 글 아래에 선언된 step들이 위에서 아래로 서고, step마다 그 step의 설정(그 step이 쓰는 입력,
// session을 탭으로 열지, 참가자 runtime 선택, 권한 단계, 여기서 시작할지)이 접힌 채 붙는다. 서로 대신하는 step(같은 다음 step으로 가는
// 이웃)은 한 단계의 선택지로 보이고, 시작하는 단계에서 하나를 고르면 그 step에서 run이 시작된다. step에 붙지 않은 입력·참가자와 flow의
// 전역 session 열기는 Run settings에 있다. 선언적 `inputs`는 제출 직전에 core와 같은 규칙으로 검증하며, inputs가 선언된 workflow에서는
// 자유 글(Task / context note)을 비워도 시작할 수 있다. 시작이 실패하면 적은 것을 지키고, 성공하면 비운다.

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
import { type MouseEvent, type ReactNode, useEffect, useState } from "react";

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
import { FLOW_STEP_BY } from "../../../protocol/workflows/values.ts";
import { actionIcons, commonIcons } from "../icons/mod.ts";
import { useHarnesses } from "../parts/harnesses/use-harnesses.tsx";
import { runtimeLabel } from "../workspace/agents/agent-glance.tsx";
import { formatHarnessModel } from "../workspace/agents/model-picker-data.ts";
import type {
  CallableAgentOptionView,
  WorkflowEntryView,
  WorkflowStartWorktreeView,
} from "../workspace/source.ts";
import { useWorktreeUi } from "../workspace/worktrees/context.tsx";
import { branchLabelOf } from "../workspace/worktrees/use-worktrees.ts";
import { useAccountText } from "./account-text.ts";
import { InputsForm, visibleInputKeys } from "./inputs-form.tsx";
import {
  assigneeText,
  cellsOfEntry,
  type FaceOf,
  formatInputValue,
  type RichWorkflowEntryView,
  type RichWorkflowParticipantView,
  type RichWorkflowStepView,
  type StepCell,
  stagesOf,
  whoName,
  whoOf,
  workflowProblemText,
} from "./model.ts";
import { Rail, RailStage } from "./rail.tsx";
import styles from "./start-box.module.css";
import type {
  ParticipantHarnessSpec,
  ParticipantModeSpec,
} from "./use-workflow.ts";
import { WhoMark } from "./who.tsx";

type SessionOpenMode = "tab" | "background";
type StepOpenSetting = "default" | SessionOpenMode;
type EntryStep = RichWorkflowStepView;

const RUN_PANEL = "run";

/** 접힌 설정 옆에 보이는 지금 값. select는 선택지의 label로 읽는다. */
function optionLabel(
  options: WorkflowInputField["options"],
  value: string,
): string {
  const found = options?.find(
    (option) => (typeof option === "string" ? option : option.value) === value,
  );
  if (found === undefined || typeof found === "string") return value;
  return found.label ?? found.value;
}

function inputValueText(field: WorkflowInputField, value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  if (field.type === "select" && typeof value === "string") {
    return optionLabel(field.options, value);
  }
  if (field.type === "multiselect" && Array.isArray(value)) {
    return value
      .map((item) => optionLabel(field.options, String(item)))
      .join(", ");
  }
  return formatInputValue(value);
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

/** step이 실제로 사용하는 참가자 key. 사람 step은 함께 논의하는 `with` 참가자를 가리킨다. */
function participantKeyOfStep(
  entry: RichWorkflowEntryView | WorkflowEntryView,
  step: EntryStep,
): string | null {
  const by = entry.participants?.[step.by];
  if (by !== undefined && "kind" in by && by.kind === "human") {
    return step.with;
  }
  return step.by === FLOW_STEP_BY ? null : step.by;
}

/** step 한 줄: 맡은 쪽 얼굴, step 이름, 맡은 쪽 이름, 선언된 worktree/계정 칩. */
function StepLine({
  cell,
  step,
  faceOf,
}: {
  cell: StepCell;
  step: EntryStep;
  faceOf: FaceOf | undefined;
}) {
  const accountText = useAccountText();
  const account =
    step.credential !== undefined
      ? ({ kind: "provider", ref: step.credential } as const)
      : step.harness_account !== undefined
        ? ({ kind: "harness", ref: step.harness_account } as const)
        : null;
  return (
    <span className={styles.stepLine}>
      <WhoMark who={cell.who} faceOf={faceOf} />
      <span className={styles.stepText}>
        <span className={styles.stepName}>{cell.name}</span>
        <span className={styles.stepWho}>{assigneeText(cell, faceOf)}</span>
        {step.worktree === undefined ? null : (
          <span className={styles.chip} data-step-worktree={step.worktree}>
            {t(
              step.worktree === "new"
                ? "workflow.label.worktree-new"
                : "workflow.label.worktree-inherit",
            )}
          </span>
        )}
        {account === null ? null : (
          <span className={styles.chip} data-step-account={account.kind}>
            {t("workflow.label.task-account", {
              account: accountText(account),
            })}
          </span>
        )}
      </span>
    </span>
  );
}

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

export function StartBox({
  entry,
  callableAgents = [],
  stepModes = {},
  participantModes = [],
  participantHarnesses = [],
  faceOf,
  onStart,
  onCustomize,
  onSaveDefault,
  onSaveStepModeDefault,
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
      readonly worktree?: WorkflowStartWorktreeView;
    },
  ) => Promise<boolean>;
  /** 이번 run에 한해 대화로 수정해 시작할 lophn 세션을 split으로 연다. 없으면 단추를 그리지 않는다. */
  onCustomize?: (() => void) | null;
  /** 바뀐 항목 하나를 workflow.yaml 기본값으로 저장한다. */
  onSaveDefault?: (patch: {
    readonly default_step?: string | null;
    readonly open?: SessionOpenMode | null;
    readonly worktree?: "main" | "new" | null;
    readonly step_open?: Readonly<Record<string, SessionOpenMode | null>>;
    readonly inputs?: Readonly<Record<string, unknown>>;
  }) => Promise<boolean>;
  /** 단계 하나의 권한 단계를 `approvals.workflow_modes` 설정에 기본값으로 저장한다. */
  onSaveStepModeDefault?: (
    step: string,
    mode: PermissionMode,
  ) => Promise<boolean>;
  /** flow 참가자 하나의 권한 단계를 `approvals.workflow_modes` 설정에 기본값으로 저장한다. */
  onSaveParticipantModeDefault?: (
    key: string,
    mode: PermissionMode,
  ) => Promise<boolean>;
}) {
  const accountText = useAccountText();
  const harnesses = useHarnesses();
  const worktreeUi = useWorktreeUi();
  const isFlow = entry.kind === "flow";
  const steps: readonly EntryStep[] = (entry.steps ??
    []) as readonly EntryStep[];
  const cells = cellsOfEntry(entry);
  const stages = stagesOf(steps);
  const declarations = entry.inputs ?? {};
  const inputKeys = Object.keys(declarations);
  const hasDeclaredInputs = inputKeys.length > 0;
  const savedDefaults = resolveInputDefaults(declarations);
  const savedStartStep =
    entry.default_step !== undefined &&
    steps.some((item) => item.name === entry.default_step)
      ? entry.default_step
      : (steps[0]?.name ?? "");
  const savedFlowOpen: StepOpenSetting = entry.open ?? "default";
  const savedWorktreeMode: "main" | "new" = entry.worktree ?? "main";
  const readyWorktrees = worktreeUi?.worktrees.ready ?? [];
  const firstFolder = worktreeUi?.folders[0] ?? null;

  const [branches, setBranches] = useState<readonly string[] | null>(null);
  const [currentBranch, setCurrentBranch] = useState("");
  const [worktreeMode, setWorktreeMode] = useState<"main" | "new" | "existing">(
    savedWorktreeMode,
  );
  const [baseBranch, setBaseBranch] = useState("");
  const [branchName, setBranchName] = useState("");
  const [existingWorktreeId, setExistingWorktreeId] = useState("");

  useEffect(() => {
    if (worktreeUi === null || worktreeUi.readOnly || firstFolder === null) {
      setBranches(null);
      setCurrentBranch("");
      return;
    }
    let live = true;
    void worktreeUi.sourceControl
      .branches({ project: worktreeUi.project, folder: firstFolder })
      .then((res) => {
        if (!live) return;
        if (!res.ok) {
          setBranches(null);
          setCurrentBranch("");
          return;
        }
        const names = res.value.branches
          .filter((item) => !item.remote)
          .map((item) => item.name);
        const head = res.value.current ?? names[0] ?? "";
        const ordered =
          head !== "" && !names.includes(head) ? [head, ...names] : names;
        setBranches(ordered);
        setCurrentBranch(head);
      });
    return () => {
      live = false;
    };
  }, [worktreeUi, firstFolder]);

  const effectiveBaseBranch =
    baseBranch !== "" ? baseBranch : currentBranch || (branches?.[0] ?? "");
  const effectiveExistingWorktreeId =
    existingWorktreeId !== "" &&
    readyWorktrees.some((item) => item.record.id === existingWorktreeId)
      ? existingWorktreeId
      : (readyWorktrees[0]?.record.id ?? "");
  const showWorkspace =
    worktreeUi !== null &&
    !worktreeUi.readOnly &&
    (branches !== null || readyWorktrees.length > 0);

  // 입력은 `steps`가 가리키는 step이 있는 첫 단계에 붙는다. 가리키는 step이 없으면 run 전체의 설정이다.
  const panelOfInput = (key: string): string => {
    const named = declarations[key]?.steps ?? [];
    const stage = stages.findIndex((members) =>
      members.some((index) => named.includes(steps[index].name)),
    );
    return stage === -1 ? RUN_PANEL : String(stage);
  };
  const keysOfPanel = (panel: string) =>
    inputKeys.filter((key) => panelOfInput(key) === panel);

  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [startStep, setStartStep] = useState(savedStartStep);
  const [flowOpen, setFlowOpen] = useState<StepOpenSetting>(savedFlowOpen);
  const [stepOpenOverrides, setStepOpenOverrides] = useState<
    Record<string, StepOpenSetting>
  >({});
  const [stepModeOverrides, setStepModeOverrides] = useState<
    Record<string, PermissionMode>
  >({});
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
  // 처음에는 값을 꼭 채워야 하는 입력(보이는 required인데 기본값이 없다)이 있는 설정 칸만 열려 있다.
  const [openPanels, setOpenPanels] = useState<ReadonlySet<string>>(() => {
    const defaults = resolveInputDefaults(declarations);
    const shown = visibleInputKeys(declarations, defaults);
    return new Set(
      inputKeys
        .filter(
          (key) =>
            shown.has(key) &&
            declarations[key].required === true &&
            defaults[key] === undefined,
        )
        .map(panelOfInput),
    );
  });
  const [resetCount, setResetCount] = useState(0);
  const [starting, setStarting] = useState(false);
  const [savingDefaultKey, setSavingDefaultKey] = useState<string | null>(null);

  const ready =
    entry.startable && (hasDeclaredInputs || text.trim() !== "") && !starting;
  const locked = !entry.startable || starting;

  const displayedValues = resolveInputDefaults(declarations, values);
  const visible = visibleInputKeys(declarations, displayedValues);
  const startStage = Math.max(
    0,
    stages.findIndex((members) =>
      members.some((index) => steps[index].name === startStep),
    ),
  );

  const multiChoiceHarnesses = participantHarnesses.filter(
    (item) => item.choices.length > 1,
  );
  const harnessByParticipant = new Map(
    multiChoiceHarnesses.map((item) => [item.key, item]),
  );
  const modeByParticipant = new Map(
    participantModes.map((item) => [item.key, item]),
  );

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

  const togglePanel = (panel: string) =>
    setOpenPanels((prev) => {
      const next = new Set(prev);
      if (!next.delete(panel)) next.add(panel);
      return next;
    });

  const changeInput = (key: string, value: unknown) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (prev[key] === undefined) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const savedStepOpenOf = (item: EntryStep): StepOpenSetting =>
    item.open ?? (isFlow ? "default" : "background");

  const stepOpenOf = (item: EntryStep): StepOpenSetting =>
    stepOpenOverrides[item.name] ?? savedStepOpenOf(item);

  const setStepOpen = (item: EntryStep, mode: StepOpenSetting) =>
    setStepOpenOverrides((prev) => {
      const updated = { ...prev };
      if (mode === savedStepOpenOf(item)) delete updated[item.name];
      else updated[item.name] = mode;
      return updated;
    });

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

  const stepModeOf = (stepName: string): PermissionMode | undefined =>
    stepModeOverrides[stepName] ?? stepModes[stepName];

  const setStepMode = (stepName: string, mode: PermissionMode) =>
    setStepModeOverrides((prev) => {
      const updated = { ...prev };
      if (mode === stepModes[stepName]) delete updated[stepName];
      else updated[stepName] = mode;
      return updated;
    });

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

  const harnessValueOf = (item: ParticipantHarnessSpec): string =>
    harnessOverrides[item.key] !== undefined &&
    item.choices.some((choice) => choice.key === harnessOverrides[item.key])
      ? harnessOverrides[item.key]!
      : item.configured;

  const harnessChoiceShortLabel = (
    item: ParticipantHarnessSpec,
    key: string,
  ): string => {
    const choice = item.choices.find((one) => one.key === key);
    if (choice === undefined) return key;
    if (choice.key !== DEFAULT_HARNESS_CHOICE) return choice.key;
    return (
      formatHarnessModel(choice.config) ??
      runtimeLabel(choice.harness, harnesses)
    );
  };

  const renderHarnessControl = (item: ParticipantHarnessSpec): ReactNode => {
    const value = harnessValueOf(item);
    return (
      <div key={`harness:${item.key}`} data-participant-harness={item.key}>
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
  };

  const renderParticipantModeControl = (
    item: ParticipantModeSpec,
    singleLabel: boolean,
  ): ReactNode => {
    const value = participantModeOverrides[item.key] ?? item.mode;
    const label = singleLabel
      ? t("workflow.label.step-permission-mode")
      : t("workflow.label.step-permission-mode-of", {
          step:
            item.label !== item.key ? `${item.key} (${item.label})` : item.key,
        });
    return (
      <div key={`mode:${item.key}`} data-participant-mode={item.key}>
        <Field label={label} help={t("workflow.note.flow-permission-mode")}>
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
              ? defaultButton(`participant_mode:${item.key}`, () => {
                  const mode = participantModeOverrides[item.key];
                  if (mode === undefined) return;
                  saveDefaultAction(
                    `participant_mode:${item.key}`,
                    () => onSaveParticipantModeDefault(item.key, mode),
                    () => {
                      setParticipantModeOverrides((prev) => {
                        const next = { ...prev };
                        delete next[item.key];
                        return next;
                      });
                    },
                  );
                })
              : null}
          </div>
        </Field>
      </div>
    );
  };

  const inputsSummary = (keys: readonly string[]): string[] =>
    keys
      .filter((key) => visible.has(key))
      .map((key) => {
        const value = inputValueText(declarations[key], displayedValues[key]);
        return value === ""
          ? ""
          : t("workflow.label.setting-value", {
              label: declarations[key].label ?? key,
              value,
            });
      })
      .filter((item) => item !== "");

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

  const inputsForm = (keys: readonly string[]): ReactNode =>
    keys.some((key) => visible.has(key)) ? (
      <InputsForm
        key={resetCount}
        declarations={declarations}
        values={displayedValues}
        errors={errors}
        callableAgents={callableAgents}
        disabled={locked}
        keys={keys}
        onChange={changeInput}
        renderFieldAction={renderInputAction}
      />
    ) : null;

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
        // 틀린 칸이 접힌 설정 안에 있으면 보이게 연다.
        setOpenPanels(
          (prev) =>
            new Set([
              ...prev,
              ...Object.keys(validated.errors).map(panelOfInput),
            ]),
        );
        return;
      }
      setErrors({});
      normalizedInputs = validated.value;
    }
    const trimmedTitle = title.trim();
    const titleOption = trimmedTitle === "" ? undefined : trimmedTitle;
    const openOption = isFlow && flowOpen !== "default" ? flowOpen : undefined;
    const stepOpenEntries = Object.entries(stepOpenOverrides).filter(
      (pair): pair is [string, SessionOpenMode] => pair[1] !== "default",
    );
    const stepOpenOption =
      stepOpenEntries.length > 0
        ? Object.fromEntries(stepOpenEntries)
        : undefined;
    const stepModesOption =
      !isFlow && Object.keys(stepModeOverrides).length > 0
        ? stepModeOverrides
        : undefined;
    const participantModesOption =
      isFlow && Object.keys(participantModeOverrides).length > 0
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
    const trimmedBranch = branchName.trim();
    const worktreeOption: WorkflowStartWorktreeView | undefined = showWorkspace
      ? worktreeMode === "new"
        ? {
            mode: "new",
            ...(trimmedBranch !== "" ? { branch: trimmedBranch } : {}),
            ...(effectiveBaseBranch !== ""
              ? { base: effectiveBaseBranch }
              : {}),
          }
        : worktreeMode === "existing" && effectiveExistingWorktreeId !== ""
          ? {
              mode: "existing",
              worktree_id: effectiveExistingWorktreeId,
            }
          : savedWorktreeMode === "new"
            ? { mode: "main" }
            : undefined
      : undefined;
    const options =
      titleOption !== undefined ||
      openOption !== undefined ||
      stepOpenOption !== undefined ||
      stepModesOption !== undefined ||
      participantModesOption !== undefined ||
      Object.keys(harnessChoices).length > 0 ||
      worktreeOption !== undefined
        ? {
            ...(titleOption === undefined ? {} : { title: titleOption }),
            ...(openOption === undefined ? {} : { open: openOption }),
            ...(stepOpenOption === undefined
              ? {}
              : { stepOpen: stepOpenOption }),
            ...(stepModesOption === undefined
              ? {}
              : { stepModes: stepModesOption }),
            ...(participantModesOption === undefined
              ? {}
              : { participantModes: participantModesOption }),
            ...(Object.keys(harnessChoices).length === 0
              ? {}
              : { participantHarnessChoices: harnessChoices }),
            ...(worktreeOption === undefined
              ? {}
              : { worktree: worktreeOption }),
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
          setFlowOpen(savedFlowOpen);
          setStepOpenOverrides({});
          setStepModeOverrides({});
          setParticipantModeOverrides({});
          setHarnessOverrides({});
          setWorktreeMode(savedWorktreeMode);
          setBranchName("");
          setValues(resolveInputDefaults(declarations));
          setErrors({});
          setOpenPanels(new Set());
          setResetCount((count) => count + 1);
        }
      })
      .finally(() => setStarting(false));
  };

  // 단계별 rail에서 이미 다룬 참가자는 Run settings에 중복으로 싣지 않는다.
  const coveredHarnessKeys = new Set<string>();
  const coveredParticipantModeKeys = new Set<string>();
  for (let index = 0; index < steps.length; index += 1) {
    if (cells[index].who.kind === "program") continue;
    const pKey = participantKeyOfStep(entry, steps[index]);
    if (pKey === null) continue;
    if (harnessByParticipant.has(pKey)) coveredHarnessKeys.add(pKey);
    if (isFlow && modeByParticipant.has(pKey)) {
      coveredParticipantModeKeys.add(pKey);
    }
  }
  const remainingHarnesses = multiChoiceHarnesses.filter(
    (item) => !coveredHarnessKeys.has(item.key),
  );
  const remainingParticipantModes = isFlow
    ? participantModes.filter(
        (item) => !coveredParticipantModeKeys.has(item.key),
      )
    : [];
  const participantEntries = Object.entries(
    (entry.participants ?? {}) as Readonly<
      Record<string, RichWorkflowParticipantView>
    >,
  );

  const runKeys = keysOfPanel(RUN_PANEL);
  const inlineRunInputs = stages.length === 0;
  const runPanelOpen = openPanels.has(RUN_PANEL);
  const hasRunSettings =
    isFlow ||
    (!inlineRunInputs && runKeys.some((key) => visible.has(key))) ||
    remainingParticipantModes.length > 0 ||
    remainingHarnesses.length > 0 ||
    (stages.length === 0 && participantEntries.length > 0);
  const runSummary = [
    ...(inlineRunInputs ? [] : inputsSummary(runKeys)),
    ...remainingHarnesses.map(
      (item) =>
        `${item.key} · ${harnessChoiceShortLabel(item, harnessValueOf(item))}`,
    ),
    ...(isFlow && flowOpen !== "default" ? [openLabel(flowOpen)] : []),
    ...(remainingParticipantModes.length === 1
      ? [
          permissionModeLabel(
            participantModeOverrides[remainingParticipantModes[0]!.key] ??
              remainingParticipantModes[0]!.mode,
          ),
        ]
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
      {inlineRunInputs && runKeys.some((key) => visible.has(key)) ? (
        <div data-inputs-form="">{inputsForm(runKeys)}</div>
      ) : null}
      {showWorkspace ? (
        <div className={styles.workspaceCard} data-workflow-workspace="">
          <Field
            label={t("workflow.label.workspace")}
            help={t("workflow.note.workspace")}
          >
            <div className={styles.controlRow}>
              <SegmentedControl
                size="sm"
                label={t("workflow.label.workspace")}
                value={worktreeMode}
                options={
                  readyWorktrees.length > 0
                    ? [
                        {
                          value: "main",
                          label: t("workflow.label.workspace-main"),
                          disabled: locked,
                        },
                        {
                          value: "new",
                          label: t("workflow.label.workspace-new"),
                          disabled: locked,
                        },
                        {
                          value: "existing",
                          label: t("workflow.label.workspace-existing"),
                          disabled: locked,
                        },
                      ]
                    : [
                        {
                          value: "main",
                          label: t("workflow.label.workspace-main"),
                          disabled: locked,
                        },
                        {
                          value: "new",
                          label: t("workflow.label.workspace-new"),
                          disabled: locked,
                        },
                      ]
                }
                onValueChange={(value) =>
                  setWorktreeMode(value as "main" | "new" | "existing")
                }
              />
              {onSaveDefault !== undefined &&
              worktreeMode !== "existing" &&
              worktreeMode !== savedWorktreeMode
                ? defaultButton("worktree", () =>
                    saveDefault("worktree", {
                      worktree: worktreeMode === "main" ? null : "new",
                    }),
                  )
                : null}
            </div>
          </Field>
          {worktreeMode === "new" ? (
            <div className={styles.branchGrid} data-workflow-new-branch="">
              {branches !== null && branches.length > 0 ? (
                <Field label={t("workflow.label.base-branch")}>
                  <Select
                    disabled={locked}
                    value={effectiveBaseBranch}
                    options={branches.map((name) => ({
                      value: name,
                      label: name,
                    }))}
                    onValueChange={(next) => setBaseBranch(next)}
                  />
                </Field>
              ) : null}
              <Field label={t("workflow.label.branch-name")}>
                <Input
                  value={branchName}
                  placeholder={t("workflow.placeholder.branch-name")}
                  disabled={locked}
                  onChange={(event) => setBranchName(event.target.value)}
                />
              </Field>
            </div>
          ) : null}
          {worktreeMode === "existing" && readyWorktrees.length > 0 ? (
            <div data-workflow-existing-worktree="">
              <Field label={t("workflow.label.existing-worktree")}>
                <Select
                  disabled={locked}
                  value={effectiveExistingWorktreeId}
                  options={readyWorktrees.map((item) => {
                    const branch = branchLabelOf(item);
                    const label =
                      item.record.label !== "" && item.record.label !== branch
                        ? `${branch} · ${item.record.label}`
                        : branch;
                    return {
                      value: item.record.id,
                      label,
                    };
                  })}
                  onValueChange={(next) => setExistingWorktreeId(next)}
                />
              </Field>
            </div>
          ) : null}
        </div>
      ) : null}
      {stages.length === 0 ? null : (
        <div className={styles.plan}>
          <span className={styles.planTitle}>{t("workflow.label.steps")}</span>
          <Rail label={t("workflow.label.steps")}>
            {stages.map((members, stage) => {
              const panel = String(stage);
              const open = openPanels.has(panel);
              const single = members.length === 1;
              const isStart = !isFlow && stage === startStage;
              const skipped = !isFlow && stage < startStage;
              // 시작하는 단계에서는 고른 선택지 하나만 돈다. 그 뒤 단계의 선택지는 앞 step이 run 중에 고른다.
              const active = members.filter(
                (index) =>
                  !isStart || single || steps[index].name === startStep,
              );
              const withSession = active.filter(
                (index) => cells[index].who.kind !== "program",
              );
              const keys = keysOfPanel(panel);
              const canStartHere = !isFlow && stages.length > 1 && !isStart;
              const hasPanel =
                keys.some((key) => visible.has(key)) ||
                withSession.length > 0 ||
                canStartHere;

              const singleStepIndex =
                withSession.length === 1 ? withSession[0] : undefined;
              const singleStep =
                singleStepIndex === undefined
                  ? undefined
                  : steps[singleStepIndex];
              const singleStepOpen =
                singleStep === undefined ? undefined : stepOpenOf(singleStep);
              const singlePKey =
                singleStep === undefined
                  ? null
                  : participantKeyOfStep(entry, singleStep);
              const singleHarness =
                singlePKey === null
                  ? undefined
                  : harnessByParticipant.get(singlePKey);
              const singleMode =
                singleStep === undefined
                  ? undefined
                  : isFlow
                    ? singlePKey === null
                      ? undefined
                      : modeByParticipant.get(singlePKey) === undefined
                        ? undefined
                        : (participantModeOverrides[singlePKey] ??
                          modeByParticipant.get(singlePKey)!.mode)
                    : stepModeOf(singleStep.name);

              const summary = [
                ...inputsSummary(keys),
                ...(singleHarness !== undefined
                  ? [
                      harnessChoiceShortLabel(
                        singleHarness,
                        harnessValueOf(singleHarness),
                      ),
                    ]
                  : []),
                ...(singleStepOpen !== undefined && singleStepOpen !== "default"
                  ? [openLabel(singleStepOpen)]
                  : []),
                ...(singleMode !== undefined
                  ? [permissionModeLabel(singleMode)]
                  : []),
              ].join(" · ");

              const seenStageHarnesses = new Set<string>();
              const seenStageModes = new Set<string>();

              return (
                <RailStage
                  key={steps[members[0]].name}
                  marker={stage + 1}
                  tone={isStart ? "start" : skipped ? "skipped" : "idle"}
                  data-stage={members
                    .map((index) => steps[index].name)
                    .join(" ")}
                  data-skipped={skipped ? "" : undefined}
                >
                  <div className={styles.stageHead}>
                    {single ? (
                      <StepLine
                        cell={cells[members[0]]}
                        step={steps[members[0]]}
                        faceOf={faceOf}
                      />
                    ) : (
                      <span className={styles.choiceTitle}>
                        {t(
                          isStart
                            ? "workflow.label.choice-pick"
                            : "workflow.label.choice-one-of",
                        )}
                      </span>
                    )}
                    <span className={styles.stageSide}>
                      {skipped ? (
                        <span className={styles.badge}>
                          {t("workflow.label.step-skipped")}
                        </span>
                      ) : isStart && startStage > 0 ? (
                        <span className={styles.badge} data-tone="start">
                          {t("workflow.label.starts-here")}
                        </span>
                      ) : null}
                      {hasPanel ? (
                        <SettingsToggle
                          summary={skipped ? "" : summary}
                          open={open}
                          onToggle={() => togglePanel(panel)}
                        />
                      ) : null}
                    </span>
                  </div>
                  {single ? null : (
                    <div
                      className={styles.choices}
                      role={isStart ? "radiogroup" : "list"}
                      aria-label={t("workflow.label.choice-pick")}
                    >
                      {members.map((index) => {
                        const cell = cells[index];
                        const stepItem = steps[index];
                        return isStart ? (
                          <label
                            key={cell.name}
                            className={styles.choice}
                            data-choice={cell.name}
                            data-picked={
                              cell.name === startStep ? "" : undefined
                            }
                          >
                            <input
                              type="radio"
                              className={styles.choiceInput}
                              name={`start-${entry.key}-${stage}`}
                              checked={cell.name === startStep}
                              disabled={locked}
                              onChange={() => setStartStep(cell.name)}
                            />
                            <StepLine
                              cell={cell}
                              step={stepItem}
                              faceOf={faceOf}
                            />
                            {onSaveDefault !== undefined &&
                            stage === 0 &&
                            cell.name === startStep &&
                            startStep !== savedStartStep ? (
                              <span className={styles.choiceAction}>
                                {defaultButton(
                                  `default_step:${cell.name}`,
                                  (event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    saveDefault(`default_step:${cell.name}`, {
                                      default_step: cell.name,
                                    });
                                  },
                                )}
                              </span>
                            ) : null}
                          </label>
                        ) : (
                          <div
                            key={cell.name}
                            className={styles.choice}
                            role="listitem"
                            data-choice={cell.name}
                          >
                            <StepLine
                              cell={cell}
                              step={stepItem}
                              faceOf={faceOf}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {open && hasPanel ? (
                    <div className={styles.panel} data-settings-panel={panel}>
                      {inputsForm(keys)}
                      {withSession.map((index) => {
                        const stepItem = steps[index];
                        const stepName = stepItem.name;
                        const pKey = participantKeyOfStep(entry, stepItem);
                        const harnessSpec =
                          pKey !== null && !seenStageHarnesses.has(pKey)
                            ? harnessByParticipant.get(pKey)
                            : undefined;
                        if (harnessSpec !== undefined) {
                          seenStageHarnesses.add(harnessSpec.key);
                        }
                        const flowModeSpec =
                          isFlow && pKey !== null && !seenStageModes.has(pKey)
                            ? modeByParticipant.get(pKey)
                            : undefined;
                        if (flowModeSpec !== undefined) {
                          seenStageModes.add(flowModeSpec.key);
                        }
                        const currentStepMode = isFlow
                          ? undefined
                          : stepModeOf(stepName);
                        const stepOpenOptions = isFlow
                          ? [
                              {
                                value: "default",
                                label: t("workflow.label.session-open-default"),
                              },
                              { value: "tab", label: openLabel("tab") },
                              {
                                value: "background",
                                label: openLabel("background"),
                              },
                            ]
                          : [
                              { value: "tab", label: openLabel("tab") },
                              {
                                value: "background",
                                label: openLabel("background"),
                              },
                            ];
                        return (
                          <div
                            key={stepName}
                            className={styles.stepSettings}
                            data-step-open-of={stepName}
                          >
                            {harnessSpec === undefined
                              ? null
                              : renderHarnessControl(harnessSpec)}
                            <Field
                              label={
                                withSession.length === 1
                                  ? t("workflow.label.step-session")
                                  : t("workflow.label.step-session-of", {
                                      step: stepName,
                                    })
                              }
                              help={t("workflow.note.step-session")}
                            >
                              <div className={styles.controlRow}>
                                <SegmentedControl
                                  size="sm"
                                  label={t("workflow.label.step-session")}
                                  value={stepOpenOf(stepItem)}
                                  options={stepOpenOptions.map((option) => ({
                                    ...option,
                                    disabled: locked,
                                  }))}
                                  onValueChange={(value) =>
                                    setStepOpen(
                                      stepItem,
                                      value as StepOpenSetting,
                                    )
                                  }
                                />
                                {onSaveDefault !== undefined &&
                                stepOpenOverrides[stepName] !== undefined
                                  ? defaultButton(
                                      `step_open:${stepName}`,
                                      () => {
                                        const mode =
                                          stepOpenOverrides[stepName];
                                        if (mode === undefined) return;
                                        saveDefault(
                                          `step_open:${stepName}`,
                                          {
                                            step_open: {
                                              [stepName]:
                                                mode === "default"
                                                  ? null
                                                  : mode,
                                            },
                                          },
                                          () => {
                                            setStepOpenOverrides((prev) => {
                                              const next = { ...prev };
                                              delete next[stepName];
                                              return next;
                                            });
                                          },
                                        );
                                      },
                                    )
                                  : null}
                              </div>
                            </Field>
                            {flowModeSpec === undefined
                              ? null
                              : renderParticipantModeControl(
                                  flowModeSpec,
                                  withSession.length === 1,
                                )}
                            {currentStepMode === undefined ? null : (
                              <div data-step-permission-mode={stepName}>
                                <Field
                                  label={
                                    withSession.length === 1
                                      ? t("workflow.label.step-permission-mode")
                                      : t(
                                          "workflow.label.step-permission-mode-of",
                                          { step: stepName },
                                        )
                                  }
                                  help={t("workflow.note.step-permission-mode")}
                                >
                                  <div className={styles.controlRow}>
                                    <Select
                                      disabled={locked}
                                      value={currentStepMode}
                                      options={permissionModeOptions}
                                      onValueChange={(next) =>
                                        setStepMode(
                                          stepName,
                                          next as PermissionMode,
                                        )
                                      }
                                    />
                                    {onSaveStepModeDefault !== undefined &&
                                    stepModeOverrides[stepName] !== undefined
                                      ? defaultButton(
                                          `step_mode:${stepName}`,
                                          () => {
                                            const mode =
                                              stepModeOverrides[stepName];
                                            if (mode === undefined) return;
                                            saveDefaultAction(
                                              `step_mode:${stepName}`,
                                              () =>
                                                onSaveStepModeDefault(
                                                  stepName,
                                                  mode,
                                                ),
                                              () => {
                                                setStepModeOverrides((prev) => {
                                                  const next = { ...prev };
                                                  delete next[stepName];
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
                            )}
                          </div>
                        );
                      })}
                      {canStartHere ? (
                        <div className={styles.panelRow}>
                          <span className={styles.panelNote}>
                            {t("workflow.note.start-here")}
                          </span>
                          <span className={styles.actions}>
                            <Button
                              size="sm"
                              icon={actionIcons.run}
                              disabled={locked}
                              onClick={() =>
                                setStartStep(steps[members[0]].name)
                              }
                              data-start-here=""
                            >
                              {t("workflow.button.start-here")}
                            </Button>
                          </span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </RailStage>
              );
            })}
          </Rail>
        </div>
      )}
      {hasRunSettings ? (
        <div className={styles.runSettings} data-run-settings="">
          <div className={styles.stageHead}>
            <span className={styles.runSettingsTitle}>
              {t("workflow.label.run-settings")}
            </span>
            <span className={styles.stageSide}>
              <SettingsToggle
                summary={runSummary}
                open={runPanelOpen}
                onToggle={() => togglePanel(RUN_PANEL)}
              />
            </span>
          </div>
          {runPanelOpen ? (
            <div className={styles.panel} data-settings-panel={RUN_PANEL}>
              {inlineRunInputs ? null : inputsForm(runKeys)}
              {stages.length === 0 && participantEntries.length > 0 ? (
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
              {isFlow ? (
                <div data-flow-open-mode="">
                  <Field
                    label={t("workflow.label.session-open")}
                    help={t("workflow.note.session-open-flow")}
                  >
                    <div className={styles.controlRow}>
                      <SegmentedControl
                        size="sm"
                        label={t("workflow.label.session-open")}
                        value={flowOpen}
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
                          setFlowOpen(value as StepOpenSetting)
                        }
                      />
                      {onSaveDefault !== undefined && flowOpen !== savedFlowOpen
                        ? defaultButton("open", () =>
                            saveDefault("open", {
                              open: flowOpen === "default" ? null : flowOpen,
                            }),
                          )
                        : null}
                    </div>
                  </Field>
                </div>
              ) : null}
              {remainingHarnesses.map((item) => renderHarnessControl(item))}
              {remainingParticipantModes.map((item) =>
                renderParticipantModeControl(
                  item,
                  remainingParticipantModes.length === 1,
                ),
              )}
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
