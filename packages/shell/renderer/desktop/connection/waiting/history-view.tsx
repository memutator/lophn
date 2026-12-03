// History 탭: 이 컴퓨터와 연결된 다른 컴퓨터의 영구 기록(release 결과, 앱이 남긴 알림 등)을 최근 것부터 합쳐 보이고
// 앱·project·종류로 거르고 글로 찾는다. 지워도 읽음으로만 바뀌어 남는다. 정본은 기계마다의 core `notices.list`다.

import { t } from "@lophn/i18n";
import { ErrorState } from "@lophn/ui/feedback";
import {
  DateRangeFilter,
  FilterBar,
  SearchFilter,
  SelectFilter,
  type SelectFilterOption,
} from "@lophn/ui/input";
import { Button } from "@lophn/ui/primitives";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Notice } from "../../../../../protocol/apps/notice.ts";
import { AppTabIcon } from "../../../app-frame/app-icon.tsx";
import { actionIcons } from "../../../icons/mod.ts";
import { useMachinesView } from "../../machines/context.tsx";
import { type MachineRef, useMachineHub } from "../../machines/scope.tsx";
import { useEventClient } from "../events/hooks.tsx";
import { dismissNotice } from "./decide.ts";
import {
  type HistoryFilter,
  type HistorySource,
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

export function HistoryView({
  onOpenApp,
}: {
  onOpenApp: (app: string, machine: string | null) => void;
}) {
  const view = useMachinesView();
  const namesOf = useInboxNamesOf();
  const desktopSources = useHistorySources();
  const [filter, setFilter] = useState<HistoryFilter>(NO_FILTER);
  // action을 시작한 줄(row.key). 대화가 열릴 때까지 그 줄의 단추를 막는다: 다른 기계에서는 여는 데 몇 초 걸리고,
  // 그동안 다시 누르면 누를 때마다 새 대화가 열렸다. 같은 틀에서 두 번 눌러도 막도록 ref로 판정한다.
  const runningKeys = useRef(new Set<string>());
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  // 글자마다 읽지 않게 멈춘 뒤 거른다.
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const timer = setTimeout(
      () => setFilter((now) => ({ ...now, query: typed })),
      250,
    );
    return () => clearTimeout(timer);
  }, [typed]);
  const { state, sources, coreOf, loadMore, reload } = useHistory(
    filter,
    desktopSources,
  );
  const rawRows = state.status === "ready" ? state.rows : [];
  const selfName = view?.thisComputer?.name;
  const rows = useMemo(
    () => coalesceHistoryNotices(rawRows, selfName),
    [rawRows, selfName],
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
    for (const [id, label] of names.projects) {
      if (!projects.has(id)) {
        projects.set(id, { label, machineName: source.name });
      }
    }
  }
  for (const row of rows) {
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
    filter.app !== null ||
    filter.project !== null ||
    filter.type !== "all" ||
    filter.range !== null ||
    typed !== "";
  const filtered = dirty;

  async function dismissRow(row: CoalescedHistoryNotice) {
    const unreadTargets = row.targets.filter((t) => t.read_at === null);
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
    <div data-history="">
      <div className={styles.filters}>
        <SearchFilter value={typed} onChange={setTyped} />
        <FilterBar
          dirty={dirty}
          onReset={() => {
            setTyped("");
            setFilter(NO_FILTER);
          }}
        >
          <DateRangeFilter
            value={filter.range}
            now={new Date()}
            onChange={(range) => setFilter((now) => ({ ...now, range }))}
          />
          <SelectFilter
            allLabel={t("waiting.label.filter-all-apps")}
            options={appOptions}
            value={filter.app}
            onChange={(app) => setFilter((now) => ({ ...now, app }))}
          />
          {projectOptions.length === 0 ? null : (
            <SelectFilter
              allLabel={t("waiting.label.filter-all-projects")}
              options={projectOptions}
              value={filter.project}
              onChange={(project) => setFilter((now) => ({ ...now, project }))}
            />
          )}
          <SelectFilter
            allLabel={t("waiting.label.type-all")}
            options={typeOptions}
            value={filter.type === "all" ? null : filter.type}
            onChange={(type) =>
              setFilter((now) => ({
                ...now,
                type: (type ?? "all") as TypeFilter,
              }))
            }
          />
        </FilterBar>
        <div className={styles.filterActions}>
          <Button
            size="sm"
            icon={actionIcons.confirm}
            disabled={unread.length === 0}
            data-mark-all-read=""
            onClick={() => void markAllRead()}
          >
            {t("waiting.button.mark-all-read")}
          </Button>
        </div>
      </div>
      {failed ? (
        <p className={styles.error}>{t("waiting.notice.action-failed")}</p>
      ) : null}
      {state.status === "failed" ? (
        <ErrorState
          target={t("waiting.label.history-target")}
          onRetry={reload}
        />
      ) : null}
      {state.status === "loading" ? (
        <p className={styles.empty}>{t("waiting.notice.history-loading")}</p>
      ) : null}
      {state.status === "ready" && rows.length === 0 ? (
        <p className={styles.empty} data-history-empty="">
          {t(
            filtered
              ? "waiting.notice.history-empty-filtered"
              : "waiting.notice.history-empty",
          )}
        </p>
      ) : null}
      {rows.length === 0 ? null : (
        <div className={styles.rows}>
          {rows.map((row) => (
            <NoticeRow
              key={row.key}
              row={row}
              machineName={row.machineName}
              onOpen={(app) => onOpenApp(app, row.machine)}
              onDismiss={() => void dismissRow(row)}
              onAction={(_one, action) => void runAction(row, action)}
              busy={running.has(row.key)}
            />
          ))}
        </div>
      )}
      {state.status === "ready" && state.hasMore ? (
        <div className={styles.more}>
          <Button
            size="sm"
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
