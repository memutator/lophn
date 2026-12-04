// run 하나의 화면. 머리(이름, 상태, [Stop]) 아래에 task가 시작한 순서로 선다. task는 일 한 번이다: 같은 step이 다시 돌면
// 따로 선다. task마다 그때 맡은 agent, 상태, 결과, session, 기다리는 것이 있고, 같은 report나 task 뒤에 같이 시작한 갈래는
// 한 묶음이다. 도는·막힌·사람 차례인 task만 펼쳐져 있고 끝난 task는 한 줄로 접혀 있다. 마지막 task 뒤에는 선언의 기본 길이
// 흐리게 선다(아직 오지 않은 자리이고 정해진 일이 아니다). 시작 입력과 Activity 같은 세부는 접혀 있다.

import { t } from "@lophn/i18n";
import { Field, Input } from "@lophn/ui/input";
import { Tooltip } from "@lophn/ui/overlay";
import { Button, CopyButton, Icon, IconButton } from "@lophn/ui/primitives";
import { iconPixels, systemClipboard } from "@lophn/ui/shared";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_HARNESS_CHOICE } from "../../../protocol/lophn-agent/agent-values.ts";
import { workflowNameSchema } from "../../../protocol/workflows/values.ts";
import {
  actionIcons,
  commonIcons,
  editorIcons,
  sourceControlIcons,
} from "../icons/mod.ts";
import type { SessionDot } from "../parts/agent-session/activity.ts";
import { RuntimeName } from "../workspace/agents/agent-glance.tsx";
import { formatHarnessModel } from "../workspace/agents/model-picker-data.ts";
import type { WorkflowSessionNodeView } from "../workspace/source.ts";
import { useWorktreeUi } from "../workspace/worktrees/context.tsx";
import {
  branchLabelOf,
  changedCountOf,
} from "../workspace/worktrees/use-worktrees.ts";
import { type TaskAccount, useAccountText } from "./account-text.ts";
import { Fold } from "./fold.tsx";
import { lineBy, textOf } from "./lines.ts";
import {
  assigneeText,
  buildSessionTree,
  type DesktopTaskShown,
  type FaceOf,
  formatTaskKey,
  headLines,
  instanceTitle,
  nowOf,
  type RichWorkflowInstanceDetailView,
  refsOf,
  runInputsOf,
  sessionSummaryText,
  shownOfRun,
  summarizeSessions,
  TASK_KEY,
  whenOf,
} from "./model.ts";
import { NowCard } from "./now-card.tsx";
import { Rail, RailStage, type RailTone } from "./rail.tsx";
import styles from "./run-view.module.css";
import { SessionRows } from "./session-rows.tsx";
import { StateMark } from "./state-mark.tsx";
import {
  nowOfTask,
  type TaskEntry,
  taskEntries,
  taskGroups,
  upcomingOf,
} from "./task-list.ts";
import type { SaveWorkflowOutcome } from "./use-workflow.ts";
import { WhoMark } from "./who.tsx";

type Detail = RichWorkflowInstanceDetailView;
type Workspace = NonNullable<WorkflowSessionNodeView["workspace"]>;

/** 다른 화면도 같이 쓰는 묶음: task 화면이 넘겨받는 것. */
interface Shared {
  readonly detail: Detail;
  readonly faceOf: FaceOf | undefined;
  readonly dotOf: ((session: string) => SessionDot | null) | undefined;
  readonly openerOf: (session: string) => (() => void) | null;
  readonly workspaceNameOf: (workspace: Workspace) => string | undefined;
  readonly onOpenFile: ((path: string) => void) | null;
  readonly onRetry: ((task?: string) => void) | null;
  readonly onResume: ((useLatestCode: boolean) => void) | null;
  /** task가 지정한 계정을 화면 글(이름이나 이메일)로 바꾼다. */
  readonly accountText: (account: TaskAccount) => string;
}

const SHOWN_TONE: Record<DesktopTaskShown, RailTone> = {
  waiting: "idle",
  current: "good",
  human: "warning",
  blocked: "serious",
  handled: "done",
  reported: "done",
  cancelled: "skipped",
};

const TONE_ICON = {
  idle: commonIcons.stateNotReached,
  start: commonIcons.stateNotReached,
  skipped: commonIcons.stateStopped,
  good: commonIcons.stateRunning,
  warning: commonIcons.stateYourTurn,
  serious: editorIcons.problem,
  done: commonIcons.stateEnded,
} as const satisfies Record<RailTone, unknown>;

// 한 묶음에 task가 여럿이면 가장 급한 것의 색을 묶음이 쓴다.
const TONE_ORDER: readonly RailTone[] = [
  "serious",
  "warning",
  "good",
  "idle",
  "done",
  "skipped",
];

/** 화면에 적는 task 이름. 같은 step의 둘째부터는 번호가 붙는다(implement #2). */
const labelOf = (entry: TaskEntry): string =>
  entry.ordinal === null
    ? entry.name
    : t("workflow.label.task-ordinal-name", {
        name: entry.name,
        count: entry.ordinal,
      });

function statusText(entry: TaskEntry): string {
  if (entry.notice?.kind === "step_stalled") {
    return t("workflow.label.step-stalled");
  }
  if (entry.notice?.kind === "not_handed") {
    return t("workflow.label.step-blocked");
  }
  if (
    entry.remote !== null &&
    entry.shown === "current" &&
    entry.remote.delivery !== null &&
    entry.remote.delivery !== "running"
  ) {
    return t("workflow.label.step-remote-waiting", {
      computer: entry.remote.computer,
    });
  }
  return t(TASK_KEY[entry.shown]);
}

function RefList({
  refs,
  onOpenFile,
}: {
  refs: readonly string[];
  onOpenFile: ((path: string) => void) | null;
}) {
  return (
    <ul className={styles.refs}>
      {refs.map((path) => (
        <li key={path} className={styles.refItem}>
          {onOpenFile !== null ? (
            <button
              type="button"
              className={styles.refButton}
              onClick={() => onOpenFile(path)}
              data-ref-path={path}
            >
              <Icon icon={commonIcons.documents} pixels={iconPixels("base")} />
              <span className={styles.refPath}>{path}</span>
              <span className={styles.refOpen} aria-hidden="true">
                <Icon icon={actionIcons.open} pixels={iconPixels("base")} />
              </span>
            </button>
          ) : (
            <span className={styles.refStatic} data-ref-path={path}>
              <Icon icon={commonIcons.documents} pixels={iconPixels("base")} />
              <span className={styles.refPath}>{path}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function SessionBlock({
  title,
  nodes,
  shared,
}: {
  title: string;
  nodes: readonly WorkflowSessionNodeView[];
  shared: Shared;
}) {
  const rows = buildSessionTree(nodes, shared.dotOf);
  if (rows.length === 0) return null;
  return (
    <div className={styles.block} data-sessions="">
      <div className={styles.blockHead}>
        <span className={styles.blockTitle}>{title}</span>
        <span className={styles.blockSummary} data-sessions-summary="">
          {sessionSummaryText(summarizeSessions(rows))}
        </span>
      </div>
      <SessionRows
        rows={rows}
        faceOf={shared.faceOf}
        openerOf={shared.openerOf}
        workspaceNameOf={shared.workspaceNameOf}
      />
    </div>
  );
}

function TaskCard({ entry, shared }: { entry: TaskEntry; shared: Shared }) {
  const { detail, faceOf } = shared;
  const { task } = entry;
  const label = labelOf(entry);
  const now =
    detail.instance.state === "running" ? nowOfTask(entry, label) : null;
  // 사람이 고르기 전에는 지금 일이 있는 task(돎, 사람 차례, 막힘)만 펼쳐져 있다.
  const [opened, setOpened] = useState<boolean | null>(null);
  const open = opened ?? now !== null;
  const own = detail.lines.filter(
    (line) => "task" in line && line.task === task.key,
  );
  const report = entry.report;
  const result =
    report !== undefined ? textOf(detail, report, faceOf) : entry.summary;
  const nowSession =
    now !== null &&
    (now.kind === "human" ||
      now.kind === "human_checkpoint" ||
      now.kind === "working" ||
      now.kind === "blocked")
      ? now.session
      : null;
  const hasMore =
    result !== undefined ||
    entry.error !== undefined ||
    now !== null ||
    entry.sessions.length > 0 ||
    entry.refs.length > 0 ||
    own.length > 0 ||
    entry.notStarted.length > 0 ||
    task.input !== null;
  // session 목록을 받지 못한 run(옛 기록)에서도 task를 받은 대화로 갈 길을 둔다.
  const openReceiver =
    entry.sessions.length === 0 &&
    entry.session !== null &&
    entry.session !== nowSession
      ? shared.openerOf(entry.session)
      : null;
  const waits =
    entry.waitingFor.length === 0
      ? null
      : t(
          task.wait === "any"
            ? "workflow.label.task-waits-for-any"
            : "workflow.label.task-waits-for",
          {
            tasks: entry.waitingFor
              .map((dep) =>
                t("workflow.label.task-wait-item", {
                  task: formatTaskKey(dep.task),
                  state: t(
                    TASK_KEY[
                      dep.state === "pending"
                        ? "waiting"
                        : dep.state === "started"
                          ? "current"
                          : "blocked"
                    ],
                  ),
                }),
              )
              .join(", "),
          },
        );
  const head = (
    <>
      <WhoMark who={entry.cell.with ?? entry.cell.who} faceOf={faceOf} />
      <span className={styles.stepText}>
        <span className={styles.stepName}>{label}</span>
        {entry.cell.who.kind === "program" ? null : (
          <span className={styles.stepWho}>
            {assigneeText(entry.cell, faceOf)}
          </span>
        )}
        {entry.shown === "waiting" || task.after.length === 0 ? null : (
          <span className={styles.stepBadge} data-after={task.after.join(" ")}>
            {t("workflow.label.task-after", {
              tasks: task.after.map(formatTaskKey).join(", "),
            })}
          </span>
        )}
        {waits === null ? null : (
          <span className={styles.stepBadge} data-waits-for="">
            {waits}
          </span>
        )}
        {task.harness_launch === undefined ? null : (
          <span className={styles.stepBadge} data-task-runtime="">
            {task.harness_launch.key === DEFAULT_HARNESS_CHOICE
              ? null
              : `${task.harness_launch.key} · `}
            <RuntimeName runtime={task.harness_launch.harness} />
            {task.harness_launch.config === undefined ? null : (
              <> · {formatHarnessModel(task.harness_launch.config)}</>
            )}
          </span>
        )}
        {entry.account === null ? null : (
          <span
            className={styles.stepBadge}
            data-task-account={entry.account.kind}
          >
            {t("workflow.label.task-account", {
              account: shared.accountText(entry.account),
            })}
          </span>
        )}
      </span>
      <span className={styles.stepStatus}>
        {statusText(entry)}
        {task.finished_at === null ||
        (entry.shown !== "reported" && entry.shown !== "handled") ? null : (
          <span className={styles.stepWhen}> · {whenOf(task.finished_at)}</span>
        )}
      </span>
    </>
  );
  return (
    <div
      className={styles.step}
      data-task={task.key}
      data-step={task.step ?? undefined}
      data-shown={entry.shown}
      data-blocked={entry.shown === "blocked" ? "" : undefined}
      data-open={open ? "" : undefined}
    >
      {hasMore ? (
        <button
          type="button"
          className={styles.stepHead}
          aria-expanded={open}
          onClick={() => setOpened(!open)}
        >
          {head}
          <span className={styles.stepChevron} aria-hidden="true">
            <Icon
              icon={open ? commonIcons.collapse : commonIcons.expand}
              pixels={iconPixels("base")}
            />
          </span>
        </button>
      ) : (
        <div className={styles.stepHead}>{head}</div>
      )}
      {!hasMore ? null : !open ? (
        result === undefined ? null : (
          <p className={styles.reportPreview} data-folded-result="">
            {result}
          </p>
        )
      ) : (
        <div className={styles.stepBody}>
          {now === null ? null : (
            <NowCard
              detail={detail}
              now={now}
              faceOf={faceOf}
              dotOf={shared.dotOf}
              onRetry={shared.onRetry}
              onResume={null}
              onOpenSession={shared.openerOf}
              listed={(session) =>
                entry.sessions.some((node) => node.session === session)
              }
            />
          )}
          {entry.error === undefined || now !== null ? null : entry.shown ===
            "handled" ? (
            <p className={styles.handledNote} data-task-handled-note="">
              <span>{entry.error}</span>
            </p>
          ) : (
            <p className={styles.notice} data-task-error="">
              <Icon icon={editorIcons.problem} pixels={iconPixels("base")} />
              <span>{entry.error}</span>
            </p>
          )}
          {openReceiver === null ? null : (
            <div className={styles.sessionLink}>
              <span className={styles.blockTitle}>
                {t("workflow.label.step-session")}
              </span>
              <span className={styles.actions}>
                <Button
                  size="sm"
                  variant="ghost"
                  trailingIcon={actionIcons.open}
                  onClick={openReceiver}
                  data-task-session=""
                >
                  {t("workflow.button.open-session")}
                </Button>
              </span>
            </div>
          )}
          <SessionBlock
            title={t("workflow.heading.sessions")}
            nodes={entry.sessions}
            shared={shared}
          />
          {task.input === null ? null : (
            <div className={styles.block} data-task-input="">
              <span className={styles.blockTitle}>
                {t("workflow.label.task-input")}
              </span>
              <p className={styles.report}>{task.input}</p>
            </div>
          )}
          {result === undefined ? null : (
            <div className={styles.block} data-report="">
              <div className={styles.blockHead}>
                <span className={styles.blockTitle}>
                  {t("workflow.label.task-result")}
                </span>
                {report === undefined ? null : (
                  <span className={styles.blockSummary}>
                    {t("workflow.label.report-by", {
                      who: lineBy(detail, report, faceOf),
                      when: whenOf(report.at),
                    })}
                  </span>
                )}
              </div>
              <p className={styles.report}>{result}</p>
            </div>
          )}
          {entry.notStarted.length === 0 ? null : (
            <p className={styles.unused} data-not-started="">
              {t("workflow.label.task-next-not-started", {
                steps: entry.notStarted.join(", "),
              })}
            </p>
          )}
          {entry.refs.length === 0 ? null : (
            <div className={styles.block} data-refs="">
              <span className={styles.blockTitle}>
                {t("workflow.heading.refs")}
              </span>
              <RefList refs={entry.refs} onOpenFile={shared.onOpenFile} />
            </div>
          )}
          {own.length === 0 ? null : (
            <Fold
              title={t("workflow.label.activity-title")}
              summary={String(own.length)}
              data-activity=""
            >
              <ol className={styles.lines}>
                {own.map((line) => (
                  <li key={line.seq} className={styles.line}>
                    <span className={styles.lineWho}>
                      {lineBy(detail, line, faceOf)}
                    </span>
                    <span className={styles.lineText}>
                      {textOf(detail, line, faceOf)}
                    </span>
                    <span className={styles.lineWhen}>{whenOf(line.at)}</span>
                  </li>
                ))}
              </ol>
            </Fold>
          )}
        </div>
      )}
    </div>
  );
}

function suggestWorkflowSlug(workflow: string, title: string): string {
  if (
    workflow !== "one-off" &&
    workflowNameSchema.safeParse(workflow).success
  ) {
    return workflow;
  }
  const normalized = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^[^a-z]+/, "")
    .slice(0, 63)
    .replace(/-+$/, "");
  return workflowNameSchema.safeParse(normalized).success ? normalized : "";
}

export function RunView({
  detail,
  hasArtifact,
  faceOf,
  dotOf,
  workspaceNameOf,
  onBack,
  onStop,
  onRetry,
  onResume,
  onRename,
  onEdit,
  onSaveWorkflow,
  onSelectInstance,
  onOpenArtifact,
  onOpenSession,
  onOpenFile,
  canOpenSession,
}: {
  detail: Detail;
  /** workflow에 run artifact가 있다. */
  hasArtifact: boolean;
  faceOf: FaceOf | undefined;
  /** step을 받은 session의 지금 상태. 창이 모르면 undefined다. */
  dotOf: ((session: string) => SessionDot | null) | undefined;
  /** 다른 project에서 도는 session의 project 이름. 없으면 workspace를 적지 않는다. */
  workspaceNameOf?: (project: string) => string | undefined;
  onBack?: (() => void) | null;
  onStop: () => void;
  /** 막힌 task를 같은 session에서 이어서 재시도한다. 없으면 [Continue]를 그리지 않는다. */
  onRetry?: ((task?: string) => void) | null;
  /** 멈춘 flow instance를 replay로 이어 간다. 없으면 [Continue] 단추를 그리지 않는다. */
  onResume?: ((useLatestCode: boolean) => void) | null;
  /** instance 제목을 바꾼다. 없으면 이름 바꾸기 단추를 그리지 않는다. */
  onRename?: ((title: string) => void) | null;
  /** 이 instance에 1:1 연결된 lophn 편집 세션을 split으로 연다. 없으면 단추를 그리지 않는다. */
  onEdit?: (() => void) | null;
  /** 일회성·override instance를 project workflow 폴더로 저장한다. */
  onSaveWorkflow?:
    | ((name: string, overwrite?: boolean) => Promise<SaveWorkflowOutcome>)
    | null;
  /** 자식 sub-workflow나 부모 workflow instance로 이동한다. */
  onSelectInstance?: ((instance: string) => void) | null;
  onOpenArtifact: () => void;
  /** step을 받은 session의 대화를 연다. 없으면 단추를 그리지 않는다. */
  onOpenSession: ((session: string) => void) | null;
  /** 명시적 산출물 파일(`refs`)을 편집기로 연다. 없으면 읽기 전용 목록이다. */
  onOpenFile?: ((path: string) => void) | null;
  /** 이 창이 열 수 있는 session인가. 없으면 모두 연다. */
  canOpenSession: ((session: string) => boolean) | undefined;
}) {
  const { instance } = detail;
  const accountText = useAccountText();
  const worktreeUi = useWorktreeUi();
  const shared: Shared = {
    detail,
    accountText,
    faceOf,
    dotOf,
    // 열지 못하는 session의 단추는 눌러도 아무 일이 없으므로 그리지 않는다.
    openerOf: (session) =>
      onOpenSession === null || canOpenSession?.(session) === false
        ? null
        : () => onOpenSession(session),
    // run의 project에서 도는 session은 자리를 적지 않는다.
    workspaceNameOf: (workspace) =>
      workspace.kind !== "project" || workspace.id === instance.project
        ? undefined
        : workspaceNameOf?.(workspace.id),
    onOpenFile: onOpenFile ?? null,
    onRetry: onRetry ?? null,
    onResume: onResume ?? null,
  };
  const title = instanceTitle(instance);
  const [renaming, setRenaming] = useState(false);
  const [savingOpen, setSavingOpen] = useState(false);
  const [saveSlug, setSaveSlug] = useState("");
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveConflict, setSaveConflict] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);
  const canSaveToProject =
    onSaveWorkflow != null &&
    (instance.one_off === true || instance.overridden === true);
  const openSavePrompt = () => {
    setSaveSlug(suggestWorkflowSlug(instance.workflow, title));
    setSaveError(null);
    setSaveConflict(false);
    setSavedName(null);
    setSavingOpen(true);
  };
  const submitSaveWorkflow = async (overwrite: boolean) => {
    if (onSaveWorkflow == null || saveBusy) return;
    const trimmed = saveSlug.trim();
    if (!workflowNameSchema.safeParse(trimmed).success) {
      setSaveConflict(false);
      setSaveError(t("workflow.error.rename-invalid"));
      return;
    }
    setSaveBusy(true);
    setSaveError(null);
    const outcome = await onSaveWorkflow(trimmed, overwrite);
    setSaveBusy(false);
    if (!outcome.ok) {
      if (outcome.code === "conflict") {
        setSaveConflict(true);
        setSaveError(
          t("workflow.error.save-workflow-conflict", { name: trimmed }),
        );
      } else if (outcome.code === "invalid_input") {
        setSaveConflict(false);
        setSaveError(t("workflow.error.rename-invalid"));
      } else {
        setSaveConflict(false);
        setSaveError(t("workflow.error.save-workflow-failed"));
      }
      return;
    }
    setSavingOpen(false);
    setSaveConflict(false);
    setSaveError(null);
    setSavedName(outcome.name);
  };
  const runNow = nowOf(detail);
  const { entries, rest } = taskEntries(detail);
  const groups = taskGroups(detail, entries);
  const upcoming = upcomingOf(detail, entries);
  const taskRefs = new Set(entries.flatMap((entry) => entry.refs));
  const looseRefs = refsOf(detail).filter((path) => !taskRefs.has(path));
  const runInputs = runInputsOf(detail);
  const children = detail.children ?? [];
  const parentInstance =
    instance.started_by.kind === "workflow"
      ? instance.started_by.instance
      : null;
  const parentLabel =
    parentInstance === null
      ? null
      : detail.parent_title != null && detail.parent_title.trim() !== ""
        ? detail.parent_title
        : parentInstance;
  const openTasks = entries.flatMap((entry) =>
    entry.shown === "human" ? [{ human_turn: true }] : [],
  );
  // 머리 쪽 줄 가운데 한 장이 이미 말한 것(끝남, 멈춤, program 종료, 지금 막힘 줄)은 다시 적지 않는다.
  const nowBlockedSeq =
    runNow?.kind === "blocked" && runNow.line !== null ? runNow.line.seq : null;
  const notes = headLines(detail).filter(
    (line) =>
      line.kind !== "ended" &&
      line.kind !== "stopped" &&
      line.kind !== "program_exited" &&
      line.seq !== nowBlockedSeq,
  );
  const hasLongInput =
    instance.input.trim() !== "" && instance.input.trim() !== title;
  return (
    <section
      className={styles.run}
      aria-label={t("workflow.label.instance")}
      data-instance-view={instance.id}
    >
      {onBack == null || instance.one_off === true ? null : (
        <div className={styles.back}>
          <Button
            size="sm"
            variant="ghost"
            icon={commonIcons.back}
            onClick={onBack}
            data-back=""
          >
            {t("workflow.button.all-runs")}
          </Button>
        </div>
      )}
      <header className={styles.head}>
        <div className={styles.headText}>
          <div className={styles.titleRow}>
            {renaming && onRename != null ? (
              <TitleRenameInput
                value={title}
                onDone={(next) => {
                  setRenaming(false);
                  if (next !== undefined && next !== title) onRename(next);
                }}
              />
            ) : (
              <>
                <h1 className={styles.title}>{title}</h1>
                {onRename == null ? null : (
                  <span className={styles.titleEdit}>
                    <IconButton
                      icon={actionIcons.edit}
                      label={t("workflow.button.rename")}
                      size="sm"
                      onClick={() => setRenaming(true)}
                    />
                  </span>
                )}
              </>
            )}
          </div>
          <div className={styles.meta}>
            <StateMark
              shown={shownOfRun(
                instance.state,
                openTasks,
                detail.derived_status,
              )}
            />
            <span>
              {t("workflow.label.started-at", {
                when: whenOf(instance.created_at),
              })}
            </span>
            {instance.one_off === true ? (
              <span data-workflow-badge="one-off">
                {t("workflow.label.badge-one-off")}
              </span>
            ) : null}
            {instance.overridden === true ? (
              <span data-workflow-badge="overridden">
                {t("workflow.label.badge-overridden")}
              </span>
            ) : null}
            {instance.started_by.kind === "job" ? (
              <span data-started-by="job">
                {instance.started_by.title === null
                  ? t("workflow.label.started-by-job-untitled")
                  : t("workflow.label.started-by-job", {
                      title: instance.started_by.title,
                    })}
              </span>
            ) : instance.started_by.kind === "agent" ? (
              <span data-started-by="agent">
                {t("workflow.label.started-by-agent")}
              </span>
            ) : parentInstance !== null && parentLabel !== null ? (
              onSelectInstance !== null && onSelectInstance !== undefined ? (
                <button
                  type="button"
                  className={styles.parentLink}
                  data-started-by="workflow"
                  onClick={() => onSelectInstance(parentInstance)}
                >
                  {t("workflow.label.started-by-workflow", {
                    instance: parentLabel,
                  })}
                </button>
              ) : (
                <span data-started-by="workflow">
                  {t("workflow.label.started-by-workflow", {
                    instance: parentLabel,
                  })}
                </span>
              )
            ) : null}
            <span className={styles.instanceId} data-instance-id={instance.id}>
              <code className={styles.instanceIdText}>{instance.id}</code>
              <Tooltip content={t("common.button.copy-id")} placement="beside">
                <span className={styles.copyWrap}>
                  <CopyButton
                    text={instance.id}
                    label={t("common.button.copy-id")}
                    clipboard={systemClipboard}
                  />
                </span>
              </Tooltip>
            </span>
          </div>
        </div>
        <span className={styles.actions}>
          {canSaveToProject && !savingOpen ? (
            <Button
              variant="secondary"
              icon={actionIcons.add}
              onClick={openSavePrompt}
              data-save-workflow=""
            >
              {t("workflow.button.save-workflow")}
            </Button>
          ) : null}
          {onEdit != null && instance.state !== "stopped" ? (
            <Button
              variant="secondary"
              icon={actionIcons.edit}
              onClick={onEdit}
              data-edit-with-lophn=""
            >
              {t("workflow.button.edit-run")}
            </Button>
          ) : null}
          {hasArtifact ? (
            <Button trailingIcon={actionIcons.open} onClick={onOpenArtifact}>
              {t("workflow.button.open-instance-artifact")}
            </Button>
          ) : null}
          {instance.state === "running" ? (
            <Button
              variant="danger"
              icon={actionIcons.stop}
              onClick={onStop}
              data-stop=""
            >
              {t("workflow.button.stop")}
            </Button>
          ) : null}
        </span>
      </header>
      {savingOpen ? (
        <div className={styles.saveBar} data-save-workflow-bar="">
          <div className={styles.saveRow}>
            <div className={styles.saveField}>
              <Field label={t("workflow.label.save-workflow-slug")}>
                <Input
                  value={saveSlug}
                  autoFocus
                  disabled={saveBusy}
                  placeholder={t("workflow.placeholder.save-workflow-slug")}
                  onChange={(event) => {
                    setSaveSlug(event.currentTarget.value);
                    setSaveError(null);
                    setSaveConflict(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !saveBusy) {
                      event.preventDefault();
                      void submitSaveWorkflow(false);
                    } else if (event.key === "Escape" && !saveBusy) {
                      setSavingOpen(false);
                    }
                  }}
                />
              </Field>
            </div>
            <span className={styles.actions}>
              <Button
                size="sm"
                variant="primary"
                disabled={saveBusy || saveSlug.trim() === ""}
                onClick={() => void submitSaveWorkflow(false)}
                data-save-workflow-confirm=""
              >
                {t("workflow.button.save-workflow-confirm")}
              </Button>
              {saveConflict ? (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={saveBusy}
                  onClick={() => void submitSaveWorkflow(true)}
                  data-save-workflow-overwrite=""
                >
                  {t("workflow.button.save-workflow-overwrite")}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                disabled={saveBusy}
                onClick={() => setSavingOpen(false)}
              >
                {t("common.button.cancel")}
              </Button>
            </span>
          </div>
          {saveError === null ? null : (
            <p className={styles.saveError} role="alert">
              {saveError}
            </p>
          )}
        </div>
      ) : savedName !== null ? (
        <p className={styles.saveDone} data-save-workflow-done="">
          {t("workflow.note.save-workflow-done", { name: savedName })}
        </p>
      ) : null}
      {detail.worktrees !== undefined && detail.worktrees.length > 0 ? (
        <section className={styles.worktrees} data-run-worktrees="">
          {detail.worktrees.map((wt) => {
            const live = worktreeUi?.worktrees.byId(wt.id);
            const branch =
              live !== undefined
                ? branchLabelOf(live)
                : (wt.branch ?? wt.label);
            const isMissing =
              wt.status === "missing" || live?.status.presence === "missing";
            const isRemoved = wt.status === "removed";
            const changed =
              live !== undefined ? changedCountOf(live.status) : null;
            const ahead = live?.status.ahead ?? 0;
            const behind = live?.status.behind ?? 0;
            const canOpenSc =
              worktreeUi !== null &&
              !isRemoved &&
              !isMissing &&
              wt.status === "ready";
            const canRemove =
              worktreeUi !== null &&
              !worktreeUi.readOnly &&
              instance.state !== "running" &&
              !isRemoved;
            return (
              <div
                key={wt.id}
                className={styles.worktreeRow}
                data-run-worktree={wt.id}
              >
                <span className={styles.worktreeIcon}>
                  <Icon
                    icon={sourceControlIcons.branch}
                    pixels={iconPixels("base")}
                  />
                </span>
                <div className={styles.worktreeInfo}>
                  <span className={styles.worktreeBranch}>{branch}</span>
                  {wt.label !== "" && wt.label !== branch ? (
                    <span className={styles.worktreeLabel}>{wt.label}</span>
                  ) : null}
                  {isRemoved ? (
                    <span className={styles.worktreeChip}>
                      {t("workflow.label.worktree-removed")}
                    </span>
                  ) : isMissing ? (
                    <span className={styles.worktreeChip} data-tone="warning">
                      {t("workflow.label.worktree-missing")}
                    </span>
                  ) : changed !== null ? (
                    <span
                      className={styles.worktreeChip}
                      data-tone={changed > 0 ? "active" : undefined}
                    >
                      {changed === 0
                        ? t("workflow.label.worktree-clean")
                        : t("workflow.label.worktree-changed", {
                            count: changed,
                          })}
                    </span>
                  ) : null}
                  {!isRemoved && !isMissing && (ahead > 0 || behind > 0) ? (
                    <span className={styles.worktreeChip}>
                      {ahead > 0 ? `↑${ahead}` : ""}
                      {ahead > 0 && behind > 0 ? " " : ""}
                      {behind > 0 ? `↓${behind}` : ""}
                    </span>
                  ) : null}
                </div>
                <span className={styles.worktreeActions}>
                  {canOpenSc ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      trailingIcon={actionIcons.open}
                      onClick={() =>
                        worktreeUi.showInSourceControl({
                          kind: "worktree",
                          id: wt.id,
                        })
                      }
                      data-open-source-control={wt.id}
                    >
                      {t("workflow.button.open-source-control")}
                    </Button>
                  ) : null}
                  {canRemove ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={actionIcons.delete}
                      onClick={() => worktreeUi.openRemove(wt.id)}
                      data-remove-worktree={wt.id}
                    >
                      {t("workflow.button.remove-worktree")}
                    </Button>
                  ) : null}
                </span>
              </div>
            );
          })}
        </section>
      ) : null}
      {!hasLongInput && runInputs.length === 0 ? null : (
        <Fold
          title={t("workflow.heading.run-input")}
          summary={runInputs
            .map((item) =>
              t("workflow.label.setting-value", {
                label: item.key,
                value: item.value,
              }),
            )
            .join(" · ")}
          data-inputs=""
        >
          {hasLongInput ? (
            <p className={styles.inputText}>{instance.input}</p>
          ) : null}
          {runInputs.length === 0 ? null : (
            <dl className={styles.inputs}>
              {runInputs.map((item) => (
                <div
                  key={item.key}
                  className={styles.inputRow}
                  data-input-key={item.key}
                >
                  <dt className={styles.inputKey}>{item.key}</dt>
                  <dd className={styles.inputValue}>{item.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </Fold>
      )}
      {runNow === null ? null : (
        <NowCard
          detail={detail}
          now={runNow}
          faceOf={faceOf}
          dotOf={dotOf}
          onRetry={onRetry ?? null}
          onResume={onResume ?? null}
          onOpenSession={shared.openerOf}
          listed={(session) =>
            detail.sessions?.some((node) => node.session === session) === true
          }
        />
      )}
      {notes.length === 0 ? null : (
        <ul className={styles.notes} aria-label={t("workflow.label.notes")}>
          {notes.map((line) => (
            <li key={line.seq}>
              {t("workflow.label.note-line", {
                who: lineBy(detail, line, faceOf),
                text: textOf(detail, line, faceOf),
              })}{" "}
              · {whenOf(line.at)}
            </li>
          ))}
        </ul>
      )}
      {groups.length === 0 && upcoming.length === 0 ? null : (
        <Rail label={t("workflow.label.tasks")}>
          {groups.map((group) => {
            const tone =
              TONE_ORDER.find((one) =>
                group.some((entry) => SHOWN_TONE[entry.shown] === one),
              ) ?? "idle";
            return (
              <RailStage
                key={group[0]!.task.key}
                tone={tone}
                bare
                marker={
                  <Icon icon={TONE_ICON[tone]} pixels={iconPixels("large")} />
                }
                data-tasks={group.map((entry) => entry.task.key).join(" ")}
                data-together={group.length > 1 ? "" : undefined}
              >
                {group.length === 1 ? (
                  <TaskCard entry={group[0]!} shared={shared} />
                ) : (
                  <div className={styles.parallelStage} data-parallel-stage="">
                    <div className={styles.parallelHead}>
                      <span className={styles.parallelLabel}>
                        {t("workflow.label.started-together", {
                          count: group.length,
                        })}
                      </span>
                    </div>
                    {group.map((entry) => (
                      <div key={entry.task.key} className={styles.parallelCard}>
                        <TaskCard entry={entry} shared={shared} />
                      </div>
                    ))}
                  </div>
                )}
              </RailStage>
            );
          })}
          {upcoming.map((cell, index) => (
            <RailStage
              key={`upcoming-${cell.name}`}
              tone="idle"
              marker={
                <Icon
                  icon={commonIcons.stateNotReached}
                  pixels={iconPixels("large")}
                />
              }
              bare
              data-upcoming={cell.name}
            >
              <div className={styles.upcoming}>
                {index === 0 ? (
                  <span className={styles.parallelLabel}>
                    {t("workflow.label.upcoming")}
                  </span>
                ) : null}
                <div className={styles.stepHead}>
                  <WhoMark who={cell.who} faceOf={faceOf} />
                  <span className={styles.stepText}>
                    <span className={styles.stepName}>{cell.name}</span>
                    {cell.who.kind === "program" ? null : (
                      <span className={styles.stepWho}>
                        {assigneeText(cell, faceOf)}
                      </span>
                    )}
                  </span>
                </div>
              </div>
            </RailStage>
          ))}
        </Rail>
      )}
      {rest.length === 0 ? null : (
        <SessionBlock
          title={t(
            entries.length === 0
              ? "workflow.heading.sessions"
              : "workflow.heading.other-sessions",
          )}
          nodes={rest}
          shared={shared}
        />
      )}
      {looseRefs.length === 0 ? null : (
        <div className={styles.block} data-refs="">
          <span className={styles.blockTitle}>
            {t("workflow.heading.refs")}
          </span>
          <RefList refs={looseRefs} onOpenFile={shared.onOpenFile} />
        </div>
      )}
      {children.length === 0 ? null : (
        <div className={styles.block} data-children="">
          <div className={styles.blockHead}>
            <span className={styles.blockTitle}>
              {t("workflow.heading.children")}
            </span>
            <span className={styles.blockSummary}>{children.length}</span>
          </div>
          <ul className={styles.children}>
            {children.map((child) => {
              const shown = shownOfRun(child.state, [], child.derived_status);
              const when =
                child.ended_at !== null
                  ? t("workflow.label.finished-at", {
                      when: whenOf(child.ended_at),
                    })
                  : t("workflow.label.started-at", {
                      when: whenOf(child.started_at),
                    });
              const body = (
                <>
                  <span className={styles.childMain}>
                    <span className={styles.childName}>
                      {child.title != null && child.title.trim() !== ""
                        ? `${child.title} / ${child.workflow}`
                        : child.workflow}
                    </span>
                    <span className={styles.childMeta}>
                      <StateMark shown={shown} />
                      <span>{when}</span>
                    </span>
                  </span>
                  {onSelectInstance !== null &&
                  onSelectInstance !== undefined ? (
                    <span className={styles.childGo} aria-hidden="true">
                      <Icon
                        icon={commonIcons.expand}
                        pixels={iconPixels("base")}
                      />
                    </span>
                  ) : null}
                </>
              );
              return (
                <li
                  key={child.instance}
                  data-child-instance={child.instance}
                  data-derived-status={child.derived_status}
                >
                  {onSelectInstance !== null &&
                  onSelectInstance !== undefined ? (
                    <button
                      type="button"
                      className={styles.childRow}
                      onClick={() => onSelectInstance(child.instance)}
                    >
                      {body}
                    </button>
                  ) : (
                    <div className={styles.childStatic}>{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

function TitleRenameInput({
  value,
  onDone,
}: {
  value: string;
  onDone: (next: string | undefined) => void;
}) {
  const done = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const finish = (next: string | undefined) => {
    if (done.current) return;
    done.current = true;
    onDone(next);
  };
  const typed = (el: HTMLInputElement) => el.value.trim() || value;
  return (
    <input
      ref={input}
      className={styles.titleInput}
      aria-label={t("workflow.button.rename")}
      defaultValue={value}
      onBlur={(event) => finish(typed(event.currentTarget))}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") finish(typed(event.currentTarget));
        else if (event.key === "Escape") finish(undefined);
      }}
    />
  );
}
