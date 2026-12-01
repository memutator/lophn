// 펼친 Inbox. 탭 셋이 큰 주제를 가른다: Needs you(답할 것 묶음들과 follow-up, 결정한 직후 남는 줄),
// Notifications(휘발 알림), History(영구 기록). 묶음 머리는 탭 본문과 같은 바탕의 작은 글이다.

import { formatRelativeTime, type MessageKey, t } from "@lophn/i18n";
import { StatusMark } from "@lophn/ui/feedback";
import { Tab, TabList, TabPanel, Tabs } from "@lophn/ui/navigation";
import { Tooltip } from "@lophn/ui/overlay";
import { Button, IconButton } from "@lophn/ui/primitives";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  type ReleaseRecord,
  releasesListRecords,
} from "../../../../../protocol/apps/activation/activation.ts";
import type { FollowUpOrigin } from "../../../../../protocol/base/follow-ups.ts";
import type { NoticeTarget } from "../../../../ipc/notice.ts";
import { actionIcons } from "../../../icons/mod.ts";
import { Avatar } from "../../../parts/avatar/avatar.tsx";
import { HarnessIcon } from "../../../parts/harnesses/harness-icon.tsx";
import { useHarnesses } from "../../../parts/harnesses/use-harnesses.tsx";
import { followCoreRead } from "../core-read.ts";
import type { EventClient } from "../events/client.ts";
import { ActivationCard } from "./cards/activation-card.tsx";
import type { OnDecide } from "./cards/decision.tsx";
import { JobApprovalCard } from "./cards/job-approval-card.tsx";
import { JobHoldCard } from "./cards/job-hold-card.tsx";
import { MailHoldCard } from "./cards/mail-hold-card.tsx";
import {
  type DecideCardProps,
  PermissionCard,
} from "./cards/permission-card.tsx";
import { QuestionCard } from "./cards/question-card.tsx";
import {
  decideFollowUp,
  decideWaiting,
  dismissNotice,
  type SettledState,
} from "./decide.ts";
import { type FinishedRow, targetMachine } from "./finished.ts";
import { HistoryView } from "./history-view.tsx";
import type {
  Inbox,
  InboxEntry,
  InboxFollowUp,
  InboxNotice,
  InboxSource,
} from "./inbox.ts";
import { cardOf } from "./model.ts";
import { type InboxNames, useInboxNamesOf } from "./names.ts";
import { openFollowUpSession } from "./notice-action.ts";
import { NoticeRow } from "./notice-row.tsx";
import type { Settled, SettledRow } from "./settled.ts";
import styles from "./waiting.module.css";

const GROUPS = [
  {
    title: "waiting.label.group-permission",
    kinds: ["permission"],
  },
  { title: "waiting.label.group-question", kinds: ["question"] },
  { title: "waiting.label.group-activation", kinds: ["activation"] },
  { title: "waiting.label.group-job", kinds: ["job_approval", "job_hold"] },
  { title: "waiting.label.group-mail", kinds: ["mail_hold"] },
] as const;

const SETTLED_MARK = {
  allowed: {
    tone: "good",
    label: "waiting.label.settled-allowed",
    note: "waiting.notice.settled-allowed",
  },
  denied: {
    tone: "warning",
    label: "waiting.label.settled-denied",
    note: "waiting.notice.settled-denied",
  },
  cancelled: {
    tone: "neutral",
    label: "waiting.label.settled-cancelled",
    note: "waiting.notice.settled-cancelled",
  },
} as const satisfies Record<
  SettledState,
  { tone: string; label: string; note: string }
>;

/** 묶음 하나: 작은 이름과 개수, 그 아래 줄들. */
function Group({
  title,
  count,
  children,
  ...data
}: {
  title: string;
  count?: number;
  children: ReactNode;
  [key: `data-${string}`]: string | undefined;
}) {
  return (
    <section className={styles.group} aria-label={title} {...data}>
      <h3 className={styles.groupHead}>
        <span>{title}</span>
        {count === undefined ? null : (
          <span className={styles.count}>{count}</span>
        )}
      </h3>
      <div className={styles.rows}>{children}</div>
    </section>
  );
}

/** 탭 이름 옆의 개수. 0이면 그리지 않는다. */
function TabCount({ count }: { count: number }) {
  return count > 0 ? <span className={styles.count}>{count}</span> : null;
}

/** 방금 결정한 줄. 허락, 거절, cancelled를 구별한다. */
function SettledList({ rows }: { rows: readonly SettledRow[] }) {
  return (
    <Group title={t("waiting.label.settled")}>
      {rows.map((row) => {
        const mark = SETTLED_MARK[row.state];
        return (
          <div key={row.id} className={styles.settled}>
            <p className={styles.title}>{row.title}</p>
            <span className={styles.meta}>{row.who}</span>
            <StatusMark tone={mark.tone} label={t(mark.label)} />
            <span className={styles.settledNote}>
              {row.state === "denied" && row.agent !== undefined
                ? t("waiting.notice.settled-denied-reason", {
                    agent: row.agent,
                  })
                : t(mark.note)}
            </span>
          </div>
        );
      })}
    </Group>
  );
}

/** 알림(휘발): turn이 끝난 탭과 앱·program이 한 휘발 알림. 답할 것이 아니라 지우면 끝이다. */
/** 끝난 터미널 줄의 harness 아이콘. 그 줄이 있는 컴퓨터의 harness 목록으로 plugin harness의 아이콘도 그린다. */
function FinishedHarnessIcon({
  harness,
  machine,
}: {
  harness: string;
  machine: string | null;
}) {
  return (
    <HarnessIcon harness={harness} list={useHarnesses(machine)} size={16} />
  );
}

function NotificationList({
  finished,
  notices,
  onShow,
  onDismissFinished,
  onOpenApp,
  onDismissNotice,
}: {
  finished: readonly FinishedRow[];
  notices: readonly InboxNotice[];
  onShow: (target: NoticeTarget) => void;
  onDismissFinished: (target: NoticeTarget) => void;
  onOpenApp: (app: string, machine: string | null) => void;
  onDismissNotice: (notice: InboxNotice) => void;
}) {
  return (
    <div className={styles.rows} data-notifications="">
      {finished.map((row) => {
        return (
          <div
            key={row.id}
            className={`${styles.request} ${styles.finished}`}
            data-kind="finished"
            onClick={() => onShow(row.target)}
          >
            <div className={styles.who}>
              {/* 줄 어디를 눌러도 열리고, 키보드로는 이 단추가 연다(누름은 줄로 올라간다). */}
              <button type="button" className={styles.open}>
                <span className={styles.face}>
                  {row.face.kind === "avatar" ? (
                    <Avatar look={row.face.avatar} size="sm" />
                  ) : (
                    <FinishedHarnessIcon
                      harness={row.face.harness}
                      machine={targetMachine(row.target)}
                    />
                  )}
                </span>
                <span className={styles.whoText}>
                  <span className={styles.title}>{row.label}</span>
                  <span className={styles.meta}>{row.title}</span>
                </span>
              </button>
              {row.machineName === undefined ? null : (
                <span className={styles.machine} data-machine-tag="">
                  {row.machineName}
                </span>
              )}
              <Tooltip content={t("waiting.button.dismiss-finished")}>
                <IconButton
                  size="sm"
                  icon={actionIcons.remove}
                  label={t("waiting.button.dismiss-finished")}
                  data-dismiss-finished=""
                  onClick={(event) => {
                    // 줄을 누른 것(열기)으로 올라가지 않게 한다.
                    event.stopPropagation();
                    onDismissFinished(row.target);
                  }}
                />
              </Tooltip>
            </div>
          </div>
        );
      })}
      {notices.map((row) => (
        <NoticeRow
          key={row.key}
          row={row}
          machineName={row.machineName}
          onOpen={(app) => onOpenApp(app, row.machine)}
          onDismiss={() => onDismissNotice(row)}
        />
      ))}
    </div>
  );
}

const FOLLOW_UP_ORIGIN_LABEL = {
  app_sdk: "waiting.label.follow-up-origin-app-sdk",
  flow_sdk: "waiting.label.follow-up-origin-flow-sdk",
  platform_note: "waiting.label.follow-up-origin-platform-note",
  cascade: "waiting.label.follow-up-origin-cascade",
} as const satisfies Record<FollowUpOrigin, MessageKey>;

function followUpWorkspaceLabel(
  item: InboxFollowUp,
  names: InboxNames,
): string {
  if (item.workspace === null) {
    return t("waiting.label.follow-up-workspace-home");
  }
  if (item.workspace.kind === "project") {
    return (
      names.projects.get(item.workspace.id) ??
      t("waiting.label.workspace-project", { id: item.workspace.id })
    );
  }
  return (
    names.apps.get(item.workspace.id) ??
    t("waiting.label.workspace-app", { id: item.workspace.id })
  );
}

function FollowUpRelease({
  app,
  createdAt,
  client,
}: {
  app: string;
  createdAt: string;
  client: EventClient;
}) {
  const [release, setRelease] = useState<ReleaseRecord | null>(null);
  useEffect(() => {
    const read = followCoreRead<{ releases: ReleaseRecord[] }>(
      client,
      releasesListRecords,
      { app, status: "active", limit: 1 },
      (loaded) =>
        setRelease(
          loaded.state === "ready" && loaded.staleSince === null
            ? (loaded.value.releases[0] ?? null)
            : null,
        ),
      () => new Date(),
    );
    return () => read.stop();
  }, [app, client]);

  // 옛 release를 다시 활성화한 경우까지 새 작업의 결과로 보이지 않게 한다.
  if (
    release === null ||
    Date.parse(release.created_at) < Date.parse(createdAt)
  ) {
    return null;
  }
  return (
    <span className={styles.meta}>
      {t("waiting.label.follow-up-release-active")}
    </span>
  );
}

function FollowUpCard({
  item,
  names,
  source,
  onOpen,
}: {
  item: InboxFollowUp;
  names: InboxNames;
  source: InboxSource | undefined;
  onOpen: (item: InboxFollowUp) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const live = source?.live === true;
  const preview = item.body.split("\n").find((line) => line.trim() !== "");

  async function act(action: "open" | "done" | "skipped") {
    if (busy || source?.live !== true) return;
    setBusy(true);
    setFailure(null);
    try {
      const ok =
        action === "open"
          ? await onOpen(item)
          : await decideFollowUp(source.core, item.id, action);
      if (!ok) {
        setFailure(
          action === "open"
            ? "waiting.notice.action-failed"
            : "waiting.notice.follow-up-save-failed",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      className={live ? `${styles.request} ${styles.finished}` : styles.request}
      data-kind="follow-up"
      data-follow-up={item.id}
      onClick={() => void act("open")}
    >
      <div className={styles.whoText}>
        <p className={styles.title}>{item.title}</p>
        {preview === undefined ? null : (
          <span className={styles.meta}>{preview}</span>
        )}
        <span className={styles.meta}>
          {[
            followUpWorkspaceLabel(item, names),
            item.machineName ?? null,
            t(FOLLOW_UP_ORIGIN_LABEL[item.origin]),
            formatRelativeTime(new Date(item.created_at), new Date()),
          ]
            .filter((part) => part !== null)
            .join(" · ")}
        </span>
        {source?.live &&
        item.origin === "app_sdk" &&
        item.workspace?.kind === "app" ? (
          <FollowUpRelease
            app={item.workspace.id}
            createdAt={item.created_at}
            client={source.client}
          />
        ) : null}
      </div>
      {failure === null ? null : (
        <p className={styles.error} role="alert">
          {t(failure)}
        </p>
      )}
      <div
        className={styles.actions}
        onClick={(event) => event.stopPropagation()}
      >
        <Button
          size="sm"
          variant="ghost"
          disabled={busy || !live}
          onClick={() => void act("skipped")}
        >
          {t("waiting.button.skip")}
        </Button>
        <Button
          size="sm"
          disabled={busy || !live}
          onClick={() => void act("done")}
        >
          {t("waiting.button.complete-follow-up")}
        </Button>
        <Button
          size="sm"
          icon={actionIcons.send}
          disabled={busy || !live}
          data-open-follow-up=""
          onClick={() => void act("open")}
        >
          {t("waiting.button.open-follow-up")}
        </Button>
      </div>
    </article>
  );
}

type View = "todo" | "notifications" | "history";

export interface PanelInitial {
  /** 처음 보일 탭. 안 주면 답할 것이 없고 알림만 있을 때 Notifications, 아니면 Needs you다. */
  readonly view?: View;
  /** 세부를 펼친 채 시작할 요청. 나머지는 접혀 있다. */
  readonly expanded?: readonly string[];
  /** 거절 이유 칸을 연 채 시작할 요청. */
  readonly denying?: { readonly id: string; readonly reason?: string };
}

export function WaitingPanel({
  inbox,
  settled,
  finished,
  initial,
  page = false,
  onOpenTab,
  onOpenSession,
  onShowFinished,
  onDismissFinished,
  onOpenApp,
  onFollowUpOpened,
}: {
  /** 모든 기계의 대기 목록. 결정은 항목의 기계 core로 간다. */
  inbox: Inbox;
  settled: Settled;
  finished: readonly FinishedRow[];
  initial?: PanelInitial;
  /** true면 탭 본문으로 그린다(떠 있는 panel의 폭·그림자·높이 제한이 없다). */
  page?: boolean;
  /** 머리의 [Open in tab]. 탭 안에서는 주지 않는다. */
  onOpenTab?: () => void;
  /** 질문 카드의 [Open session]. 다른 기계의 session이면 그 기계(null이 이 컴퓨터)를 준다. */
  onOpenSession: (session: string, machine: string | null) => void;
  onShowFinished: (target: NoticeTarget) => void;
  onDismissFinished: (target: NoticeTarget) => void;
  /** 앱 알림 줄을 누르면 그 앱 공간을 연다. 다른 기계의 앱이면 그 기계(null이 이 컴퓨터)를 준다. */
  onOpenApp: (app: string, machine: string | null) => void;
  /** follow-up item을 열어 lophn 대화로 이동한 뒤 호출된다(overlay 닫기용). */
  onFollowUpOpened?: () => void;
}) {
  const { entries, notices, followUps, historyUnread } = inbox;
  const namesOf = useInboxNamesOf();
  const todoCount = entries.length + followUps.length;
  const noteCount = finished.length + notices.length;
  // 사람이 고르기 전에는 처음 내용이 생긴 때의 탭에 머문다: 답할 것이 없고 알림만 있으면 Notifications다.
  // 그 뒤 목록이 바뀌어도 보던 탭을 옮기지 않는다.
  const [picked, setView] = useState<View | null>(initial?.view ?? null);
  const first = useRef<View | null>(null);
  if (first.current === null && todoCount + noteCount > 0) {
    first.current = todoCount === 0 ? "notifications" : "todo";
  }
  const view = picked ?? first.current ?? "todo";
  async function openFollowUp(item: InboxFollowUp) {
    const opened = await openFollowUpSession(
      inbox.coreOf(item.machine),
      item,
      item.machine,
    ).catch(() => false);
    if (opened) onFollowUpOpened?.();
    return opened;
  }

  function decider(entry: InboxEntry): OnDecide {
    return async (choice, reason) => {
      const result = await decideWaiting(
        inbox.coreOf(entry.machine),
        entry,
        choice,
        reason,
      );
      if (!result.ok) return false;
      // 항목은 TurnRequestClosed·ActivationConsentClosed가 목록에서 뺀다.
      settled.add(entry, result.state);
      return true;
    };
  }

  function cardBody(entry: InboxEntry) {
    const view = cardOf(entry, namesOf(entry.machine));
    const core = inbox.coreOf(entry.machine);
    const props: DecideCardProps = {
      entry,
      view,
      onDecide: decider(entry),
      denying: initial?.denying?.id === entry.id,
      reason:
        initial?.denying?.id === entry.id ? initial.denying.reason : undefined,
      expanded: initial?.expanded?.includes(entry.id) ?? false,
    };
    switch (entry.kind) {
      case "permission":
        return <PermissionCard key={entry.key} {...props} />;
      case "question":
        return (
          <QuestionCard
            key={entry.key}
            entry={entry}
            view={view}
            core={core}
            onOpenSession={(session) => onOpenSession(session, entry.machine)}
          />
        );
      case "activation":
        return <ActivationCard key={entry.key} {...props} />;
      case "job_hold":
        return (
          <JobHoldCard key={entry.key} entry={entry} view={view} core={core} />
        );
      case "mail_hold":
        return (
          <MailHoldCard key={entry.key} entry={entry} view={view} core={core} />
        );
      case "job_approval":
        return (
          <JobApprovalCard
            key={entry.key}
            entry={entry}
            view={view}
            core={core}
          />
        );
    }
  }

  // 꺼진 기계의 항목은 마지막으로 본 채 흐리게 남고 결정 단추가 없다.
  function card(entry: InboxEntry) {
    const body = cardBody(entry);
    return entry.offline ? (
      <div key={entry.key} className={styles.offline} data-offline="">
        {body}
        <p className={styles.offlineNote}>
          {t("waiting.notice.machine-off", { name: entry.machineName ?? "" })}
        </p>
      </div>
    ) : (
      body
    );
  }

  return (
    <section
      className={styles.panel}
      data-page={page || undefined}
      aria-label={t("waiting.label.panel")}
    >
      <header className={styles.panelHead}>
        <h2 className={styles.panelTitle}>{t("waiting.label.panel")}</h2>
        <span className={styles.panelSub}>
          {t("waiting.label.panel-scope")}
        </span>
        {onOpenTab === undefined ? null : (
          <Tooltip content={t("waiting.button.open-tab")}>
            <IconButton
              size="sm"
              icon={actionIcons.openInTab}
              label={t("waiting.button.open-tab")}
              data-open-tab=""
              onClick={onOpenTab}
            />
          </Tooltip>
        )}
      </header>
      <div className={styles.panelBody}>
        <Tabs value={view} onValueChange={(next) => setView(next as View)}>
          <div className={styles.tabBar}>
            <TabList>
              <Tab value="todo">
                {t("waiting.label.tab-todo")}
                <TabCount count={todoCount} />
              </Tab>
              <Tab value="notifications">
                {t("waiting.label.group-notifications")}
                <TabCount count={noteCount} />
              </Tab>
              <Tab value="history">
                {t("waiting.label.tab-history")}
                <TabCount count={historyUnread} />
              </Tab>
            </TabList>
          </div>
          <TabPanel value="todo">
            {todoCount === 0 && settled.rows.length === 0 ? (
              <p className={styles.empty}>{t("waiting.notice.empty")}</p>
            ) : null}
            {GROUPS.map((group) => {
              const rows = entries.filter((entry) =>
                (group.kinds as readonly string[]).includes(entry.kind),
              );
              if (rows.length === 0) {
                return null;
              }
              return (
                <Group
                  key={group.title}
                  title={t(group.title)}
                  count={rows.length}
                >
                  {rows.map(card)}
                </Group>
              );
            })}
            {followUps.length > 0 ? (
              <Group
                title={t("waiting.label.group-follow-ups")}
                count={followUps.length}
                data-follow-ups=""
              >
                {followUps.map((item) => (
                  <FollowUpCard
                    key={item.key}
                    item={item}
                    names={namesOf(item.machine)}
                    source={inbox.sourceOf(item.machine)}
                    onOpen={openFollowUp}
                  />
                ))}
              </Group>
            ) : null}
            {settled.rows.length > 0 ? (
              <SettledList rows={settled.rows} />
            ) : null}
          </TabPanel>
          <TabPanel value="notifications">
            {noteCount === 0 ? (
              <p className={styles.empty}>
                {t("waiting.notice.empty-notifications")}
              </p>
            ) : (
              <NotificationList
                finished={finished}
                notices={notices}
                onShow={onShowFinished}
                onDismissFinished={onDismissFinished}
                onOpenApp={onOpenApp}
                onDismissNotice={(notice) =>
                  void dismissNotice(inbox.coreOf(notice.machine), notice.id)
                }
              />
            )}
          </TabPanel>
          <TabPanel value="history">
            <HistoryView onOpenApp={onOpenApp} />
          </TabPanel>
        </Tabs>
      </div>
    </section>
  );
}
