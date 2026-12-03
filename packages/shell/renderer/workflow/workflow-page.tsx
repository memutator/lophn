// workflow 탭 한 개의 본문. 화면은 둘이다: workflow 화면(이름, 도는 run, 새 run 칸과 그 안의 세로 step, 지난 run)과 run 하나의 화면.
// 탭이 고른 run이 있으면 run 화면이고 [All runs]로 돌아온다. `host`를 모른다. 탭 kind가 props를 채우고, gallery는 Workspace 없이 세운다.

import { t } from "@lophn/i18n";
import {
  EmptyState,
  ErrorState,
  Skeleton,
  useDelayedLoading,
} from "@lophn/ui/feedback";
import { Toast } from "@lophn/ui/overlay";
import { Button, Icon, IconButton } from "@lophn/ui/primitives";
import { CodeBlock, Markdown } from "@lophn/ui/reading";
import { iconPixels } from "@lophn/ui/shared";
import { type ReactElement, useEffect, useState } from "react";

import {
  actionIcons,
  commonIcons,
  editorIcons,
  homeIcons,
  workspaceIcons,
} from "../icons/mod.ts";
import type { SessionDot } from "../parts/agent-session/activity.ts";
import type {
  WorkflowEntryView,
  WorkflowInstanceSummaryView,
  WorkflowSessionNodeView,
  WorkspaceSource,
} from "../workspace/source.ts";
import { useAccountText } from "./account-text.ts";
import { Fold } from "./fold.tsx";
import {
  assigneeText,
  type FaceOf,
  groupRuns,
  type RichWorkflowEntryView,
  runningCount,
  stepCell,
  whoName,
  whoOf,
  workflowProblemText,
} from "./model.ts";
import { RunList } from "./run-list.tsx";
import { RunView } from "./run-view.tsx";
import { StartBox } from "./start-box.tsx";
import { useWorkflow } from "./use-workflow.ts";
import { WhoMark } from "./who.tsx";
import styles from "./workflow-page.module.css";

export interface WorkflowPageProps {
  /** prj id. */
  project: string;
  /** 정의 id. 일회성이나 지운 workflow의 instance 탭은 기록된 이름이다. */
  workflow: string;
  /** 탭이 고른 run. 없으면 workflow 화면이다. */
  instance: string | null;
  source: WorkspaceSource;
  /** definition은 run 화면에서 workflow 화면으로 돌아갈 때의 정의 id다(instance 탭은 이름만 알아서 여기서 받는다). */
  onInstance: (instance: string | null, definition?: string) => void;
  /** 새 run이 시작됐을 때 그 instance 전용 desk로 이동한다. 없으면 `onInstance`로 연다. */
  onStarted?: (started: {
    readonly instance: string;
    readonly title: string | null;
  }) => void;
  /** 실행 중인 run 줄을 눌렀을 때 그 instance 전용 desk로 이동한다. 없으면 `onInstance`로 연다. */
  onOpenActiveInstance?: (item: WorkflowInstanceSummaryView) => void;
  /** definition은 artifact가 든 정의(id와 지금 이름)다. artifact는 정의 id로 가리킨다. */
  onOpenArtifact: (
    view: "static" | "instance",
    instance: string | undefined,
    definition: { readonly id: string; readonly name: string },
  ) => void;
  /** step을 받은 session의 대화를 연다. null이면 단추를 그리지 않는다. */
  onOpenSession:
    | ((session: string, node?: WorkflowSessionNodeView) => void)
    | null;
  /** 산출물 파일 경로를 편집기로 연다. 없으면 클릭할 수 없는 경로 글로만 보인다. */
  onOpenFile?: ((path: string) => void) | null;
  /** 시작 전(instance 생략) 또는 실행 중(instance 지정) workflow 편집용 lophn 세션을 split으로 연다. */
  onOpenEditor?:
    | ((opened: {
        readonly session: string;
        readonly agent: string;
        readonly instance?: string;
      }) => void)
    | null;
  /** 이 창이 열 수 있는 session인가. 없으면 모두 연다. */
  canOpenSession?: (session: string) => boolean;
  /** 참가자 agent의 얼굴. 없으면 선언에 적힌 이름만 보인다. */
  faceOf?: FaceOf;
  /** session의 지금 상태. 없으면 run 화면이 session의 기다림을 모른다. */
  dotOf?: (session: string) => SessionDot | null;
}

/** project id → 이름. 다른 project에서 도는 session의 자리를 id 대신 이름으로 적는 데 쓴다. */
function useProjectNames(source: WorkspaceSource) {
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    let live = true;
    void source.projects().then((result) => {
      if (live && result.ok) {
        setNames(new Map(result.value.map((item) => [item.id, item.title])));
      }
    });
    return () => {
      live = false;
    };
  }, [source]);
  return names;
}

export function WorkflowPage(props: WorkflowPageProps): ReactElement {
  const { instance, onInstance, faceOf } = props;
  const state = useWorkflow(props);
  const projectNames = useProjectNames(props.source);
  const { definitions, instances, detail, notice } = state;
  const showPageLoading = useDelayedLoading(definitions.state === "loading");
  const showRunsLoading = useDelayedLoading(
    definitions.state === "ready" && instances === null,
  );
  const showRunLoading = useDelayedLoading(
    instance !== null && detail === null,
  );

  const toast =
    notice === null ? null : (
      <div className={styles.toastSlot}>
        <Toast
          tone="error"
          title={notice.title}
          body={notice.body}
          onClose={state.closeNotice}
        />
      </div>
    );
  const entry = definitions.state === "ready" ? definitions.entry : null;
  // 일회성 workflow나 지워진 workflow의 instance는 폴더 정의가 없어도 Run 화면을 그대로 연다.
  if (instance !== null) {
    return (
      <>
        {toast}
        <div className={styles.page} data-workflow-page="run">
          {detail === null ? (
            <>
              {entry === null ? null : (
                <div>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={commonIcons.back}
                    onClick={() => onInstance(null, entry?.id ?? undefined)}
                  >
                    {t("workflow.button.all-runs")}
                  </Button>
                </div>
              )}
              {showRunLoading ? <Skeleton shape="line" lines={6} /> : null}
            </>
          ) : (
            <RunView
              detail={detail}
              hasArtifact={entry?.artifacts.instance ?? false}
              faceOf={faceOf}
              dotOf={props.dotOf}
              workspaceNameOf={(project) => projectNames.get(project)}
              onBack={
                detail.instance.one_off === true && entry === null
                  ? null
                  : () => onInstance(null, entry?.id ?? undefined)
              }
              onStop={state.stop}
              onRetry={state.retry}
              onResume={state.resume}
              onRename={
                props.source.renameWorkflowInstance === undefined
                  ? null
                  : state.rename
              }
              onEdit={
                props.onOpenEditor != null &&
                props.source.openWorkflowEditor !== undefined
                  ? () => state.openEditor(detail.instance.id)
                  : null
              }
              onSaveWorkflow={state.saveWorkflow ?? null}
              onSelectInstance={(next) => onInstance(next)}
              onOpenArtifact={() =>
                entry?.id != null &&
                props.onOpenArtifact("instance", detail.instance.id, {
                  id: entry.id,
                  name: entry.name,
                })
              }
              onOpenSession={
                props.onOpenSession === null
                  ? null
                  : (session) =>
                      props.onOpenSession?.(
                        session,
                        detail.sessions?.find((one) => one.session === session),
                      )
              }
              onOpenFile={props.onOpenFile ?? null}
              canOpenSession={props.canOpenSession}
            />
          )}
        </div>
      </>
    );
  }
  if (definitions.state === "loading") {
    return (
      <div className={styles.page} data-workflow-page="loading">
        {showPageLoading ? <Skeleton shape="line" lines={6} /> : null}
      </div>
    );
  }
  if (definitions.state === "failed") {
    return (
      <div className={styles.page} data-workflow-page="failed">
        <ErrorState
          target={t("workflow.label.target")}
          onRetry={state.refresh}
        />
      </div>
    );
  }
  if (entry === null) {
    return (
      <div className={styles.page} data-workflow-page="not-found">
        <EmptyState
          icon={commonIcons.workflow}
          message={t("workflow.empty.not-found")}
          action={{
            label: t("workflow.button.refresh"),
            onSelect: state.refresh,
          }}
        />
      </div>
    );
  }
  const groups = instances === null ? null : groupRuns(instances);
  const active =
    groups === null
      ? []
      : [...groups.needsYou, ...groups.blocked, ...groups.running];
  return (
    <>
      {toast}
      <div className={styles.page} data-workflow-page="ready">
        <Head
          entry={entry}
          running={instances === null ? 0 : runningCount(instances)}
          onOpenArtifact={() =>
            entry.id !== null &&
            props.onOpenArtifact("static", undefined, {
              id: entry.id,
              name: entry.name,
            })
          }
          onRefresh={state.refresh}
        />
        {entry.flow_sdk_status === "required" ? (
          <p className={styles.sdkNotice} data-flow-sdk-required="">
            <span className={styles.sdkNoticeMark}>
              <Icon icon={homeIcons.details} pixels={iconPixels("base")} />
            </span>
            <span>
              {t("workflow.note.flow-sdk-required", {
                version: entry.flow_sdk ?? "",
              })}
            </span>
          </p>
        ) : entry.problem === null ? null : (
          <p className={styles.problem} data-problem={entry.problem.reason}>
            <span
              className={styles.problemMark}
              data-tone={
                entry.invalid ||
                entry.problem.reason === "invalid_inputs" ||
                entry.problem.reason === "broken_flow"
                  ? "critical"
                  : "neutral"
              }
            >
              <Icon
                icon={
                  entry.invalid ||
                  entry.problem.reason === "invalid_inputs" ||
                  entry.problem.reason === "broken_flow"
                    ? editorIcons.problem
                    : homeIcons.details
                }
                pixels={iconPixels("base")}
              />
            </span>
            <span>{workflowProblemText(entry.problem)}</span>
          </p>
        )}
        {entry.doc !== undefined && entry.doc.trim() !== "" ? (
          <section className={styles.doc} data-workflow-doc="">
            <Markdown source={entry.doc} variant="chat" />
          </section>
        ) : null}
        {entry.invalid ? null : (
          <>
            <WorkflowInspector entry={entry} faceOf={faceOf} />
            {/* 도는 run은 새 run 칸보다 먼저 온다: 탭을 열면 사람을 기다리는 run이 가장 위에 있다. */}
            {active.length === 0 ? null : (
              <RunList
                instances={active}
                part="active"
                onSelect={(id) => {
                  const found = active.find((item) => item.id === id);
                  if (
                    found !== undefined &&
                    props.onOpenActiveInstance !== undefined
                  ) {
                    props.onOpenActiveInstance(found);
                  } else {
                    onInstance(id);
                  }
                }}
              />
            )}
            <StartBox
              key={entry.key}
              entry={entry}
              callableAgents={definitions.callableAgents}
              stepModes={state.stepModes}
              participantModes={state.participantModes}
              participantHarnesses={state.participantHarnesses}
              faceOf={faceOf}
              onStart={state.start}
              onCustomize={
                props.onOpenEditor != null &&
                props.source.openWorkflowEditor !== undefined
                  ? () => state.openEditor(undefined)
                  : null
              }
              onSaveDefault={state.saveDefaults}
              onSaveStepModeDefault={state.saveStepModeDefault}
              onSaveParticipantModeDefault={state.saveParticipantModeDefault}
            />
            <section className={styles.section}>
              {instances === null && showRunsLoading ? (
                <Skeleton shape="line" lines={3} />
              ) : null}
              {instances?.length === 0 ? (
                <p className={styles.empty}>{t("workflow.empty.instances")}</p>
              ) : null}
              {groups !== null && groups.earlier.length > 0 ? (
                <RunList
                  instances={groups.earlier}
                  part="earlier"
                  onSelect={onInstance}
                />
              ) : null}
            </section>
          </>
        )}
      </div>
    </>
  );
}

function Head({
  entry,
  running,
  onOpenArtifact,
  onRefresh,
}: {
  entry: RichWorkflowEntryView | WorkflowEntryView;
  running: number;
  onOpenArtifact: () => void;
  onRefresh: () => void;
}) {
  const sub =
    entry.kind === "agent" || entry.kind === "flow"
      ? t("workflow.label.sub-playbook", { count: running })
      : t("workflow.label.sub-unreadable");
  return (
    <header className={styles.head}>
      <span className={styles.headIcon}>
        <Icon icon={commonIcons.workflow} pixels={iconPixels("large")} />
      </span>
      <div className={styles.headText}>
        <h1 className={styles.title}>{entry.name}</h1>
        <p className={styles.sub}>{sub}</p>
      </div>
      <span className={styles.actions}>
        <IconButton
          icon={workspaceIcons.refresh}
          label={t("workflow.button.refresh")}
          size="sm"
          onClick={onRefresh}
        />
        {entry.artifacts.static ? (
          <Button trailingIcon={actionIcons.open} onClick={onOpenArtifact}>
            {t("workflow.button.open-artifact")}
          </Button>
        ) : null}
      </span>
    </header>
  );
}

function WorkflowInspector({
  entry,
  faceOf,
}: {
  entry: RichWorkflowEntryView;
  faceOf: FaceOf | undefined;
}) {
  const accountText = useAccountText();
  const participants = Object.entries(entry.participants ?? {});
  const steps = entry.steps ?? [];
  const hasFlowCode =
    entry.flow_code !== undefined && entry.flow_code.trim() !== "";
  if (!hasFlowCode && steps.length === 0 && participants.length === 0) {
    return null;
  }
  const summaryParts: string[] = [];
  if (hasFlowCode) summaryParts.push("flow.ts");
  if (steps.length > 0) summaryParts.push(`${steps.length} steps`);
  else if (participants.length > 0) {
    summaryParts.push(`${participants.length} participants`);
  }
  return (
    <Fold
      title={t("workflow.heading.inspect-workflow")}
      summary={summaryParts.join(" · ")}
      data-inspect-workflow=""
    >
      <div className={styles.inspect}>
        {participants.length === 0 ? null : (
          <div className={styles.inspectBlock}>
            <span className={styles.inspectTitle}>
              {t("workflow.heading.participants")}
            </span>
            <ul className={styles.inspectList}>
              {participants.map(([key, participant]) => {
                const who = whoOf(entry.participants, key);
                const resolvedName = whoName(who, faceOf);
                const worktree =
                  "worktree" in participant ? participant.worktree : undefined;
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
                    className={styles.inspectItem}
                    data-inspect-participant={key}
                  >
                    <div className={styles.inspectRow}>
                      <WhoMark who={who} faceOf={faceOf} />
                      <span className={styles.inspectName}>{resolvedName}</span>
                      {resolvedName !== key ? (
                        <span className={styles.inspectMeta}>({key})</span>
                      ) : null}
                      {worktree === undefined ? null : (
                        <span
                          className={styles.inspectChip}
                          data-worktree={worktree}
                        >
                          {t(
                            worktree === "new"
                              ? "workflow.label.worktree-new"
                              : "workflow.label.worktree-inherit",
                          )}
                        </span>
                      )}
                      {openMode === undefined ? null : (
                        <span className={styles.inspectChip}>
                          {t(
                            openMode === "tab"
                              ? "workflow.label.session-open-tab"
                              : "workflow.label.session-open-background",
                          )}
                        </span>
                      )}
                      {account === null ? null : (
                        <span
                          className={styles.inspectChip}
                          data-account={account.kind}
                        >
                          {t("workflow.label.task-account", {
                            account: accountText(account),
                          })}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {hasFlowCode && entry.flow_code !== undefined ? (
          <div className={styles.inspectBlock} data-inspect-flow-code="">
            <span className={styles.inspectTitle}>flow.ts</span>
            <CodeBlock code={entry.flow_code} language="ts" />
          </div>
        ) : null}
        {steps.length === 0 ? null : (
          <div className={styles.inspectBlock} data-inspect-steps="">
            <span className={styles.inspectTitle}>
              {t("workflow.label.steps")}
            </span>
            <ul className={styles.inspectList}>
              {steps.map((step) => {
                const cell = stepCell(entry.participants, step);
                const account =
                  step.credential !== undefined
                    ? ({ kind: "provider", ref: step.credential } as const)
                    : step.harness_account !== undefined
                      ? ({
                          kind: "harness",
                          ref: step.harness_account,
                        } as const)
                      : null;
                return (
                  <li
                    key={step.name}
                    className={styles.inspectItem}
                    data-inspect-step={step.name}
                  >
                    <div className={styles.inspectRow}>
                      <WhoMark who={cell.who} faceOf={faceOf} />
                      <span className={styles.inspectName}>{step.name}</span>
                      <span className={styles.inspectMeta}>
                        {assigneeText(cell, faceOf)}
                      </span>
                      {step.worktree === undefined ? null : (
                        <span
                          className={styles.inspectChip}
                          data-worktree={step.worktree}
                        >
                          {t(
                            step.worktree === "new"
                              ? "workflow.label.worktree-new"
                              : "workflow.label.worktree-inherit",
                          )}
                        </span>
                      )}
                      {step.open === undefined ? null : (
                        <span className={styles.inspectChip}>
                          {t(
                            step.open === "tab"
                              ? "workflow.label.session-open-tab"
                              : "workflow.label.session-open-background",
                          )}
                        </span>
                      )}
                      {account === null ? null : (
                        <span
                          className={styles.inspectChip}
                          data-account={account.kind}
                        >
                          {t("workflow.label.task-account", {
                            account: accountText(account),
                          })}
                        </span>
                      )}
                    </div>
                    {step.prompt === undefined ||
                    step.prompt.trim() === "" ? null : (
                      <p className={styles.inspectPrompt}>{step.prompt}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </Fold>
  );
}
