// Agent 화면: 한 agent의 한 session을 보이는 탭 본문. 위에서 아래로 header, 대화 줄, composer 위의 질문·승인 카드와
// "다음 turn" 줄, composer를 부품 그대로 묶는다. 권한·자식 대화는 대화 위에 하나만 여는 panel 층이고, rewind는 대화가 보이는 modal dialog다. core와는
// AgentTabSource로만 말하고 탭을 열고 닫는 일, 파일과 설정으로 가는 일은 host가 한다.

import { formatRelativeTime, t } from "@lophn/i18n";
import { Shimmer, StatusMark } from "@lophn/ui/feedback";
import { Dialog, type MenuItem } from "@lophn/ui/overlay";
import { Button, IconButton } from "@lophn/ui/primitives";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  AcpCommandOpens,
  AcpInput,
  AcpSessionMeta,
} from "../../../protocol/acp/mod.ts";
import { EMPTY_ACP_CHILD_STATE } from "../../../protocol/acp/mod.ts";
import type { RecoveryAction } from "../../../protocol/approvals/denial.ts";
import type { PermissionRuleCategory } from "../../../protocol/approvals/permission-rules.ts";
import {
  blocksSummary,
  type ContentBlock,
  textBlocks,
} from "../../../protocol/lophn-agent/content-block.ts";
import type { PermissionMode } from "../../../protocol/lophn-agent/turn-values.ts";
import { isLophn } from "../../../protocol/lophn-agent/workspaces.ts";
import type { SlotSession } from "../../../protocol/plugins/mod.ts";
import { useKeyLabel, useWindowCommands } from "../commands/react.tsx";
import { useStateChanged } from "../desktop/connection/core-read.ts";
import { useSessions } from "../desktop/connection/events/hooks.tsx";
import { useMachineSidebar } from "../shell/use-left-sidebar.ts";
import { sessionAvatar } from "../workspace/agents/coding-face.ts";
import { useScopeMachine } from "../desktop/machines/scope.tsx";
import { useShellPrefs } from "../desktop/settings/shell/store.tsx";
import { actionIcons } from "../icons/mod.ts";
import {
  PluginSessionScope,
  pluginSessionScopeOf,
} from "../plugins/session-metadata.ts";
import { itemKey, SlotItem, useSlot } from "../plugins/slot.tsx";
import { newId } from "../prefixed-id.ts";
import type { SurfaceAction } from "../surface/surface-view.tsx";
import { ToolDetailsContext } from "./activity/tool-line.tsx";
import { type FocusRoutes, useFocusRoutes } from "./agent-keys.ts";
import {
  type AgentTabData,
  useAgentTabData,
  useAgentTabList,
} from "./agent-tab-data.ts";
import type {
  AgentFace,
  AgentTabSource,
  EvidenceRef,
  PermissionsView as PermissionsData,
  RewindChoice,
  SessionEntry,
  SourceResult,
  ThreadEntry,
} from "./agent-tab-source.ts";
import { AgentThread } from "./agent-thread.tsx";
import styles from "./agent-view.module.css";
import {
  capabilitiesOf,
  clockOf,
  decideChoiceOf,
  excerptOf,
  flatEntries,
  historyOf,
  messagesOf,
  newSessionKey,
  runningSendDelivery,
  subagentOfChild,
  subagentsOf,
  textOfParts,
} from "./agent-view-model.ts";
import { ApprovalCard } from "./approval-card/approval-card.tsx";
import { PlanCard } from "./approval-card/plan-card.tsx";
import {
  AgentComposer,
  type ComposerKeys,
  type ComposerMachine,
} from "./composer/agent-composer.tsx";
import { blocksOfDraft } from "./composer/mention-draft.ts";
import { useDraftFill } from "./composer/use-draft-fill.ts";
import { ActiveWindowShareBanner } from "./composer/window-share.tsx";
import {
  createWindowShareController,
  type WindowShareSnapshot,
} from "./composer/window-share-controller.ts";
import {
  afterCheck,
  afterReply,
  composerLocked,
  type Delivery,
  fitsMessage,
  type Outgoing,
  resend,
  seenOf,
  startSend,
  waitsInQueue,
} from "./delivery-state.ts";
import { type DesktopParts, DesktopPartsProvider } from "./desktop-parts.ts";
import { ChildView } from "./dock/child-view.tsx";
import { ComposerDock, type DockCardId } from "./dock/composer-dock.tsx";
import { useSessionWaits } from "./dock/waiting-card.tsx";
import type { DraftStore } from "./drafts.ts";
import { ConversationFindBar } from "./find/conversation-find.tsx";
import { useConversationFind } from "./find/use-conversation-find.ts";
import { useConversationGutterCard } from "./gutter-card.tsx";
import { AgentHeader } from "./header/agent-header.tsx";
import { forkAndOpen } from "./header/fork.ts";
import {
  InputRequestCard,
  openInputRequestWindow,
} from "./input-request-card/input-request-card.tsx";
import type { ArtifactsSlice } from "./message-list/artifact-text.tsx";
import { HarnessWidgetSessionProvider } from "./message-list/harness-widget.tsx";
import {
  ChatPathsProvider,
  createChatPaths,
} from "./message-list/path-link.tsx";
import { FillShellProvider, RunCodeProvider } from "./message-list/run-code.ts";
import {
  type SurfaceRows,
  SurfaceRowsProvider,
} from "./message-list/surface-row.tsx";
import type { ThreadScrollHandle } from "./message-list/thread-scroll.tsx";
import type { ThreadPosition } from "./message-list/virtual-rows.ts";
import { PermissionsView } from "./permissions-view/permissions-view.tsx";
import { cancelledAnswersOf } from "./question-card/ask-model.ts";
import { QuestionCard } from "./question-card/question-card.tsx";
import { RewindPanel } from "./session-rewind/rewind-panel.tsx";
import {
  type SideChatHost,
  sideChatCommands,
  sideChatKind,
} from "./side-chat.ts";
import type { SlashEntryView } from "./slash-menu/types.ts";
import { slashScreenOf } from "./slash-rule.ts";
import {
  ConversationSlotsProvider,
  pickAgentOrHarnessRegistration,
  slotSessionOf,
} from "./slot-session.ts";
import { StatusFooter } from "./status-view/status-footer.tsx";
import type { StatusData } from "./status-view/status-summary.ts";
import {
  type StatusPanelKind,
  StatusView,
} from "./status-view/status-view.tsx";
import {
  providerKeyFix,
  providerOfModel,
  useProviderAuthKind,
} from "./thread/provider-key.ts";
import { useThreadBookmarks } from "./thread-index/bookmarks.ts";
import { ThreadIndexContext } from "./thread-index/context.ts";
import { threadIndexOf } from "./thread-index/model.ts";
import { createLayoutCache, layoutOf } from "./thread-layout.ts";
import { windowPathOf, windowReadImage } from "./window-paths.ts";

/** Agent 화면이 자기 밖에 맡기는 일: 탭·파일·설정으로 가는 길. 없는 길은 그리로 가는 단추와 명령이 빠진다. */
export interface AgentViewHost {
  /** 편집 카드의 [Open]과 글 속 경로 link가 그 파일(절대 경로)의 탭을 연다. `line`이 있으면 그 줄로 간다. */
  openFile?: (path: string, line?: number) => void;
  /** 글 속 경로가 있는 파일인지 본다(절대 경로). 없으면 글 속 경로는 link가 아니다. */
  fileExists?: (path: string) => Promise<boolean>;
  /** 대화의 shell 코드 블록을 새 터미널에서 실행한다. 없거나 null이면 실행 단추가 없다. */
  runCommand?: ((command: string) => void) | null;
  /** 글 안 artifact path의 link. 없는 창은 글 그대로 그린다. */
  artifacts?: ArtifactsSlice;
  /** `/permissions`의 [Edit]가 Agents 화면의 Permissions로 간다. */
  openPermissions?: () => void;
  /** `/skills`·`/mcp`·권한 규칙이 Settings의 해당 화면으로 간다. */
  openAgentSettings?: (target: "skills" | "mcp" | "rules") => void;
  /** Fork가 만든 session을 같은 agent의 새 탭(앱 공간에서는 같은 칸)으로 연다. */
  openForked: (session: string) => void;
  /** 같은 대화에서 독립된 옆 대화나 잠깐 묻는 창을 연다. */
  sideChat?: SideChatHost;
  /** 다른 session(맡긴 call을 받은 session, 보낸 쪽 session)을 그 session의 창에서 연다. */
  openSession?: (session: string) => void;
  /** 설정의 연결 자리로 간다. */
  openConnections?: () => void;
  /** surface의 링크가 그 주소의 browser 탭을 연다. 없으면 링크는 아무것도 하지 않는다. */
  openBrowser?: (url: string) => void;
  /** desktop 창만 가진 조각(diagram, 앱 카드, 링크 열기, provider key 입력). 없으면 그 조각이 빠진다. */
  desktop?: DesktopParts;
  /** 탭이 놓인 workspace. plugin에 주는 session 값(`SlotSession`)의 `workspace`다. 모르면 null이다. */
  workspace?: SlotSession["workspace"];
}

interface AgentViewProps {
  source: AgentTabSource;
  /** GUI 탭의 harness(`claude|codex|opencode|omp`). 있으면 키 context가 `agentView:<harness>`이고 CLI의 key가 먼저 든다. */
  harness?: string;
  workingDirectory?: string;
  /** 창마다 하나인 입력 메모리. 탭을 닫았다 열어도 쓰던 글이 남는다. */
  drafts: DraftStore;
  /** 보고 있는 session. null은 아직 만들지 않은 새 session이고 첫 말을 보낼 때 만든다. */
  session: string | null;
  onSessionChange: (session: string | null) => void;
  host: AgentViewHost;
  /** 대화가 비어 있는 동안 입력칸에 보이는 첫 안내. */
  hint?: string;
  now?: () => number;
  /** 지금 보는 session의 제목. 새 session이거나 제목이 없으면 null이다. 탭 제목이 따라간다. */
  onSessionTitle?: (title: string | null) => void;
  /** 탭과 사이드바가 쓰는 coding session 제목. */
  codingTitle?: {
    agent?: string;
    id: string | null;
    title: string | null;
    label: string;
  };
  /** composer 자리 chip의 기계(꼬리표와 기계 고르기). 기계를 알 수 없는 창은 주지 않는다. */
  machine?: ComposerMachine;
  /** header 오른쪽 끝(Compact 우측)에 놓을 조각. */
  trailing?: ReactNode;
  /** 새 session을 이 worktree(`wkt_…`)에 묶어 연다. 연 뒤에는 바뀌지 않는다. */
  worktree?: string;
  /** 새 session의 첫 말로 저절로 보낼 글("Ask agent to resolve"). 보내면 `onAutoSent`로 알린다. */
  autoSend?: string;
  onAutoSent?: () => void;
  /** header ⋯ menu 끝에 더할 항목(터미널 탭의 "Open in terminal"). */
  extraMenu?: {
    readonly items: readonly MenuItem[];
    readonly onSelect: (id: string) => void;
  };
}

/** 열려 있는 panel. 하나만 열린다. */
type Layer =
  | { readonly kind: "rewind"; readonly message: string }
  | { readonly kind: "permissions" }
  | { readonly kind: "status"; readonly view: StatusPanelKind }
  /** 자식 대화. `path`는 연 순서의 자식 id이고 마지막이 보이는 것이다(자식의 자식도 연다). */
  | { readonly kind: "child"; readonly path: readonly string[] };

const EMPTY_USAGE: StatusData["usage"] = {
  context: null,
  limits: [],
  input_tokens: null,
  output_tokens: null,
  cache_read_tokens: null,
  cache_write_tokens: null,
  turns: null,
  costs: [],
  provider: null,
};

const USAGE_REFRESH_SETTLE_MS = 3000;

type Problem =
  | "open-failed"
  | "side-chat-no-room"
  | "stop-failed"
  | "action-failed"
  | "attach-failed"
  | "changed-elsewhere"
  | "share-window-failed";

const NO_ENTRIES: readonly ThreadEntry[] = [];
const NO_SURFACES: SurfaceRows["surfaces"] = new Map();
const WINDOW_SHARE_CHANGES = ["sessions"] as const;

const PROBLEM_TEXT = {
  "open-failed": "conversation.error.open-failed",
  "side-chat-no-room": "conversation.error.side-chat-no-room",
  "attach-failed": "conversation.error.attach-failed",
  "stop-failed": "conversation.error.stop-failed",
  "action-failed": "conversation.error.action-failed",
  "changed-elsewhere": "conversation.error.changed-elsewhere",
  "share-window-failed": "conversation.error.share-window-failed",
} as const;

/** 화면이 읽은 것. 새 session은 읽을 대화가 없다. */
type ViewData = Pick<
  AgentTabData,
  | "agent"
  | "sessions"
  | "failed"
  | "refresh"
  | "thread"
  | "connection"
  | "checkedAt"
  | "gone"
  | "reload"
>;

/** session 검색 결과를 눌러 다른 session으로 넘어갈 때 같이 넘기는 것. */
interface ViewSeed {
  /** 찾기 줄을 이 글로 열어야 하면 그 글. */
  readonly findSeed: string | null;
  /** 열었으니 지운다. session을 다시 열 때 또 열지 않게 한다. */
  readonly onFindSeedUsed: () => void;
  /** session 검색 결과의 메시지 줄. 그 session을 열고 찾기 줄을 연다. */
  readonly openMatch: (session: string, query: string) => void;
  /** 새 대화의 첫 보내기로 session id를 받았다. 입력칸을 다시 mount하지 않아 focus와 한글 조합을 지킨다. */
  readonly onPromoteSession: (session: string) => void;
}

const EMPTY_DATA: ViewData = {
  agent: undefined,
  sessions: [],
  failed: false,
  refresh: async () => {},
  thread: null,
  connection: "live",
  checkedAt: null,
  gone: false,
  reload: async () => {},
};

function sameViewData(a: ViewData, b: ViewData): boolean {
  return (
    a.agent === b.agent &&
    a.sessions === b.sessions &&
    a.failed === b.failed &&
    a.refresh === b.refresh &&
    a.thread === b.thread &&
    a.connection === b.connection &&
    a.checkedAt === b.checkedAt &&
    a.gone === b.gone &&
    a.reload === b.reload
  );
}

function NewSessionReader({
  source,
  onData,
}: {
  source: AgentTabSource;
  onData: (
    source: AgentTabSource,
    session: string | null,
    data: ViewData,
  ) => void;
}) {
  const list = useAgentTabList(source);
  const data = useMemo<ViewData>(
    () => ({
      ...list,
      thread: null,
      connection: "live",
      checkedAt: null,
      gone: false,
      reload: list.refresh,
    }),
    [list.agent, list.sessions, list.failed, list.refresh],
  );
  useLayoutEffect(() => {
    onData(source, null, data);
  }, [source, data, onData]);
  return null;
}

function OpenSessionReader({
  source,
  session,
  now,
  onData,
}: {
  source: AgentTabSource;
  session: string;
  now?: () => number;
  onData: (
    source: AgentTabSource,
    session: string | null,
    data: ViewData,
  ) => void;
}) {
  const read = useAgentTabData(source, session, now);
  const data = useMemo<ViewData>(
    () => ({
      agent: read.agent,
      sessions: read.sessions,
      failed: read.failed,
      refresh: read.refresh,
      thread: read.thread,
      connection: read.connection,
      checkedAt: read.checkedAt,
      gone: read.gone,
      reload: read.reload,
    }),
    [
      read.agent,
      read.sessions,
      read.failed,
      read.refresh,
      read.thread,
      read.connection,
      read.checkedAt,
      read.gone,
      read.reload,
    ],
  );
  useLayoutEffect(() => {
    onData(source, session, data);
  }, [source, session, data, onData]);
  return null;
}

export function AgentView(props: AgentViewProps) {
  const machine = useScopeMachine();
  return (
    <MachineScopedAgentView
      key={machine === null ? "local" : `remote:${machine}`}
      {...props}
    />
  );
}

function MachineScopedAgentView(props: AgentViewProps) {
  const [seed, setSeed] = useState<{ session: string; query: string } | null>(
    null,
  );
  const openMatch = (session: string, query: string) => {
    setSeed({ session, query });
    if (session !== props.session) props.onSessionChange(session);
  };
  // 새 대화에서 첫 말을 보내 session id가 생길 때(null → promoted)는 Screen과 AgentComposer를
  // 다시 mount하지 않는다(focus가 빠지거나 진행 중인 한글 조합이 끊기지 않게).
  const promotedRef = useRef<string | null>(null);
  const prevSessionRef = useRef<string | null>(props.session);
  const screenKeyRef = useRef<string>(props.session ?? "new");
  if (props.session !== prevSessionRef.current) {
    const promoted =
      prevSessionRef.current === null &&
      props.session !== null &&
      props.session === promotedRef.current;
    prevSessionRef.current = props.session;
    if (!promoted) {
      screenKeyRef.current = props.session ?? "new";
      promotedRef.current = null;
    }
  }
  const onPromoteSession = useCallback((id: string) => {
    promotedRef.current = id;
  }, []);

  const [state, setState] = useState<{
    source: AgentTabSource;
    session: string | null;
    data: ViewData;
  }>({ source: props.source, session: props.session, data: EMPTY_DATA });

  const handleData = useCallback(
    (source: AgentTabSource, session: string | null, incoming: ViewData) => {
      setState((prev) => {
        // 첫 보내기로 OpenSessionReader가 막 mount된 직후 agent 읽기가 끝나기 전에도
        // 이미 읽은 agent·sessions를 유지해 Screen이 빈 화면으로 깜박이거나 입력칸을 unmount하지 않게 한다.
        const merged =
          incoming.agent === undefined &&
          prev.source === source &&
          prev.data.agent !== undefined
            ? {
                ...incoming,
                agent: prev.data.agent,
                sessions: prev.data.sessions,
              }
            : incoming;
        if (
          prev.source === source &&
          prev.session === session &&
          sameViewData(prev.data, merged)
        ) {
          return prev;
        }
        return { source, session, data: merged };
      });
    },
    [],
  );

  const data: ViewData =
    state.source !== props.source
      ? EMPTY_DATA
      : state.session === props.session
        ? state.data
        : // session이 막 바뀐 첫 frame: 같은 source의 agent·sessions는 이어 쓰고 thread만 비운다.
          {
            ...EMPTY_DATA,
            agent: state.data.agent,
            sessions: state.data.sessions,
            refresh: state.data.refresh,
            reload: state.data.reload,
          };

  const shared: ViewSeed = {
    findSeed:
      seed !== null && seed.session === props.session ? seed.query : null,
    onFindSeedUsed: () => setSeed(null),
    openMatch,
    onPromoteSession,
  };
  return (
    <>
      {props.session === null ? (
        <NewSessionReader
          key="reader-new"
          source={props.source}
          onData={handleData}
        />
      ) : (
        <OpenSessionReader
          key={`reader-${props.session}`}
          source={props.source}
          session={props.session}
          now={props.now}
          onData={handleData}
        />
      )}
      <Screen
        key={`screen-${screenKeyRef.current}`}
        {...props}
        {...shared}
        data={data}
      />
    </>
  );
}

function Screen(props: AgentViewProps & ViewSeed & { data: ViewData }) {
  const { source, drafts, session, host, data } = props;
  // 글 속 파일 경로 link. host는 render마다 새 값이라 ref로 읽고, 값은 기준 폴더가 바뀔 때만 새로 만든다(대화 전체를 다시 그리지 않게).
  const pathHostRef = useRef(host);
  pathHostRef.current = host;
  const canOpenPaths =
    host.fileExists !== undefined && host.openFile !== undefined;
  const chatPaths = useMemo(
    () =>
      canOpenPaths
        ? createChatPaths({
            cwd: props.workingDirectory || null,
            exists: (path) =>
              pathHostRef.current.fileExists?.(path) ?? Promise.resolve(false),
            open: (path, line) => pathHostRef.current.openFile?.(path, line),
          })
        : null,
    [canOpenPaths, props.workingDirectory],
  );
  // 보던 session이 사라진 읽기와 지운 쓰기가 같은 말을 두 번 하지 않게 한다.
  const current = useRef(session);
  current.current = session;
  const onSessionChange = (next: string | null) => {
    if (next === current.current) return;
    current.current = next;
    props.onSessionChange(next);
  };
  const now = props.now ?? Date.now;
  const { prefs: shellPrefs } = useShellPrefs();
  const keyLabel = useKeyLabel();
  const windowCommands = useWindowCommands();
  const platform =
    windowCommands?.platform ??
    (typeof navigator !== "undefined" && /Mac/i.test(navigator.platform)
      ? "mac"
      : "other");
  const [layer, setLayer] = useState<Layer | null>(null);
  // 전체 펼치기(`agent.toggle-details`). tool 줄의 본문을 모두 펼친다. 이 화면 안에서만 쓰고 저장하지 않는다.
  const [details, setDetails] = useState(false);
  // 머리 ←로 물러난 자식들(앞으로 갈 곳). 물러난 뒤의 path(`base`)에서만 쓰이고 새 자식을 열거나 다른 층을 열면 비운다.
  // 탭 안 상태라 저장하지 않는다.
  const [forward, setForward] = useState<{
    readonly base: readonly string[];
    readonly stack: readonly string[];
  }>({ base: [], stack: [] });
  // harness 머리 session menu(`/resume`이 연다)와, 다른 CLI session으로 바꾸는 동안.
  const [menuOpen, setMenuOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const sideChatOpening = useRef(false);
  // dock에서 펼친 card. `/goal`·`/subagents`·`/tasks`가 열 수 있게 여기서 쥔다.
  const [dock, setDock] = useState<DockCardId | null>(null);
  const sessionWaits = useSessionWaits(session);
  const childCache = useRef(createLayoutCache());
  const [permissions, setPermissions] = useState<PermissionsData | null>(null);
  // 새 session에서 고른 model. session을 만들 때 저장한다.
  const [pendingModel, setPendingModel] = useState<{
    readonly model: string;
    readonly options: Record<string, string>;
  } | null>(null);
  // 새 session에서 고른 provider 계정. session을 만들 때 그 계정으로 고정해 연다.
  const [pendingAccount, setPendingAccount] = useState<{
    provider: string;
    id: string;
  } | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  // 도는 turn이 있는 session을 보관하려다 거절됐을 때, 멈추고 보관할지 묻는 dialog의 대상 session id.
  const [archiveConfirm, setArchiveConfirm] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  // 보냈지만 아직 끝나지 않은 사람 shell 명령. lophn은 끝나야 답하고 item도 그때 오므로 그동안 도는 줄을 보인다.
  const [shells, setShells] = useState<
    readonly { id: string; session: string; command: string }[]
  >([]);
  const stage = useRef<HTMLDivElement>(null);
  const find = useConversationFind(stage, props.findSeed, props.onFindSeedUsed);
  // agent command가 이 화면을 부르는 길: composer의 일과, focus를 받은 화면의 동작(`routes`).
  const keys = useRef<ComposerKeys | null>(null);
  const routes = useRef<FocusRoutes>({});
  const claimFocus = useFocusRoutes(routes);
  const scroller = useRef<ThreadScrollHandle>(null);

  const { agent: baseAgent, thread, refresh } = data;
  const entry = data.sessions.find((item) => item.id === session) ?? null;
  // 부모가 있는 session의 첫 항목이 다른 컴퓨터의 메시지면 그 컴퓨터의 `spawn --on`이 연 팀원이다(AgentThread가 첫 항목을 본다).
  const live = useSessions().sessions.find(
    (known) => known.session === session,
  );
  const memberOpened = live?.spawnedBy != null;
  const scopeMachine = useScopeMachine();
  const profiles = useMachineSidebar()(scopeMachine)?.profiles;
  const profile = profiles?.find(
    (row) =>
      row.assignment ===
      (props.harness ? props.codingTitle?.agent : baseAgent?.agent),
  );
  const runtime = props.harness ?? live?.harness ?? entry?.harness;
  const agent = useMemo(() => {
    if (!baseAgent || (props.harness && !profile)) return baseAgent;
    const avatar = sessionAvatar(profile, runtime);
    return avatar ? { ...baseAgent, avatar } : baseAgent;
  }, [baseAgent, profile, runtime, props.harness]);
  // 열린 대화는 제목이 바뀐 것을 갱신(`session_changed`)으로 바로 안다: 이름 바꾸기, 첫 말의 자동 제목, 조금 뒤에 오는
  // AI 제목. session 목록은 다시 읽어야 따라오므로 갱신이 준 제목이 먼저다.
  const sessionTitle =
    session === null ? null : (thread?.session?.title ?? entry?.title ?? null);
  useEffect(() => {
    props.onSessionTitle?.(sessionTitle);
  }, [session, sessionTitle]);
  const key = session ?? newSessionKey(agent ?? null);
  // 이 session의 draft가 바뀔 때만 다시 그린다. 다른 탭에서 치는 글에는 반응하지 않는다.
  const subscribeDraft = useCallback(
    (listener: () => void) => drafts.subscribe(key, listener),
    [drafts, key],
  );
  useSyncExternalStore(subscribeDraft, () => drafts.version(key));
  const draft = drafts.draft(key);
  const turn = thread?.turn ?? null;
  const active = turn !== null && turn.phase !== "ended" ? turn : null;
  const offline = data.connection === "reconnecting";
  // 첫 말의 session을 여는 중. 다른 기계에서는 몇 초 걸리고, 그동안 다시 보내면 보낼 때마다 새 id로 session이 하나 더
  // 열렸다. 여는 동안 입력칸을 잠그고 일하는 중으로 보인다. 같은 틀의 두 번째 Enter도 막도록 ref로 판정한다.
  const openingNow = useRef(false);
  const [opening, setOpening] = useState(false);
  const locked = composerLocked(draft.outgoing) || opening;
  const messages = messagesOf(thread);
  // 입력 history는 ↑↓나 Ctrl+R을 쓸 때만 읽는다. 스트리밍마다 대화를 훑지 않게 값이 아니라 읽는 함수다.
  const history = useLatest(() => historyOf(thread));
  const readOnly = entry?.archived === true;
  const imageUrl = useCallback(
    (id: string) =>
      session === null ? Promise.resolve(null) : source.imageUrl(session, id),
    [source, session],
  );

  const drafted = useDraftMeta(source, session === null, pendingAccount?.id);
  // 아직 만들지 않은 새 session은 session meta가 없다. source가 agent와 workspace로 읽은 draft에 새 session에서 고른 model을 얹는다.
  const meta: AcpSessionMeta | null =
    session !== null
      ? (thread?.session ?? null)
      : drafted === null || pendingModel === null
        ? drafted
        : {
            ...drafted,
            model: {
              model: pendingModel.model,
              label:
                drafted.models
                  .flatMap((group) => group.models)
                  .find((one) => one.id === pendingModel.model)?.label ??
                pendingModel.model,
              options: pendingModel.options,
              layer: "session",
            },
          };
  const caps = capabilitiesOf(meta);
  const failedProvider = providerOfModel(meta);
  const authKind = useProviderAuthKind(source, failedProvider?.id ?? null);
  const providerKey = useMemo(
    () =>
      providerKeyFix(
        failedProvider,
        authKind,
        host.openConnections,
        host.desktop === undefined
          ? undefined
          : (provider) =>
              host.desktop?.enterProviderKey(provider, scopeMachine),
      ),
    // meta는 갱신마다 새 객체라 값(id, 이름)으로만 다시 만든다. AgentThread가 memo다.
    [
      failedProvider?.id,
      failedProvider?.name,
      authKind,
      host.openConnections,
      host.desktop,
      scopeMachine,
    ],
  );
  // thread index: harness는 CLI 자신의 session id가 bookmark의 session key이고 lophn은 session id다.
  const harness = meta?.harness ?? null;
  const bookmarks = useThreadBookmarks(
    session === null
      ? null
      : harness === null
        ? session
        : meta?.cli_session == null
          ? null
          : `${harness}:${meta.cli_session}`,
  );
  const threadIndex = useMemo(
    () => ({
      items: threadIndexOf(thread?.entries ?? [], harness !== null),
      bookmarks,
    }),
    [thread?.entries, harness, bookmarks],
  );
  const status =
    session !== null && caps.usage && meta?.usage != null
      ? {
          session: meta.cli_session ?? session,
          model: meta.model,
          usage: meta.usage,
        }
      : null;
  const codingTitle = props.codingTitle;
  const currentCodingTitle =
    codingTitle !== undefined && codingTitle.id === (meta?.cli_session ?? null)
      ? codingTitle
      : undefined;
  const displayTitle =
    currentCodingTitle?.title ??
    currentCodingTitle?.label ??
    meta?.title ??
    null;
  const slotTitle =
    (thread?.session == null ? sessionTitle : thread.session.title) ||
    currentCodingTitle?.title ||
    null;
  const statusHarness: StatusData["harness"] =
    layer?.kind !== "status" || harness === null || meta == null
      ? undefined
      : {
          id: harness,
          directory: props.workingDirectory || null,
          title: displayTitle,
          mode:
            meta.modes.find((choice) => choice.id === meta.mode)?.label ??
            meta.mode,
          plan: meta.toggles.find((toggle) => toggle.id === "plan")?.on ?? null,
        };

  const actKey = (prefix: string) => newId(prefix, now());
  // 접수되었는지만 돌려준다. 결과로 바뀌는 칸은 ACP 갱신이 알린다.
  const act = async (target: string, input: AcpInput) => {
    const result = await source.act(target, input);
    setProblem(result.ok ? null : "action-failed");
    return result;
  };

  // OpenCode `/undo`가 되돌린 글을 composer에 돌려준다.
  useDraftFill(thread, (text) => {
    if (session === null || drafts.draft(session).text !== "") return;
    drafts.save(session, {
      text,
      selection: [text.length, text.length],
      mentions: [],
    });
  });

  // 대화의 `!` 코드 블록 단추. 보내지 않고 composer를 shell mode 글로 채워 focus만 옮긴다.
  const [focusSignal, setFocusSignal] = useState(0);
  const [collapsedQuestionGroup, setCollapsedQuestionGroup] = useState<
    string | null
  >(null);
  // 로컬 Windows 네이티브 창 단일 turn 공유 상태: 보내기 전 staged와 core의 active/pending 상태.
  const [windowShareState, setWindowShareState] = useState<WindowShareSnapshot>(
    {
      staged: null,
      active: null,
      unsharing: false,
      sending: false,
    },
  );
  const windowShareCtlRef = useRef<ReturnType<
    typeof createWindowShareController
  > | null>(null);
  if (windowShareCtlRef.current === null) {
    windowShareCtlRef.current =
      createWindowShareController(setWindowShareState);
  }
  const windowShareCtl = windowShareCtlRef.current;
  const stagedWindow = windowShareState.staged;
  const activeWindowShare = windowShareState.active;
  const unsharingWindow = windowShareState.unsharing;

  useEffect(() => {
    windowShareCtl.setSession(session);
  }, [windowShareCtl, session]);
  useEffect(() => () => windowShareCtl.dispose(), [windowShareCtl]);
  const refreshWindowShare = useCallback(() => {
    void windowShareCtl.refresh(
      harness === null ? source.nativeWindows : undefined,
      session,
    );
  }, [windowShareCtl, source.nativeWindows, session, harness]);
  useEffect(() => {
    refreshWindowShare();
  }, [refreshWindowShare, thread?.turn?.phase]);
  useStateChanged(WINDOW_SHARE_CHANGES, refreshWindowShare);
  const unshareWindow = async () => {
    if (session === null || source.nativeWindows === undefined) return;
    const okUnshare = await windowShareCtl.unshare(
      source.nativeWindows,
      session,
    );
    if (!okUnshare) fail();
  };
  // Context 값이라 commit마다 새로 만들면 대화의 모든 markdown(`useFillShell`)이 다시 그려진다.
  const fillShell = useMemo(
    () =>
      caps.shell && !readOnly
        ? (text: string) => {
            drafts.save(key, {
              text,
              selection: [text.length, text.length],
              mentions: [],
            });
            setFocusSignal((n) => n + 1);
          }
        : null,
    [caps.shell, readOnly, drafts, key],
  );

  // dock과 자식 대화가 harness에 보내는 조작. source가 가졌는지는 capability가 알려 단추를 그린다.
  const openChild = (child: string) => {
    setForward({ base: [], stack: [] });
    setLayer({
      kind: "child",
      path: layer?.kind === "child" ? [...layer.path, child] : [child],
    });
  };
  // 머리 ←/→: path 한 칸을 빼 forward에 쌓고, forward에서 꺼내 path에 다시 넣는다.
  const childPath = layer?.kind === "child" ? layer.path : [];
  const forwardStack =
    forward.base.length === childPath.length &&
    forward.base.every((id, at) => id === childPath[at])
      ? forward.stack
      : [];
  const childBack = () => {
    const last = childPath.at(-1);
    if (last === undefined) return;
    const path = childPath.slice(0, -1);
    setForward({ base: path, stack: [...forwardStack, last] });
    setLayer(path.length === 0 ? null : { kind: "child", path });
  };
  const childForward = () => {
    const next = forwardStack.at(-1);
    if (next === undefined) return;
    const stack = forwardStack.slice(0, -1);
    const path = [...childPath, next];
    setForward({ base: path, stack });
    setLayer({ kind: "child", path });
  };
  // harness 머리 session menu: 그 CLI의 지난 session으로 같은 탭에서 바꾸고(`open_session`), 새 session은 CLI의 `new` 명령이다.
  const openCliSession = async (cliSession: string) => {
    if (session === null) return;
    setMenuOpen(false);
    setLayer(null);
    setSwitching(true);
    await act(session, {
      type: "open_session",
      key: actKey("open"),
      cli_session: cliSession,
    });
    setSwitching(false);
    void refresh();
  };
  const newCommand = meta?.commands.find(
    (one) => one.name === "new" || one.aliases.includes("new"),
  );
  const newCliSession =
    newCommand === undefined || session === null
      ? null
      : async () => {
          setMenuOpen(false);
          setLayer(null);
          setSwitching(true);
          await act(session, {
            type: "run_command",
            key: actKey("cmd"),
            name: newCommand.name,
            argument: "",
          });
          setSwitching(false);
          void refresh();
        };
  const actHere = (input: (target: string) => AcpInput) => {
    if (session !== null) void act(session, input(session));
  };
  const stopChild = (child: string) =>
    actHere((target) => ({
      type: "stop_child",
      session: target,
      key: actKey("child"),
      child,
    }));
  const steerChild = (child: string, text: string) =>
    actHere((target) => ({
      type: "steer_child",
      session: target,
      key: actKey("child"),
      child,
      text,
    }));
  const stopTask = (task: string) =>
    actHere((target) => ({
      type: "stop_task",
      session: target,
      key: actKey("task"),
      task,
    }));
  const stopShell = (item: string) =>
    actHere((target) => ({ type: "stop_shell", session: target, item }));
  const setGoal = (objective: string | null, paused: boolean) =>
    actHere((target) => ({
      type: "set_goal",
      session: target,
      key: actKey("goal"),
      objective,
      paused,
    }));

  // 자식 대화가 아닌 다른 층(rewind·권한·상태)을 열면 앞으로 갈 곳은 없다.
  useEffect(() => {
    if (layer !== null && layer.kind !== "child") {
      setForward({ base: [], stack: [] });
    }
  }, [layer?.kind]);

  // 보던 session이 없어졌으면 새 session으로 간다.
  useEffect(() => {
    if (data.gone) onSessionChange(null);
  }, [data.gone]);

  // 보낸 말이 확정 메시지로 대화에 오면 임시로 보이던 것을 지운다.
  const sentId =
    draft.outgoing?.phase === "accepted" ? draft.outgoing.id : null;
  const arrived =
    sentId !== null &&
    (messages.some((message) => message.id === sentId) ||
      (thread?.queued.some((item) => item.id === sentId) ?? false));
  useEffect(() => {
    if (arrived) drafts.save(key, { outgoing: null });
  }, [arrived, key, drafts]);

  const archive = async (target: string, stopTurn = false) => {
    if (stopTurn) setArchiving(true);
    const result = await source.archiveSession(
      target,
      stopTurn ? { stopTurn: true } : undefined,
    );
    if (stopTurn) setArchiving(false);
    if (result.ok) {
      setProblem(null);
      setArchiveConfirm(null);
      void refresh();
      return;
    }
    if (!stopTurn && result.code === "turn_running") {
      setProblem(null);
      setArchiveConfirm(target);
      return;
    }
    setArchiveConfirm(null);
    setProblem("action-failed");
  };

  const fail = () => setProblem("action-failed");
  const perform = async (
    call: () => Promise<SourceResult<unknown>>,
  ): Promise<boolean> => {
    const result = await call();
    setProblem(result.ok ? null : "action-failed");
    return result.ok;
  };

  const loadPermissions = async () => {
    const read = await source.permissions(session);
    if (read.ok) setPermissions(read.value);
    else fail();
    return read.ok;
  };

  const changePermissionMode = async (
    mode: PermissionMode,
  ): Promise<boolean> => {
    if (session === null) return false;
    const result = await act(session, {
      type: "set_mode",
      key: actKey("mode"),
      mode,
    });
    if (result.ok && permissions !== null) void loadPermissions();
    return result.ok;
  };

  const revokeSessionGrant = async (grantId: string): Promise<boolean> => {
    if (session === null || source.revokeSessionGrant === undefined) {
      return false;
    }
    const result = await source.revokeSessionGrant(session, grantId);
    if (result.ok) await loadPermissions();
    else fail();
    return result.ok;
  };

  const trustLocalTool = async (
    path: string,
    sha256: string,
  ): Promise<boolean> => {
    if (source.trustLocalTool === undefined) return false;
    const result = await source.trustLocalTool(path, sha256);
    if (result.ok && permissions !== null) await loadPermissions();
    else if (!result.ok) fail();
    return result.ok;
  };

  const untrustLocalTool = async (path: string): Promise<boolean> => {
    if (source.untrustLocalTool === undefined) return false;
    const result = await source.untrustLocalTool(path);
    if (result.ok && permissions !== null) await loadPermissions();
    else if (!result.ok) fail();
    return result.ok;
  };

  const recoverDenial = async (action: RecoveryAction): Promise<boolean> => {
    switch (action.kind) {
      case "none":
        return false;
      case "edit_rule":
        host.openAgentSettings?.("rules");
        return host.openAgentSettings !== undefined;
      case "change_mode": {
        if (action.suggested_mode === undefined) return false;
        return changePermissionMode(action.suggested_mode);
      }
      case "trust_local_tool": {
        if (action.tool_path === undefined || action.sha256 === undefined) {
          return false;
        }
        return trustLocalTool(action.tool_path, action.sha256);
      }
      case "trust_mcp":
      case "sign_in_mcp":
        host.openAgentSettings?.("mcp");
        return host.openAgentSettings !== undefined;
      case "add_allow_rule": {
        if (
          action.suggested_pattern === undefined ||
          source.addAllowRule === undefined
        ) {
          return false;
        }
        const category = ruleCategoryOf(action.category);
        const result = await source.addAllowRule(
          category,
          action.suggested_pattern,
        );
        if (result.ok && permissions !== null) void loadPermissions();
        return result.ok;
      }
    }
  };

  // rewind가 끝났다. 대화를 다시 읽고, 쓰던 글이 없으면 고른 시점의 원문을 입력칸에 채운다.
  const rewound = (message: string) => {
    void data.reload();
    if (session === null || drafts.draft(session).text !== "") return;
    const found = messages.find((item) => item.id === message);
    const text = found === undefined ? "" : textOfParts(found.parts);
    if (text !== "") {
      drafts.save(session, {
        text,
        selection: [text.length, text.length],
        mentions: [],
      });
    }
  };

  // 첫 말을 보낼 때 session을 만든다. 쓰던 글과 칩은 새 session의 것이 된다.
  const ensureSession = async (): Promise<string | null> => {
    if (session !== null) return session;
    if (openingNow.current) return null;
    openingNow.current = true;
    setOpening(true);
    try {
      return await openFirstSession();
    } finally {
      openingNow.current = false;
      setOpening(false);
    }
  };

  const openFirstSession = async (): Promise<string | null> => {
    const id = newId("ses", now());
    const opened = await source.openSession({
      id,
      ...(props.worktree === undefined ? {} : { worktree: props.worktree }),
      ...(pendingAccount === null ? {} : { credential: pendingAccount.id }),
    });
    if (!opened.ok) {
      setProblem("open-failed");
      return null;
    }
    setProblem(null);
    if (pendingModel !== null) {
      // 저장하지 못해도 session은 열렸다. 그 session은 agent 기본 model을 따른다.
      await source.act(id, {
        type: "set_model",
        key: actKey("model"),
        ...pendingModel,
      });
      setPendingModel(null);
    }
    setPendingAccount(null);
    drafts.save(id, {
      text: draft.text,
      selection: draft.selection,
      mentions: draft.mentions,
      attachments: draft.attachments,
    });
    drafts.save(key, {
      text: "",
      selection: [0, 0],
      mentions: [],
      attachments: [],
    });
    props.onPromoteSession(id);
    onSessionChange(id);
    return id;
  };

  const deliver = async (
    target: string,
    outgoing: Outgoing,
    hasWindowShare = false,
  ) => {
    const reply = await source.send({
      session: target,
      id: outgoing.id,
      key: outgoing.key,
      content: outgoing.content,
      delivery: outgoing.delivery,
      ...(outgoing.ui_action === undefined
        ? {}
        : { ui_action: outgoing.ui_action }),
      // 새 session은 아직 아는 메시지가 없다.
      seen:
        target === session
          ? seenOf(
              thread === null ? null : messages,
              thread?.queued ?? [],
              sentId,
            )
          : null,
    });
    const next = afterReply(
      outgoing,
      reply.ok ? { ok: true } : { ok: false, code: reply.code },
    );
    if (next.phase === "accepted") {
      drafts.accepted(target, next);
      setProblem((was) => (was === "changed-elsewhere" ? null : was));
    } else if (next.phase === "changed_elsewhere") {
      if (hasWindowShare && source.nativeWindows !== undefined) {
        void windowShareCtl.unshare(source.nativeWindows, target);
      }
      // 쓴 글은 입력칸에 그대로 있다. 보낸 말 줄만 치우고 대화를 다시 읽는다.
      drafts.save(target, { outgoing: null });
      setProblem("changed-elsewhere");
      void data.reload();
    } else {
      if (hasWindowShare && source.nativeWindows !== undefined) {
        void windowShareCtl.unshare(source.nativeWindows, target);
      }
      drafts.save(target, { outgoing: next });
    }
  };

  const dispatch = async (
    content: ContentBlock[],
    target: string,
    delivery: Delivery,
    uiAction?: Outgoing["ui_action"],
    explicitId?: string,
    hasWindowShare = false,
  ) => {
    const id = explicitId ?? newId("msg", now());
    // 일하는 중에 보낸 말은 설정(`shell.chat.running_send`)과 단축키에 따라 `next_turn` 또는 `steer`로 간다.
    const outgoing = startSend({
      id,
      key: `session-messages-send-${id}`,
      content,
      delivery,
      ...(uiAction === undefined ? {} : { ui_action: uiAction }),
      queued: delivery === "next_turn" && active !== null,
    });
    drafts.save(target, { outgoing });
    await deliver(target, outgoing, hasWindowShare);
  };

  // 저절로 보낼 첫 말. 글을 입력칸에 넣고, 다음 그리기에서 그 글이 draft에 있으면 보낸다(send가 draft를 읽는다).
  const autoSend = session === null ? props.autoSend : undefined;
  const [autoStage, setAutoStage] = useState<"idle" | "filled" | "sent">(
    "idle",
  );
  useEffect(() => {
    if (autoSend === undefined || agent === null || autoStage !== "idle") {
      return;
    }
    drafts.save(key, {
      text: autoSend,
      selection: [autoSend.length, autoSend.length],
      mentions: [],
    });
    setAutoStage("filled");
  }, [autoSend, agent, autoStage, key]);
  useEffect(() => {
    if (autoStage !== "filled" || draft.text !== autoSend) return;
    setAutoStage("sent");
    props.onAutoSent?.();
    void send();
  }, [autoStage, draft.text, autoSend]);

  // 글 block(언급 범위 포함) 뒤에 올린 그림 block, 그 뒤에 내용 첨부(resource) block을 싣는다.
  // 그림 하나라도 못 올리면 보내지 않고 글과 첨부는 그대로 남는다.
  const send = async (delivery: Delivery = "next_turn") => {
    if (readOnly || locked || windowShareCtl.snapshot().sending) return;
    const { attachments } = draft;
    if (draft.text.trim() === "" && attachments.length === 0) return;
    const initialBlocks = blocksOfDraft(draft.text, draft.mentions);
    if (!fitsMessage(initialBlocks)) return;

    const prepareContent = async (
      target: string,
    ): Promise<ContentBlock[] | null> => {
      const saved = drafts.draft(target);
      const base = blocksOfDraft(saved.text, saved.mentions);
      const imageBlocks: ContentBlock[] = [];
      for (const item of attachments) {
        const uploaded = await source.uploadImage(item.image);
        if (!uploaded.ok) {
          setProblem("attach-failed");
          return null;
        }
        imageBlocks.push(uploaded.value.block);
      }
      const textPart = base.filter((block) => block.type === "text");
      const resourceParts = base.filter((block) => block.type !== "text");
      const content: ContentBlock[] = [
        ...textPart,
        ...imageBlocks,
        ...resourceParts,
      ];
      return fitsMessage(content) ? content : null;
    };

    if (
      windowShareCtl.snapshot().staged !== null &&
      source.nativeWindows !== undefined
    ) {
      const outcome = await windowShareCtl.sendWithStagedWindow({
        api: source.nativeWindows,
        ensureSession,
        prepareContent,
        createMessageId: () => newId("msg", now()),
        dispatch: async (content, target, msgId) => {
          setProblem((was) => (was === "share-window-failed" ? null : was));
          await dispatch(content, target, "next_turn", undefined, msgId, true);
        },
      });
      if (outcome.kind === "share_failed") {
        setProblem("share-window-failed");
      }
      return;
    }

    const target = await ensureSession();
    if (target === null) return;
    const content = await prepareContent(target);
    if (content === null) return;
    await dispatch(content, target, delivery);
  };

  // surface의 단추. 입력칸의 글과 첨부는 건드리지 않고 같은 보내기 길로 간다. 글은 `actionLine`이 만든 한 줄(label)이다.
  const actSurface = (action: SurfaceAction) => {
    if (session === null || readOnly || composerLocked(draft.outgoing)) return;
    const { label, ...uiAction } = action;
    void dispatch(textBlocks(label), session, "next_turn", uiAction);
  };

  // composer의 shell mode(`!`). 명령은 모델 메시지가 아니라 `run_shell`로 간다.
  const runShell = async (command: string) => {
    if (readOnly || composerLocked(draft.outgoing)) return;
    const text = draft.text;
    const target = await ensureSession();
    if (target === null) return;
    const id = actKey("shl");
    drafts.save(target, { text: "", selection: [0, 0], mentions: [] });
    setShells((list) => [...list, { id, session: target, command }]);
    const result = await source.act(target, {
      type: "run_shell",
      key: id,
      command,
    });
    setShells((list) => list.filter((item) => item.id !== id));
    if (result.ok) {
      setProblem(null);
      return;
    }
    // 못 돌렸으면 친 글을 돌려준다.
    setProblem("action-failed");
    if (drafts.draft(target).text === "") {
      drafts.save(target, {
        text,
        selection: [text.length, text.length],
        mentions: [],
      });
    }
  };

  // 결과를 모르는 말은 다시 보내기 전에 기록에서 먼저 찾는다.
  const check = async () => {
    const outgoing = draft.outgoing;
    if (session === null || outgoing === null) return;
    const read = await source.acp(session);
    if (!read.ok) return;
    const view = layoutOf(read.value);
    const found =
      messagesOf(view).some((item) => item.id === outgoing.id) ||
      view.queued.some((item) => item.id === outgoing.id);
    const next = afterCheck(outgoing, found);
    if (next.phase === "accepted") drafts.accepted(session, next);
    else drafts.save(session, { outgoing: next });
    void data.reload();
  };

  const sendAgain = async () => {
    if (session === null || draft.outgoing === null) return;
    const next = resend(draft.outgoing);
    if (next === draft.outgoing) return;
    drafts.save(session, { outgoing: next });
    await deliver(session, next);
  };

  const stop = async () => {
    if (active === null) return;
    const stopped = await source.stop(active.id, newId("stop", now()));
    setProblem(stopped.ok ? null : "stop-failed");
  };

  const fork = async (through: string | null) => {
    if (session === null) return;
    await perform(() =>
      forkAndOpen(source, session, through, host.openForked, now()),
    );
  };

  const startNew = () => {
    setLayer(null);
    onSessionChange(null);
  };

  const showPermissions = async () => {
    if (await loadPermissions()) setLayer({ kind: "permissions" });
  };

  const [usageRefreshing, setUsageRefreshing] = useState(false);
  const usageRefreshRef = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    baseline: unknown;
  }>({ timer: null, baseline: undefined });

  const stopUsageRefresh = useCallback(() => {
    if (usageRefreshRef.current.timer !== null) {
      clearTimeout(usageRefreshRef.current.timer);
      usageRefreshRef.current.timer = null;
    }
    setUsageRefreshing(false);
  }, []);

  // `refresh_usage` 뒤 새 usage가 도착하거나 panel이 닫히면 대기 표시를 푼다.
  useEffect(() => {
    if (!usageRefreshing) return;
    if (
      layer?.kind !== "status" ||
      meta?.usage !== usageRefreshRef.current.baseline ||
      (meta?.usage?.limits.length ?? 0) > 0
    ) {
      stopUsageRefresh();
    }
  }, [usageRefreshing, layer, meta?.usage, stopUsageRefresh]);

  useEffect(() => () => stopUsageRefresh(), [stopUsageRefresh]);

  const showStatus = (view: StatusPanelKind = "status") => {
    if (session === null || !caps.usage) return fail();
    if (view === "status" && status === null && harness === null) return fail();
    setLayer({ kind: "status", view });
    if (harness !== null) {
      stopUsageRefresh();
      if (view !== "context" && (meta?.usage?.limits.length ?? 0) === 0) {
        usageRefreshRef.current.baseline = meta?.usage;
        setUsageRefreshing(true);
        usageRefreshRef.current.timer = setTimeout(
          stopUsageRefresh,
          USAGE_REFRESH_SETTLE_MS,
        );
      }
      void source.act(session, {
        type: "refresh_usage",
        key: actKey("usage"),
      });
    }
  };

  // 화면 동작은 `slashScreenOf`가 고른다. model·effort·mode는 composer가 먼저 열어 보았다.
  const runSlash = (command: SlashEntryView, argument: string) => {
    const clear = () =>
      drafts.save(key, { text: "", selection: [0, 0], mentions: [] });
    const branch = sideChatKind(command);
    if (
      branch !== null &&
      meta?.capabilities.side_chat === true &&
      host.sideChat
    ) {
      if (branch === "side" && !host.sideChat.canSplit()) {
        setProblem("side-chat-no-room");
        return;
      }
      if (sideChatOpening.current) return;
      sideChatOpening.current = true;
      const submitted = draft.text;
      void host.sideChat.open(branch, argument).then(
        (opened) => {
          sideChatOpening.current = false;
          if (!opened) return fail();
          if (drafts.draft(key).text === submitted) clear();
        },
        () => {
          sideChatOpening.current = false;
          fail();
        },
      );
      return;
    }
    const opens = slashScreenOf(command, argument);
    if (opens !== null) {
      const screen: Record<AcpCommandOpens, () => void> = {
        // 새 이름을 쓸 때까지 기다린다.
        rename: () => {
          if (argument === "") {
            const text = `/${command.name} `;
            drafts.save(key, {
              text,
              selection: [text.length, text.length],
              mentions: [],
            });
            return;
          }
          clear();
          if (session !== null) {
            void act(session, {
              type: "rename",
              key: actKey("rename"),
              title: argument,
            }).then(() => refresh());
          }
        },
        new: () => {
          clear();
          startNew();
        },
        archive: () => {
          clear();
          if (session !== null) void archive(session);
        },
        compact: () => {
          clear();
          if (session !== null) {
            void act(session, {
              type: "compact",
              key: actKey("compact"),
            }).then(() => data.reload());
          }
        },
        fork: () => {
          clear();
          void fork(null);
        },
        permissions: () => {
          clear();
          void showPermissions();
        },
        status: () => {
          clear();
          showStatus("status");
        },
        usage: () => {
          clear();
          showStatus("usage");
        },
        context: () => {
          clear();
          showStatus("context");
        },
        mcp: () => {
          clear();
          host.openAgentSettings?.("mcp");
        },
        skills: () => {
          clear();
          host.openAgentSettings?.("skills");
        },
        rewind: () => {
          clear();
          const last = messages.findLast(
            (item) => item.actor === "user" && item.delivery === "next_turn",
          );
          if (last === undefined) fail();
          else setLayer({ kind: "rewind", message: last.id });
        },
        // composer가 열었거나 열 menu가 없는 경우다.
        model: clear,
        effort: clear,
        mode: clear,
        subagents: () => {
          clear();
          setDock("running");
        },
        tasks: () => {
          clear();
          setDock("running");
        },
        // 인자가 있으면 목표를 정한다. 없고 목표가 있으면 Goal card를 펼친다. 목표가 없으면 새 목표를 기다린다.
        goal: () => {
          if (argument !== "") {
            clear();
            setGoal(argument, false);
          } else if (meta?.goal == null) {
            const text = `/${command.name} `;
            drafts.save(key, {
              text,
              selection: [text.length, text.length],
              mentions: [],
            });
          } else {
            clear();
            setDock("goal");
          }
        },
        // harness 머리의 session menu. 목록은 열 때 다시 읽는다.
        resume: () => {
          clear();
          void refresh();
          setMenuOpen(true);
        },
      };
      return screen[opens]();
    }
    // CLI와 skill 명령은 사람이 보낸 말로 접수되므로 session이 있어야 한다.
    clear();
    void (async () => {
      const target = await ensureSession();
      if (target !== null) {
        await act(target, {
          type: "run_command",
          key: actKey("cmd"),
          name: command.name,
          argument,
        });
      }
    })();
  };

  // agent command가 이 화면에서 하는 일. focus가 이 화면에 있을 때만 창이 부른다. `when`은 키를 삼키기 전에 보므로 싸게 둔다.
  const selectedText = () =>
    (keys.current?.selected() ?? false) ||
    (window.getSelection()?.toString() ?? "") !== "";
  const typing = () => keys.current?.focused() === true && draft.text !== "";
  const hasDraft = draft.text.trim().length > 0 || draft.attachments.length > 0;
  const inQueuedEditor = () =>
    document.activeElement instanceof Element &&
    document.activeElement.closest("[data-queued-editor]") !== null;
  const lastUser = messages.findLast(
    (item) => item.actor === "user" && item.delivery === "next_turn",
  );
  const queued = thread?.queued ?? [];

  // 도는 중 Cmd/Ctrl(반대쪽 전달 미리 보기)과 Cmd/Ctrl+Shift(첫 대기 메시지 바로 steer 미리 보기) 키 눌림을 따라간다.
  const [mods, setMods] = useState({ mod: false, shift: false });
  const trackMods =
    active !== null && caps.steer && !offline && !readOnly && layer === null;
  useEffect(() => {
    if (!trackMods) {
      setMods((was) =>
        was.mod || was.shift ? { mod: false, shift: false } : was,
      );
      return;
    }
    const read = (event: KeyboardEvent) => {
      const mod =
        !event.altKey && (platform === "mac" ? event.metaKey : event.ctrlKey);
      const shift = event.shiftKey;
      setMods((was) =>
        was.mod === mod && was.shift === shift ? was : { mod, shift },
      );
    };
    const clear = () =>
      setMods((was) =>
        was.mod || was.shift ? { mod: false, shift: false } : was,
      );
    window.addEventListener("keydown", read, true);
    window.addEventListener("keyup", read, true);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    return () => {
      window.removeEventListener("keydown", read, true);
      window.removeEventListener("keyup", read, true);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
    };
  }, [trackMods, platform]);
  const nextCycleMode = (): string | null => {
    if (meta === null || meta.modes.length < 2) return null;
    const at = meta.modes.findIndex((mode) => mode.id === meta.mode);
    return meta.modes[(at + 1) % meta.modes.length]?.id ?? null;
  };

  const modeReady =
    session !== null &&
    !readOnly &&
    caps.mode &&
    source.fixedMode !== true &&
    meta !== null &&
    meta.modes.length >= 2;
  routes.current = {
    "agent.send": {
      run: () =>
        keys.current?.send(
          active !== null
            ? runningSendDelivery(shellPrefs.chatRunningSend, caps.steer, false)
            : "next_turn",
        ),
      when: () => keys.current?.focused() === true,
    },
    "agent.newline": {
      run: () => keys.current?.newline(),
      when: () => keys.current?.focused() === true && !locked,
    },
    "agent.interrupt": {
      run: () => void stop(),
      when: () => active !== null && !selectedText(),
    },
    "agent.model-picker": {
      run: () => keys.current?.togglePicker(),
      when: () => keys.current?.canPicker === true,
    },
    "agent.find": { run: () => find.show(), when: () => true },
    // 층(rewind·자식 대화·권한)이 열려 있으면 그 안의 PageUp·PageDown이 제 일을 한다.
    "agent.scroll-page-up": {
      run: () => scroller.current?.scroll("page-up"),
      when: () => layer === null,
    },
    "agent.scroll-page-down": {
      run: () => scroller.current?.scroll("page-down"),
      when: () => layer === null,
    },
    "agent.scroll-top": {
      run: () => scroller.current?.scroll("top"),
      when: () => layer === null,
    },
    "agent.scroll-bottom": {
      run: () => scroller.current?.scroll("bottom"),
      when: () => layer === null,
    },
    "agent.cycle-mode": {
      run: () => {
        if (session === null || meta === null) return;
        const next = nextCycleMode();
        if (next === null) return;
        void act(session, {
          type: "set_mode",
          key: actKey("mode"),
          mode: next,
        });
      },
      when: () =>
        modeReady &&
        nextCycleMode() !== null &&
        keys.current?.menuOpen === false,
    },
    // 도는 turn 중 composer의 현재 글·첨부를 기본 설정의 반대 방식(Queue ↔ Steer)으로 보낸다.
    "agent.send-now": {
      run: () =>
        keys.current?.send(
          runningSendDelivery(shellPrefs.chatRunningSend, caps.steer, true),
        ),
      when: () =>
        caps.steer &&
        !offline &&
        !locked &&
        active !== null &&
        hasDraft &&
        layer === null &&
        keys.current?.menuOpen === false &&
        !inQueuedEditor(),
    },
    // 다음 turn 줄의 첫 글을 composer 초안을 건드리지 않고 도는 turn에 바로 steer한다.
    "agent.steer-queued": {
      run: () => {
        const first = queued[0];
        if (first === undefined) return;
        void perform(async () => {
          const result = await source.sendQueuedNow(first.id);
          if (result.ok) await data.reload();
          return result;
        });
      },
      when: () =>
        caps.steer &&
        !offline &&
        active !== null &&
        queued.length > 0 &&
        layer === null &&
        !inQueuedEditor(),
    },
    "agent.queue": {
      run: () => keys.current?.send("next_turn"),
      when: () =>
        active !== null &&
        keys.current?.focused() === true &&
        hasDraft &&
        !locked,
    },
    "agent.rewind": {
      run: () => {
        if (lastUser !== undefined) {
          setLayer({ kind: "rewind", message: lastUser.id });
        }
      },
      when: () =>
        active === null &&
        lastUser !== undefined &&
        caps.rewind &&
        !readOnly &&
        session !== null,
    },
    "agent.clear-input": {
      run: () => keys.current?.clear(),
      when: () => typing() && !locked && !selectedText(),
    },
    "agent.history-previous": {
      run: () => keys.current?.historyPrevious(),
      when: () => keys.current?.canHistoryPrevious() === true,
    },
    "agent.history-next": {
      run: () => keys.current?.historyNext(),
      when: () => keys.current?.canHistoryNext() === true,
    },
    // 항상 듣는다: 이 화면의 context 안에서 Ctrl+R이 window 새로고침으로 새지 않게 한다. history가 없으면 검색 상자가
    // "없음"만 보인다.
    "agent.history-search": {
      run: () => keys.current?.openHistorySearch(),
      when: () => true,
    },
    // 도는 root tool을 background로 보낸다. adapter가 tool을 고르므로 화면은 도는 tool이 있는지만 본다.
    "agent.background": {
      run: () => {
        if (session === null) return;
        void act(session, {
          type: "background_tool",
          key: actKey("background"),
        });
      },
      when: () =>
        caps.background &&
        active !== null &&
        flatEntries(thread?.entries ?? []).some(
          (one) =>
            (one.kind === "tools" &&
              one.calls.some((call) => call.state === "running")) ||
            (one.kind === "subagent" && one.state === "running"),
        ),
    },
    "agent.toggle-details": {
      run: () => setDetails((on) => !on),
      when: () =>
        flatEntries(thread?.entries ?? []).some((one) => one.kind === "tools"),
    },
  };

  // surface 줄이 쥐는 값. 글 조각마다 바뀌지 않게 쥐고, 함수는 늘 같은 것이 최신을 부른다.
  const surfaceAct = useLatest(actSurface);
  const openUrl = useLatest((url: string) => host.openBrowser?.(url));
  // plugin이 받는 session 값. 대화 줄이 memo라 값으로 한 번만 만든다.
  const slotHarness = props.harness ?? harness;
  const slotWorkspace = host.workspace ?? null;
  const slotSession = useMemo(
    () =>
      slotSessionOf({
        session,
        harness: slotHarness,
        workspace: slotWorkspace,
        machine: scopeMachine,
      }),
    [
      session,
      slotHarness,
      slotWorkspace?.kind,
      slotWorkspace?.id,
      scopeMachine,
    ],
  );
  const slots = useMemo(
    () => ({ session: slotSession, openUrl }),
    [slotSession, openUrl],
  );
  const pluginSessionScope = useMemo(
    () => pluginSessionScopeOf(slotSession, slotTitle),
    [slotSession, slotTitle],
  );
  // 권한·자식 대화 층은 대화 칸을 덮는다. status와 rewind는 덮지 않는다.
  const covered = layer?.kind === "child" || layer?.kind === "permissions";
  const gutter = useConversationGutterCard(
    agent == null ? null : slotSession,
    stage,
    covered,
  );
  // 누른 단추의 판은 그 말이 대화에 오기 전에도 잠근다. 못 보냈으면 풀린다.
  const outgoingAction = draft.outgoing?.ui_action;
  const answering =
    draft.outgoing?.phase !== "not_sent" ? outgoingAction : undefined;
  const surfaceRows = useMemo<SurfaceRows>(
    () => ({
      surfaces: thread?.surfaces ?? NO_SURFACES,
      act: surfaceAct,
      imageUrl,
      openUrl,
      now,
      readOnly,
      pending: new Set(
        answering === undefined
          ? []
          : [`${answering.surface}:${answering.revision}`],
      ),
    }),
    [thread?.surfaces, surfaceAct, imageUrl, openUrl, now, readOnly, answering],
  );

  // 대화 줄은 memo다. 글을 칠 때마다 새로 만들어지는 함수를 넘기면 그 memo가 깨지므로 늘 같은 함수가 최신 것을 부른다.
  const threadHandlers = {
    onScroll: useLatest((position: ThreadPosition | null) =>
      drafts.save(key, { scroll: position }),
    ),
    onRewind: useLatest((message: string) =>
      setLayer(
        layer?.kind === "rewind" && layer.message === message
          ? null
          : { kind: "rewind", message },
      ),
    ),
    onFork: useLatest((message: string) => void fork(message)),
    onOpenChild: useLatest(openChild),
    onStopShell: useLatest(stopShell),
    onCheck: useLatest(() => void check()),
    onResend: useLatest(() => void sendAgain()),
    onOpenRef: useLatest((ref: EvidenceRef) => {
      if (ref.kind === "file") host.openFile?.(ref.target);
    }),
    onRecoverDenial: useLatest((action: RecoveryAction) =>
      recoverDenial(action),
    ),
  };

  if (agent === undefined) {
    return (
      <section className={styles.view} data-agent-view="">
        {data.failed ? (
          <div className={styles.failed} data-load-failed="">
            <p>{t("conversation.error.load-failed")}</p>
            <IconButton
              icon={actionIcons.retry}
              label={t("common.button.retry")}
              variant="secondary"
              size="sm"
              onClick={() => void refresh()}
            />
          </div>
        ) : (
          <div className={styles.empty} data-thread-loading="">
            <Shimmer>{t("conversation.loading.history")}</Shimmer>
          </div>
        )}
      </section>
    );
  }
  if (agent === null) {
    return (
      <section className={styles.view} data-agent-view="">
        <p className={styles.noAgent} data-no-agent="">
          {t("conversation.empty.no-agent")}
        </p>
      </section>
    );
  }

  // 방금 만든 session이 목록에 오기 전에는 제목 없는 줄로 둔다. 아직 만들지 않은 새 session은 줄이 없다.
  const shown: SessionEntry | null =
    session === null
      ? null
      : (entry ?? {
          id: session,
          title: null,
          status: "idle",
          activeAt: new Date(now()).toISOString(),
          archived: false,
        });
  const empty = messages.length === 0 && draft.outgoing === null;
  const emptyThread =
    session !== null && thread === null
      ? data.failed || data.gone
        ? "unavailable"
        : "loading"
      : props.harness === undefined && !readOnly && isLophn(agent.agent)
        ? (agent.workspace?.kind ?? "home")
        : undefined;
  // 보낸 말을 받기 전부터 turn이 끝날 때까지 일하는 중이다. 사람이 답할 것(허락·질문)을 기다리는 동안은
  // 카드가 답을 받지만, 대화 끝 줄은 그 사실을 말해야 멈춘 것처럼 보이지 않는다.
  const sending =
    opening ||
    draft.outgoing?.phase === "sending" ||
    draft.outgoing?.phase === "accepted";
  const waiting: "approval" | "answer" | undefined =
    active?.phase === "waiting"
      ? thread?.pending.approval !== null
        ? "approval"
        : "answer"
      : undefined;
  const working =
    active?.phase === "working" ||
    (active === null && sending) ||
    waiting !== undefined
      ? {
          clock: clockOf(active),
          ...(waiting === undefined ? {} : { waiting }),
        }
      : null;
  const hint =
    empty && props.hint !== undefined
      ? props.hint
      : t(
          caps.sessions
            ? "conversation.placeholder.ask"
            : "conversation.placeholder.message",
          { agent: agent.name },
        );
  const approval = thread?.pending.approval ?? null;
  const asked = thread?.pending.questions ?? null;
  const questionOpen =
    asked !== null && asked.questions !== null && session !== null;
  const questionCollapsed =
    questionOpen && collapsedQuestionGroup === asked.group;
  const questionExpanded = questionOpen && !questionCollapsed;
  const runningSubagents = subagentsOf(thread?.entries ?? []).filter(
    (entry) => entry.state === "running",
  );
  const runningTasks = (thread?.tasks ?? []).filter(
    (task) => task.state === "running",
  );
  // 자식 대화 층. 자식 상태를 아직 모르면 빈 대화로 연다.
  const childId = layer?.kind === "child" ? (layer.path.at(-1) ?? null) : null;
  const childThread =
    childId === null
      ? null
      : layoutOf(
          thread?.children[childId] ?? EMPTY_ACP_CHILD_STATE,
          childCache.current,
        );
  const childInfo =
    thread === null || childId === null
      ? null
      : subagentOfChild(thread, childId);
  // 자식 대화를 읽는 동안 머리 ←/→는 그 보기의 기록이다. 방금 ←로 나왔다면 →로 다시 들어갈 수 있다.
  const harnessMenu =
    caps.resume && !caps.sessions && meta?.side_chat === undefined;
  const accepted = (call: Promise<SourceResult<unknown>>) =>
    call.then((result) => result.ok);
  // 이미 다른 기기나 CLI 쪽에서 닫힌 승인(conflict)이면 오류를 띄우지 않고 snapshot을 다시 읽어 낡은 카드를 치운다.
  const decideApproval = async (
    requestId: string,
    choice: Parameters<typeof decideChoiceOf>[0],
    reason?: string,
  ): Promise<boolean> => {
    if (session === null) return false;
    const result = await source.act(session, {
      type: "decide",
      request: requestId,
      choice: decideChoiceOf(choice, reason),
    });
    if (result.ok) {
      setProblem(null);
      return true;
    }
    if (result.code === "conflict") {
      setProblem(null);
      void data.reload();
      return true;
    }
    setProblem("action-failed");
    return false;
  };

  const view = (
    // 입력칸 밖(대화 글)을 누르면 focus가 body로 빠져 key context와 이 화면의 command(Escape의 멈추기 등)가 사라진다.
    // 화면 자신이 focus를 받게 한다(tab 순서에는 넣지 않는다).
    <section
      className={styles.view}
      data-agent-view=""
      data-key-context={
        props.harness === undefined ? "agentView" : `agentView:${props.harness}`
      }
      tabIndex={-1}
      onFocus={claimFocus}
    >
      <ConversationBackground
        agent={agent}
        harness={slotHarness}
        session={slotSession}
        workspace={slotWorkspace}
        machine={scopeMachine}
      />
      <div className={styles.foreground}>
        <AgentHeader
          agent={agent}
          session={shown}
          sessions={data.sessions}
          now={new Date(now())}
          source={source}
          onArchive={(id) => void archive(id)}
          host={{
            switchSession: onSessionChange,
            newSession: startNew,
            openForked: host.openForked,
            openMatch: props.openMatch,
          }}
          onChanged={() => void refresh()}
          trailing={
            <>
              {gutter.trigger}
              {props.trailing}
            </>
          }
          capabilities={caps}
          title={displayTitle}
          child={childId === null ? null : { info: childInfo, now }}
          nav={
            childId === null && forwardStack.length === 0
              ? null
              : {
                  canBack: childId !== null,
                  canForward: forwardStack.length > 0,
                  onBack: childBack,
                  onForward: childForward,
                }
          }
          resume={
            harnessMenu
              ? {
                  current:
                    meta?.cli_session == null
                      ? null
                      : { id: meta.cli_session, title: displayTitle },
                  open: menuOpen,
                  onOpenChange: (next) => {
                    setMenuOpen(next);
                    if (next) void refresh();
                  },
                  busy: switching,
                  onSwitch: (cli) => void openCliSession(cli),
                  onNew:
                    newCliSession === null ? null : () => void newCliSession(),
                }
              : null
          }
          extraMenu={props.extraMenu}
        />
        {offline || data.failed ? (
          <p className={styles.stale} data-stale="">
            <StatusMark
              tone="warning"
              label={
                data.checkedAt === null
                  ? t("conversation.notice.stale-never")
                  : t("conversation.notice.stale", {
                      age: formatRelativeTime(
                        new Date(data.checkedAt),
                        new Date(now()),
                      ),
                    })
              }
            />
          </p>
        ) : null}
        {problem === null ? null : (
          <p className={styles.problem} data-problem={problem}>
            {t(PROBLEM_TEXT[problem])}
          </p>
        )}
        <div className={styles.stage} ref={stage}>
          {/* 층이 대화를 덮으면 숨기고 inert로 focus·누름을 막는다. unmount하지 않아 scroll·찾기·펼친 것이 그대로다. */}
          <div
            className={styles.transcript}
            data-covered={covered || undefined}
            inert={covered}
          >
            {find.open ? (
              <ConversationFindBar
                query={find.query}
                onQuery={find.setQuery}
                current={find.current}
                total={find.total}
                onNext={() => find.step(1)}
                onPrevious={() => find.step(-1)}
                onClose={find.close}
              />
            ) : null}
            <RunCodeProvider value={host.runCommand ?? null}>
              <FillShellProvider value={fillShell}>
                <ThreadIndexContext.Provider value={threadIndex}>
                  <SurfaceRowsProvider value={surfaceRows}>
                    <HarnessWidgetSessionProvider value={session}>
                      <AgentThread
                        key={key}
                        agent={agent}
                        entries={thread?.entries ?? NO_ENTRIES}
                        empty={emptyThread}
                        detail={shellPrefs.chatDetail}
                        live={thread?.live ?? null}
                        outgoing={draft.outgoing}
                        scroll={scroller}
                        pendingShell={shells.filter(
                          (item) => item.session === session,
                        )}
                        working={working}
                        now={now}
                        imageUrl={imageUrl}
                        readOnly={readOnly}
                        can={{
                          rewind: caps.rewind,
                          fork: caps.fork,
                          retry: caps.retry,
                        }}
                        source={source}
                        providerKey={providerKey}
                        initialScroll={draft.scroll}
                        renderAll={find.open}
                        rewindOpen={
                          layer?.kind === "rewind" ? layer.message : null
                        }
                        {...threadHandlers}
                        onStopShell={
                          caps.shell && !caps.sessions
                            ? threadHandlers.onStopShell
                            : undefined
                        }
                        onOpenFile={host.openFile}
                        onOpenSession={host.openSession}
                        memberOpened={memberOpened}
                        artifacts={host.artifacts}
                      />
                    </HarnessWidgetSessionProvider>
                  </SurfaceRowsProvider>
                </ThreadIndexContext.Provider>
              </FillShellProvider>
            </RunCodeProvider>
            {gutter.card}
          </div>
          {layer === null ||
          layer.kind === "status" ||
          layer.kind === "rewind" ? null : (
            <div
              className={styles.layer}
              data-panel-layer={layer.kind}
              data-key-context="modal"
            >
              {layer.kind === "child" &&
              thread !== null &&
              childId !== null &&
              childThread !== null ? (
                <ChildView
                  info={childInfo}
                  canSteer={caps.steer_child}
                  canStop={caps.stop_child}
                  onSteer={(text) => steerChild(childId, text)}
                  onStop={() => stopChild(childId)}
                >
                  <AgentThread
                    key={childId}
                    agent={agent}
                    entries={childThread.entries}
                    detail={shellPrefs.chatDetail}
                    live={childThread.live}
                    outgoing={null}
                    working={
                      childThread.turn !== null &&
                      childThread.turn.phase !== "ended"
                        ? { clock: clockOf(childThread.turn) }
                        : null
                    }
                    now={now}
                    imageUrl={imageUrl}
                    readOnly
                    can={{ rewind: false, fork: false, retry: false }}
                    source={source}
                    initialScroll={null}
                    onScroll={() => undefined}
                    rewindOpen={null}
                    onRewind={() => undefined}
                    onFork={() => undefined}
                    onOpenChild={openChild}
                    onCheck={() => undefined}
                    onResend={() => undefined}
                    onOpenFile={host.openFile}
                    onOpenRef={(ref: EvidenceRef) => {
                      if (ref.kind === "file") host.openFile?.(ref.target);
                    }}
                    onOpenSession={host.openSession}
                    artifacts={host.artifacts}
                  />
                </ChildView>
              ) : null}
              {layer.kind === "permissions" && permissions !== null ? (
                <PermissionsView
                  agent={agent.name}
                  permissions={permissions}
                  onClose={() => setLayer(null)}
                  onEdit={host.openPermissions}
                  onOpenRules={
                    host.openAgentSettings === undefined
                      ? undefined
                      : () => host.openAgentSettings?.("rules")
                  }
                  onChangeMode={modeReady ? changePermissionMode : undefined}
                  onRevokeGrant={
                    source.revokeSessionGrant === undefined
                      ? undefined
                      : revokeSessionGrant
                  }
                  onTrustLocalTool={
                    source.trustLocalTool === undefined
                      ? undefined
                      : trustLocalTool
                  }
                  onUntrustLocalTool={
                    source.untrustLocalTool === undefined
                      ? undefined
                      : untrustLocalTool
                  }
                  onRecoverDenial={recoverDenial}
                />
              ) : null}
            </div>
          )}
          {/* rewind는 대화를 덮지 않는 modal dialog다. 뒤의 대화가 보인다. */}
          {layer?.kind === "rewind" && session !== null ? (
            <RewindPanel
              source={source}
              withFiles={caps.rewind_files}
              rewind={(choice: RewindChoice) =>
                act(session, {
                  type: "rewind",
                  key: actKey("rewind"),
                  message: layer.message,
                  files: choice.files,
                  apps: [...choice.apps],
                })
              }
              session={session}
              message={layer.message}
              excerpt={excerptOf(
                messages.find((item) => item.id === layer.message)?.parts,
              )}
              onClose={() => setLayer(null)}
              onRewound={() => rewound(layer.message)}
            />
          ) : null}
        </div>
        <div className={styles.bottom}>
          {approval === null || session === null ? null : approval.subject
              .kind === "plan" ? (
            <PlanCard
              key={approval.id}
              agent={agent.name}
              id={approval.id}
              subject={approval.subject}
              artifacts={host.artifacts}
              onDecide={(choice, reason) =>
                decideApproval(approval.id, choice, reason)
              }
            />
          ) : (
            <ApprovalCard
              key={approval.id}
              agent={agent.name}
              request={approval}
              focusOnMount={draft.text === "" && draft.attachments.length === 0}
              onDecide={(choice, reason) =>
                decideApproval(approval.id, choice, reason)
              }
            />
          )}
          {asked !== null &&
          asked.questions === null &&
          session !== null &&
          source.readInputRequest !== undefined ? (
            // 질문 내용이 없는 대기 항목이다. agent의 입력 요청이면 card가 읽어 보이고, 아니면 아무것도 그리지 않는다.
            <InputRequestCard
              key={asked.group}
              agent={agent.name}
              session={session}
              toolCall={asked.toolCall}
              source={source}
              onEnter={(machine) =>
                openInputRequestWindow(
                  { session, tool_call: asked.toolCall },
                  machine,
                )
              }
            />
          ) : null}
          {asked === null ||
          asked.questions === null ||
          session === null ? null : (
            <QuestionCard
              key={asked.group}
              agent={agent.name}
              questions={asked.questions}
              focusOnMount={draft.text === "" && draft.attachments.length === 0}
              collapsed={questionCollapsed}
              onCollapsedChange={(next) =>
                setCollapsedQuestionGroup(next ? asked.group : null)
              }
              onSubmit={(answers) =>
                accepted(
                  source.answerQuestions({
                    session,
                    toolCall: asked.toolCall,
                    answers,
                  }),
                )
              }
              onCancel={() =>
                accepted(
                  source.answerQuestions({
                    session,
                    toolCall: asked.toolCall,
                    answers: cancelledAnswersOf(asked.questions!),
                  }),
                )
              }
            />
          )}
          <ComposerDock
            open={dock}
            onOpenChange={setDock}
            goal={meta?.goal ?? null}
            canSetGoal={caps.goal}
            onSetGoal={({ objective, paused }) => setGoal(objective, paused)}
            plan={thread?.plan ?? null}
            subagents={runningSubagents}
            tasks={runningTasks}
            canStopChild={caps.stop_child}
            canStopTask={caps.tasks}
            onOpenChild={openChild}
            onStopChild={stopChild}
            onStopTask={stopTask}
            now={now}
            waits={sessionWaits.waits}
            onCancelWait={sessionWaits.cancel}
            queue={{
              items: thread?.queued ?? [],
              pending: waitsInQueue(draft.outgoing)
                ? {
                    id: draft.outgoing!.id,
                    summary: blocksSummary(draft.outgoing!.content),
                  }
                : null,
              disabled: offline,
              canSteer: caps.steer,
              canEdit: caps.queue_edit,
              highlightFirst:
                trackMods && mods.mod && mods.shift && queued.length > 0,
              steerShortcut: keyLabel("agent.steer-queued"),
              held: thread?.held ?? false,
              onResume: () =>
                void perform(async () => {
                  if (session === null) return { ok: true, value: undefined };
                  const result = await source.resume(session);
                  if (result.ok) await data.reload();
                  return result;
                }),
              onSendNow: (id) =>
                void perform(async () => {
                  const result = await source.sendQueuedNow(id);
                  // 옮기는 event를 놓쳐도 줄이 남지 않게 기록을 다시 읽는다.
                  if (result.ok) await data.reload();
                  return result;
                }),
              onRemove: (id) =>
                void perform(async () => {
                  const result = await source.removeQueued(id);
                  if (result.ok) await data.reload();
                  return result;
                }),
              onEdit: (id, text, mentions) =>
                void perform(async () => {
                  const result = await source.editQueued(id, text, mentions);
                  if (result.ok) await data.reload();
                  return result;
                }),
              onMove: (id, direction) =>
                void perform(async () => {
                  const result = await source.moveQueued(id, direction);
                  if (result.ok) await data.reload();
                  return result;
                }),
            }}
          />
          {activeWindowShare !== null && session !== null ? (
            <ActiveWindowShareBanner
              share={activeWindowShare}
              busy={unsharingWindow}
              onUnshare={() => void unshareWindow()}
            />
          ) : null}
          <div className={styles.composerAnchor} hidden={questionExpanded}>
            {layer?.kind === "status" &&
            (status !== null || (session !== null && caps.usage)) ? (
              <div
                className={styles.statusOverlay}
                data-panel-layer="status"
                data-key-context="modal"
              >
                <StatusView
                  status={{
                    ...(status ?? {
                      session: meta?.cli_session ?? session!,
                      model: meta?.model ?? null,
                      usage: EMPTY_USAGE,
                    }),
                    ...(statusHarness === undefined
                      ? {}
                      : { harness: statusHarness }),
                  }}
                  now={now()}
                  kind={layer.view}
                  refreshing={usageRefreshing}
                  showEmptyLimits={harness !== null}
                  onClose={() => setLayer(null)}
                />
              </div>
            ) : null}
            <AgentComposer
              keys={keys}
              focusSignal={focusSignal}
              source={source}
              meta={withoutCommands(meta, host.openAgentSettings === undefined)}
              capabilities={caps}
              history={history}
              onChooseModel={async (model, options) => {
                if (session === null) {
                  setPendingModel({ model, options });
                  if (
                    pendingAccount !== null &&
                    model.split("/", 1)[0] !== pendingAccount.provider
                  ) {
                    setPendingAccount(null);
                  }
                  return true;
                }
                const result = await source.act(session, {
                  type: "set_model",
                  key: actKey("model"),
                  model,
                  options,
                });
                return result.ok;
              }}
              session={session}
              agentName={agent.name}
              draft={draft}
              pathOf={windowPathOf()}
              readImage={windowReadImage()}
              working={active !== null}
              runningSend={shellPrefs.chatRunningSend}
              modPreview={trackMods && mods.mod && !mods.shift}
              sendShortcut={keyLabel("agent.send")}
              alternateShortcut={keyLabel("agent.send-now")}
              locked={locked}
              tooLong={!fitsMessage(blocksOfDraft(draft.text, draft.mentions))}
              offline={offline}
              readOnly={readOnly}
              hint={hint}
              workspace={agent.workspace}
              machine={props.machine}
              mode={
                !modeReady || session === null || meta === null
                  ? undefined
                  : {
                      current: meta.mode,
                      choices: meta.modes,
                      onChange: (mode) =>
                        void act(session, {
                          type: "set_mode",
                          key: actKey("mode"),
                          mode,
                        }),
                    }
              }
              toggles={
                session === null ||
                readOnly ||
                !caps.toggles ||
                meta === null ||
                meta.toggles.length === 0
                  ? undefined
                  : {
                      items: meta.toggles,
                      onToggle: (id, on) =>
                        actHere((target) => ({
                          type: "set_toggle",
                          session: target,
                          key: actKey("toggle"),
                          id,
                          on,
                        })),
                    }
              }
              onUseRole={async (role) => {
                if (session === null) return false;
                const result = await source.act(session, {
                  type: "use_role",
                  key: actKey("role"),
                  role,
                });
                return result.ok;
              }}
              onDraft={(patch) => drafts.save(key, patch)}
              onSend={(delivery) => void send(delivery)}
              onShell={(command) => void runShell(command)}
              onStop={() => void stop()}
              onCommand={runSlash}
              localCommands={
                meta?.capabilities.side_chat === true &&
                host.sideChat !== undefined
                  ? sideChatCommands()
                  : undefined
              }
              onProblem={fail}
              windowShare={
                source.nativeWindows === undefined ||
                harness !== null ||
                readOnly
                  ? undefined
                  : {
                      source: source.nativeWindows,
                      staged: stagedWindow,
                      onStage: (win) => {
                        windowShareCtl.stage(win);
                        setProblem((was) =>
                          was === "share-window-failed" ? null : was,
                        );
                      },
                      onClear: () => windowShareCtl.stage(null),
                    }
              }
              account={
                source.accounts === undefined
                  ? undefined
                  : {
                      source: source.accounts,
                      pending: pendingAccount,
                      onPending: setPendingAccount,
                    }
              }
              usage={
                status === null ? null : (
                  <StatusFooter
                    status={status}
                    onOpen={() =>
                      layer?.kind === "status" && layer.view === "status"
                        ? setLayer(null)
                        : showStatus("status")
                    }
                  />
                )
              }
            />
          </div>
        </div>
      </div>
      {archiveConfirm === null ? null : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !archiving) setArchiveConfirm(null);
          }}
          title={t("conversation.title.archive-running")}
          actions={
            <>
              <Button
                disabled={archiving}
                onClick={() => setArchiveConfirm(null)}
              >
                {t("common.button.cancel")}
              </Button>
              <Button
                variant="danger"
                disabled={archiving}
                data-action="confirm-archive-running"
                onClick={() => void archive(archiveConfirm, true)}
              >
                {t("conversation.button.archive-stop-turn")}
              </Button>
            </>
          }
        >
          <p data-archive-running="">
            {t("conversation.body.archive-running")}
          </p>
        </Dialog>
      )}
    </section>
  );
  // 전체 펼치기 값은 tool 줄만 읽는다. 그 값이 바뀌어도 대화의 나머지는 다시 그리지 않는다.
  return (
    <DesktopPartsProvider value={host.desktop ?? null}>
      <ChatPathsProvider value={chatPaths}>
        <ToolDetailsContext.Provider value={details}>
          <ConversationSlotsProvider value={slots}>
            <PluginSessionScope.Provider value={pluginSessionScope}>
              {view}
            </PluginSessionScope.Provider>
          </ConversationSlotsProvider>
        </ToolDetailsContext.Provider>
      </ChatPathsProvider>
    </DesktopPartsProvider>
  );
}

/** 거부 범주를 통합 규칙 범주로 옮긴다. */
function ruleCategoryOf(
  category: RecoveryAction["category"],
): PermissionRuleCategory {
  switch (category) {
    case "file_read":
    case "file_write":
    case "file_outside":
    case "file_sensitive":
      return "file";
    case "app_tool":
    case "mcp_tool":
    case "local_tool":
    case "shell":
      return category;
    default:
      return "shell";
  }
}

/** 이 창에서 열 수 없는 명령을 `/` 창에 보이지 않는다. Settings › Agents로 가는 길이 없으면 `/skills`·`/mcp`다. */
function withoutCommands(
  meta: AcpSessionMeta | null,
  noSettings: boolean,
): AcpSessionMeta | null {
  if (meta === null || !noSettings) return meta;
  return {
    ...meta,
    commands: meta.commands.filter(
      (one) => !(one.opens === "mcp" || one.opens === "skills"),
    ),
  };
}

/** 부르는 순간의 최신 함수를 부르는, 늘 같은 함수. */
function useLatest<Args extends unknown[], Result>(
  fn: (...args: Args) => Result,
): (...args: Args) => Result {
  const latest = useRef(fn);
  latest.current = fn;
  return useCallback((...args: Args) => latest.current(...args), []);
}

const MODEL_CHANGES = ["models", "providers", "agents"] as const;

/** 새 session 화면의 session 기능. 첫 메시지 전이라 snapshot이 없어 source가 agent와 workspace로 읽는다. */
function useDraftMeta(
  source: AgentTabSource,
  enabled: boolean,
  credential?: string,
): AcpSessionMeta | null {
  const [meta, setMeta] = useState<AcpSessionMeta | null>(null);
  const sequence = useRef(0);
  const load = useCallback(() => {
    if (!enabled || source.draft === undefined) return;
    const token = (sequence.current += 1);
    void source.draft(credential).then((read) => {
      if (token === sequence.current && read.ok) setMeta(read.value);
    });
  }, [source, enabled, credential]);
  useEffect(() => {
    load();
    return () => {
      sequence.current += 1;
    };
  }, [load]);
  // Manage models나 Settings에서 모델·provider·agent 설정이 바뀌면 새 session의 model picker도 바로 다시 읽는다.
  useStateChanged(MODEL_CHANGES, load);
  return enabled ? meta : null;
}

function ConversationBackground({
  agent,
  harness,
  session,
  workspace,
  machine,
}: {
  agent: Pick<AgentFace, "agent" | "name">;
  harness: string | null;
  session: SlotSession | null;
  workspace: SlotSession["workspace"];
  machine: string | null;
}) {
  const backgrounds = useSlot("conversation.background");
  const picked = pickAgentOrHarnessRegistration(backgrounds, {
    agent: agent.agent,
    harness,
  });
  if (picked === undefined) return null;
  return (
    <div className={styles.background} data-conversation-background="">
      <SlotItem
        key={itemKey(picked)}
        registration={picked}
        props={{
          session,
          harness,
          agent: { id: agent.agent, name: agent.name },
          workspace,
          machine,
        }}
      />
    </div>
  );
}
