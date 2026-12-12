// History 탭: 이 컴퓨터와 연결된 다른 컴퓨터의 영구 기록(release 결과, 앱이 남긴 알림 등)을 날짜별 타임라인으로 합쳐 보이고
// 빠른 보기(전체·중요·안 읽음), 검색, 기간·앱·종류로 거른다. 정본은 기계마다의 core `notices.list`다.

import { type MessageKey, t } from "@lophn/i18n";
import { ErrorState, Skeleton } from "@lophn/ui/feedback";
import {
  DateRangeFilter,
  FilterBar,
  SegmentedControl,
  SelectFilter,
  type SelectFilterOption,
} from "@lophn/ui/input";
import { Button, Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Notice } from "../../../../../protocol/apps/notice.ts";
import { AppTabIcon } from "../../../app-frame/app-icon.tsx";
import { actionIcons, commonIcons, inboxIcons } from "../../../icons/mod.ts";
import { useMachinesView } from "../../machines/context.tsx";
import { type MachineRef, useMachineHub } from "../../machines/scope.tsx";
import { useEventClient } from "../events/hooks.tsx";
import { dismissNotice } from "./decide.ts";
import {
  type HistoryCache,
  type HistoryFilter,
  type HistorySource,
  isRoutineHistoryNotice,
  markNoticesRead,
  NO_FILTER,
  TYPE_OPTIONS,
  type TypeFilter,
  useHistory,
} from "./history.ts";
import {
  type CoalescedHistoryNotice,
  coalesceHistoryNotices,
} from "./inbox.ts";
import { useInboxNamesOf } from "./names.ts";
import { runNoticeAction } from "./notice-action.ts";
import { KIND_LABEL } from "./notice-kinds.ts";
import { NoticeRow } from "./notice-row.tsx";
import styles from "./waiting.module.css";

const MARK_READ_BATCH = 200;

type HistoryScope = "all" | "important" | "unread";
type DayBucket = "today" | "yesterday" | "earlier";

const DAY_LABEL: Record<DayBucket, MessageKey> = {
  today: "waiting.label.history-group-today",
  yesterday: "waiting.label.history-group-yesterday",
  earlier: "waiting.label.history-group-earlier",
};

function dayBucketOf(iso: string, now: Date): DayBucket {
  const day = new Date(iso);
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  );
  if (day >= startOfToday) return "today";
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  return day >= startOfYesterday ? "yesterday" : "earlier";
}

function typeLabel(type: Exclude<TypeFilter, "all">): string {
  if (type === "app") return t("waiting.label.type-app");
  if (type === "program") return t("waiting.label.type-program");
  return t(KIND_LABEL[type]);
}

function countLabels(
  entries: Iterable<{ readonly label: string }>,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { label } of entries) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
}

function optionLabel(
  label: string,
  machineName: string | undefined,
  counts: ReadonlyMap<string, number>,
): string {
  return (counts.get(label) ?? 0) > 1 && machineName !== undefined
    ? `${label} (${machineName})`
    : label;
}

// hub가 있으면 이 컴퓨터와 연결된 다른 컴퓨터 모두, 없으면(gallery의 단독 화면) 범위의 기계 하나다.
function useHistorySources(): readonly HistorySource[] {
  const hub = useMachineHub();
  const view = useMachinesView();
  const scopeClient = useEventClient();
  const seen = new Set<string>(
    view?.thisComputer == null ? [] : [view.thisComputer.id],
  );
  const connected: [string, string][] = [];
  for (const one of view?.machines ?? []) {
    if (one.status !== "connected" || seen.has(one.id)) continue;
    seen.add(one.id);
    connected.push([one.id, one.name]);
  }
  const connectedKey = JSON.stringify(connected);
  return useMemo((): readonly HistorySource[] => {
    if (hub === null) {
      return [
        {
          machine: null,
          name: undefined,
          core: scopeClient.core,
          client: scopeClient,
        },
      ];
    }
    const here = hub.get(null);
    const others = (JSON.parse(connectedKey) as [string, string][]).map(
      ([machine, name]): HistorySource => {
        const data = hub.get(machine);
        return { machine, name, core: data.core, client: data.events };
      },
    );
    return [
      { machine: null, name: undefined, core: here.core, client: here.events },
      ...others,
    ];
  }, [hub, connectedKey, scopeClient]);
}

function HistorySkeleton() {
  return (
    <div className={styles.group} aria-busy="true">
      <div className={styles.rows}>
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className={styles.skeletonRow}>
            <Skeleton shape="icon" />
            <div className={styles.skeletonLines}>
              <Skeleton shape="line" lines={2} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HistoryView({
  cache,
  onOpenApp,
  onActionStarted,
}: {
  cache?: HistoryCache;
  onOpenApp: (app: string, machine: string | null) => void;
  onActionStarted?: () => void;
}) {
  const view = useMachinesView();
  const namesOf = useInboxNamesOf();
  const desktopSources = useHistorySources();
  const [scope, setScope] = useState<HistoryScope>("all");
  const [filter, setFilter] = useState<HistoryFilter>(NO_FILTER);
  // action을 시작한 줄(row.key). 대화가 열릴 때까지 그 줄의 단추를 막는다.
  const runningKeys = useRef(new Set<string>());
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  // 글자마다 읽지 않게 멈춘 뒤 거른다.
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const timer = setTimeout(
      () => setFilter((now) => ({ ...now, query: typed })),
      200,
    );
    return () => clearTimeout(timer);
  }, [typed]);

  const effectiveFilter = useMemo<HistoryFilter>(
    () => ({
      ...filter,
      unread: scope === "unread" ? true : undefined,
    }),
    [filter, scope],
  );

  const { state, sources, coreOf, loadMore, reload } = useHistory(
    effectiveFilter,
    desktopSources,
    cache,
  );
  const rawRows = state.status === "ready" ? state.rows : [];
  const selfName = view?.thisComputer?.name;
  const coalescedRows = useMemo(
    () => coalesceHistoryNotices(rawRows, selfName),
    [rawRows, selfName],
  );
  const rows = useMemo(
    () =>
      scope === "important"
        ? coalescedRows.filter((row) => !isRoutineHistoryNotice(row))
        : coalescedRows,
    [coalescedRows, scope],
  );
  const [failed, setFailed] = useState(false);

  // 모든 연결된 기계의 이름 목록에서 필터 선택지를 모은다. 보관한 앱의 기록도 있으니 앱 이름은 읽은 줄에서도 모은다.
  const apps = new Map<
    string,
    { label: string; machine: MachineRef; machineName: string | undefined }
  >();
  const projects = new Map<
    string,
    { label: string; machineName: string | undefined }
  >();
  const hasProjectRow = coalescedRows.some((row) => row.project !== null);
  for (const source of sources) {
    const names = namesOf(source.machine);
    for (const [id, label] of names.apps) {
      if (!apps.has(id)) {
        apps.set(id, {
          label,
          machine: source.machine,
          machineName: source.name,
        });
      }
    }
    if (hasProjectRow || filter.project !== null) {
      for (const [id, label] of names.projects) {
        if (!projects.has(id)) {
          projects.set(id, { label, machineName: source.name });
        }
      }
    }
  }
  for (const row of coalescedRows) {
    if (row.app !== null && row.app_name !== null && !apps.has(row.app)) {
      apps.set(row.app, {
        label: row.app_name,
        machine: row.machine,
        machineName: row.machineName,
      });
    }
  }

  const appCounts = countLabels(apps.values());
  const projectCounts = countLabels(projects.values());
  const appOptions: SelectFilterOption[] = [...apps].map(([value, entry]) => ({
    value,
    label: optionLabel(entry.label, entry.machineName, appCounts),
    icon: <AppTabIcon app={value} machine={entry.machine} />,
  }));
  const projectOptions: SelectFilterOption[] = [...projects].map(
    ([value, entry]) => ({
      value,
      label: optionLabel(entry.label, entry.machineName, projectCounts),
    }),
  );
  const typeOptions: SelectFilterOption[] = TYPE_OPTIONS.map((value) => ({
    value,
    label: typeLabel(value),
  }));

  const unread = rows.filter((row) => row.read_at === null);
  const dirty =
    scope !== "all" ||
    filter.app !== null ||
    filter.project !== null ||
    filter.type !== "all" ||
    filter.range !== null ||
    typed !== "";

  const now = new Date();
  const grouped = useMemo(() => {
    const buckets: { bucket: DayBucket; items: CoalescedHistoryNotice[] }[] =
      [];
    for (const row of rows) {
      const bucket = dayBucketOf(row.created_at, now);
      const last = buckets.at(-1);
      if (last !== undefined && last.bucket === bucket) {
        last.items.push(row);
      } else {
        buckets.push({ bucket, items: [row] });
      }
    }
    return buckets;
  }, [rows]);

  const syncingMachines =
    state.status === "ready" ? (state.syncingMachines ?? []) : [];
  const failedMachines =
    state.status === "ready" ? (state.failedMachines ?? []) : [];

  async function dismissRow(row: CoalescedHistoryNotice) {
    const unreadTargets = row.targets.filter(
      (target) => target.read_at === null,
    );
    const targets = unreadTargets.length > 0 ? unreadTargets : row.targets;
    await Promise.all(
      targets.map((target) => dismissNotice(coreOf(target.machine), target.id)),
    );
  }

  async function runAction(
    row: CoalescedHistoryNotice,
    action: NonNullable<Notice["action"]>,
  ) {
    if (runningKeys.current.has(row.key)) return;
    runningKeys.current.add(row.key);
    setRunning(new Set(runningKeys.current));
    try {
      const started = await runNoticeAction(
        coreOf(row.machine),
        action,
        row.machine,
      );
      if (started) {
        const byMachine = new Map<MachineRef, string[]>();
        for (const target of row.targets) {
          if (target.read_at !== null) continue;
          const ids = byMachine.get(target.machine) ?? [];
          ids.push(target.id);
          byMachine.set(target.machine, ids);
        }
        await Promise.all(
          [...byMachine].map(([machine, ids]) =>
            markNoticesRead(coreOf(machine), ids),
          ),
        );
        onActionStarted?.();
      }
      setFailed(!started);
    } finally {
      runningKeys.current.delete(row.key);
      setRunning(new Set(runningKeys.current));
    }
  }

  async function markAllRead() {
    const byMachine = new Map<MachineRef, string[]>();
    for (const row of unread) {
      for (const target of row.targets) {
        if (target.read_at !== null) continue;
        const ids = byMachine.get(target.machine) ?? [];
        ids.push(target.id);
        byMachine.set(target.machine, ids);
      }
    }
    await Promise.all(
      [...byMachine].map(async ([machine, ids]) => {
        const targetCore = coreOf(machine);
        for (let i = 0; i < ids.length; i += MARK_READ_BATCH) {
          await markNoticesRead(targetCore, ids.slice(i, i + MARK_READ_BATCH));
        }
      }),
    );
  }

  return (
    <div className={styles.historyRoot} data-history="">
      <div className={styles.historyControls}>
        <div className={styles.historyToolbar}>
          <div className={styles.searchWrap} data-filter="search">
            <span className={styles.searchIcon} aria-hidden="true">
              <Icon icon={commonIcons.search} pixels={iconPixels("small")} />
            </span>
            <input
              type="search"
              className={styles.searchInput}
              value={typed}
              placeholder={t("common.label.search")}
              aria-label={t("common.label.search")}
              onChange={(event) => setTyped(event.currentTarget.value)}
            />
          </div>
          <SegmentedControl
            size="sm"
            label={t("waiting.label.history-scope")}
            value={scope}
            onValueChange={(next) => setScope(next as HistoryScope)}
            options={[
              { value: "all", label: t("waiting.label.history-scope-all") },
              {
                value: "important",
                label: t("waiting.label.history-scope-important"),
              },
              {
                value: "unread",
                label: t("waiting.label.history-scope-unread"),
              },
            ]}
          />
        </div>

        <div className={styles.historyFilterRow}>
          <div className={styles.historyFiltersLeft}>
            <FilterBar
              dirty={dirty}
              onReset={() => {
                setTyped("");
                setScope("all");
                setFilter(NO_FILTER);
              }}
            >
              <DateRangeFilter
                value={filter.range}
                now={now}
                onChange={(range) => setFilter((prev) => ({ ...prev, range }))}
              />
              <SelectFilter
                allLabel={t("waiting.label.filter-all-apps")}
                options={appOptions}
                value={filter.app}
                onChange={(app) => setFilter((prev) => ({ ...prev, app }))}
              />
              {projectOptions.length === 0 ? null : (
                <SelectFilter
                  allLabel={t("waiting.label.filter-all-projects")}
                  options={projectOptions}
                  value={filter.project}
                  onChange={(project) =>
                    setFilter((prev) => ({ ...prev, project }))
                  }
                />
              )}
              <SelectFilter
                allLabel={t("waiting.label.type-all")}
                options={typeOptions}
                value={filter.type === "all" ? null : filter.type}
                onChange={(type) =>
                  setFilter((prev) => ({
                    ...prev,
                    type: (type ?? "all") as TypeFilter,
                  }))
                }
              />
            </FilterBar>
          </div>
          {unread.length > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              icon={actionIcons.confirm}
              data-mark-all-read=""
              onClick={() => void markAllRead()}
            >
              {t("waiting.button.mark-all-read")}
            </Button>
          ) : null}
        </div>

        {syncingMachines.length > 0 || failedMachines.length > 0 ? (
          <div className={styles.syncStrip} role="status">
            {syncingMachines.length > 0 ? (
              <span className={styles.syncStatus}>
                <span className={styles.syncDot} aria-hidden="true" />
                {t("waiting.notice.history-syncing", {
                  machines: syncingMachines.join(", "),
                })}
              </span>
            ) : null}
            {failedMachines.length > 0 ? (
              <span className={styles.syncFailed}>
                <span>
                  {t("waiting.notice.history-partial-failed", {
                    machines: failedMachines.join(", "),
                  })}
                </span>
                <Button size="sm" variant="ghost" onClick={reload}>
                  {t("common.button.retry")}
                </Button>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {failed ? (
        <p className={styles.errorRow} role="alert">
          {t("waiting.notice.action-failed")}
        </p>
      ) : null}

      {state.status === "failed" ? (
        <div className={styles.group}>
          <ErrorState
            target={t("waiting.label.history-target")}
            onRetry={reload}
          />
        </div>
      ) : null}

      {state.status === "loading" ? <HistorySkeleton /> : null}

      {state.status === "ready" && rows.length === 0 ? (
        <div className={styles.emptyBox} data-history-empty="">
          <span className={styles.emptyIcon} aria-hidden="true">
            <Icon icon={inboxIcons.history} pixels={iconPixels("large")} />
          </span>
          <p className={styles.emptyTitle}>
            {t(
              dirty
                ? "waiting.notice.history-empty-filtered"
                : "waiting.notice.history-empty",
            )}
          </p>
        </div>
      ) : null}

      {grouped.map(({ bucket, items }) => (
        <section
          key={bucket}
          className={styles.group}
          aria-label={t(DAY_LABEL[bucket])}
        >
          <div className={styles.groupBar}>
            <h3 className={styles.groupHead}>
              <span>{t(DAY_LABEL[bucket])}</span>
              <span className={styles.countPill}>{items.length}</span>
            </h3>
          </div>
          <div className={styles.rows}>
            {items.map((row) => (
              <NoticeRow
                key={row.key}
                row={row}
                machine={row.machine}
                machineName={row.machineName}
                onOpen={(app) => onOpenApp(app, row.machine)}
                onDismiss={() => void dismissRow(row)}
                onAction={(_one, action) => void runAction(row, action)}
                busy={running.has(row.key)}
              />
            ))}
          </div>
        </section>
      ))}

      {state.status === "ready" && state.hasMore ? (
        <div className={styles.more}>
          <Button
            size="sm"
            variant="secondary"
            icon={actionIcons.moveDown}
            disabled={state.loadingMore}
            data-history-more=""
            onClick={loadMore}
          >
            {t("waiting.button.history-more")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
