// 전역 float 층. Desktop이 `{space}` 옆에 한 번 놓는다(workspace 창 밖이라 workspace를 바꿔도 다시 mount되지 않고, 그 안의
// <webview> page도 다시 load되지 않는다). 본문은 탭이 나온 workspace의 TabHost로 그리고(detached 창이 탭 하나를 그리는 것과
// 같은 방식), 탭의 기계 범위(TabScope)에 선다: 다른 기계의 탭은 그 기계의 통로로 그리고 그 기계가 꺼져 있으면 한 줄이다.
// 바깥을 누르면 고정 안 한 펼친 것이 접힌다.

import { Icon } from "@lophn/ui/primitives";
import { iconPixels, useObservedSize } from "@lophn/ui/shared";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { createPortal } from "react-dom";
import { ViewKeepsProvider } from "../../app-frame/embedded-view.tsx";
import { WebviewHostProvider } from "../../app-frame/webview-host.tsx";
import { useWorkspaceViews } from "../../app-frame/workspace-views.tsx";
import type { AppsSource } from "../../apps/source.ts";
import type { AgentTabSourceFactory } from "../../conversation/agent-tab-source.ts";
import { useSessions } from "../../desktop/connection/events/hooks.tsx";
import {
  useMachinesView,
  useScopeMachineItem,
} from "../../desktop/machines/context.tsx";
import { OnlyHere } from "../../desktop/machines/only-here.tsx";
import {
  type MachineRef,
  useMachineHub,
  useScopeMachine,
} from "../../desktop/machines/scope.tsx";
import { TabScope } from "../../desktop/machines/tab-scope.tsx";
import type { SettingsPane } from "../../desktop/settings/model.ts";
import { useShellPrefs } from "../../desktop/settings/shell/store.tsx";
import type { EditorDeps } from "../../editor/document-view.tsx";
import type { SessionDot } from "../../parts/agent-session/activity.ts";
import {
  OwnerProvider,
  ownerLookup,
} from "../../parts/agent-session/owner.tsx";
import type { TerminalDeps } from "../../terminal/deps.ts";
import type { TabHost } from "../../workspace/kinds/host.ts";
import { isThisComputerOnly } from "../../workspace/kinds/kind.ts";
import { tabKindOf } from "../../workspace/kinds/registry.ts";
import { clampFloatRect, hostTabOf } from "../../workspace/model.ts";
import type { ProjectView, WorkspaceSource } from "../../workspace/source.ts";
import { TabBoundary } from "../../workspace/tab-boundary.tsx";
import { useTabHostSlices } from "../../workspace/use-tab-host-slices.ts";
import type { WorkspaceWindowProps } from "../../workspace/workspace-window.tsx";
import {
  emptyDesk,
  type FloatRect,
  type TabItem,
  workspaceKey,
} from "../desk-model.ts";
import { FloatLayer } from "../float-layer.tsx";
import { newFloatRect } from "../float-model.ts";
import { useMachineSidebar } from "../use-left-sidebar.ts";
import styles from "./global-float-layer.module.css";
import { type GlobalFloatView, useGlobalFloats } from "./global-floats.tsx";

/** 본문이 workspace 창 없이 kind를 그리려고 Desktop에서 받는 통로. */
export interface GlobalFloatEnv {
  source: WorkspaceSource;
  /** 범위의 기계와 기계마다의 묶음(`useHostMachine`). */
  hostMachine: Pick<TabHost, "machine" | "machineData">;
  editor?: EditorDeps;
  terminal?: TerminalDeps;
  agentViewSource?: AgentTabSourceFactory;
  apps?: AppsSource;
  /** 앱 panel을 선언하지 않은 화면을 앱 공간으로 안내하는 길. */
  onOpenApp?: (app: string, machine?: string) => void;
  onSettings: (pane?: SettingsPane) => void;
}

const noop = () => {};

// float 본문의 TabHost에는 탭 줄이 없다.
const FLOAT_DESK = emptyDesk("float", "Float");

// float의 workspace가 다른 기계의 것이면 그 기계의 통로 묶음으로 바꾼 env. 이 컴퓨터의 env는 창이 이미 지닌 것(문서 편집, 터미널)이다.
function envOn(env: GlobalFloatEnv, machine: MachineRef): GlobalFloatEnv {
  if (machine === env.hostMachine.machine) return env;
  const data = env.hostMachine.machineData(machine);
  return {
    source: data.workspace,
    hostMachine: { machine, machineData: env.hostMachine.machineData },
    ...(data.editor === undefined ? {} : { editor: data.editor }),
    ...(data.terminal === undefined ? {} : { terminal: data.terminal }),
    agentViewSource: data.agentViewSource,
    apps: data.apps,
    ...(env.onOpenApp === undefined ? {} : { onOpenApp: env.onOpenApp }),
    onSettings: env.onSettings,
  };
}

const envOf = (env: GlobalFloatEnv, float: GlobalFloatView) =>
  envOn(env, float.workspace.machine ?? env.hostMachine.machine);

// kind가 host로 읽는 값 가운데 이 창에 없는 것(탭 줄, project 설정, 앱 화면 목록)은 비워 둔다.
function hostOf(
  env: GlobalFloatEnv,
  float: GlobalFloatView,
  parts: Pick<
    TabHost,
    | "desk"
    | "viewKeeps"
    | "agents"
    | "agentView"
    | "projectTitle"
    | "windowTabs"
    | "openTab"
    | "openFloat"
    | "patchTab"
    | "removeTab"
    | "document"
    | "thisComputer"
  >,
): TabHost {
  const { workspace } = float;
  const props: WorkspaceWindowProps = {
    workspace,
    source: env.source,
    windowWidth: globalThis.innerWidth,
    onHome: noop,
    editor: env.editor,
    terminal: env.terminal,
    agentViewSource: env.agentViewSource,
    apps: env.apps,
    onOpenApp: env.onOpenApp,
  };
  return {
    workspace,
    projectId: workspace.kind === "project" ? workspace.id : null,
    explorerRoot: undefined,
    appName: undefined,
    appRenamed: () => {},
    props,
    appScreens: false,
    projectSettings: null,
    ...env.hostMachine,
    ...parts,
  };
}

// float 하나의 본문. 탭의 기계 범위 안에서 그린다. 그 기계가 붙어 있지 않으면 본문 대신 그 기계의 상태 한 줄이다.
// 본문의 page는 탭이 나온 workspace의 그릇(pool)에 산다. 탭 줄과 float 사이를 오가도 같은 그릇이라 page가 다시 load되지 않는다.
function GlobalFloatBody(props: {
  float: GlobalFloatView;
  env: GlobalFloatEnv;
  area: { width: number; height: number };
}) {
  const scope = useScopeMachine();
  const views = useWorkspaceViews()?.views;
  const { tab, workspace } = props.float;
  if (views === undefined) return null;
  const pool = views.poolOf(workspace);
  return (
    <ViewKeepsProvider value={pool.keeps}>
      <WebviewHostProvider value={pool.webviews}>
        <TabScope tab={tab} workspaceMachine={workspace.machine ?? scope}>
          <GlobalFloatContent {...props} />
        </TabScope>
      </WebviewHostProvider>
    </ViewKeepsProvider>
  );
}

// 이 float의 workspace로 slice를 만들어 kind의 keep·render를 부른다.
function GlobalFloatContent({
  float,
  env: layerEnv,
  area,
}: {
  float: GlobalFloatView;
  env: GlobalFloatEnv;
  area: { width: number; height: number };
}) {
  const env = envOf(layerEnv, float);
  const globalFloats = useGlobalFloats();
  const { workspace, tab } = float;
  const pool = useWorkspaceViews()?.views.poolOf(workspace) ?? null;
  const def = tabKindOf(tab.kind);
  const latest = useRef(globalFloats);
  latest.current = globalFloats;

  const [projectView, setProjectView] = useState<ProjectView | null>(null);
  const project = workspace.kind === "project" ? workspace.id : null;
  useEffect(() => {
    if (project === null) return;
    let live = true;
    void env.source.project(project).then((read) => {
      if (live && read.ok) setProjectView(read.value);
    });
    return () => {
      live = false;
    };
  }, [env.source, project]);

  const { agentView, agents, keeps } = useTabHostSlices({
    workspace,
    source: env.source,
    agentViewSource: env.agentViewSource,
    terminalStore: env.terminal?.store,
    host: () => hostRef.current,
    onSettings: env.onSettings,
    pool,
  });

  // 이 float에서 연 탭은 펼쳐진 이 패널에 앞 탭으로 붙이고, 크기를 준 popup은 옆의 고정된 전역 float로 띄운다.
  const openGlobal = (
    next: TabItem,
    at?: FloatRect | FloatArea,
    options?: { readonly minimized?: boolean; readonly pinned?: boolean },
  ) => {
    const existing = latest.current.floats.find(
      (item) => item.key === next.key,
    );
    if (existing !== undefined) {
      latest.current.expand(existing.key);
      return;
    }
    const ownedTab =
      float.tab.owner === undefined || next.owner !== undefined
        ? next
        : { ...next, owner: float.tab.owner };
    if (at === undefined && !float.minimized && options?.minimized !== true) {
      if (latest.current.join(float.key, { tab: ownedTab, workspace })) return;
    }
    const rect =
      at !== undefined && "x" in at
        ? clampFloatRect(at, area)
        : newFloatRect(area, at);
    latest.current.add({
      tab: ownedTab,
      workspace,
      rect,
      minimized: options?.minimized === true,
      pinned: options?.pinned !== false,
      ...(ownedTab.owner === undefined ? {} : { stack: ownedTab.owner }),
    });
  };

  const thisComputer = useMachinesView()?.thisComputer?.id ?? null;
  const host: TabHost = hostOf(env, float, {
    thisComputer,
    desk: FLOAT_DESK,
    viewKeeps: keeps,
    agents,
    agentView,
    projectTitle: projectView?.title,
    windowTabs: () => latest.current.set.floats.map((item) => item.tab),
    openTab: (next) => openGlobal(next),
    openFloat: (next, at, options) => openGlobal(next, at, options),
    patchTab: (key, patch) => latest.current.patch(key, patch),
    removeTab: (key) => latest.current.remove(key),
    // 읽던 위치는 탭 값이라 저장된다(toStored가 readPosition을 싣는다).
    document: {
      noteReadPosition: (document, position) =>
        latest.current.patch(document, { readPosition: position }),
    },
  });
  const hostRef = useRef(host);
  hostRef.current = host;
  const machine = useScopeMachineItem();

  const { registerHost } = globalFloats;
  useEffect(
    () => registerHost(float.key, () => hostRef.current),
    [registerHost, float.key],
  );

  // transfer가 낸 값은 그리기 전에 한 번 받는다.
  const received = useRef(false);
  if (!received.current) {
    received.current = true;
    const transfer = globalFloats.takeTransfer(float.key);
    if (transfer !== undefined) def?.receive?.(tab, transfer, host);
  }

  if (def === undefined) return null;
  if (machine !== null && isThisComputerOnly(def, tab)) {
    return <OnlyHere machine={machine} />;
  }
  return (
    <TabBoundary key={tab.key}>
      {def.keep?.(tab, true, host) ?? def.render?.(tab, true, host)}
    </TabBoundary>
  );
}

type FloatArea = { readonly width: number; readonly height: number };

export function GlobalFloatLayer({ env }: { env: GlobalFloatEnv }) {
  const floats = useGlobalFloats();
  const workspaceViews = useWorkspaceViews();
  // 사람이 앱 panel float을 옮기거나 크기를 바꾸면 그 화면의 다음 float 자리로 기억한다.
  const { prefs: shellPrefs, set: setShellPrefs } = useShellPrefs();
  const rememberRect = (key: string, rect: FloatRect) => {
    const tab = floats.floats.find((item) => item.key === key)?.tab;
    if (tab?.kind !== "app_panel" || tab.app === undefined) return;
    setShellPrefs("appPanelFloatRects", {
      ...shellPrefs.appPanelFloatRects,
      [tab.app]: rect,
    });
  };
  // 떠 있는 탭의 page는 그 workspace를 떠나도 그릇에 남긴다(workspace-views.tsx의 `setFloating`).
  const floatingKey = floats.floats
    .map((item) => `${workspaceKey(item.workspace)}\u0000${item.key}`)
    .sort()
    .join("\n");
  // popup(연 탭 `opener`)과 DevTools(대상 탭 `target`)는 부모 page에 묶여 있다. 그 workspace의 그릇이 부모 page를 놓으면 닫는다.
  const latestFloats = useRef(floats);
  latestFloats.current = floats;
  useEffect(() => {
    if (workspaceViews === null) return;
    return workspaceViews.views.onReleased((workspace, key) => {
      for (const item of latestFloats.current.floats) {
        const parent =
          item.tab.kind === "browser_devtools"
            ? item.tab.fields?.target
            : item.tab.fields?.native === true
              ? item.tab.fields?.opener
              : undefined;
        if (parent === key && workspaceKey(item.workspace) === workspace) {
          latestFloats.current.remove(item.key);
        }
      }
    });
  }, [workspaceViews]);
  useEffect(() => {
    if (workspaceViews === null) return;
    const byWorkspace = new Map<string, Set<string>>();
    for (const line of floatingKey === "" ? [] : floatingKey.split("\n")) {
      const [workspace, key] = line.split("\u0000") as [string, string];
      byWorkspace.set(
        workspace,
        (byWorkspace.get(workspace) ?? new Set()).add(key),
      );
    }
    workspaceViews.views.setFloating(byWorkspace);
  }, [workspaceViews, floatingKey]);
  // float bar의 주인 이름과 얼굴은 이 컴퓨터의 agent 목록으로 찾는다.
  const { sessions } = useSessions();
  const profiles = useMachineSidebar()(null)?.profiles ?? [];
  const ref = useRef<HTMLDivElement>(null);
  const size = useObservedSize(ref);
  // 터미널 탭의 아이콘과 점이 agent 상태를 따라 바뀐다. float의 터미널은 어느 기계의 것이든 그 기계의 store가 안다.
  const hub = useMachineHub();
  const machineIds = (useMachinesView()?.machines ?? [])
    .filter((one) => one.status !== "removed")
    .map((one) => one.id)
    .join();
  const terminalStores = useMemo(
    () =>
      [
        env.terminal?.store,
        ...(machineIds === "" ? [] : machineIds.split(",")).map(
          (id) => hub?.get(id).terminal?.store,
        ),
      ].flatMap((store) => (store === undefined ? [] : [store])),
    [env.terminal?.store, machineIds, hub],
  );
  useSyncExternalStore(
    useCallback(
      (listener: () => void) => {
        const stops = terminalStores.map((store) => store.subscribe(listener));
        return () => stops.forEach((stop) => stop());
      },
      [terminalStores],
    ),
    () => terminalStores.map((store) => store.version()).join(),
  );
  if (workspaceViews === null) return null;
  // 0이면 못 잰 것과 같다(0x0으로 가둔 rect는 저장이 거절된다).
  const area =
    size !== undefined && size.width > 0 && size.height > 0 ? size : undefined;
  const thisComputer = useMachinesView()?.thisComputer?.id ?? null;
  // 제목 줄의 아이콘과 상태 점은 본문의 slice 없이 읽는다. agent의 profile 아이콘과 상태 점은 본문 안에서만 알 수 있어 종류 아이콘이다.
  const chrome = (
    item: GlobalFloatView,
  ): { icon: ReactNode; dot: SessionDot | null } => {
    const def = tabKindOf(item.tab.kind);
    if (def === undefined) return { icon: null, dot: null };
    const light = hostOf(envOf(env, item), item, {
      thisComputer,
      desk: FLOAT_DESK,
      viewKeeps: workspaceViews.views.poolOf(item.workspace).keeps,
      agents: null,
      agentView: null,
      projectTitle: undefined,
      windowTabs: () => floats.set.floats.map((one) => one.tab),
      openTab: noop,
      openFloat: noop,
      patchTab: noop,
      removeTab: noop,
      document: { noteReadPosition: noop },
    });
    return {
      icon: def.iconOf?.(item.tab, light) ?? (
        <Icon icon={def.icon} pixels={iconPixels("small")} />
      ),
      dot: def.dotOf?.(item.tab, light) ?? null,
    };
  };
  const body = (item: GlobalFloatView) => (
    <GlobalFloatBody
      key={item.key}
      float={item}
      env={env}
      area={area ?? { width: 0, height: 0 }}
    />
  );
  // agent가 연 browser·preview·artifact 탭은 접혀 있거나 stack 뒤에 있어도 본문을 숨겨 mount해 page가 붙어 있다(agent의 browser 호출).
  const hidden = floats.floats.filter(
    (item) =>
      (item.minimized || item.behind) &&
      hostTabOf(item.tab) !== null &&
      (item.tab.kind === "browser" ||
        item.tab.kind === "app_preview" ||
        item.tab.kind === "artifact") &&
      item.tab.fields?.native !== true,
  );
  // page 그릇과 같은 stacking context(workspace-views.tsx의 `.context`)에 그린다. 층이 stacking context를 만들지 않아 패널(층 L은
  // --z-sticky + 2L)과 그 위의 floated page(2L+1)가 탭 줄·칸의 page 위에 바로 겹친다.
  return createPortal(
    <div className={styles.layer} data-global-floats="">
      <OwnerProvider lookup={ownerLookup(sessions, profiles)}>
        <div hidden data-host-hidden="">
          {hidden.map((item) => (
            <div key={item.key}>{body(item)}</div>
          ))}
        </div>
        <FloatLayer
          layerRef={ref}
          area={area}
          floats={floats.floats
            .filter((item) => !item.minimized && !item.behind)
            .map((item) => ({
              key: item.key,
              title: item.title,
              icon: chrome(item).icon,
              dot: chrome(item).dot,
              renamable: tabKindOf(item.tab.kind)?.rename !== undefined,
              ...(item.tab.owner === undefined
                ? {}
                : { owner: item.tab.owner }),
              ...(item.stack === undefined
                ? {}
                : {
                    panel: `stack:${item.stack}`,
                    stack: floats.floats
                      .filter((one) => one.stack === item.stack)
                      .map((one) => ({
                        key: one.key,
                        title: one.title,
                        icon: chrome(one).icon,
                        dot: chrome(one).dot,
                        renamable:
                          tabKindOf(one.tab.kind)?.rename !== undefined,
                      })),
                  }),
              rect: item.rect,
              pinned: item.pinned,
              ...(item.tab.kind === "app_panel" ? { appHead: true } : {}),
              ...(floats.canDock(item) ? {} : { noDock: true }),
              body: body(item),
            }))}
          onRaise={floats.expand}
          onRect={(key, rect) => {
            floats.setRect(key, rect);
            rememberRect(key, rect);
          }}
          onMinimize={floats.minimize}
          onDock={floats.dock}
          onClose={floats.close}
          onPin={floats.pin}
          onOutside={floats.minimizeLoose}
          onMenu={floats.menu}
          renaming={floats.renaming}
          onRenaming={floats.setRenaming}
          onRename={floats.rename}
        />
      </OwnerProvider>
    </div>,
    workspaceViews.context,
  );
}
