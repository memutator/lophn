// project sidebar의 Workflows 탭. workflow 줄 하나가 아이콘, 이름, 아래 줄(coordinator agent)이다. 누르면 그 workflow의 탭을 연다.
// 목록은 이 탭이 읽고, project의 workflow 목록이 바뀔 때마다 다시 읽는다.

import { t } from "@lophn/i18n";
import { ErrorState } from "@lophn/ui/feedback";
import { Field, Input } from "@lophn/ui/input";
import { Dialog, Menu, MenuIcon, Tooltip } from "@lophn/ui/overlay";
import { Button, IconButton } from "@lophn/ui/primitives";
import { useState } from "react";

import type { CleanUpMode } from "../../../../protocol/base/follow-ups.ts";
import { workflowNameSchema } from "../../../ipc/artifact.ts";
import { useFollowedRead } from "../../desktop/connection/core-read.ts";
import { useScopeMachine } from "../../desktop/machines/context.tsx";
import { useMachineHub } from "../../desktop/machines/scope.tsx";
import {
  actionIcons,
  commonIcons,
  editorIcons,
  homeIcons,
} from "../../icons/mod.ts";
import {
  CascadeDeleteActions,
  CascadeImpactDetails,
  useImpact,
  useOpenHandoffSession,
} from "../../shell/cascade-delete-confirm.tsx";
import {
  PanelEmpty,
  PanelRow,
  PanelRows,
  TileIcon,
} from "../../shell/panel-rows.tsx";
import type { WorkflowEntryView, WorkspaceSource } from "../source.ts";
import {
  ExportWorkflowDialog,
  useExportTargetMachines,
} from "./export-workflow-dialog.tsx";
import styles from "./workflow-panel.module.css";

export function WorkflowPanel({
  project,
  source,
  active,
  onOpen,
  onNew,
}: {
  project: string;
  source: WorkspaceSource;
  /** 보이는 desk가 이 workflow의 것이면 그 정의 id(id가 없는 폴더는 이름). 그 줄을 고른 상태로 그린다. */
  active?: string;
  /** workflow는 정의 id(id가 없는 폴더는 이름)로 열고, 탭 제목은 지금 이름이다. */
  onOpen: (workflow: string, name: string) => void;
  /** workflow는 project의 agent가 쓴다. 그 대화를 여는 길이고, 없으면 단추를 그리지 않는다. */
  onNew?: () => void;
}) {
  const remote = useScopeMachine() !== null;
  const hub = useMachineHub();
  const exportTargets = useExportTargetMachines();
  const openHandoff = useOpenHandoffSession();
  const [renaming, setRenaming] = useState<WorkflowEntryView | null>(null);
  const [nextName, setNextName] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<WorkflowEntryView | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [exporting, setExporting] = useState<WorkflowEntryView | null>(null);

  const impact = useImpact(
    deleting === null
      ? null
      : { kind: "workflow", project, name: deleting.name },
  );

  const { loaded, reload } = useFollowedRead(
    async () => {
      const list = await source.workflows(project);
      return list.ok ? { ok: true as const, value: list.value } : list;
    },
    ["projects"],
    project,
  );

  const canRename = !remote && source.renameWorkflow !== undefined;
  const canDelete = !remote && source.deleteWorkflow !== undefined;
  const canExport =
    source.sendSettingsExport !== undefined &&
    hub !== null &&
    exportTargets.length > 0;

  const startRename = (entry: WorkflowEntryView) => {
    setRenaming(entry);
    setNextName(entry.name);
    setRenameError(null);
  };

  const cancelRename = () => {
    if (renameBusy) return;
    setRenaming(null);
    setRenameError(null);
  };

  const confirmRename = async () => {
    if (renaming === null || source.renameWorkflow === undefined) return;
    const trimmed = nextName.trim();
    if (trimmed === renaming.name) {
      setRenaming(null);
      return;
    }
    if (!workflowNameSchema.safeParse(trimmed).success) {
      setRenameError(t("workflow.error.rename-invalid"));
      return;
    }
    setRenameBusy(true);
    setRenameError(null);
    const result = await source.renameWorkflow({
      project,
      from: renaming.name,
      to: trimmed,
    });
    setRenameBusy(false);
    if (!result.ok) {
      setRenameError(
        result.message === "conflict"
          ? t("workflow.error.rename-conflict", { name: trimmed })
          : result.message === "invalid_input"
            ? t("workflow.error.rename-invalid")
            : t("workflow.error.rename-failed", { name: renaming.name }),
      );
      return;
    }
    setRenaming(null);
    reload();
  };

  const cancelDelete = () => {
    if (deleteBusy) return;
    setDeleting(null);
    setDeleteFailed(false);
  };

  const confirmDelete = async (cleanUp: CleanUpMode) => {
    if (deleting === null || source.deleteWorkflow === undefined) return;
    setDeleteBusy(true);
    setDeleteFailed(false);
    const result = await source.deleteWorkflow({
      project,
      name: deleting.name,
      cleanUp,
    });
    setDeleteBusy(false);
    if (!result.ok) {
      if (result.message === "not_found") {
        setDeleting(null);
        reload();
      } else {
        setDeleteFailed(true);
      }
      return;
    }
    setDeleting(null);
    reload();
    openHandoff(result.value.handoff_session);
  };

  if (loaded.state === "failed") {
    return (
      <ErrorState target={t("workflow.label.list-target")} onRetry={reload} />
    );
  }
  if (loaded.state === "loading") return null;
  const entries = loaded.value;
  const ask =
    onNew === undefined ? null : (
      <div className={styles.ask}>
        <Button size="sm" icon={actionIcons.add} onClick={onNew} data-new="">
          {t("workflow.button.ask-lophn")}
        </Button>
      </div>
    );
  if (entries.length === 0) {
    return (
      <>
        <PanelEmpty>{t("workflow.empty.sidebar")}</PanelEmpty>
        {ask}
      </>
    );
  }
  return (
    <>
      <PanelRows label={t("workflow.heading.list")}>
        {entries.map((entry) => {
          const ref = entry.id ?? entry.name;
          const broken = entry.problem !== null;
          const menuItems = [
            ...(canExport
              ? [
                  {
                    id: "export",
                    label: t("workflow.button.export-machine"),
                    data: { "data-menu-item": "export" },
                    leading: <MenuIcon icon={actionIcons.send} />,
                  },
                ]
              : []),
            ...(canRename
              ? [
                  {
                    id: "rename",
                    label: t("workflow.button.rename"),
                    data: { "data-menu-item": "rename" },
                    leading: <MenuIcon icon={actionIcons.edit} />,
                  },
                ]
              : []),
            ...(canDelete
              ? [
                  {
                    id: "delete",
                    label: t("workflow.button.delete"),
                    data: { "data-menu-item": "delete" },
                    leading: <MenuIcon icon={actionIcons.delete} />,
                  },
                ]
              : []),
          ];
          const trailing =
            menuItems.length === 0 ? undefined : (
              <span className={styles.trailing}>
                <Menu
                  trigger={
                    <IconButton
                      icon={homeIcons.more}
                      label={t("workflow.button.more", { name: entry.name })}
                      size="sm"
                      data-workflow-menu=""
                    />
                  }
                  items={menuItems}
                  onSelect={(id) => {
                    if (id === "export") setExporting(entry);
                    else if (id === "rename") startRename(entry);
                    else if (id === "delete") {
                      setDeleteFailed(false);
                      setDeleting(entry);
                    }
                  }}
                />
              </span>
            );
          const row = (
            <PanelRow
              key={ref}
              data-workflow={entry.name}
              leading={
                <TileIcon
                  icon={broken ? editorIcons.problem : commonIcons.workflow}
                  tone={broken ? "critical" : undefined}
                />
              }
              title={entry.name}
              meta={
                broken
                  ? t("workflow.label.invalid")
                  : (entry.coordinator ?? undefined)
              }
              metaTone={broken ? "critical" : undefined}
              active={ref === active}
              trailing={trailing}
              onClick={() => onOpen(ref, entry.name)}
            />
          );
          return entry.problem === null ? (
            row
          ) : (
            <Tooltip key={ref} content={entry.problem.message}>
              <div>{row}</div>
            </Tooltip>
          );
        })}
      </PanelRows>
      {ask}
      {renaming === null ? null : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) cancelRename();
          }}
          title={t("workflow.dialog.rename-title", { name: renaming.name })}
          actions={
            <>
              <Button disabled={renameBusy} onClick={cancelRename}>
                {t("common.button.cancel")}
              </Button>
              <Button
                variant="primary"
                disabled={renameBusy || nextName.trim() === ""}
                data-action="confirm-rename-workflow"
                onClick={() => void confirmRename()}
              >
                {t("workflow.button.rename")}
              </Button>
            </>
          }
        >
          <div className={styles.dialogBody}>
            <Field label={t("workflow.dialog.rename-label")}>
              <Input
                value={nextName}
                autoFocus
                disabled={renameBusy}
                onChange={(event) => {
                  setNextName(event.currentTarget.value);
                  setRenameError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !renameBusy) {
                    void confirmRename();
                  }
                }}
              />
            </Field>
            {renameError === null ? null : (
              <p className={styles.dialogError} role="alert">
                {renameError}
              </p>
            )}
          </div>
        </Dialog>
      )}
      {deleting === null ? null : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) cancelDelete();
          }}
          title={t("workflow.dialog.delete-title", { name: deleting.name })}
          actions={
            <CascadeDeleteActions
              report={impact.report}
              loading={impact.loading}
              busy={deleteBusy}
              confirmLabel={t("workflow.button.delete")}
              confirmAction="confirm-delete-workflow"
              onCancel={cancelDelete}
              onConfirm={(cleanUp) => void confirmDelete(cleanUp)}
            />
          }
        >
          <div className={styles.dialogBody}>
            <p className={styles.dialogText}>
              {t("workflow.dialog.delete-text")}
            </p>
            <CascadeImpactDetails
              report={impact.report}
              loading={impact.loading}
            />
            {deleteFailed ? (
              <p className={styles.dialogError} role="alert">
                {t("workflow.error.delete-failed", { name: deleting.name })}
              </p>
            ) : null}
          </div>
        </Dialog>
      )}
      {exporting === null ? null : (
        <ExportWorkflowDialog
          project={project}
          workflow={exporting.name}
          source={source}
          targets={exportTargets}
          onClose={() => setExporting(null)}
        />
      )}
    </>
  );
}
