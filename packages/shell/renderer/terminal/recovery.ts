// 터미널 탭의 layout 저장·복원(Tier 1 hot reattach / Tier 2 cold sleeping)과 최신 CLI session 동기화.
// React·CSS 없이 순수 규칙과 TerminalCore/TerminalStore 호출만 두어 단위 테스트와 kind 선언이 함께 쓴다.

import {
  SESSION_ID,
  WORKTREE_ID,
  worktreeOf,
} from "../workspace/agent/tab-fields.ts";
import type { TabItem } from "../workspace/model.ts";
import type { TerminalDeps } from "./deps.ts";
import {
  endingOf,
  folderTitle,
  harnessOf,
  type RememberedName,
  terminalName,
} from "./model.ts";
import { isGuiAgent, isLiveAgent, type TerminalStore } from "./store.ts";

export function personOf(tab: TabItem): string | null {
  const name = tab.fields?.name;
  return typeof name === "string" && name.length > 0 ? name : null;
}

export function autoOf(tab: TabItem): string {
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

export function cwdOf(tab: TabItem): string | null {
  const cwd = tab.fields?.cwd;
  return typeof cwd === "string" && cwd.length > 0 && cwd.length <= 4096
    ? cwd
    : null;
}

/** 가장 최근에 알려진 coding agent CLI session id(`/resume`·세션 전환을 반영). */
export function cliSessionOf(tab: TabItem): string | null {
  const cli = tab.fields?.cliSessionId;
  if (typeof cli === "string" && cli.length > 0 && cli.length <= 512) {
    return cli;
  }
  const legacy = tab.fields?.agentSession;
  return typeof legacy === "string" && legacy.length > 0 && legacy.length <= 512
    ? legacy
    : null;
}

export function codingViewOf(tab: TabItem): "gui" | "tui" {
  return tab.fields?.codingView === "gui" ? "gui" : "tui";
}

export function codingRecordOf(tab: TabItem): string | null {
  const record = tab.fields?.codingRecord;
  return typeof record === "string" && SESSION_ID.test(record) ? record : null;
}

export function isRestoredTerminal(tab: TabItem): boolean {
  return tab.fields?.restored === true;
}

export function rememberedOf(tab: TabItem): RememberedName | null {
  const title = tab.fields?.agentTitle;
  const session = cliSessionOf(tab);
  return typeof title === "string" && title.length > 0
    ? { title, session }
    : null;
}

export function terminalFromStored(
  stored: Readonly<Record<string, unknown>>,
  key: string,
  defaultTitle: string,
): TabItem | null {
  if (key.startsWith("host:")) return null;
  const cwd =
    typeof stored.cwd === "string" &&
    stored.cwd.length > 0 &&
    stored.cwd.length <= 4096
      ? stored.cwd
      : null;
  if (cwd === null) return null;
  const folder =
    typeof stored.project_folder === "string" &&
    stored.project_folder.length > 0 &&
    stored.project_folder.length <= 256
      ? stored.project_folder
      : undefined;
  const worktree =
    typeof stored.worktree_id === "string" &&
    WORKTREE_ID.test(stored.worktree_id)
      ? stored.worktree_id
      : undefined;
  const terminal =
    typeof stored.terminal_ref === "string" &&
    /^[A-Za-z0-9_-]{1,80}$/.test(stored.terminal_ref)
      ? stored.terminal_ref
      : undefined;
  const auto = folderTitle(cwd) ?? defaultTitle;

  if (
    typeof stored.harness === "string" &&
    stored.harness.length > 0 &&
    typeof stored.cli_session_id === "string" &&
    stored.cli_session_id.length > 0 &&
    stored.cli_session_id.length <= 512
  ) {
    const candidate: TabItem = {
      key,
      kind: "terminal",
      title: auto,
      fields: { harness: stored.harness },
    };
    const harness = harnessOf(candidate);
    if (harness === null) return null;
    const view: "gui" | "tui" = stored.view === "gui" ? "gui" : "tui";
    const pinned =
      typeof stored.pinned_title === "string" &&
      stored.pinned_title.length > 0 &&
      stored.pinned_title.length <= 400
        ? stored.pinned_title
        : undefined;
    const savedTitle =
      typeof stored.title === "string" &&
      stored.title.length > 0 &&
      stored.title.length <= 400
        ? stored.title
        : undefined;
    const record =
      typeof stored.session_id === "string" &&
      SESSION_ID.test(stored.session_id)
        ? stored.session_id
        : undefined;
    return {
      key,
      kind: "terminal",
      title: pinned ?? savedTitle ?? auto,
      ...(folder === undefined ? {} : { folder }),
      fields: {
        restored: true,
        auto,
        cwd,
        harness,
        cliSessionId: stored.cli_session_id,
        agentSession: stored.cli_session_id,
        codingView: view,
        ...(savedTitle === undefined ? {} : { agentTitle: savedTitle }),
        ...(pinned === undefined ? {} : { name: pinned }),
        ...(record === undefined ? {} : { codingRecord: record }),
        ...(worktree === undefined ? {} : { worktree }),
        ...(terminal === undefined ? {} : { terminal }),
      },
    };
  }

  const pinned =
    typeof stored.title === "string" &&
    stored.title.length > 0 &&
    stored.title.length <= 400
      ? stored.title
      : undefined;
  return {
    key,
    kind: "terminal",
    title: pinned ?? auto,
    ...(folder === undefined ? {} : { folder }),
    fields: {
      restored: true,
      auto,
      cwd,
      ...(pinned === undefined ? {} : { name: pinned }),
      ...(worktree === undefined ? {} : { worktree }),
      ...(terminal === undefined ? {} : { terminal }),
    },
  };
}

export function terminalToStored(
  tab: TabItem,
  options?: { readonly inSplit?: boolean },
): Record<string, unknown> | null {
  if (
    tab.key.startsWith("host:") ||
    tab.fields?.dedicated === true ||
    tab.fields?.sideChat === "btw"
  ) {
    return null;
  }
  const cwd = cwdOf(tab);
  if (cwd === null) return null;
  const harness = harnessOf(tab);
  const cliSession = cliSessionOf(tab);
  const worktree = worktreeOf(tab);
  const ref = terminalRefOf(tab);
  const person = personOf(tab);

  if (harness !== null && cliSession !== null) {
    const record = codingRecordOf(tab);
    const title = tab.title.trim();
    return {
      kind: "terminal",
      key: tab.key,
      harness,
      cli_session_id: cliSession,
      view: codingViewOf(tab),
      cwd,
      ...(tab.folder === undefined ? {} : { project_folder: tab.folder }),
      ...(worktree === null ? {} : { worktree_id: worktree }),
      ...(title.length === 0 || title.length > 400 ? {} : { title }),
      ...(person === null || person.length > 400
        ? {}
        : { pinned_title: person }),
      ...(record === null ? {} : { session_id: record }),
      ...(ref === null ? {} : { terminal_ref: ref }),
    };
  }

  // 일반 shell 터미널은 다중 칸 split에 속하거나 사람이 직접 이름을 붙였을 때만 저장한다.
  if (options?.inSplit !== true && person === null) return null;
  return {
    kind: "terminal",
    key: tab.key,
    cwd,
    ...(tab.folder === undefined ? {} : { project_folder: tab.folder }),
    ...(worktree === null ? {} : { worktree_id: worktree }),
    ...(person === null || person.length > 400 ? {} : { title: person }),
    ...(ref === null ? {} : { terminal_ref: ref }),
  };
}

/**
 * live runtime·agent·coding 상태로 터미널 탭의 제목과 최신 세션 바인딩(최신 cliSessionId, view, cwd, record)을 계산한다.
 * 바뀌는 값이 없으면 null이다.
 */
export function computeTerminalSync(
  tab: TabItem,
  input: {
    readonly store: TerminalStore;
    readonly labelOfHarness: (harness: string) => string;
    readonly person?: string | null;
  },
): {
  readonly title: string;
  readonly remembered: RememberedName | null;
  readonly patch: ((current: TabItem) => Partial<TabItem>) | null;
} {
  const { store, labelOfHarness } = input;
  const person = input.person === undefined ? personOf(tab) : input.person;
  const agent = store.agentOf(tab.key);
  const coding = store.codingOf(tab.key);
  const runtime = store.runtimeOf(tab.key);

  // 아직 깨어나지 않은 sleeping 복원 탭은 저장된 세션 제목과 바인딩을 그대로 지킨다.
  if (
    isRestoredTerminal(tab) &&
    agent === undefined &&
    coding === undefined &&
    runtime === undefined
  ) {
    const remembered = rememberedOf(tab);
    return {
      title: person ?? remembered?.title ?? tab.title,
      remembered,
      patch: null,
    };
  }

  const liveHarness = agent?.harness ?? coding?.harness ?? null;
  const named = terminalName({
    person,
    coding,
    agent:
      liveHarness === null
        ? null
        : {
            session: agent?.session ?? coding?.harness_session ?? null,
            name: agent?.name ?? null,
            title: agent?.title ?? coding?.title ?? null,
            screenTitle:
              agent?.foreground === true ? (agent.screen_title ?? null) : null,
            label: coding?.agent_name ?? labelOfHarness(liveHarness),
          },
    remembered: rememberedOf(tab),
    auto: autoOf(tab),
  });

  // Orca 교훈: 초기 seed가 아니라 runtime.agent / coding의 가장 최근 CLI session id로 덮어쓴다.
  const nextHarness =
    (isLiveAgent(agent) ? agent.harness : undefined) ??
    coding?.harness ??
    harnessOf(tab);
  const nextCliSession =
    agent?.session ?? coding?.harness_session ?? cliSessionOf(tab);
  const nextView: "gui" | "tui" | null =
    coding?.view ??
    (isLiveAgent(agent)
      ? isGuiAgent(agent)
        ? "gui"
        : "tui"
      : tab.fields?.codingView === "gui" || tab.fields?.codingView === "tui"
        ? tab.fields.codingView
        : null);
  const nextRecord = agent?.record ?? coding?.session ?? codingRecordOf(tab);
  const nextCwd = runtime?.cwd_at_start ?? coding?.cwd ?? cwdOf(tab);
  const nextFolder = runtime?.folder_ref ?? tab.folder;
  const nextWorktree = runtime?.worktree_id ?? worktreeOf(tab);
  const nextRef = store.refOf(tab.key) ?? terminalRefOf(tab);

  const beforeRemembered = rememberedOf(tab);
  const sameMemory =
    named.remembered?.title === beforeRemembered?.title &&
    named.remembered?.session === beforeRemembered?.session;
  const sameFields =
    named.title === tab.title &&
    sameMemory &&
    nextFolder === tab.folder &&
    nextHarness === harnessOf(tab) &&
    nextCliSession === cliSessionOf(tab) &&
    (nextView === null || nextView === tab.fields?.codingView) &&
    nextRecord === codingRecordOf(tab) &&
    nextCwd === cwdOf(tab) &&
    nextWorktree === worktreeOf(tab) &&
    nextRef === terminalRefOf(tab);

  if (sameFields) {
    return { title: named.title, remembered: named.remembered, patch: null };
  }

  return {
    title: named.title,
    remembered: named.remembered,
    patch: (current) => {
      const {
        agentTitle: _agentTitle,
        agentSession: _agentSession,
        cliSessionId: _cliSessionId,
        codingView: _codingView,
        codingRecord: _codingRecord,
        harness: _harness,
        cwd: _cwd,
        worktree: _worktree,
        terminal: _terminal,
        ...rest
      } = current.fields ?? {};
      const resolvedCli = nextCliSession ?? named.remembered?.session ?? null;
      return {
        title: named.title,
        ...(nextFolder === undefined ? {} : { folder: nextFolder }),
        fields: {
          ...rest,
          ...(named.remembered === null
            ? {}
            : { agentTitle: named.remembered.title }),
          ...(resolvedCli === null
            ? {}
            : { agentSession: resolvedCli, cliSessionId: resolvedCli }),
          ...(nextHarness === null ? {} : { harness: nextHarness }),
          ...(nextView === null ? {} : { codingView: nextView }),
          ...(nextRecord === null ? {} : { codingRecord: nextRecord }),
          ...(nextCwd === null ? {} : { cwd: nextCwd }),
          ...(nextWorktree === null ? {} : { worktree: nextWorktree }),
          ...(nextRef === null ? {} : { terminal: nextRef }),
        },
      };
    },
  };
}

/**
 * Tier 1(Core에 PTY·GUI 세션이 살아 있음)이면 재시작 없이 바로 붙을 참조를 돌려주고,
 * Tier 2(Core가 재시작됨)이면 어떤 프로세스도 띄우지 않고 `"sleeping"`을 돌려준다.
 */
export async function resolveRestoredTerminal(
  tab: TabItem,
  deps: Pick<TerminalDeps, "core" | "store">,
): Promise<
  | {
      readonly kind: "reattached";
      readonly terminalRef: string;
      readonly generation: number;
      readonly folderRef: string | null;
    }
  | { readonly kind: "sleeping" }
> {
  if (!deps.core) return { kind: "sleeping" };
  const list = await deps.core.list();
  const attach = terminalRefOf(tab);
  if (attach !== null) {
    const found = list?.find((item) => item.terminal_ref === attach);
    if (found !== undefined && endingOf(found) === null) {
      deps.store.noteRuntime(found);
      return {
        kind: "reattached",
        terminalRef: found.terminal_ref,
        generation: found.generation,
        folderRef: found.folder_ref,
      };
    }
  }
  const cliSession = cliSessionOf(tab);
  if (cliSession !== null) {
    const liveByStore = deps.store.terminalOfCliSession(cliSession);
    const matched =
      (liveByStore === undefined
        ? undefined
        : list?.find(
            (item) =>
              item.terminal_ref === liveByStore && endingOf(item) === null,
          )) ??
      list?.find(
        (item) => item.agent?.session === cliSession && endingOf(item) === null,
      );
    if (matched !== undefined) {
      deps.store.noteRuntime(matched);
      return {
        kind: "reattached",
        terminalRef: matched.terminal_ref,
        generation: matched.generation,
        folderRef: matched.folder_ref,
      };
    }
  }
  return { kind: "sleeping" };
}

function clearRestoredPatch(
  current: TabItem,
  terminalRef: string,
  extra?: {
    readonly folderRef?: string;
    readonly cwd?: string;
    readonly dropCodingBinding?: boolean;
  },
): Partial<TabItem> {
  const {
    restored: _restored,
    harness,
    cliSessionId,
    agentSession,
    agentTitle,
    codingView,
    codingRecord,
    ...rest
  } = current.fields ?? {};
  const keepCoding = extra?.dropCodingBinding !== true;
  return {
    ...(extra?.folderRef === undefined ? {} : { folder: extra.folderRef }),
    fields: {
      ...rest,
      terminal: terminalRef,
      ...(extra?.cwd === undefined ? {} : { cwd: extra.cwd }),
      ...(keepCoding && harness !== undefined ? { harness } : {}),
      ...(keepCoding && cliSessionId !== undefined ? { cliSessionId } : {}),
      ...(keepCoding && agentSession !== undefined ? { agentSession } : {}),
      ...(keepCoding && agentTitle !== undefined ? { agentTitle } : {}),
      ...(keepCoding && codingView !== undefined ? { codingView } : {}),
      ...(keepCoding && codingRecord !== undefined ? { codingRecord } : {}),
    },
  };
}

/**
 * Tier 2 sleeping 터미널을 사람이 깨웠을 때 세션을 다시 열거나 새 shell을 연다.
 * 실패하면 sleeping 상태와 저장된 세션 바인딩을 절대 지우지 않고 그대로 유지한다.
 */
export async function resumeSleepingTerminal(input: {
  readonly tab: TabItem;
  readonly project: string;
  readonly deps: Pick<TerminalDeps, "core" | "store">;
  readonly patchTab: (
    key: string,
    patch: Partial<TabItem> | ((current: TabItem) => Partial<TabItem>),
  ) => void;
  readonly plainShell?: boolean;
}): Promise<{ readonly ok: boolean }> {
  const { tab, project, deps, patchTab, plainShell = false } = input;
  const { core, store } = deps;
  if (!core) return { ok: false };

  const cwd = cwdOf(tab);
  const worktree = worktreeOf(tab);
  const harness = harnessOf(tab);
  const cliSession = cliSessionOf(tab);

  if (plainShell || harness === null || cliSession === null) {
    const reply = await core.open({
      project,
      ...(tab.folder === undefined ? {} : { folder_ref: tab.folder }),
      ...(cwd === null ? {} : { cwd }),
      ...(worktree === null ? {} : { worktree_id: worktree }),
    });
    if (!reply.ok) return { ok: false };
    const { runtime } = reply.value;
    store.noteRuntime(runtime);
    store.adopt(tab.key, {
      terminalRef: runtime.terminal_ref,
      generation: runtime.generation,
      folderRef: runtime.folder_ref,
    });
    patchTab(tab.key, (current) =>
      clearRestoredPatch(current, runtime.terminal_ref, {
        folderRef: runtime.folder_ref,
        cwd: runtime.cwd_at_start,
        dropCodingBinding: plainShell,
      }),
    );
    return { ok: true };
  }

  if (codingViewOf(tab) === "gui" && core.openCoding !== undefined) {
    let record = codingRecordOf(tab);
    if (record === null) {
      const saved = await core.savedSessions(project);
      record =
        saved?.find(
          (item) =>
            item.harness === harness && item.external_session === cliSession,
        )?.session ?? null;
    }
    if (record !== null) {
      const release = store.beginCodingResume(tab.key);
      let opened: Awaited<ReturnType<NonNullable<typeof core.openCoding>>>;
      try {
        opened = await core.openCoding({
          project,
          harness,
          resume: { session: record },
          ...(worktree === null ? {} : { worktree_id: worktree }),
          key: `resume-${tab.key}-${Date.now()}`,
        });
      } finally {
        release();
      }
      if (opened.ok) {
        store.adopt(tab.key, {
          terminalRef: opened.value.terminal,
          generation: 0,
          folderRef: tab.folder ?? null,
        });
        patchTab(tab.key, (current) =>
          clearRestoredPatch(current, opened.value.terminal),
        );
        return { ok: true };
      }
      // 이미 다른 터미널에 살아 있는 session이면 충돌 대신 그 터미널에 바로 붙는다.
      if (opened.code === "conflict") {
        const live = await resolveRestoredTerminal(tab, deps);
        if (live.kind === "reattached") {
          store.adopt(tab.key, {
            terminalRef: live.terminalRef,
            generation: live.generation,
            folderRef: live.folderRef,
          });
          patchTab(tab.key, (current) =>
            clearRestoredPatch(current, live.terminalRef, {
              ...(live.folderRef === null ? {} : { folderRef: live.folderRef }),
            }),
          );
          return { ok: true };
        }
      }
      // ledger 기록이 지워졌을 때만 CLI resume으로 fallback한다.
      if (opened.code !== "not_found") return { ok: false };
    }
  }

  const reply = await core.open({
    project,
    ...(tab.folder === undefined ? {} : { folder_ref: tab.folder }),
    ...(cwd === null ? {} : { cwd }),
    ...(worktree === null ? {} : { worktree_id: worktree }),
    resume: { harness, external_session: cliSession },
  });
  if (!reply.ok) return { ok: false };
  const { runtime } = reply.value;
  store.noteRuntime(runtime);
  store.adopt(tab.key, {
    terminalRef: runtime.terminal_ref,
    generation: runtime.generation,
    folderRef: runtime.folder_ref,
  });
  patchTab(tab.key, (current) =>
    clearRestoredPatch(current, runtime.terminal_ref, {
      folderRef: runtime.folder_ref,
      cwd: runtime.cwd_at_start,
    }),
  );
  return { ok: true };
}
