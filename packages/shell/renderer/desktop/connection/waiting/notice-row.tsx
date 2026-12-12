// 알림 줄 하나. Needs you의 알림 섹션과 History 타임라인이 같이 쓴다. 줄을 누르면 그 앱이 열린다(앱이 없는 기록은 열지 않는다).
// 왼쪽 아이콘 배지가 종류·상태를, 가운데가 제목·본문·메타 칩을, 오른쪽이 시각·action·읽음/닫기 단추를 맡는다.

import { formatRelativeTime, type MessageKey, t } from "@lophn/i18n";
import { Tooltip } from "@lophn/ui/overlay";
import { Button, Icon, IconButton } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import type { LucideIcon } from "lucide-react";
import type {
  Notice,
  NoticeAction,
  NoticeKind,
} from "../../../../../protocol/apps/notice.ts";
import { AppTabIcon } from "../../../app-frame/app-icon.tsx";
import { actionIcons, inboxIcons } from "../../../icons/mod.ts";
import type { MachineRef } from "../../machines/scope.tsx";
import { isRoutineHistoryNotice } from "./history.ts";
import { KIND_LABEL } from "./notice-kinds.ts";
import styles from "./waiting.module.css";

type NoticeTone = "good" | "warning" | "critical" | "info" | "neutral";

const KIND_VISUAL = {
  app: { icon: inboxIcons.appNotice, tone: "info" },
  release_activated: { icon: inboxIcons.releaseLive, tone: "good" },
  release_failed: { icon: inboxIcons.releaseFailed, tone: "critical" },
  release_rolled_back: { icon: inboxIcons.releaseRolledBack, tone: "warning" },
  app_unavailable: { icon: inboxIcons.warning, tone: "critical" },
  app_data_migrated: { icon: inboxIcons.dataMigrated, tone: "neutral" },
  app_data_restored: { icon: inboxIcons.releaseRolledBack, tone: "warning" },
  lophn_updated: { icon: inboxIcons.updateAvailable, tone: "neutral" },
  sdk_update_needed: { icon: inboxIcons.updateAvailable, tone: "info" },
  workspace_update_needed: { icon: inboxIcons.updateAvailable, tone: "info" },
  session_stopped_by_app: { icon: inboxIcons.appStopped, tone: "warning" },
  phone_changed: { icon: inboxIcons.phoneChanged, tone: "warning" },
  app_sync_away: { icon: inboxIcons.syncAway, tone: "warning" },
  files_received: { icon: inboxIcons.filesReceived, tone: "info" },
} as const satisfies Record<
  NoticeKind,
  { readonly icon: LucideIcon; readonly tone: NoticeTone }
>;

// action은 종류로만 그린다. 종류를 더하면 여기에 단추 모양을 더한다.
const ACTION_BUTTON = {
  open_home_skill: {
    label: "waiting.button.ask-lophn",
    icon: actionIcons.send,
  },
  reveal_received_files: {
    label: "waiting.button.show-files",
    icon: actionIcons.open,
  },
} as const satisfies Record<
  NoticeAction["kind"],
  { label: MessageKey; icon: (typeof actionIcons)[keyof typeof actionIcons] }
>;

export function NoticeRow({
  row,
  machine = null,
  machineName,
  onOpen,
  onDismiss,
  onAction,
  busy = false,
}: {
  row: Notice;
  /** 이 알림이 온 기계(null은 이 컴퓨터). 앱 아이콘 조회에 쓴다. */
  machine?: MachineRef;
  /** 이 컴퓨터가 아닌 기계의 알림이면 그 이름. */
  machineName?: string | undefined;
  onOpen: (app: string) => void;
  /** 휘발 줄은 지우고, 안 읽은 영구 줄은 읽음으로 바꾼다. 읽은 줄에는 단추가 없다. */
  onDismiss: (id: string) => void;
  /** 있으면 action이 있는 줄에 단추를 그린다. */
  onAction?: (row: Notice, action: NoticeAction) => void;
  /** action을 시작해 끝나기를 기다리는 중이면 단추를 막는다. */
  busy?: boolean;
}) {
  const unread = row.read_at === null;
  // 휘발 줄은 늘 안 읽은 줄이라 읽음 표시는 영구 줄만 그린다.
  const marked = row.persistent && unread;
  const routine = row.persistent && isRoutineHistoryNotice(row);
  const app = row.app;
  const action = row.action === null ? null : ACTION_BUTTON[row.action.kind];
  const visual = KIND_VISUAL[row.kind];
  const dismissLabel = t(
    marked ? "waiting.button.mark-read" : "waiting.button.dismiss-notice",
  );
  const age = formatRelativeTime(new Date(row.created_at), new Date());

  return (
    <div
      className={`${styles.noticeRow} ${app === null ? "" : styles.clickable}`}
      data-kind="notice"
      data-persistent={row.persistent || undefined}
      data-unread={unread || undefined}
      data-routine={routine || undefined}
      onClick={() => app !== null && onOpen(app)}
    >
      <span
        className={styles.noticeGlyph}
        data-tone={routine ? "neutral" : visual.tone}
        aria-hidden="true"
      >
        <Icon icon={visual.icon} pixels={iconPixels("small")} />
      </span>

      <div className={styles.noticeMain}>
        <div className={styles.noticeTop}>
          <p className={styles.noticeTitle}>
            {marked ? (
              <span
                className={styles.unreadDot}
                role="img"
                aria-label={t("waiting.label.unread")}
              />
            ) : null}
            <span>{row.title}</span>
          </p>
          <span className={styles.age}>{age}</span>
        </div>

        {row.body === "" ? null : (
          <p className={styles.noticeBody}>{row.body}</p>
        )}

        <div className={styles.noticeMeta}>
          {row.app_name !== null ? (
            <span className={styles.appChip}>
              {app === null ? null : (
                <AppTabIcon app={app} machine={machine} pixels={12} />
              )}
              <span>{row.app_name}</span>
            </span>
          ) : null}
          {machineName === undefined ? null : (
            <span className={styles.machine} data-machine-tag="">
              {machineName}
            </span>
          )}
          {row.kind === "app" ? null : (
            <span className={styles.kindTag}>{t(KIND_LABEL[row.kind])}</span>
          )}
        </div>
      </div>

      <div
        className={styles.noticeControls}
        onClick={(event) => event.stopPropagation()}
      >
        {action === null ||
        row.action === null ||
        onAction === undefined ? null : (
          <Button
            size="sm"
            variant={unread ? "primary" : "secondary"}
            icon={action.icon}
            data-notice-action={row.action.kind}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => onAction(row, row.action!)}
          >
            {t(action.label)}
          </Button>
        )}
        {row.persistent && !unread ? null : (
          <Tooltip content={dismissLabel}>
            <IconButton
              size="sm"
              icon={marked ? actionIcons.confirm : actionIcons.remove}
              label={dismissLabel}
              data-dismiss-notice=""
              onClick={() => onDismiss(row.id)}
            />
          </Tooltip>
        )}
      </div>
    </div>
  );
}
