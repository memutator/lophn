// 펼친 Inbox. 탭 셋이 큰 주제를 가른다:
// Needs you(지금 막힌 결정 + 안 읽은 휘발·영구 알림 + 결정 직후 남는 줄),
// Follow-ups(급하지 않은 후속 정리 backlog), History(전체 영구 기록 타임라인).

import { formatRelativeTime, type MessageKey, t } from "@lophn/i18n";
import { StatusMark } from "@lophn/ui/feedback";
import { Tab, TabList, TabPanel, Tabs } from "@lophn/ui/navigation";
import { Tooltip } from "@lophn/ui/overlay";
import { Button, Icon, IconButton } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Notice } from "../../../../../protocol/apps/notice.ts";
import {
  type ReleaseRecord,
  releasesListRecords,
} from "../../../../../protocol/apps/activation/activation.ts";
import type { FollowUpOrigin } from "../../../../../protocol/base/follow-ups.ts";
import { actionIcons, inboxIcons } from "../../../icons/mod.ts";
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
import { decideWaiting, type SettledState } from "./decide.ts";
import {
  compareHistoryNotice,
  createHistoryCache,
  type HistoryCache,
} from "./history.ts";
import { HistoryView } from "./history-view.tsx";
import {
  decideInboxFollowUp,
  dismissInboxNotice,
  type Inbox,
  type InboxEntry,
  type InboxFollowUp,
  type InboxNotice,
} from "./inbox.ts";
import { cardOf } from "./model.ts";
import { type InboxNames, useInboxNamesOf } from "./names.ts";
import { openFollowUpSession, runNoticeAction } from "./notice-action.ts";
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

/** 묶음 하나: 작은 이름과 개수, 선택적 오른쪽 액션, 그 아래 줄들. */
function Group({
  title,
  count,
  action,
  children,
  ...data
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
  [key: `data-${string}`]: string | undefined;
}) {
  return (
    <section className={styles.group} aria-label={title} {...data}>
      <div className={styles.groupBar}>
        <h3 className={styles.groupHead}>
          <span>{title}</span>
          {count === undefined ? null : (
            <span className={styles.countPill}>{count}</span>
          )}
        </h3>
        {action === undefined ? null : (
          <div className={styles.groupAction}>{action}</div>
        )}
      </div>
      <div className={styles.rows}>{children}</div>
    </section>
  );
}

/** 탭 이름 옆의 개수. 0이면 그리지 않는다. */
function TabCount({
  count,
  accent = false,
}: {
  count: number;
  accent?: boolean;
}) {
  if (count <= 0) return null;
  return (
    <span className={accent ? styles.tabBadgeAccent : styles.tabBadge}>
      {count}
    </span>
  );
}

/** 방금 결정한 줄. 허락, 거절, cancelled를 구별한다. */
function SettledList({ rows }: { rows: readonly SettledRow[] }) {
  return (
    <Group title={t("waiting.label.settled")}>
      {rows.map((row) => {
        const mark = SETTLED_MARK[row.state];
        return (
          <div key={row.id} className={styles.settled}>
            <div className={styles.settledTop}>
              <p className={styles.title}>{row.title}</p>
              <StatusMark tone={mark.tone} label={t(mark.label)} />
            </div>
            <span className={styles.meta}>{row.who}</span>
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

const FOLLOW_UP_ORIGIN_LABEL = {
  app_sdk: "waiting.label.follow-up-origin-app-sdk",
  flow_sdk: "waiting.label.follow-up-origin-flow-sdk",
  platform_note: "waiting.label.follow-up-origin-platform-note",
  cascade: "waiting.label.follow-up-origin-cascade",
  machine_step: "waiting.label.follow-up-origin-machine-step",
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
    <div className={styles.followUpStatus}>
      <StatusMark
        tone="good"
        label={t("waiting.label.follow-up-release-active")}
      />
    </div>
  );
}

function FollowUpCard({
  item,
  names,
  inbox,
  onOpen,
}: {
  item: InboxFollowUp;
  names: InboxNames;
  inbox: Inbox;
  onOpen: (item: InboxFollowUp) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const source = inbox.sourceOf(item.machine);
  const live =
    item.targets.some(
      (target) => inbox.sourceOf(target.machine)?.live === true,
    ) || source?.live === true;
  const preview = item.body.split("\n").find((line) => line.trim() !== "");
  const age = formatRelativeTime(new Date(item.created_at), new Date());

  async function act(action: "open" | "done" | "skipped") {
    if (busy || !live) return;
    setBusy(true);
    setFailure(null);
    try {
      const ok =
        action === "open"
          ? await onOpen(item)
          : await decideInboxFollowUp(inbox, item, action);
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
      className={styles.followUpCard}
      data-kind="follow-up"
      data-follow-up={item.id}
    >
      <div className={styles.followUpTop}>
        <p className={styles.title}>{item.title}</p>
        <span className={styles.age}>{age}</span>
      </div>
      {preview === undefined ? null : (
        <p className={styles.noticeBody}>{preview}</p>
      )}
      <div className={styles.noticeMeta}>
        <span className={styles.originChip}>
          {t(FOLLOW_UP_ORIGIN_LABEL[item.origin])}
        </span>
        <span className={styles.meta}>
          {followUpWorkspaceLabel(item, names)}
        </span>
        {item.machineName === undefined ? null : (
          <span className={styles.machine} data-machine-tag="">
            {item.machineName}
          </span>
        )}
      </div>
      {source?.live &&
      item.origin === "app_sdk" &&
      item.workspace?.kind === "app" ? (
        <FollowUpRelease
          app={item.workspace.id}
          createdAt={item.created_at}
          client={source.client}
        />
      ) : null}
      {failure === null ? null : (
        <p className={styles.error} role="alert">
          {t(failure)}
        </p>
      )}
      <div className={styles.actions}>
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
          variant="ghost"
          icon={actionIcons.confirm}
          disabled={busy || !live}
          onClick={() => void act("done")}
        >
          {t("waiting.button.complete-follow-up")}
        </Button>
        <Button
          size="sm"
          variant="primary"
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

type View = "todo" | "follow-ups" | "history";

export interface PanelInitial {
  /** 처음 보일 탭. 안 주면 긴급 결정·안 읽은 알림이 있으면 Needs you, follow-up만 있으면 Follow-ups다. */
  readonly view?: View | "notifications";
  /** 세부를 펼친 채 시작할 요청. 나머지는 접혀 있다. */
  readonly expanded?: readonly string[];
  /** 거절 이유 칸을 연 채 시작할 요청. */
  readonly denying?: { readonly id: string; readonly reason?: string };
}

function normalizeView(view: PanelInitial["view"]): View | null {
  if (view === undefined) return null;
  return view === "notifications" ? "todo" : view;
}

export function WaitingPanel({
  inbox,
  settled,
  initial,
  page = false,
  historyCache,
  onOpenTab,
  onOpenSession,
  onOpenApp,
  onFollowUpOpened,
}: {
  /** 모든 기계의 대기 목록. 결정은 항목의 기계 core로 간다. */
  inbox: Inbox;
  settled: Settled;
  initial?: PanelInitial;
  /** true면 탭 본문으로 그린다(떠 있는 panel의 폭·그림자·높이 제한이 없다). */
  page?: boolean;
  /** 탭 전환·popover 재오픈 시 즉시 이전 히스토리를 그리기 위한 캐시. */
  historyCache?: HistoryCache;
  /** 머리의 [Open in tab]. 탭 안에서는 주지 않는다. */
  onOpenTab?: () => void;
  /** 질문 카드의 [Open session]. 다른 기계의 session이면 그 기계(null이 이 컴퓨터)를 준다. */
  onOpenSession: (session: string, machine: string | null) => void;
  /** 앱 알림 줄을 누르면 그 앱 공간을 연다. 다른 기계의 앱이면 그 기계(null이 이 컴퓨터)를 준다. */
  onOpenApp: (app: string, machine: string | null) => void;
  /** follow-up 또는 notice action으로 대화를 연 뒤 호출된다(overlay 닫기용). */
  onFollowUpOpened?: () => void;
}) {
  const { entries, notices, unreadHistory, followUps, historyUnread, sources } =
    inbox;
  const namesOf = useInboxNamesOf();
  const [fallbackCache] = useState(() => createHistoryCache());
  const cache = historyCache ?? fallbackCache;

  // Needs you 탭의 알림 섹션: 휘발 알림 + 안 읽은 영구 알림을 최신순으로 합쳐, 배지 숫자와 1:1로 맞춘다.
  const activeNotices = useMemo(() => {
    const seen = new Set<string>();
    const combined: InboxNotice[] = [];
    for (const row of [...notices, ...unreadHistory]) {
      if (seen.has(row.key)) continue;
      seen.add(row.key);
      combined.push(row);
    }
    return combined.sort(compareHistoryNotice);
  }, [notices, unreadHistory]);

  const todoCount = entries.length + activeNotices.length;
  const followUpCount = followUps.length;
  const liveMachineCount = sources.filter((source) => source.live).length;

  // 사람이 고르기 전에는 처음 내용이 생긴 때의 탭에 머문다: 그 뒤 목록이 바뀌어도 보던 탭을 옮기지 않는다.
  const [picked, setView] = useState<View | null>(() =>
    normalizeView(initial?.view),
  );
  const first = useRef<View | null>(null);
  if (first.current === null && todoCount + followUpCount > 0) {
    first.current = todoCount > 0 ? "todo" : "follow-ups";
  }
  const view = picked ?? first.current ?? "todo";

  // Needs you 알림 섹션의 action 실행 중복 방지.
  const runningNoticeKeys = useRef(new Set<string>());
  const [runningNotices, setRunningNotices] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [noticeActionFailed, setNoticeActionFailed] = useState(false);

  async function openFollowUp(item: InboxFollowUp) {
    const opened = await openFollowUpSession(
      inbox.coreOf(item.machine),
      item,
      item.machine,
    ).catch(() => false);
    if (opened) onFollowUpOpened?.();
    return opened;
  }

  async function handleNoticeAction(
    row: InboxNotice,
    action: NonNullable<Notice["action"]>,
  ) {
    if (runningNoticeKeys.current.has(row.key)) return;
    runningNoticeKeys.current.add(row.key);
    setRunningNotices(new Set(runningNoticeKeys.current));
    setNoticeActionFailed(false);
    try {
      const started = await runNoticeAction(
        inbox.coreOf(row.machine),
        action,
        row.machine,
      );
      if (started) {
        await dismissInboxNotice(inbox, row);
        onFollowUpOpened?.();
      } else {
        setNoticeActionFailed(true);
      }
    } finally {
      runningNoticeKeys.current.delete(row.key);
      setRunningNotices(new Set(runningNoticeKeys.current));
    }
  }

  async function clearAllActiveNotices() {
    await Promise.all(
      activeNotices.map((notice) => dismissInboxNotice(inbox, notice)),
    );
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
    const cardView = cardOf(entry, namesOf(entry.machine));
    const core = inbox.coreOf(entry.machine);
    const props: DecideCardProps = {
      entry,
      view: cardView,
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
            view={cardView}
            core={core}
            onOpenSession={(session) => onOpenSession(session, entry.machine)}
          />
        );
      case "activation":
        return <ActivationCard key={entry.key} {...props} />;
      case "job_hold":
        return (
          <JobHoldCard
            key={entry.key}
            entry={entry}
            view={cardView}
            core={core}
          />
        );
      case "mail_hold":
        return (
          <MailHoldCard
            key={entry.key}
            entry={entry}
            view={cardView}
            core={core}
          />
        );
      case "job_approval":
        return (
          <JobApprovalCard
            key={entry.key}
            entry={entry}
            view={cardView}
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
        <div className={styles.panelHeadMain}>
          <h2 className={styles.panelTitle}>{t("waiting.label.panel")}</h2>
          {liveMachineCount > 1 ? (
            <span className={styles.scopeChip}>
              {t("waiting.label.panel-machines", { count: liveMachineCount })}
            </span>
          ) : null}
        </div>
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

      <div className={styles.tabsShell}>
        <Tabs value={view} onValueChange={(next) => setView(next as View)}>
          <div className={styles.tabBar}>
            <TabList>
              <Tab value="todo">
                {t("waiting.label.tab-todo")}
                <TabCount count={todoCount} accent />
              </Tab>
              <Tab value="follow-ups">
                {t("waiting.label.tab-follow-ups")}
                <TabCount count={followUpCount} />
              </Tab>
              <Tab value="history">
                {t("waiting.label.tab-history")}
                <TabCount count={historyUnread} />
              </Tab>
            </TabList>
          </div>

          <TabPanel value="todo">
            <div className={styles.tabScroll}>
              {todoCount === 0 && settled.rows.length === 0 ? (
                <div className={styles.emptyBox}>
                  <span className={styles.emptyIcon} aria-hidden="true">
                    <Icon
                      icon={inboxIcons.allCaughtUp}
                      pixels={iconPixels("large")}
                    />
                  </span>
                  <p className={styles.emptyTitle}>
                    {t("waiting.notice.empty")}
                  </p>
                  <p className={styles.emptyHint}>
                    {t("waiting.notice.empty-hint")}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={inboxIcons.history}
                    onClick={() => setView("history")}
                  >
                    {t("waiting.button.view-history")}
                  </Button>
                </div>
              ) : null}

              {GROUPS.map((group) => {
                const rows = entries.filter((entry) =>
                  (group.kinds as readonly string[]).includes(entry.kind),
                );
                if (rows.length === 0) return null;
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

              {activeNotices.length > 0 ? (
                <Group
                  title={t("waiting.label.group-notifications")}
                  count={activeNotices.length}
                  data-notifications=""
                  action={
                    activeNotices.length > 1 ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={actionIcons.confirm}
                        onClick={() => void clearAllActiveNotices()}
                      >
                        {t("waiting.button.clear-notifications")}
                      </Button>
                    ) : undefined
                  }
                >
                  {noticeActionFailed ? (
                    <p className={styles.errorRow} role="alert">
                      {t("waiting.notice.action-failed")}
                    </p>
                  ) : null}
                  {activeNotices.map((row) => (
                    <NoticeRow
                      key={row.key}
                      row={row}
                      machine={row.machine}
                      machineName={row.machineName}
                      onOpen={(app) => onOpenApp(app, row.machine)}
                      onDismiss={() => void dismissInboxNotice(inbox, row)}
                      onAction={(_one, action) =>
                        void handleNoticeAction(row, action)
                      }
                      busy={runningNotices.has(row.key)}
                    />
                  ))}
                </Group>
              ) : null}

              {settled.rows.length > 0 ? (
                <SettledList rows={settled.rows} />
              ) : null}
            </div>
          </TabPanel>

          <TabPanel value="follow-ups">
            <div className={styles.tabScroll}>
              {followUpCount === 0 ? (
                <div className={styles.emptyBox}>
                  <span className={styles.emptyIcon} aria-hidden="true">
                    <Icon
                      icon={inboxIcons.inbox}
                      pixels={iconPixels("large")}
                    />
                  </span>
                  <p className={styles.emptyTitle}>
                    {t("waiting.notice.empty-follow-ups")}
                  </p>
                </div>
              ) : (
                <div className={styles.group} data-follow-ups="">
                  <div className={styles.rows}>
                    {followUps.map((item) => (
                      <FollowUpCard
                        key={item.key}
                        item={item}
                        names={namesOf(item.machine)}
                        inbox={inbox}
                        onOpen={openFollowUp}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </TabPanel>

          <TabPanel value="history">
            <div className={styles.tabScroll}>
              <HistoryView
                cache={cache}
                onOpenApp={onOpenApp}
                onActionStarted={onFollowUpOpened}
              />
            </div>
          </TabPanel>
        </Tabs>
      </div>
    </section>
  );
}
