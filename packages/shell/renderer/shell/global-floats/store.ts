// 전역 float(workspace를 넘는 떠 있는 탭)의 상태와 저장. 접기·펴기·고정·rect·쌓임 규칙은 desk float과 같아야 해서
// float-model의 FloatSet에 담고 그 함수를 쓴다. React를 모른다(`global-floats.tsx`가 읽는다).
import type {
  GlobalFloatRecord,
  GlobalFloatsReadResult,
  GlobalFloatsSaveResult,
} from "../../../ipc/global-floats.ts";
import type { FloatRect, TabItem, WorkspaceRef } from "../desk-model.ts";
import {
  EMPTY_FLOATS,
  type FloatSet,
  mergeSavedFloats,
} from "../float-model.ts";
import { tabFromStored, tabToStored } from "../layout-source.ts";

/** preload의 `lophnGlobalFloats`. */
export interface GlobalFloatsBridge {
  read(): Promise<GlobalFloatsReadResult>;
  save(input: { floats: GlobalFloatRecord[] }): Promise<GlobalFloatsSaveResult>;
}

export const globalBridge = (): GlobalFloatsBridge | undefined =>
  (globalThis as { lophnGlobalFloats?: GlobalFloatsBridge }).lophnGlobalFloats;

/** 메모리에 두는 가짜 통로. dev mock과 gallery가 쓴다. */
export function fakeGlobalFloatsBridge(
  initial: GlobalFloatRecord[] = [],
): GlobalFloatsBridge {
  let saved = initial;
  return {
    read: () => Promise.resolve({ ok: true, floats: saved }),
    save: ({ floats }) => {
      saved = floats;
      return Promise.resolve({ ok: true });
    },
  };
}

/** 같은 기계의 앱은 전역 float 하나다. */
export const globalKey = (app: string, machine: string | null) =>
  machine === null ? `global:${app}` : `global:${machine}:${app}`;

export interface GlobalFloatsState {
  /** 창의 float. 아래에서 위 순서다. */
  readonly set: FloatSet;
  /** float key → 탭이 나온 workspace. desk에 없는 key는 두지 않는다. */
  readonly workspaces: Readonly<Record<string, WorkspaceRef>>;
  /** float key → 사람이 지은 앱 이름. 저장하지 않고 읽어 온다. */
  readonly names: Readonly<Record<string, string>>;
  /** 마지막 저장이 거절됐다. 다음 저장이 되면 풀린다. */
  readonly saveFailed: boolean;
}

const EMPTY: GlobalFloatsState = {
  set: EMPTY_FLOATS,
  workspaces: {},
  names: {},
  saveFailed: false,
};

const HOME: WorkspaceRef = { kind: "home" };

/**
 * 저장한 float을 읽는다. 이 kind를 모르거나 값이 맞지 않는 탭은 그 float만 빠진다. `keep`은 이 컴퓨터의 탭에만 묻는다: 다른
 * 기계의 탭은 그 기계의 터미널 store가 아는 것이라 이 창의 store로는 판단하지 못하고, 그 기계가 꺼져 있어도 float은 남는다.
 */
function loadedOf(
  records: readonly GlobalFloatRecord[],
  keep: (tab: TabItem) => boolean,
  current: GlobalFloatsState,
): Pick<GlobalFloatsState, "set" | "workspaces"> {
  const items = records.flatMap((item) => {
    const tab = tabFromStored(item.tab);
    if (tab === null) return [];
    const elsewhere =
      (tab.machine ?? (item.workspace as WorkspaceRef).machine) !== undefined;
    return elsewhere || keep(tab) ? [{ item, tab }] : [];
  });
  const set: FloatSet = {
    floats: mergeSavedFloats(
      items.map(({ item, tab }) => ({
        tab,
        rect: item.rect as FloatRect,
        minimized: item.minimized,
        pinned: item.pinned === true,
        ...(item.stack === undefined ? {} : { stack: item.stack }),
        ...(item.behind === true ? { behind: true } : {}),
      })),
      current.set.floats,
      (tab) => tabToStored(tab) === null,
    ),
  };
  return {
    set,
    workspaces: prunedWorkspaces(set, {
      ...current.workspaces,
      ...Object.fromEntries(
        items.map(({ item, tab }) => [tab.key, item.workspace as WorkspaceRef]),
      ),
    }),
  };
}

export function recordsOf(
  state: Pick<GlobalFloatsState, "set" | "workspaces">,
): GlobalFloatRecord[] {
  return state.set.floats.flatMap((item) => {
    const tab = tabToStored(item.tab);
    if (tab === null) return [];
    return [
      {
        workspace: state.workspaces[item.tab.key] ?? HOME,
        tab,
        rect: { ...item.rect },
        minimized: item.minimized,
        ...(item.pinned ? { pinned: true as const } : {}),
        ...(item.stack === undefined ? {} : { stack: item.stack }),
        ...(item.behind === true ? { behind: true as const } : {}),
      },
    ];
  });
}

/** set에 없는 key의 workspace를 버린다. */
function prunedWorkspaces(
  set: FloatSet,
  workspaces: GlobalFloatsState["workspaces"],
): GlobalFloatsState["workspaces"] {
  const live = new Set(set.floats.map((item) => item.tab.key));
  return Object.fromEntries(
    Object.entries(workspaces).filter(([key]) => live.has(key)),
  );
}

/** commit이 float을 더할 때 그 float의 workspace를 같이 건넨다. */
export interface Attach {
  readonly key: string;
  readonly workspace: WorkspaceRef;
}

// 잦은 바뀜을 모아 한 번에 쓴다. 거절되면 더 쉬고 다시 쓴다.
const SAVE_DELAY = 200;
const RETRY_DELAY = 10_000;

export function createGlobalFloatsStore(
  bridge: () => GlobalFloatsBridge | undefined,
  // 읽은 float 가운데 이 컴퓨터의 것에서 둘 것. 살아 있는 PTY가 없는 터미널을 뺀다(파일에서는 다음 저장 때 지워진다).
  keep: (tab: TabItem) => boolean = () => true,
) {
  let state = EMPTY;
  // 처음 읽기가 끝나기 전의 바뀜은 읽은 목록 위에 얹는다. 먼저 쓰면 저장된 float을 덮어 잃는다.
  let ready = false;
  const waiting: { change: (set: FloatSet) => FloatSet; attach?: Attach }[] =
    [];
  let dirty = false;
  let saving = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();

  const set = (next: GlobalFloatsState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  function flush() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!dirty) return;
    dirty = false;
    const api = bridge();
    if (api === undefined) return;
    saving++;
    void api
      .save({ floats: recordsOf(state) })
      .catch(() => ({ ok: false }))
      .then((reply) => {
        saving--;
        if (reply.ok) {
          if (state.saveFailed) set({ ...state, saveFailed: false });
          return;
        }
        // 그 사이 바뀜이 없었으면 같은 값을 기한 뒤 다시 쓴다(있었으면 이미 예약됐다).
        if (!state.saveFailed) set({ ...state, saveFailed: true });
        if (!dirty) touched(RETRY_DELAY);
      });
  }

  function touched(delay = SAVE_DELAY) {
    dirty = true;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(flush, delay);
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** float-model 함수로 floats를 바꾼다. 바뀌었으면 새 값을 돌려주고 저장을 예약한다. */
    commit(change: (set: FloatSet) => FloatSet, attach?: Attach): FloatSet {
      if (!ready) {
        waiting.push({ change, ...(attach === undefined ? {} : { attach }) });
        return state.set;
      }
      const next = change(state.set);
      if (next !== state.set) {
        set({
          ...state,
          set: next,
          workspaces: prunedWorkspaces(next, {
            ...state.workspaces,
            ...(attach === undefined ? {} : { [attach.key]: attach.workspace }),
          }),
        });
        touched();
      }
      return next;
    },
    setName(key: string, name: string) {
      if (state.names[key] === name) return;
      set({ ...state, names: { ...state.names, [key]: name } });
    },
    /** 파일을 읽는다. 처음에는 기다린 바뀜을 얹고, 다시 읽을 때는 쓸 것이 남았으면 읽은 값을 버린다. */
    async load() {
      if (ready && (dirty || saving > 0)) return;
      const beforeRead = state;
      const api = bridge();
      const reply = await (api?.read() ?? Promise.resolve(null)).catch(
        () => null,
      );
      if (!ready) {
        const loaded = loadedOf(reply?.ok ? reply.floats : [], keep, EMPTY);
        ready = true;
        let next = loaded;
        for (const { change, attach } of waiting.splice(0)) {
          const changed = change(next.set);
          next = {
            set: changed,
            workspaces: prunedWorkspaces(changed, {
              ...next.workspaces,
              ...(attach === undefined
                ? {}
                : { [attach.key]: attach.workspace }),
            }),
          };
        }
        set({ ...state, ...next });
        if (next.set !== loaded.set) touched();
        return;
      }
      // 포커스 때 읽은 값이 그 사이 바뀐 창의 float을 덮으면 닫힌 탭으로 보고된다.
      if (!reply?.ok || state !== beforeRead || dirty || saving > 0) return;
      const loaded = loadedOf(reply.floats, keep, state);
      if (
        JSON.stringify(recordsOf(loaded)) === JSON.stringify(recordsOf(state))
      )
        return;
      set({ ...state, ...loaded });
    },
    flush,
  };
}

export type GlobalFloatsStore = ReturnType<typeof createGlobalFloatsStore>;
