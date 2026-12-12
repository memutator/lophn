import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { useAppViews } from "../app-frame/app-views.tsx";
import { createViewKeeps } from "../app-frame/embedded-view.tsx";
import { createWebviewHost } from "../app-frame/webview-host.tsx";
import type { WorkspaceViewPool } from "../app-frame/workspace-views.tsx";
import { useArtifactList } from "../artifact/use-artifact-list.ts";
import type { AgentTabSourceFactory } from "../conversation/agent-tab-source.ts";
import { DraftStore } from "../conversation/drafts.ts";
import { useConversation } from "../conversation/window-deps.tsx";
import { useSessions } from "../desktop/connection/events/hooks.tsx";
import type { SettingsPane } from "../desktop/settings/model.ts";
import { lophnSessionDot } from "../parts/agent-session/lophn.ts";
import type { WorkspaceRef } from "../shell/desk-model.ts";
import {
  useKnownSessions,
  useMachineSidebar,
} from "../shell/use-left-sidebar.ts";
import { fileExistsIn } from "../terminal/path-links.ts";
import type { TerminalStore } from "../terminal/store.ts";
import type { MachineProjects } from "./agent/machine-copies.ts";
import { lophnIdAt } from "./agents/agent-key.ts";
import { customAvatarOf, sessionAvatar } from "./agents/coding-face.ts";
import { useSidebarAgents } from "./agents/sidebar-agents.ts";
import { AgentsTabs } from "./agents/tab-state.ts";
import { openAgent } from "./kinds/agent.tsx";
import { openArtifact } from "./kinds/artifact.tsx";
import { openFile } from "./kinds/document-editor.tsx";
import type { AgentsSlice, AgentViewSlice, TabHost } from "./kinds/host.ts";
import { openTerminal } from "./kinds/terminal.tsx";
import {
  agentRow,
  openedWorkspaceLophnSession,
  sessionAgentTarget,
} from "./sidebar/panel-sessions.ts";
import type { WorkspaceSource } from "./source.ts";

interface TabHostSlicesInput {
  /** 이 창의 workspace. */
  workspace: WorkspaceRef;
  source: WorkspaceSource;
  agentViewSource?: AgentTabSourceFactory;
  /** 기계마다 project 목록. 기계 목록을 읽는 창(workspace 창)만 준다. */
  machines?: readonly MachineProjects[];
  /** 이 창이 만든 TabHost. slice는 이벤트 때만 불러 최신 host를 본다. */
  host: () => TabHost;
  /** 이 창의 터미널 store. 탭 줄이 터미널 안 agent의 icon·점을 읽으려고 바뀔 때 다시 그린다. */
  terminalStore?: TerminalStore;
  /** 이 창에서 앱 화면을 여는 길. detached 창은 noop이다. */
  onSettings: (pane?: SettingsPane) => void;
  /** false면 이 창은 floated 탭을 둘 수 없다(detached 창). 코드 블록의 실행 단추를 두지 않는다. */
  floats?: boolean;
  /** 창의 workspace view 보관(app-frame/workspace-views.tsx). 있으면 그 그릇과 보관소를 쓴다. */
  pool?: Pick<WorkspaceViewPool, "webviews" | "keeps"> | null;
}

// workspace 창(WorkspaceWindow)과 detached 창(DetachedTab)이 같이 쓰는 TabHost slice와 view 보관소.
// 창마다 다른 것(openTab·openFloat·patchTab·removeTab·view)은 호출하는 쪽이 host에 직접 넣는다.
export function useTabHostSlices(input: TabHostSlicesInput) {
  const { workspace, source, agentViewSource, onSettings } = input;
  const agentsSource = source.agentsSource;
  // 값은 쓰지 않고 agent가 바뀔 때 이 hook을 쓴 창이 다시 그려지게만 한다.
  const terminalStore = input.terminalStore;
  useSyncExternalStore(
    useCallback(
      (listener) => terminalStore?.subscribe(listener) ?? (() => {}),
      [terminalStore],
    ),
    () => terminalStore?.version() ?? 0,
  );
  // Agents 탭의 이동 기록과 저장하지 않은 편집. 바뀌면 탭 줄이 다시 그려진다.
  const agentTabs = useMemo(() => new AgentsTabs(), []);
  useSyncExternalStore(agentTabs.subscribe, agentTabs.version);
  const sidebarOf = useMachineSidebar();
  const machine = workspace.machine ?? null;
  const sidebarAgents = useSidebarAgents(
    agentsSource,
    workspace,
    sidebarOf(machine),
  );
  const { sessions: sessionStates } = useSessions();
  const sessionTitles = useKnownSessions(agentViewSource, sessionStates);
  const conversation = useConversation();
  // 창에 대화 메모리가 없을 때(통로 없는 화면 시험) Agent 탭이 쓰는 입력 메모리.
  const localDrafts = useMemo(() => new DraftStore(), []);
  const artifactWorkspace = workspace.kind === "home" ? null : workspace;
  const artifactList = useArtifactList(artifactWorkspace);
  const hostRef = useRef(input.host);
  hostRef.current = input.host;

  const appViews = useAppViews();
  // 탭 view의 보관소. 닫는 일은 호출하는 쪽 effect가 정한다.
  const closeViewRef = useRef<(session: string) => void>(() => {});
  closeViewRef.current = (session) =>
    void appViews?.views.closeView({ view_session: session }).catch(() => {});
  // 화면(browser 탭·앱·artifact)의 <webview> 그릇. 창마다 하나이고 탭 key당 <webview> 하나다(옮기면 다시 load된다).
  const localWebviews = useMemo(() => createWebviewHost(), []);
  const localKeeps = useMemo(
    () => createViewKeeps((session) => closeViewRef.current(session)),
    [],
  );
  const webviews = input.pool?.webviews ?? localWebviews;
  const keeps = input.pool?.keeps ?? localKeeps;

  // session을 가진 agent의 sidebar 줄.
  const rowOfSession = (session: string) => {
    const entry = sessionStates.find((item) => item.session === session);
    return entry === undefined
      ? undefined
      : agentRow(entry, sidebarAgents.agents, workspace);
  };

  const agentView: AgentViewSlice | null =
    agentViewSource === undefined
      ? null
      : {
          factory: agentViewSource,
          ...(input.machines === undefined ? {} : { machines: input.machines }),
          drafts: conversation?.drafts ?? localDrafts,
          ...(conversation?.now === undefined ? {} : { now: conversation.now }),
          openFile: (path, from, line) =>
            openFile(hostRef.current(), path, {
              ...(from === undefined ? {} : { from }),
              ...(line === undefined ? {} : { line }),
            }),
          fileExists: (path) =>
            fileExistsIn(
              (folder) => hostRef.current().props.source.list(folder),
              path,
            ),
          runCommand:
            terminalStore === undefined || input.floats === false
              ? null
              : (command) => openTerminal(hostRef.current(), { command }),
          avatarOf: (agent, targetMachine, target) => {
            const profiles =
              targetMachine === machine
                ? sidebarAgents.profiles
                : sidebarOf(targetMachine)?.profiles;
            const profile = profiles?.find((row) => row.assignment === agent);
            if (target === "custom") return customAvatarOf(profile);
            const { session } = target;
            if (session === null) return profile?.avatar;
            const states =
              targetMachine === machine
                ? sessionStates
                : hostRef
                    .current()
                    .machineData(targetMachine)
                    .stores.sessions.get().sessions;
            return sessionAvatar(
              profile,
              states.find((item) => item.session === session)?.harness,
            );
          },
          dotOf: (session) => lophnSessionDot(sessionStates, session),
          openSettings: (target) =>
            onSettings(target === "rules" ? "shell-rules" : "tools"),
          openConnections: () => onSettings("providers"),
          openSession: (session, open) => {
            const entry = sessionStates.find(
              (item) => item.session === session,
            );
            if (entry === undefined) return false;
            const sessionWorkspace = open?.includeOtherWorkspaces
              ? (entry.workspace ?? { kind: "home" })
              : workspace;
            const target = sessionAgentTarget(
              entry,
              sidebarAgents.profiles,
              sessionWorkspace,
              sessionTitles.known.get(session)?.title,
            );
            if (target === undefined) return false;
            return openAgent(hostRef.current(), {
              agent: target.assignment,
              name: target.name,
              session,
              workspace:
                sessionWorkspace.kind === "home" ? "home" : sessionWorkspace.id,
              options: open?.options,
            });
          },
          workspaceLophnSession: () =>
            openedWorkspaceLophnSession(sessionStates, workspace),
          workspaceLophnName: sidebarAgents.profiles.find(
            (agent) => agent.assignment === lophnIdAt(workspace),
          )?.name,
          nameOf: (session) => rowOfSession(session)?.name,
          titleOf: (session) => sessionTitles.known.get(session)?.title ?? null,
          titled: sessionTitles.put,
          artifacts: {
            workspace: artifactWorkspace,
            items: artifactList.items,
            open: (name) => openArtifact(hostRef.current(), name),
            reload: artifactList.reload,
          },
        };

  const agents: AgentsSlice | null =
    agentsSource === undefined
      ? null
      : {
          source: agentsSource,
          openExtensions: () => onSettings("tools"),
          tabs: agentTabs,
          faceOf: (assignment) => {
            const row = sidebarAgents.agents.find(
              (one) => one.assignment === assignment,
            );
            return row === undefined
              ? undefined
              : { name: row.name, avatar: row.avatar };
          },
        };

  return {
    sidebarAgents,
    sessionStates,
    sessionTitles,
    agentView,
    agents,
    agentTabs,
    appViews,
    keeps,
    webviews,
  };
}
