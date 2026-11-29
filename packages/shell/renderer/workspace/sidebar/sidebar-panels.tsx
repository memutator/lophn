// 오른쪽 sidebar의 panel 목록. 내장 panel, (사람이 끄지 않은) 앱 sidebar 화면, plugin panel이 같은 모양(SidebarPanel)으로 한 목록에 선다.
// title bar의 panel icon tab과 sidebar 본문은 "지금 workspace 종류로 거른 목록"만 본다.

import { t } from "@lophn/i18n";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useNotRunningFailure } from "../../app-frame/app-not-running.tsx";
import {
  HeadControls,
  HeadSlotScope,
  useHeadSlot,
} from "../../app-frame/app-tab-head.tsx";
import type { AppScreens, ScreensRead } from "../../app-frame/app-views.tsx";
import { useAppViews, useAppWorkspace } from "../../app-frame/app-views.tsx";
import { EmbeddedView } from "../../app-frame/embedded-view.tsx";
import type { JobsSource } from "../../desktop/jobs/source.ts";
import {
  LocalMachineScope,
  type MachineRef,
} from "../../desktop/machines/scope.tsx";
import type { SidebarPanelPick } from "../../desktop/settings/quick-launch/source.ts";
import { shellIcons } from "../../icons/mod.ts";
import { windowSlots } from "../../plugins/window-slots.ts";
import { PanelActions, RightSidebar } from "../../shell/right-sidebar.tsx";
import type { WorkspacesPanelProps } from "../../shell/workspaces-panel.tsx";
import type { SlotWorkspace } from "../kinds/kind.ts";
import type { ProjectView, WorkspaceSource } from "../source.ts";
import type { SourceControlPanelDeps } from "../source-control/panel.tsx";
import type { BuiltinPanelDef } from "./builtin-panels.tsx";
import type { PanelSession } from "./panel-types.ts";
import { pluginPanel } from "./plugin-panel.tsx";
import type { ExplorerPanelProps } from "./project-sidebar.tsx";
import type { RunRow } from "./run-list.tsx";

export type SidebarKind = "project" | "home" | "app";

/** panel이 그릴 때 쓰는 것. workspace 종류마다 있는 칸이 다르고, 없는 종류의 panel은 목록에서 걸러져 읽히지 않는다. */
export interface SidebarCtx {
  readonly kind: SidebarKind;
  /** plugin panel이 받는 workspace. */
  readonly workspace: SlotWorkspace;
  /** 이 컴퓨터의 shell host가 닿는 workspace다(file panel). 안 주면 닿는다. */
  readonly here?: boolean;
  /** Jobs panel의 통로. 없으면 Jobs panel을 두지 않는다. */
  readonly jobs?: JobsSource;
  /** Jobs panel의 줄과 [Open all jobs]. Jobs 탭을 연다. */
  readonly onOpenJobs: () => void;
  readonly project: {
    readonly view: ProjectView | null;
    readonly source: WorkspaceSource;
    readonly explorer: Omit<ExplorerPanelProps, "project" | "source">;
    readonly onOpenArtifact: (name: string) => void;
    /** Workflows 줄을 누르면 그 workflow의 탭을 연다. */
    readonly onOpenWorkflow: (workflow: string, name: string) => void;
    /** 일회성 workflow 실행 줄을 누르면 그 instance 전용 desk/탭을 연다. */
    readonly onOpenWorkflowInstance?: (item: {
      readonly id: string;
      readonly workflow: string;
      readonly title?: string | null;
      readonly input: string;
    }) => void;
    /** 보이는 desk가 workflow의 것이면 그 이름. Workflows 줄이 강조한다. */
    readonly activeWorkflow?: string;
    /** workflow를 만들어 달라고 말할 이 project의 lophn 대화를 연다. agent 탭을 열 수 없는 창에는 없다. */
    readonly onNewWorkflow?: () => void;
    /** Source Control 패널의 통로와 창 상태. 없으면 그 panel을 두지 않는다. */
    readonly sourceControl?: SourceControlPanelDeps;
  } | null;
  readonly home: WorkspacesPanelProps | null;
  readonly app: {
    readonly id?: string;
    readonly onOpenArtifact?: (name: string) => void;
    readonly runs: readonly RunRow[];
    readonly onRunSession: (session: PanelSession) => void;
  } | null;
}

export interface SidebarPanel {
  readonly key: string;
  readonly label: string;
  readonly icon: LucideIcon;
  /** 앱 sidebar panel이면 그 앱. icon 대신 앱 icon을 그린다. */
  readonly app?: string;
  /** 앱 sidebar panel의 기계(이 컴퓨터는 null). */
  readonly machine?: MachineRef;
  readonly kinds: readonly SidebarKind[];
  /** 조건이 있는 panel(Jobs). 없으면 kinds에 들면 늘 있다. */
  readonly available?: (ctx: SidebarCtx) => boolean;
  readonly render: (ctx: SidebarCtx) => ReactNode;
}

export const appPanelKey = (app: string, screen: string) =>
  `app:${app}:${screen}`;

/** 앱 sidebar panel의 view를 숨겨 두는 보관 key. 탭 key가 아니라 창이 떠날 때까지 산다. */
export const SIDEBAR_KEEP_PREFIX = "sidebar:";

function AppSidebarBody(props: {
  app: string;
  release: string;
  screen: string;
  label: string;
}) {
  const deps = useAppViews();
  const workspace = useAppWorkspace();
  // 앱 화면이 useTabHead로 올린 머리 줄은 panel 머리 줄의 단추 자리에 그린다(card 칸이 없는 자리라 여기가 받는다).
  const [head, setHead] = useHeadSlot();
  const notRunning = useNotRunningFailure(props.app, props.label);
  if (deps === null) return null;
  return (
    <RightSidebar
      title={props.label}
      panel={appPanelKey(props.app, props.screen)}
    >
      <PanelActions>
        <HeadControls spec={head} />
      </PanelActions>
      <HeadSlotScope set={setHead}>
        <EmbeddedView
          views={deps.views}
          app={props.app}
          mode="live"
          release={props.release}
          screen={props.screen}
          place="sidebar"
          workspace={workspace}
          label={props.label}
          keepKey={`${SIDEBAR_KEEP_PREFIX}${props.app}:${props.screen}`}
          tabHead
          renderFailure={notRunning.renderFailure}
          onState={notRunning.onOpened}
        />
      </HeadSlotScope>
    </RightSidebar>
  );
}

/** 설치된 앱의 `sidebar` 자리 화면 가운데 사람이 끄지 않은 것. 앱이 지워졌거나 화면이 없어졌으면 빠진다. */
function appPanels(
  off: readonly SidebarPanelPick[],
  read: ScreensRead | null,
): readonly SidebarPanel[] {
  if (read === null || !read.ok) return [];
  return read.value.flatMap((app: AppScreens) =>
    app.screens.flatMap((screen) => {
      const pick = { app: app.app, screen: screen.key };
      if (!screen.places.includes("sidebar")) return [];
      if (
        off.some((item) => item.app === pick.app && item.screen === pick.screen)
      )
        return [];
      return [
        {
          key: appPanelKey(pick.app, pick.screen),
          label: screen.label,
          icon: shellIcons.app,
          app: pick.app,
          machine: null,
          kinds: ["project", "home", "app"],
          render: () => (
            <LocalMachineScope key={appPanelKey(pick.app, pick.screen)}>
              <AppSidebarBody
                app={pick.app}
                release={app.release}
                screen={pick.screen}
                label={screen.label}
              />
            </LocalMachineScope>
          ),
        } satisfies SidebarPanel,
      ];
    }),
  );
}

/**
 * 지금 workspace 종류의 panel 목록. 내장 panel(slot `shell.sidebar_panel`의 내장 등록, 서는 순서가 지금 순서다), 앱 sidebar panel,
 * plugin panel 순서다.
 */
export function sidebarPanelsFor(
  ctx: SidebarCtx,
  off: readonly SidebarPanelPick[],
  screens: ScreensRead | null,
): readonly SidebarPanel[] {
  const registrations = windowSlots.resolve("shell.sidebar_panel");
  const builtin = registrations
    .filter((one) => one.owner.kind === "builtin")
    .map((one): SidebarPanel => {
      const def = one.render as BuiltinPanelDef;
      return { ...def, label: t(def.labelKey) };
    });
  const plugins = registrations
    .filter((one) => one.owner.kind !== "builtin")
    .map(pluginPanel);
  return [...builtin, ...appPanels(off, screens), ...plugins].filter(
    (panel) =>
      panel.kinds.includes(ctx.kind) && (panel.available?.(ctx) ?? true),
  );
}
