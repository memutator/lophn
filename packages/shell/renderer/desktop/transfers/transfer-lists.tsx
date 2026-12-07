// Received 탭(받은 file과 대기 중인 설정 묶음을 시간순 한 목록으로)과 Sent 탭(보낸 file과 그 상태 한 줄).
import { formatRelativeTime, type MessageKey, t } from "@lophn/i18n";
import { EmptyState, StatusMark } from "@lophn/ui/feedback";
import { Checkbox } from "@lophn/ui/input";
import { Button, FileIcon, IconButton } from "@lophn/ui/primitives";
import { type ReactNode, useState } from "react";

import type {
  SettingsExportKind,
  StagedSettingsBatch,
} from "../../../../protocol/folder/settings-export.ts";
import type { TransferRecord } from "../../../../protocol/folder/transfers.ts";
import { actionIcons, commonIcons, settingsIcons } from "../../icons/mod.ts";
import type { CoreSource } from "../connection/connection.ts";
import {
  batchRequiresPermissionConfirmation,
  type SyncSettingsSource,
} from "../settings/sync/source.ts";
import type { ProjectItem } from "../workspaces/projects/source.ts";
import { PlaceInProjectInline } from "./place-in-project.tsx";
import type { Notice } from "./send-panel.tsx";
import styles from "./transfers.module.css";
import { describeTransferState } from "./transfers-store.ts";

const STAGED_KIND_LABEL: Record<SettingsExportKind, MessageKey> = {
  agent: "settings-sync.label.staged-kind-agent",
  skill: "settings-sync.label.staged-kind-skill",
  project_command: "settings-sync.label.staged-kind-project_command",
  permission_rules: "settings-sync.label.staged-kind-permission_rules",
  workflow: "settings-sync.label.staged-kind-workflow",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ago(at: string): string {
  return formatRelativeTime(new Date(at), new Date());
}

function Row({
  title,
  at,
  actions,
  focused,
  children,
}: {
  title: string;
  at: string;
  actions: ReactNode;
  focused?: boolean;
  children: ReactNode;
}) {
  return (
    <li className={styles.row} data-focused={focused ? "" : undefined}>
      <div className={styles.rowHead}>
        <span className={styles.rowTitle}>
          {title}
          <span className={styles.caption}>{ago(at)}</span>
        </span>
        <div className={styles.rowActions}>{actions}</div>
      </div>
      {children}
    </li>
  );
}

function FileChips({ transfer }: { transfer: TransferRecord }) {
  return (
    <ul className={styles.chips}>
      {transfer.files.map((f) => (
        <li key={f.rel_path} className={styles.chip}>
          <FileIcon name={f.name} size={14} />
          <span>{f.name}</span>
          <span className={styles.caption}>{formatBytes(f.size)}</span>
        </li>
      ))}
    </ul>
  );
}

function ClearButton({
  transfer,
  onClear,
}: {
  transfer: TransferRecord;
  onClear: (id: string) => void;
}) {
  const name =
    transfer.direction === "incoming" ? transfer.from_name : transfer.to_name;
  return (
    <IconButton
      size="sm"
      variant="ghost"
      icon={actionIcons.remove}
      label={t("transfers.button.clear", { name })}
      onClick={() => onClear(transfer.id)}
    />
  );
}

type ReceivedEntry =
  | {
      readonly kind: "files";
      readonly at: string;
      readonly transfer: TransferRecord;
    }
  | {
      readonly kind: "setup";
      readonly at: string;
      readonly batch: StagedSettingsBatch;
    };

export function ReceivedPanel({
  core,
  sync,
  projects,
  incoming,
  staged,
  focusId,
  onClear,
  onStagedDone,
  onReload,
  onGoSend,
}: {
  core: CoreSource;
  sync: SyncSettingsSource;
  projects: readonly ProjectItem[];
  incoming: readonly TransferRecord[];
  staged: readonly StagedSettingsBatch[];
  focusId: string | null;
  onClear: (id: string) => void;
  onStagedDone: (id: string) => void;
  onReload: () => void;
  onGoSend: () => void;
}) {
  const [placingId, setPlacingId] = useState<string | null>(null);

  const entries: ReceivedEntry[] = [
    ...incoming.map((transfer) => ({
      kind: "files" as const,
      at: transfer.created_at,
      transfer,
    })),
    ...staged.map((batch) => ({
      kind: "setup" as const,
      at: batch.created_at,
      batch,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  if (entries.length === 0) {
    return (
      <EmptyState
        icon={settingsIcons.sync}
        message={t("transfers.received.empty")}
        action={{ label: t("transfers.button.go-send"), onSelect: onGoSend }}
      />
    );
  }

  return (
    <ul className={styles.rows} data-transfers-panel="received">
      {entries.map((entry) =>
        entry.kind === "setup" ? (
          <StagedRow
            key={entry.batch.id}
            sync={sync}
            batch={entry.batch}
            onDone={onStagedDone}
          />
        ) : (
          <IncomingRow
            key={entry.transfer.id}
            core={core}
            sync={sync}
            projects={projects}
            transfer={entry.transfer}
            focused={focusId === entry.transfer.id}
            placing={placingId === entry.transfer.id}
            onTogglePlace={() =>
              setPlacingId((id) =>
                id === entry.transfer.id ? null : entry.transfer.id,
              )
            }
            onClear={onClear}
            onPlaced={onReload}
          />
        ),
      )}
    </ul>
  );
}

function IncomingRow({
  core,
  sync,
  projects,
  transfer,
  focused,
  placing,
  onTogglePlace,
  onClear,
  onPlaced,
}: {
  core: CoreSource;
  sync: SyncSettingsSource;
  projects: readonly ProjectItem[];
  transfer: TransferRecord;
  focused: boolean;
  placing: boolean;
  onTogglePlace: () => void;
  onClear: (id: string) => void;
  onPlaced: () => void;
}) {
  const arrived = transfer.inbox_dir !== null;
  const where = [transfer.target_project, transfer.suggested_path]
    .filter((part): part is string => typeof part === "string" && part !== "")
    .join(" / ");
  return (
    <Row
      title={t("transfers.received.files-from", {
        count: transfer.files.length,
        computer: transfer.from_name,
      })}
      at={transfer.created_at}
      focused={focused}
      actions={
        <>
          {arrived && sync.openInbox !== undefined ? (
            <Button
              size="sm"
              icon={actionIcons.open}
              onClick={() => void sync.openInbox?.(transfer.inbox_dir!)}
            >
              {t("transfers.button.open-folder")}
            </Button>
          ) : null}
          {arrived ? (
            <Button
              size="sm"
              variant={placing ? "secondary" : "primary"}
              icon={commonIcons.projects}
              onClick={onTogglePlace}
            >
              {t("settings-sync.button.place-in-project")}
            </Button>
          ) : null}
          <ClearButton transfer={transfer} onClear={onClear} />
        </>
      }
    >
      {arrived ? null : (
        <StatusMark
          tone="neutral"
          label={t("settings-sync.state.transfer-queued")}
        />
      )}
      <FileChips transfer={transfer} />
      {transfer.note ? <p className={styles.note}>{transfer.note}</p> : null}
      {where === "" ? null : (
        <p className={styles.caption}>
          {t("transfers.received.suggested", { where })}
        </p>
      )}
      {placing ? (
        <PlaceInProjectInline
          core={core}
          transfer={transfer}
          projects={projects}
          onPlaced={onPlaced}
        />
      ) : null}
    </Row>
  );
}

function StagedRow({
  sync,
  batch,
  onDone,
}: {
  sync: SyncSettingsSource;
  batch: StagedSettingsBatch;
  onDone: (id: string) => void;
}) {
  const [overwrite, setOverwrite] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const sensitive = batchRequiresPermissionConfirmation(batch) || needsConfirm;

  const apply = async () => {
    setBusy(true);
    const res = await sync.applyStagedSettings({
      batch: batch.id,
      overwrite,
      ...(confirmed ? { confirmPermissions: true } : {}),
    });
    setBusy(false);
    if (!res.ok) {
      setNotice({ error: true, text: t("settings-sync.error.staged-failed") });
      return;
    }
    if (res.value.requiresPermissionConfirmation) {
      setNeedsConfirm(true);
      setNotice({
        error: true,
        text: t("settings-sync.error.staged-confirm-required"),
      });
      return;
    }
    const applied = res.value.applied.filter(
      (i) => i.status === "applied",
    ).length;
    const skipped = res.value.applied.filter(
      (i) => i.status === "skipped_conflict",
    ).length;
    if (skipped === 0) {
      onDone(batch.id);
      return;
    }
    setNotice({
      error: false,
      text: t("settings-sync.note.staged-applied-conflicts", {
        applied,
        skipped,
      }),
    });
  };

  const dismiss = async () => {
    setBusy(true);
    const res = await sync.dismissStagedSettings(batch.id);
    setBusy(false);
    if (res.ok) onDone(batch.id);
  };

  return (
    <Row
      title={t("transfers.received.setup-from", {
        count: batch.items.length,
        computer: batch.from_name,
      })}
      at={batch.created_at}
      actions={
        <>
          <Button
            size="sm"
            icon={actionIcons.deny}
            disabled={busy}
            onClick={() => void dismiss()}
          >
            {t("settings-sync.button.staged-dismiss")}
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon={actionIcons.confirm}
            disabled={busy || (sensitive && !confirmed)}
            onClick={() => void apply()}
          >
            {t("settings-sync.button.staged-apply")}
          </Button>
        </>
      }
    >
      <ul className={styles.chips}>
        {batch.items.map((item) => {
          const kind = t(STAGED_KIND_LABEL[item.kind]);
          // permission rules처럼 종류 이름이 곧 항목 이름이면 한 번만 쓴다.
          return (
            <li key={`${item.kind}:${item.id}`} className={styles.chip}>
              {kind === item.title ? null : (
                <span className={styles.caption}>{kind}</span>
              )}
              <span>{item.title}</span>
            </li>
          );
        })}
      </ul>
      {batch.note ? <p className={styles.note}>{batch.note}</p> : null}
      <Checkbox
        label={t("settings-sync.label.staged-overwrite")}
        checked={overwrite}
        disabled={busy}
        onCheckedChange={setOverwrite}
      />
      {sensitive ? (
        <Checkbox
          label={t("settings-sync.label.staged-confirm-permissions")}
          checked={confirmed}
          disabled={busy}
          onCheckedChange={setConfirmed}
        />
      ) : null}
      {notice === null ? null : (
        <p
          className={notice.error ? styles.error : styles.success}
          role={notice.error ? "alert" : "status"}
        >
          {notice.text}
        </p>
      )}
    </Row>
  );
}

export function SentPanel({
  outgoing,
  nameOf,
  focusId,
  onClear,
  onGoSend,
}: {
  outgoing: readonly TransferRecord[];
  nameOf: (id: string) => string;
  focusId: string | null;
  onClear: (id: string) => void;
  onGoSend: () => void;
}) {
  if (outgoing.length === 0) {
    return (
      <EmptyState
        icon={actionIcons.send}
        message={t("transfers.sent.empty")}
        action={{ label: t("transfers.button.go-send"), onSelect: onGoSend }}
      />
    );
  }
  return (
    <ul className={styles.rows} data-transfers-panel="sent">
      {outgoing.map((transfer) => {
        const status = describeTransferState(transfer, nameOf);
        return (
          <Row
            key={transfer.id}
            title={t("transfers.sent.to", {
              count: transfer.files.length,
              computer: transfer.to_name,
            })}
            at={transfer.created_at}
            focused={focusId === transfer.id}
            actions={<ClearButton transfer={transfer} onClear={onClear} />}
          >
            <StatusMark tone={status.tone} label={status.label} />
            <FileChips transfer={transfer} />
            {transfer.note ? (
              <p className={styles.note}>{transfer.note}</p>
            ) : null}
          </Row>
        );
      })}
    </ul>
  );
}
