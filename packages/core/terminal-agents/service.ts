// 터미널 coding agent의 core 쪽을 하나로 묶는다: tracker(무엇이 도는지, 상태, 알릴 계기), GUI handle, coding session 목록과 대화,
// 저장한 session, resume으로 연 터미널의 hold. 터미널(`Terminals`)의 foreground·출력·사람 입력·runtime을 듣고, 바뀐 agent를
// `Terminals.patch`로 runtime에 실어 `TerminalRuntimeChanged`가 가게 한다. socket·per-run 폴더·CLI는 wiring이 끼운다.

import { type Clock, err, ok, type Result } from "../../base/mod.ts";
import type {
  AcpTabHandlers,
  GuiHarness,
  HarnessCatalogResult,
  HarnessLaunchConfig,
} from "../../protocol/acp/gui-session.ts";
import { runtimeOfHarness } from "../../protocol/coding-agent/harness-adapter.ts";
import {
  harnessOfProcess,
  hookSignalOf,
  launchArgsOfProcess,
  sessionOfProcess,
} from "../../protocol/coding-agent/mod.ts";
import {
  HOME_TERMINAL_PROJECT,
  type TerminalAgentSession,
} from "../../protocol/coding-agent/terminals.ts";
import type { BusEvent } from "../../protocol/events/bus.ts";
import { publishStateChanged } from "../../protocol/events/changes.ts";
import type { SessionActivity } from "../../protocol/lophn-agent/session-activity.ts";
import { failureOfHarness } from "../../protocol/lophn-agent/turn-failure.ts";
import type { WorkflowOrigin } from "../../protocol/workflows/origin.ts";
import {
  ACTIVITY_SOURCES,
  type ActivitySource,
  type SessionActivities,
} from "../agent-sessions/activity.ts";
import type { AgentSessions } from "../agent-sessions/mod.ts";
import type { HarnessRegistry } from "../harness-registry/mod.ts";
import type { PluginHooks } from "../plugins/hooks/mod.ts";
import type { Terminals } from "../terminals/ports.ts";
import {
  cleanAgentTitle,
  resolveTerminalAgent,
  type SavedAgentTitle,
} from "./agent-state.ts";
import { createBackgroundMembers } from "./background.ts";
import type { ReadCodexTitles } from "./codex-title.ts";
import { createCodingSessions } from "./coding-sessions.ts";
import { createTabGui, type TabGuiDeps } from "./gui.ts";
import { createTerminalHolds } from "./hold.ts";
import type { RoutedHook } from "./ingress.ts";
import { createGuiMembers, type HarnessMembers } from "./member.ts";
import { createTitleScanner } from "./osc-title.ts";
import { createPlaces } from "./place.ts";
import type { SavedSessions } from "./saved-sessions.ts";
import { createTabRecords, type SeenWhy } from "./tab-records.ts";
import { createAgentTracker } from "./tracker.ts";
import { createTuiLaunches } from "./tui-launch.ts";

export type TerminalAgentsDeps = {
  terminals: Terminals;
  // 터미널 탭이 알아보고 신호를 읽는 harness(내장과 켜진 plugin의 것)다.
  registry: Pick<HarnessRegistry, "list" | "entry">;
  clock: Clock;
  after(ms: number, run: () => void): () => void;
  every?(ms: number, run: () => void): () => void;
  publish(event: BusEvent): void;
  // 못 본 끝과 push를 정하는 attention. 터미널의 계기와 새 turn·끝의 지우기를 받는다.
  attention(): {
    signal(signal: {
      terminal_ref: string;
      harness: string;
      title: string | null;
      kind: "waiting" | "finished" | "failed";
      active_ms: number | null;
    }): void;
    dismiss(session: string): unknown;
  };
  // 켜진 harness-gui의 탭 전환. 꺼져 있으면 null이다.
  handlers(): AcpTabHandlers | null;
  redact<T>(value: T): T | null;
  tuiLaunchId(): string;
  // session 기록의 주인 port. 탭에서 도는 대화를 기록으로 들여오고 탭에 묶는다.
  sessions: AgentSessions;
  store: SavedSessions;
  images: TabGuiDeps["images"];
  // GUI 탭의 팀원 session(harness wiring). 아직 없으면 null이고 탭은 팀원이 되지 않는다.
  members?(): HarnessMembers | null;
  // 탭이 쥔 기록의 활동을 보고하는 곳(`sessionActivity`). 탭이 GUI면 GUI handle, TUI면 tracker가 출처다.
  activities?: Pick<SessionActivities, "report" | "get">;
  // plugin hook. 아직 서지 않았거나 plugin이 없으면 null이다.
  hooks?(): PluginHooks | null;
  // 묶인 탭이 없는 팀원에게 입력이 왔다. 그 project에 터미널을 열어 GUI로 띄운다(wiring의 `CodingOpen.member`). 연 터미널 참조다.
  openMemberTab?(input: {
    project: string;
    harness: GuiHarness;
    cli_session: string | null;
    workflow_origin?: WorkflowOrigin | null;
    worktree_id?: string | null;
    harness_account: string | null;
    // plugin hook(`session.opening`)이 더한 env와 인자.
    env?: Readonly<Record<string, string>>;
    args?: readonly string[];
  }): Promise<Result<string>>;
  // 그 GUI 탭 팀원의 agent 정의(session이 있으면 그 session의 agent, 없으면 내장 coding_<harness>)가 가진 launch 설정.
  // 그 터미널 탭이 쓰는 Claude Code·Codex 계정의 폴더 env다.
  accountEnv?(terminalRef: string): Readonly<Record<string, string>>;
  // 그 터미널 탭이 띄운 계정 id(null은 기본 로그인). 저장한 session에 남겨 다시 열 때 같은 계정으로 띄운다.
  terminalAccount?(terminalRef: string): string | null;
  memberLaunch?(
    harness: GuiHarness,
    session?: string | null,
  ): HarnessLaunchConfig | undefined;
  // custom harness agent 프로필의 팀원 session이면 그 agent id와 보이는 이름. 내장 coding agent는 null이다.
  memberAgent?(session: string): { id: string; name: string } | null;
  // workflow step 또는 그 팀 자식의 팀원 session이면 원 workflow 출처.
  memberWorkflowOrigin?(session: string): WorkflowOrigin | null;
  /** 열린 GUI 탭이나 background handle이 model 목록을 받았을 때 catalog cache를 공짜로 채운다. */
  onCatalog?(
    harness: GuiHarness,
    cwd: string | undefined,
    result: HarnessCatalogResult,
  ): void;
  ids: { request(): string };
  // 그 터미널에 준 hook env. GUI가 띄운 CLI도 같은 탭으로 hook을 보내게 한다.
  hookEnv(terminalRef: string): Record<string, string>;
  // 사람 터미널에서 foreground로 harness를 처음 알아봤다. hook 설치를 물을 때다.
  identified(harness: string, terminalRef: string): void;
  // resume으로 연 터미널이 쥔 ledger session 전부(`HarnessHold.heartbeat`).
  beat(sessions: readonly string[]): void;
  /** Antigravity conversation summary DB에서 AI 제목을 읽는다. 없거나 비어 있으면 null. */
  readAntigravityTitle?(conversationId: string): string | null;
  readCodexTitles?: ReadCodexTitles;
  /** Antigravity conversation summary DB에서 해당 conversation이 subagent인지 확인한다. */
  isAntigravitySubagent?(conversationId: string): boolean;
  /** Antigravity conversation summary DB에서 주어진 id 중 subagent인 id 집합을 읽는다. */
  readAntigravitySubagentIds?(
    conversationIds: readonly string[],
  ): ReadonlySet<string>;
  log(message: string): void;
};

export function createTerminalAgents(deps: TerminalAgentsDeps) {
  const { terminals } = deps;
  const adapterOf = (harness: string) =>
    deps.registry.entry(harness)?.terminal ?? null;
  const now = () => deps.clock.nowMs();
  const project = (ref: string) => terminals.runtime(ref)?.project;
  const changedSaved = (id: string) =>
    publishStateChanged(deps, deps.clock.now(), [
      { name: "terminal_saved_sessions", id },
    ]);
  // 터미널별 마지막으로 terminals.patch한 통합 agent 직렬화 값과 GUI 탭의 저장된/고정된 제목 캐시.
  const lastPatched = new Map<string, string>();
  const guiSaved = new Map<string, SavedAgentTitle>();
  // 탭 ↔ session 기록. 탭에서 도는 대화(hook이든 GUI handle이든)는 `seenTab`이 기록으로 들여와 탭에 묶는다.
  const records = createTabRecords({ sessions: deps.sessions, log: deps.log });

  function seenTab(
    ref: string,
    harness: string,
    session: string,
    rest: {
      title: string | null;
      name: string | null;
      previous: string | null;
      why: SeenWhy | null;
      fromLaunch?: true;
    },
  ): void {
    const runtime = terminals.runtime(ref);
    if (runtime === null) return;
    void records
      .seen({
        terminal: ref,
        harness: runtimeOfHarness(harness),
        harness_id: session,
        project: runtime.project,
        worktree_id: runtime.worktree_id ?? null,
        cwd: runtime.cwd_at_start,
        folder_ref: runtime.folder_ref,
        account: deps.terminalAccount?.(ref) ?? null,
        // null·빈 문자열·harness 기본 라벨은 아는 제목·이름을 지우지 못한다.
        ...rest,
        title: cleanAgentTitle(rest.title, harness),
        name: cleanAgentTitle(rest.name, harness),
      })
      .then((bound) => {
        if (bound !== null) changedSaved(runtime.project);
      });
  }

  // 그 탭의 기록에 줄 선 입력 수(core의 harness 줄). TUI로 보이면 GUI로 바꿀 때까지, GUI면 turn이 끝나거나 보류가 풀릴 때까지 기다린다.
  const waitingOf = (ref: string) => {
    const session = records.recordOf(ref);
    return session === null ? 0 : (deps.members?.()?.queued?.(session) ?? 0);
  };

  // 탭마다 마지막으로 활동을 보고한 기록. 탭이 기록을 놓거나 다른 기록을 쥐면 앞 기록의 보고를 거둔다.
  const reported = new Map<string, string>();
  function reportActivity(
    ref: string,
    record: string | null,
    source: ActivitySource,
    activity: SessionActivity | null,
  ): void {
    const report = deps.activities?.report;
    if (report === undefined) return;
    const before = reported.get(ref);
    if (before !== undefined && (before !== record || activity === null)) {
      for (const one of ACTIVITY_SOURCES) report(before, one, null);
      reported.delete(ref);
    }
    if (record === null || activity === null) return;
    for (const one of ACTIVITY_SOURCES) {
      report(record, one, one === source ? activity : null);
    }
    reported.set(ref, record);
  }

  function syncTerminalAgent(ref: string): void {
    const runtime = terminals.runtime(ref);
    if (runtime === null) {
      lastPatched.delete(ref);
      reportActivity(ref, null, "tui", null);
      return;
    }
    const tab = gui.tabSessions().find((item) => item.terminal_ref === ref);
    const resolved = resolveTerminalAgent({
      tab,
      trackerAgent: tracker.agentOf(ref),
      saved: guiSaved.get(ref),
    });
    const waiting = resolved === null ? 0 : waitingOf(ref);
    const record = records.recordOf(ref);
    const ended = runtime.state === "exited" || runtime.state === "unknown";
    if (resolved === null || ended) reportActivity(ref, null, "tui", null);
    else if (resolved.source === "gui" && tab !== undefined) {
      reportActivity(ref, record, "acp", tab.activity);
    } else reportActivity(ref, record, "tui", tracker.activityOf(ref));
    const shown =
      resolved === null
        ? resolved
        : {
            ...resolved,
            ...(record === null ? {} : { record }),
            ...(waiting > 0 ? { waiting_messages: waiting } : {}),
          };
    const serialized = JSON.stringify(shown);
    if (lastPatched.get(ref) === serialized) return;
    lastPatched.set(ref, serialized);
    terminals.patch(ref, { agent: shown });
  }

  const tracker = createAgentTracker({
    harnessOfProcess: (argv) =>
      harnessOfProcess(
        argv,
        deps.registry.list().map((one) => one.terminal),
      ),
    sessionOfProcess: (harness, argv) => {
      const adapter = adapterOf(harness);
      return adapter === null ? null : sessionOfProcess(adapter, argv);
    },
    launchArgsOfProcess: (harness, argv) => {
      const adapter = adapterOf(harness);
      return adapter === null
        ? []
        : launchArgsOfProcess(harness, argv, adapter);
    },
    interruptKeys: (harness) => adapterOf(harness)?.interrupt_keys ?? [],
    signalOf: (harness, event, payload) => {
      const adapter = adapterOf(harness);
      return adapter === null ? null : hookSignalOf(adapter, event, payload);
    },
    runtimeOf: (ref) => terminals.runtime(ref) ?? undefined,
    publish: (runtime) => syncTerminalAgent(runtime.terminal_ref),
    now,
    after: deps.after,
    notify(notice) {
      const runtime = terminals.runtime(notice.terminal_ref);
      if (
        runtime === null ||
        !(
          runtime.project === HOME_TERMINAL_PROJECT ||
          runtime.project.startsWith("prj_")
        )
      ) {
        return;
      }
      deps.publish({
        type: "TerminalAgentSignaled",
        subject: `terminal:${notice.terminal_ref}`,
        at: deps.clock.now(),
        payload: {
          terminal: notice.terminal_ref,
          project: runtime.project,
          harness: notice.harness,
          kind: notice.kind === "permission" ? "waiting" : notice.kind,
          name: runtime.tab_name ?? null,
          body: notice.body ?? null,
        },
      } as BusEvent);
    },
    // 제목은 단일 통합 agent 상태(`runtime.agent`)에서 읽는다.
    signal(info) {
      const agent = terminals.runtime(info.terminal_ref)?.agent;
      deps.attention().signal({
        ...info,
        title: agent?.name ?? agent?.title ?? info.title,
      });
      // TUI에서 끝난 turn은 그 기록의 마지막 종료 결과다. GUI handle이 있는 탭은 handle이 알린다(`member.ts`).
      const record = records.recordOf(info.terminal_ref);
      if (
        info.kind === "waiting" ||
        record === null ||
        gui.current(info.terminal_ref) !== null
      ) {
        return;
      }
      const failed = info.kind === "failed";
      void deps
        .members?.()
        ?.noteTurnEnd?.(
          record,
          failed ? "failed" : "completed",
          failed
            ? failureOfHarness({ code: "turn_failed", message: "" })
            : null,
        );
    },
    dismiss: (ref) => void deps.attention().dismiss(ref),
    identified: deps.identified,
    ...(deps.isAntigravitySubagent === undefined
      ? {}
      : { isAntigravitySubagent: deps.isAntigravitySubagent }),
    sessionSeen(info) {
      if (
        info.harness === "antigravity" &&
        deps.isAntigravitySubagent?.(info.session) === true
      ) {
        return;
      }
      // GUI handle이 있는 탭은 handle이 대화를 알린다(GUI가 띄운 CLI의 hook도 같은 탭으로 오지만 id가 바뀐 까닭은 handle 쪽이 안다).
      if (gui.current(info.terminal_ref) !== null) return;
      seenTab(info.terminal_ref, info.harness, info.session, info);
    },
    turn: (ref, kind) =>
      kind === "started" ? places.started(ref) : places.ended(ref),
    // TUI의 대화가 끝났다. 탭은 그 기록을 놓는다(안 놓으면 그 기록으로 온 입력이 탭이 끝날 때까지 줄에서 기다린다). GUI handle이 있는 탭은 handle이 쥔다.
    ended(ref) {
      if (gui.current(ref) === null) records.release(ref);
    },
    async lookupSession(info) {
      const runtime = terminals.runtime(info.terminal_ref);
      if (runtime === null) return null;
      const saved = await deps.store.list(runtime.project);
      const found = saved.find(
        (item) =>
          item.harness === info.harness &&
          item.external_session === info.session,
      );
      if (found?.pinned) {
        return { title: found.title, name: found.name, pinned: true };
      }
      let externalName: string | null = null;
      if (info.harness === "antigravity") {
        externalName = deps.readAntigravityTitle?.(info.session) ?? null;
      } else if (
        info.harness === "codex" &&
        deps.readCodexTitles !== undefined
      ) {
        const names = await deps.readCodexTitles(
          deps.terminalAccount?.(info.terminal_ref) ?? null,
          new Set([info.session]),
        );
        externalName = names.get(info.session) ?? null;
      }
      if (found === undefined && externalName === null) return null;
      const name = externalName ?? found?.name ?? null;
      return {
        title: found?.title ?? null,
        name,
        pinned: false,
        persist:
          externalName !== null && externalName !== (found?.name ?? null),
      };
    },
  });

  const alive = (ref: string) => {
    const runtime = terminals.runtime(ref);
    return runtime === null ||
      runtime.state === "exited" ||
      runtime.state === "unknown"
      ? undefined
      : runtime;
  };
  const written = (done: Result<void>) => {
    if (!done.ok) throw new Error(done.error.message);
  };

  const launches = createTuiLaunches({
    newId: deps.tuiLaunchId,
    generation: (ref) => alive(ref)?.generation,
    type: (ref, text, generation) =>
      terminals.write(ref, text, { human: false, generation }),
    after: deps.after,
    started(ref, harness, argv, session, cwd) {
      if (session !== null) tracker.expectResume(ref, harness, session);
      tracker.foreground(ref, argv, { harness, cwd });
    },
    ended: (ref) => tracker.foreground(ref, null),
  });

  const isMemberTab = (ref: string) => {
    const where = project(ref);
    return (
      where === HOME_TERMINAL_PROJECT || where?.startsWith("prj_") === true
    );
  };

  const gui = createTabGui({
    registry: deps.registry,
    handlers: deps.handlers,
    ids: deps.ids,
    terminals: {
      runtime(ref) {
        const runtime = alive(ref);
        return runtime === undefined
          ? undefined
          : { cwd: runtime.cwd_at_start, generation: runtime.generation };
      },
      hookEnv: deps.hookEnv,
      tui: (ref) => tracker.tuiOf(ref),
      async type(ref, text) {
        written(await terminals.write(ref, text, { human: false }));
      },
      launch: launches.launch,
      managedTui: launches.managed,
      onForegroundExit: (ref, listener) =>
        tracker.onForegroundExit(ref, listener),
    },
    images: deps.images,
    // Home과 project 터미널의 GUI 탭이 팀원이다.
    member: (ref, harness) => {
      if (!isMemberTab(ref)) return null;
      const session = records.recordOf(ref);
      const launch = deps.memberLaunch?.(harness, session);
      return {
        ...(launch === undefined ? {} : { launch }),
      };
    },
    ...(deps.accountEnv === undefined ? {} : { accountEnv: deps.accountEnv }),
    log: deps.log,
    changed(ref) {
      if (ref !== undefined) syncTerminalAgent(ref);
      coding.changed();
    },
  });

  const members = createGuiMembers({
    members: () => deps.members?.() ?? null,
    records,
    after: deps.after,
    ...(deps.hooks === undefined ? {} : { hooks: deps.hooks }),
    openTerminal: (input) =>
      deps.openMemberTab?.(input) ??
      Promise.resolve(
        err({ code: "unavailable", message: "tabs cannot be opened yet" }),
      ),
    closeTerminal(ref) {
      const runtime = alive(ref);
      if (runtime === undefined) return;
      void terminals.close(ref, runtime.generation).then((done) => {
        if (!done.ok)
          deps.log(`gui member: tab not closed: ${done.error.message}`);
      });
    },
    projectOf: (ref) => (isMemberTab(ref) ? (project(ref) ?? null) : null),
    worktreeOf: (ref) => terminals.runtime(ref)?.worktree_id ?? null,
    onChanged: () => coding.changed(),
    onWaiting(session) {
      const ref = records.tabOf(session);
      if (ref === null) return;
      syncTerminalAgent(ref);
      coding.recordChanged(ref);
    },
    log: deps.log,
  });

  // 자리 → agent. TUI로 도는 탭의 turn 상태도 여기서 든다(GUI handle이 있는 탭은 member가 알린다).
  const places = createPlaces({
    members: () => deps.members?.() ?? null,
    records,
    guiOwns: (ref) => gui.current(ref) !== null,
  });

  const background = createBackgroundMembers({
    members: () => deps.members?.() ?? null,
    handlers: deps.handlers,
    ...(deps.activities === undefined ? {} : { activities: deps.activities }),
    after: deps.after,
    ...(deps.hooks === undefined ? {} : { hooks: deps.hooks }),
    every:
      deps.every ??
      ((ms, runLater) => {
        const timer = setInterval(runLater, ms);
        timer.unref?.();
        return () => clearInterval(timer);
      }),
    ...(deps.onCatalog === undefined ? {} : { onCatalog: deps.onCatalog }),
    log: deps.log,
  });

  const coding = createCodingSessions({
    registry: deps.registry,
    clock: deps.clock,
    terminals,
    recordOf: records.recordOf,
    sessions: deps.sessions,
    activityOf: (session) => deps.activities?.get(session) ?? null,
    gui,
    after: deps.after,
    publish: deps.publish,
    redact: deps.redact,
    agentOf: (ref) => {
      const session = records.recordOf(ref);
      return session === null ? null : (deps.memberAgent?.(session) ?? null);
    },
    coreQueue: (record) => ({
      held: deps.members?.()?.held?.(record) ?? false,
      inputs: deps.members?.()?.queuedInputs?.(record) ?? [],
    }),
    workflowOriginOf: (ref) => {
      const session = records.recordOf(ref);
      return session === null
        ? null
        : (deps.memberWorkflowOrigin?.(session) ?? null);
    },
  });

  // 탭이 대화(기록)에 묶이거나 다른 기록으로 바뀌면 목록의 `session` 칸이 바뀐다.
  const offBound = records.onBound(({ terminal }) => {
    syncTerminalAgent(terminal);
    coding.changed();
  });

  const holds = createTerminalHolds({
    onForegroundExit: (ref, listener) =>
      tracker.onForegroundExit(ref, listener),
    beat: deps.beat,
  });

  // 제목은 터미널마다 chunk 경계를 넘어 이어 읽는다.
  const titleScanners = new Map<string, (chunk: string) => string | null>();
  const guiNotes = new Set<() => void>();
  const offs = [
    terminals.useEnv((input) => ({
      env: {},
      opened(runtime) {
        if (runtime !== null && input.resume !== undefined) {
          tracker.expectResume(
            runtime.terminal_ref,
            input.resume.harness,
            input.resume.external_session,
          );
        }
      },
    })),
    gui.onHandle((handle) => {
      if (handle.sideChat === undefined) members.opened(handle);
    }),
    gui.onHandle((handle) => {
      if (handle.sideChat !== undefined) return;
      let lastNoted = "";
      let lastModels: unknown = null;
      let lastModel: unknown = null;
      let hydratedSession: string | null = null;
      let titleTimer: (() => void) | null = null;
      const cancelTitleTimer = () => {
        titleTimer?.();
        titleTimer = null;
      };
      const observeCatalog = () => {
        const session = handle.state().session;
        if (
          session === null ||
          !Array.isArray(session.models) ||
          session.models.length === 0 ||
          (session.models === lastModels && session.model === lastModel)
        ) {
          return;
        }
        lastModels = session.models;
        lastModel = session.model;
        const cwd =
          terminals.runtime(handle.terminal)?.cwd_at_start ?? handle.cwd;
        deps.onCatalog?.(handle.harness, cwd || undefined, {
          models: session.models,
          defaults: {
            model: session.model?.model ?? null,
            options: session.model?.options ?? {},
          },
        });
      };
      const hydrateSaved = (cliSession: string) => {
        const runtime = terminals.runtime(handle.terminal);
        if (runtime === null) return;
        const projectRef = runtime.project;
        void deps.store
          .list(projectRef)
          .then((savedList) => {
            if (closed) return;
            if (handle.state().session?.cli_session !== cliSession) return;
            const found = savedList.find(
              (item) =>
                item.harness === handle.harness &&
                item.external_session === cliSession,
            );
            const externalName =
              !found?.pinned && handle.harness === "antigravity"
                ? (deps.readAntigravityTitle?.(cliSession) ?? null)
                : null;
            if (found !== undefined || externalName !== null) {
              guiSaved.set(handle.terminal, {
                harness: handle.harness,
                session: cliSession,
                title: found?.title ?? null,
                name: found?.pinned
                  ? found.name
                  : (externalName ?? found?.name ?? null),
                pinned: found?.pinned ?? false,
              });
              syncTerminalAgent(handle.terminal);
              coding.changed();
            }
            if (
              externalName !== null &&
              !found?.pinned &&
              externalName !== (found?.name ?? null)
            ) {
              seenTab(handle.terminal, handle.harness, cliSession, {
                title: found?.title ?? null,
                name: externalName,
                previous: null,
                why: null,
              });
            }
          })
          .catch(() => {});
      };
      const noteFromState = () => {
        observeCatalog();
        const session = handle.state().session;
        const cliSession = session?.cli_session ?? null;
        if (cliSession === null) return;
        if (
          handle.harness === "antigravity" &&
          deps.isAntigravitySubagent?.(cliSession) === true
        ) {
          return;
        }
        // CLI session id가 바뀌었다. 바꾸라고 시킨 일(fork·rewind·다른 session 열기·`/new`)이 그 까닭이다.
        const changed = cliSession !== hydratedSession;
        const previous = changed ? hydratedSession : null;
        const why = changed ? gui.takeWhy(handle.terminal) : null;
        if (changed) {
          cancelTitleTimer();
          hydratedSession = cliSession;
          hydrateSaved(cliSession);
        }
        const title = cleanAgentTitle(session?.title, handle.harness);
        const key = `${cliSession}\0${title ?? ""}`;
        if (key === lastNoted) return;
        lastNoted = key;
        seenTab(handle.terminal, handle.harness, cliSession, {
          title,
          name: title,
          previous,
          why,
        });
      };
      let detach: (() => void) | undefined;
      let closed = false;
      detach = handle.attach({
        snapshot: () => {
          noteFromState();
          syncTerminalAgent(handle.terminal);
          coding.changed();
        },
        update(update) {
          if (
            update.type === "session_changed" ||
            update.type === "session_reset"
          ) {
            noteFromState();
            syncTerminalAgent(handle.terminal);
          } else if (
            update.type === "turn_ended" &&
            handle.harness === "antigravity"
          ) {
            const cliSession = handle.state().session?.cli_session ?? null;
            if (cliSession !== null) {
              cancelTitleTimer();
              titleTimer = deps.after(2000, () => {
                titleTimer = null;
                if (!closed) hydrateSaved(cliSession);
              });
            }
          }
        },
        closed() {
          closed = true;
          cancelTitleTimer();
          guiSaved.delete(handle.terminal);
          if (detach !== undefined) guiNotes.delete(detach);
        },
      });
      if (!closed) guiNotes.add(detach);
    }),
    () => {
      for (const off of guiNotes) off();
      guiNotes.clear();
    },
    terminals.onOutput((chunks) => {
      for (const chunk of chunks) {
        let scan = titleScanners.get(chunk.terminal_ref);
        if (scan === undefined) {
          scan = createTitleScanner();
          titleScanners.set(chunk.terminal_ref, scan);
        }
        const title = scan(chunk.chunk);
        if (title !== null) tracker.screenTitle(chunk.terminal_ref, title);
      }
    }),
    terminals.onForeground((change) => {
      if (
        terminals.runtime(change.terminal_ref)?.generation !== change.generation
      )
        return;
      if (!launches.foreground(change.terminal_ref, change.argv)) {
        tracker.foreground(
          change.terminal_ref,
          change.argv,
          undefined,
          change.pid,
        );
      }
    }),
    terminals.onHumanInput((ref, text) => {
      members.humanInput(ref);
      tracker.humanInput(ref, text);
    }),
    terminals.onRuntime((runtime) => {
      launches.terminalChanged(runtime.terminal_ref);
      gui.terminalChanged(runtime);
      if (runtime.state === "exited" || runtime.state === "unknown") {
        titleScanners.delete(runtime.terminal_ref);
        guiSaved.delete(runtime.terminal_ref);
        members.terminalEnded(runtime.terminal_ref);
        tracker.gone(runtime.terminal_ref);
        places.ended(runtime.terminal_ref);
        holds.release(runtime.terminal_ref);
        syncTerminalAgent(runtime.terminal_ref);
        lastPatched.delete(runtime.terminal_ref);
      }
      coding.changed();
    }),
  ];

  return {
    coding,
    holds,
    members,
    background,
    /** 그 탭이 쥔(또는 core가 그 탭을 위해 예약한) session 기록 `ses_`. 없으면 null. */
    recordOf: records.recordOf,
    tabOf: records.tabOf,
    /** 그 기록이 TUI로 보이는 탭에 묶여 있다. 그동안 온 입력은 줄에 남고 탭이 GUI로 바뀌어야 전달된다. */
    heldByTui(session: string): boolean {
      const ref = records.tabOf(session);
      return ref !== null && gui.current(ref) === null;
    },

    // 터미널 hook socket의 줄 하나(`lophn-gui` 밖).
    hook(hook: RoutedHook): void {
      tracker.hook(
        hook.terminal_ref,
        hook.harness,
        hook.event,
        hook.payload,
        hook.pid,
      );
    },
    launchTui: launches.accept,
    // 탭에서 친 `<harness> gui`.
    guiRequest(hook: RoutedHook): void {
      void gui.request(hook);
    },
    // extension이 연 ACP handle(`acpOpened`).
    opened: gui.opened,
    sideChatSource: gui.sideChatSource,
    openSideChat: gui.openSideChat,

    // 저장한 session을 시작한 계정(`terminals/open`의 resume이 같은 계정으로 띄운다).
    savedAccount: (input: {
      project: string;
      harness: string;
      external_session: string;
    }) => deps.store.accountOf(input),

    async savedSessions(
      projectRef: string,
    ): Promise<{ sessions: TerminalAgentSession[] }> {
      const sessions = await deps.store.list(projectRef, true);
      if (deps.readAntigravitySubagentIds === undefined) {
        return { sessions };
      }
      const agyIds = sessions
        .filter((item) => item.harness === "antigravity")
        .map((item) => item.external_session);
      if (agyIds.length === 0) return { sessions };
      const subagents = deps.readAntigravitySubagentIds(agyIds);
      if (subagents.size === 0) return { sessions };
      return {
        sessions: sessions.filter(
          (item) =>
            item.harness !== "antigravity" ||
            !subagents.has(item.external_session),
        ),
      };
    },
    async renameSaved(input: {
      project: string;
      harness: string;
      external_session: string;
      name: string | null;
    }): Promise<Result<{ sessions: TerminalAgentSession[] }>> {
      const saved = await deps.store.list(input.project);
      if (
        !saved.some(
          (one) =>
            one.harness === input.harness &&
            one.external_session === input.external_session,
        )
      ) {
        return err({
          code: "not_found",
          message: "no such saved coding agent session in this project",
        });
      }
      try {
        const sessions = await deps.store.rename(input);
        tracker.renameSession(
          input.harness,
          input.external_session,
          input.name,
        );
        const updated = sessions.find(
          (one) =>
            one.harness === input.harness &&
            one.external_session === input.external_session,
        );
        for (const tab of gui.tabSessions()) {
          if (
            tab.harness === input.harness &&
            tab.cli_session === input.external_session
          ) {
            guiSaved.set(tab.terminal_ref, {
              harness: input.harness,
              session: input.external_session,
              title: updated?.title ?? null,
              name: updated?.name ?? null,
              pinned: updated?.pinned ?? false,
            });
            syncTerminalAgent(tab.terminal_ref);
          }
        }
        coding.changed();
        changedSaved(input.project);
        return ok({ sessions });
      } catch (cause) {
        return err({
          code: "unavailable",
          message: `the saved session could not be written: ${String(cause)}`,
        });
      }
    },

    // 앱이 멈춘 터미널 session의 coding agent를 그 harness의 끊기 key로 끊는다. 사람이 같은 key를 친 것과 같아서 tracker가 다음
    // hook까지 상태를 모르게 둔다(안 그러면 목록이 running으로 남는다). key가 없는 harness는 unavailable이다.
    async interrupt(ref: string): Promise<Result<void>> {
      const harness = alive(ref)?.agent?.harness;
      if (harness === undefined || project(ref) === undefined) {
        return err({
          code: "not_found",
          message: "no coding agent runs in that terminal",
        });
      }
      const key = adapterOf(harness)?.interrupt_keys[0];
      if (key === undefined) {
        return err({
          code: "unavailable",
          message: `${harness} has no key that interrupts its turn`,
        });
      }
      const done = await terminals.write(
        ref,
        key === "escape" ? "\x1b" : "\x03",
        { human: true },
      );
      return done.ok ? ok(undefined) : done;
    },

    /** 그 자리(탭 `trm_`, 기록 `ses_`)가 turn 중인 harness면 agent 자격, 아니면 null. control connect가 부른다. */
    agentToken: places.token,

    stop(): void {
      for (const off of offs) off();
      launches.stop();
      void background.stop();
      members.stop();
      offBound();
      coding.stop();
      gui.stop();
    },
  };
}

export type TerminalAgents = ReturnType<typeof createTerminalAgents>;
