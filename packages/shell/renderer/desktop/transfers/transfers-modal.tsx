// 통합 Transfers & Share 모달:
// 1) Send & Share 탭: 드래그 앤 드롭·폴더 선택으로 file 보내기(target_project·suggested_path 포함) +
//    선택형 체크리스트와 자동 의존성 감지로 Agent·Skill·Project command·Workflow·Permission rules 공유.
// 2) Activity & Inbox 탭: 송신 3단계 custodian 파이프라인(Sender -> Hub/Phone/Shared folder -> Target),
//    수신 file의 원클릭 [Place in project…], 대기 중인 staged 설정·workflow의 [Apply] / [Dismiss].
import { formatRelativeTime, type MessageKey, t } from "@lophn/i18n";
import { StatusMark } from "@lophn/ui/feedback";
import { Checkbox, Field, Input, Select } from "@lophn/ui/input";
import { Tab, TabList, Tabs } from "@lophn/ui/navigation";
import { Dialog } from "@lophn/ui/overlay";
import { Button, Icon } from "@lophn/ui/primitives";
import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { z } from "zod";

import type {
  settingsExportSend,
  SettingsExportKind,
  StagedSettingsBatch,
} from "../../../../protocol/folder/settings-export.ts";
import type {
  TransferRecord,
  transfersPlace,
  transfersSend,
} from "../../../../protocol/folder/transfers.ts";
import type { FilesApi } from "../../../ipc/files.ts";
import {
  actionIcons,
  commonIcons,
  homeIcons,
  settingsIcons,
} from "../../icons/mod.ts";
import type { CoreSource } from "../connection/connection.ts";
import { useStateChanged } from "../connection/core-read.ts";
import { useOptionalEventClient } from "../connection/events/hooks.tsx";
import { useMachinesView, useScopeMachine } from "../machines/context.tsx";
import { coreSyncSource } from "../settings/sync/core-source.ts";
import { batchRequiresPermissionConfirmation } from "../settings/sync/source.ts";
import {
  readProjects,
  windowFolderPicker,
} from "../workspaces/projects/core-source.ts";
import type { ProjectItem } from "../workspaces/projects/source.ts";
import { useAutoDependencies, useExportableCatalog } from "./export-catalog.ts";
import styles from "./transfers.module.css";
import {
  closeTransfersModal,
  describeTransferState,
  openTransfersModal,
  setTransfersModalTab,
  setTransfersSendMode,
  type TransfersModalTab,
  useTransfersModalState,
} from "./transfers-store.ts";

const STAGED_KIND_LABEL: Record<SettingsExportKind, MessageKey> = {
  agent: "settings-sync.label.staged-kind-agent",
  skill: "settings-sync.label.staged-kind-skill",
  project_command: "settings-sync.label.staged-kind-project_command",
  permission_rules: "settings-sync.label.staged-kind-permission_rules",
  workflow: "settings-sync.label.staged-kind-workflow",
};

function formatBytesLocal(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ago(at: string): string {
  return formatRelativeTime(new Date(at), new Date());
}

function joinFsPath(folder: string, name: string): string {
  const sep = folder.includes("\\") ? "\\" : "/";
  return folder.endsWith(sep) ? `${folder}${name}` : `${folder}${sep}${name}`;
}

interface TargetMachineOption {
  readonly id: string;
  readonly name: string;
  readonly connected: boolean;
}

function usePairedComputers(): {
  readonly selfName: string;
  readonly targets: readonly TargetMachineOption[];
  readonly nameOf: (id: string) => string;
} {
  const scopeMachine = useScopeMachine();
  const view = useMachinesView();
  return useMemo(() => {
    const selfName =
      view?.thisComputer?.name ?? t("settings-sync.label.this-computer");
    if (view === null) {
      return { selfName, targets: [], nameOf: (id) => id };
    }
    const targets: TargetMachineOption[] = [];
    if (scopeMachine !== null && view.thisComputer !== null) {
      targets.push({
        id: view.thisComputer.id,
        name: view.thisComputer.name,
        connected: true,
      });
    }
    for (const m of view.machines) {
      if (m.id === scopeMachine) continue;
      targets.push({
        id: m.id,
        name: m.name,
        connected: m.status === "connected",
      });
    }
    const nameMap = new Map<string, string>();
    if (view.thisComputer !== null) {
      nameMap.set(view.thisComputer.id, view.thisComputer.name);
    }
    for (const m of view.machines) nameMap.set(m.id, m.name);
    return {
      selfName,
      targets,
      nameOf: (id: string) => nameMap.get(id) ?? id,
    };
  }, [scopeMachine, view]);
}

export function PlaceInProjectInline({
  core,
  transfer,
  projects,
  onPlaced,
}: {
  core: CoreSource;
  transfer: TransferRecord;
  projects: readonly ProjectItem[];
  onPlaced?: () => void;
}) {
  const defaultProject = useMemo(() => {
    if (transfer.target_project) {
      const match = projects.find(
        (p) =>
          p.id === transfer.target_project ||
          p.identity === transfer.target_project ||
          p.title === transfer.target_project,
      );
      if (match) return match.id;
    }
    return projects[0]?.id ?? "";
  }, [projects, transfer.target_project]);

  const [projectId, setProjectId] = useState(defaultProject);
  const [subdir, setSubdir] = useState(transfer.suggested_path ?? "");
  const [overwrite, setOverwrite] = useState(false);
  const [move, setMove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    readonly error: boolean;
    readonly text: string;
  } | null>(null);

  useEffect(() => {
    if (projectId === "" && defaultProject !== "") setProjectId(defaultProject);
  }, [defaultProject, projectId]);

  const submitPlace = async () => {
    if (!projectId || busy) return;
    setBusy(true);
    setFeedback(null);
    const reply = await core.call({
      kind: "memory",
      resource: "transfers",
      method: "place",
      body: {
        transfer: transfer.id,
        project: projectId,
        ...(subdir.trim() === "" ? {} : { subdir: subdir.trim() }),
        overwrite,
        move,
      },
    });
    setBusy(false);
    if (!reply.ok) {
      if (reply.error?.code === "conflict") {
        setFeedback({
          error: true,
          text: t("transfers.place.conflict"),
        });
      } else {
        setFeedback({
          error: true,
          text: t("transfers.place.failed", {
            message: reply.error?.message ?? reply.error?.code ?? "failed",
          }),
        });
      }
      return;
    }
    const out = reply.value as z.output<typeof transfersPlace.output>;
    setFeedback({
      error: false,
      text: t("transfers.place.done", {
        count: out.placed.length,
        dir: out.destination_dir,
      }),
    });
    onPlaced?.();
  };

  if (projects.length === 0) {
    return <p className={styles.note}>{t("home.empty.no-projects")}</p>;
  }

  return (
    <div className={styles.placeBox} data-transfer-place-box={transfer.id}>
      <h4 className={styles.sectionHeading}>{t("transfers.place.heading")}</h4>
      <Field label={t("transfers.place.project")}>
        <Select
          value={projectId}
          disabled={busy}
          options={projects.map((p) => ({ value: p.id, label: p.title }))}
          onValueChange={setProjectId}
        />
      </Field>
      <Field label={t("transfers.place.subdir")}>
        <Input
          value={subdir}
          disabled={busy}
          placeholder={t("transfers.placeholder.suggested-path")}
          onChange={(e) => setSubdir(e.currentTarget.value)}
        />
      </Field>
      <Checkbox
        label={t("transfers.place.overwrite")}
        checked={overwrite}
        disabled={busy}
        onCheckedChange={setOverwrite}
      />
      <Checkbox
        label={t("transfers.place.move")}
        checked={move}
        disabled={busy}
        onCheckedChange={setMove}
      />
      {feedback === null ? null : (
        <p
          className={feedback.error ? styles.error : styles.success}
          role={feedback.error ? "alert" : "status"}
        >
          {feedback.text}
        </p>
      )}
      <div className={styles.rowActions}>
        <Button
          size="sm"
          variant="primary"
          icon={actionIcons.confirm}
          disabled={busy || !projectId}
          data-transfer-place-submit=""
          onClick={() => void submitPlace()}
        >
          {t("settings-sync.button.place-confirm")}
        </Button>
      </div>
    </div>
  );
}

function OutgoingPipeline({
  transfer,
  selfName,
  nameOf,
}: {
  transfer: TransferRecord;
  selfName: string;
  nameOf: (id: string) => string;
}) {
  const delivered = transfer.state === "delivered";
  const custodian = transfer.at_custodian;
  const hubFallback =
    transfer.held_by !== undefined && transfer.held_by.length > 0
      ? nameOf(transfer.held_by[0]!)
      : null;
  const safe =
    delivered ||
    (custodian !== undefined && custodian.held >= custodian.total) ||
    (transfer.at_hub !== undefined &&
      transfer.at_hub.held >= transfer.at_hub.total);

  let custodianLabel: string;
  if (custodian !== undefined) {
    if (custodian.kind === "hub") {
      custodianLabel = t("transfers.pipeline.custodian-hub", {
        name: nameOf(custodian.id),
        held: custodian.held,
        total: custodian.total,
      });
    } else if (custodian.kind === "phone") {
      custodianLabel = t("transfers.pipeline.custodian-phone", {
        name: custodian.name,
        held: custodian.held,
        total: custodian.total,
      });
    } else {
      custodianLabel = t("transfers.pipeline.custodian-folder", {
        name: custodian.name,
        held: custodian.held,
        total: custodian.total,
      });
    }
  } else if (hubFallback !== null && transfer.at_hub !== undefined) {
    custodianLabel = t("transfers.pipeline.custodian-hub", {
      name: hubFallback,
      held: transfer.at_hub.held,
      total: transfer.at_hub.total,
    });
  } else if (hubFallback !== null) {
    custodianLabel = t("settings-sync.state.transfer-held", {
      hub: hubFallback,
    });
  } else {
    custodianLabel = t("transfers.pipeline.custodian-none");
  }

  return (
    <div className={styles.pipeline} data-transfer-pipeline={transfer.id}>
      <span className={styles.stage} data-done="">
        {t("transfers.pipeline.sender", { name: selfName })}
      </span>
      <Icon icon={commonIcons.forward} pixels={12} />
      <span
        className={styles.stage}
        data-done={safe ? "" : undefined}
        data-active={!safe && !delivered ? "" : undefined}
      >
        {custodianLabel}
      </span>
      {safe && !delivered ? (
        <span className={styles.safeBadge} data-custodian-safe="">
          {t("transfers.pipeline.safe-badge")}
        </span>
      ) : null}
      <Icon icon={commonIcons.forward} pixels={12} />
      <span className={styles.stage} data-done={delivered ? "" : undefined}>
        {t("transfers.pipeline.target", { name: transfer.to_name })}
      </span>
    </div>
  );
}

let activeModalHostSymbol: symbol | null = null;

export function TransfersModal() {
  const hostSymbolRef = useRef<symbol | null>(null);
  if (hostSymbolRef.current === null) {
    hostSymbolRef.current = Symbol("transfers-modal-host");
  }
  const [isPrimaryHost, setIsPrimaryHost] = useState(false);
  useEffect(() => {
    const sym = hostSymbolRef.current!;
    if (activeModalHostSymbol === null) {
      activeModalHostSymbol = sym;
      setIsPrimaryHost(true);
    }
    return () => {
      if (activeModalHostSymbol === sym) {
        activeModalHostSymbol = null;
      }
    };
  }, []);

  const modal = useTransfersModalState();
  const client = useOptionalEventClient();
  const core = client?.core ?? null;
  const sync = useMemo(() => (core ? coreSyncSource(core) : null), [core]);
  const { selfName, targets, nameOf } = usePairedComputers();

  const [projects, setProjects] = useState<readonly ProjectItem[]>([]);
  const [transfers, setTransfers] = useState<readonly TransferRecord[]>([]);
  const [staged, setStaged] = useState<readonly StagedSettingsBatch[]>([]);

  // Send tab state
  const [targetId, setTargetId] = useState("");
  const [filePaths, setFilePaths] = useState<readonly string[]>([]);
  const [manualPath, setManualPath] = useState("");
  const [pickedFolder, setPickedFolder] = useState<{
    readonly path: string;
    readonly files: readonly string[];
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [targetProject, setTargetProject] = useState("");
  const [suggestedPath, setSuggestedPath] = useState("");
  const [note, setNote] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Share setup state
  const [setupProject, setSetupProject] = useState("");
  const catalog = useExportableCatalog(
    modal.open && modal.mode === "setup" ? core : null,
    setupProject || null,
  );
  const [checkedWorkflows, setCheckedWorkflows] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [checkedAgents, setCheckedAgents] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [checkedSkills, setCheckedSkills] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [checkedCommands, setCheckedCommands] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [includePermissions, setIncludePermissions] = useState(false);
  const autoDeps = useAutoDependencies(
    catalog,
    checkedWorkflows,
    checkedAgents,
  );

  const [sendBusy, setSendBusy] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{
    readonly error: boolean;
    readonly text: string;
  } | null>(null);

  // Activity tab state
  const [placingTransferId, setPlacingTransferId] = useState<string | null>(
    null,
  );
  const [stagedOverwrite, setStagedOverwrite] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [stagedConfirmed, setStagedConfirmed] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [stagedNeedsConfirm, setStagedNeedsConfirm] = useState<
    ReadonlySet<string>
  >(new Set());
  const [stagedNotice, setStagedNotice] = useState<
    ReadonlyMap<string, { readonly error: boolean; readonly text: string }>
  >(new Map());
  const [busyBatch, setBusyBatch] = useState<string | null>(null);

  const reloadData = useCallback(() => {
    if (!modal.open || core === null || sync === null) return;
    void readProjects(core, "active").then((res) => {
      if (res.ok) setProjects(res.value);
    });
    void sync.transfers().then((res) => {
      if (res.ok) setTransfers(res.value);
    });
    void sync.stagedSettings().then((res) => {
      if (res.ok) setStaged(res.value);
    });
  }, [core, modal.open, sync]);

  useEffect(() => {
    reloadData();
  }, [reloadData]);

  useStateChanged(
    ["carry_files", "remote_devices", "settings", "projects"],
    reloadData,
  );

  useEffect(() => {
    if (targetId === "" && targets[0]) setTargetId(targets[0].id);
  }, [targetId, targets]);

  useEffect(() => {
    if (setupProject === "" && projects[0]) setSetupProject(projects[0].id);
  }, [projects, setupProject]);

  if (!isPrimaryHost || !modal.open || core === null || sync === null) {
    return null;
  }

  const selectedTarget =
    targets.find((item) => item.id === targetId) ?? targets[0] ?? null;

  const addUniquePaths = (incoming: readonly string[]) => {
    const cleaned = incoming.map((p) => p.trim()).filter((p) => p.length > 0);
    if (cleaned.length === 0) return;
    setFilePaths((prev) => [...new Set([...prev, ...cleaned])]);
    setSendFeedback(null);
  };

  const handleFilesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const found: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const item = files.item(i) as (File & { path?: string }) | null;
      if (item?.path && item.path.trim().length > 0) {
        found.push(item.path.trim());
      }
    }
    if (found.length === 0) {
      setSendFeedback({
        error: true,
        text: t("transfers.error.file-path-unavailable"),
      });
      return;
    }
    addUniquePaths(found);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    handleFilesSelected(event.dataTransfer.files);
  };

  const handlePickFolder = async () => {
    const picker = windowFolderPicker();
    if (!picker) return;
    const picked = await picker.pick();
    if (!picked.ok || picked.path === null) return;
    const bridge = (globalThis as { lophnFiles?: FilesApi }).lophnFiles;
    if (!bridge) return;
    const listed = await bridge.list({ path: picked.path });
    if (!listed.ok) return;
    const filesInDir = listed.value.entries
      .filter((entry) => entry.kind === "file")
      .map((entry) => joinFsPath(picked.path!, entry.name));
    setPickedFolder({ path: picked.path, files: filesInDir });
  };

  const toggleSet = (
    setter: (fn: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void,
    id: string,
    checked: boolean,
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
    setSendFeedback(null);
  };

  const handleSendFiles = async () => {
    if (!selectedTarget) return;
    if (filePaths.length === 0) {
      setSendFeedback({ error: true, text: t("transfers.error.no-files") });
      return;
    }
    setSendBusy(true);
    setSendFeedback(null);
    const chosenProj = projects.find((p) => p.id === targetProject);
    const projectHint = chosenProj
      ? chosenProj.identity || chosenProj.title
      : undefined;
    const reply = await core.call({
      kind: "memory",
      resource: "transfers",
      method: "send",
      body: {
        to: selectedTarget.id,
        paths: [...filePaths],
        allow_outside_workspace: true,
        ...(note.trim() === "" ? {} : { note: note.trim() }),
        ...(projectHint === undefined ? {} : { target_project: projectHint }),
        ...(suggestedPath.trim() === ""
          ? {}
          : { suggested_path: suggestedPath.trim() }),
      },
    });
    setSendBusy(false);
    if (!reply.ok) {
      setSendFeedback({
        error: true,
        text: t("transfers.error.send-failed", {
          message: reply.error?.message ?? reply.error?.code ?? "failed",
        }),
      });
      return;
    }
    const out = reply.value as z.output<typeof transfersSend.output>;
    setFilePaths([]);
    setPickedFolder(null);
    setNote("");
    setSendFeedback({
      error: false,
      text: t("transfers.status.sent-files", {
        count: out.files.length,
        computer: out.to_name,
      }),
    });
    reloadData();
    setTransfersModalTab("activity");
  };

  const handleSendSetup = async () => {
    if (!selectedTarget) return;
    const items: { kind: SettingsExportKind; id: string }[] = [
      ...[...checkedWorkflows].map((id) => ({
        kind: "workflow" as const,
        id,
      })),
      ...[...checkedAgents].map((id) => ({ kind: "agent" as const, id })),
      ...[...checkedSkills].map((id) => ({ kind: "skill" as const, id })),
      ...[...checkedCommands].map((id) => ({
        kind: "project_command" as const,
        id,
      })),
      ...(includePermissions
        ? [{ kind: "permission_rules" as const, id: "permission_rules" }]
        : []),
    ];
    if (items.length === 0) {
      setSendFeedback({ error: true, text: t("transfers.error.no-items") });
      return;
    }
    setSendBusy(true);
    setSendFeedback(null);
    const reply = await core.call({
      kind: "memory",
      resource: "settings_export",
      method: "send",
      body: {
        to: selectedTarget.id,
        items,
        ...(setupProject ? { project: setupProject } : {}),
        ...(note.trim() === "" ? {} : { note: note.trim() }),
      },
    });
    setSendBusy(false);
    if (!reply.ok) {
      setSendFeedback({
        error: true,
        text: t("transfers.error.send-failed", {
          message: reply.error?.message ?? reply.error?.code ?? "failed",
        }),
      });
      return;
    }
    const out = reply.value as z.output<typeof settingsExportSend.output>;
    setCheckedWorkflows(new Set());
    setCheckedAgents(new Set());
    setCheckedSkills(new Set());
    setCheckedCommands(new Set());
    setIncludePermissions(false);
    setNote("");
    setSendFeedback({
      error: false,
      text: t("transfers.status.sent-setup", {
        count: out.item_count,
        computer: selectedTarget.name,
      }),
    });
    reloadData();
  };

  const applyStagedBatch = async (batch: StagedSettingsBatch) => {
    const sensitive =
      batchRequiresPermissionConfirmation(batch) ||
      stagedNeedsConfirm.has(batch.id);
    const confirmed = stagedConfirmed.has(batch.id);
    if (sensitive && !confirmed) {
      setStagedNotice((prev) =>
        new Map(prev).set(batch.id, {
          error: true,
          text: t("settings-sync.error.staged-confirm-required"),
        }),
      );
      return;
    }
    setBusyBatch(batch.id);
    const res = await sync.applyStagedSettings({
      batch: batch.id,
      overwrite: stagedOverwrite.has(batch.id),
      ...(confirmed ? { confirmPermissions: true } : {}),
    });
    setBusyBatch(null);
    if (!res.ok) {
      setStagedNotice((prev) =>
        new Map(prev).set(batch.id, {
          error: true,
          text: t("settings-sync.error.staged-failed"),
        }),
      );
      return;
    }
    if (res.value.requiresPermissionConfirmation) {
      setStagedNeedsConfirm((prev) => new Set(prev).add(batch.id));
      setStagedNotice((prev) =>
        new Map(prev).set(batch.id, {
          error: true,
          text: t("settings-sync.error.staged-confirm-required"),
        }),
      );
      return;
    }
    const appliedCount = res.value.applied.filter(
      (i) => i.status === "applied",
    ).length;
    const skippedCount = res.value.applied.filter(
      (i) => i.status === "skipped_conflict",
    ).length;
    setStagedNotice((prev) =>
      new Map(prev).set(batch.id, {
        error: false,
        text:
          skippedCount > 0
            ? t("settings-sync.note.staged-applied-conflicts", {
                applied: appliedCount,
                skipped: skippedCount,
              })
            : t("settings-sync.note.staged-applied", { applied: appliedCount }),
      }),
    );
    if (skippedCount === 0) {
      setStaged((prev) => prev.filter((b) => b.id !== batch.id));
    }
  };

  const dismissStagedBatch = async (id: string) => {
    setBusyBatch(id);
    const res = await sync.dismissStagedSettings(id);
    setBusyBatch(null);
    if (res.ok) {
      setStaged((prev) => prev.filter((b) => b.id !== id));
    }
  };

  const clearTransfer = async (id: string) => {
    const res = await sync.clearTransfer(id);
    if (res.ok) {
      setTransfers((prev) => prev.filter((item) => item.id !== id));
    }
  };

  return (
    <Dialog
      open={modal.open}
      onOpenChange={(open) => {
        if (!open && !sendBusy) closeTransfersModal();
      }}
      title={t("transfers.modal.title")}
      actions={
        <Button onClick={closeTransfersModal}>
          {t("common.button.close")}
        </Button>
      }
    >
      <div className={styles.modalBody} data-transfers-modal="">
        <Tabs
          value={modal.tab}
          onValueChange={(next) =>
            setTransfersModalTab(next as TransfersModalTab)
          }
        >
          <TabList>
            <Tab value="send">{t("transfers.tab.send")}</Tab>
            <Tab value="activity">
              {`${t("transfers.tab.activity")}${
                staged.length +
                  transfers.filter((tr) => tr.direction === "incoming").length >
                0
                  ? ` (${
                      staged.length +
                      transfers.filter((tr) => tr.direction === "incoming")
                        .length
                    })`
                  : ""
              }`}
            </Tab>
          </TabList>
        </Tabs>

        {modal.tab === "send" ? (
          targets.length === 0 ? (
            <p className={styles.note}>
              {t("settings-sync.note.no-other-computers")}
            </p>
          ) : (
            <>
              <div className={styles.modeBar}>
                <Button
                  size="sm"
                  variant={modal.mode === "files" ? "primary" : "ghost"}
                  onClick={() => setTransfersSendMode("files")}
                >
                  {t("transfers.mode.files")}
                </Button>
                <Button
                  size="sm"
                  variant={modal.mode === "setup" ? "primary" : "ghost"}
                  onClick={() => setTransfersSendMode("setup")}
                >
                  {t("transfers.mode.setup")}
                </Button>
              </div>

              <Field label={t("transfers.field.to-computer")}>
                <Select
                  value={selectedTarget?.id ?? ""}
                  disabled={sendBusy}
                  options={targets.map((item) => ({
                    value: item.id,
                    label: t(
                      item.connected
                        ? "workflow.dialog.export-machine-online"
                        : "workflow.dialog.export-machine-offline",
                      { name: item.name },
                    ),
                  }))}
                  onValueChange={(next) => {
                    setTargetId(next);
                    setSendFeedback(null);
                  }}
                />
              </Field>

              {modal.mode === "files" ? (
                <>
                  <div
                    className={styles.dropZone}
                    data-drag-over={dragOver ? "" : undefined}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={handleDrop}
                  >
                    <p className={styles.note}>
                      {t("transfers.files.drop-hint")}
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className={styles.hiddenInput}
                      onChange={(e: ChangeEvent<HTMLInputElement>) => {
                        handleFilesSelected(e.currentTarget.files);
                        e.currentTarget.value = "";
                      }}
                    />
                    <div className={styles.rowActions}>
                      <Button
                        size="sm"
                        icon={actionIcons.upload}
                        disabled={sendBusy}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        {t("transfers.files.pick-files")}
                      </Button>
                      <Button
                        size="sm"
                        icon={homeIcons.chooseFolder}
                        disabled={sendBusy}
                        onClick={() => void handlePickFolder()}
                      >
                        {t("transfers.files.pick-folder")}
                      </Button>
                    </div>
                    <div className={styles.pathAddRow}>
                      <Field label={t("transfers.files.path-label")}>
                        <Input
                          value={manualPath}
                          disabled={sendBusy}
                          placeholder={t("transfers.files.path-placeholder")}
                          onChange={(e) => setManualPath(e.currentTarget.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && manualPath.trim() !== "") {
                              e.preventDefault();
                              addUniquePaths([manualPath]);
                              setManualPath("");
                            }
                          }}
                        />
                      </Field>
                      <Button
                        size="sm"
                        disabled={sendBusy || manualPath.trim() === ""}
                        onClick={() => {
                          addUniquePaths([manualPath]);
                          setManualPath("");
                        }}
                      >
                        {t("transfers.files.add-path")}
                      </Button>
                    </div>
                  </div>

                  {pickedFolder === null ? null : (
                    <div className={styles.sectionBlock}>
                      <h4 className={styles.sectionHeading}>
                        {t("transfers.files.folder-heading", {
                          folder: pickedFolder.path,
                        })}
                      </h4>
                      <div className={styles.checklistBox}>
                        {pickedFolder.files.length === 0 ? (
                          <span className={styles.caption}>
                            {t("transfers.setup.empty-kind")}
                          </span>
                        ) : (
                          pickedFolder.files.map((fullPath) => {
                            const checked = filePaths.includes(fullPath);
                            const label =
                              fullPath.split(/[\\/]/).at(-1) ?? fullPath;
                            return (
                              <Checkbox
                                key={fullPath}
                                label={label}
                                checked={checked}
                                onCheckedChange={(next) => {
                                  if (next) addUniquePaths([fullPath]);
                                  else
                                    setFilePaths((prev) =>
                                      prev.filter((p) => p !== fullPath),
                                    );
                                }}
                              />
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {filePaths.length === 0 ? null : (
                    <div className={styles.sectionBlock}>
                      <h4 className={styles.sectionHeading}>
                        {t("transfers.files.selected-heading", {
                          count: filePaths.length,
                        })}
                      </h4>
                      <ul className={styles.selectedList}>
                        {filePaths.map((path) => (
                          <li key={path} className={styles.selectedItem}>
                            <span className={styles.monoPath}>{path}</span>
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={actionIcons.remove}
                              onClick={() =>
                                setFilePaths((prev) =>
                                  prev.filter((p) => p !== path),
                                )
                              }
                            >
                              {t("transfers.files.remove")}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <Field label={t("transfers.field.target-project")}>
                    <Select
                      value={targetProject}
                      disabled={sendBusy}
                      options={[
                        {
                          value: "",
                          label: t("transfers.field.target-project-none"),
                        },
                        ...projects.map((p) => ({
                          value: p.id,
                          label: p.title,
                        })),
                      ]}
                      onValueChange={setTargetProject}
                    />
                  </Field>

                  <Field label={t("transfers.field.suggested-path")}>
                    <Input
                      value={suggestedPath}
                      disabled={sendBusy}
                      placeholder={t("transfers.placeholder.suggested-path")}
                      onChange={(e) => setSuggestedPath(e.currentTarget.value)}
                    />
                  </Field>

                  <Field label={t("transfers.field.note")}>
                    <Input
                      value={note}
                      disabled={sendBusy}
                      placeholder={t("transfers.placeholder.note")}
                      onChange={(e) => setNote(e.currentTarget.value)}
                    />
                  </Field>

                  {sendFeedback === null ? null : (
                    <p
                      className={
                        sendFeedback.error ? styles.error : styles.success
                      }
                      role={sendFeedback.error ? "alert" : "status"}
                    >
                      {sendFeedback.text}
                    </p>
                  )}

                  <div className={styles.rowActions}>
                    <Button
                      variant="primary"
                      icon={actionIcons.send}
                      disabled={sendBusy || filePaths.length === 0}
                      data-transfers-send-files=""
                      onClick={() => void handleSendFiles()}
                    >
                      {t("transfers.button.send-files")}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <Field label={t("transfers.setup.project-scope")}>
                    <Select
                      value={setupProject}
                      disabled={sendBusy}
                      options={[
                        {
                          value: "",
                          label: t("transfers.setup.project-none"),
                        },
                        ...projects.map((p) => ({
                          value: p.id,
                          label: p.title,
                        })),
                      ]}
                      onValueChange={(next) => {
                        setSetupProject(next);
                        setCheckedWorkflows(new Set());
                        setCheckedCommands(new Set());
                      }}
                    />
                  </Field>

                  {setupProject !== "" ? (
                    <div className={styles.sectionBlock}>
                      <h4 className={styles.sectionHeading}>
                        {t("settings-sync.label.staged-kind-workflow")}
                      </h4>
                      <div className={styles.checklistBox}>
                        {catalog.workflows.length === 0 ? (
                          <span className={styles.caption}>
                            {t("transfers.setup.empty-kind")}
                          </span>
                        ) : (
                          catalog.workflows.map((wf) => (
                            <Checkbox
                              key={wf.id}
                              label={wf.id}
                              checked={checkedWorkflows.has(wf.id)}
                              disabled={sendBusy}
                              onCheckedChange={(c) =>
                                toggleSet(setCheckedWorkflows, wf.id, c)
                              }
                            />
                          ))
                        )}
                      </div>
                    </div>
                  ) : null}

                  <div className={styles.sectionBlock}>
                    <h4 className={styles.sectionHeading}>
                      {t("settings-sync.label.staged-kind-agent")}
                    </h4>
                    <div className={styles.checklistBox}>
                      {catalog.agents.length === 0 ? (
                        <span className={styles.caption}>
                          {t("transfers.setup.empty-kind")}
                        </span>
                      ) : (
                        catalog.agents.map((agent) => {
                          const auto = autoDeps.autoAgentIds.has(agent.id);
                          return (
                            <div key={agent.id} className={styles.checkRow}>
                              <Checkbox
                                label={`${agent.name} (@${agent.handle})`}
                                checked={checkedAgents.has(agent.id) || auto}
                                disabled={sendBusy || auto}
                                onCheckedChange={(c) =>
                                  toggleSet(setCheckedAgents, agent.id, c)
                                }
                              />
                              {auto ? (
                                <span className={styles.badge}>
                                  {t("transfers.setup.auto-included")}
                                </span>
                              ) : null}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className={styles.sectionBlock}>
                    <h4 className={styles.sectionHeading}>
                      {t("settings-sync.label.staged-kind-skill")}
                    </h4>
                    <div className={styles.checklistBox}>
                      {catalog.skills.length === 0 ? (
                        <span className={styles.caption}>
                          {t("transfers.setup.empty-kind")}
                        </span>
                      ) : (
                        catalog.skills.map((skill) => {
                          const auto = autoDeps.autoSkillIds.has(skill.id);
                          return (
                            <div key={skill.id} className={styles.checkRow}>
                              <Checkbox
                                label={skill.id}
                                checked={checkedSkills.has(skill.id) || auto}
                                disabled={sendBusy || auto}
                                onCheckedChange={(c) =>
                                  toggleSet(setCheckedSkills, skill.id, c)
                                }
                              />
                              {auto ? (
                                <span className={styles.badge}>
                                  {t("transfers.setup.auto-included")}
                                </span>
                              ) : null}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {setupProject !== "" ? (
                    <div className={styles.sectionBlock}>
                      <h4 className={styles.sectionHeading}>
                        {t("settings-sync.label.staged-kind-project_command")}
                      </h4>
                      <div className={styles.checklistBox}>
                        {catalog.commands.length === 0 ? (
                          <span className={styles.caption}>
                            {t("transfers.setup.empty-kind")}
                          </span>
                        ) : (
                          catalog.commands.map((cmd) => (
                            <Checkbox
                              key={cmd.id}
                              label={`${cmd.name} (${cmd.command})`}
                              checked={checkedCommands.has(cmd.id)}
                              disabled={sendBusy}
                              onCheckedChange={(c) =>
                                toggleSet(setCheckedCommands, cmd.id, c)
                              }
                            />
                          ))
                        )}
                      </div>
                    </div>
                  ) : null}

                  <Checkbox
                    label={t("workflow.dialog.export-include-permissions")}
                    checked={includePermissions}
                    disabled={sendBusy}
                    onCheckedChange={(c) => {
                      setIncludePermissions(c);
                      setSendFeedback(null);
                    }}
                  />

                  {autoDeps.summaryNames.length === 0 ? null : (
                    <p className={styles.note}>
                      {t("transfers.setup.auto-summary", {
                        names: autoDeps.summaryNames.join(", "),
                      })}
                    </p>
                  )}

                  <Field label={t("transfers.field.note")}>
                    <Input
                      value={note}
                      disabled={sendBusy}
                      placeholder={t("transfers.placeholder.note")}
                      onChange={(e) => setNote(e.currentTarget.value)}
                    />
                  </Field>

                  {sendFeedback === null ? null : (
                    <p
                      className={
                        sendFeedback.error ? styles.error : styles.success
                      }
                      role={sendFeedback.error ? "alert" : "status"}
                    >
                      {sendFeedback.text}
                    </p>
                  )}

                  <div className={styles.rowActions}>
                    <Button
                      variant="primary"
                      icon={actionIcons.send}
                      disabled={sendBusy}
                      data-transfers-send-setup=""
                      onClick={() => void handleSendSetup()}
                    >
                      {t("transfers.button.send-setup")}
                    </Button>
                  </div>
                </>
              )}
            </>
          )
        ) : (
          <>
            <div className={styles.sectionBlock}>
              <h3 className={styles.sectionHeading}>
                {t("settings-sync.heading.staged")}
              </h3>
              {staged.length === 0 ? (
                <p className={styles.note}>
                  {t("settings-sync.note.staged-empty")}
                </p>
              ) : (
                <ul className={styles.cardList}>
                  {staged.map((batch) => {
                    const sensitive =
                      batchRequiresPermissionConfirmation(batch) ||
                      stagedNeedsConfirm.has(batch.id);
                    const confirmed = stagedConfirmed.has(batch.id);
                    const overwrite = stagedOverwrite.has(batch.id);
                    const notice = stagedNotice.get(batch.id);
                    const busy = busyBatch === batch.id;
                    return (
                      <li key={batch.id} className={styles.card}>
                        <div className={styles.cardHead}>
                          <span className={styles.cardTitle}>
                            {t("settings-sync.label.staged-from", {
                              computer: batch.from_name,
                              time: ago(batch.created_at),
                            })}
                          </span>
                          <div className={styles.rowActions}>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => void dismissStagedBatch(batch.id)}
                            >
                              {t("settings-sync.button.staged-dismiss")}
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busy || (sensitive && !confirmed)}
                              onClick={() => void applyStagedBatch(batch)}
                            >
                              {t("settings-sync.button.staged-apply")}
                            </Button>
                          </div>
                        </div>
                        {batch.note ? (
                          <p className={styles.note}>{batch.note}</p>
                        ) : null}
                        <div>
                          {batch.items.map((item) => (
                            <div
                              key={`${item.kind}:${item.id}`}
                              className={styles.fileRow}
                            >
                              <span className={styles.badge}>
                                {t(STAGED_KIND_LABEL[item.kind])}
                              </span>
                              <span className={styles.monoPath}>
                                {item.title}
                              </span>
                            </div>
                          ))}
                        </div>
                        <Checkbox
                          label={t("settings-sync.label.staged-overwrite")}
                          checked={overwrite}
                          disabled={busy}
                          onCheckedChange={(c) =>
                            toggleSet(setStagedOverwrite, batch.id, c)
                          }
                        />
                        {sensitive ? (
                          <Checkbox
                            label={t(
                              "settings-sync.label.staged-confirm-permissions",
                            )}
                            checked={confirmed}
                            disabled={busy}
                            onCheckedChange={(c) =>
                              toggleSet(setStagedConfirmed, batch.id, c)
                            }
                          />
                        ) : null}
                        {notice ? (
                          <p
                            className={
                              notice.error ? styles.error : styles.success
                            }
                          >
                            {notice.text}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className={styles.sectionBlock}>
              <h3 className={styles.sectionHeading}>
                {t("settings-sync.heading.transfers")}
              </h3>
              {transfers.length === 0 ? (
                <p className={styles.note}>
                  {t("settings-sync.note.transfers-empty")}
                </p>
              ) : (
                <ul className={styles.cardList}>
                  {transfers.map((tr) => {
                    const status = describeTransferState(tr, nameOf);
                    const placing = placingTransferId === tr.id;
                    return (
                      <li
                        key={tr.id}
                        className={styles.card}
                        data-focused={
                          modal.focusTransferId === tr.id ? "" : undefined
                        }
                      >
                        <div className={styles.cardHead}>
                          <span className={styles.cardTitle}>
                            {tr.direction === "incoming"
                              ? t("settings-sync.label.transfer-from", {
                                  computer: tr.from_name,
                                })
                              : t("settings-sync.label.transfer-to", {
                                  computer: tr.to_name,
                                })}
                            <span className={styles.caption}>
                              {ago(tr.created_at)}
                            </span>
                          </span>
                          <div className={styles.rowActions}>
                            {tr.direction === "incoming" &&
                            tr.inbox_dir !== null ? (
                              <>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  icon={commonIcons.projects}
                                  onClick={() =>
                                    setPlacingTransferId(placing ? null : tr.id)
                                  }
                                >
                                  {t("settings-sync.button.place-in-project")}
                                </Button>
                                {sync.openInbox !== undefined ? (
                                  <Button
                                    size="sm"
                                    icon={actionIcons.open}
                                    onClick={() =>
                                      void sync.openInbox?.(tr.inbox_dir!)
                                    }
                                  >
                                    {t("settings-sync.button.open-inbox")}
                                  </Button>
                                ) : null}
                              </>
                            ) : null}
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={actionIcons.remove}
                              onClick={() => void clearTransfer(tr.id)}
                            >
                              {t("settings-sync.button.clear-transfer")}
                            </Button>
                          </div>
                        </div>

                        <StatusMark tone={status.tone} label={status.label} />

                        {tr.direction === "outgoing" ? (
                          <OutgoingPipeline
                            transfer={tr}
                            selfName={selfName}
                            nameOf={nameOf}
                          />
                        ) : null}

                        {tr.target_project || tr.suggested_path ? (
                          <div className={styles.rowActions}>
                            {tr.target_project ? (
                              <span className={styles.badge}>
                                {t("transfers.hint.target-project", {
                                  project: tr.target_project,
                                })}
                              </span>
                            ) : null}
                            {tr.suggested_path ? (
                              <span className={styles.badge}>
                                {t("transfers.hint.suggested-path", {
                                  path: tr.suggested_path,
                                })}
                              </span>
                            ) : null}
                          </div>
                        ) : null}

                        {tr.note ? (
                          <p className={styles.note}>{tr.note}</p>
                        ) : null}

                        <div>
                          {tr.files.map((f) => (
                            <div key={f.rel_path} className={styles.fileRow}>
                              <span className={styles.monoPath}>{f.name}</span>
                              <span className={styles.caption}>
                                {formatBytesLocal(f.size)}
                              </span>
                              {f.executable_stripped ? (
                                <span className={styles.caption}>
                                  {t("settings-sync.note.executable-stripped")}
                                </span>
                              ) : null}
                            </div>
                          ))}
                        </div>

                        {placing ? (
                          <PlaceInProjectInline
                            core={core}
                            transfer={tr}
                            projects={projects}
                            onPlaced={reloadData}
                          />
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** LeftSidebar 상단 네비게이션 줄: 수신 file·대기 중인 staged 설정 배지와 함께 Transfers 모달을 연다. */
export function TransfersSidebarEntry({
  navRowClass,
  rowLabelClass,
  badgeClass,
}: {
  navRowClass: string;
  rowLabelClass: string;
  badgeClass: string;
}) {
  const client = useOptionalEventClient();
  const core = client?.core ?? null;
  const [incomingCount, setIncomingCount] = useState(0);

  const loadCounts = useCallback(() => {
    if (core === null) return;
    void Promise.all([
      core.call({
        kind: "memory",
        resource: "transfers",
        method: "list",
        body: { direction: "incoming", limit: 50 },
      }),
      core.call({
        kind: "memory",
        resource: "settings_export",
        method: "staged",
        body: { state: "pending" },
      }),
    ]).then(([trRes, stgRes]) => {
      const trCount = trRes.ok
        ? ((trRes.value as { transfers?: unknown[] }).transfers?.length ?? 0)
        : 0;
      const stgCount = stgRes.ok
        ? ((stgRes.value as { batches?: unknown[] }).batches?.length ?? 0)
        : 0;
      setIncomingCount(trCount + stgCount);
    });
  }, [core]);

  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  useStateChanged(["carry_files", "remote_devices", "settings"], loadCounts);

  if (core === null) return null;

  return (
    <>
      <button
        type="button"
        className={navRowClass}
        data-nav="transfers"
        onClick={() =>
          openTransfersModal({
            tab: incomingCount > 0 ? "activity" : "send",
          })
        }
      >
        <Icon icon={settingsIcons.sync} pixels={16} />
        <span className={rowLabelClass}>{t("transfers.nav.button")}</span>
        {incomingCount === 0 ? null : (
          <span className={badgeClass}>{incomingCount}</span>
        )}
      </button>
      <TransfersModal />
    </>
  );
}
