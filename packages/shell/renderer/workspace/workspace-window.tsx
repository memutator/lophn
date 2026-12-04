import { t } from "@lophn/i18n";
import { Toast, ToastStack } from "@lophn/ui/overlay";
import { Icon } from "@lophn/ui/primitives";
import { iconPixels, useObservedSize } from "@lophn/ui/shared";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { HOME_TERMINAL_PROJECT } from "../../../protocol/coding-agent/terminals.ts";
import {
  type AgentRuntime,
  isHarnessRuntime,
  LOPHN_AGENT_NAME,
} from "../../../protocol/lophn-agent/agent-values.ts";
import { codingBuiltinOf } from "../../../protocol/lophn-agent/workspaces.ts";
import type {
  ProjectCommand,
  ProjectCommandRun,
} from "../../../protocol/projects/project-commands.ts";
import {
  APP_PANEL,
  type Command,
  KEYBINDINGS,
  projectCommandBindingId,
} from "../../../protocol/shell/keybindings.ts";
import {
  type DetachedEvent,
  type LophnDetachedApi,
  slimDetachedTab,
  type TabTransfer,
} from "../../ipc/detached.ts";
import type { AppDetailSource } from "../app-frame/app-detail/source.ts";
import { AppTabIcon } from "../app-frame/app-icon.tsx";
import { useAppRuns } from "../app-frame/app-runs.ts";
import { AppWorkspaceProvider } from "../app-frame/app-views.tsx";
import { ViewKeepsProvider } from "../app-frame/embedded-view.tsx";
import { localTabMachine } from "../app-frame/machine-app-source.ts";
import {
  WebviewHostProvider,
  WebviewLayer,
} from "../app-frame/webview-host.tsx";
import { useWorkspaceViews } from "../app-frame/workspace-views.tsx";
import type { AppsSource } from "../apps/source.ts";
import { useBookmarks } from "../browser/bookmarks.ts";
import { useBrowserApi } from "../browser/browser-api.tsx";
import { Favicon } from "../browser/favicon.tsx";
import { useBrowserProfiles } from "../browser/profiles.tsx";
import { useCommands, useWindowCommands } from "../commands/react.tsx";
import type { AgentTabSourceFactory } from "../conversation/agent-tab-source.ts";
import { useStateChanged } from "../desktop/connection/core-read.ts";
import { runToastAction } from "../desktop/connection/toasts/toast-actions.ts";
import { InboxNamesProvider } from "../desktop/connection/waiting/names.ts";
import type { JobsSource } from "../desktop/jobs/source.ts";
import {
  machineItemOf,
  useMachineGrant,
  useMachinesView,
} from "../desktop/machines/context.tsx";
import { OnlyHere } from "../desktop/machines/only-here.tsx";
import {
  LocalMachineScope,
  MachineScope,
  useHostMachine,
  useMachineData,
  useScopeMachine,
} from "../desktop/machines/scope.tsx";
import { TabScope } from "../desktop/machines/tab-scope.tsx";
import {
  useOpenPalette,
  usePaletteEnv,
  usePaletteScope,
} from "../desktop/palette/host.tsx";
import {
  focusTab,
  topFloat,
  workspaceScope,
} from "../desktop/palette/workspace-scope.ts";
import type { NewSessionStart } from "../desktop/router.ts";
import { useCodingPrefs } from "../desktop/settings/connections/prefs-store.tsx";
import { paneLabel, type SettingsPane } from "../desktop/settings/model.ts";
import { useShellPrefs } from "../desktop/settings/shell/store.tsx";
import type { ProjectsSource } from "../desktop/workspaces/projects/source.ts";
import type { EditorDeps } from "../editor/document-view.tsx";
import {
  type AgentChoice,
  AgentFaceIcon,
} from "../parts/agent-session/agent-session.tsx";
import { OwnerProvider, ownerLookup } from "../parts/agent-session/owner.tsx";
import {
  harnessCommand,
  harnessOfRuntime,
} from "../parts/harnesses/harnesses.ts";
import { useHarnesses } from "../parts/harnesses/use-harnesses.tsx";
import { dotLabel } from "../parts/tab-state-dot/tab-state-dot.tsx";
import { useSlot } from "../plugins/slot.tsx";
import { agentChoices, type HoverItem } from "../shell/agent-sections.tsx";
import {
  type CardPane,
  ContentCard,
  type TabAction,
} from "../shell/content-card.tsx";
import {
  DeskCloseDialog,
  type DeskCloseSummary,
} from "../shell/desk-close-dialog.tsx";
import {
  activeDesk,
  addDesk,
  allTabs,
  applyTabDrop,
  type CloseScope,
  canSplitRight,
  closeDetached,
  closeTab,
  closeTargets,
  cyclePane,
  type Desk,
  defaultWorkspaceLayout,
  deskEntries,
  deskTabs,
  detachTab,
  dirsOf,
  dockTabs,
  entryKey,
  findTab,
  focusLeaf,
  groupKey,
  groupOf,
  isBundle,
  leavesOf,
  MAIN_DESK,
  mapLayoutTabs,
  membersOf,
  mergeDeskIntoMain,
  moveTab,
  openDetachedTab,
  openTab as openTabInDesk,
  paneStackOf,
  pinTab,
  placeTabInDesk,
  reattachTab,
  removeDesk,
  removeWorkflowDesk,
  renameDesk,
  selectTab,
  setActiveDesk,
  setGroupLabel,
  setRatio,
  splitPartner,
  splitTab,
  stepTab,
  swapTabs,
  type TabDragItem,
  type TabDropHit,
  type TabDropState,
  type TabItem,
  tabDropState,
  toggleGroupCollapsed,
  ungroup,
  ungroupTab,
  updateDesk,
  type WorkspaceLayout,
  type WorkspaceRef,
  whereInDesk,
  workspaceKey,
} from "../shell/desk-model.ts";
import { type DeskOption, DeskSwitcher } from "../shell/desk-switcher.tsx";
import { FloatArea } from "../shell/float-layer.tsx";
import {
  FLOATS_MAX,
  floatStackOf,
  newFloatRect,
} from "../shell/float-model.ts";
import {
  type GlobalFloatView,
  useGlobalFloats,
} from "../shell/global-floats/global-floats.tsx";
import { neighborLeaf, type PaneDirection } from "../shell/group-geometry.ts";
import { keepsSavedFile } from "../shell/layout-source.ts";
import {
  type SidebarSession,
  sessionKey,
} from "../shell/left-sidebar-model.ts";
import { layoutDesks } from "../shell/left-sidebar-workspaces.ts";
import { PanelTabs } from "../shell/panel-tabs.tsx";
import { ShellFrame, useSidebarOpen } from "../shell/shell-frame.tsx";
import { type DragHit, TabDragProvider } from "../shell/tab-drag.tsx";
import { TabContextMenu, type TabMenuState } from "../shell/tab-menu.tsx";
import {
  type StripEntry,
  type StripTab,
  TabStrip,
} from "../shell/tab-strip.tsx";
import {
  TabsCloseDialog,
  type TabsCloseRow,
} from "../shell/tabs-close-dialog.tsx";
import { Taskbar } from "../shell/taskbar/taskbar.tsx";
import type { TrayLaunchers } from "../shell/tray/launcher-button.tsx";
import { TrayHost } from "../shell/tray/tray.tsx";
import { useTrayMemory } from "../shell/tray/tray-memory.tsx";
import { useMachineLists } from "../shell/use-left-sidebar.ts";
import { type TerminalDeps, terminalLive } from "../terminal/deps.ts";
import {
  instanceTitle,
  workflowInstanceDeskStatus,
} from "../workflow/model.ts";
import { NewTabMenu } from "./add-tab-menu.tsx";
import {
  agentOf,
  draftKeyOf,
  sessionOf,
  workspaceOf,
  worktreeOf,
} from "./agent/tab-fields.ts";
import { lophnIdAt } from "./agents/agent-key.ts";
import { panelChoices, useScreensRead } from "./app-panel-tab.tsx";
import { focusTabBody } from "./focus-tab.ts";
import {
  announceHanded,
  canDropOn,
  canHand,
  HandSessionsContext,
  type HandTarget,
  handTab,
  handTargets,
  reportState,
  takeBack,
} from "./hand.ts";
import {
  distinctAgentTab,
  openAgent,
  type SessionTabOpen,
} from "./kinds/agent.tsx";
import { openAgents } from "./kinds/agents.tsx";
import { openAppDetail } from "./kinds/app-detail.tsx";
import { newKey, openAppPanelTab } from "./kinds/app-panel.tsx";
import {
  appScreenKey,
  appScreenTab,
  openAppScreen,
} from "./kinds/app-screen.tsx";
import { openArtifact } from "./kinds/artifact.tsx";
import { openBrowserTab, shownProfile } from "./kinds/browser.tsx";
import { openFile } from "./kinds/document-editor.tsx";
import { openGitDiff } from "./kinds/git-diff.tsx";
import type { TabHost } from "./kinds/host.ts";
import { openInbox } from "./kinds/inbox.tsx";
import { openJobs } from "./kinds/jobs.tsx";
import { isThisComputerOnly, slotWorkspaceOf } from "./kinds/kind.ts";
import { openPages } from "./kinds/page-view.tsx";
import { pluginTabItems } from "./kinds/plugin-kind.tsx";
import { openProjectSettings } from "./kinds/project-settings.tsx";
import { tabKindOf } from "./kinds/registry.ts";
import { openSearchShortcut } from "./kinds/search.tsx";
import { openSettingsTab, settingsPaneOf } from "./kinds/settings.tsx";
import {
  openTerminal as openTerminalTab,
  syncTerminalTab,
  terminalRefOf,
} from "./kinds/terminal.tsx";
import {
  openWorkflow,
  openWorkflowInstance,
  workflowTab,
} from "./kinds/workflow.tsx";
import { clampFloatRect, hostTabOf } from "./model.ts";
import { NoticeCard } from "./notice-card.tsx";
import { openTabWithGroup } from "./open-policy.ts";
import {
  type ProjectCommandActions,
  ProjectCommandsList,
} from "./project-commands/commands-menu.tsx";
import { createProjectCommandsSource } from "./project-commands/source.ts";
import {
  isCommandActive,
  type ProjectCommandGroup,
  projectCommandTabKey,
  useProjectCommandsState,
  useRemoteProjectCommandGroups,
} from "./project-commands/use-project-commands.ts";
import { showProjectSettingsTopic } from "./project-settings/project-settings-page.tsx";
import { openProjectLophn } from "./reactions/project-lophn.ts";
import { useToastHandler } from "./reactions/toast-handler.ts";
import { CrumbBrowse } from "./sidebar/crumb-browse.tsx";
import type { TabAwareResult } from "./sidebar/explorer.tsx";
import {
  movedTab,
  placedIn,
  putTab,
  sessionTab,
  tabMachineOf,
} from "./sidebar/move-tab.ts";
import {
  findTerminalTabByRef,
  sessionAgentTarget,
  sessionAtWorkspace,
  sessionWorkflowDesk,
} from "./sidebar/panel-sessions.ts";
import {
  SIDEBAR_KEEP_PREFIX,
  type SidebarCtx,
  type SidebarKind,
  sidebarPanelsFor,
} from "./sidebar/sidebar-panels.tsx";
import { usePanelTerminals } from "./sidebar/use-panel-terminals.ts";
import type { SidebarRowDrops } from "./sidebar/workspace-left-sidebar.tsx";
import { WorkspaceLeftSidebar } from "./sidebar/workspace-left-sidebar.tsx";
import type {
  FileRow,
  ProjectView,
  ReadResult,
  WorkflowEntryView,
  WorkflowInstanceSummaryView,
  WorkspaceSource,
} from "./source.ts";
import { createSourceControlStore } from "./source-control/store.ts";
import { TabBoundary } from "./tab-boundary.tsx";
import { surfaceApi, useSurfaceRequests } from "./use-surface-requests.ts";
import { useTabHostSlices } from "./use-tab-host-slices.ts";
import {
  dismissedRunKey,
  dismissedSessionKey,
  dismissedTerminalKey,
  planWorkflowDeskSync,
} from "./workflow-desk-sync.ts";
import styles from "./workspace-window.module.css";
import type { BranchTagInfo } from "./worktrees/branch-tag.tsx";
import {
  CheckoutPicker,
  type CheckoutPickerModel,
} from "./worktrees/checkout-picker.tsx";
import { type WorktreeUi, WorktreeUiContext } from "./worktrees/context.tsx";
import { useWorktreeDialogs } from "./worktrees/dialogs.tsx";
import {
  type CheckoutRef,
  checkoutKey,
  createSourceControlSource,
} from "./worktrees/source.ts";
import { useMainBranches } from "./worktrees/use-main-branch.ts";
import {
  branchLabelOf,
  changedCountOf,
  useProjectWorktrees,
} from "./worktrees/use-worktrees.ts";

/** 이 창이 보일 수 있는 workspace: Home, project, 앱. */
export type WindowWorkspace = WorkspaceRef;

export interface WorkspaceWindowProps {
  /**
   * Home이면 project 폴더가 필요한 것(Explorer, workflow, project settings)이 없고(터미널은 사람의 home 폴더에서 열린다) Workspaces·Jobs panel이 오른쪽에 선다.
   * 앱이면 폴더 대신 앱 화면 탭이 있고 오른쪽에 Logs panel이 선다.
   * 창은 workspace마다 새로 mount된다(부르는 쪽이 key로 가른다).
   */
  workspace: WindowWorkspace;
  source: WorkspaceSource;
  /** 창 폭. 테스트가 고정하고 화면은 관측값을 넘긴다. */
  windowWidth: number;
  /** Home으로 간다. */
  onHome: () => void;
  /** card 위에 얹는 안내(core 연결이 끊긴 알림). */
  notice?: ReactNode;
  /** Settings 탭을 열라는 바깥 요청(전역 팔레트, OS intent, 전역 float, `#settings`). 새 객체마다 한 번 연다. */
  openSettingsTab?: { readonly pane?: SettingsPane };
  /** sidebar Jobs panel, Jobs overlay, Jobs 탭의 통로. 없으면 sidebar 항목을 두지 않고 Jobs overlay는 줄이 바로 탭을 연다. */
  jobs?: JobsSource;
  /** 파일 탭의 읽기·편집 통로. 없으면 파일 탭은 자리표시다. */
  editor?: EditorDeps;
  /** 터미널 탭 통로. 없으면 터미널 열기 항목을 두지 않는다. */
  terminal?: TerminalDeps;
  /**
   * 창의 터미널. 터미널 탭이 없는 Home·앱 창의 sidebar도 다른 workspace의 coding agent 터미널을 이것으로 알고 닫는다.
   * 없으면 `terminal`이다.
   */
  windowTerminal?: TerminalDeps;
  /** detached 창 통로. 없으면 Detach 항목과 단추를 두지 않는다. */
  detached?: LophnDetachedApi;
  /** 앱 공간으로 연다. `machine`은 다른 기계의 앱일 때 그 기계다. 없으면 패널을 못 여는 앱에는 안내 글만 둔다. */
  onOpenApp?: (app: string, machine?: string) => void;
  /** 왼쪽 sidebar의 앱 목록과 Create app의 통로. 없으면 앱 줄과 Create app이 없다. */
  apps?: AppsSource;
  /** 왼쪽 sidebar에서 다른 workspace(다른 기계의 Home, project, 앱)로 간다. 이 컴퓨터의 Home은 onHome이다. */
  onWorkspace?: (workspace: WorkspaceRef) => void;
  /** 왼쪽 sidebar의 다른 workspace 줄의 session. 그 workspace로 가서 연다. `machine`은 session의 기계가 그 workspace의 기계가 아닐 때다. */
  onSessionAt?: (
    workspace: WorkspaceRef,
    session: string,
    machine?: string,
  ) => void;
  /** 왼쪽 sidebar의 다른 workspace 줄의 터미널(다른 기계 coding agent 포함). 그 workspace로 가서 연다. */
  onTerminalAt?: (workspace: WorkspaceRef, terminal: string) => void;
  /** Create app으로 만든 앱의 앱 공간으로 간다. */
  onNewApp?: (app: string) => void;
  /** project 등록(이름·폴더)을 고치는 통로. Home의 Workspaces panel이 쓰는 것과 같다. 없으면 settings 탭의 General을 쓸 수 없다. */
  projects?: ProjectsSource;
  /**
   * Agent 탭이 agent 하나의 통로를 얻는 함수(agentViewSource). 없으면
   * Agent 탭을 열지 않고 이미 열린 Agent 탭은 준비되지 않았다는 안내만 보인다. WorkspaceSource에 두지 않는 까닭: source.ts는 core 통로를 부르는 순수 `.ts`
   * 모듈들이 type으로 읽는데 이 type은 화면 부품(`.tsx`)의 view 값을 끌고 와 그 모듈들의 시험이 css import에서
   * 막힌다. core 구현(agent-tab-core-source.ts의 factory)은 entry(`.tsx`)가 여기에 넘긴다.
   */
  agentViewSource?: AgentTabSourceFactory;
  /** 처음 열 때 한 번 열 session(다른 project의 session toast). */
  session?: string;
  /** `session`이 이 workspace의 기계가 아닌 기계의 것이면 그 기계. 탭이 그 기계를 달고 열린다. */
  sessionMachine?: string;
  /** 앱 workspace의 App details 탭을 여는 통로. 없으면 workspace 설정 줄이 없다. */
  appDetail?: AppDetailSource;
  /** 처음 열 때 한 번 이 workspace의 lophn을 연다. 앱 workspace는 앱 화면과 붙인 split으로 연다. */
  startLophn?: true;
  /** 처음 열 때 한 번 새 session을 연다(다른 workspace 줄의 +나 그 hover 목록으로 왔다). */
  startSession?: NewSessionStart;
  /** 처음 열 때 한 번 이 workspace의 설정 탭을 연다(다른 workspace 줄의 설정 단추로 왔다). */
  startSettings?: true;
  /** 왼쪽 sidebar 다른 workspace 줄의 +와 hover 목록. 그 workspace로 가서 새 session을 연다. */
  onNewSessionAt?: (workspace: WorkspaceRef, start: NewSessionStart) => void;
  /** 왼쪽 sidebar 다른 workspace 줄의 설정 단추. 그 workspace로 가서 설정 탭을 연다. */
  onSettingsAt?: (workspace: WorkspaceRef) => void;
  /** 알림 요청마다 한 번 고를 터미널. 같은 terminal을 다시 눌러도 새 요청이다. */
  revealTerminal?: { readonly terminal: string };
  /** 처음 열 때 한 번 열 파일. path는 디스크의 절대 경로다. */
  open?: { readonly path: string; readonly line?: number };
}

interface Loaded {
  readonly project: ProjectView | null;
  readonly files: readonly FileRow[];
  readonly failed: boolean;
}

const EMPTY_LOADED: Loaded = { project: null, files: [], failed: false };
const CLOSED_TABS_MAX = 10;
const SAVE_RETRY_MS = 10_000;
// 작업대가 주인인 command id. 단축키 표에 있는 것 중 context가 있는 줄(agent·terminal·browser)과
// 팔레트가 여는 줄은 다른 화면이 올린다. app.panel은 표에 줄이 없어 따로 올린다.
const WORKSPACE_COMMANDS: readonly Command[] = [
  ...new Set(
    KEYBINDINGS.filter(
      (binding) =>
        binding.context === undefined &&
        binding.command !== "palette.open" &&
        binding.command !== "home.open",
    ).map((binding) => binding.command as Command),
  ),
];

// context menu와 같은 일인 command. 새 길을 만들지 않고 runTabAction을 부른다.
const TAB_ACTIONS = {
  "tab.rename": "rename",
  "tab.close-others": "close-others",
  "tab.close-right": "close-right",
  "tab.close-saved": "close-saved",
  "tab.close-all": "close-all",
  "tab.keep-open": "keep-open",
  "tab.copy-path": "copy-path",
  "tab.copy-relative-path": "copy-relative-path",
  "tab.reveal": "reveal",
  "tab.float": "float",
  "tab.detach": "detach",
  "pane.unstack": "unstack",
  "pane.remove": "split-remove",
  "pane.unsplit": "unsplit",
  "pane.close-others": "close-pane-others",
  "pane.close-group": "close-group",
} as const satisfies Partial<Record<Command, TabAction>>;

// OS 파일 선택기. 창에 통로가 없으면 Document 항목을 두지 않는다.
function filePicker(): (() => Promise<string | null>) | undefined {
  const bridge = (
    globalThis as {
      lophnFolders?: {
        pickFile(): Promise<{ ok: boolean; path?: string | null }>;
      };
    }
  ).lophnFolders;
  if (!bridge || typeof bridge.pickFile !== "function") return undefined;
  return async () => {
    const reply = await bridge.pickFile();
    return reply.ok ? (reply.path ?? null) : null;
  };
}

// 창 폭이 이보다 좁으면 sidebar를 접은 채 시작한다.
const LEFT_OPEN_MIN = 640;
const RIGHT_OPEN_MIN = 1024;
// 이동 기록의 상한.
const TRAIL_MAX = 50;

interface Stop {
  readonly desk: string;
  readonly key: string | null;
  /** 칸의 focus tab key(group이 아니면 칸의 tab). */
  readonly focus: string | null;
}

const sameStop = (a: Stop, b: Stop) =>
  a.desk === b.desk && a.key === b.key && a.focus === b.focus;

// workspace(Home, project, 앱) 창. 새 shell 틀(title bar의 desk 단추·tab 줄, 가운데 card, float 층, 양쪽 sidebar)에 desk 하나를 그린다.
// Home과 앱은 project가 없어(projectId null) 폴더가 필요한 부분을 건너뛴다.
//
// workspace의 기계는 `workspace.machine`이 정하고(없으면 범위의 기계, 곧 이 컴퓨터) 본문은 그 기계의
// 범위에서 그린다. 범위는 이 한 곳에서만 workspace에서 나온다: 다른 기계의 workspace를 여는 쪽은 `machine`을 단 ref만 넘긴다.
// 그 workspace의 통로(props의 source 등)는 여는 쪽이 그 기계의 묶음에서 꺼내 넘긴다.
export function WorkspaceWindow(props: WorkspaceWindowProps) {
  const scope = useScopeMachine();
  const machine = props.workspace.machine ?? scope;
  return machine === scope ? (
    <WorkspaceBody {...props} />
  ) : (
    <MachineScope machine={machine}>
      <WorkspaceBody {...props} />
    </MachineScope>
  );
}

function WorkspaceBody(props: WorkspaceWindowProps) {
  const { workspace, source, windowWidth, onHome, terminal } = props;
  const windowTerminal = props.windowTerminal ?? terminal;
  const projectId = workspace.kind === "project" ? workspace.id : null;
  const appId = workspace.kind === "app" ? workspace.id : null;
  const isHome = workspace.kind === "home";
  const isApp = appId !== null;
  const workspaceId = workspaceKey(workspace);
  const browserApi = useBrowserApi();
  const browserProfiles = useBrowserProfiles();
  const surface = surfaceApi();
  // 이 workspace의 기계(범위). 갈래는 기계가 아니라 그 기계 묶음의 능력으로 본다: 이 컴퓨터의 shell host나 기기가 부를 수 없는
  // 관리 route가 필요한 것(설정, Agents)은 `here`, 앱 화면은 `appViews`가 있어야 선다.
  // chrome(오른쪽 sidebar 앱 panel, tray, 작업 표시줄)은 이 컴퓨터의 작업 환경이라 기계와 상관없이 이 컴퓨터 범위로 그린다(`remote.md`).
  const { machine, machineData } = useHostMachine();
  const data = useMachineData();
  const machinesView = useMachinesView();
  const thisComputer = machinesView?.thisComputer?.id ?? null;
  // plugin이 panel·탭 kind·command를 더하거나 빼면 panel 목록, 탭 줄 이름, + menu를 다시 그린다(registry 하나의 구독이 셋을 덮는다).
  const tabKinds = useSlot("shell.tab_kind");
  useSlot("shell.sidebar_panel");
  const machineLists = useMachineLists();
  // 이 project의 worktree. Explorer 가지, Source Control 대상, + 메뉴 고르기, 탭 꼬리표가 같은 목록을 본다.
  const projectWorktrees = useProjectWorktrees(
    projectId === null ? null : data,
    projectId,
  );
  // 창의 view 보관이 있으면 화면 그릇이 이 창보다 오래 산다: 떠나도 살려 둘 page가 다시 load되지 않는다.
  const workspaceViews = useWorkspaceViews();
  const pool = useMemo(
    () => workspaceViews?.views.acquire(workspace) ?? null,
    [workspaceViews, workspaceId],
  );
  const bookmarkList = useBookmarks();
  // Agent 탭의 통로. 없으면 Agent 탭을 열지 않는다.
  const agentViewSource = props.agentViewSource;
  const [loaded, setLoaded] = useState<Loaded>(EMPTY_LOADED);
  // Explorer가 보이는 연결 폴더. 화면 상태일 뿐이라 저장하지 않는다. 터미널도 이 폴더에서 열린다.
  const [explorerRoot, setExplorerRoot] = useState<string | undefined>();
  const {
    sidebarAgents,
    sessionStates,
    sessionTitles,
    agentView,
    agents,
    agentTabs,
    appViews,
    keeps,
    webviews,
  } = useTabHostSlices({
    workspace,
    source,
    agentViewSource,
    machines: machineLists.lists,
    terminalStore: terminal?.store,
    host: () => host,
    onSettings: (pane) => onSettings(pane),
    pool,
  });
  const sessionIds = sessionStates.map((entry) => entry.session).join();
  // 배치를 다 읽은 workspace. 시작 route는 이 workspace의 배치가 선 뒤에 연다.
  const [readyWorkspace, setReadyWorkspace] = useState<string | null>(null);
  // desk 단추의 workflow 목록. null은 아직 안 읽었거나 읽는 중이다. 실패와 읽는 중에는 합치지 않는다.
  const [workflowList, setWorkflowList] = useState<ReadResult<
    readonly WorkflowEntryView[]
  > | null>(null);
  // title bar DeskSwitcher가 workflow instance desk별 진행 상태와 제목을 보일 때 쓰는 실행 중 instance 목록.
  const [runningWorkflows, setRunningWorkflows] = useState<
    readonly WorkflowInstanceSummaryView[]
  >([]);
  const runningWorkflowsRef = useRef(runningWorkflows);
  runningWorkflowsRef.current = runningWorkflows;
  // desk마다 tab 줄·split·float·detached가 하나씩 있다. 화면이 그리고 고치는 것은 보이는 desk뿐이다.
  const [layout, setLayout] = useState<WorkspaceLayout>(defaultWorkspaceLayout);
  const desk = activeDesk(layout);
  // 새 탭 메뉴의 앱 panel 목록는 이 컴퓨터에 설치된 앱 목록과 맞춰 그린다.
  const hereAppViews = machineData(null).appViews;
  const panelApps = useScreensRead(
    hereAppViews?.screens !== undefined,
    null,
  ).read;
  const { prefs: shellPrefs } = useShellPrefs();
  const { coding: codingPrefs } = useCodingPrefs();
  const harnesses = useHarnesses();
  // 모든 workspace에 사는 전역 float. 앱 panel을 desk에 dock하거나 다시 띄운다.
  const globalFloats = useGlobalFloats();
  // Settings 탭을 연다. 이미 떠 있는(float) Settings 탭이 있으면 그 패널을 펴고 항목을 맞춘다.
  const onSettings = (pane?: SettingsPane) => {
    const floated = globalFloats.floats.find(
      (item) => item.tab.kind === "settings",
    );
    if (floated !== undefined) {
      if (pane !== undefined) {
        globalFloats.patch(floated.key, (current) => ({
          fields: { ...current.fields, pane },
        }));
      }
      globalFloats.expand(floated.key);
      return;
    }
    openSettingsTab(hostRef.current, pane);
  };
  // 이 workspace에서 나온 float의 key. 그 page·view·터미널 화면은 이 workspace의 그릇에 살아 layout에 없어도 놓지 않는다.
  // 문자열로 접어 float이 움직여도 다시 돌지 않게 한다.
  const floatKeyList = globalFloats.floats
    .filter((item) => workspaceKey(item.workspace) === workspaceId)
    .map((item) => item.key)
    .join("\n");
  const floatKeys = useMemo(
    () => (floatKeyList === "" ? [] : floatKeyList.split("\n")),
    [floatKeyList],
  );
  const floatTerminalList = globalFloats.floats
    .filter(
      (item) =>
        item.tab.kind === "terminal" &&
        workspaceKey(item.workspace) === workspaceId,
    )
    .map((item) => item.key)
    .join("\n");
  const globalTerminals = useMemo(
    () => (floatTerminalList === "" ? [] : floatTerminalList.split("\n")),
    [floatTerminalList],
  );
  const [leftOpen, setLeftOpen] = useSidebarOpen(
    "left",
    windowWidth >= LEFT_OPEN_MIN,
  );
  const [rightOpen, setRightOpen] = useSidebarOpen(
    "right",
    windowWidth >= RIGHT_OPEN_MIN,
    workspaceId,
  );
  // 고른 panel의 key. 목록에 없으면(앱이 지워졌거나 다른 workspace 종류) 목록의 첫 panel이다.
  const [panel, setPanel] = useState<string>("");
  // Source Control 패널의 창 상태(체크아웃마다 커밋 초안·보기 모양·접힘, 활성 탭 대신 보이라고 한 체크아웃). project를 바꾸면 새로 시작한다.
  const scStore = useMemo(() => createSourceControlStore(), [workspaceId]);
  // "Show in Source Control"·"View in Source Control". 활성 탭의 체크아웃이 바뀔 때까지 그 체크아웃을 보인다.
  const showInSourceControl = (checkout: CheckoutRef) => {
    setPanel("source-control");
    setRightOpen(true);
    scStore.hold(checkout);
  };
  // 떠 있는 안내(읽기 실패)를 닫은 상태.
  const [noticesHidden, setNoticesHidden] = useState(false);
  const hideNotices = () => setNoticesHidden(true);
  // layout 저장 안내. blocked는 읽지 못한 저장 값을 덮지 않으려고 저장을 끈 것, failed는 쓰기가 거절된 것이다.
  const [layoutNotice, setLayoutNotice] = useState<"blocked" | "failed" | null>(
    null,
  );
  const [layoutHidden, setLayoutHidden] = useState<typeof layoutNotice>(null);
  // 전역 float 저장이 거절된 것도 같은 안내로 보인다.
  const layoutNow = layoutNotice ?? (globalFloats.saveFailed ? "failed" : null);
  const layoutShown = layoutNow === layoutHidden ? null : layoutNow;
  const deskCount = useRef(0);
  // float 층(창 몸통 전체)의 크기. 패널 rect의 기준이다. 0이면 못 잰 것과 같다(0x0으로 가둔 rect는 저장이 거절된다).
  const floatRef = useRef<HTMLDivElement>(null);
  const floatSize = useObservedSize(floatRef);
  const stageSize =
    floatSize !== undefined && floatSize.width > 0 && floatSize.height > 0
      ? floatSize
      : undefined;

  // 앱 workspace의 이름. 앱 화면 탭 제목과 crumb이 쓴다.
  const [appName, setAppName] = useState<string | undefined>();
  useEffect(() => {
    if (appId === null || props.apps === undefined) return;
    let live = true;
    void props.apps.get(appId).then((read) => {
      if (live && read.ok && read.value !== null) setAppName(read.value.name);
    });
    return () => {
      live = false;
    };
  }, [appId, props.apps]);
  // 앱 workspace를 처음 열면(저장된 layout이 없으면) Main desk에 앱 화면 탭이 고른 채 있다. 앱 화면이 없는 기계는 빈 desk다.
  const freshLayout = (): WorkspaceLayout => {
    const base = defaultWorkspaceLayout();
    return appId === null || data.appViews === null
      ? base
      : updateDesk(base, base.active, (item) =>
          openTabInDesk(item, appScreenTab(appId, "")),
        );
  };

  useEffect(() => {
    let live = true;
    // project와 파일 목록은 배치를 기다리게 하지 않는다. 파일 목록은 큰 project에서 느리고 팔레트만 쓴다.
    if (projectId !== null) {
      void source.project(projectId).then((project) => {
        if (!live) return;
        setLoaded((now) => ({
          ...now,
          project: project.ok ? project.value : null,
          failed: !project.ok,
        }));
      });
      void source.files(projectId).then((files) => {
        // 읽지 못해도 작업대는 그대로 연다.
        if (live && files.ok) {
          setLoaded((now) => ({ ...now, files: files.value }));
        }
      });
    }
    const load = async () => {
      const read = await source.layout.readWorkspaceLayout(workspace);
      if (!live) return;
      // 읽지 못했거나 다른 판인 파일은 source가 덮지 않는다. 이 workspace를 다시 열어 읽힐 때까지 바꾼 배치는 저장되지 않는다.
      if (keepsSavedFile(read)) setLayoutNotice("blocked");
      // Agent·터미널 탭은 layout 파일에 저장하지 않아 이 창 메모리에만 산다(앱을 다시 켜면 복원하지 않는다).
      const restored =
        read.ok && read.layout !== null ? read.layout : freshLayout();
      latestLayout.current = restored;
      loadedLayout.current = true;
      setLayout(restored);
      // 보이는 desk의 detached 창만 연다. 다른 desk의 것은 그 desk로 갈 때 syncDetached가 연다.
      // 거절은 무시한다. conflict는 이미 떠 있는 것이고 나머지는 탭이 layout의 detached로 남는다.
      // 같은 실행 안에서 workspace를 오간 detached terminal은 main의 resume 값으로 PTY에 다시 붙는다.
      for (const item of activeDesk(restored).detached) {
        void props.detached
          ?.open({
            project: workspaceId,
            tab: item.tab,
            transfer: null,
            bounds: item.bounds,
          })
          .catch(() => {});
      }
      setReadyWorkspace(workspaceId);
    };
    void load();
    return () => {
      live = false;
    };
  }, [workspaceId, source]);

  // 이름이나 폴더를 project settings에서 저장하면 crumb과 sidebar가 새 값을 보이게 다시 읽는다.
  const reloadProject = () => {
    if (projectId === null) return;
    void source.project(projectId).then((read) => {
      if (read.ok) setLoaded((now) => ({ ...now, project: read.value }));
    });
  };

  // 비동기 닫기·시작 결과는 그 사이 바뀐 배치에 적용한다.
  const latestLayout = useRef(layout);
  latestLayout.current = layout;
  const latestDesk = () => activeDesk(latestLayout.current);
  // 저장 안 된 변경이 있는 탭: 파일 탭의 편집 session과 Agents 탭의 agent 설정 편집. 탭 줄과 preview 탭 보호가 같은 것을 본다.
  const editorSessions = props.editor?.sessions;
  const isUnsaved = (key: string) =>
    (editorSessions?.isUnsettled(key) ?? false) || agentTabs.isDirty(key);
  const [, redrawUnsaved] = useReducer((count: number) => count + 1, 0);
  // 파일 탭의 읽던 위치. scroll마다 배치 state를 바꾸지 않고 저장만 늦춘다.
  const positions = useRef<
    Record<string, { section: string; scroll_offset: number }>
  >({});
  const positionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 배치를 읽기 전에는 저장하지 않는다. 처음 state인 기본 layout이 저장된 파일을 덮지 않게 한다.
  const loadedLayout = useRef(false);

  const withPosition = (tab: TabItem): TabItem => {
    const position = positions.current[tab.key] ?? tab.readPosition;
    let next =
      position === undefined ? tab : { ...tab, readPosition: position };
    if (next.kind === "agent" && agentView !== null) {
      const session = sessionOf(next);
      const key = session ?? draftKeyOf(next);
      if (key !== null) {
        const text = agentView.drafts.draft(key).text;
        const trimmed = text.trim();
        const {
          draftKey: prevKey,
          draftText: prevText,
          ...rest
        } = next.fields ?? {};
        const nextText = trimmed.length > 0 ? text : undefined;
        if (prevKey !== key || prevText !== nextText) {
          next = {
            ...next,
            fields: {
              ...rest,
              draftKey: key,
              ...(nextText === undefined ? {} : { draftText: nextText }),
            },
          };
        }
      }
    }
    return next;
  };

  const persist = (next: WorkspaceLayout) => {
    if (!loadedLayout.current) return;
    void source.layout
      .saveWorkspaceLayout(workspace, mapLayoutTabs(next, withPosition))
      .then((saved) => {
        if (saved.ok) {
          setLayoutNotice((now) => (now === "failed" ? null : now));
          return;
        }
        if (saved.blocked) return;
        // 거절되면(디스크 가득, 못 씀) 알리고 다음 바뀜이나 기한에 마지막 배치를 다시 쓴다.
        setLayoutNotice((now) => now ?? "failed");
        if (retryTimer.current !== null) return;
        retryTimer.current = setTimeout(() => {
          retryTimer.current = null;
          persistRef.current(latestLayout.current);
        }, SAVE_RETRY_MS);
      });
  };
  const persistRef = useRef(persist);
  persistRef.current = persist;

  // 잦은 바뀜(scroll, 입력)은 저장만 늦춰 한 번에 쓴다.
  const persistLater = () => {
    if (positionTimer.current !== null) {
      clearTimeout(positionTimer.current);
    }
    positionTimer.current = setTimeout(() => {
      positionTimer.current = null;
      persistRef.current(latestLayout.current);
    }, 200);
  };

  const notePosition = (
    key: string,
    position: { section: string; scroll_offset: number },
  ) => {
    positions.current[key] = position;
    persistLater();
  };

  useEffect(
    () => () => {
      if (retryTimer.current !== null) clearTimeout(retryTimer.current);
      if (positionTimer.current === null) return;
      clearTimeout(positionTimer.current);
      positionTimer.current = null;
      persistRef.current(latestLayout.current);
    },
    [],
  );

  // layout에서 사라진 탭의 view를 닫는다. 탭을 닫는 길이 여럿이라 길마다 닫지 않고 차이로 본다.
  // <webview>는 모든 desk의 탭이 사는 동안(보이지 않는 desk 포함) 그대로 두어 desk를 오가도 page가
  // 다시 load되지 않는다. 놓는 것은 탭 key가 layout에서 사라졌을 때뿐이다.
  // layout을 읽기 전에 떠나도 가져온 화면(agent page 포함)을 놓지 않도록 가져온 key로 시작한다.
  const webviewTabKeys = useRef<Set<string>>(new Set(pool?.carried() ?? []));
  // 앞서 떠나며 살려 둔 화면(workspace-views.tsx)은 layout을 읽은 뒤 지금 탭과 맞춘다.
  const carriedKeys = useRef<readonly string[]>(pool?.carried() ?? []);
  // 다른 창으로 넘긴 view(main이 소유를 옮긴 browser popup native view)는 여기서 닫지 않는다.
  const transferredViews = useRef<Set<string>>(new Set());
  useEffect(() => {
    // 배치를 읽기 전의 기본 layout으로 가져온 화면과 view를 놓지 않는다.
    if (readyWorkspace !== workspaceId) return;
    const desks = Object.values(layout.desks);
    const detached = new Set(
      desks.flatMap((item) => item.detached.map((entry) => entry.tab.key)),
    );
    // 다른 desk의 탭도 layout에 있는 동안은 산다. desk를 건너가도 app panel의 view가 이어진다.
    // detached 탭의 <webview>는 그 창이 갖는다. 여기 남기면 page가 두 창에 산다. 앱·artifact view는
    // 넘어가지 않으므로(받는 창이 다시 연다) detached가 되면 보내는 창이 닫는다.
    const allKeys = new Set([
      ...allTabs(layout).map((tab) => tab.key),
      ...floatKeys,
    ]);
    for (const key of keeps.keys()) {
      const session = keeps.lookup<{ view_session: string }>(key)?.session;
      if (
        (!allKeys.has(key) &&
          !key.startsWith(SIDEBAR_KEEP_PREFIX) &&
          pool?.isPendingOpen(key) !== true) ||
        (detached.has(key) &&
          (session === undefined || !transferredViews.current.has(session)))
      ) {
        keeps.release(key);
      }
    }
    const live = new Set([...allKeys].filter((key) => !detached.has(key)));
    // 가져온 화면도 이전 key로 본다. 떠난 사이 탭이 지워졌으면 여기서 놓인다.
    const previous = new Set([
      ...webviewTabKeys.current,
      ...carriedKeys.current,
    ]);
    carriedKeys.current = [];
    for (const key of webviews.keys()) {
      // 앱 view_session처럼 탭 key가 아닌 자리(card·앱 공간)는 그 화면이 닫을 때 놓는다.
      if (previous.has(key) && !live.has(key)) webviews.release(key);
    }
    webviewTabKeys.current = live;
    const terminals = new Set(
      desks
        .flatMap((item) => [...item.tabs])
        .filter((tab) => tab.kind === "terminal")
        .map((tab) => tab.key),
    );
    props.terminal?.displays.retain(
      workspaceId,
      new Set([...terminals, ...globalTerminals]),
    );
  }, [
    layout,
    keeps,
    webviews,
    props.terminal,
    workspaceId,
    readyWorkspace,
    globalTerminals,
    floatKeys,
  ]);
  // 전역 float이 된 터미널의 화면은 이 workspace를 떠나도 전역 층이 그리고 있어 놓지 않는다.
  const globalTerminalsRef = useRef(globalTerminals);
  globalTerminalsRef.current = globalTerminals;
  useEffect(
    () => () =>
      props.terminal?.displays.retain(
        workspaceId,
        new Set(globalTerminalsRef.current),
      ),
    [props.terminal, workspaceId],
  );
  // 떠나면 남은 것을 모두 닫는다. 자식의 cleanup이 부모 뒤에 보관하므로 한 틱 미룬다.
  useEffect(
    () => () => {
      if (pool !== null) {
        // 살려 둘 화면만 두고 나머지를 닫는다. 그릇이 창 것이라 놓지 않은 화면은 숨은 채 남는다.
        pool.leave(() => webviewTabKeys.current);
        return;
      }
      queueMicrotask(() => {
        for (const key of keeps.keys()) keeps.release(key);
      });
    },
    [keeps, pool],
  );

  // detached 창을 보이는 desk에 맞춘다. 창이 없는 key(다른 desk에 있다가 지금 보이게 된 것)는 연다.
  const syncDetached = (next: WorkspaceLayout) => {
    const api = props.detached;
    if (api === undefined) return;
    const items = activeDesk(next).detached;
    void api
      .showOnly({ keys: items.map((item) => item.tab.key) })
      .then(({ missing }) => {
        for (const key of missing) {
          const item = items.find((candidate) => candidate.tab.key === key);
          if (item === undefined) continue;
          // 거절은 무시한다. 복원과 같다.
          void api
            .open({
              project: workspaceId,
              tab: slimDetachedTab(item.tab),
              transfer: null,
              bounds: item.bounds,
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  };

  // layout state를 바꾸는 유일한 길이다. latestLayout도 같이 맞춘다.
  const commit = (next: WorkspaceLayout, save = true, sync = false) => {
    if (next === latestLayout.current) return;
    const switched = next.active !== latestLayout.current.active;
    latestLayout.current = next;
    setLayout(next);
    if (save) persist(next);
    if (switched || sync) syncDetached(next);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  // 보이는 desk를 바꾼다.
  const update = (change: (desk: Desk) => Desk) =>
    commit(
      updateDesk(latestLayout.current, latestLayout.current.active, change),
    );
  // 보이는 desk가 아닐 수 있는 desk를 바꾼다.
  const updateAt = (at: string, change: (desk: Desk) => Desk) =>
    commit(updateDesk(latestLayout.current, at, change));
  const updateRef = useRef(update);
  updateRef.current = update;

  // agent 탭의 이름은 session 제목이 정본이다. 그려진 탭만 이름을 채우면 고르지 않은 탭이 agent 이름으로 남으므로, 모든
  // agent 탭의 이름을 창이 아는 session 제목으로 여기서 맞춘다. 제목을 아직 모르면(첫 말 전, 읽기 전) 빈 이름만 agent
  // 이름으로 채우고, 이미 있는 이름은 건드리지 않는다.
  useEffect(() => {
    const hydrate = (tab: TabItem): TabItem => {
      if (tab.kind === "agent") {
        const session = sessionOf(tab);
        const entry =
          session === null
            ? undefined
            : sessionStates.find((item) => item.session === session);
        const nextAgent =
          agentOf(tab) ??
          entry?.agent ??
          (session !== null ? lophnIdAt(workspace) : null);
        const nextWorkspace =
          workspaceOf(tab) ??
          entry?.workspace?.id ??
          (workspace.kind === "home" ? "home" : workspace.id);
        const knownTitle =
          session === null
            ? undefined
            : sessionTitles.known.get(session)?.title;
        const nextTitle =
          knownTitle && knownTitle.length > 0
            ? knownTitle
            : tab.title === ""
              ? (sidebarAgents.agents.find(
                  (row) => row.assignment === nextAgent,
                )?.name ?? tab.title)
              : tab.title;
        const needsFields =
          (nextAgent !== null && agentOf(tab) !== nextAgent) ||
          workspaceOf(tab) !== nextWorkspace;
        if (nextTitle === tab.title && !needsFields) return tab;
        return {
          ...tab,
          title: nextTitle,
          ...(needsFields
            ? {
                fields: {
                  ...tab.fields,
                  ...(nextAgent === null ? {} : { agent: nextAgent }),
                  workspace: nextWorkspace,
                },
              }
            : {}),
        };
      }
      if (tab.kind === "app_screen" && tab.title === "" && appName) {
        return { ...tab, title: appName };
      }
      return tab;
    };
    const next = mapLayoutTabs(latestLayout.current, hydrate);
    if (next === latestLayout.current) return;
    commit(next, false);
  }, [
    layout,
    sidebarAgents.agents,
    appName,
    sessionTitles.known,
    sessionStates,
    workspace,
  ]);

  // desk를 바꾼다. 저장과 detached 창 맞추기는 commit이 한다.
  const switchDesk = (key: string) =>
    commit(setActiveDesk(latestLayout.current, key));

  // 사라진 workflow의 desk들을 Main으로 합친다(사람이 끝낸 것이 아니라 일이 끝난 것). 합치며 tab이 된 detached 탭의 창은 닫는다.
  const mergeDesks = (gone: readonly Desk[]) => {
    if (gone.length === 0) return;
    const current = latestLayout.current;
    const next = gone.reduce(
      (all, item) => mergeDeskIntoMain(all, item.key),
      current,
    );
    const detachedKeys = (from: WorkspaceLayout) =>
      new Set(
        Object.values(from.desks).flatMap((item) =>
          item.detached.map((entry) => entry.tab.key),
        ),
      );
    const still = detachedKeys(next);
    for (const key of detachedKeys(current)) {
      if (!still.has(key)) void props.detached?.close({ key }).catch(() => {});
    }
    commit(next, true, true);
  };
  // 사라진 workflow 정의의 desk만 Main으로 합친다. 일회성 등 instance 전용 desk는 폴더가 없으므로 건드리지 않는다.
  // `liveRefs`는 목록 항목의 정의 id다(workflow.yaml이 없는 폴더는 이름).
  const mergeVanished = (liveRefs: readonly string[]) =>
    mergeDesks(
      Object.values(latestLayout.current.desks).filter(
        (item) =>
          item.workflow !== undefined &&
          item.workflowInstance === undefined &&
          !liveRefs.includes(item.workflow),
      ),
    );

  // desk 단추의 workflow 목록을 읽는다. project를 연 직후와 desk 단추를 열 때 부른다. 사라진 desk는 읽기에
  // 성공한 목록으로만 합친다(실패나 읽는 중에 합치면 desk의 탭이 모두 Main으로 옮겨진다).
  const shownProject = useRef(projectId);
  shownProject.current = projectId;
  const readWorkflows = () => {
    const mine = projectId;
    if (mine === null) return;
    void source.workflows(mine).then((result) => {
      if (shownProject.current !== mine) return;
      setWorkflowList(result);
      if (result.ok) {
        mergeVanished(result.value.map((entry) => entry.id ?? entry.name));
      }
    });
  };
  const readRunningWorkflows = useCallback(() => {
    const mine = projectId;
    if (mine === null) {
      setRunningWorkflows([]);
      return;
    }
    void source
      .workflowInstances({ project: mine, state: "running" })
      .then((result) => {
        if (shownProject.current !== mine) return;
        if (result.ok) setRunningWorkflows(result.value);
      });
  }, [projectId, source]);
  const readWorkflowsRef = useRef(readWorkflows);
  readWorkflowsRef.current = readWorkflows;
  useEffect(() => {
    setWorkflowList(null);
    setRunningWorkflows([]);
    if (readyWorkspace === workspaceId) {
      readWorkflows();
      readRunningWorkflows();
    }
  }, [workspaceId, source, readyWorkspace, readRunningWorkflows]);
  useStateChanged(["workflow_instances"], readRunningWorkflows);
  useStateChanged(["projects"], () => readWorkflowsRef.current());

  // AI 제목 생성이나 Run 화면 rename으로 instance 제목이 바뀌면 열린 instance desk 이름과 run 탭 제목을 맞춘다.
  useEffect(() => {
    if (runningWorkflows.length === 0) return;
    let next = latestLayout.current;
    let changed = false;
    for (const item of runningWorkflows) {
      const existing = next.desks[item.id];
      if (existing === undefined) continue;
      const title = instanceTitle(item);
      if (title === "") continue;
      const runTabKey = `workflow-instance:${item.id}`;
      const needsDesk =
        existing.label !== title ||
        existing.workflow !== item.workflow ||
        existing.workflowInstance !== item.id ||
        (item.workflow_id != null && existing.workflowId !== item.workflow_id);
      const needsTab = existing.tabs.some(
        (tab) => tab.key === runTabKey && tab.title !== title,
      );
      if (!needsDesk && !needsTab) continue;
      next = updateDesk(next, item.id, (d) => ({
        ...d,
        label: title,
        workflow: item.workflow,
        workflowInstance: item.id,
        ...(item.workflow_id == null ? {} : { workflowId: item.workflow_id }),
        tabs: needsTab
          ? d.tabs.map((tab) =>
              tab.key === runTabKey ? { ...tab, title } : tab,
            )
          : d.tabs,
      }));
      changed = true;
    }
    if (changed) commitRef.current(next, true, true);
  }, [runningWorkflows]);

  // workflow를 지우면(`ObjectRemoved`) 그 정의 id를 가진 desk와 탭을 걷어 낸다. 이름을 바꾸면 desk·탭의 key가 정의 id라 그대로이고
  // 이름은 `StateChanged{projects}` 뒤 목록을 다시 읽어 바뀐다(아래 effect).
  useEffect(() => {
    if (projectId === null) return;
    return data.events.subscribe({ types: ["ObjectRemoved"] }, (message) => {
      if (message.kind !== "event") return;
      const { event } = message;
      if (event.type !== "ObjectRemoved" || event.payload.kind !== "workflow") {
        return;
      }
      const current = latestLayout.current;
      const next = removeWorkflowDesk(current, event.subject);
      if (next !== current) {
        const stillDetached = new Set(
          Object.values(next.desks).flatMap((item) =>
            item.detached.map((entry) => entry.tab.key),
          ),
        );
        for (const item of Object.values(current.desks)) {
          for (const entry of item.detached) {
            if (!stillDetached.has(entry.tab.key)) {
              void props.detached
                ?.close({ key: entry.tab.key })
                .catch(() => {});
            }
          }
        }
        commitRef.current(next, true, true);
      }
      readWorkflowsRef.current();
    });
  }, [data.events, projectId, props.detached]);

  // 정의 desk와 정의 탭의 이름은 목록의 지금 이름이다: key는 정의 id라 이름을 바꿔도 그대로이고 이름 칸만 맞춘다.
  useEffect(() => {
    if (workflowList?.ok !== true) return;
    const nameOf = new Map(
      workflowList.value.flatMap((entry) =>
        entry.id === null ? [] : [[entry.id, entry.name] as const],
      ),
    );
    let next = latestLayout.current;
    for (const desk of Object.values(next.desks)) {
      const name =
        desk.workflowInstance === undefined && desk.workflow !== undefined
          ? nameOf.get(desk.workflow)
          : undefined;
      if (name !== undefined && desk.label !== name) {
        next = updateDesk(next, desk.key, (d) => ({ ...d, label: name }));
      }
    }
    const retitle = (tab: TabItem): TabItem => {
      const ref = tab.fields?.workflow;
      const name = typeof ref === "string" ? nameOf.get(ref) : undefined;
      if (name === undefined || tab.title === name) return tab;
      // 정의 탭은 늘 지금 이름이다. artifact 탭은 page가 제목을 주기 전의 id 제목만 바꾼다.
      return (tab.kind === "workflow" && tab.fields?.instance === undefined) ||
        (tab.kind === "artifact" && tab.title === ref)
        ? { ...tab, title: name }
        : tab;
    };
    next = {
      ...next,
      desks: Object.fromEntries(
        Object.entries(next.desks).map(([key, desk]) => {
          const tabs = desk.tabs.map(retitle);
          return [
            key,
            tabs.some((tab, at) => tab !== desk.tabs[at])
              ? { ...desk, tabs }
              : desk,
          ];
        }),
      ),
    };
    if (
      Object.entries(next.desks).some(
        ([key, desk]) => desk !== latestLayout.current.desks[key],
      )
    ) {
      commitRef.current(next, true, true);
    }
  }, [workflowList]);

  // 파일을 고치면(저장 상태가 바뀌면) 그 preview 탭을 고정한다. 저장 안 된 탭이 preview로 사라지지 않게
  // 하는 첫 번째 장치이고, 두 번째는 openTab이 저장 안 된 preview 탭을 바꿔 쓰지 않는 것이다.
  useEffect(() => {
    if (editorSessions === undefined) return;
    return editorSessions.onUnsettledChange(() => {
      redrawUnsaved();
      const current = latestDesk();
      let next = current;
      for (const tab of current.tabs) {
        if (tab.preview && editorSessions.isUnsettled(tab.key)) {
          next = pinTab(next, tab.key);
        }
      }
      if (next !== current) updateRef.current(() => next);
    });
  }, [editorSessions]);

  // 탭 key별 자동 묶음 힌트(`options.group`, 예: "<instance>:<step>"). 단독 1번째 탭을 기억했다가
  // 같은 힌트의 2번째 병렬 탭이 오면 1-leaf bundle로 묶는다. layout schema를 바꾸지 않으려고 창 메모리에만 둔다.
  const groupHints = useRef<Map<string, string>>(new Map());
  // 이 창에서 사람이 직접 닫은 workflow 탭·지운 workflow instance desk. 상태 기반 동기화가 다시 열지 않는다.
  const dismissedWorkflowTabs = useRef<Set<string>>(new Set());
  const dismissedWorkflowDesks = useRef<Set<string>>(new Set());
  useEffect(() => {
    dismissedWorkflowTabs.current.clear();
    dismissedWorkflowDesks.current.clear();
  }, [workspaceId]);

  // 비동기 확인 뒤에는 그 사이 바뀐 배치에서 그 탭을 뺀다.
  const removeTab = (key: string) => {
    groupHints.current.delete(key);
    const found = findTab(latestLayout.current, key);
    if (found === null) {
      // 이 workspace에서 나온 float이면 창의 float에서 뺀다(본문이 자기 탭을 지우는 길).
      if (hereFloat(key) !== undefined) globalFloats.remove(key);
      return;
    }
    const removedTab = allTabs(latestLayout.current).find(
      (item) => item.key === key,
    );
    if (
      removedTab?.kind === "workflow" &&
      typeof removedTab.fields?.instance === "string"
    ) {
      dismissedWorkflowTabs.current.add(
        dismissedRunKey(removedTab.fields.instance),
      );
    } else if (removedTab?.kind === "agent") {
      const ses = sessionOf(removedTab);
      if (ses !== null) {
        dismissedWorkflowTabs.current.add(dismissedSessionKey(ses));
      }
    } else if (removedTab?.kind === "terminal") {
      const ref = terminal?.store.refOf(key) ?? terminalRefOf(removedTab);
      if (ref !== null) {
        dismissedWorkflowTabs.current.add(dismissedTerminalKey(ref));
      }
    }
    if (found.where === "detached") {
      void props.detached?.close({ key }).catch(() => {});
      updateAt(found.desk, (item) => closeDetached(item, key));
    } else updateAt(found.desk, (item) => closeTab(item, key));
    const after = latestLayout.current.desks[found.desk];
    if (
      after !== undefined &&
      after.key !== MAIN_DESK &&
      after.workflowInstance !== undefined &&
      !runningWorkflowsRef.current.some(
        (item) => item.id === after.workflowInstance,
      ) &&
      after.tabs.length === 0 &&
      after.detached.length === 0
    ) {
      dismissedWorkflowDesks.current.add(after.workflowInstance);
      commit(removeDesk(latestLayout.current, after.key), true, true);
    }
  };

  // 지운 session의 Agent 탭과 지운 앱의 앱 탭을 닫는다(휴지통으로 보낸 파일의 탭을 닫는 것과 같은 길이다). Agent 탭은 layout file에 저장되지 않아
  // 창이 열려 있는 동안 이 구독이 닫는다. agent를 지우면 그 agent의 session마다 같은 신호가 오므로 session이 없는 새 탭만 agent로 닫는다.
  const removeTabRef = useRef(removeTab);
  removeTabRef.current = removeTab;
  useEffect(
    () =>
      data.events.subscribe({ types: ["ObjectRemoved"] }, (message) => {
        if (
          message.kind !== "event" ||
          message.event.type !== "ObjectRemoved"
        ) {
          return;
        }
        const { subject, payload } = message.event;
        for (const tab of allTabs(latestLayout.current)) {
          // 이 창이 그리는 기계의 앱이 지워졌다(다른 컴퓨터 workspace의 창이면 그 컴퓨터가 보낸 신호다). 다른 기계 앱을 가리키는 탭은 남긴다.
          if (
            payload.kind === "app" &&
            (tab.kind === "app_panel" || tab.kind === "app_screen") &&
            tab.machine === undefined &&
            tab.app === subject
          ) {
            removeTabRef.current(tab.key);
            continue;
          }
          if (tab.kind !== "agent") continue;
          const session = sessionOf(tab);
          if (
            payload.kind === "session"
              ? session === subject
              : payload.kind === "agent" &&
                session === null &&
                agentOf(tab) === subject
          ) {
            removeTabRef.current(tab.key);
          }
        }
      }),
    [data.events],
  );

  // 없는 workflow(정의 또는 instance) desk를 만든다. instance id(`wfi_...`)면 running 목록이나 hint에서 workflow 이름과 제목을 채운다.
  const addWorkflowOrInstanceDesk = (
    all: WorkspaceLayout,
    key: string,
    hint?: {
      readonly workflow?: string;
      readonly label?: string;
      readonly workflowId?: string;
    },
  ): WorkspaceLayout => {
    if (key.startsWith("wfi_")) {
      const running = runningWorkflowsRef.current.find(
        (item) => item.id === key,
      );
      const workflowName = hint?.workflow ?? running?.workflow;
      const label =
        (running !== undefined ? instanceTitle(running) : "") ||
        hint?.label ||
        workflowName ||
        key;
      return addDesk(
        all,
        key,
        label,
        workflowName,
        key,
        hint?.workflowId ?? running?.workflow_id ?? undefined,
      );
    }
    // 정의 desk의 key는 정의 id다. 이름 칸은 탭 제목(지금 이름)에서 오고 목록을 읽으면 맞춰진다.
    return addDesk(all, key, hint?.label ?? key, key);
  };

  // 탭을 desk 끝에 붙이고 고른다. 같은 key가 어느 desk에 있으면 새로 붙이지 않고 그 desk로 건너가 고른다
  // (탭 key는 작업대 안에서 유일하다). preview 탭은 그 desk의 preview 자리를 바꿔 쓴다.
  // `select: false`면 붙이기만 하고 보던 탭을 그대로 둔다.
  const openTab: TabHost["openTab"] = (tab, options) => {
    const all = latestLayout.current;
    const found = findTab(all, tab.key);
    const select = options?.select !== false;
    if (select) {
      if (tab.kind === "workflow" && typeof tab.fields?.instance === "string") {
        dismissedWorkflowTabs.current.delete(
          dismissedRunKey(tab.fields.instance),
        );
        dismissedWorkflowDesks.current.delete(tab.fields.instance);
      } else if (tab.kind === "agent") {
        const ses = sessionOf(tab);
        if (ses !== null) {
          dismissedWorkflowTabs.current.delete(dismissedSessionKey(ses));
        }
      } else if (tab.kind === "terminal") {
        const ref = terminal?.store.refOf(tab.key) ?? terminalRefOf(tab);
        if (ref !== null) {
          dismissedWorkflowTabs.current.delete(dismissedTerminalKey(ref));
        }
      }
    }
    const tabWorkflowHint =
      options?.deskWorkflow ??
      (typeof tab.fields?.workflow === "string"
        ? tab.fields.workflow
        : undefined);
    const tabLabelHint =
      tab.kind === "workflow" && tab.title.trim() !== ""
        ? tab.title
        : undefined;
    const tabWorkflowIdHint =
      tab.kind === "workflow" && typeof tab.fields?.workflow_id === "string"
        ? tab.fields.workflow_id
        : undefined;
    if (!select) {
      if (found !== null) return;
      const open = (item: Desk) =>
        openTabWithGroup(
          item,
          tab,
          {
            select: false,
            after: options?.after,
            beside: options?.beside,
            splitRight: options?.splitRight,
            relation: options?.relation,
            group: options?.group,
            unsaved: isUnsaved,
          },
          groupHints.current,
        );
      // 지정된 desk가 있으면 `after`보다 먼저 따른다. workflow(또는 instance) desk가 아직 없으면 homeDesk와 같이 만들어 붙인다(Main으로 떨어지지 않는다).
      // 그 밖에는 source(`after`)가 다른 desk에 있어도 보는 desk를 바꾸지 않고 그 desk에 붙인다.
      const at =
        options?.after === undefined
          ? undefined
          : findTab(all, options.after)?.desk;
      const requested = options?.desk;
      if (requested !== undefined) {
        if (Object.hasOwn(all.desks, requested)) {
          updateAt(requested, open);
          return;
        }
        if (
          projectId !== null &&
          requested !== MAIN_DESK &&
          !requested.startsWith("desk-")
        ) {
          commit(
            updateDesk(
              addWorkflowOrInstanceDesk(all, requested, {
                workflow: tabWorkflowHint,
                label: tabLabelHint,
                workflowId: tabWorkflowIdHint,
              }),
              requested,
              open,
            ),
          );
          return;
        }
      }
      if (at !== undefined) updateAt(at, open);
      else update(open);
      return;
    }
    // 사는 desk가 있는 탭(workflow)이나 지정된 workflow(또는 instance) desk는 그 desk로 건너가서 연다(없는 desk는 만든다). 이미 어느 desk에 열려 있으면 그 desk가 먼저다.
    const home = tabKindOf(tab.kind)?.homeDesk?.(tab);
    const workflowDesk =
      home ??
      (options?.desk !== undefined &&
      projectId !== null &&
      options.desk !== MAIN_DESK &&
      !options.desk.startsWith("desk-")
        ? options.desk
        : undefined);
    const target =
      found?.desk ??
      workflowDesk ??
      (options?.desk !== undefined && Object.hasOwn(all.desks, options.desk)
        ? options.desk
        : undefined) ??
      (options?.after === undefined
        ? undefined
        : findTab(all, options.after)?.desk) ??
      all.active;
    const base =
      workflowDesk !== undefined &&
      found === null &&
      !Object.hasOwn(all.desks, workflowDesk)
        ? addWorkflowOrInstanceDesk(all, workflowDesk, {
            workflow: tabWorkflowHint,
            label: tabLabelHint,
            workflowId: tabWorkflowIdHint,
          })
        : all;
    // detached 탭은 그 창을 앞으로 가져올 뿐 붙이지 않는다. 다른 desk의 것이면 그 desk로 건너간다.
    if (found?.where === "detached") {
      commit(setActiveDesk(base, target));
      void props.detached?.focus({ key: tab.key }).catch(() => {});
      return;
    }
    commit(
      updateDesk(setActiveDesk(base, target), target, (item) =>
        openTabWithGroup(
          item,
          tab,
          {
            after: options?.after,
            beside: options?.beside,
            splitRight: options?.splitRight,
            relation: options?.relation,
            group: options?.group,
            unsaved: isUnsaved,
          },
          groupHints.current,
        ),
      ),
    );
  };

  // float 패널을 dock할 때 생기는 bundle의 머리글: agent의 패널이면 그 agent 이름이다.
  const ownerName = ownerLookup(sessionStates, sidebarAgents.profiles);

  // popup 같은 탭을 floated로 연다. float 층을 못 쟀으면 tabs에 붙인다.
  const openFloatInStage: TabHost["openFloat"] = (tab, at, options) => {
    if (stageSize === undefined) {
      openTab(tab, options);
      return;
    }
    const rect =
      at !== undefined && "x" in at
        ? clampFloatRect(at, stageSize)
        : newFloatRect(stageSize, at);
    // float은 창의 것이고 이 workspace를 지닌다. agent의 탭은 그 agent의 패널에 탭으로 모인다(float stack). float이 상한이면 탭으로 연다.
    const added = globalFloats.add({
      tab,
      workspace,
      rect,
      minimized: options?.minimized === true,
      pinned: options?.pinned !== false,
      title: tab.title,
      ...(tab.owner === undefined ? {} : { stack: tab.owner }),
    });
    if (!added) openTab(tab, options);
  };

  // 그 사이 바뀐 배치의 탭 필드를 바꾼다.
  const patchTab: TabHost["patchTab"] = (key, patch, options) => {
    // 이 workspace에서 나온 float의 탭은 창의 float에서 고친다.
    if (findTab(latestLayout.current, key) === null && hereFloat(key)) {
      globalFloats.patch(key, patch);
      return;
    }
    const next = mapLayoutTabs(latestLayout.current, (tab) =>
      tab.key === key
        ? { ...tab, ...(typeof patch === "function" ? patch(tab) : patch) }
        : tab,
    );
    if (options?.later === true) {
      commit(next, false);
      persistLater();
    } else commit(next);
  };
  const patchTabRef = useRef(patchTab);
  patchTabRef.current = patchTab;

  // 접힌 float·다른 desk의 browser 탭은 BrowserTab이 mount되지 않아 state를 못 받고, main은 favicon을
  // 바뀔 때만 민다. 그 사이 온 favicon을 놓치면 아이콘이 기본으로 남으므로 mount와 상관없이 여기서 받는다.
  useEffect(() => {
    if (browserApi === null) return;
    const sameOrigin = (a: unknown, b: string): boolean => {
      if (typeof a !== "string" || a === "" || b === "") return false;
      try {
        return new URL(a).origin === new URL(b).origin;
      } catch {
        return false;
      }
    };
    const applyFavicon = (
      key: string,
      state: { url: string; favicon?: string },
    ) => {
      const tab = allTabs(latestLayout.current).find(
        (item) => item.key === key,
      );
      if (tab?.kind !== "browser") return;
      // 같은 origin을 다시 여는 중에는 아직 새 favicon이 오기 전(undefined)이라도 저장된 favicon을 지우지 않는다.
      if (
        state.favicon === undefined &&
        typeof tab.fields?.favicon === "string" &&
        sameOrigin(tab.fields?.url, state.url)
      ) {
        return;
      }
      if (tab.fields?.favicon === state.favicon) return;
      patchTabRef.current(
        key,
        (current) => ({
          fields: { ...current.fields, favicon: state.favicon },
        }),
        { later: true },
      );
    };
    const pending = new Map<string, { url: string; favicon?: string }>();
    const offState = browserApi.subscribeState((state) => {
      const key = webviews.keyOf(state.view_session);
      if (key === undefined) {
        pending.delete(state.view_session);
        pending.set(state.view_session, {
          url: state.url,
          ...(state.favicon === undefined ? {} : { favicon: state.favicon }),
        });
        if (pending.size > 200) {
          const oldest = pending.keys().next().value;
          if (oldest !== undefined) pending.delete(oldest);
        }
        return;
      }
      pending.delete(state.view_session);
      applyFavicon(key, state);
    });
    const offSession = webviews.onAnySession((key, session) => {
      const queued = pending.get(session);
      if (queued === undefined) return;
      pending.delete(session);
      applyFavicon(key, queued);
    });
    return () => {
      offState();
      offSession();
    };
  }, [browserApi, webviews]);

  // 팔레트 파일 행이 주는 문서 행을 파일 탭으로 연다. id가 경로면 그대로 연다.
  const openDocumentRow = (row: { id: string }) => {
    if (row.id.startsWith("/")) {
      openFile(host, row.id);
      return;
    }
    const file = loaded.files.find((item) => item.document === row.id);
    if (file === undefined) return;
    const folder = file.folder ?? loaded.project?.folders[0]?.path;
    if (folder === undefined) return;
    openFile(host, `${folder.replace(/\/+$/, "")}/${file.path}`);
  };

  // 정의된 agent를 새 session으로 연다. project workspace의 harness runtime 프로필은 background AgentTab이 아니라
  // 그 정의의 harness_config·deny가 실린 harness-gui 터미널 탭으로 연다.
  const openDefinedAgent = (
    target: {
      readonly assignment: string;
      readonly name: string;
      readonly runtime?: AgentRuntime;
    },
    at: { readonly worktree?: string; readonly prompt?: string } = {},
  ): boolean => {
    if (
      isHarnessRuntime(target.runtime) &&
      projectId !== null &&
      terminal?.core?.openCoding !== undefined
    ) {
      const harness = harnessOfRuntime(harnesses, target.runtime);
      void terminal.core
        .openCoding({
          project: projectId,
          harness,
          agent: target.assignment,
          ...(at.worktree === undefined ? {} : { worktree_id: at.worktree }),
          key: `open-${crypto.randomUUID()}`,
        })
        .then((opened) => {
          if (!opened.ok) return;
          const ref = opened.value.terminal;
          const existing = allTabs(latestLayout.current).find(
            (tab) =>
              tab.kind === "terminal" && terminal.store.refOf(tab.key) === ref,
          );
          if (existing !== undefined) {
            terminal.store.select(existing.key);
            return;
          }
          openTerminalTab(host, { terminal: ref, docked: true });
        });
      return true;
    }
    if (agentViewSource === undefined) return false;
    openAgent(host, {
      agent: target.assignment,
      name: target.name,
      ...(at.worktree === undefined ? {} : { worktree: at.worktree }),
      ...(at.prompt === undefined ? {} : { prompt: at.prompt }),
    });
    return true;
  };

  // 새 session을 연다: coding agent는 그 명령어의 새 터미널, 정의된 agent는 runtime에 따라 Agent 탭 또는 harness-gui 탭이다(안 주면 기본 lophn).
  // agent 목록이나 터미널을 아직 쓸 수 없으면 열지 않고 false다.
  const openNew = (
    start: NewSessionStart,
    at: { readonly worktree?: string; readonly prompt?: string } = {},
  ): boolean => {
    if (start.command !== undefined) {
      if (terminal === undefined) return false;
      openTerminalTab(host, {
        command: start.command,
        docked: true,
        ...(start.harnessAccount === undefined
          ? {}
          : { harnessAccount: start.harnessAccount }),
        ...(at.worktree === undefined ? {} : { worktree: at.worktree }),
      });
      return true;
    }
    const wanted = start.agent ?? lophnIdAt(workspace);
    const row = sidebarAgents.agents.find((item) => item.assignment === wanted);
    if (row === undefined) return false;
    return openDefinedAgent(row, at);
  };
  const openLophn = (): boolean => openNew({});
  // 이 workspace의 설정 단추가 여는 탭(project는 Project settings, 앱은 App details). Home은 없다.
  // App details는 다른 기계의 앱도 연다(읽기만 하는 source다). Project settings는 이 컴퓨터의 것만이다.
  const openSettingsHere =
    projectId !== null
      ? () => openProjectSettings(host)
      : isApp && props.appDetail !== undefined
        ? () => openAppDetail(host)
        : undefined;
  const onSettingsAt = props.onSettingsAt;
  // + hover 목록과 탭 줄 + menu가 같이 쓰는, 고른 agent로 새 session을 여는 길.
  // worktree를 주면 그 worktree에서 연다(+ 메뉴의 대상 고르기, Explorer의 Open agent here).
  const startChoice = (choice: AgentChoice, worktree?: string) => {
    const at = worktree === undefined ? {} : { worktree };
    if (choice.kind === "agent") {
      openDefinedAgent(
        {
          assignment: choice.id,
          name: choice.name,
          ...(choice.runtime === undefined ? {} : { runtime: choice.runtime }),
        },
        at,
      );
      return;
    }
    const command = harnessCommand(harnesses, codingPrefs.commands, choice.id);
    if (command !== undefined) {
      openTerminalTab(host, {
        command,
        docked: true,
        ...at,
        ...(choice.account === undefined
          ? {}
          : {
              harnessAccount: {
                harness: choice.account.harness,
                account: choice.account.ref,
              },
            }),
      });
    }
  };
  // 이 workspace의 기계에 등록한 Claude Code·Codex 계정. 있으면 새 coding agent 탭 목록이 계정마다 한 줄이다.
  const accountCatalog = machineLists.lists.find(
    (list) => list.machine === data.machine,
  )?.sidebar?.accounts;
  const agentChoiceList = agentChoices(
    sidebarAgents.agents,
    terminal === undefined ? [] : codingPrefs.favorites,
    accountCatalog?.accounts,
    harnesses,
    accountCatalog?.defaultLabels,
  );

  // 이 창에 그 session의 Agent 탭이 이미 있으면 고른다. 다른 workspace에서 옮겨 온 탭은 이 workspace의 agent 목록에 없는
  // agent의 것이라 agent로 찾지 않고 session으로 찾는다.
  const selectSessionTab = (session: string): boolean => {
    const opened = allTabs(latestLayout.current).find(
      (tab) => tab.kind === "agent" && sessionOf(tab) === session,
    );
    if (opened === undefined) return false;
    openTab(opened);
    return true;
  };

  // 탭을 다른 workspace로 옮긴다(탭 자리만, `move-tab.ts`). kind를 가리지 않는다. 그 workspace의 layout에 먼저 쓰고 된 뒤에만
  // 이 창에서 뺀다. 터미널 탭은 아직 layout에 터미널 참조를 적지 않았을 수 있어 store의 것을 실어 간다(PTY는 core에 남는다).
  const [layoutsMoved, setLayoutsMoved] = useState(0);
  const moveTabTo = async (key: string, to: WorkspaceRef, desk?: string) => {
    const found = allTabs(latestLayout.current).find(
      (item) => item.key === key,
    );
    // 이 workspace의 다른 desk(sidebar의 desk 머리 줄에 놓기)면 layout 안에서 옮긴다.
    if (
      desk !== undefined &&
      found !== undefined &&
      workspaceKey(to) === workspaceKey(workspace)
    ) {
      commit(placeTabInDesk(latestLayout.current, found, desk));
      return;
    }
    const ref = found?.kind === "terminal" ? terminal?.store.refOf(key) : null;
    const tab =
      found !== undefined && ref != null && terminalRefOf(found) === null
        ? { ...found, fields: { ...found.fields, terminal: ref } }
        : found;
    const moved =
      tab === undefined ? null : movedTab(tab, workspace, to, thisComputer);
    if (moved === null) return;
    const layoutThere = machineData(to.machine ?? null).workspace.layout;
    if (!(await putTab(layoutThere, to, moved, desk))) return;
    removeTab(key);
    setLayoutsMoved((count) => count + 1);
  };
  const moveSessionTo = (session: string, to: WorkspaceRef, desk?: string) => {
    const tab = allTabs(latestLayout.current).find(
      (item) => item.kind === "agent" && sessionOf(item) === session,
    );
    if (tab !== undefined) {
      void moveTabTo(tab.key, to, desk);
      return;
    }
    // 탭 없이 도는 session은 탭을 지어 그 workspace에 둔다.
    const entry = sessionStates.find((item) => item.session === session);
    if (entry?.agent == null) return;
    const fresh = sessionTab({
      session,
      agent: entry.agent,
      workspace: entry.workspace?.id ?? "home",
      machine: machine ?? null,
      title: sessionTitles.known.get(session)?.title ?? "",
    });
    if (desk !== undefined && workspaceKey(to) === workspaceKey(workspace)) {
      commit(placeTabInDesk(latestLayout.current, fresh, desk));
      return;
    }
    const moved = movedTab(fresh, workspace, to, thisComputer);
    if (moved === null) return;
    void putTab(
      machineData(to.machine ?? null).workspace.layout,
      to,
      moved,
      desk,
    ).then((ok) => ok && setLayoutsMoved((count) => count + 1));
  };
  // workspace key → 줄. 끈 것을 sidebar의 workspace 줄에 놓을 때 찾는다.
  const rowRefOf = (key: string) =>
    machineLists.rows.find((row) => workspaceKey(row.ref) === key)?.ref;
  // sidebar 줄의 탭을 찾고 옮기는 길. sidebar가 등록한다(다른 workspace의 layout과 모든 기계의 session을 sidebar가 안다).
  const rowDrops = useRef<SidebarRowDrops | null>(null);
  const dropState = (item: TabDragItem, hit: DragHit): TabDropState => {
    // sidebar의 desk 머리 줄. 줄이면 그 desk로, 탭이면 지금 desk가 아닌 desk(다른 workspace면 옮길 수 있는 탭)로 옮긴다.
    if (hit.kind === "desk") {
      const to = rowRefOf(hit.workspace);
      if (to === undefined) return "none";
      if (item.row !== undefined)
        return item.row.kind === "workflow" ? "none" : "ok";
      if (item.whole) return "none";
      const tab = deskTabs(desk).find((one) => one.key === item.key);
      if (tab === undefined) return "none";
      if (workspaceKey(to) === workspaceKey(workspace)) {
        return hit.desk === latestLayout.current.active ? "none" : "ok";
      }
      return movedTab(tab, workspace, to, thisComputer) === null
        ? "none"
        : "ok";
    }
    // session 줄이나 주인 chip에 놓으면 그 session에 넘긴다. 탭 줄의 넘길 수 있는 browser 탭만이다.
    if (hit.kind === "session") {
      const tab = desk.tabs.find((one) => one.key === item.key);
      return item.row === undefined &&
        tab !== undefined &&
        canDropOn(tab, hit.target, targetsFor(tab.owner))
        ? "ok"
        : "none";
    }
    if (item.row !== undefined) {
      if (item.row.kind === "workflow") return "none";
      // sidebar 줄의 탭(session, 터미널)은 넘기는 길이 아니라 agent의 패널에는 놓지 않는다.
      if (hit.kind === "float" && panelOwnerOf(hit.target) !== undefined) {
        return "none";
      }
      if (hit.kind !== "workspace") return "ok";
      return hit.target !== workspaceKey(item.row.workspace) &&
        rowRefOf(hit.target) !== undefined
        ? "ok"
        : "none";
    }
    // 떠 있는 패널에 놓으면 그 패널의 탭이 된다(탭 줄의 탭, 다른 패널의 float).
    if (hit.kind === "float") {
      if (item.whole) return "none";
      const panel = floatStackOf(globalFloats.set, hit.target);
      if (panel.length === 0) return "none";
      // 같은 패널이면 탭 줄 위에서 순서를 바꿀 때만 된다.
      if (panel.some((one) => one.tab.key === item.key)) {
        return hit.before === undefined ? "none" : "ok";
      }
      // agent의 패널은 그 agent의 작업 환경이다. 그 agent의 탭이 아니면 넘길 수 있는 탭(사람의 browser·일반 터미널)만 들고, 놓으면
      // 그 agent에게 넘긴다(Hand to와 같다).
      const owner = panelOwnerOf(hit.target);
      const tab =
        globalFloats.floats.find((one) => one.key === item.key)?.tab ??
        desk.tabs.find((one) => one.key === item.key);
      if (tab === undefined) return "none";
      if (owner !== undefined && tab.owner !== owner) {
        if (!canDropOn(tab, owner, targetsFor(tab.owner))) return "none";
      }
      if (globalFloats.floats.some((one) => one.key === item.key)) return "ok";
      return globalFloats.floats.length < FLOATS_MAX ? "ok" : "none";
    }
    // float 탭 줄에서 끌어 낸 탭은 이 workspace의 것만 이 desk에 놓는다(그릇이 같아 page가 이어진다).
    const floating = hereFloat(item.key);
    if (floating !== undefined) {
      if (item.whole || hit.kind === "workspace") return "none";
      return tabDropState(
        openTabInDesk(desk, floating.tab, { select: false }),
        item,
        hit,
      );
    }
    if (hit.kind !== "workspace") return tabDropState(desk, item, hit);
    const tab = desk.tabs.find((one) => one.key === item.key);
    const to = rowRefOf(hit.target);
    return tab !== undefined &&
      to !== undefined &&
      movedTab(tab, workspace, to, thisComputer) !== null
      ? "ok"
      : "none";
  };
  // 이 workspace의 모든 탭: layout(모든 desk)과 이 workspace에서 나온 float.
  const hereTabs = (): TabItem[] => [
    ...allTabs(latestLayout.current),
    ...globalFloats.floats
      .filter((one) => workspaceKey(one.workspace) === workspaceId)
      .map((one) => one.tab),
  ];
  // 이 workspace에서 나온 float(같은 그릇이라 desk로 내려도 page가 이어진다).
  const hereFloat = (key: string) =>
    globalFloats.floats.find(
      (one) => one.key === key && workspaceKey(one.workspace) === workspaceId,
    );
  // 탭 줄의 탭이나 float을 떠 있는 패널에 넣는다. 탭 줄의 탭은 이 workspace의 float이 된다.
  // 패널의 주인 agent(구성원 가운데 주인이 있는 탭의 주인). 사람의 패널이면 없다.
  const panelOwnerOf = (target: string): string | undefined =>
    floatStackOf(globalFloats.set, target).find(
      (one) => one.tab.owner !== undefined,
    )?.tab.owner;
  const joinFloatPanel = (
    key: string,
    target: string,
    before?: string | null,
  ) => {
    const owner = panelOwnerOf(target);
    // agent의 패널에 사람의 탭을 넣으면 그 agent에게 넘긴다(넘길 수 있는 탭만 여기까지 온다).
    const handOver = (tab: TabItem) => {
      if (owner !== undefined && tab.owner !== owner) handTo(tab.key, owner);
    };
    const floating = globalFloats.floats.find((one) => one.key === key);
    if (floating !== undefined) {
      if (
        globalFloats.join(
          target,
          { tab: floating.tab, workspace: floating.workspace },
          before,
        )
      ) {
        handOver(floating.tab);
      }
      return;
    }
    const tab = latestDesk().tabs.find((one) => one.key === key);
    if (tab === undefined) return;
    if (
      globalFloats.join(target, { tab: withPosition(tab), workspace }, before)
    ) {
      update((d) => closeTab(d, key));
      handOver(tab);
    }
  };
  // 탭 줄·칸에 놓기. float 탭 줄에서 끌어 낸 탭이면 float에서 빼 desk 끝에 둔 뒤 놓은 자리로 옮긴다.
  const dropOnDesk = (item: TabDragItem, hit: TabDropHit) => {
    const floating = hereFloat(item.key);
    if (floating === undefined) {
      update((d) => applyTabDrop(d, item, hit));
      return;
    }
    const placed = applyTabDrop(
      openTabInDesk(latestDesk(), floating.tab, { select: false }),
      item,
      hit,
    );
    if (whereInDesk(placed, item.key) === null) return;
    globalFloats.take(item.key);
    update(() => placed);
  };
  const drop = async (item: TabDragItem, hit: DragHit) => {
    if (hit.kind === "session") {
      handTo(item.key, hit.target);
      return;
    }
    if (hit.kind === "desk") {
      const to = rowRefOf(hit.workspace);
      if (to === undefined) return;
      if (item.row === undefined) await moveTabTo(item.key, to, hit.desk);
      else await rowDrops.current?.moveTo(item.row, to, hit.desk);
      setLayoutsMoved((count) => count + 1);
      return;
    }
    const row = item.row;
    if (row === undefined) {
      if (hit.kind === "float") {
        joinFloatPanel(item.key, hit.target, hit.before);
        return;
      }
      if (hit.kind !== "workspace") {
        dropOnDesk(item, hit);
        return;
      }
      const to = rowRefOf(hit.target);
      if (to !== undefined) await moveTabTo(item.key, to);
      return;
    }
    const drops = rowDrops.current;
    if (drops === null) return;
    if (hit.kind === "workspace") {
      const to = rowRefOf(hit.target);
      if (to !== undefined) await drops.moveTo(row, to);
      return;
    }
    // 줄의 탭을 이 창의 놓은 자리에 둔다: 이 창에 있으면 그 탭을, 다른 자리에 있으면 빼 온 탭을 desk에 붙이고 놓은 자리로 옮긴다.
    const taken = await drops.take(row);
    if (taken === null) return;
    const key =
      "key" in taken
        ? taken.key
        : placedIn(allTabs(latestLayout.current), taken.tab).key;
    if (!("key" in taken)) {
      const tab = placedIn(allTabs(latestLayout.current), taken.tab);
      if (findTab(latestLayout.current, tab.key) === null) {
        update((d) => openTabInDesk(d, tab));
      }
    }
    if (hit.kind === "float") {
      joinFloatPanel(key, hit.target, hit.before);
      setLayoutsMoved((count) => count + 1);
      return;
    }
    if (hereFloat(key) !== undefined) {
      dropOnDesk({ key, whole: false }, hit);
      setLayoutsMoved((count) => count + 1);
      return;
    }
    const at = findTab(latestLayout.current, key);
    if (at === null || at.where !== "tab") return;
    updateAt(at.desk, (d) => applyTabDrop(d, { key, whole: false }, hit));
    setLayoutsMoved((count) => count + 1);
  };

  // session 하나를 그 agent의 탭으로 연다. session이나 agent 목록을 아직 모르면 열지 않고 false다.
  // 다른 기계의 session(같은 project 줄 안의 다른 기계 것)은 그 기계를 단 탭이다. 다른 기계의 agent 목록에서 이름을 찾는다.
  const openSessionTab = (
    session: string,
    open?: SessionTabOpen,
    on?: string,
  ): boolean => {
    if (open?.options?.select === false) {
      if (
        allTabs(latestLayout.current).some(
          (tab) => tab.kind === "agent" && sessionOf(tab) === session,
        )
      ) {
        return true;
      }
    } else if (selectSessionTab(session)) {
      return true;
    }
    if (on !== undefined && on !== machine) {
      const there = machineData(on)
        .stores.sessions.get()
        .sessions.find((item) => item.session === session);
      if (there?.agent == null || agentViewSource === undefined) return false;
      const title = sessionTitles.known.get(session)?.title;
      const profile = machineLists.lists
        .find((list) => list.machine === on)
        ?.sidebar?.profiles?.find((row) => row.assignment === there.agent);
      return openAgent(host, {
        agent: there.agent,
        name:
          (title && title.length > 0 ? title : undefined) ??
          profile?.name ??
          codingBuiltinOf(there.agent)?.label ??
          LOPHN_AGENT_NAME,
        session,
        machine: on,
        workspace: there.workspace?.id ?? "home",
        ...open,
      });
    }
    const entry = sessionStates.find((item) => item.session === session);
    const target =
      entry === undefined
        ? undefined
        : sessionAgentTarget(
            entry,
            sidebarAgents.profiles,
            workspace,
            sessionTitles.known.get(session)?.title,
          );
    if (
      entry === undefined ||
      target === undefined ||
      agentViewSource === undefined
    ) {
      return false;
    }
    const workflowDesk =
      open?.options?.desk === undefined
        ? sessionWorkflowDesk(entry, workspace)
        : undefined;
    const crossWorkspace = !sessionAtWorkspace(entry, workspace)
      ? (entry.workspace?.id ?? "home")
      : undefined;
    return openAgent(host, {
      agent: target.assignment,
      name: target.name,
      session,
      ...(crossWorkspace === undefined ? {} : { workspace: crossWorkspace }),
      ...open,
      ...(workflowDesk === undefined
        ? {}
        : {
            options: {
              ...open?.options,
              ...workflowDesk,
            },
          }),
    });
  };

  // kind 선언이 배치와 통로를 건드리는 유일한 길이다. 본문·열기·닫기 확인은 모두 kind의 선언에서 오고
  // 여기서는 kind 이름으로 가르지 않는다.
  const host: TabHost = {
    workspace,
    projectId,
    projectTitle: loaded.project?.title,
    appName,
    appRenamed: setAppName,
    explorerRoot,
    props,
    appScreens:
      hereAppViews?.screens !== undefined || appViews?.screens !== undefined,
    machine,
    thisComputer,
    machineData,
    desk,
    windowTabs: () => allTabs(latestLayout.current),
    viewKeeps: keeps,
    openTab,
    canSplitChatRight: (key) => {
      const layout = latestLayout.current;
      const found = findTab(layout, key);
      const at = found === null ? undefined : layout.desks[found.desk];
      return at !== undefined && canSplitRight(at, key);
    },
    openFloat: openFloatInStage,
    patchTab,
    removeTab,
    document: { noteReadPosition: notePosition },
    agents,
    agentView,
    projectSettings:
      projectId === null
        ? null
        : {
            projects: props.projects,
            projectChanged: reloadProject,
            agents: sidebarAgents.agents,
          },
  };

  // 이 창이 보이는 동안 toast 행동을 받는다. 처리기는 열 때의 최신 작업대를 본다.
  const hostRef = useRef(host);
  hostRef.current = host;

  // Project commands: 정의·실행 상태, 같은 pri_ 원격 컴퓨터 묶음, action 실패 toast, 동적 단축키.
  const windowCommands = useWindowCommands();
  const [failedCommandToast, setFailedCommandToast] = useState<{
    readonly runId: string;
    readonly title: string;
    readonly group: ProjectCommandGroup;
    readonly cmd: ProjectCommand;
    readonly run: ProjectCommandRun;
  } | null>(null);
  const seenFailedRuns = useRef<Set<string>>(new Set());
  const localProjectCommands = useProjectCommandsState(
    projectId !== null ? data : null,
    projectId,
    {
      onRunEvent(run, cmd) {
        if (
          projectId === null ||
          cmd?.kind !== "action" ||
          (run.status !== "failed" && run.status !== "timed_out")
        ) {
          return;
        }
        if (seenFailedRuns.current.has(run.run_id)) return;
        seenFailedRuns.current.add(run.run_id);
        const title =
          run.status === "timed_out"
            ? t("project-commands.toast.timed-out", { name: cmd.name })
            : t("project-commands.toast.failed", {
                name: cmd.name,
                code: run.exit_code ?? 1,
              });
        setFailedCommandToast({
          runId: run.run_id,
          title,
          group: {
            machine: machine,
            projectId,
            commands: [cmd],
            runs: new Map([[cmd.id, run]]),
            canRun: true,
          },
          cmd,
          run,
        });
      },
    },
  );
  // ---- worktree: 화면들이 나누는 값(WorktreeUiContext), 새 세션·터미널의 대상, 탭·세션 꼬리표 ----
  const sourceControl = useMemo(
    () => createSourceControlSource(data.core),
    [data.core],
  );
  const worktreeGrant = useMachineGrant(!data.here);
  const worktreeReadOnly =
    !data.here &&
    (worktreeGrant === "denied" ||
      (projectWorktrees.loaded && !projectWorktrees.canMutate));
  const projectFolderPaths = useMemo(
    () => (loaded.project?.folders ?? []).map((folder) => folder.path),
    [loaded.project],
  );
  const worktreeDialogs = useWorktreeDialogs({
    project: projectId ?? "",
    folders: projectFolderPaths,
    worktrees: projectWorktrees,
    readOnly: worktreeReadOnly,
    commandName: (id) =>
      localProjectCommands.commands.find((cmd) => cmd.id === id)?.name ?? null,
  });
  const hasWorktrees =
    projectId !== null && projectWorktrees.entries.length > 0;
  const mainBranches = useMainBranches(
    sourceControl,
    projectId,
    projectFolderPaths,
    hasWorktrees,
    projectWorktrees.entries,
  );
  // + 메뉴와 왼쪽 sidebar +가 연 세션·터미널의 체크아웃. 한 번 열면 원래 폴더(null)로 돌아간다.
  const [openTarget, setOpenTarget] = useState<string | null>(null);
  const readyTarget =
    openTarget !== null &&
    projectWorktrees.ready.some((one) => one.record.id === openTarget)
      ? openTarget
      : null;
  const takeTarget = (): { worktree?: string } => {
    const target = readyTarget;
    setOpenTarget(null);
    return target === null ? {} : { worktree: target };
  };
  const mainBranchOf = (folder?: string | null): string | null =>
    mainBranches.get(folder ?? projectFolderPaths[0] ?? "") ??
    mainBranches.get(projectFolderPaths[0] ?? "") ??
    null;
  const checkoutPicker: CheckoutPickerModel | undefined =
    projectId === null || projectWorktrees.ready.length === 0
      ? undefined
      : {
          choices: [
            {
              id: null,
              label:
                mainBranchOf() === null
                  ? t("worktree-open.label.main-plain")
                  : t("worktree-open.label.main", {
                      branch: mainBranchOf() ?? "",
                    }),
              changed: 0,
            },
            ...projectWorktrees.ready.map((entry) => ({
              id: entry.record.id,
              label: branchLabelOf(entry),
              changed: changedCountOf(entry.status),
            })),
          ],
          selected: readyTarget,
          select: setOpenTarget,
          ...(worktreeReadOnly
            ? {}
            : {
                // 메뉴는 만들기 창이 뜨며 닫힌다. 고른 대상을 숨겨 두지 않고 만든 worktree에서 바로 새 세션을 연다.
                onNew: () => {
                  setOpenTarget(null);
                  worktreeDialogs.openCreate({
                    onCreated: (record) => {
                      openNew({}, { worktree: record.id });
                    },
                  });
                },
              }),
        };
  // 탭이 묶인 worktree. agent·터미널은 연 때의 것(열린 session은 core가 아는 것), 파일 탭은 그 경로가 든 worktree다.
  const worktreeOfTab = (tab: TabItem): string | null => {
    if (tab.kind === "agent" || tab.kind === "terminal") {
      const own = worktreeOf(tab);
      if (own !== null) return own;
      const session = tab.kind === "agent" ? sessionOf(tab) : null;
      return session === null
        ? null
        : (sessionStates.find((one) => one.session === session)?.worktree ??
            null);
    }
    const path = pathOfTab(tab);
    return path === null
      ? null
      : (projectWorktrees.byPath(path)?.record.id ?? null);
  };
  // 탭이 닿는 체크아웃. Show in Source Control과 꼬리표가 쓴다. 다른 기계의 탭이나 체크아웃과 상관없는 탭(browser 등)은 null이다.
  const checkoutOfTab = (tab: TabItem): CheckoutRef | null => {
    if (projectId === null || tab.machine !== undefined) return null;
    const worktree = worktreeOfTab(tab);
    if (worktree !== null) return { kind: "worktree", id: worktree };
    const path = pathOfTab(tab);
    if (path !== null) {
      const folder = projectFolderPaths.find((one) =>
        path.startsWith(`${one.replace(/\/+$/, "")}/`),
      );
      return folder === undefined ? null : { kind: "folder", path: folder };
    }
    if (tab.kind === "agent" || tab.kind === "terminal") {
      const folder = projectFolderPaths[0];
      return folder === undefined ? null : { kind: "folder", path: folder };
    }
    return null;
  };
  const branchTagOfCheckout = (
    checkout: CheckoutRef | null,
  ): BranchTagInfo | undefined => {
    if (checkout === null || !hasWorktrees) return undefined;
    if (checkout.kind === "worktree") {
      const entry = projectWorktrees.byId(checkout.id);
      if (entry === undefined) return undefined;
      return {
        branch: branchLabelOf(entry),
        label: entry.record.label,
        path: entry.record.path,
        dirty: entry.status.dirty,
      };
    }
    const branch = mainBranchOf(checkout.path);
    return branch === null ? undefined : { branch, path: checkout.path };
  };
  const branchTagOfTab = (tab: TabItem): BranchTagInfo | undefined =>
    branchTagOfCheckout(checkoutOfTab(tab));
  // 왼쪽 sidebar의 session 줄. 이 창에 탭이 있으면 그 탭을, 없으면 core가 아는 session의 worktree를 본다.
  const branchOfSidebar = (item: SidebarSession): BranchTagInfo | null => {
    if (!hasWorktrees) return null;
    const tabs = allTabs(latestLayout.current);
    const tab =
      item.kind === "session"
        ? tabs.find(
            (one) => one.kind === "agent" && sessionOf(one) === item.ref,
          )
        : item.kind === "draft" || item.kind === "terminal"
          ? tabs.find((one) => one.key === item.ref)
          : undefined;
    if (tab !== undefined) return branchTagOfTab(tab) ?? null;
    if (item.kind !== "session") return null;
    const worktree =
      sessionStates.find((one) => one.session === item.ref)?.worktree ?? null;
    return (
      branchTagOfCheckout(
        worktree !== null
          ? { kind: "worktree", id: worktree }
          : projectFolderPaths[0] === undefined
            ? null
            : { kind: "folder", path: projectFolderPaths[0] },
      ) ?? null
    );
  };
  const worktreeUi: WorktreeUi | null =
    projectId === null
      ? null
      : {
          project: projectId,
          machine,
          here: data.here,
          readOnly: worktreeReadOnly,
          folders: projectFolderPaths,
          worktrees: projectWorktrees,
          sourceControl,
          agentChoices: agentChoiceList,
          openCreate: worktreeDialogs.openCreate,
          openRemove: worktreeDialogs.openRemove,
          openRename: worktreeDialogs.openRename,
          openAgent: (worktree, options) => {
            const at = {
              ...(worktree === null ? {} : { worktree }),
              ...(options?.prompt === undefined
                ? {}
                : { prompt: options.prompt }),
            };
            const choice =
              options?.choice === undefined
                ? undefined
                : agentChoiceList.find(
                    (one) => `${one.kind}:${one.id}` === options.choice,
                  );
            if (choice !== undefined && options?.prompt === undefined) {
              startChoice(choice, worktree ?? undefined);
              return;
            }
            openNew({}, at);
          },
          openTerminal: (worktree) =>
            void openTerminalTab(
              hostRef.current,
              worktree === null ? {} : { worktree },
            ),
          showInSourceControl,
          revealInExplorer: (path) => revealInExplorer(path),
          openDiff: (spec, options) => {
            // root가 있어야 diff 탭의 Copy Path·Reveal·Open File이 절대 경로를 안다.
            const root =
              spec.checkout.kind === "folder"
                ? spec.checkout.path
                : projectWorktrees.byId(spec.checkout.id)?.record.path;
            openGitDiff(hostRef.current, spec, {
              ...options,
              ...(root === undefined ? {} : { root }),
            });
          },
          openFile: (path, options) =>
            openFile(
              hostRef.current,
              path,
              options?.preview === true ? { preview: true } : {},
            ),
        };
  const remoteCommandGroups = useRemoteProjectCommandGroups(
    data.here && projectId !== null ? (loaded.project?.identity ?? null) : null,
    machineLists,
  );
  const projectCommandGroups = useMemo((): readonly ProjectCommandGroup[] => {
    if (projectId === null) return [];
    const localGroup: ProjectCommandGroup = {
      machine,
      projectId,
      commands: localProjectCommands.commands,
      runs: localProjectCommands.runs,
      canRun: localProjectCommands.canRun,
    };
    return [localGroup, ...remoteCommandGroups];
  }, [
    projectId,
    machine,
    localProjectCommands.commands,
    localProjectCommands.runs,
    localProjectCommands.canRun,
    remoteCommandGroups,
  ]);
  const openCommandTerminal = useCallback(
    (
      group: ProjectCommandGroup,
      cmd: ProjectCommand,
      run: ProjectCommandRun,
    ) => {
      if (run.terminal_id === null) return;
      const key = projectCommandTabKey(group.machine, group.projectId, cmd.id);
      const existing = allTabs(latestLayout.current).find(
        (tab) => tab.key === key,
      );
      const targetMachine = group.machine ?? undefined;
      if (existing !== undefined) {
        const currentRef = existing.fields?.terminal;
        if (currentRef !== run.terminal_id) {
          machineData(group.machine).terminal?.store.adopt(key, {
            terminalRef: run.terminal_id,
            generation: 0,
            folderRef: null,
          });
          patchTab(key, (cur) => ({
            title: cmd.name,
            fields: {
              ...cur.fields,
              terminal: run.terminal_id,
              dedicated: true,
              commandProject: group.projectId,
              commandId: cmd.id,
              name: cmd.name,
            },
          }));
        }
        update((item) => selectTab(item, key));
        focusTabBody(key);
        return;
      }
      openTerminalTab(hostRef.current, {
        terminal: run.terminal_id,
        dedicated: true,
        projectCommand: { project: group.projectId, id: cmd.id },
        title: cmd.name,
        docked: true,
        open: { key },
        ...(targetMachine === undefined ? {} : { machine: targetMachine }),
      });
    },
    [machineData, patchTab, update],
  );
  const openCommandPreview = useCallback(
    (_group: ProjectCommandGroup, url: string) => {
      const existing = latestDesk().tabs.find(
        (tab) => tab.kind === "browser" && tab.fields?.url === url,
      );
      if (existing !== undefined) {
        update((item) => selectTab(item, existing.key));
        focusTabBody(existing.key);
        return;
      }
      openBrowserTab(hostRef.current, url);
    },
    [update],
  );
  const openManageCommands = useCallback(() => {
    openProjectSettings(hostRef.current);
    requestAnimationFrame(() => showProjectSettingsTopic("commands"));
  }, []);
  const projectCommandActions = useMemo((): ProjectCommandActions => {
    const sourceOf = (group: ProjectCommandGroup) =>
      createProjectCommandsSource(machineData(group.machine).core);
    return {
      onRun: (group, cmd) => void sourceOf(group).run(group.projectId, cmd.id),
      onStop: (group, cmd) =>
        void sourceOf(group).stop(group.projectId, { command: cmd.id }),
      onStopAll: (group) =>
        void sourceOf(group).stop(group.projectId, { all: true }),
      onRestart: (group, cmd) =>
        void sourceOf(group).restart(group.projectId, cmd.id),
      onDismiss: (group, cmd) => {
        const key = projectCommandTabKey(
          group.machine,
          group.projectId,
          cmd.id,
        );
        void sourceOf(group)
          .stop(group.projectId, { command: cmd.id, dismiss: true })
          .then((res) => {
            if (!res.ok) return;
            machineData(group.machine).terminal?.store.delete(key);
            if (allTabs(latestLayout.current).some((tab) => tab.key === key)) {
              removeTab(key);
            }
          });
      },
      onViewTerminal: openCommandTerminal,
      onOpenPreview: openCommandPreview,
      ...(data.here && projectId !== null
        ? { onManage: openManageCommands }
        : {}),
    };
  }, [
    machineData,
    openCommandTerminal,
    openCommandPreview,
    openManageCommands,
    data.here,
    projectId,
  ]);
  // 동적 command(`project-command.<id>.(run|stop|restart)`): 기본 단축키는 없고 Settings › Keyboard에서 바인딩한다.
  const projectCommandsRef = useRef(localProjectCommands);
  projectCommandsRef.current = localProjectCommands;
  const commandIdsSignature = localProjectCommands.commands
    .map((c) => `${c.id}:${c.name}`)
    .join("\n");
  useEffect(() => {
    if (windowCommands === null || projectId === null) return;
    const sourceLabel = loaded.project?.title ?? "Project commands";
    const disposables: { dispose(): void }[] = [];
    const cmdSource = createProjectCommandsSource(data.core);
    for (const cmd of projectCommandsRef.current.commands) {
      const runId = projectCommandBindingId(cmd.id, "run");
      const stopId = projectCommandBindingId(cmd.id, "stop");
      const restartId = projectCommandBindingId(cmd.id, "restart");
      disposables.push(
        windowCommands.contribute({
          id: runId,
          title: t("project-commands.label.palette-run", { name: cmd.name }),
          other: [],
          mac: [],
          source: sourceLabel,
        }),
        windowCommands.contribute({
          id: stopId,
          title: t("project-commands.label.palette-stop", { name: cmd.name }),
          other: [],
          mac: [],
          source: sourceLabel,
        }),
        windowCommands.contribute({
          id: restartId,
          title: t("project-commands.label.palette-restart", {
            name: cmd.name,
          }),
          other: [],
          mac: [],
          source: sourceLabel,
        }),
        windowCommands.registry.register(runId, () => {
          void cmdSource.run(projectId, cmd.id);
        }),
        windowCommands.registry.register(
          stopId,
          () => {
            void cmdSource.stop(projectId, { command: cmd.id });
          },
          {
            when: () =>
              isCommandActive(projectCommandsRef.current.runs.get(cmd.id)),
          },
        ),
        windowCommands.registry.register(
          restartId,
          () => {
            void cmdSource.restart(projectId, cmd.id);
          },
          {
            when: () =>
              isCommandActive(projectCommandsRef.current.runs.get(cmd.id)),
          },
        ),
      );
    }
    return () => {
      for (const d of disposables) d.dispose();
    };
  }, [
    windowCommands,
    projectId,
    commandIdsSignature,
    data.core,
    loaded.project?.title,
  ]);
  const sessionsRef = useRef(sessionStates);
  sessionsRef.current = sessionStates;
  const agentsRef = useRef(sidebarAgents.agents);
  agentsRef.current = sidebarAgents.agents;
  const reactionEnv = {
    workspace,
    host: () => hostRef.current,
    sessions: () => sessionsRef.current,
    agents: () => agentsRef.current,
  };
  useToastHandler({
    machine,
    openSession: openSessionTab,
    revealTerminal: (ref) => {
      const existing = findTerminalTabByRef(
        hereTabs(),
        ref,
        (key) => terminal?.store.refOf(key) ?? null,
      );
      if (existing === undefined) return false;
      revealTab(existing.key);
      return true;
    },
  });

  const remoteSessionIds =
    props.sessionMachine === undefined || props.sessionMachine === machine
      ? ""
      : machineLists.entries
          .filter((entry) => entry.machine === props.sessionMachine)
          .map((entry) => entry.session)
          .join();

  // 시작 route(session·lophn·파일)는 이 project의 배치가 선 뒤 값마다 한 번 연다. session과 agent 목록을 아직 모르면 목록이 올 때 다시 본다.
  const started = useRef<{
    session?: string;
    lophn?: true;
    fresh?: object;
    settings?: true;
    settingsTab?: WorkspaceWindowProps["openSettingsTab"];
    open?: object;
    terminal?: WorkspaceWindowProps["revealTerminal"];
  }>({});
  useEffect(() => {
    if (readyWorkspace !== workspaceId) return;
    const { session, startLophn, open } = props;
    if (open !== undefined && started.current.open !== open) {
      started.current.open = open;
      openFile(host, open.path, { line: open.line });
    }
    if (session !== undefined && started.current.session !== session) {
      if (openSessionTab(session, undefined, props.sessionMachine)) {
        started.current.session = session;
      }
    }
    if (
      props.startSession !== undefined &&
      started.current.fresh !== props.startSession &&
      openNew(props.startSession)
    ) {
      started.current.fresh = props.startSession;
    }
    if (props.startSettings && started.current.settings === undefined) {
      started.current.settings = true;
      openSettingsHere?.();
    }
    if (
      props.openSettingsTab !== undefined &&
      started.current.settingsTab !== props.openSettingsTab
    ) {
      started.current.settingsTab = props.openSettingsTab;
      onSettings(props.openSettingsTab.pane);
    }
    const reveal = props.revealTerminal;
    if (
      reveal?.terminal !== undefined &&
      terminal !== undefined &&
      started.current.terminal !== reveal
    ) {
      started.current.terminal = reveal;
      const existing = findTerminalTabByRef(
        hereTabs(),
        reveal.terminal,
        (key) => terminal.store.refOf(key),
      );
      if (existing !== undefined) revealTab(existing.key);
      else openTerminalTab(host, { terminal: reveal.terminal });
    }
    if (
      startLophn !== undefined &&
      started.current.lophn !== startLophn &&
      openProjectLophn(reactionEnv)
    ) {
      started.current.lophn = startLophn;
      // 방금 만든 앱은 앱 화면과 lophn session을 붙여 나란히 본다.
      if (appId !== null) {
        update((item) =>
          item.selected !== null &&
          item.tabs.some((tab) => tab.key === appScreenKey(appId))
            ? splitTab(item, appScreenKey(appId), item.selected, "right", {
                select: "target",
              })
            : item,
        );
      }
    }
  }, [
    readyWorkspace,
    workspaceId,
    props.session,
    props.sessionMachine,
    props.startLophn,
    props.startSession,
    props.startSettings,
    props.openSettingsTab,
    props.revealTerminal,
    props.open,
    sidebarAgents.agents,
    sessionIds,
    remoteSessionIds,
  ]);

  useSurfaceRequests({
    surface,
    workspace,
    ready: readyWorkspace === workspaceId,
    host: () => hostRef.current,
    openSession: openSessionTab,
    // agent가 접힌 탭을 펴 달라는 요청. 어느 desk의 float이든 그 자리에서 펴고 desk·선택·focus는 바꾸지 않는다.
    showFloat: (key) => {
      if (globalFloats.floats.some((item) => item.key === key)) {
        globalFloats.expand(key);
      }
    },
    foldedFloats: () =>
      globalFloats.floats
        .filter(
          (item) =>
            (item.minimized || item.behind === true) &&
            workspaceKey(item.workspace) === workspaceId,
        )
        .map((item) => item.tab),
    floats: () => globalFloats.floats,
    joinFloatUrl: (target, url, profile) => {
      const localMachine = localTabMachine(hostRef.current);
      let title = t("browser.label.kind");
      try {
        const hostName = new URL(url).host;
        if (hostName !== "") title = hostName;
      } catch {
        // 주소가 아니면 기본 종류 이름을 쓴다.
      }
      return globalFloats.join(target, {
        tab: {
          key: `browser-float-${Date.now().toString(36)}`,
          kind: "browser",
          title,
          ...(localMachine === undefined ? {} : { machine: localMachine }),
          fields: { url, ...(profile === undefined ? {} : { profile }) },
        },
        workspace,
      });
    },
    takePending: pool?.takePending,
    hasPage: pool === null ? undefined : (key) => pool.carried().includes(key),
    globalTabs: globalFloats.floats.map((item) => item.tab),
    patchGlobal: globalFloats.patch,
    setGiven: (key, on) => webviews.setGiven(key, on),
    tabs: allTabs(layout).map(({ key, kind }) => ({ key, kind })),
  });

  // 넘긴 browser 탭의 page는 agent가 연 page처럼 workspace를 떠나도 살고 agent page 상한에 센다(app-frame/webview-host.tsx).
  // 되찾으면 뗀다. workspace를 떠날 때는 떼지 않는다(page가 pool에 남아 agent가 계속 다룬다).
  const handedPages = JSON.stringify(
    allTabs(layout).flatMap((tab) =>
      tab.kind === "browser" && tab.handedTab !== undefined
        ? [[tab.key, tab.handedTab]]
        : [],
    ),
  );
  const markedPages = useRef(new Map<string, string>());
  useEffect(() => {
    const now = new Map(JSON.parse(handedPages) as [string, string][]);
    for (const key of markedPages.current.keys()) {
      if (!now.has(key)) webviews.setHostTab(key, null);
    }
    for (const [key, tab] of now) {
      if (markedPages.current.get(key) !== tab) webviews.setHostTab(key, tab);
    }
    markedPages.current = now;
  }, [webviews, handedPages]);

  // 넘긴 탭을 core 표에 다시 올린다(hand.ts). core 표는 메모리라 layout을 다 읽은 뒤와 core에 다시 붙을 때(ready) 알리고, session이
  // 끝나면 다시 알려 그 session이 주인인 탭을 사람에게 되돌린다. 넘기기는 이 컴퓨터의 일이라 다른 기계의 workspace는 알리지 않는다.
  const globalFloatsRef = useRef(globalFloats);
  globalFloatsRef.current = globalFloats;
  const layoutReady = readyWorkspace === workspaceId;
  useEffect(() => {
    if (!layoutReady) return;
    const { client } = machineData(null).stores;
    return client.subscribe({ types: ["SessionEnded"] }, (message) => {
      if (message.kind === "disconnected") return;
      const globals = globalFloatsRef.current;
      void announceHanded(
        client.core,
        [
          ...(machine === null
            ? allTabs(latestLayout.current).map((tab) => ({
                tab,
                workspace,
                patch: patchTabRef.current,
              }))
            : []),
          ...globals.floats
            .filter((item) => item.workspace.machine === undefined)
            .map((item) => ({
              tab: item.tab,
              workspace: item.workspace,
              patch: globals.patch,
            })),
        ],
        undefined,
        // 다시 알리는 사이 page가 load되어 title이 바뀌었을 수 있다(그때 온 상태 알림은 core가 아직 모르는 탭이라 버려졌다). 지금 탭 값으로 알린다.
        (id, tab) =>
          reportState(
            id,
            [
              ...allTabs(latestLayout.current),
              ...globalFloatsRef.current.floats.map((item) => item.tab),
            ].find((item) => item.key === tab.key) ?? tab,
          ),
      );
    });
  }, [layoutReady]);

  // 탭 줄의 browser 탭을 이 컴퓨터의 session에 넘긴다(Hand to, session 줄·주인 chip에 끌어 놓기). 실패하면 toast로 알린다.
  const [handFailed, setHandFailed] = useState(0);
  const handTo = (key: string, session: string) => {
    const tab = hereTabs().find((item) => item.key === key);
    if (tab === undefined || machine !== null) return;
    void handTab(
      machineData(null).stores.client.core,
      tab,
      session,
      workspace,
      patchTabRef.current,
    ).then((ok) => {
      if (!ok) setHandFailed((count) => count + 1);
    });
  };
  // "Hand to"의 상대(hand.ts). 이름은 session 제목, 없으면 agent 이름이다. 다른 기계의 workspace 창은 넘기지 않아 비어 있다.
  const targetsFor = (owner: string | undefined): HandTarget[] => {
    if (machine !== null) return [];
    const entries = machineData(null).stores.sessions.get().sessions;
    const names = ownerLookup(entries, sidebarAgents.profiles);
    return handTargets(
      entries,
      workspace,
      owner,
      (session) =>
        sessionTitles.known.get(session)?.title ||
        names(session)?.name ||
        t("shell.label.owner-unknown"),
    );
  };
  // 끌기 자리로 표시할 session 줄과 주인 chip. 문자열로 접어 값이 같으면 같은 Set을 준다.
  const handSessionList = targetsFor(undefined)
    .map((target) => target.session)
    .join();
  const handSessions = useMemo(
    () => new Set(handSessionList === "" ? [] : handSessionList.split(",")),
    [handSessionList],
  );

  // 이 창의 탭 하나를 그 자리(desk, float, 뗀 창)에서 앞으로 낸다.
  const revealTab = (key: string) => {
    const found = findTab(latestLayout.current, key);
    if (found === null) {
      if (!globalFloats.floats.some((item) => item.key === key)) return false;
      globalFloats.expand(key);
      return true;
    }
    if (found.where === "detached") {
      switchDesk(found.desk);
      void props.detached?.focus({ key }).catch(() => {});
      return true;
    }
    commit(
      updateDesk(
        setActiveDesk(latestLayout.current, found.desk),
        found.desk,
        (item) => selectTab(item, key),
      ),
    );
    return true;
  };

  // 알림을 누르면 그 터미널 탭을 고른다.
  useEffect(() => {
    if (terminal === undefined) return;
    return terminal.store.onSelect(revealTab);
  }, [terminal, props.detached]);

  // 떼는 탭은 기계를 적어 가서 detached 창이 그 기계의 범위로 그린다.
  const withMachine = (tab: TabItem): TabItem =>
    tab.machine === undefined && machine !== null ? { ...tab, machine } : tab;

  // 탭을 OS 창으로 뗀다. 순서는 transfer, 창 열기, 성공했을 때만 layout 바꾸기다. 어느 단계에서
  // 실패해도 layout은 그대로라 탭이 사라지지 않는다.
  const detach = async (key: string) => {
    const api = props.detached;
    const first = deskTabs(latestDesk()).find((tab) => tab.key === key);
    if (api === undefined || first === undefined) return;
    if (whereInDesk(latestDesk(), key) === "detached") return;
    const def = tabKindOf(first.kind);
    if (def?.noDetach === true) return;
    const transfer = await (def?.transfer?.(first, hostRef.current) ?? {
      value: null,
      views: [],
    });
    if (transfer === null) return;
    // transfer가 탭 값을 바꿨을 수 있고 그 사이 탭이 닫혔을 수 있다.
    const tab = deskTabs(latestDesk()).find((item) => item.key === key);
    if (tab === undefined) return;
    let bounds;
    try {
      ({ bounds } = await api.open({
        project: workspaceId,
        tab: slimDetachedTab(withPosition(withMachine(tab))),
        transfer,
        bounds: null,
      }));
    } catch {
      return;
    }
    for (const session of transfer.views) {
      transferredViews.current.add(session);
    }
    if (whereInDesk(latestDesk(), key) === null) {
      void api.close({ key }).catch(() => {});
      return;
    }
    update((item) => detachTab(item, key, bounds, machine ?? undefined));
  };

  // 최신 작업대를 보도록 ref로 건넨다. key가 있는 event는 그 탭이 있는 desk에 적용한다(보이는 desk가
  // 아니어도). 숨은 desk의 창은 숨었을 뿐이라 갑자기 사라지면(docked) 그 desk가 받는다.
  const onDetachedEvent = (event: DetachedEvent) => {
    const all = latestLayout.current;
    if (event.kind === "moved") {
      // main이 저장할 때 살아 있는 창의 bounds를 채운다.
      persistRef.current(all);
    } else if (event.kind === "open-tab") {
      openTab(
        distinctAgentTab(latestDesk(), event.tab as TabItem, allTabs(all)),
      );
    } else if (event.kind === "opened") {
      update((item) =>
        openDetachedTab(item, event.tab as TabItem, event.bounds),
      );
    } else if (
      event.kind === "docked" ||
      event.kind === "changed" ||
      event.kind === "closed"
    ) {
      const found = findTab(all, event.key);
      if (found === null) return;
      if (event.kind !== "closed" && found.where !== "detached") return;
      if (event.kind === "docked") {
        const tab = event.tab as TabItem;
        if (event.transfer !== null) {
          tabKindOf(tab.kind)?.receive?.(tab, event.transfer, hostRef.current);
        }
        updateAt(found.desk, (item) => reattachTab(item, event.key, tab));
        if (found.desk === all.active) focusTabBody(event.key);
      } else if (event.kind === "changed") {
        updateAt(found.desk, (item) => ({
          ...item,
          detached: item.detached.map((entry) =>
            entry.tab.key === event.key
              ? { ...entry, tab: event.tab as TabItem }
              : entry,
          ),
        }));
      } else {
        const closed = all.desks[found.desk]?.detached.find(
          (entry) => entry.tab.key === event.key,
        )?.tab;
        if (closed !== undefined) rememberClosed(closed);
        updateAt(found.desk, (item) => closeDetached(item, event.key));
      }
    }
  };
  const onDetachedEventRef = useRef(onDetachedEvent);
  onDetachedEventRef.current = onDetachedEvent;
  useEffect(
    () =>
      props.detached?.subscribe((event) => onDetachedEventRef.current(event)),
    [props.detached],
  );
  // project를 떠나면 이 project의 detached 창을 닫는다. 상태는 layout의 detached로 남아 다시 열 때 되살아난다.
  useEffect(
    () => () => {
      void props.detached?.close({ key: null }).catch(() => {});
    },
    [workspaceId, props.detached],
  );

  // 탭 본문. 고르지 않아도 남겨 둘 kind(앱 패널, browser, artifact)는 keep이 그리고 shown으로 보임을 정한다.
  // webview는 host가 key로 한 번만 만들고 옮기지 않으므로 desk나 탭을 바꿔 다시 mount해도 page가 이어진다.
  // 본문은 탭의 기계 범위에서 그린다. 이 컴퓨터에서만 서는 kind의 탭이 다른 기계의 것이면 "This opens only on <이름>"이다.
  const bodyOf = (tab: TabItem, active: boolean): ReactNode => {
    const def = tabKindOf(tab.kind);
    const tabMachine = tabMachineOf(tab, machine, thisComputer);
    return (
      <TabScope key={tab.key} tab={tab} workspaceMachine={machine}>
        {tabMachine !== null && isThisComputerOnly(def, tab) ? (
          <OnlyHere machine={machineItemOf(machinesView, tabMachine)} />
        ) : (
          <TabBoundary>
            {def?.keep?.(tab, true, host) ??
              def?.render?.(tab, active, host) ?? (
                <h1 className={styles.heading}>{tab.title}</h1>
              )}
          </TabBoundary>
        )}
      </TabScope>
    );
  };

  // 탭 줄이 그리는 탭: 아이콘은 kind가 정하고(파일 종류, agent의 profile, harness vendor) 이름 뒤에 상태 점이 붙는다.
  const iconOfTab = (tab: TabItem): ReactNode => {
    const def = tabKindOf(tab.kind);
    return def === undefined
      ? null
      : (def.iconOf?.(tab, host) ?? (
          <Icon icon={def.icon} pixels={iconPixels("small")} />
        ));
  };
  // 본문이 바뀌는 탭(Agents 탭의 열린 agent)은 kind가 이름을 정한다.
  const titleOfTab = (tab: TabItem): string =>
    tabKindOf(tab.kind)?.titleOf?.(tab, host) ?? tab.title;
  const renamable = (tab: TabItem) => {
    const def = tabKindOf(tab.kind);
    return (
      def?.rename !== undefined &&
      !(
        def.renameThisComputerOnly === true &&
        tabMachineOf(tab, machine, thisComputer) !== null
      )
    );
  };
  // 다른 기계의 workspace에 둔 이 컴퓨터의 탭은 "This computer" 꼬리표다. Settings 탭은 안에서 기계를 고르므로 꼬리표가 없다.
  const stripMachine = (tab: TabItem) => {
    if (tab.kind === "settings") return undefined;
    const on = tabMachineOf(tab, machine, thisComputer);
    if (on === null)
      return machine === null ? undefined : t("machines.button.this-computer");
    return machineLists.names.get(on);
  };
  // 탭 머리의 주인 avatar와 기본이 아닌 browser profile.
  const marksOf = (tab: TabItem) => {
    const profile = shownProfile(tab, browserProfiles);
    return {
      ...(tab.owner === undefined ? {} : { owner: tab.owner }),
      ...(profile === undefined ? {} : { profile }),
    };
  };
  const stripTab = (tab: TabItem): StripTab => ({
    key: tab.key,
    title: titleOfTab(tab),
    icon: iconOfTab(tab),
    dot: tabKindOf(tab.kind)?.dotOf?.(tab, host) ?? null,
    preview: tab.preview === true,
    unsaved: isUnsaved(tab.key),
    renamable: renamable(tab),
    ...(stripMachine(tab) === undefined ? {} : { machine: stripMachine(tab) }),
    ...(branchTagOfTab(tab) === undefined
      ? {}
      : { branch: branchTagOfTab(tab) }),
    ...marksOf(tab),
  });

  // 사람이 닫은 탭. 창 전체에서 최근 몇 개를 기억해 Ctrl/Cmd+Shift+T가 되살린다. 이름 바꾸기·
  // 휴지통으로 사라진 탭은 사람이 닫은 것이 아니라서 넣지 않는다.
  const closedTabs = useRef<TabItem[]>([]);
  const rememberClosed = (tab: TabItem) => {
    if (tabKindOf(tab.kind)?.noReopen) return;
    const position = positions.current[tab.key] ?? tab.readPosition;
    closedTabs.current = [
      position === undefined ? tab : { ...tab, readPosition: position },
      ...closedTabs.current.filter((item) => item.key !== tab.key),
    ].slice(0, CLOSED_TABS_MAX);
  };

  // 확인이 필요한 kind는 사람이 확인해야 닫는다. 취소하면 탭을 유지한다.
  const close = (key: string) => {
    const tab = allTabs(latestLayout.current).find((item) => item.key === key);
    if (tab === undefined) return;
    const confirm = tabKindOf(tab.kind)?.beforeClose?.(tab, host);
    if (!confirm) {
      rememberClosed(tab);
      removeTab(key);
      return;
    }
    void confirm.then((remove) => {
      if (!remove) return;
      rememberClosed(tab);
      removeTab(key);
    });
  };

  // desk의 x. 사람이 desk를 끝내는 것이라 확인 dialog를 거친다.
  const [closingDesk, setClosingDesk] = useState<string | null>(null);
  const closeSummary = (target: Desk): DeskCloseSummary => {
    const tabs = deskTabs(target);
    return {
      tabs: tabs.length,
      terminals: tabs.filter((tab) => tab.kind === "terminal").length,
      detached: target.detached.length,
      unsaved: tabs
        .filter((tab) => isUnsaved(tab.key))
        .map((tab) => ({
          title: titleOfTab(tab),
          path: tabKindOf(tab.kind)?.pathOf?.(tab) ?? tab.key,
        })),
    };
  };
  // 그 desk의 tab·float·창을 보통 닫기 길(kind의 beforeClose)로 하나씩 닫고 desk를 지운다. 이미 확인했으므로 터미널은
  // 되묻지 않고, 저장이 안 되는 파일처럼 잃을 것이 남는 질문만 묻는다. 하나라도 거절하면 거기서 멈추고 desk는 남는다.
  const finishDesk = async (key: string) => {
    const target = latestLayout.current.desks[key];
    if (target === undefined || key === MAIN_DESK) return;
    const isCustom = target.workflow === undefined;
    const isFinishedInstance =
      target.workflowInstance !== undefined &&
      !runningWorkflowsRef.current.some(
        (item) => item.id === target.workflowInstance,
      );
    if (!isCustom && !isFinishedInstance) return;
    for (const tab of deskTabs(target)) {
      const confirm = tabKindOf(tab.kind)?.beforeClose?.(tab, host, {
        confirmed: true,
      });
      if (confirm && !(await confirm)) return;
      removeTab(tab.key);
    }
    if (target.workflowInstance !== undefined) {
      dismissedWorkflowDesks.current.add(target.workflowInstance);
    }
    commit(removeDesk(latestLayout.current, key), true, true);
  };

  // 탭이 파일이면 그 절대 경로. Copy Path·Reveal in Explorer가 이 탭에만 생긴다.
  const pathOfTab = (tab: TabItem): string | null =>
    tabKindOf(tab.kind)?.pathOf?.(tab) ?? null;

  const relativePath = (path: string): string => {
    const folder = (loaded.project?.folders ?? []).find((item) =>
      path.startsWith(`${item.path.replace(/\/+$/, "")}/`),
    );
    return folder === undefined
      ? path
      : path.slice(folder.path.replace(/\/+$/, "").length + 1);
  };

  const copyPath = (path: string, relative: boolean) => {
    void globalThis.navigator?.clipboard?.writeText(
      relative ? relativePath(path) : path,
    );
  };

  // 탭 menu의 여러 개 닫기(Close others, Close group 등)가 사람에게 묻는 중인 것. 터미널과 파일을 한 dialog에 줄로 보인다.
  const [closingTabs, setClosingTabs] = useState<{
    readonly keys: readonly string[];
    readonly terminals: readonly TabsCloseRow[];
    readonly lost: readonly TabsCloseRow[];
  } | null>(null);
  // 파일의 마지막 고침을 먼저 보낸 뒤, 멈출 터미널과 저장하지 못한 파일이 있으면 한 번만 묻는다. 없으면 바로 닫는다.
  const closeMany = async (scope: CloseScope, key: string) => {
    const keys = closeTargets(latestDesk(), scope, key, isUnsaved);
    const tabs = latestDesk().tabs.filter((tab) => keys.includes(tab.key));
    await Promise.all(
      tabs
        .filter((tab) => isUnsaved(tab.key))
        .map((tab) => editorSessions?.flush(tab.key)),
    );
    const live = await Promise.all(
      tabs.map(
        (tab) =>
          terminal !== undefined &&
          tab.kind === "terminal" &&
          terminalLive(terminal, tab.key),
      ),
    );
    const rowOf = (tab: TabItem): TabsCloseRow => {
      const path = pathOfTab(tab);
      return {
        key: tab.key,
        title: titleOfTab(tab),
        icon: iconOfTab(tab),
        ...(path === null ? {} : { path }),
      };
    };
    const terminals = tabs.filter((_, at) => live[at] === true).map(rowOf);
    const lost = tabs.filter((tab) => isUnsaved(tab.key)).map(rowOf);
    if (terminals.length === 0 && lost.length === 0) {
      await finishMany(keys, []);
      return;
    }
    setClosingTabs({ keys, terminals, lost });
  };
  // 사람이 확인한 tab들을 닫는다. 터미널은 되묻지 않고 확인한 파일의 남은 고침은 버린다. 그 사이 새로 저장이 남은 파일은
  // 그 tab에서 묻고, 계속 편집을 고르면 거기서 멈춘다(남은 tab도 닫지 않는다).
  const finishMany = async (
    keys: readonly string[],
    lost: readonly string[],
  ) => {
    for (const target of keys) {
      const tab = latestDesk().tabs.find((item) => item.key === target);
      if (tab === undefined) continue;
      if (lost.includes(target)) editorSessions?.discard(target);
      const confirm = tabKindOf(tab.kind)?.beforeClose?.(tab, host, {
        confirmed: true,
      });
      if (confirm && !(await confirm)) return;
      rememberClosed(tab);
      removeTab(target);
    }
  };

  // Reveal in Explorer. 오른쪽 sidebar를 열고 Files에서 그 파일을 알린다.
  const [reveal, setReveal] = useState<{
    readonly path: string;
    readonly nonce: number;
  } | null>(null);
  const revealInExplorer = (path: string) => {
    setPanel("explorer");
    setRightOpen(true);
    setReveal({ path, nonce: Date.now() });
  };

  // Ctrl/Cmd+Shift+E. 오른쪽 sidebar가 Files를 고르고 Explorer가 고른 줄에 focus를 받는다(받으면 내려놓는다).
  const [explorerFocusAsked, setExplorerFocusAsked] = useState(false);
  // desk.rename이 desk 목록을 이름 바꾸기 상태로 여는 신호.
  const [deskRenameAsk, setDeskRenameAsk] = useState(0);

  // path 자신이거나 그 폴더 안에 있는 열린 파일 탭.
  const tabsAt = (path: string) =>
    allTabs(latestLayout.current).filter(
      (tab) =>
        tab.kind === "document_editor" &&
        (tab.key === path || tab.key.startsWith(`${path}/`)),
    );

  // 저장이 남은 파일은 지금 있는 close guard 흐름(beforeClose)으로 사람에게 묻는다. 하나라도 거절하면 false다.
  const releaseTabs = async (tabs: readonly TabItem[]): Promise<boolean> => {
    for (const tab of tabs) {
      const confirm = tabKindOf(tab.kind)?.beforeClose?.(tab, host);
      if (confirm && !(await confirm)) return false;
    }
    return true;
  };

  // sidebar의 이름 바꾸기·끌어 옮기기. 열려 있던 파일은 옮긴 경로의 탭으로 다시 연다.
  const moveFile = async (
    from: string,
    to: string,
  ): Promise<TabAwareResult> => {
    const open = tabsAt(from);
    if (!(await releaseTabs(open))) return { ok: false, code: "cancelled" };
    const result = await source.rename(from, to);
    if (!result.ok) return result;
    for (const tab of open) removeTab(tab.key);
    for (const tab of open) openFile(host, to + tab.key.slice(from.length));
    return result;
  };

  // sidebar에서 휴지통으로 보낸 파일의 열린 탭은 닫는다. 휴지통을 못 쓰면 탭도 그대로다.
  const trashFile = async (path: string): Promise<TabAwareResult> => {
    const open = tabsAt(path);
    if (!(await releaseTabs(open))) return { ok: false, code: "cancelled" };
    const result = await source.trash(path);
    if (!result.ok) return result;
    for (const tab of open) removeTab(tab.key);
    return result;
  };

  // Explorer의 연결 폴더 더하기·빼기. 성공하면 바뀐 폴더 목록으로 sidebar를 다시 그린다.
  // 사람이 선택기를 닫는 것(null)은 실패가 아니다. 빼는 폴더가 지금 루트면 첫 폴더로 돌아간다.
  const addProjectFolder = async (): Promise<boolean> => {
    if (projectId === null) return false;
    const result = await source.addFolder(projectId);
    if (!result.ok) return false;
    if (result.value !== null) {
      const view = result.value;
      setLoaded((state) => ({ ...state, project: view }));
    }
    return true;
  };
  const removeProjectFolder = async (path: string): Promise<boolean> => {
    if (projectId === null) return false;
    const result = await source.removeFolder(projectId, path);
    if (!result.ok) return false;
    const view = result.value;
    setLoaded((state) => ({ ...state, project: view }));
    if (explorerRoot === path) setExplorerRoot(undefined);
    return true;
  };

  const pickFile = filePicker();

  // 창 팔레트의 작업대 행. 고르면 이 작업대 안의 대상으로만 간다.
  const palette = usePaletteEnv();
  const selectKey = (key: string) => {
    update((item) => selectTab(item, key));
    focusTabBody(key);
  };
  // tabs의 탭을 float 층 가운데 60% 크기의 패널로 띄운다(창의 float, 모든 workspace에 남는다). 앱 panel 화면은 마지막 float
  // 자리가 있으면 거기다. agent의 탭은 그 agent의 패널에 든다. float 층을 못 쟀거나 float이 상한이면 아무것도 하지 않는다.
  const floatByKey = (key: string) => {
    if (stageSize === undefined) return;
    const tab = latestDesk().tabs.find((item) => item.key === key);
    if (tab === undefined) return;
    const remembered =
      tab.kind === "app_panel" && tab.app !== undefined
        ? shellPrefs.appPanelFloatRects[tab.app]
        : undefined;
    const rect =
      remembered === undefined
        ? newFloatRect(stageSize)
        : clampFloatRect(remembered, stageSize);
    const added = globalFloats.add({
      tab: { ...withPosition(tab), preview: false },
      workspace,
      rect,
      minimized: false,
      pinned: true,
      title: tab.title,
      ...(tab.owner === undefined ? {} : { stack: tab.owner }),
    });
    if (added) update((d) => closeTab(d, key));
  };
  // float 패널의 탭들을 이 desk 탭 줄 끝에 한 칸으로 내린다(Dock). 다른 workspace의 탭은 transfer로 다시 연다. 앱 panel만 key를
  // 새로 짓는다(float의 key는 앱·화면으로 정해져 있다). 받는 쪽 `receive`는 이 desk의 TabHost로 부른다.
  const dockFloatTabs = (
    tabs: readonly { tab: TabItem; transfer?: TabTransfer }[],
    shown: string,
  ): boolean => {
    const placed = tabs.map(({ tab, transfer }) => ({
      tab:
        tab.kind === "app_panel"
          ? { ...tab, key: newKey(), title: tab.title }
          : tab,
      from: tab.key,
      transfer,
    }));
    const owner = placed[0]?.tab.owner;
    const label =
      placed.length > 1 && owner !== undefined
        ? ownerName(owner)?.name
        : undefined;
    const shownKey =
      placed.find((item) => item.from === shown)?.tab.key ?? shown;
    const next = dockTabs(
      latestDesk(),
      placed.map((item) => item.tab),
      shownKey,
      label,
    );
    if (next === latestDesk()) return false;
    for (const item of placed) {
      if (item.transfer !== undefined) {
        tabKindOf(item.tab.kind)?.receive?.(
          item.tab,
          item.transfer,
          hostRef.current,
        );
      }
    }
    update(() => next);
    return true;
  };
  const dockFloatRef = useRef(dockFloatTabs);
  dockFloatRef.current = dockFloatTabs;
  const { registerDesk } = globalFloats;
  useEffect(
    () =>
      registerDesk({
        workspace,
        dock: (tabs, shown) => dockFloatRef.current(tabs, shown),
        menu: (key, at) => setTabMenu({ key, ...at, floating: true }),
      }),
    [registerDesk, workspaceId],
  );
  usePaletteScope(() =>
    workspaceScope({
      desk,
      floats: globalFloats.set,
      files: loaded.files,
      bookmarks: bookmarkList.state === "ok" ? bookmarkList.bookmarks : [],
      projectCommands:
        projectId === null
          ? []
          : localProjectCommands.commands.map((command) => ({
              command,
              run: localProjectCommands.runs.get(command.id),
            })),
      terminal: terminal !== undefined,
      platform: palette.platform,
      keys: windowCommands?.overrides() ?? {},
      // 다른 기계의 project도 설정 행이 없다(그 기계에서 바꾼다).
      home: projectId === null || !data.here,
      worktrees: projectId !== null && !worktreeReadOnly,
      search:
        palette.search && projectId !== null
          ? (query) =>
              palette.search!(query, { kind: "project", id: projectId })
          : undefined,
      go: (target) => {
        if (target.kind === "tab") selectKey(target.key);
        else if (target.kind === "document") openDocumentRow(target.document);
        else if (target.kind === "bookmark") openBrowserTab(host, target.url);
        else if (target.kind === "project-command" && projectId !== null) {
          const cmdSource = createProjectCommandsSource(data.core);
          if (target.action === "run") {
            void cmdSource.run(projectId, target.id);
          } else if (target.action === "stop") {
            void cmdSource.stop(projectId, { command: target.id });
          } else if (target.action === "restart") {
            void cmdSource.restart(projectId, target.id);
          }
        } else if (target.kind === "action") {
          if (target.action === "home") onHome();
          else if (target.action === "settings") onSettings();
          else if (target.action === "project-settings") {
            openProjectSettings(host);
          } else if (target.action === "terminal") openTerminalTab(host);
          else if (target.action === "new-worktree") {
            worktreeDialogs.openCreate();
          } else if (target.action === "source-control") {
            setPanel("source-control");
            setRightOpen(true);
          } else if (target.action === "float") {
            const tab = focusTab(latestDesk());
            if (tab !== undefined) floatByKey(tab.key);
          } else if (target.action === "dock") {
            const top = topFloat(globalFloats.set);
            if (top !== undefined) void globalFloats.dock(top.tab.key);
          } else if (target.action === "minimize") {
            const top = topFloat(globalFloats.set);
            if (top !== undefined) globalFloats.minimize(top.tab.key);
          }
        }
      },
    }),
  );

  // 작업대 단축키의 command는 작업대가 갖는다. 키는 창의 keybinding service가 표(protocol의 shell/keybindings.ts)로
  // 정하고, main이 먼저 받는 것(macOS의 Cmd+W)도 같은 command id로 온다. 지금 배치는 latestLayout에서 읽는다.
  const openQuickFiles = useOpenPalette();
  const runCommand = (command: Command, arg?: number | string) => {
    const current = latestDesk();
    const n = typeof arg === "number" ? arg : undefined;
    switch (command) {
      case "tab.next":
      case "tab.prev": {
        const next = stepTab(current, command === "tab.next" ? 1 : -1);
        if (next.selected !== current.selected) selectKey(next.selected!);
        return;
      }
      case "tab.nth": {
        const entries = deskEntries(current);
        const entry = n === 0 ? entries.at(-1) : entries[(n ?? 1) - 1];
        const key = entry?.group?.focus ?? entry?.key;
        if (key !== undefined && key !== current.selected) selectKey(key);
        return;
      }
      case "tab.close": {
        if (current.selected !== null) close(current.selected);
        return;
      }
      case "tab.reopen": {
        while (closedTabs.current.length > 0) {
          const [last, ...rest] = closedTabs.current;
          closedTabs.current = rest;
          if (findTab(latestLayout.current, last!.key) !== null) continue;
          openTab({ ...last!, preview: false });
          focusTabBody(last!.key);
          return;
        }
        return;
      }
      case "tab.move-left":
      case "tab.move-right": {
        const key = entryKey(current);
        const at = current.tabs.findIndex((tab) => tab.key === key);
        if (at >= 0) {
          update((item) =>
            moveTab(item, key!, at + (command === "tab.move-left" ? -1 : 1)),
          );
        }
        return;
      }
      case "pane.focus": {
        const group = groupOf(current, current.selected);
        const key =
          group === null ? undefined : leavesOf(group.layout)[(n ?? 1) - 1];
        if (key === undefined) return;
        update((item) => focusLeaf(item, (n ?? 1) - 1));
        focusTabBody(key);
        return;
      }
      case "pane.focus-left":
      case "pane.focus-right":
      case "pane.focus-up":
      case "pane.focus-down": {
        const group = groupOf(current, current.selected);
        if (group === null || current.selected === null) return;
        const key = neighborLeaf(
          group.layout,
          current.selected,
          command.slice("pane.focus-".length) as PaneDirection,
        );
        if (key === null) return;
        update((item) => selectTab(item, key));
        focusTabBody(key);
        return;
      }
      case "pane.split":
      case "pane.split-down":
        if (current.selected !== null) {
          splitNext(
            current.selected,
            command === "pane.split" ? "right" : "bottom",
          );
        }
        return;
      case "pane.swap-left":
      case "pane.swap-right":
      case "pane.swap-up":
      case "pane.swap-down": {
        const group = groupOf(current, current.selected);
        const from = current.selected;
        if (group === null || from === null) return;
        const to = neighborLeaf(
          group.layout,
          from,
          command.slice("pane.swap-".length) as PaneDirection,
        );
        if (to === null) return;
        // 고른 tab이 selected로 남아 swapTabs의 settle이 focus를 그 tab의 새 칸으로 옮긴다.
        update((item) => swapTabs(item, from, to));
        focusTabBody(from);
        return;
      }
      case "pane.stack-next":
      case "pane.stack-prev": {
        const from = current.selected;
        if (from === null) return;
        const next = cyclePane(
          current,
          from,
          command === "pane.stack-next" ? 1 : -1,
        ).selected;
        if (next !== null && next !== from) selectKey(next);
        return;
      }
      case "tab.rename":
      case "tab.close-others":
      case "tab.close-right":
      case "tab.close-saved":
      case "tab.close-all":
      case "tab.keep-open":
      case "tab.copy-path":
      case "tab.copy-relative-path":
      case "tab.reveal":
      case "tab.float":
      case "tab.detach":
      case "pane.unstack":
      case "pane.remove":
      case "pane.unsplit":
      case "pane.close-others":
      case "pane.close-group":
        if (current.selected !== null) {
          runTabAction(TAB_ACTIONS[command], current.selected);
        }
        return;
      case "desk.new":
        newDesk();
        return;
      case "desk.next":
      case "desk.prev": {
        const at = deskOrder.findIndex(
          (item) => item.key === latestLayout.current.active,
        );
        const step = command === "desk.next" ? 1 : -1;
        const target =
          deskOrder[(at + step + deskOrder.length) % deskOrder.length];
        if (target !== undefined) selectDesk(target.key);
        return;
      }
      case "desk.nth": {
        const target = deskOrder[(n ?? 1) - 1];
        if (target !== undefined) selectDesk(target.key);
        return;
      }
      case "desk.rename": {
        const own = latestLayout.current.desks[latestLayout.current.active];
        if (
          own !== undefined &&
          own.key !== MAIN_DESK &&
          (own.workflow === undefined || own.workflowInstance !== undefined)
        ) {
          setDeskRenameAsk((count) => count + 1);
        }
        return;
      }
      case "desk.close":
        requestCloseDesk(latestLayout.current.active);
        return;
      case "float.dock": {
        const top = topFloat(globalFloats.set);
        if (top === undefined) return;
        void globalFloats.dock(top.tab.key);
        focusTabBody(top.tab.key);
        return;
      }
      case "float.minimize":
        globalFloats.minimizeLoose();
        return;
      case "new.terminal":
        openTerminalTab(hostRef.current);
        return;
      case "new.browser":
        openBrowserTab(hostRef.current);
        return;
      case "new.agent":
        void openLophn();
        return;
      case "new.document":
        void pickFile?.().then((path) => {
          if (path !== null) openFile(hostRef.current, path);
        });
        return;
      case "sidebar.toggle-right":
        setRightOpen((open) => !open);
        return;
      case "nav.back":
        if (backAt >= 0) walk(backAt);
        return;
      case "nav.forward":
        if (forwardAt >= 0) walk(forwardAt);
        return;
      case "settings.open":
        onSettings();
        return;
      // Inbox·Jobs overlay는 왼쪽 sidebar 안의 상태라 여기서 열 길이 없다. 단추가 overlay에서 부르는 탭 열기와 같은 것을 연다.
      case "inbox.open":
        openInbox(hostRef.current);
        return;
      case "jobs.open":
        openJobs(hostRef.current);
        return;
      case APP_PANEL: {
        if (typeof arg !== "string" || !hostRef.current.appScreens) return;
        const app = panelApps?.ok
          ? panelApps.value.find((item) => item.app === arg)
          : undefined;
        if (panelApps?.ok && !app?.hasDesktopScreen) return;
        showAppPanel(
          arg,
          app?.name ?? t("project-workspace.label.kind-app-panel"),
        );
        return;
      }
      case "sidebar.toggle":
        setLeftOpen((open) => !open);
        return;
      case "source-control.focus":
        if (projectId === null) return;
        setPanel("source-control");
        setRightOpen(true);
        return;
      case "worktree.new":
        if (projectId === null || worktreeReadOnly) return;
        worktreeDialogs.openCreate();
        return;
      case "explorer.focus":
        if (projectId === null) return;
        setPanel("explorer");
        setRightOpen(true);
        setExplorerFocusAsked((loaded.project?.folders.length ?? 0) > 0);
        return;
      case "search.open":
        if (source.searchSource !== undefined && projectId !== null) {
          openSearchShortcut(hostRef.current);
        }
        return;
      case "terminal.focus": {
        if (terminal === undefined) return;
        // 지금 desk의 터미널을 먼저 찾고, 없으면 다른 desk의 터미널로 간다.
        const found = [...current.tabs, ...allTabs(latestLayout.current)].find(
          (tab) => tab.kind === "terminal",
        );
        if (found === undefined) openTerminalTab(hostRef.current);
        else openTab(found);
        return;
      }
      case "files.quick-open":
        openQuickFiles();
        return;
    }
  };
  const handlersOf = (commands: readonly Command[]) =>
    Object.fromEntries(
      commands.map((command) => [
        command,
        (arg: unknown) => runCommand(command, arg as number | string),
      ]),
    );
  // 이 창에 그 통로가 아예 없는 command는 올리지 않아 키가 넘어간다.
  const absent = new Set<Command>([
    ...(terminal === undefined
      ? (["new.terminal", "terminal.focus"] as const)
      : []),
    ...(browserApi === null ? (["new.browser"] as const) : []),
    ...(pickFile === undefined ? (["new.document"] as const) : []),
    ...(agentViewSource === undefined ? (["new.agent"] as const) : []),
    ...(source.searchSource === undefined || projectId === null
      ? (["search.open"] as const)
      : []),
    ...(props.jobs === undefined ? (["jobs.open"] as const) : []),
    ...(projectId === null
      ? ([
          "explorer.focus",
          "source-control.focus",
          "worktree.new",
          "desk.new",
          "desk.next",
          "desk.prev",
          "desk.nth",
          "desk.rename",
          "desk.close",
        ] as const)
      : []),
  ]);
  // 지금 일이 있을 때만 받는 command. menu가 그 항목을 보이는 때와 같은 사정(menuStateOf)이다.
  const stateNow = () => {
    const tab = focusTab(desk);
    return tab === undefined ? undefined : menuStateOf(tab);
  };
  const gated: readonly (readonly [readonly Command[], () => boolean])[] = [
    [
      [
        "pane.focus",
        "pane.focus-left",
        "pane.focus-right",
        "pane.focus-up",
        "pane.focus-down",
        "pane.swap-left",
        "pane.swap-right",
        "pane.swap-up",
        "pane.swap-down",
      ],
      () => (stateNow()?.group ?? 0) >= 2,
    ],
    [
      ["pane.unsplit", "pane.close-group"],
      () => (stateNow()?.group ?? 0) >= 2 || stateNow()?.bundle === true,
    ],
    [["pane.remove"], () => (stateNow()?.group ?? 0) >= 3],
    [
      [
        "pane.stack-next",
        "pane.stack-prev",
        "pane.unstack",
        "pane.close-others",
      ],
      () => stateNow()?.stacked === true,
    ],
    [["tab.rename"], () => stateNow()?.renamable === true],
    [["tab.keep-open"], () => stateNow()?.preview === true],
    [["tab.detach"], () => stateNow()?.canDetach === true],
    [
      ["tab.copy-path", "tab.copy-relative-path", "tab.reveal"],
      () => stateNow()?.file === true,
    ],
    [["nav.back"], () => backAt >= 0],
    [["nav.forward"], () => forwardAt >= 0],
    [["float.dock"], () => topFloat(globalFloats.set) !== undefined],
    [
      ["float.minimize"],
      () =>
        globalFloats.set.floats.some((item) => !item.pinned && !item.minimized),
    ],
  ];
  const gatedIds = new Set(gated.flatMap(([ids]) => ids));
  useCommands(
    handlersOf(
      WORKSPACE_COMMANDS.filter(
        (command) => !absent.has(command) && !gatedIds.has(command),
      ),
    ),
  );
  for (const [ids, when] of gated) {
    useCommands(handlersOf(ids.filter((command) => !absent.has(command))), {
      when,
    });
  }
  useCommands(hostRef.current.appScreens ? handlersOf([APP_PANEL]) : {});

  const currentTab = focusTab(desk);
  const currentCheckout =
    currentTab === undefined ? null : checkoutOfTab(currentTab);
  // 활성 탭의 체크아웃이 바뀌면 Source Control 패널이 다시 그것을 따라간다.
  const currentCheckoutKey =
    currentCheckout === null ? "" : checkoutKey(currentCheckout);
  useEffect(() => {
    scStore.follow(currentCheckoutKey);
  }, [scStore, currentCheckoutKey]);

  // sidebar의 Current는 이 창에 열린 탭이고 이름과 점은 탭 줄과 같다. 다른 자리·떼어 낸 창의 탭도 이 창의 것이다.
  const windowTabs = allTabs(layout);
  const agentTabTitles = new Map(
    windowTabs.flatMap((tab) => {
      if (tab.kind !== "agent") return [];
      const session = sessionOf(tab);
      return session === null ? [] : [[session, tab.title] as const];
    }),
  );
  const sidebarDesks = layoutDesks(layout);
  // 첫 메시지 전이라 session이 없는 Agent 탭. sidebar의 draft 줄이다.
  const agentDrafts = windowTabs.filter(
    (tab) => tab.kind === "agent" && sessionOf(tab) === null,
  );
  // 왼쪽 sidebar 줄(lophn session, draft, 터미널)의 탭. 모든 desk에서 찾는다.
  const sidebarTabOf = (item: SidebarSession): TabItem | undefined =>
    allTabs(latestLayout.current).find((tab) =>
      item.kind === "terminal" || item.kind === "draft"
        ? tab.key === item.ref
        : tab.kind === "agent" && sessionOf(tab) === item.ref,
    );
  // 왼쪽 sidebar가 강조할 줄: 고른 tab의 session, draft, 터미널.
  const currentSession =
    currentTab?.kind === "agent" ? sessionOf(currentTab) : null;
  const selectedSessionKey =
    currentTab === null || currentTab === undefined
      ? undefined
      : currentTab.kind === "agent"
        ? currentSession === null
          ? sessionKey({ kind: "draft", ref: currentTab.key })
          : sessionKey({ kind: "session", ref: currentSession })
        : currentTab.kind === "terminal"
          ? sessionKey({ kind: "terminal", ref: currentTab.key })
          : undefined;
  const terminalTabs = windowTabs.flatMap((tab) =>
    tab.kind === "terminal" ? [tab.key] : [],
  );
  const panelTerminals = usePanelTerminals(
    terminal,
    isHome ? HOME_TERMINAL_PROJECT : projectId,
    terminalTabs,
    workspaceId,
  );

  // 이름은 탭 화면이 아니라 여기서 모든 터미널 탭에 맞춘다. 그려진 탭만 맞추면 숨은 탭의 이름이 갈라진다.
  const subscribeTerminal = useCallback(
    (listener: () => void) => terminal?.store.subscribe(listener) ?? (() => {}),
    [terminal],
  );
  const terminalVersion = useSyncExternalStore(
    subscribeTerminal,
    () => terminal?.store.version() ?? 0,
  );
  useEffect(() => {
    if (terminal === undefined) return;
    for (const tab of allTabs(latestLayout.current)) {
      if (tab.kind !== "terminal") continue;
      // 아직 그리지 않은 탭도 layout의 터미널 참조로 agent·알림 고르기를 안다(sleeping 복원 탭은 살아 있는지 확인하기 전에는 묶지 않는다).
      const ref = terminalRefOf(tab);
      if (ref !== null && tab.fields?.restored !== true) {
        terminal.store.remember(tab.key, ref);
      }
      syncTerminalTab(tab, terminal, host.patchTab);
    }
  }, [terminalVersion, terminal, windowTabs]);

  // 열린 workflow instance desk와 실행 중 workflow instance의 step session·GUI 터미널을 `workflow_origin` 기준으로
  // 각 instance desk의 `<instance>:<step>` 묶음에 자동 투영한다. 로컬·원격·재접속 모두 같은 길이다.
  const workflowDeskKeys = Object.values(layout.desks)
    .flatMap((d) =>
      d.workflowInstance === undefined ? [] : [d.workflowInstance],
    )
    .sort()
    .join();
  useEffect(() => {
    if (readyWorkspace !== workspaceId || projectId === null) return;
    const plan = planWorkflowDeskSync({
      projectId,
      layout: latestLayout.current,
      runningWorkflows,
      sessions: sessionStates,
      codingSessions: terminal?.store.codingSessions() ?? [],
      terminalRefOf:
        terminal === undefined ? undefined : (key) => terminal.store.refOf(key),
      dismissedTabs: dismissedWorkflowTabs.current,
      dismissedDesks: dismissedWorkflowDesks.current,
    });
    for (const item of plan) {
      if (item.kind === "run") {
        openTab(workflowTab(item.workflow, item.instance, item.title), {
          select: false,
          desk: item.instance,
          deskWorkflow: item.workflow,
        });
      } else if (item.kind === "session") {
        openSessionTab(item.session, {
          options: {
            select: false,
            desk: item.origin.instance,
            deskWorkflow: item.origin.workflow,
            group: `${item.origin.instance}:${item.origin.step}`,
          },
        });
      } else {
        openTerminalTab(hostRef.current, {
          terminal: item.terminal,
          open: {
            options: {
              select: false,
              desk: item.origin.instance,
              deskWorkflow: item.origin.workflow,
              group: `${item.origin.instance}:${item.origin.step}`,
            },
          },
        });
      }
    }
  }, [
    readyWorkspace,
    workspaceId,
    projectId,
    workflowDeskKeys,
    runningWorkflows,
    sessionStates,
    terminalVersion,
    terminal,
  ]);

  // 터미널 탭 이름을 core에 알린다(`terminals/name`). core가 runtime에 실어 모든 화면에 보내므로 OS 알림과 다른 창·workspace의
  // Inbox, 폰도 탭 이름을 안다. 바뀐 것만 보낸다.
  const terminalNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const tab of allTabs(layout)) {
      const ref = tab.kind === "terminal" ? terminal?.store.get(tab.key) : null;
      if (ref?.terminalRef != null) names.set(ref.terminalRef, tab.title);
    }
    return names;
  }, [layout, terminalVersion, terminal]);
  const sentNames = useRef(new Map<string, string>());
  useEffect(() => {
    const core = terminal?.core;
    for (const [ref, name] of terminalNames) {
      if (sentNames.current.get(ref) === name) continue;
      sentNames.current.set(ref, name);
      void core?.name(ref, name);
    }
  }, [terminalNames, terminal]);

  // card에 그릴 탭. 고른 탭이 group 구성원이면 그 group의 leaf 전부(leaf 순서), 아니면 고른 탭 하나다.
  const group = groupOf(desk, desk.selected);
  const deskTab = (key: string | null) =>
    desk.tabs.find((tab) => tab.key === key);
  const shown = (
    group === null ? [desk.selected] : leavesOf(group.layout)
  ).flatMap((key) => deskTab(key) ?? []);
  // agent가 연 browser·preview·artifact 탭(key `host:`)과 사람이 넘긴 browser 탭은 사람이 고르기 전에도 본문을 mount한다. 그래야 page가
  // 붙어 agent가 바로 다룬다.
  // 자리가 없어(display: none) 사람 화면에는 나오지 않고, 고르면 이 자리에서 pane 안으로 옮겨 mount된다(webview는 key로 이어진다).
  // 고르지 않은 tab과 다른 desk의 tab이 대상이다. 보이는 것(card의 칸)은 제 자리에서 mount하고, 떠 있는 패널의 탭은 float 층이
  // 맡는다(global-float-layer.tsx). detached는 그 창이 mount한다.
  const hiddenHostTabs = Object.values(layout.desks)
    .flatMap((one) => [
      ...one.tabs.filter(
        (tab) => one !== desk || !shown.some((item) => item.key === tab.key),
      ),
    ])
    .filter(
      (tab) =>
        hostTabOf(tab) !== null &&
        (tab.kind === "browser" ||
          tab.kind === "app_preview" ||
          tab.kind === "artifact") &&
        tab.fields?.native !== true,
    );
  // key의 칸 옆에 다음 plain tab을 붙인다. group은 그 leaf 옆에 끼고 가득 차면 아무 일도 없다.
  const splitNext = (key: string, side: "right" | "bottom") => {
    const partner = splitPartner(latestDesk(), key);
    if (partner === null) return;
    update((item) => splitTab(item, key, partner, side, { select: "target" }));
  };

  // tab 메뉴(오른쪽 클릭과 card ⋯)가 보이는 항목.
  const menuStateOf = (tab: TabItem): TabMenuState => {
    const tabs = desk.tabs;
    const own = groupOf(desk, tab.key);
    const span = own === null ? [tab.key] : membersOf(own.layout);
    const lastAt = Math.max(
      ...span.map((key) => tabs.findIndex((item) => item.key === key)),
    );
    return {
      renamable: renamable(tab),
      preview: tab.preview === true,
      file: pathOfTab(tab) !== null,
      canDetach:
        props.detached !== undefined && tabKindOf(tab.kind)?.noDetach !== true,
      group: own === null ? 0 : leavesOf(own.layout).length,
      ...(own !== null && isBundle(own)
        ? { bundle: true, collapsed: own.collapsed === true }
        : {}),
      stacked:
        own !== null && isBundle(own) && paneStackOf(desk, tab.key).length > 1,
      // 칸에 숨은 tab은 나눌 자리가 없다.
      canSplit:
        (own === null || leavesOf(own.layout).includes(tab.key)) &&
        splitPartner(desk, tab.key) !== null,
      hasOthers: tabs.length > span.length,
      hasRight: lastAt < tabs.length - 1,
      ...(machine === null && canHand(tab)
        ? { handable: true, handTo: targetsFor(tab.owner) }
        : {}),
      handed: tab.handedTab !== undefined,
      checkout: checkoutOfTab(tab) !== null,
    };
  };

  const [renaming, setRenaming] = useState<string | null>(null);
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [tabMenu, setTabMenu] = useState<{
    readonly key: string;
    readonly x: number;
    readonly y: number;
    /** 떠 있는 패널의 탭 menu다. */
    readonly floating?: boolean;
  } | null>(null);
  const menuTab =
    tabMenu === null
      ? undefined
      : tabMenu.floating === true
        ? globalFloats.floats.find((item) => item.key === tabMenu.key)?.tab
        : desk.tabs.find((item) => item.key === tabMenu.key);
  // 떠 있는 패널의 탭 menu. 다른 탭·오른쪽은 그 패널 안이다.
  const floatMenuStateOf = (tab: TabItem): TabMenuState => {
    const members = floatStackOf(globalFloats.set, tab.key).map(
      (item) => item.tab.key,
    );
    const at = members.indexOf(tab.key);
    const view = globalFloats.floats.find((item) => item.key === tab.key);
    const here =
      view !== undefined && workspaceKey(view.workspace) === workspaceId;
    return {
      floating: true,
      canDock: here,
      renamable: renamable(tab),
      preview: false,
      file: here && pathOfTab(tab) !== null,
      canDetach: false,
      group: 0,
      canSplit: false,
      hasOthers: members.length > 1,
      hasRight: at >= 0 && at < members.length - 1,
      ...(here && machine === null && canHand(tab)
        ? { handable: true, handTo: targetsFor(tab.owner) }
        : {}),
      handed: tab.handedTab !== undefined,
    };
  };
  const runFloatAction = (action: TabAction, key: string) => {
    const tab = globalFloats.floats.find((item) => item.key === key)?.tab;
    if (tab === undefined) return;
    const members = floatStackOf(globalFloats.set, key).map(
      (item) => item.tab.key,
    );
    if (action === "take-back") {
      takeBack(tab, patchTabRef.current);
      return;
    }
    if (action.startsWith("hand:")) {
      handTo(key, action.slice("hand:".length));
      return;
    }
    const path = pathOfTab(tab);
    switch (action) {
      case "rename":
        globalFloats.setRenaming(key);
        return;
      case "close":
        globalFloats.close(key);
        return;
      case "close-others":
        for (const other of members)
          if (other !== key) globalFloats.close(other);
        return;
      case "close-right":
        for (const other of members.slice(members.indexOf(key) + 1)) {
          globalFloats.close(other);
        }
        return;
      case "dock":
        // 이 탭 하나만 탭 줄 끝으로 내린다. 같은 workspace라 page가 이어진다.
        if (hereFloat(key) !== undefined) {
          globalFloats.take(key);
          update((d) => openTabInDesk(d, tab));
          focusTabBody(key);
        }
        return;
      case "copy-path":
      case "copy-relative-path":
        if (path !== null) copyPath(path, action === "copy-relative-path");
        return;
      case "reveal":
        if (path !== null) revealInExplorer(path);
        return;
      default:
        return;
    }
  };

  const runTabAction = (action: TabAction, key: string) => {
    const tab = desk.tabs.find((item) => item.key === key);
    if (tab === undefined) return;
    if (action === "take-back") {
      takeBack(tab, patchTabRef.current);
      return;
    }
    if (action.startsWith("hand:")) {
      handTo(key, action.slice("hand:".length));
      return;
    }
    const path = pathOfTab(tab);
    switch (action) {
      case "rename":
        setRenaming(key);
        return;
      case "close":
        close(key);
        return;
      case "close-others":
        void closeMany("others", key);
        return;
      case "close-pane-others":
        void closeMany("pane-others", key);
        return;
      case "close-group":
        void closeMany("group", key);
        return;
      case "close-right":
        void closeMany("right", key);
        return;
      case "close-saved":
        void closeMany("saved", key);
        return;
      case "close-all":
        void closeMany("all", key);
        return;
      case "keep-open":
        update((item) => pinTab(item, key));
        return;
      case "float":
        floatByKey(key);
        return;
      case "split-right":
      case "split-down":
        splitNext(key, action === "split-right" ? "right" : "bottom");
        return;
      case "split-remove":
      case "unstack":
        update((item) => ungroupTab(item, key));
        return;
      case "unsplit":
      case "ungroup":
        update((item) => ungroup(item, key));
        return;
      case "group-toggle-collapse":
        update((item) => toggleGroupCollapsed(item, key));
        return;
      case "group-rename": {
        const own = groupOf(desk, key);
        if (own !== null) setRenamingGroup(groupKey(own));
        return;
      }
      case "detach":
        void detach(key);
        return;
      case "copy-path":
      case "copy-relative-path":
        if (path !== null) copyPath(path, action === "copy-relative-path");
        return;
      case "reveal":
        if (path !== null) revealInExplorer(path);
        return;
      case "show-in-source-control": {
        const checkout = checkoutOfTab(tab);
        if (checkout !== null) showInSourceControl(checkout);
        return;
      }
    }
  };

  // 탭이 파일이면 project 폴더 기준 경로 조각, Settings면 Settings / <항목>, 아니면 탭 이름이 crumb이다.
  const crumbsOf = (tab: TabItem): string[] => {
    if (tab.kind === "settings") {
      return [tab.title, paneLabel(settingsPaneOf(tab))];
    }
    const path = pathOfTab(tab);
    const base =
      loaded.project?.title ??
      appName ??
      projectId ??
      t("left-sidebar.label.home");
    return tab.kind === "app_screen"
      ? [base]
      : path === null
        ? [base, tab.title]
        : [
            base,
            ...relativePath(path)
              .split("/")
              .filter((part) => part !== ""),
          ];
  };
  // 파일 탭의 경로 조각을 눌러 둘러볼 폴더(VS Code breadcrumb처럼). 폴더 조각은 그 폴더가 든 위쪽 폴더, 연결 폴더 조각은
  // 그 폴더 자신, 파일 조각은 파일이 든 폴더다. 연결 폴더 밖 파일이면 없다.
  const browseOf = (tab: TabItem): CardPane["browse"] => {
    const path = pathOfTab(tab);
    const owner = (loaded.project?.folders ?? []).find((item) =>
      path?.startsWith(`${item.path.replace(/\/+$/, "")}/`),
    );
    if (path === null || owner === undefined) return undefined;
    const base = owner.path.replace(/\/+$/, "");
    const parts = path.slice(base.length + 1).split("/");
    const chain = [base];
    for (const part of parts.slice(0, -1)) {
      chain.push(`${chain[chain.length - 1]}/${part}`);
    }
    const dirs = [
      ...chain.map((_, at) => chain[Math.max(at - 1, 0)]),
      chain[chain.length - 1],
    ];
    return {
      dirs,
      panel: (dir, close) => (
        <CrumbBrowse
          source={source}
          dir={dir}
          current={path}
          onOpenFile={(file, keep) => {
            close();
            openFile(host, file, { preview: keep !== true });
          }}
        />
      ),
    };
  };
  const panes: CardPane[] = shown.map((tab) => {
    const dot = tabKindOf(tab.kind)?.dotOf?.(tab, host) ?? null;
    const browse = browseOf(tab);
    const paneStack =
      group !== null && isBundle(group)
        ? paneStackOf(desk, tab.key)
        : [tab.key];
    return {
      key: tab.key,
      crumbs: crumbsOf(tab),
      ...(browse === undefined ? {} : { browse }),
      ...(dot === null ? {} : { status: dotLabel(dot) }),
      ...marksOf(tab),
      ...(group !== null && isBundle(group) && group.label !== undefined
        ? { groupLabel: group.label }
        : {}),
      ...(paneStack.length > 1
        ? {
            stack: paneStack.flatMap((key) => {
              const item = desk.tabs.find((each) => each.key === key);
              return item === undefined
                ? []
                : [{ key: item.key, title: item.title }];
            }),
          }
        : {}),
      menu: menuStateOf(tab),
      body: (
        <div key={tab.key} className={styles.tabBody} data-tab-body={tab.key}>
          {bodyOf(tab, group === null || desk.selected === tab.key)}
        </div>
      ),
    };
  });

  // tab 줄의 한 칸. group은 칸 하나에 leaf 순서로 붙는다.
  const entries: StripEntry[] = deskEntries(desk).map((entry) => ({
    key: entry.key,
    tabs: entry.tabs.map((tab) => {
      const stack =
        entry.group !== null && isBundle(entry.group)
          ? paneStackOf(desk, tab.key)
          : [tab.key];
      return stack.length < 2
        ? stripTab(tab)
        : {
            ...stripTab(tab),
            stack: stack.flatMap((key) => {
              const item = desk.tabs.find((each) => each.key === key);
              return item === undefined ? [] : [stripTab(item)];
            }),
          };
    }),
    ...(entry.group === null
      ? {}
      : {
          dirs: dirsOf(entry.group.layout),
          focus: entry.group.focus,
          ...(isBundle(entry.group) ? { bundle: true } : {}),
          ...(entry.group.label === undefined
            ? {}
            : { label: entry.group.label }),
          ...(entry.group.collapsed === true ? { collapsed: true } : {}),
        }),
  }));

  // 이동 기록. ← →가 오가는 창 하나의 지나온 자리이고 저장하지 않는다.
  const here: Stop = {
    desk: layout.active,
    key: entryKey(desk),
    focus: desk.selected,
  };
  const [trail, setTrail] = useState<{
    readonly stops: readonly Stop[];
    readonly at: number;
  }>({ stops: [], at: -1 });
  useEffect(() => {
    if (readyWorkspace !== workspaceId) return;
    setTrail((now) => {
      const current = now.stops[now.at];
      if (current !== undefined && sameStop(current, here)) return now;
      const stops = [...now.stops.slice(0, now.at + 1), here].slice(-TRAIL_MAX);
      return { stops, at: stops.length - 1 };
    });
  }, [readyWorkspace, workspaceId, here.desk, here.key, here.focus]);
  // 지운 탭·desk의 자리는 건너뛴다.
  const reachable = (stop: Stop) => {
    const target = layout.desks[stop.desk];
    return (
      target !== undefined &&
      (stop.key === null || target.tabs.some((tab) => tab.key === stop.key))
    );
  };
  const trailTarget = (direction: -1 | 1): number => {
    for (
      let at = trail.at + direction;
      at >= 0 && at < trail.stops.length;
      at += direction
    ) {
      if (reachable(trail.stops[at]!)) return at;
    }
    return -1;
  };
  const backAt = trailTarget(-1);
  const forwardAt = trailTarget(1);
  const walk = (at: number) => {
    const stop = trail.stops[at];
    if (stop === undefined) return;
    setTrail({ stops: trail.stops, at });
    commit(
      updateDesk(
        setActiveDesk(latestLayout.current, stop.desk),
        stop.desk,
        (item) =>
          stop.key === null
            ? item
            : selectTab(
                item,
                item.tabs.some((tab) => tab.key === stop.focus)
                  ? stop.focus!
                  : stop.key,
              ),
      ),
    );
  };

  // divider 위(Desks): Main·사용자 desk + 실행 중인 workflow instance + 아직 열려 있는 끝난 instance desk.
  // divider 아래(Workflows): 프로젝트의 모든 workflow 정의(class).
  const runningIds = new Set(runningWorkflows.map((item) => item.id));
  const ownDeskOptions: DeskOption[] = Object.values(layout.desks)
    .filter(
      (item) =>
        item.workflow === undefined && item.workflowInstance === undefined,
    )
    .map((item) => ({
      key: item.key,
      label: item.label,
      section: "desks",
      workflow: false,
      renameable: item.key !== MAIN_DESK,
      deletable: item.key !== MAIN_DESK,
    }));
  const runningInstanceOptions: DeskOption[] = runningWorkflows.map((inst) => ({
    key: inst.id,
    label: instanceTitle(inst),
    section: "desks",
    workflow: true,
    subtitle: inst.workflow,
    ...(workflowInstanceDeskStatus(inst) ?? {}),
    renameable: true,
    deletable: false,
  }));
  const finishedInstanceOptions: DeskOption[] = Object.values(layout.desks)
    .filter(
      (item) =>
        item.workflowInstance !== undefined &&
        !runningIds.has(item.workflowInstance),
    )
    .map((item) => ({
      key: item.key,
      label: item.label,
      section: "desks",
      workflow: true,
      ...(item.workflow === undefined ? {} : { subtitle: item.workflow }),
      renameable: true,
      deletable: true,
    }));
  const definitionNames = new Set<string>();
  const workflowClassOptions: DeskOption[] = [];
  if (workflowList?.ok === true) {
    for (const entry of workflowList.value) {
      definitionNames.add(entry.id ?? entry.name);
      workflowClassOptions.push({
        key: entry.id ?? entry.name,
        label: entry.name,
        section: "workflows",
        workflow: true,
        renameable: false,
        deletable: false,
      });
    }
  }
  for (const item of Object.values(layout.desks)) {
    if (
      item.workflow !== undefined &&
      item.workflowInstance === undefined &&
      !definitionNames.has(item.key)
    ) {
      definitionNames.add(item.key);
      workflowClassOptions.push({
        key: item.key,
        label: item.label,
        section: "workflows",
        workflow: true,
        renameable: false,
        deletable: false,
      });
    }
  }
  const deskOptions: DeskOption[] = [
    ...ownDeskOptions,
    ...runningInstanceOptions,
    ...finishedInstanceOptions,
    ...workflowClassOptions,
  ];
  // DeskSwitcher의 순서와 같다: Desks(Main·사용자 desk·instance desk), 그다음 Workflows(정의).
  const deskOrder = deskOptions;
  const hasDeskFriction = async (target: Desk): Promise<boolean> => {
    const tabs = deskTabs(target);
    if (tabs.length === 0) return false;
    await Promise.all(
      tabs
        .filter((tab) => isUnsaved(tab.key))
        .map((tab) => editorSessions?.flush(tab.key)),
    );
    if (tabs.some((tab) => isUnsaved(tab.key))) return true;
    const live = await Promise.all(
      tabs.map(
        (tab) =>
          terminal !== undefined &&
          tab.kind === "terminal" &&
          terminalLive(terminal, tab.key),
      ),
    );
    return live.some(Boolean);
  };
  const requestCloseDesk = (key: string) => {
    const gone = latestLayout.current.desks[key];
    if (gone === undefined || key === MAIN_DESK) return;
    const isCustom = gone.workflow === undefined;
    const running = new Set(runningWorkflowsRef.current.map((item) => item.id));
    const isFinishedInstance =
      gone.workflowInstance !== undefined &&
      !running.has(gone.workflowInstance);
    if (isFinishedInstance) {
      void hasDeskFriction(gone).then((needsDialog) => {
        if (needsDialog) setClosingDesk(key);
        else void finishDesk(key);
      });
      return;
    }
    if (isCustom) {
      if (deskTabs(gone).length === 0) void finishDesk(key);
      else setClosingDesk(key);
    }
  };
  const clearFinishedDesks = async () => {
    const running = new Set(runningWorkflowsRef.current.map((item) => item.id));
    const targets = Object.values(latestLayout.current.desks).filter(
      (item) =>
        item.key !== MAIN_DESK &&
        item.workflowInstance !== undefined &&
        !running.has(item.workflowInstance),
    );
    for (const target of targets) {
      if (await hasDeskFriction(target)) continue;
      await finishDesk(target.key);
    }
  };
  const selectDesk = (key: string) => {
    const running = runningWorkflowsRef.current.find((item) => item.id === key);
    if (running !== undefined) {
      const existing = latestLayout.current.desks[key];
      if (existing !== undefined && existing.tabs.length > 0) {
        switchDesk(key);
      } else {
        openWorkflowInstance(
          host,
          running.workflow,
          running.id,
          instanceTitle(running),
          running.workflow_id,
        );
      }
      return;
    }
    if (Object.hasOwn(latestLayout.current.desks, key)) switchDesk(key);
    else {
      const entry =
        workflowList?.ok === true
          ? workflowList.value.find((item) => (item.id ?? item.name) === key)
          : undefined;
      openWorkflow(host, key, undefined, entry?.name);
    }
  };
  const renameDeskOrInstance = (key: string, label: string) => {
    const trimmed = label.trim();
    if (trimmed === "") return;
    const existing = latestLayout.current.desks[key];
    const instanceId =
      existing?.workflowInstance ?? (key.startsWith("wfi_") ? key : undefined);
    if (existing !== undefined) {
      const runTabKey =
        instanceId === undefined ? null : `workflow-instance:${instanceId}`;
      let next = renameDesk(latestLayout.current, key, trimmed);
      if (runTabKey !== null) {
        next = updateDesk(next, key, (d) => ({
          ...d,
          tabs: d.tabs.map((tab) =>
            tab.key === runTabKey ? { ...tab, title: trimmed } : tab,
          ),
        }));
      }
      commit(next);
    }
    if (instanceId !== undefined) {
      setRunningWorkflows((prev) =>
        prev.map((item) =>
          item.id === instanceId ? { ...item, title: trimmed } : item,
        ),
      );
      void source.renameWorkflowInstance?.(instanceId, trimmed);
    }
  };
  const newDesk = () => {
    const all = latestLayout.current;
    const own = Object.values(all.desks).filter(
      (item) => item.workflow === undefined,
    ).length;
    deskCount.current += 1;
    const key = `desk-${Date.now().toString(36)}-${deskCount.current}`;
    commit(
      setActiveDesk(
        addDesk(all, key, t("shell.label.new-desk-name", { number: own + 1 })),
        key,
      ),
    );
  };

  // 앱 workspace 오른쪽 Logs panel의 이 앱 run 기록.
  const runRows = useAppRuns(
    isApp ? (appId ?? "") : null,
    sidebarAgents.agents,
    agentViewSource,
    isApp && rightOpen,
  );

  // 오른쪽 sidebar의 panel 목록. 지금 workspace 종류로 거른 내장 panel과 (사람이 끄지 않은) 앱 sidebar 화면이다.
  const sidebarKind: SidebarKind = isHome ? "home" : isApp ? "app" : "project";
  const sidebarCtx: SidebarCtx = {
    kind: sidebarKind,
    workspace: slotWorkspaceOf(workspace, machine),
    here: data.here,
    ...(props.jobs === undefined ? {} : { jobs: props.jobs }),
    onOpenJobs: () => openJobs(host),
    project:
      projectId === null
        ? null
        : {
            view: loaded.project,
            source,
            onOpenArtifact: (name) => openArtifact(host, name),
            onOpenWorkflow: (workflow, name) =>
              openWorkflow(host, workflow, undefined, name),
            onOpenWorkflowInstance: (item) =>
              openWorkflowInstance(
                host,
                item.workflow,
                item.id,
                instanceTitle(item),
              ),
            activeWorkflow: desk.workflow,
            onNewWorkflow: () => void openLophn(),
            sourceControl: {
              store: scStore,
              active: currentCheckout,
              worktrees: projectWorktrees,
              core: data.core,
              events: data.events,
              remote: !data.here || source.remote === true,
              openDiff: (spec, options) =>
                openGitDiff(host, spec, {
                  preview: options.preview,
                  root:
                    spec.checkout.kind === "folder"
                      ? spec.checkout.path
                      : (projectWorktrees.byId(spec.checkout.id)?.record.path ??
                        null),
                }),
              openFile: (path, options) =>
                openFile(host, path, options.preview ? { preview: true } : {}),
              revealInExplorer,
              ...(data.here && source.remote !== true
                ? { revealInOs: (path: string) => void source.reveal(path) }
                : {}),
              linkedWorkflows: (worktreeId) =>
                runningWorkflows
                  .filter((item) => item.worktree_id === worktreeId)
                  .map((item) => ({
                    id: item.id,
                    workflow: item.workflow,
                    title: instanceTitle(item),
                    running: item.state === "running",
                  })),
              onOpenWorkflowRun: (item) =>
                openWorkflowInstance(host, item.workflow, item.id, item.title),
            },
            explorer: {
              current:
                currentTab?.kind === "document_editor" ? currentTab.key : null,
              focusAsked: explorerFocusAsked,
              onFocusAsked: () => setExplorerFocusAsked(false),
              reveal,
              onOpenFile: (path, keep) =>
                openFile(host, path, { preview: keep !== true }),
              onMove: moveFile,
              onTrash: trashFile,
              explorerRoot: explorerRoot ?? null,
              onExplorerRoot: setExplorerRoot,
              onAddFolder: addProjectFolder,
              onRemoveFolder: removeProjectFolder,
              ...(terminal === undefined
                ? {}
                : {
                    onOpenTerminal: (cwd: string) =>
                      openTerminalTab(host, { cwd }),
                  }),
            },
          },
    home:
      sidebarKind === "home"
        ? {
            projects: props.projects,
            apps: props.apps,
            onProject: (project) =>
              props.onWorkspace?.({ kind: "project", id: project }),
            onApp: (app) => props.onOpenApp?.(app),
            onNewApp: (app) => props.onNewApp?.(app),
            // 다른 기계의 줄은 이 컴퓨터의 창 Home에만 선다.
            ...(data.here && workspace.machine === undefined
              ? {
                  elsewhere: {
                    rows: machineLists.rows,
                    names: machineLists.names,
                    onOpen: (ref: WorkspaceRef) => props.onWorkspace?.(ref),
                  },
                }
              : {}),
          }
        : null,
    app: isApp
      ? {
          ...(appId === null ? {} : { id: appId }),
          onOpenArtifact: (name) => openArtifact(host, name),
          runs: runRows,
          onRunSession: (session) => {
            const row = sidebarAgents.agents.find(
              (item) => item.assignment === session.agent,
            );
            if (row !== undefined) {
              openAgent(host, {
                agent: row.assignment,
                name: row.name,
                session: session.id,
              });
            }
          },
        }
      : null,
  };
  const sidebarPanels = sidebarPanelsFor(
    sidebarCtx,
    shellPrefs.sidebarPanelsOff,
  );
  const activePanel =
    sidebarPanels.find((item) => item.key === panel) ?? sidebarPanels[0];
  const mainSection = (
    <div className={styles.stage}>
      <ContentCard
        panes={panes}
        {...(group === null ? {} : { layout: group.layout })}
        focus={desk.selected}
        onSplitRatio={(path, ratio) =>
          update((item) =>
            setRatio(item, leavesOf(group!.layout)[0]!, path, ratio),
          )
        }
        deskLabel={desk.label}
        // 배치를 읽기 전에는 빈 desk 안내가 잠깐 떴다 사라지지 않게 빈 card를 둔다.
        pending={readyWorkspace !== workspaceId}
        onFocus={(key) => update((item) => selectTab(item, key))}
        onCycle={(key, delta) => {
          update((item) => cyclePane(item, key, delta));
          focusTabBody(latestDesk().selected);
        }}
        onAction={runTabAction}
        // 끌어 놓은 file은 이 컴퓨터의 것이라 다른 기계의 workspace에서는 열 곳이 없다.
        {...(data.here
          ? {
              onDropPath: (path: string) =>
                openFile(host, path, {
                  ...(desk.selected === null ? {} : { from: desk.selected }),
                }),
            }
          : {})}
        canOpenFile={pickFile !== undefined}
        onEmptyAction={(action) => {
          if (action === "new-session") openLophn();
          else if (pickFile !== undefined) {
            void pickFile().then((path) => {
              if (path !== null) openFile(host, path);
            });
          }
        }}
      />
      {props.notice === undefined ? null : (
        <div className={styles.banner}>{props.notice}</div>
      )}
      {(noticesHidden || !loaded.failed) && layoutShown === null ? null : (
        <div className={styles.notices} data-notices="">
          {noticesHidden || !loaded.failed ? null : (
            <NoticeCard
              tone="error"
              data={{ "data-load-failed": "" }}
              text={t("project-workspace.error.load-failed")}
              onDismiss={hideNotices}
            />
          )}
          {layoutShown === null ? null : (
            <NoticeCard
              tone="error"
              data={{ "data-layout-notice": layoutShown }}
              text={t(
                layoutShown === "blocked"
                  ? "project-workspace.error.layout-unreadable"
                  : "project-workspace.error.layout-save-failed",
              )}
              onDismiss={() => setLayoutHidden(layoutShown)}
            />
          )}
        </div>
      )}
    </div>
  );

  const openSidebarApp = (app: string, title: string, fromMachine?: string) => {
    if (!loadedLayout.current) return;
    const current = latestDesk();
    if (appId === app && fromMachine === workspace.machine) {
      const screen = current.tabs.find((tab) => tab.key === appScreenKey(app));
      if (screen !== undefined) {
        openTab(screen);
        return;
      }
    }
    const appMachine = fromMachine ?? localTabMachine(host);
    // 원격 workspace에서 이 컴퓨터의 앱을 열 때에는 탭이 가리킬 기계 id가 필요하다.
    if (machine !== null && appMachine === undefined) return;
    openAppPanelTab(host, app, title, { machine: appMachine, desk: current });
  };

  // 이미 떠 있는 앱 panel은 그 자리에서 펼친다.
  const showAppPanel = (app: string, title: string) => {
    // 이 컴퓨터의 앱이 전역 float면 desk에 새로 열지 않고 그것을 펼쳐 맨 위로 올린다.
    const global = globalFloats.find(app, null);
    if (global !== undefined) {
      globalFloats.expand(global.key);
      return;
    }
    openAppPanelTab(host, app, title, { machine: localTabMachine(host) });
  };

  const appPanelItems: HoverItem[] =
    host.appScreens && panelApps?.ok
      ? panelChoices(panelApps.value).map((choice) => ({
          id: choice.app,
          label: choice.title,
          leading: <AppTabIcon app={choice.app} machine={null} />,
          onSelect: () => showAppPanel(choice.app, choice.title),
        }))
      : [];

  // Browser hover 목록: bookmark. 누르면 그 주소로 새 browser 탭이다.
  const bookmarkItems: HoverItem[] =
    bookmarkList.state === "ok"
      ? bookmarkList.bookmarks.map((item) => ({
          id: item.id,
          label: item.title,
          leading: <Favicon src={item.favicon} />,
          onSelect: () => openBrowserTab(host, item.url),
        }))
      : [];

  // float chip은 작업 표시줄이 켜져 있으면 거기에, 꺼져 있으면 tab 줄 끝에 그린다.
  const taskbar = shellPrefs.taskbar;
  // float은 모두 창의 것이다. 주인 있는 것은 주인마다 chip 하나로 묶인다(float-chips.tsx).
  const iconOfFloat = (item: GlobalFloatView): ReactNode => {
    const def = tabKindOf(item.tab.kind);
    if (def === undefined) return null;
    const targetMachine = item.workspace.machine ?? null;
    const tabHost =
      targetMachine === machine ? host : { ...host, machine: targetMachine };
    return (
      def.iconOf?.(item.tab, tabHost) ?? (
        <Icon icon={def.icon} pixels={iconPixels("small")} />
      )
    );
  };
  const floatChips = globalFloats.floats.map((item) => ({
    key: item.key,
    title: item.title,
    icon: iconOfFloat(item),
    ...(item.tab.owner === undefined ? {} : { owner: item.tab.owner }),
    ...(item.behind === true ? { behind: true } : {}),
  }));
  // 펴져 보이는 float. stack 뒤의 탭은 패널이 펴져 있어도 보이지 않는다.
  const pressedChips = globalFloats.floats
    .filter((item) => !item.minimized && item.behind !== true)
    .map((item) => item.key);

  const trayMemory = useTrayMemory();
  useEffect(() => {
    if (!taskbar && trayMemory?.get()?.position === "left")
      trayMemory.set(null);
  }, [taskbar, trayMemory]);

  const launchers: TrayLaunchers = {
    ...(terminal === undefined
      ? {}
      : {
          terminal: {
            label: t("project-workspace.label.menu-terminal"),
            run: () => openTerminalTab(host),
            items: agentChoiceList.flatMap((choice) =>
              choice.kind === "coding"
                ? [
                    {
                      id: `${choice.id}:${choice.account?.ref ?? ""}`,
                      label: choice.name,
                      leading: <AgentFaceIcon face={choice.face} />,
                      onSelect: () => startChoice(choice),
                    },
                  ]
                : [],
            ),
            ...(projectId === null
              ? {}
              : {
                  extra: (
                    <ProjectCommandsList
                      heading={t("left-sidebar.heading.commands")}
                      groups={projectCommandGroups}
                      actions={projectCommandActions}
                    />
                  ),
                }),
          },
        }),
    ...(browserApi === null
      ? {}
      : {
          browser: {
            label: t("browser.label.menu-browser"),
            run: () => openBrowserTab(host),
            items: bookmarkItems,
          },
        }),
    ...(host.appScreens
      ? {
          app: {
            label: t("project-workspace.label.kind-app-panel"),
            items: appPanelItems,
          },
        }
      : {}),
    search: {
      label: t("left-sidebar.button.quick-search"),
      run:
        source.searchSource === undefined || projectId === null
          ? openQuickFiles
          : () => openSearchShortcut(host),
    },
  };

  // 기여와 값은 이 컴퓨터에서 읽고 launcher는 지금 workspace에서 실행한다.
  const renderTray = (
    side: "above" | "below",
    position: "left" | "right" = "right",
  ) => (
    <LocalMachineScope>
      <TrayHost
        off={shellPrefs.trayOff}
        order={shellPrefs.trayOrder}
        positions={shellPrefs.trayPositions}
        side={side}
        position={position}
        taskbar={taskbar}
        workspace={{
          kind: workspace.kind,
          id: workspace.kind === "home" ? "home" : workspace.id,
          machine: machine ?? "",
        }}
        launchers={launchers}
      />
    </LocalMachineScope>
  );

  const content = (
    <ViewKeepsProvider value={keeps}>
      <WebviewHostProvider value={webviews}>
        <div
          className={styles.workspace}
          data-pooled={pool !== null ? "" : undefined}
          data-space={isHome ? "home" : isApp ? "app" : "project"}
        >
          <TabDragProvider
            describe={(key) => {
              const found =
                desk.tabs.find((item) => item.key === key) ??
                globalFloats.floats.find((item) => item.key === key)?.tab;
              return found === undefined ? undefined : stripTab(found);
            }}
            state={dropState}
            onDrop={(item, hit) => void drop(item, hit)}
          >
            <ShellFrame
              left={leftOpen}
              onToggleLeft={() => setLeftOpen(!leftOpen)}
              right={rightOpen}
              onToggleRight={() => setRightOpen(!rightOpen)}
              deskSwitcher={
                projectId === null ? undefined : (
                  <DeskSwitcher
                    desks={deskOptions}
                    current={layout.active}
                    onSelect={selectDesk}
                    onNewDesk={newDesk}
                    onRename={renameDeskOrInstance}
                    onDelete={requestCloseDesk}
                    {...(finishedInstanceOptions.length === 0
                      ? {}
                      : {
                          onClearFinished: () => void clearFinishedDesks(),
                        })}
                    onOpen={() => {
                      readWorkflows();
                      readRunningWorkflows();
                    }}
                    renameAsk={deskRenameAsk}
                  />
                )
              }
              tabs={
                <TabStrip
                  entries={entries}
                  selected={entryKey(desk)}
                  minimized={taskbar ? [] : floatChips}
                  floating={pressedChips}
                  onSelect={(key) => {
                    update((item) => selectTab(item, key));
                    focusTabBody(key);
                  }}
                  onClose={close}
                  onMenu={(key, at) => setTabMenu({ key, ...at })}
                  onPin={(key) => update((item) => pinTab(item, key))}
                  renaming={renaming}
                  onRenaming={setRenaming}
                  onRename={(key, name) => {
                    const tab = desk.tabs.find((item) => item.key === key);
                    if (tab !== undefined) {
                      tabKindOf(tab.kind)?.rename?.(tab, name, host);
                    }
                  }}
                  onToggleGroupCollapsed={(key) =>
                    update((item) => toggleGroupCollapsed(item, key))
                  }
                  renamingGroup={renamingGroup}
                  onRenamingGroup={setRenamingGroup}
                  onRenameGroup={(key, label) =>
                    update((item) => setGroupLabel(item, key, label))
                  }
                  onToggleFloat={globalFloats.toggle}
                  newTab={
                    <NewTabMenu
                      {...(pickFile === undefined
                        ? {}
                        : {
                            onDocument: () =>
                              void pickFile().then((path) => {
                                if (path !== null) openFile(host, path);
                              }),
                          })}
                      {...(terminal === undefined
                        ? {}
                        : {
                            onTerminal: () =>
                              openTerminalTab(host, takeTarget()),
                            ...(projectId === null
                              ? {}
                              : {
                                  terminalSubmenu: {
                                    groups: projectCommandGroups,
                                    actions: projectCommandActions,
                                  },
                                }),
                          })}
                      {...(browserApi === null
                        ? {}
                        : {
                            onBrowser: (profile) =>
                              openBrowserTab(
                                host,
                                undefined,
                                profile === undefined ? undefined : { profile },
                              ),
                            browserItems: bookmarkItems,
                          })}
                      {...(agentView === null
                        ? {}
                        : {
                            choices: agentChoiceList,
                            onChoice: (choice) =>
                              startChoice(choice, takeTarget().worktree),
                          })}
                      {...(checkoutPicker === undefined
                        ? {}
                        : { checkouts: checkoutPicker })}
                      {...(agents === null || !data.here
                        ? {}
                        : { onAgents: () => openAgents(host) })}
                      {...(source.searchSource === undefined ||
                      projectId === null
                        ? {}
                        : { onSearch: () => openSearchShortcut(host) })}
                      {...(isApp && data.appViews !== null
                        ? { onAppScreen: () => openAppScreen(host) }
                        : {})}
                      onPages={(machine) => openPages(host, machine)}
                      pluginTabs={pluginTabItems(tabKinds, openTab)}
                    />
                  }
                />
              }
              panelTabs={
                <PanelTabs
                  tabs={sidebarPanels}
                  selected={activePanel?.key ?? ""}
                  onSelect={setPanel}
                />
              }
              leftSidebar={
                <WorkspaceLeftSidebar
                  workspace={workspace}
                  source={source}
                  projects={props.projects}
                  apps={props.apps}
                  agentViewSource={agentViewSource}
                  sessionTitles={sessionTitles}
                  agents={sidebarAgents.agents}
                  layoutReady={readyWorkspace === workspaceId}
                  openTitles={agentTabTitles}
                  desks={sidebarDesks}
                  agentDrafts={agentDrafts}
                  terminals={panelTerminals}
                  {...(windowTerminal === undefined
                    ? {}
                    : { terminal: windowTerminal })}
                  selected={selectedSessionKey}
                  canTerminal={terminal !== undefined}
                  activeProjectCommandGroups={projectCommandGroups}
                  projectCommandActions={projectCommandActions}
                  onCommandPreview={openCommandPreview}
                  onNewSession={() => void openNew({}, takeTarget())}
                  {...(props.onNewSessionAt === undefined
                    ? {}
                    : { onNewSessionAt: props.onNewSessionAt })}
                  onNewChoice={(choice) =>
                    startChoice(choice, takeTarget().worktree)
                  }
                  {...(checkoutPicker === undefined
                    ? {}
                    : {
                        checkoutPicker: (
                          <CheckoutPicker model={checkoutPicker} />
                        ),
                      })}
                  {...(hasWorktrees ? { branchOf: branchOfSidebar } : {})}
                  onOpenOn={(session, on) =>
                    void openSessionTab(session, undefined, on)
                  }
                  {...(props.onSessionAt === undefined
                    ? {}
                    : { onSessionAt: props.onSessionAt })}
                  {...(props.onTerminalAt === undefined
                    ? {}
                    : { onTerminalAt: props.onTerminalAt })}
                  layoutsMoved={layoutsMoved}
                  onMoveSession={moveSessionTo}
                  onMoveTab={(key, to, desk) => void moveTabTo(key, to, desk)}
                  rowDrops={rowDrops}
                  hereTabs={hereTabs}
                  onPutTab={(tab, desk) =>
                    desk === undefined
                      ? openTab(tab)
                      : commit(placeTabInDesk(latestLayout.current, tab, desk))
                  }
                  onOpenHere={(session, agent) => {
                    if (openSessionTab(session)) return;
                    const row = sidebarAgents.agents.find(
                      (item) => item.assignment === agent,
                    );
                    const title = sessionTitles.known.get(session)?.title;
                    const workflowDesk = sessionWorkflowDesk(
                      sessionStates.find((item) => item.session === session),
                      workspace,
                    );
                    openAgent(host, {
                      agent,
                      name:
                        row?.name ??
                        (title && title.length > 0 ? title : undefined) ??
                        codingBuiltinOf(agent)?.label ??
                        LOPHN_AGENT_NAME,
                      session,
                      ...(workflowDesk === undefined
                        ? {}
                        : { options: workflowDesk }),
                    });
                  }}
                  onTerminal={(item) => {
                    if (item.live !== null) {
                      terminal?.store.select(item.live.tabKey);
                    } else if (item.remote !== undefined) {
                      openTerminalTab(host, {
                        terminal: item.remote.terminal,
                        ...(item.machine === undefined
                          ? {}
                          : { machine: item.machine }),
                      });
                    } else if (item.saved !== null) {
                      openTerminalTab(host, {
                        folderRef: item.saved.folderRef,
                        ...(item.saved.resumable
                          ? {
                              resume: {
                                harness: item.harness,
                                external_session: item.saved.externalSession,
                              },
                              ...(item.title === item.label
                                ? {}
                                : {
                                    seed: {
                                      harness: item.harness,
                                      session: item.saved.externalSession,
                                      title: item.title,
                                    },
                                  }),
                            }
                          : {}),
                      });
                    }
                  }}
                  onWorkflow={selectDesk}
                  onDesk={selectDesk}
                  onTab={revealTab}
                  onRenameTab={(item, title) => {
                    const tab = sidebarTabOf(item);
                    if (tab === undefined) return false;
                    tabKindOf(tab.kind)?.rename?.(tab, title, host);
                    return true;
                  }}
                  onCloseTab={(item) => {
                    const tab = sidebarTabOf(item);
                    if (tab !== undefined) close(tab.key);
                  }}
                  onOpenSession={(session) =>
                    runToastAction({ kind: "session", session })
                  }
                  onWorkspace={(ref) =>
                    ref.kind === "home" && ref.machine === undefined
                      ? onHome()
                      : props.onWorkspace?.(ref)
                  }
                  onOpenAppTab={openSidebarApp}
                  onNewApp={(app) => props.onNewApp?.(app)}
                  {...(openSettingsHere === undefined &&
                  onSettingsAt === undefined
                    ? {}
                    : {
                        onWorkspaceSettings: (ref: WorkspaceRef) =>
                          workspaceKey(ref) === workspaceKey(workspace)
                            ? openSettingsHere?.()
                            : onSettingsAt?.(ref),
                      })}
                  jobs={props.jobs}
                  onInbox={() => openInbox(host)}
                  onJobs={() => openJobs(host)}
                  {...(data.here ? { onAgents: () => openAgents(host) } : {})}
                  {...(taskbar ? {} : { onSettings: () => onSettings() })}
                />
              }
              tray={taskbar ? undefined : renderTray}
              rightSidebar={activePanel?.render(sidebarCtx)}
              taskbarLeft={taskbar ? renderTray("above", "left") : undefined}
              taskbar={
                taskbar ? (
                  <Taskbar
                    floats={floatChips}
                    floating={pressedChips}
                    onToggleFloat={globalFloats.toggle}
                    onSettings={() => onSettings()}
                    tray={renderTray("above")}
                  />
                ) : undefined
              }
              floats={
                <>
                  {pool === null ? <WebviewLayer host={webviews} /> : null}
                  <div hidden data-host-hidden="">
                    {hiddenHostTabs.map((tab) => (
                      <div key={tab.key}>{bodyOf(tab, false)}</div>
                    ))}
                  </div>
                  {/* 떠 있는 패널은 창의 float 층(global-float-layer.tsx)이 그린다. 여기는 그 자리(title bar 아래 몸통)의 크기만 잰다. */}
                  <FloatArea areaRef={floatRef} />
                </>
              }
            >
              {mainSection}
            </ShellFrame>
          </TabDragProvider>
          {closingDesk === null ||
          latestLayout.current.desks[closingDesk] === undefined ? null : (
            <DeskCloseDialog
              label={latestLayout.current.desks[closingDesk]!.label}
              summary={closeSummary(latestLayout.current.desks[closingDesk]!)}
              onCancel={() => setClosingDesk(null)}
              onConfirm={() => {
                setClosingDesk(null);
                void finishDesk(closingDesk);
              }}
            />
          )}
          {closingTabs === null ? null : (
            <TabsCloseDialog
              count={closingTabs.keys.length}
              terminals={closingTabs.terminals}
              lost={closingTabs.lost}
              onCancel={() => setClosingTabs(null)}
              onConfirm={() => {
                setClosingTabs(null);
                void finishMany(
                  closingTabs.keys,
                  closingTabs.lost.map((row) => row.key),
                );
              }}
            />
          )}
          {worktreeDialogs.element}
          {tabMenu === null || menuTab === undefined ? null : (
            <TabContextMenu
              at={tabMenu}
              state={
                tabMenu.floating === true
                  ? floatMenuStateOf(menuTab)
                  : menuStateOf(menuTab)
              }
              onSelect={(action) =>
                tabMenu.floating === true
                  ? runFloatAction(action, menuTab.key)
                  : runTabAction(action, menuTab.key)
              }
              onClose={() => setTabMenu(null)}
            />
          )}
          {handFailed === 0 && failedCommandToast === null ? null : (
            <ToastStack>
              {handFailed === 0 ? null : (
                <Toast
                  key={handFailed}
                  title={t("shell.toast.tab-hand-failed")}
                  tone="error"
                  duration="brief"
                  onClose={() => setHandFailed(0)}
                />
              )}
              {failedCommandToast === null ? null : (
                <Toast
                  key={failedCommandToast.runId}
                  title={failedCommandToast.title}
                  tone="error"
                  actions={
                    failedCommandToast.run.terminal_id === null
                      ? []
                      : [
                          {
                            id: "view-terminal",
                            label: t("project-commands.button.view-terminal"),
                          },
                        ]
                  }
                  onAction={(actionId) => {
                    if (actionId === "view-terminal") {
                      openCommandTerminal(
                        failedCommandToast.group,
                        failedCommandToast.cmd,
                        failedCommandToast.run,
                      );
                      setFailedCommandToast(null);
                    }
                  }}
                  onClose={() => setFailedCommandToast(null)}
                />
              )}
            </ToastStack>
          )}
        </div>
      </WebviewHostProvider>
    </ViewKeepsProvider>
  );
  return (
    <InboxNamesProvider value={machineLists.inboxNames}>
      <AppWorkspaceProvider
        workspace={workspace}
        identity={loaded.project?.identity ?? null}
        formerIdentities={loaded.project?.formerIdentities ?? []}
        folders={(loaded.project?.folders ?? []).map((folder) => folder.path)}
      >
        <OwnerProvider
          lookup={ownerLookup(sessionStates, sidebarAgents.profiles)}
        >
          <HandSessionsContext.Provider value={handSessions}>
            <WorktreeUiContext.Provider value={worktreeUi}>
              {workspaceViews === null
                ? content
                : createPortal(content, workspaceViews.context)}
            </WorktreeUiContext.Provider>
          </HandSessionsContext.Provider>
        </OwnerProvider>
      </AppWorkspaceProvider>
    </InboxNamesProvider>
  );
}
