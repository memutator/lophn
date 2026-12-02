// terminal 탭 kind. 저장하지 않는다(fromStored·toStored가 없다): 탭은 이 창 메모리(layout-source의 창 메모리)에만
// 살고 앱을 다시 켜면 layout에서 복원하지 않는다.

import { t } from "@lophn/i18n";
import { Icon } from "@lophn/ui/primitives";
import type { ReactNode } from "react";
import type { SideChatKind } from "../../../../protocol/acp/mod.ts";
import type { CodingSession } from "../../../../protocol/coding-agent/relay.ts";
import { HOME_TERMINAL_PROJECT } from "../../../../protocol/coding-agent/terminals.ts";
import { workspaceIcons } from "../../icons/mod.ts";
import type { SessionDot } from "../../parts/agent-session/activity.ts";
import { codingDot } from "../../parts/agent-session/coding.ts";
import { HarnessIcon } from "../../parts/harnesses/harness-icon.tsx";
import { harnessLabel } from "../../parts/harnesses/harnesses.ts";
import {
  harnessListOf,
  useHarnessList,
} from "../../parts/harnesses/use-harnesses.tsx";
import {
  closeTerminalTab,
  type TerminalDeps,
  terminalLive,
} from "../../terminal/deps.ts";
import {
  folderTitle,
  type RememberedName,
  terminalName,
} from "../../terminal/model.ts";
import {
  isGuiAgent,
  type TerminalHarnessAccount,
  type TerminalResume,
  type TerminalStore,
} from "../../terminal/store.ts";
import {
  GuiSwitch,
  guiTitleOf,
  terminalGuiOf,
} from "../../terminal/terminal-gui.tsx";
import { TerminalTab } from "../../terminal/terminal-tab.tsx";
import { takeBack } from "../hand.ts";
import type { TabItem } from "../model.ts";
import { openAt, showAfter } from "../open-policy.ts";
import { createProjectCommandsSource } from "../project-commands/source.ts";
import type { SessionTabOpen } from "./agent.tsx";
import { openFile } from "./document-editor.tsx";
import type { TabHost } from "./host.ts";
import type { TabKindDef } from "./kind.ts";

let terminalCount = 0;

/** 탭의 기계 묶음의 터미널 통로. 탭이 없으면(새로 여는 탭) workspace의 기계다. 다른 기계의 터미널은 화면 사본으로 그린다. */
function terminalOf(
  tab: TabItem | null,
  host: TabHost,
): TerminalDeps | undefined {
  return host.machineData(tab?.machine ?? host.machine).terminal;
}

export function showsTerminalSurface(tab: TabItem, host: TabHost): boolean {
  if (tab.kind !== "terminal") return false;
  const terminal = terminalOf(tab, host);
  return (
    terminal !== undefined &&
    (terminal.core === null || terminalGuiOf(terminal.store, tab.key) === null)
  );
}

/** 터미널이 속하는 core의 project 값. project는 그 id, Home은 `home`이다. 앱 workspace에는 터미널이 없어 null이다. */
function terminalProjectOf(host: TabHost): string | null {
  const { workspace } = host;
  return workspace.kind === "project"
    ? workspace.id
    : workspace.kind === "home"
      ? HOME_TERMINAL_PROJECT
      : null;
}

/** `folder_ref`(`<project>_<index>`, Home은 `home_0`)에서 터미널이 속한 project id를 읽는다. */
export function projectOfFolder(folder: string | undefined): string | null {
  if (folder === undefined) return null;
  const cut = folder.lastIndexOf("_");
  if (cut <= 0) return null;
  if (!/^\d+$/.test(folder.slice(cut + 1))) return null;
  const project = folder.slice(0, cut);
  return project === HOME_TERMINAL_PROJECT || project.startsWith("prj_")
    ? project
    : null;
}

/** 탭이 실제로 실행되는 core의 project 값. 다른 project 폴더의 탭(workflow desk의 cross-project 터미널)이면 그 project가 먼저다. */
export function terminalProjectFor(tab: TabItem, host: TabHost): string | null {
  return projectOfFolder(tab.folder) ?? terminalProjectOf(host);
}

/** 다른 project 폴더에서 도는 터미널 탭이면 그 폴더 이름을 돌려준다(탭 제목·tooltip 구분용). 같은 project면 null이다. */
export function crossProjectLabel(tab: TabItem, host: TabHost): string | null {
  const tabProject = projectOfFolder(tab.folder);
  const hostProject = terminalProjectOf(host);
  if (
    tabProject === null ||
    hostProject === null ||
    tabProject === hostProject
  ) {
    return null;
  }
  const folder = autoOf(tab).trim();
  return folder.length > 0 ? folder : null;
}

/**
 * 사람이 누른 터미널 열기. cwd를 주지 않으면 Explorer root에서 시작한다(없으면 시작 폴더를 core가 정한다. Home은 Explorer가 없어 core가 사람의 home 폴더로 연다). 저장한 session을
 * 열 때만 폴더와 resume을 주고, 이때는 그 폴더가 우선이다. `command`는 대화 코드 블록의 실행이고 floated로 연다
 * (`openAt`의 run). `terminal`을 주면 새 shell을 열지 않고 core에 이미 있는 그 터미널(폰이나 agent가 연 것)에 붙는다.
 */
export function openTerminal(
  host: TabHost,
  options: {
    folderRef?: string;
    resume?: TerminalResume;
    cwd?: string;
    command?: string;
    /** command를 float가 아니라 tab으로 연다(New session의 coding agent). */
    docked?: boolean;
    /** agent가 연 탭의 key·자리(`host:<tab>`). 주면 그 자리에 고르지 않고 연다. */
    open?: SessionTabOpen;
    /** 이미 core에 있는 터미널의 참조. */
    terminal?: string;
    /** project command 전용 PTY 탭. layout에 저장하지 않고(일반 탭 복원 제외) 닫을 때 실행 중이면 확인 후 중지, 종료 상태면 indicator를 정리한다. */
    dedicated?: true;
    /** project command 전용 탭이 가리키는 명령. 닫을 때 `project_commands/stop{dismiss: true}`를 호출한다. */
    projectCommand?: {
      readonly project: string;
      readonly id: string;
    };
    /** 탭 초기 제목(명령 전용 터미널의 명령 이름 등). */
    title?: string;
    sideChat?: SideChatKind;
    /** 터미널이 있는 기계. 없으면 workspace의 기계다. */
    machine?: string;
    /** 이 worktree(`wkt_…`)에서 연다. cwd는 core가 그 worktree 경로로 정한다. */
    worktree?: string;
    /** 새 coding agent 탭이 쓸 Claude Code·Codex 계정. 없으면 그 harness에서 지금 쓰는 계정이다. */
    harnessAccount?: TerminalHarnessAccount;
    /** 저장한 session을 다시 열 때 미리 채워 두는 이름(사람이 고정한 이름이나 기억한 session 제목). */
    seed?: {
      readonly harness: string;
      readonly session: string;
      readonly name?: string;
      readonly title?: string;
    };
  } = {},
): string | null {
  const terminal = host.machineData(options.machine ?? host.machine).terminal;
  if (!terminal || terminalProjectOf(host) === null) return null;
  const key =
    options.open?.key ??
    `terminal-${Date.now().toString(36)}-${++terminalCount}`;
  const auto = host.projectTitle ?? t("project-workspace.label.kind-terminal");
  const title =
    options.title ?? options.seed?.name ?? options.seed?.title ?? auto;
  // resume은 CLI가 cwd별로 session을 찾으므로 Explorer root가 아니라 주어진 폴더(없으면 첫 폴더)에서 연다.
  const cwd =
    options.cwd ??
    (options.folderRef === undefined &&
    options.resume === undefined &&
    options.worktree === undefined
      ? host.explorerRoot
      : undefined);
  if (options.terminal !== undefined) {
    terminal.store.adopt(key, {
      terminalRef: options.terminal,
      generation: 0,
      folderRef: null,
    });
  } else {
    terminal.store.request(key, options.folderRef ?? null, {
      ...(options.resume === undefined ? {} : { resume: options.resume }),
      ...(options.command === undefined ? {} : { command: options.command }),
      ...(cwd === undefined ? {} : { cwd }),
      ...(options.worktree === undefined ? {} : { worktree: options.worktree }),
      ...(options.harnessAccount === undefined
        ? {}
        : { harnessAccount: options.harnessAccount }),
    });
  }
  const tab: TabItem = {
    key,
    kind: "terminal",
    title,
    ...(options.open?.owner === undefined ? {} : { owner: options.open.owner }),
    fields: {
      auto,
      ...(options.terminal === undefined ? {} : { terminal: options.terminal }),
      ...(options.dedicated === true ? { dedicated: true } : {}),
      ...(options.worktree === undefined ? {} : { worktree: options.worktree }),
      ...(options.projectCommand === undefined
        ? {}
        : {
            commandProject: options.projectCommand.project,
            commandId: options.projectCommand.id,
          }),
      ...(options.title === undefined ? {} : { name: options.title }),
      ...(options.sideChat === undefined ? {} : { sideChat: options.sideChat }),
      ...(options.seed === undefined
        ? {}
        : {
            harness: options.seed.harness,
            ...(options.seed.name === undefined
              ? {}
              : { name: options.seed.name }),
            ...(options.seed.title === undefined
              ? {}
              : {
                  agentTitle: options.seed.title,
                  agentSession: options.seed.session,
                }),
          }),
    },
    ...(options.machine === undefined ? {} : { machine: options.machine }),
  };
  // 이미 있는 터미널은 시작 폴더를 core의 runtime에서 읽어 탭에 남긴다. 탭을 그리기 전에도 layout에 저장되어 다시 켠 앱이 붙는다.
  const attached = options.terminal;
  if (attached !== undefined) {
    void terminal.core?.list().then((list) => {
      const found = list?.find((one) => one.terminal_ref === attached);
      if (found === undefined) return;
      // GUI 탭은 xterm이 서지 않아 generation을 아는 길이 이것뿐이다.
      terminal.store.noteRuntime(found);
      host.patchTab(key, (current) => {
        if (current.folder === undefined) {
          return startedPatch(current, {
            title: folderTitle(found.cwd_at_start),
            folderRef: found.folder_ref,
            terminalRef: attached,
            worktree: found.worktree_id ?? null,
          });
        }
        const worktree = found.worktree_id ?? null;
        return worktree === null || current.fields?.worktree === worktree
          ? {}
          : { fields: { ...current.fields, worktree } };
      });
    });
  }
  if (options.open !== undefined) {
    if (options.open.float === true) {
      host.openFloat(tab, undefined, options.open.options);
    } else host.openTab(tab, options.open.options);
    return key;
  }
  const at = openAt(
    host.desk,
    undefined,
    options.command === undefined || options.docked === true ? "show" : "run",
  );
  if (at.kind === "float") host.openFloat(tab);
  else host.openTab(tab);
  return key;
}

/** 터미널이 시작했거나 붙었다. 시작 폴더와 터미널 참조를 탭 제목과 layout에 남긴다. */
function startedPatch(
  current: TabItem,
  info: {
    title: string | null;
    folderRef: string;
    terminalRef: string;
    worktree?: string | null;
  },
): Partial<TabItem> {
  const auto = info.title ?? autoOf(current);
  const worktree = info.worktree ?? null;
  return {
    title: personOf(current) ?? rememberedOf(current)?.title ?? auto,
    folder: info.folderRef,
    fields: {
      ...current.fields,
      auto,
      terminal: info.terminalRef,
      ...(worktree === null ? {} : { worktree }),
    },
  };
}

// 이름의 두 입력. 사람이 붙인 이름과 자동 이름(폴더 제목)은 fields에 두고,
// tab.title은 그 둘과 agent의 제목으로 정해진 지금 보이는 이름이다.
function personOf(tab: TabItem): string | null {
  const name = tab.fields?.name;
  return typeof name === "string" && name.length > 0 ? name : null;
}

function autoOf(tab: TabItem): string {
  const auto = tab.fields?.auto;
  return typeof auto === "string" ? auto : tab.title;
}

/** layout에 남은 터미널 참조(`trm_…`). 열린 적이 없으면 null이다. */
export function terminalRefOf(tab: TabItem): string | null {
  const ref = tab.fields?.terminal;
  return typeof ref === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(ref)
    ? ref
    : null;
}

function rememberedOf(tab: TabItem): RememberedName | null {
  const title = tab.fields?.agentTitle;
  const session = tab.fields?.agentSession;
  return typeof title === "string" && title.length > 0
    ? { title, session: typeof session === "string" ? session : null }
    : null;
}

// 탭 하나의 이름 계산. 입력은 탭 field(사람 이름, GUI 제목, 기억한 이름)와 창의 terminal store(core가 알린 agent·coding session)뿐이라
// 탭을 그리지 않아도, 다른 workspace의 저장된 탭이어도 같은 답이 나온다. 규칙은 `terminalName`이다.
function namingOf(
  tab: TabItem,
  deps: TerminalDeps | undefined,
  person: string | null = personOf(tab),
) {
  const store = deps?.store;
  const list = harnessListOf(deps?.core?.events ?? null);
  const agent = store?.agentOf(tab.key);
  const coding = store?.codingOf(tab.key);
  const harness = agent?.harness ?? coding?.harness ?? null;
  return terminalName({
    person,
    guiTitle: store === undefined ? null : guiTitleOf(tab, store),
    agent:
      harness === null
        ? null
        : {
            session: agent?.session ?? coding?.harness_session ?? null,
            name: agent?.name ?? null,
            title: agent?.title ?? coding?.title ?? null,
            // hook만 있고 foreground가 아니면(GUI가 띄운 CLI) 터미널 제목은 shell prompt의 경로다.
            screenTitle:
              agent?.foreground === true ? (agent.screen_title ?? null) : null,
            label: coding?.agent_name ?? harnessLabel(list, harness),
            gui: isGuiAgent(agent) || coding?.view === "gui",
          },
    remembered: rememberedOf(tab),
    auto: autoOf(tab),
  });
}

/** 탭에 지금 보일 이름. 이 창의 탭과 다른 workspace의 저장된 layout에서 읽은 탭이 같이 쓴다. */
export function terminalTabTitle(tab: TabItem, deps: TerminalDeps): string {
  return namingOf(tab, deps).title;
}

/**
 * 탭의 이름과 기억한 session 이름을 지금 agent에 맞춘다. 바뀐 것이 없으면 아무것도 하지 않는다. 작업대가 store가 바뀔 때
 * 모든 터미널 탭에 부르고, 그려진 탭 화면도 부른다(작업대가 없는 detached 창).
 */
export function syncTerminalTab(
  tab: TabItem,
  deps: TerminalDeps,
  patchTab: TabHost["patchTab"],
): void {
  const { title, remembered } = namingOf(tab, deps);
  const before = rememberedOf(tab);
  const sameMemory =
    remembered?.title === before?.title &&
    remembered?.session === before?.session;
  if (title === tab.title && sameMemory) return;
  patchTab(
    tab.key,
    (current) => {
      if (sameMemory) return { title };
      const {
        agentTitle: _title,
        agentSession: _session,
        ...rest
      } = current.fields ?? {};
      return {
        title,
        fields:
          remembered === null
            ? rest
            : {
                ...rest,
                agentTitle: remembered.title,
                ...(remembered.session === null
                  ? {}
                  : { agentSession: remembered.session }),
              },
      };
    },
    { later: true },
  );
}

/** 사람이 붙인 이름(`person`, null이면 지움)을 준 터미널 탭. 이 창의 탭과 다른 workspace의 저장된 탭이 같이 쓴다. */
export function terminalNamed(
  tab: TabItem,
  person: string | null,
  deps: TerminalDeps | undefined,
): TabItem {
  const { name: _, ...rest } = tab.fields ?? {};
  return {
    ...tab,
    fields: person === null ? rest : { ...rest, name: person },
    title: namingOf(tab, deps, person).title,
  };
}

/** 저장한 coding agent session에도 사람의 이름을 써 고정한다. 지우면(null) 고정을 풀어 harness 이름이 다시 들어온다. */
export function pinAgentSessionName(
  terminal: TerminalDeps,
  project: string,
  key: string,
  person: string | null,
): void {
  const agent = terminal.store.agentOf(key);
  const coding = terminal.store.codingOf(key);
  const harness = agent?.harness ?? coding?.harness;
  const externalSession =
    agent?.session ?? coding?.harness_session ?? undefined;
  if (
    terminal.core === null ||
    harness === undefined ||
    externalSession === undefined
  ) {
    return;
  }
  void terminal.core.renameSaved({
    project,
    harness,
    external_session: externalSession,
    name: person?.slice(0, 200) ?? null,
  });
}

// 사람이 plain 터미널에서 직접 띄운 coding agent나 GUI session도 core가 알려 주면 그 제품 아이콘을 쓴다. 모르는 제품은 kind 아이콘이다.
function agentTabIcon(tab: TabItem, host: TabHost): ReactNode | null {
  const deps = terminalOf(tab, host);
  const store = deps?.store;
  const harness =
    store?.agentOf(tab.key)?.harness ?? store?.codingOf(tab.key)?.harness;
  if (harness === undefined) return null;
  return <AgentTabIcon harness={harness} client={deps?.core?.events ?? null} />;
}

function AgentTabIcon({
  harness,
  client,
}: {
  harness: string;
  client: Parameters<typeof useHarnessList>[0];
}) {
  return (
    <HarnessIcon
      harness={harness}
      list={useHarnessList(client)}
      size={14}
      fallback={<Icon icon={workspaceIcons.terminal} pixels={14} />}
    />
  );
}

function agentTabDot(tab: TabItem, host: TabHost): SessionDot | null {
  const agent = terminalOf(tab, host)?.store.agentOf(tab.key);
  return agent === undefined ? null : codingDot(agent);
}

// 탭의 터미널 참조. 옮길 때(transfer)와 detached 창이 조용히 닫힌 뒤 다시 열릴 때(resume) 같은 값을 쓴다. GUI view는 core가
// 들고 있어 받는 창이 목록에서 읽는다.
function runtimeOf(tab: TabItem, host: TabHost) {
  const entry = terminalOf(tab, host)?.store.get(tab.key);
  return entry?.terminalRef == null
    ? null
    : {
        terminal_ref: entry.terminalRef,
        generation: entry.generation,
        folder_ref: entry.folderRef,
      };
}

let linkCount = 0;

/** 터미널에서 Ctrl/Cmd-click한 link를 그 터미널 탭 옆 browser 탭으로 연다. */
function openLinkTab(host: TabHost, terminalKey: string, url: string): void {
  let title = url;
  try {
    title = new URL(url).host || title;
  } catch {
    // 주소로 읽히지 않으면 url 그대로 이름이다.
  }
  host.openTab(
    {
      key: `browser-link-${Date.now().toString(36)}-${++linkCount}`,
      kind: "browser",
      title,
      fields: { url },
    },
    showAfter(host.desk, terminalKey),
  );
}

async function openSideChat(
  host: TabHost,
  tab: TabItem,
  core: NonNullable<TerminalDeps["core"]>,
  coding: CodingSession,
  kind: SideChatKind,
  prompt: string,
): Promise<boolean> {
  if (kind === "side" && host.canSplitChatRight?.(tab.key) !== true)
    return false;
  const opened = await core.openCoding?.({
    project: coding.project,
    harness: coding.harness,
    key: `side-chat-${crypto.randomUUID()}`,
    side: {
      terminal: coding.terminal,
      kind,
      ...(prompt === "" ? {} : { prompt }),
    },
  });
  if (opened?.ok !== true) return false;
  const terminal = opened.value.terminal;
  if (kind === "side" && host.canSplitChatRight?.(tab.key) !== true) {
    const runtime = (await core.list())?.find(
      (one) => one.terminal_ref === terminal,
    );
    if (runtime !== undefined) await core.close(terminal, runtime.generation);
    return false;
  }
  return (
    openTerminal(host, {
      terminal,
      title: t(
        kind === "side"
          ? "conversation.title.side-chat"
          : "conversation.title.btw",
      ),
      sideChat: kind,
      ...(tab.machine === undefined ? {} : { machine: tab.machine }),
      open:
        kind === "side"
          ? { options: { after: tab.key, splitRight: true } }
          : { float: true },
    }) !== null
  );
}

export const terminalKind: TabKindDef = {
  kind: "terminal",
  labelKey: "project-workspace.label.kind-terminal",
  icon: workspaceIcons.terminal,
  paletteIcon: "terminal",
  noReopen: true,
  iconOf: agentTabIcon,
  dotOf: agentTabDot,
  titleOf(tab, host) {
    const label = crossProjectLabel(tab, host);
    if (
      label === null ||
      tab.title === label ||
      tab.title.endsWith(` · ${label}`)
    ) {
      return undefined;
    }
    return `${tab.title} · ${label}`;
  },
  rename(tab, name, host) {
    const person = name?.trim() || null;
    const terminal = terminalOf(tab, host);
    host.patchTab(tab.key, (current) =>
      terminalNamed(current, person, terminal),
    );
    const project = terminalProjectFor(tab, host);
    if (terminal !== undefined && project !== null) {
      pinAgentSessionName(terminal, project, tab.key, person);
    }
  },
  // PTY는 core가 쥐고 있어 참조만 넘긴다. 받는 창이 snapshot을 0부터 받아 다시 그린다.
  // 보내는 창의 store 항목은 보내기가 실패해 탭이 남을 수 있어 지우지 않는다.
  transfer(tab, host) {
    return Promise.resolve({ value: runtimeOf(tab, host), views: [] });
  },
  resume: runtimeOf,
  receive(tab, { value }, host) {
    const moved = value as Record<string, unknown> | null;
    if (
      typeof moved?.terminal_ref !== "string" ||
      typeof moved.generation !== "number"
    )
      return;
    const store = terminalOf(tab, host)?.store;
    // 같은 창 안에서 옮길 때(전역 float)는 store가 이미 이 runtime을 가졌다. adopt가 phase를 opening으로 되돌리면 붙어 있는 display가 다시 snapshot을 받지 않아 멈춘다.
    const have = store?.get(tab.key);
    if (
      have?.terminalRef === moved.terminal_ref &&
      have.generation === moved.generation
    )
      return;
    store?.adopt(tab.key, {
      terminalRef: moved.terminal_ref,
      generation: moved.generation,
      folderRef: typeof moved.folder_ref === "string" ? moved.folder_ref : null,
    });
  },
  render(tab, active, host) {
    const terminal = terminalOf(tab, host);
    const project = terminalProjectFor(tab, host);
    if (!terminal || project === null) return null;
    const body = (
      <TerminalTab
        key={tab.key}
        tabKey={tab.key}
        project={project}
        folderRef={tab.folder ?? null}
        attach={terminalRefOf(tab)}
        active={active}
        deps={terminal}
        owner={tab.owner}
        onTakeBack={
          tab.handedTab === undefined
            ? undefined
            : () => takeBack(tab, (key, patch) => host.patchTab(key, patch))
        }
        onAgentChange={() => syncTerminalTab(tab, terminal, host.patchTab)}
        onStarted={(info) =>
          host.patchTab(tab.key, (current) => startedPatch(current, info))
        }
        openLinkTab={(url) => openLinkTab(host, tab.key, url)}
        // 경로가 디스크의 파일일 때만 link다. 부모 폴더 한 단계를 읽어 본다. 다른 기계의 경로는 이 컴퓨터의 file이 아니다.
        paths={
          (tab.machine ?? host.machine) !== null
            ? undefined
            : {
                exists: async (path) => {
                  const cut = path.lastIndexOf("/");
                  const read = await host.props.source.list(
                    path.slice(0, cut) || "/",
                  );
                  const name = path.slice(cut + 1);
                  return (
                    read.ok &&
                    read.value.some(
                      (entry) => entry.kind === "file" && entry.name === name,
                    )
                  );
                },
                open: (path, line) =>
                  openFile(host, path, {
                    from: tab.key,
                    ...(line === undefined ? {} : { line }),
                  }),
              }
        }
      />
    );
    // core가 이 터미널을 GUI view로 두면 xterm 대신 채팅 화면을 그린다. PTY와 xterm은 그대로 산다.
    return (
      <GuiSwitch
        tab={tab}
        active={active}
        host={host}
        deps={terminal}
        openBranch={
          host.canSplitChatRight === undefined ||
          terminal.core?.openCoding === undefined
            ? undefined
            : (coding, kind, prompt) =>
                openSideChat(host, tab, terminal.core!, coding, kind, prompt)
        }
      >
        {body}
      </GuiSwitch>
    );
  },
  // 살아 있는 터미널은 사람이 확인해야 닫는다. 취소하면 탭과 shell을 유지한다.
  // project command 전용 터미널 탭도 실행 중이면 확인 후 명령을 중지하고, 끝난·실패 상태면 indicator를 함께 지운다.
  beforeClose(tab, host, options) {
    const terminal = terminalOf(tab, host);
    if (tab.fields?.dedicated === true) {
      const commandProject =
        typeof tab.fields.commandProject === "string"
          ? tab.fields.commandProject
          : null;
      const commandId =
        typeof tab.fields.commandId === "string" ? tab.fields.commandId : null;
      return (async () => {
        const live =
          terminal !== undefined && (await terminalLive(terminal, tab.key));
        if (live && options?.confirmed !== true) {
          if (terminal === undefined || !(await terminal.confirmClose())) {
            return false;
          }
        }
        if (commandProject !== null && commandId !== null) {
          const core = host.machineData(tab.machine ?? host.machine).core;
          const stopped = await createProjectCommandsSource(core).stop(
            commandProject,
            { command: commandId, dismiss: true },
          );
          if (live && !stopped.ok) return false;
        }
        terminal?.store.delete(tab.key);
        return true;
      })();
    }
    return terminal
      ? closeTerminalTab(
          terminal,
          tab.key,
          options?.confirmed === true || tab.fields?.sideChat !== undefined,
        )
      : null;
  },
};
