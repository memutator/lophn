// workflow 탭 한 개의 본문: 정의 하나의 이름, 시작하지 못하는 이유, 시작 폼과 run 목록(CoordinatorRuns), 지침(workflow.md).
// `host`를 모른다. 탭 kind가 props를 채우고, gallery는 Workspace 없이 세운다.

import { t } from "@lophn/i18n";
import {
  EmptyState,
  ErrorState,
  Skeleton,
  useDelayedLoading,
} from "@lophn/ui/feedback";
import { Button, Icon, IconButton } from "@lophn/ui/primitives";
import { Markdown } from "@lophn/ui/reading";
import { iconPixels } from "@lophn/ui/shared";
import { memo, type ReactElement } from "react";

import {
  WORKFLOW_DECLARATION_FILE,
  WORKFLOW_DOC_FILE,
} from "../../../protocol/workflows/paths.ts";
import { useFollowedRead } from "../desktop/connection/core-read.ts";
import {
  actionIcons,
  commonIcons,
  editorIcons,
  workspaceIcons,
} from "../icons/mod.ts";
import type {
  CallableAgentOptionView,
  WorkflowEntryView,
  WorkspaceSource,
} from "../workspace/source.ts";
import { CoordinatorRuns } from "./coordinator-runs.tsx";
import type {
  FaceOf,
  OpenWorkflowRunDesk,
  OpenWorkflowSession,
} from "./model.ts";
import styles from "./workflow-page.module.css";

function joinWorkflowFile(folder: string, file: string): string {
  const trimmed = folder.replace(/[\/]+$/, "");
  const sep = trimmed.includes("\\") && !trimmed.includes("/") ? "\\" : "/";
  return `${trimmed}${sep}${file}`;
}

export interface WorkflowPageProps {
  /** prj id. */
  project: string;
  /** 정의 id. workflow.yaml을 읽지 못해 id가 없는 폴더는 이름이다. */
  workflow: string;
  source: WorkspaceSource;
  /** run의 coordinator session이나 그 자식 session의 대화를 연다. null이면 단추를 그리지 않는다. */
  onOpenSession: OpenWorkflowSession | null;
  /** 새 run을 시작했을 때 그 run의 desk로 이동한다. */
  onStartRun?: OpenWorkflowRunDesk | null;
  /** workflow.md·workflow.yaml을 편집기로 연다. 없으면 단추를 그리지 않는다. */
  onOpenFile?: ((path: string) => void) | null;
  /** agent의 얼굴. 없으면 session id만 보인다. */
  faceOf?: FaceOf;
}

export const WorkflowPage = memo(function WorkflowPage(
  props: WorkflowPageProps,
): ReactElement {
  const { project, workflow, source } = props;
  // workflow 폴더를 파일로 고치면 core가 바뀜을 알리지 않는다. 그때는 [Refresh]로 다시 읽는다.
  const definitions = useFollowedRead<{
    entry: WorkflowEntryView | null;
    callableAgents: readonly CallableAgentOptionView[];
  }>(
    async () => {
      const read = await source.workflows(project);
      return read.ok
        ? {
            ok: true as const,
            value: {
              entry:
                read.value.find(
                  (item) => item.id === workflow || item.name === workflow,
                ) ?? null,
              callableAgents: read.callableAgents ?? [],
            },
          }
        : { ok: false as const };
    },
    ["projects", "agents"],
    `${project}\0${workflow}`,
  );
  const { loaded } = definitions;
  const showLoading = useDelayedLoading(loaded.state === "loading");

  if (loaded.state === "loading") {
    return (
      <div className={styles.page} data-workflow-page="loading">
        {showLoading ? <Skeleton shape="line" lines={6} /> : null}
      </div>
    );
  }
  if (loaded.state === "failed") {
    return (
      <div className={styles.page} data-workflow-page="failed">
        <ErrorState
          target={t("workflow.label.target")}
          onRetry={definitions.reload}
        />
      </div>
    );
  }
  const { entry, callableAgents } = loaded.value;
  if (entry === null) {
    return (
      <div className={styles.page} data-workflow-page="not-found">
        <EmptyState
          icon={commonIcons.workflow}
          message={t("workflow.empty.not-found")}
          action={{
            label: t("workflow.button.refresh"),
            onSelect: definitions.reload,
          }}
        />
      </div>
    );
  }
  const doc = entry.doc?.trim() ?? "";
  return (
    <div className={styles.page} data-workflow-page="ready">
      <Head
        entry={entry}
        onOpenFile={props.onOpenFile ?? null}
        onRefresh={definitions.reload}
      />
      {entry.problem === null ? null : (
        <p className={styles.problem} data-problem={entry.problem.reason}>
          <span className={styles.problemMark}>
            <Icon icon={editorIcons.problem} pixels={iconPixels("base")} />
          </span>
          <span>{entry.problem.message}</span>
        </p>
      )}
      {/* 선언을 읽지 못한 폴더는 id가 없어 시작도 run 목록도 없다. */}
      {entry.id === null ? null : (
        <CoordinatorRuns
          key={entry.id}
          project={project}
          entry={entry}
          callableAgents={callableAgents}
          setWorkflowCoordinator={source.setWorkflowCoordinator}
          onRefresh={definitions.reload}
          faceOf={props.faceOf}
          onOpenSession={props.onOpenSession}
          onStartRun={props.onStartRun}
        />
      )}
      {doc === "" ? null : (
        <section className={styles.section} data-workflow-doc="">
          <Markdown source={doc} />
        </section>
      )}
    </div>
  );
});

function Head({
  entry,
  onOpenFile,
  onRefresh,
}: {
  entry: WorkflowEntryView;
  onOpenFile: ((path: string) => void) | null;
  onRefresh: () => void;
}) {
  const folder = entry.folder;
  const canOpenFiles = onOpenFile !== null && folder !== undefined;
  const reason = entry.problem?.reason;
  return (
    <header className={styles.head}>
      <span className={styles.headIcon}>
        <Icon icon={commonIcons.workflow} pixels={iconPixels("large")} />
      </span>
      <div className={styles.headText}>
        <h1 className={styles.title}>{entry.name}</h1>
      </div>
      <span className={styles.actions}>
        {canOpenFiles && reason !== "no_playbook" ? (
          <Button
            size="sm"
            variant="ghost"
            icon={workspaceIcons.document}
            trailingIcon={actionIcons.open}
            onClick={() =>
              onOpenFile(joinWorkflowFile(folder, WORKFLOW_DOC_FILE))
            }
            data-open-playbook=""
          >
            {t("workflow.button.open-playbook")}
          </Button>
        ) : null}
        {canOpenFiles && reason !== "no_declaration" ? (
          <Button
            size="sm"
            variant="ghost"
            icon={workspaceIcons.document}
            trailingIcon={actionIcons.open}
            onClick={() =>
              onOpenFile(joinWorkflowFile(folder, WORKFLOW_DECLARATION_FILE))
            }
            data-open-workflow-yaml=""
          >
            {WORKFLOW_DECLARATION_FILE}
          </Button>
        ) : null}
        <IconButton
          icon={workspaceIcons.refresh}
          label={t("workflow.button.refresh")}
          size="sm"
          onClick={onRefresh}
        />
      </span>
    </header>
  );
}
