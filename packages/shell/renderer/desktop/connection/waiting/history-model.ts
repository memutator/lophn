// History(영구 기록) 순수 모델·캐시·점진 읽기. React hook(`history.ts`)과 분리해 Node 단위 test에서 직접 부른다.
import type { DateRange } from "@lophn/ui/input";
import {
  type Notice,
  type NoticeKind,
  noticeMarkRead,
  noticesList,
  PROGRAM_NOTICE_KINDS,
} from "../../../../../protocol/apps/notice.ts";
import { commandCall } from "../../../command-call.ts";
import { newId } from "../../../prefixed-id.ts";
import type { CoreSource } from "../connection.ts";
import type { EventClient } from "../events/client.ts";
import { inboxKey } from "../events/waiting-store.ts";

export const HISTORY_PAGE_SIZE = 40;
/** 응답이 느리거나 끊어지기 직전인 원격 기계가 History 전체를 붙잡지 않도록 두는 상한. */
export const REMOTE_HISTORY_TIMEOUT_MS = 8_000;
const CACHE_MAX = 16;

/** 일상 자동 시스템 공지(이미 읽음 상태로 쌓이는 종류). */
const ROUTINE_KINDS: ReadonlySet<NoticeKind> = new Set([
  "lophn_updated",
  "release_activated",
  "app_data_migrated",
]);

/** 이미 읽은 일상 시스템 공지인지. 안 읽은 알림이나 실패·업데이트 필요 등은 중요 항목으로 본다. */
export function isRoutineHistoryNotice(
  notice: Pick<Notice, "kind" | "read_at">,
): boolean {
  return notice.read_at !== null && ROUTINE_KINDS.has(notice.kind);
}

/** 종류 거르기. all은 거르지 않고, app·program은 출처, 나머지는 program 종류 하나다. core `kind`가 하나만 받아 묶음은 출처까지다. */
export type TypeFilter = "all" | "app" | "program" | NoticeKind;

export interface HistoryFilter {
  readonly app: string | null;
  readonly project: string | null;
  readonly type: TypeFilter;
  readonly query: string;
  // null은 기간을 거르지 않는다.
  readonly range: DateRange | null;
  /** true면 안 읽은 줄만 거른다. */
  readonly unread?: boolean;
}

export const NO_FILTER: HistoryFilter = {
  app: null,
  project: null,
  type: "all",
  query: "",
  range: null,
};

/** 거르기 선택지 순서(전체 말고). 사람이 찾는 것(release)을 앞에 둔다. */
export const TYPE_OPTIONS: readonly Exclude<TypeFilter, "all">[] = [
  "app",
  "program",
  ...PROGRAM_NOTICE_KINDS,
];

export interface HistorySource {
  readonly machine: string | null;
  readonly name: string | undefined;
  readonly core: CoreSource;
  readonly client: EventClient;
}

export type HistoryNotice = Notice & {
  readonly machine: string | null;
  readonly key: string;
  readonly machineName: string | undefined;
};

export interface SourceCursor {
  readonly machine: string | null;
  readonly name: string | undefined;
  readonly buffered: readonly HistoryNotice[];
  /** null이면 이 기계는 끝까지 읽었다. */
  readonly next: string | null;
}

export interface CachedHistoryPage {
  readonly rows: readonly HistoryNotice[];
  readonly cursors: readonly SourceCursor[];
  readonly hasMore: boolean;
}

/** 탭 전환·popover 닫힘 뒤에도 즉시 이전 목록을 보이고 백그라운드에서 갱신하기 위한 인스턴스 캐시. */
export interface HistoryCache {
  get(key: string): CachedHistoryPage | undefined;
  set(key: string, entry: CachedHistoryPage): void;
  patchRead(noticeKey: string, readAt: string): void;
  clear(): void;
}

export function createHistoryCache(): HistoryCache {
  const entries = new Map<string, CachedHistoryPage>();
  return {
    get(key) {
      const hit = entries.get(key);
      if (hit !== undefined) {
        entries.delete(key);
        entries.set(key, hit);
      }
      return hit;
    },
    set(key, entry) {
      entries.delete(key);
      entries.set(key, entry);
      if (entries.size > CACHE_MAX) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
    },
    patchRead(noticeKey, readAt) {
      for (const [key, entry] of entries) {
        let changed = false;
        const rows = entry.rows.map((row) => {
          if (row.key !== noticeKey || row.read_at === readAt) return row;
          changed = true;
          return { ...row, read_at: readAt };
        });
        const cursors = entry.cursors.map((cursor) => {
          let cursorChanged = false;
          const buffered = cursor.buffered.map((row) => {
            if (row.key !== noticeKey || row.read_at === readAt) return row;
            cursorChanged = true;
            return { ...row, read_at: readAt };
          });
          if (!cursorChanged) return cursor;
          changed = true;
          return { ...cursor, buffered };
        });
        if (changed) entries.set(key, { ...entry, rows, cursors });
      }
    },
    clear() {
      entries.clear();
    },
  };
}

export type PeriodResolver = (range: DateRange | null) => {
  since?: string;
  until?: string;
};

const NO_PERIOD: PeriodResolver = () => ({});

function inputOf(
  filter: HistoryFilter,
  cursor: string | null,
  resolvePeriod: PeriodResolver,
) {
  return {
    persistent: true,
    ...(filter.app === null ? {} : { app: filter.app }),
    ...(filter.project === null ? {} : { project: filter.project }),
    ...(filter.type === "app" || filter.type === "program"
      ? { source: filter.type }
      : filter.type === "all"
        ? {}
        : { kind: filter.type }),
    ...(filter.unread === true ? { unread: true } : {}),
    ...(filter.query.trim() === "" ? {} : { query: filter.query.trim() }),
    ...resolvePeriod(filter.range),
    ...(cursor === null ? {} : { cursor }),
    limit: HISTORY_PAGE_SIZE,
  };
}

export type HistoryPageResult = { notices: Notice[]; next: string | null };

async function readPage(
  core: CoreSource,
  filter: HistoryFilter,
  cursor: string | null,
  resolvePeriod: PeriodResolver,
): Promise<HistoryPageResult | null> {
  const reply = await core
    .call({
      kind: "read",
      resource: noticesList.resource,
      method: noticesList.method,
      body: inputOf(filter, cursor, resolvePeriod),
    })
    .catch(() => null);
  if (!reply?.ok) return null;
  const parsed = noticesList.output.safeParse(reply.value);
  return parsed.success
    ? { notices: parsed.data.notices, next: parsed.data.next_cursor }
    : null;
}

export function readHistoryPageWithTimeout(
  source: Pick<HistorySource, "machine" | "core">,
  filter: HistoryFilter,
  cursor: string | null,
  remoteTimeoutMs: number,
  resolvePeriod: PeriodResolver = NO_PERIOD,
): Promise<HistoryPageResult | null> {
  const request = readPage(source.core, filter, cursor, resolvePeriod);
  if (source.machine === null || remoteTimeoutMs <= 0) return request;
  return new Promise<HistoryPageResult | null>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, remoteTimeoutMs);
    void request.then((result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    });
  });
}

/** 줄 여럿을 읽음으로 바꾼다. 줄은 NoticeRead가 고친다. */
export async function markNoticesRead(
  core: CoreSource,
  ids: readonly string[],
): Promise<boolean> {
  if (ids.length === 0) return true;
  const reply = await core
    .call(
      commandCall(noticeMarkRead, {
        input: { ids: [...ids] },
        compare: {},
        key: newId("nmr"),
      }),
    )
    .catch(() => null);
  return reply?.ok === true;
}

/** 최근 것이 먼저다(`created_at desc, id desc`). 같은 값이면 기계 키로 순서를 고정한다. */
export function compareHistoryNotice(
  a: HistoryNotice,
  b: HistoryNotice,
): number {
  const ta = Date.parse(a.created_at);
  const tb = Date.parse(b.created_at);
  if (!Number.isNaN(ta) && !Number.isNaN(tb) && tb !== ta) return tb - ta;
  if (a.created_at !== b.created_at) {
    return b.created_at > a.created_at ? 1 : -1;
  }
  if (a.id !== b.id) return b.id > a.id ? 1 : -1;
  const ma = a.machine ?? "";
  const mb = b.machine ?? "";
  return ma < mb ? -1 : ma > mb ? 1 : 0;
}

export function tagHistoryNotice(
  source: Pick<HistorySource, "machine" | "name">,
  notice: Notice,
): HistoryNotice {
  return {
    ...notice,
    machine: source.machine,
    key: inboxKey(source.machine, notice.id),
    machineName: source.name,
  };
}

/** 한 기계의 대기 줄에 다음 page를 겹치지 않게 이어 붙이고 최근 순을 맞춘다. */
export function mergeBuffered(
  existing: readonly HistoryNotice[],
  incoming: readonly HistoryNotice[],
): HistoryNotice[] {
  const seen = new Set(existing.map((row) => row.key));
  const merged = [...existing];
  for (const row of incoming) {
    if (!seen.has(row.key)) {
      seen.add(row.key);
      merged.push(row);
    }
  }
  return merged.sort(compareHistoryNotice);
}

/**
 * 기계별 대기 줄에서 최대 `limit`건을 시각순으로 뽑는다. 더 읽을 page(`next !== null`)가 남은 기계의 대기 줄이 바닥나면
 * 거기서 멈춰, 아직 안 읽은 그 기계의 새 줄보다 다른 기계의 옛 줄이 먼저 나오지 않게 한다.
 */
export function drainHistoryPage(
  cursors: readonly SourceCursor[],
  existingKeys: ReadonlySet<string>,
  limit = HISTORY_PAGE_SIZE,
): {
  readonly emitted: HistoryNotice[];
  readonly cursors: SourceCursor[];
  readonly hasMore: boolean;
} {
  const queues = cursors.map((cursor) => ({
    ...cursor,
    buffered: [...cursor.buffered],
  }));
  const seen = new Set(existingKeys);
  const emitted: HistoryNotice[] = [];

  while (emitted.length < limit) {
    let best = -1;
    for (let i = 0; i < queues.length; i++) {
      const head = queues[i]!.buffered[0];
      if (head === undefined) continue;
      if (
        best === -1 ||
        compareHistoryNotice(head, queues[best]!.buffered[0]!) < 0
      ) {
        best = i;
      }
    }
    if (best === -1) break;
    const picked = queues[best]!.buffered.shift()!;
    if (!seen.has(picked.key)) {
      seen.add(picked.key);
      emitted.push(picked);
    }
    if (queues[best]!.buffered.length === 0 && queues[best]!.next !== null) {
      break;
    }
  }

  const hasMore = queues.some(
    (queue) => queue.buffered.length > 0 || queue.next !== null,
  );
  return { emitted, cursors: queues, hasMore };
}

export interface ProgressiveHistoryUpdate {
  readonly status: "ready" | "failed";
  readonly rows: readonly HistoryNotice[];
  readonly cursors: readonly SourceCursor[];
  readonly hasMore: boolean;
  readonly syncingMachines: readonly string[];
  readonly failedMachines: readonly string[];
  readonly done: boolean;
  readonly failedSourceKeys: readonly string[];
}

export function historySourceKey(machine: string | null): string {
  return machine ?? "__here__";
}

export function historyCacheKey(
  sources: readonly Pick<HistorySource, "machine">[],
  filter: HistoryFilter,
): string {
  return JSON.stringify([
    sources.map((source) => source.machine ?? ""),
    filter.app,
    filter.project,
    filter.type,
    filter.unread === true,
    filter.query.trim(),
    filter.range,
  ]);
}

/**
 * 모든 기계에서 첫 page를 병렬로 읽되, 먼저 끝난 기계의 결과부터 즉시 합쳐 `onUpdate`로 올린다.
 * 캐시가 있으면 아직 응답 전인 기계의 이전 cursor를 유지해 백그라운드 갱신 동안 목록이 튀지 않게 한다.
 */
export function loadHistoryProgressively(
  sources: readonly Pick<HistorySource, "machine" | "name" | "core">[],
  filter: HistoryFilter,
  onUpdate: (update: ProgressiveHistoryUpdate) => void,
  options: {
    readonly cached?: CachedHistoryPage;
    readonly remoteTimeoutMs?: number;
    readonly limit?: number;
    readonly resolvePeriod?: PeriodResolver;
  } = {},
): () => void {
  const remoteTimeoutMs = options.remoteTimeoutMs ?? REMOTE_HISTORY_TIMEOUT_MS;
  const limit = options.limit ?? HISTORY_PAGE_SIZE;
  const resolvePeriod = options.resolvePeriod ?? NO_PERIOD;
  let live = true;

  // 이전 캐시가 있으면 아직 응답하지 않은 원격 기계의 줄을 잠시 유지한다.
  const cachedByMachine = new Map<string, SourceCursor>();
  if (options.cached !== undefined) {
    const byMachine = new Map<string, HistoryNotice[]>();
    for (const row of options.cached.rows) {
      const key = historySourceKey(row.machine);
      const list = byMachine.get(key) ?? [];
      list.push(row);
      byMachine.set(key, list);
    }
    for (const cursor of options.cached.cursors) {
      const key = historySourceKey(cursor.machine);
      const all = mergeBuffered(byMachine.get(key) ?? [], cursor.buffered);
      cachedByMachine.set(key, {
        machine: cursor.machine,
        name: cursor.name,
        buffered: all,
        next: cursor.next,
      });
    }
  }

  type Outcome =
    | { readonly state: "pending" }
    | { readonly state: "ok"; readonly cursor: SourceCursor }
    | { readonly state: "failed" };

  const outcomes = new Map<string, Outcome>(
    sources.map((source) => [
      historySourceKey(source.machine),
      { state: "pending" },
    ]),
  );

  function publish() {
    if (!live) return;
    const activeCursors: SourceCursor[] = [];
    const syncingMachines: string[] = [];
    const failedMachines: string[] = [];
    const failedSourceKeys: string[] = [];
    let pendingCount = 0;
    let okCount = 0;

    for (const source of sources) {
      const key = historySourceKey(source.machine);
      const outcome = outcomes.get(key)!;
      if (outcome.state === "ok") {
        okCount += 1;
        activeCursors.push(outcome.cursor);
      } else if (outcome.state === "pending") {
        pendingCount += 1;
        if (source.machine !== null && source.name !== undefined) {
          syncingMachines.push(source.name);
        }
        const fallback = cachedByMachine.get(key);
        if (fallback !== undefined) activeCursors.push(fallback);
      } else {
        failedSourceKeys.push(key);
        if (source.machine !== null && source.name !== undefined) {
          failedMachines.push(source.name);
        }
      }
    }

    const done = pendingCount === 0;
    if (okCount === 0) {
      if (!done) return;
      onUpdate({
        status: "failed",
        rows: [],
        cursors: [],
        hasMore: false,
        syncingMachines: [],
        failedMachines,
        done: true,
        failedSourceKeys,
      });
      return;
    }

    const drained = drainHistoryPage(activeCursors, new Set(), limit);
    onUpdate({
      status: "ready",
      rows: drained.emitted,
      cursors: drained.cursors,
      hasMore: drained.hasMore,
      syncingMachines,
      failedMachines,
      done,
      failedSourceKeys,
    });
  }

  for (const source of sources) {
    const key = historySourceKey(source.machine);
    void readHistoryPageWithTimeout(
      source,
      filter,
      null,
      remoteTimeoutMs,
      resolvePeriod,
    ).then((page) => {
      if (!live) return;
      if (page === null) {
        outcomes.set(key, { state: "failed" });
      } else {
        outcomes.set(key, {
          state: "ok",
          cursor: {
            machine: source.machine,
            name: source.name,
            buffered: mergeBuffered(
              [],
              page.notices.map((notice) => tagHistoryNotice(source, notice)),
            ),
            next: page.next,
          },
        });
      }
      publish();
    });
  }

  return () => {
    live = false;
  };
}
