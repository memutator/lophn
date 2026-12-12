// History(영구 기록) React hook. 순수 모델·캐시·점진 읽기는 `history-model.ts`에 두고 여기서는 구독과 상태만 잇는다.
import { type DateRange, parseDay, resolveRange } from "@lophn/ui/input";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CoreSource } from "../connection.ts";
import { useEventClient } from "../events/hooks.tsx";
import { inboxKey } from "../events/waiting-store.ts";
import {
  drainHistoryPage,
  HISTORY_PAGE_SIZE,
  type HistoryCache,
  type HistoryFilter,
  type HistoryNotice,
  type HistorySource,
  historyCacheKey,
  historySourceKey,
  loadHistoryProgressively,
  mergeBuffered,
  REMOTE_HISTORY_TIMEOUT_MS,
  readHistoryPageWithTimeout,
  type SourceCursor,
  tagHistoryNotice,
} from "./history-model.ts";

export {
  type CachedHistoryPage,
  compareHistoryNotice,
  createHistoryCache,
  drainHistoryPage,
  type HistoryCache,
  type HistoryFilter,
  type HistoryNotice,
  type HistorySource,
  isRoutineHistoryNotice,
  loadHistoryProgressively,
  markNoticesRead,
  mergeBuffered,
  NO_FILTER,
  type ProgressiveHistoryUpdate,
  REMOTE_HISTORY_TIMEOUT_MS,
  type SourceCursor,
  TYPE_OPTIONS,
  type TypeFilter,
  tagHistoryNotice,
} from "./history-model.ts";

// 기간은 사람이 있는 곳의 달력 날짜라 그 지역 자정에서 다음 날 자정 앞까지(until 미포함)로 푼다.
function periodOf(range: DateRange | null): { since?: string; until?: string } {
  if (range === null) return {};
  const { from, to } = resolveRange(range, new Date());
  const start = parseDay(from);
  const end = parseDay(to);
  if (start === undefined || end === undefined) return {};
  return {
    since: start.toISOString(),
    until: new Date(
      end.getFullYear(),
      end.getMonth(),
      end.getDate() + 1,
    ).toISOString(),
  };
}

type InternalState =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | {
      readonly status: "ready";
      readonly generation: number;
      readonly rows: readonly HistoryNotice[];
      readonly cursors: readonly SourceCursor[];
      readonly hasMore: boolean;
      readonly loadingMore: boolean;
      readonly syncingMachines: readonly string[];
      readonly failedMachines: readonly string[];
    };

export type HistoryState =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | {
      readonly status: "ready";
      readonly rows: readonly HistoryNotice[];
      readonly hasMore: boolean;
      readonly loadingMore: boolean;
      /** 아직 첫 page 응답을 기다리는 다른 컴퓨터 이름. */
      readonly syncingMachines?: readonly string[];
      /** 응답에 실패했거나 시간이 초과된 다른 컴퓨터 이름. */
      readonly failedMachines?: readonly string[];
    };

export interface History {
  readonly state: HistoryState;
  readonly sources: readonly HistorySource[];
  coreOf(machine: string | null): CoreSource;
  readonly loadMore: () => void;
  readonly reload: () => void;
}

// desktop은 여러 컴퓨터의 sources와 캐시를 넘기고, 폰·gallery는 범위의 기계 하나를 쓴다.
export function useHistory(
  filter: HistoryFilter,
  explicitSources?: readonly HistorySource[],
  cache?: HistoryCache,
): History {
  const scopeClient = useEventClient();
  const fallbackSources = useMemo(
    (): readonly HistorySource[] => [
      {
        machine: null,
        name: undefined,
        core: scopeClient.core,
        client: scopeClient,
      },
    ],
    [scopeClient],
  );
  const sources = explicitSources ?? fallbackSources;
  const { app, project, type, query, range, unread } = filter;
  const filterKey = historyCacheKey(sources, {
    app,
    project,
    type,
    query,
    range,
    unread,
  });

  const [state, setState] = useState<InternalState>(() => {
    const hit = cache?.get(filterKey);
    if (hit !== undefined) {
      return {
        status: "ready",
        generation: 0,
        rows: hit.rows,
        cursors: hit.cursors,
        hasMore: hit.hasMore,
        loadingMore: false,
        syncingMachines: sources
          .filter(
            (source): source is HistorySource & { name: string } =>
              source.machine !== null && source.name !== undefined,
          )
          .map((source) => source.name),
        failedMachines: [],
      };
    }
    return { status: "loading" };
  });

  // reload는 명시적 다시 읽기(로딩 표시 포함), silentTick은 백그라운드 갱신(화면 유지).
  const [reloadTick, setReloadTick] = useState(0);
  const [silentTick, setSilentTick] = useState(0);
  const genRef = useRef(0);
  const lastReloadTick = useRef(0);
  const failedSourcesRef = useRef<Set<string>>(new Set());

  // watch ready를 기다리지 않고 mount·필터 변경 즉시 읽는다.
  useEffect(() => {
    const generation = ++genRef.current;
    const explicitReload = reloadTick !== lastReloadTick.current;
    lastReloadTick.current = reloadTick;
    const currentFilter: HistoryFilter = {
      app,
      project,
      type,
      query,
      range,
      unread,
    };
    const cached = explicitReload ? undefined : cache?.get(filterKey);
    const remoteNames = sources
      .filter(
        (source): source is HistorySource & { name: string } =>
          source.machine !== null && source.name !== undefined,
      )
      .map((source) => source.name);

    if (cached !== undefined) {
      setState({
        status: "ready",
        generation,
        rows: cached.rows,
        cursors: cached.cursors,
        hasMore: cached.hasMore,
        loadingMore: false,
        syncingMachines: remoteNames,
        failedMachines: [],
      });
    } else if (explicitReload) {
      setState({ status: "loading" });
    } else {
      setState((now) =>
        now.status === "failed" ? { status: "loading" } : now,
      );
    }

    return loadHistoryProgressively(
      sources,
      currentFilter,
      (update) => {
        if (genRef.current !== generation) return;
        failedSourcesRef.current = new Set(update.failedSourceKeys);
        if (update.status === "failed") {
          setState((now) =>
            now.status === "ready" && cached !== undefined
              ? {
                  ...now,
                  syncingMachines: [],
                  failedMachines: update.failedMachines,
                }
              : { status: "failed" },
          );
          return;
        }
        setState({
          status: "ready",
          generation,
          rows: update.rows,
          cursors: update.cursors,
          hasMore: update.hasMore,
          loadingMore: false,
          syncingMachines: update.syncingMachines,
          failedMachines: update.failedMachines,
        });
        if (update.done) {
          cache?.set(filterKey, {
            rows: update.rows,
            cursors: update.cursors,
            hasMore: update.hasMore,
          });
        }
      },
      { cached, resolvePeriod: periodOf },
    );
  }, [
    sources,
    app,
    project,
    type,
    query,
    range,
    unread,
    filterKey,
    reloadTick,
    silentTick,
    cache,
  ]);

  useEffect(() => {
    const disconnected = new Set<string>();
    const stops = sources.map((source) => {
      const sKey = historySourceKey(source.machine);
      return source.client.subscribe(
        { types: ["NoticePosted", "NoticeRead"] },
        (message) => {
          if (message.kind === "disconnected") {
            disconnected.add(sKey);
            return;
          }
          // 초기 mount의 ready는 무시한다(이미 즉시 읽었다). 끊겼다가 다시 붙었거나 직전 읽기에 실패한 기계가 ready될 때만 조용히 다시 읽는다.
          if (message.kind === "ready") {
            if (
              disconnected.delete(sKey) ||
              failedSourcesRef.current.has(sKey)
            ) {
              setSilentTick((n) => n + 1);
            }
            return;
          }
          const event = message.event;
          if (event.type === "NoticePosted") {
            if (event.payload.persistent) {
              cache?.clear();
              setSilentTick((n) => n + 1);
            }
          } else if (event.type === "NoticeRead") {
            const { id, read_at } = event.payload;
            const key = inboxKey(source.machine, id);
            cache?.patchRead(key, read_at);
            setState((now) =>
              now.status === "ready"
                ? {
                    ...now,
                    rows: now.rows.map((row) =>
                      row.key === key ? { ...row, read_at } : row,
                    ),
                    cursors: now.cursors.map((cursor) =>
                      cursor.machine === source.machine
                        ? {
                            ...cursor,
                            buffered: cursor.buffered.map((row) =>
                              row.key === key ? { ...row, read_at } : row,
                            ),
                          }
                        : cursor,
                    ),
                  }
                : now,
            );
          }
        },
      );
    });
    return () => stops.forEach((stop) => stop());
  }, [sources, cache]);

  const loadMore = useCallback(() => {
    if (state.status !== "ready" || !state.hasMore || state.loadingMore) return;
    const { generation, cursors } = state;
    const toFetch = cursors.filter(
      (cursor) =>
        cursor.buffered.length < HISTORY_PAGE_SIZE && cursor.next !== null,
    );
    if (toFetch.length === 0) {
      // 남은 줄이 모두 대기 줄에 있어 추가 읽기 없이 바로 꺼낸다.
      setState((now) => {
        if (now.status !== "ready" || now.generation !== generation) return now;
        const drained = drainHistoryPage(
          now.cursors,
          new Set(now.rows.map((row) => row.key)),
          HISTORY_PAGE_SIZE,
        );
        return {
          ...now,
          rows: [...now.rows, ...drained.emitted],
          cursors: drained.cursors,
          hasMore: drained.hasMore,
          loadingMore: false,
        };
      });
      return;
    }

    setState((now) =>
      now.status === "ready" && now.generation === generation
        ? { ...now, loadingMore: true }
        : now,
    );

    const currentFilter: HistoryFilter = {
      app,
      project,
      type,
      query,
      range,
      unread,
    };
    const sourceMap = new Map(sources.map((s) => [s.machine, s]));
    void Promise.all(
      toFetch.map(async (cursor) => {
        const source = sourceMap.get(cursor.machine);
        if (source === undefined || cursor.next === null) {
          return { machine: cursor.machine, source, page: null };
        }
        return {
          machine: cursor.machine,
          source,
          page: await readHistoryPageWithTimeout(
            source,
            currentFilter,
            cursor.next,
            REMOTE_HISTORY_TIMEOUT_MS,
            periodOf,
          ),
        };
      }),
    ).then((fetched) => {
      const byMachine = new Map(fetched.map((entry) => [entry.machine, entry]));
      setState((now) => {
        // 그 사이 거르기가 바뀌어 첫 page로 돌아갔으면 이어 붙이지 않는다.
        if (now.status !== "ready" || now.generation !== generation) return now;
        let blockedEmpty = false;
        const refilled: SourceCursor[] = now.cursors.map((cursor) => {
          const entry = byMachine.get(cursor.machine);
          if (entry === undefined) return cursor;
          if (entry.page === null || entry.source === undefined) {
            if (cursor.buffered.length === 0 && cursor.next !== null) {
              blockedEmpty = true;
            }
            return cursor;
          }
          const incoming = entry.page.notices.map((notice) =>
            tagHistoryNotice(entry.source!, notice),
          );
          return {
            ...cursor,
            buffered: mergeBuffered(cursor.buffered, incoming),
            next: entry.page.next,
          };
        });
        if (blockedEmpty) {
          // 비어 있던 기계의 다음 page를 못 읽었으면 순서가 뒤집히지 않게 다시 누를 수 있게만 풀어 둔다.
          return { ...now, cursors: refilled, loadingMore: false };
        }
        const drained = drainHistoryPage(
          refilled,
          new Set(now.rows.map((row) => row.key)),
          HISTORY_PAGE_SIZE,
        );
        return {
          ...now,
          rows: [...now.rows, ...drained.emitted],
          cursors: drained.cursors,
          hasMore: drained.hasMore,
          loadingMore: false,
        };
      });
    });
  }, [sources, app, project, type, query, range, unread, state]);

  const coreOf = useCallback(
    (machine: string | null): CoreSource =>
      (sources.find((source) => source.machine === machine) ?? sources[0]!)
        .core,
    [sources],
  );

  const reload = useCallback(() => {
    cache?.clear();
    setReloadTick((n) => n + 1);
  }, [cache]);

  const publicState: HistoryState =
    state.status === "ready"
      ? {
          status: "ready",
          rows: state.rows,
          hasMore: state.hasMore,
          loadingMore: state.loadingMore,
          syncingMachines: state.syncingMachines,
          failedMachines: state.failedMachines,
        }
      : state;

  return { state: publicState, sources, coreOf, loadMore, reload };
}
