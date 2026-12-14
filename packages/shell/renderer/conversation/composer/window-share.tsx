// 로컬 Windows 네이티브 창 하나를 다음 요청(한 turn)에만 명시적으로 공유하는 picker와 배너.
// 공유 확정 전에 대상 앱·창 제목과 이미지·UI 정보가 응답 모델에 전달됨을 명시한다.
import { t } from "@lophn/i18n";
import { Popover, Tooltip } from "@lophn/ui/overlay";
import { Button, Icon, IconButton } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import type {
  NativeWindowShareState,
  NativeWindowSummary,
} from "../../../../protocol/lophn-agent/native-windows.ts";
import { conversationIcons, workspaceIcons } from "../../icons/mod.ts";
import type { NativeWindowSource } from "../agent-tab-source.ts";
import styles from "./window-share.module.css";

interface WindowSharePickerProps {
  readonly source: NativeWindowSource;
  readonly disabled: boolean;
  readonly staged: NativeWindowSummary | null;
  readonly onConfirm: (window: NativeWindowSummary) => void;
}

export function WindowSharePicker({
  source,
  disabled,
  staged,
  onConfirm,
}: WindowSharePickerProps): ReactNode {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [available, setAvailable] = useState(true);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(
    null,
  );
  const [windows, setWindows] = useState<readonly NativeWindowSummary[]>([]);
  const [candidate, setCandidate] = useState<NativeWindowSummary | null>(null);

  const loadWindows = useCallback(async () => {
    setLoading(true);
    const res = await source.list();
    setLoading(false);
    if (!res.ok) {
      setAvailable(false);
      setUnavailableReason(t("conversation.error.share-window-failed"));
      setWindows([]);
      return;
    }
    setAvailable(res.value.available);
    setUnavailableReason(res.value.reason ?? null);
    setWindows(res.value.windows);
  }, [source]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
      setCandidate(null);
    }
  }, [disabled, open]);

  const handleOpenChange = (next: boolean) => {
    if (disabled && next) return;
    setOpen(next);
    setCandidate(null);
    if (next) void loadWindows();
  };

  return (
    <Popover
      open={open}
      onOpenChange={handleOpenChange}
      side="top"
      trigger={
        <Tooltip content={t("conversation.button.share-window")}>
          <IconButton
            icon={conversationIcons.shareWindow}
            label={t("conversation.button.share-window")}
            variant={staged !== null ? "secondary" : "ghost"}
            size="sm"
            data-share-window=""
            disabled={disabled}
          />
        </Tooltip>
      }
    >
      <div
        className={styles.panel}
        data-window-share-panel=""
        data-key-context="modal"
      >
        {candidate !== null ? (
          <>
            <div className={styles.header}>
              <p className={styles.title}>
                <Icon
                  icon={conversationIcons.shareWindow}
                  pixels={iconPixels("small")}
                />
                {t("conversation.title.share-window-confirm")}
              </p>
            </div>
            <dl className={styles.confirmFacts}>
              <dt>{t("conversation.label.share-window-app")}</dt>
              <dd data-share-window-app="">{candidate.app_name}</dd>
              <dt>{t("conversation.label.share-window-title")}</dt>
              <dd data-share-window-title="">{candidate.title}</dd>
            </dl>
            <p className={styles.disclosure} data-share-window-disclosure="">
              {t("conversation.notice.share-window-disclosure")}
            </p>
            <div className={styles.actions}>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCandidate(null)}
              >
                {t("common.button.cancel")}
              </Button>
              <Button
                size="sm"
                variant="primary"
                data-share-window-confirm=""
                onClick={() => {
                  onConfirm(candidate);
                  setCandidate(null);
                  setOpen(false);
                }}
              >
                {t("conversation.button.share-window-confirm")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className={styles.header}>
              <p className={styles.title}>
                <Icon
                  icon={conversationIcons.shareWindow}
                  pixels={iconPixels("small")}
                />
                {t("conversation.title.share-window")}
              </p>
              <IconButton
                icon={workspaceIcons.refresh}
                label={t("conversation.button.share-window-refresh")}
                variant="ghost"
                size="sm"
                disabled={loading}
                onClick={() => void loadWindows()}
              />
            </div>
            {loading ? (
              <p className={styles.notice} role="status">
                {t("conversation.notice.share-window-loading")}
              </p>
            ) : !available ? (
              <p className={styles.notice} role="status">
                {unavailableReason ??
                  t("conversation.notice.share-window-empty")}
              </p>
            ) : windows.length === 0 ? (
              <p className={styles.notice}>
                {t("conversation.notice.share-window-empty")}
              </p>
            ) : (
              <div className={styles.list} role="listbox">
                {windows.map((win) => (
                  <button
                    key={win.window_id}
                    type="button"
                    role="option"
                    aria-selected={staged?.window_id === win.window_id}
                    className={styles.row}
                    data-share-window-option={win.window_id}
                    onClick={() => setCandidate(win)}
                  >
                    <span className={styles.appName}>{win.app_name}</span>
                    <span className={styles.windowTitle}>{win.title}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Popover>
  );
}

export function StagedWindowBanner({
  window,
  disabled,
  onClear,
}: {
  readonly window: NativeWindowSummary;
  readonly disabled: boolean;
  readonly onClear: () => void;
}): ReactNode {
  return (
    <div className={styles.banner} data-staged-window-share="">
      <div className={styles.bannerText}>
        <span className={styles.bannerHeadline}>
          <Icon
            icon={conversationIcons.shareWindow}
            pixels={iconPixels("small")}
          />
          {t("conversation.label.share-window-staged", {
            app: window.app_name,
            title: window.title,
          })}
        </span>
        <span className={styles.bannerDetail}>
          {t("conversation.notice.share-window-staged-detail")}
        </span>
      </div>
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled}
        data-stop-staged-share=""
        onClick={onClear}
      >
        {t("conversation.button.share-window-stop")}
      </Button>
    </div>
  );
}

export function ActiveWindowShareBanner({
  share,
  busy,
  onUnshare,
}: {
  readonly share: NativeWindowShareState;
  readonly busy: boolean;
  readonly onUnshare: () => void;
}): ReactNode {
  return (
    <div className={styles.banner} data-active-window-share={share.state}>
      <div className={styles.bannerText}>
        <span className={styles.bannerHeadline}>
          <Icon
            icon={conversationIcons.shareWindow}
            pixels={iconPixels("small")}
          />
          {t(
            share.state === "active"
              ? "conversation.label.share-window-active"
              : "conversation.label.share-window-pending",
            { app: share.app_name, title: share.title },
          )}
        </span>
      </div>
      <Button
        size="sm"
        variant="secondary"
        disabled={busy}
        data-unshare-window=""
        onClick={onUnshare}
      >
        {t("conversation.button.share-window-stop")}
      </Button>
    </div>
  );
}
