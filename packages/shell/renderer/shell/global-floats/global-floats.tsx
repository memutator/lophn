// 창의 float(workspace를 넘어 떠 있는 탭 패널) 목록과 그 조작. Desktop 창에 하나이고 float은 모두 여기 있다(desk에는 float이
// 없다). workspace 창(WorkspaceWindow)은 이 목록을 읽어 chip을 그리고 탭을 float으로 띄우고 desk로 내린다. 탭은 나온 workspace를
// 지니고 그 workspace의 통로로 그려지며, page는 그 workspace의 그릇(app-frame/workspace-views.tsx)에 산다.

import { t } from "@lophn/i18n";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { TabTransfer } from "../../../ipc/detached.ts";
import { screensSourceOf } from "../../app-frame/machine-app-source.ts";
import { useAppViews } from "../../app-frame/app-views.tsx";
import { useOptionalEventClient } from "../../desktop/connection/events/hooks.tsx";
import { useMachinesView } from "../../desktop/machines/context.tsx";
import { useMachineHub } from "../../desktop/machines/scope.tsx";
import { agentOf, sessionOf } from "../../workspace/agent/tab-fields.ts";
import { reportClosed } from "../../workspace/hand.ts";
import type { TabHost } from "../../workspace/kinds/host.ts";
import { tabKindOf } from "../../workspace/kinds/registry.ts";
import type { TabItem } from "../../workspace/model.ts";
import { tabMachineOf } from "../../workspace/sidebar/move-tab.ts";
import {
  type FloatRect,
  type WorkspaceRef,
  workspaceKey,
} from "../desk-model.ts";
import {
  closeFloat,
  EMPTY_FLOATS,
  type FloatSet,
  floatStackOf,
  joinFloat,
  minimizeFloat,
  minimizeLooseFloats,
  openFloatTab,
  patchFloatTab,
  pinFloat,
  restoreFloat,
  setFloatRect,
  toggleFloat,
} from "../float-model.ts";
import {
  createGlobalFloatsStore,
  type GlobalFloatsBridge,
  globalBridge,
  globalKey,
} from "./store.ts";

export interface GlobalFloatView {
  /** 앱 panel의 key는 기계와 앱으로 정해진다. 다른 kind는 탭 key 그대로다. */
  readonly key: string;
  readonly tab: TabItem;
  /** 탭이 나온 workspace. 본문은 이 workspace의 통로로 그린다. */
  readonly workspace: WorkspaceRef;
  /** 앱 panel은 앱 이름(읽기 전에는 일반 이름), 다른 kind는 탭 이름이다. */
  readonly title: string;
  readonly rect: FloatRect;
  readonly minimized: boolean;
  readonly pinned: boolean;
  /** float stack(패널 하나를 같이 쓰는 float들)의 값. */
  readonly stack?: string;
  /** stack에서 지금 보이지 않는다. */
  readonly behind?: boolean;
}

/** float을 받는 workspace 창(보이는 desk). */
export interface DeskTarget {
  readonly workspace: WorkspaceRef;
  /**
   * 패널의 탭들(온 순서)을 이 desk 탭 줄 끝에 한 칸으로 둔다(둘 이상이면 bundle, `shown`이 보인다. 머리글은 창이 주인 agent
   * 이름으로 단다). 다른 workspace의 탭이면 `transfer`가 있다(그릇이 달라 page를 다시 연다). 못 두면 false다.
   */
  dock(
    tabs: readonly { tab: TabItem; transfer?: TabTransfer }[],
    shown: string,
  ): boolean;
  /** float 탭의 menu를 연다(탭 줄 menu와 같은 menu, 창이 그린다). */
  menu(key: string, at: { x: number; y: number }): void;
}

export interface GlobalFloatsApi {
  /** false면 전역 float을 쓰지 않는다(Provider 없음, detached 창, 앱 전용 창). */
  readonly enabled: boolean;
  /** 아래에서 위 순서. 마지막이 맨 위다. */
  readonly floats: readonly GlobalFloatView[];
  /** float-model의 값. */
  readonly set: FloatSet;
  /** 마지막 저장이 거절됐다(store가 기한 뒤 다시 쓴다). */
  readonly saveFailed: boolean;
  /** 그 기계의 앱 panel 전역 float. 생략하면 이 컴퓨터다. */
  find(app: string, machine?: string | null): GlobalFloatView | undefined;
  /**
   * 탭을 전역 float로 만든다. 앱 panel은 같은 기계의 앱이 이미 있으면 바꿔 맨 위에 두고, 다른 kind는 같은 key가 있으면 그것을
   * 바꾼다. 못 만들면(상한) false다. `transfer`는 본문이 처음 그리기 전에 한 번 `receive`로 받는다.
   */
  add(float: {
    tab: TabItem;
    workspace: WorkspaceRef;
    rect: FloatRect;
    minimized: boolean;
    pinned: boolean;
    /** 주인 session. 그 session의 패널이 있으면 그 패널에 탭으로 더한다(float-model의 `openFloatTab`). */
    stack?: string;
    /** 앱 panel의 앱 이름. */
    title?: string;
    transfer?: TabTransfer;
  }): boolean;
  /**
   * 탭을 `target` float이 든 패널에 보이는 탭으로 넣는다(탭 줄의 탭을 패널에 끌어 놓기). 이미 float이면 그 패널에서 옮겨 온다.
   * 못 넣으면(상한, 같은 패널) false다.
   */
  join(
    target: string,
    input: { tab: TabItem; workspace: WorkspaceRef },
    before?: string | null,
  ): boolean;
  /** float 하나를 닫기 알림 없이 빼고 그 값을 돌려준다(float 탭 줄의 탭을 desk로 끌어 내기). */
  take(key: string): GlobalFloatView | undefined;
  /** key의 탭 필드를 바꾸고 저장한다. */
  patch(
    key: string,
    patch: Partial<TabItem> | ((current: TabItem) => Partial<TabItem>),
  ): void;
  /** `add`가 맡긴 transfer를 꺼낸다(한 번만). */
  takeTransfer(key: string): TabTransfer | undefined;
  /** 본문이 자기 TabHost를 알린다(transfer와 닫기 확인이 쓴다). 돌려주는 함수로 푼다. */
  registerHost(key: string, host: () => TabHost): () => void;
  /** 펼쳐 맨 위로 올린다. */
  expand(key: string): void;
  minimize(key: string): void;
  /** 펼쳐 있으면 접고 접혀 있으면 펼친다. chip이 누른다. */
  toggle(key: string): void;
  pin(key: string, pinned: boolean): void;
  setRect(key: string, rect: FloatRect): void;
  /** kind의 닫기 확인(`beforeClose`)을 거친다. 사람이 취소하면 그대로다. */
  close(key: string): void;
  /** 확인 없이 뺀다(본문이 자기 탭을 지우는 길). */
  remove(key: string): void;
  /** 고정 안 한 펼친 것을 모두 접는다(`inside`는 남긴다). 바깥을 눌렀을 때다. */
  minimizeLoose(inside?: string): void;
  /** workspace 창이 자기 desk로 받는 길을 등록한다. 돌려주는 함수로 푼다. */
  registerDesk(target: DeskTarget): () => void;
  /**
   * 받는 workspace 창이 있고 이 float의 패널을 그 desk로 내릴 수 있다. 같은 workspace의 float이거나 어느 workspace에나 둘 수
   * 있는 kind(`anyWorkspace`)여야 한다.
   */
  canDock(float: GlobalFloatView): boolean;
  /** float이 든 패널의 탭 전부를 보이는 desk 탭 줄로 내린다(Dock). */
  dock(key: string): void;
  /** float 탭의 menu를 연다(받는 workspace 창이 그린다). */
  menu(key: string, at: { x: number; y: number }): void;
  /** 이름을 고치는 중인 float 탭(탭 줄의 입력). */
  readonly renaming: string | null;
  setRenaming(key: string | null): void;
  /** kind의 rename으로 float 탭 이름을 바꾼다(null이면 처음 이름으로). */
  rename(key: string, name: string | null): void;
}

const NONE: GlobalFloatsApi = {
  enabled: false,
  floats: [],
  set: EMPTY_FLOATS,
  saveFailed: false,
  find: () => undefined,
  add: () => false,
  join: () => false,
  take: () => undefined,
  patch: () => {},
  takeTransfer: () => undefined,
  registerHost: () => () => {},
  expand: () => {},
  minimize: () => {},
  toggle: () => {},
  pin: () => {},
  setRect: () => {},
  close: () => {},
  remove: () => {},
  minimizeLoose: () => {},
  registerDesk: () => () => {},
  canDock: () => false,
  dock: () => {},
  menu: () => {},
  renaming: null,
  setRenaming: () => {},
  rename: () => {},
};

const Context = createContext<GlobalFloatsApi>(NONE);

/** Provider가 없으면 전역 float이 없는 것처럼 동작한다(`enabled`가 false). */
export function useGlobalFloats(): GlobalFloatsApi {
  return useContext(Context);
}

export function GlobalFloatsProvider({
  enabled = true,
  bridge = globalBridge,
  keep,
  children,
}: {
  /** false면 읽지도 쓰지도 않는다(detached 창, 앱 전용 창). */
  enabled?: boolean;
  bridge?: () => GlobalFloatsBridge | undefined;
  /** 파일에서 읽은 float 가운데 둘 것. 창의 터미널 store가 모르는 터미널(PTY가 없다)을 뺀다. */
  keep?: (tab: TabItem) => boolean;
  children: ReactNode;
}) {
  const appViews = useAppViews();
  const thisComputer = useMachinesView()?.thisComputer?.id ?? null;
  const [store] = useState(() => createGlobalFloatsStore(bridge, keep));
  const state = useSyncExternalStore(store.subscribe, store.get);
  const targetRef = useRef<DeskTarget | null>(null);
  // 받는 창이 있는지와 그 창의 workspace. 바뀌면 "이 desk로" 단추가 따라 바뀐다.
  const [deskWorkspace, setDeskWorkspace] = useState<string | null>(null);
  const registerDesk = useCallback((target: DeskTarget) => {
    targetRef.current = target;
    setDeskWorkspace(workspaceKey(target.workspace));
    return () => {
      if (targetRef.current !== target) return;
      targetRef.current = null;
      setDeskWorkspace(null);
    };
  }, []);
  const hostsRef = useRef(new Map<string, () => TabHost>());
  const registerHost = useCallback((key: string, host: () => TabHost) => {
    hostsRef.current.set(key, host);
    return () => {
      if (hostsRef.current.get(key) === host) hostsRef.current.delete(key);
    };
  }, []);
  const transfers = useRef(new Map<string, TabTransfer>());
  const [renaming, setRenaming] = useState<string | null>(null);

  // 창이 뜰 때 읽고, 다른 창이 바꾼 값은 창 focus 때 다시 읽는다.
  useEffect(() => {
    if (!enabled) return;
    void store.load();
    const reload = () => void store.load();
    window.addEventListener("focus", reload);
    return () => {
      window.removeEventListener("focus", reload);
      store.flush();
    };
  }, [enabled, store]);

  // 앱이 영구히 지워지면 그 앱의 전역 float을 닫는다(없는 앱의 화면은 열려 있어도 쓸모가 없다). 지운 session의 Agent 탭도 닫는다
  // (agent를 지우면 session마다 신호가 오므로 session이 없는 탭만 agent로 닫는다. workspace-window와 같은 규칙이다).
  // 이 이벤트는 이 컴퓨터의 core가 보낸 것이라 다른 기계의 같은 id는 그 기계의 것으로 남긴다.
  const events = useOptionalEventClient();
  useEffect(() => {
    if (!enabled || events === null) return;
    return events.subscribe({ types: ["ObjectRemoved"] }, (message) => {
      if (message.kind !== "event" || message.event.type !== "ObjectRemoved") {
        return;
      }
      const removed = message.event.subject;
      const kind = message.event.payload.kind;
      if (kind !== "app" && kind !== "session" && kind !== "agent") return;
      const workspaces = store.get().workspaces;
      store.commit((set) =>
        set.floats
          .filter((item) => {
            const from = workspaces[item.tab.key];
            if (item.tab.kind === "agent") {
              return (
                item.tab.machine === undefined &&
                from?.machine === undefined &&
                (kind === "session"
                  ? sessionOf(item.tab) === removed
                  : kind === "agent" &&
                    sessionOf(item.tab) === null &&
                    agentOf(item.tab) === removed)
              );
            }
            return (
              kind === "app" &&
              (((item.tab.kind === "app_panel" ||
                item.tab.kind === "app_screen") &&
                tabMachineOf(item.tab, from?.machine ?? null, thisComputer) ===
                  null &&
                item.tab.app === removed) ||
                (from?.machine === undefined &&
                  from?.kind === "app" &&
                  from.id === removed))
            );
          })
          .reduce((next, item) => closeFloat(next, item.tab.key), set),
      );
    });
  }, [enabled, events, store, thisComputer]);

  // 다른 컴퓨터의 앱을 지우면(그 컴퓨터가 보낸 `ObjectRemoved`) 그 컴퓨터의 앱 float을 닫는다. 위 구독은 이 컴퓨터의 core 것이라
  // 기계마다 따로 건다. float이 가리키는 기계만 건다.
  const hub = useMachineHub();
  const floatMachines = state.set.floats
    .map((item) =>
      tabMachineOf(
        item.tab,
        state.workspaces[item.tab.key]?.machine ?? null,
        thisComputer,
      ),
    )
    .filter((machine): machine is string => machine !== null)
    .filter((machine, at, all) => all.indexOf(machine) === at)
    .sort()
    .join(",");
  useEffect(() => {
    if (!enabled || hub === null || floatMachines === "") return;
    const offs = floatMachines.split(",").flatMap((machine) => {
      // 다른 기계 묶음이 없는 창(bridge 없음)은 던진다. 그런 창은 그 기계의 신호를 받지 못할 뿐이다.
      let events: ReturnType<typeof hub.get>["events"];
      try {
        events = hub.get(machine).events;
      } catch {
        return [];
      }
      return [
        events.subscribe({ types: ["ObjectRemoved"] }, (message) => {
          if (
            message.kind !== "event" ||
            message.event.type !== "ObjectRemoved" ||
            message.event.payload.kind !== "app"
          ) {
            return;
          }
          const removed = message.event.subject;
          const workspaces = store.get().workspaces;
          store.commit((set) =>
            set.floats
              .filter((item) => {
                const from = workspaces[item.tab.key];
                return (
                  ((item.tab.kind === "app_panel" ||
                    item.tab.kind === "app_screen") &&
                    tabMachineOf(
                      item.tab,
                      from?.machine ?? null,
                      thisComputer,
                    ) === machine &&
                    item.tab.app === removed) ||
                  (from?.machine === machine &&
                    from.kind === "app" &&
                    from.id === removed)
                );
              })
              .reduce((next, item) => closeFloat(next, item.tab.key), set),
          );
        }),
      ];
    });
    return () => {
      for (const off of offs) off();
    };
  }, [enabled, hub, floatMachines, store, thisComputer]);

  // 앱 이름은 저장하지 않고 앱 목록에서 한 번 읽는다.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const item of state.set.floats) {
      const app = item.tab.kind === "app_panel" ? item.tab.app : undefined;
      if (app === undefined) continue;
      const key = item.tab.key;
      const machine = tabMachineOf(
        item.tab,
        state.workspaces[key]?.machine ?? null,
        thisComputer,
      );
      if (asked.current.has(key)) continue;
      const source =
        machine === null
          ? appViews
          : screensSourceOf(hub, null, null, machine).appViews;
      if (source == null) continue;
      asked.current.add(key);
      void source.app(app).then((read) => {
        if (read.ok) store.setName(key, read.value.name);
      });
    }
  }, [state.set, state.workspaces, appViews, hub, store, thisComputer]);

  const api = useMemo<GlobalFloatsApi>(() => {
    const floats = state.set.floats.map(
      (item): GlobalFloatView => ({
        key: item.tab.key,
        tab: item.tab,
        workspace: state.workspaces[item.tab.key] ?? { kind: "home" },
        title:
          item.tab.kind === "app_panel" && item.tab.app !== undefined
            ? (state.names[item.tab.key] ??
              t("project-workspace.label.kind-app-panel"))
            : item.tab.title,
        rect: item.rect,
        minimized: item.minimized,
        pinned: item.pinned,
        ...(item.stack === undefined ? {} : { stack: item.stack }),
        ...(item.behind === true ? { behind: true } : {}),
      }),
    );
    const find = (app: string, machine: string | null = null) =>
      floats.find(
        (item) =>
          item.tab.kind === "app_panel" &&
          item.tab.app === app &&
          tabMachineOf(
            item.tab,
            item.workspace.machine ?? null,
            thisComputer,
          ) === machine,
      );
    const act = (
      change: Parameters<typeof store.commit>[0],
      attach?: Parameters<typeof store.commit>[1],
    ) => {
      store.commit(change, attach);
    };
    const closeNow = (key: string) => act((set) => closeFloat(set, key));
    // 사람이 닫거나 뺀 float이 넘긴 browser 탭이면 그 core 탭 id를 바로 닫혔다고 알린다. workspace 창이 하나도 없어도(Settings)
    // agent가 곧바로 손을 뗀다. desk로 내리는 것(dock, take)은 닫기가 아니라 알리지 않는다.
    const closeHanded = (key: string) => {
      const handed = floats.find((float) => float.key === key)?.tab.handedTab;
      closeNow(key);
      if (handed !== undefined) reportClosed(handed);
    };
    const canDock = (float: GlobalFloatView) =>
      deskWorkspace !== null &&
      (workspaceKey(float.workspace) === deskWorkspace ||
        tabKindOf(float.tab.kind)?.anyWorkspace === true);
    return {
      enabled: true,
      floats,
      set: state.set,
      saveFailed: state.saveFailed,
      find,
      add(input) {
        const panel =
          input.tab.kind === "app_panel" && input.tab.app !== undefined
            ? input.tab.app
            : null;
        const machine = tabMachineOf(
          input.tab,
          input.workspace.machine ?? null,
          thisComputer,
        );
        const key = panel === null ? input.tab.key : globalKey(panel, machine);
        const prior = panel === null ? key : (find(panel, machine)?.key ?? key);
        const tab: TabItem = { ...input.tab, key };
        if (panel !== null && input.title !== undefined) {
          store.setName(key, input.title);
        }
        if (input.transfer !== undefined) {
          transfers.current.set(key, input.transfer);
        }
        const next = store.commit(
          (set) => {
            let moved = openFloatTab(
              closeFloat(set, prior),
              tab,
              input.rect,
              input.minimized,
              input.stack,
            );
            if (input.pinned) moved = pinFloat(moved, key, true);
            return moved;
          },
          { key, workspace: input.workspace },
        );
        const added = next.floats.some((item) => item.tab.key === key);
        if (!added) transfers.current.delete(key);
        return added;
      },
      join(target, input, before) {
        const next = store.commit(
          (set) => joinFloat(set, input.tab, target, before),
          {
            key: input.tab.key,
            workspace: input.workspace,
          },
        );
        return floatStackOf(next, target).some(
          (item) => item.tab.key === input.tab.key,
        );
      },
      take(key) {
        const found = floats.find((item) => item.key === key);
        if (found !== undefined) closeNow(key);
        return found;
      },
      patch: (key, patch) =>
        act((set) =>
          patchFloatTab(set, key, (tab) => ({
            ...tab,
            ...(typeof patch === "function" ? patch(tab) : patch),
          })),
        ),
      takeTransfer(key) {
        const found = transfers.current.get(key);
        transfers.current.delete(key);
        return found;
      },
      registerHost,
      expand: (key) => act((set) => restoreFloat(set, key)),
      minimize: (key) => act((set) => minimizeFloat(set, key)),
      toggle: (key) => act((set) => toggleFloat(set, key)),
      pin: (key, pinned) => act((set) => pinFloat(set, key, pinned)),
      setRect: (key, rect) => act((set) => setFloatRect(set, key, rect)),
      close(key) {
        const item = floats.find((float) => float.key === key);
        const host = hostsRef.current.get(key)?.();
        const confirm =
          item === undefined || host === undefined
            ? null
            : tabKindOf(item.tab.kind)?.beforeClose?.(item.tab, host);
        if (!confirm) closeHanded(key);
        else void confirm.then((close) => close && closeHanded(key));
      },
      remove: closeHanded,
      minimizeLoose: (inside) => act((set) => minimizeLooseFloats(set, inside)),
      registerDesk,
      canDock,
      menu: (key, at) => targetRef.current?.menu(key, at),
      renaming,
      setRenaming,
      rename(key, name) {
        const tab = floats.find((float) => float.key === key)?.tab;
        if (tab === undefined) return;
        const def = tabKindOf(tab.kind);
        const host = hostsRef.current.get(key)?.();
        // 본문이 mount되지 않은(접혔거나 stack 뒤) 탭은 TabHost가 없어 제목만 바꾼다.
        if (def?.rename !== undefined && host !== undefined) {
          def.rename(tab, name, host);
        } else if (name !== null) {
          act((set) =>
            patchFloatTab(set, key, (one) => ({ ...one, title: name })),
          );
        }
      },
      // 패널의 탭 전부를 보이는 desk로 내린다. 같은 workspace의 탭은 같은 그릇이라 page를 그대로 쓰고, 다른 workspace의 탭(어느
      // workspace에나 둘 수 있는 kind)은 transfer로 다시 연다.
      async dock(key) {
        const target = targetRef.current;
        if (target === null) return;
        const members = floatStackOf(store.get().set, key);
        const views = members.flatMap((member) => {
          const view = floats.find((float) => float.key === member.tab.key);
          return view !== undefined && canDock(view) ? [view] : [];
        });
        if (views.length === 0) return;
        const here = workspaceKey(target.workspace);
        const moving: { tab: TabItem; transfer?: TabTransfer }[] = [];
        for (const view of views) {
          if (workspaceKey(view.workspace) === here) {
            moving.push({ tab: view.tab });
            continue;
          }
          const def = tabKindOf(view.tab.kind);
          const host = hostsRef.current.get(view.key)?.();
          const transfer =
            def?.transfer !== undefined && host !== undefined
              ? await def.transfer(view.tab, host)
              : { value: null, views: [] };
          if (transfer === null) continue;
          moving.push({ tab: view.tab, transfer });
        }
        // transfer가 탭을 바꿨을 수 있고 그 사이 float이 닫혔을 수 있다.
        const now = store.get().set.floats;
        const live = moving.flatMap((item) => {
          const current = now.find((float) => float.tab.key === item.tab.key);
          return current === undefined ? [] : [{ ...item, tab: current.tab }];
        });
        if (live.length === 0) return;
        const shown =
          members.find((member) => member.behind !== true)?.tab.key ??
          live.at(-1)!.tab.key;
        if (target.dock(live, shown)) {
          for (const item of live) closeNow(item.tab.key);
        }
      },
    };
  }, [
    state,
    store,
    thisComputer,
    deskWorkspace,
    registerDesk,
    registerHost,
    renaming,
  ]);

  return (
    <Context.Provider value={enabled ? api : NONE}>{children}</Context.Provider>
  );
}
