// harness-gui 입구. 터미널 탭의 `<harness> gui`(`onTab.gui`), 터미널 없는 background 실행(`terminal: null`),
// GUI ↔ TUI toggle(`onTab.tui`)을 받아 harness의 adapter로 ACP session 하나를 연다.
// 어느 process를 끄고 띄우는지는 adapter의 `handoff`가 정한다(`protocol/acp/gui-session.ts`의 `HarnessGuiAdapter` toggle 흐름). 이 file이 그 순서를 지킨다.
import type { Clock } from "../../base/clock.ts";
import type { IdSource } from "../../base/id.ts";
import { err, type Result } from "../../base/result.ts";
import { redactCredentials } from "../../base/telemetry/log.ts";
import type {
  AcpLaunchTerminal,
  AcpSessionHandle,
  AcpTabRequest,
  AcpTerminal,
  CliSpawn,
  CliSessionAction,
  ExtensionAcp,
} from "../../protocol/acp/mod.ts";
import {
  HARNESS_GUI_ADAPTERS,
  type HarnessGuiAdapter,
  type HarnessGuiCarry,
  type HarnessGuiRun,
} from "./adapter.ts";
import { receivedSends } from "./received.ts";

export {
  HARNESS_GUI_ADAPTERS,
  type HarnessGuiAdapter,
  type HarnessGuiCarry,
  type HarnessGuiRun,
};

export type HarnessGuiDeps = {
  // 그 harness의 GUI adapter다(core의 `HarnessRegistry`). 없으면 null이다.
  adapterOf(harness: string): HarnessGuiAdapter | null;
  acp: ExtensionAcp;
  spawn: CliSpawn;
  clock: Clock;
  ids: IdSource;
};

// TUI를 끄는 데 걸리는 시간의 상한. SIGKILL은 보내지 않는다(대화 기록을 덜 쓴 채 끊지 않는다).
const EXIT_WAIT_MS = 5000;
// GUI → TUI에서 CLI의 `stop()`을 기다리는 시간의 상한.
const STOP_WAIT_MS = 8000;

const EXIT_TIMEOUT = {
  code: "unavailable",
  message: "The coding agent did not exit in 5 seconds.",
} as const;

function within<T>(ms: number, work: Promise<T>, otherwise: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(otherwise), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(otherwise);
      },
    );
  });
}

/** 실행 중인 ACP handle 하나(탭 GUI 또는 background). `run`은 adapter가 시작을 마친 뒤에야 있다. */
type Tab = {
  terminal: AcpLaunchTerminal | null;
  request: AcpTabRequest;
  transition: boolean;
  clientSession: string | null;
  adapter: HarnessGuiAdapter;
  session: AcpSessionHandle;
  run: HarnessGuiRun | null;
  closed: boolean;
  /** shared run이 마지막으로 본 CLI session id. 바뀌면 TUI client를 새 id로 다시 붙인다. */
  seen: string | null;
};

export function startHarnessGui(ctx: HarnessGuiDeps): () => void {
  const tabs = new Map<string, Tab>();
  // key(terminal id 또는 background key) → 끝난 run이 넘긴 값. handle은 toggle과 resume마다 새로 열리므로 key에 둔다. 작은 값이라 닫혀도 남긴다.
  const carried = new Map<string, HarnessGuiCarry>();
  const keepCarry = (key: string, run: HarnessGuiRun | null) => {
    const carry = run?.carry?.();
    if (carry !== undefined) carried.set(key, carry);
  };

  function fail(
    session: AcpSessionHandle,
    error: { code: string; message: string },
  ) {
    // handle은 열어 두고 오류를 끝난 turn으로 보인다. 닫는 것(TUI로 돌아가기나 background 정리)은 부른 쪽이다.
    session.publish({
      type: "turn_ended",
      turn: ctx.ids.newId("trn"),
      at: new Date(ctx.clock.now()).toISOString(),
      outcome: "failed",
      active_ms: null,
      error,
      messages: [],
      seq: 1,
    });
  }

  function exited(terminal: AcpTerminal): Promise<boolean> {
    return new Promise((resolve) => {
      let off: (() => void) | undefined;
      const timer = setTimeout(() => {
        off?.();
        resolve(false);
      }, EXIT_WAIT_MS);
      off = terminal.onForegroundExit(() => {
        clearTimeout(timer);
        off?.();
        resolve(true);
      });
      // 이미 shell이면 떠남을 기다릴 필요가 없다.
      if (terminal.state() === "shell") {
        clearTimeout(timer);
        off();
        resolve(true);
      }
    });
  }

  async function stopTui(
    adapter: HarnessGuiAdapter,
    terminal: AcpLaunchTerminal,
  ) {
    return within(
      EXIT_WAIT_MS,
      (async () => {
        const managed = terminal.managedTui();
        if (managed !== null) {
          const stopped = await managed.stop();
          if (!stopped.ok) return stopped.error;
          return terminal.state() === "shell"
            ? null
            : {
                code: "conflict",
                message:
                  "A different coding agent is running in this terminal.",
              };
        }
        if (terminal.state() === "shell") return null;
        const ended = await adapter.exitTui(terminal);
        if (!ended.ok) return ended.error;
        return (await exited(terminal)) ? null : EXIT_TIMEOUT;
      })(),
      EXIT_TIMEOUT,
    );
  }

  // shared run의 session id가 바뀌면 옛 client를 끝내고 최신 session에 다시 붙인다.
  async function followSession(tab: Tab): Promise<void> {
    const { run, terminal } = tab;
    if (run === null || terminal === null || tab.closed || tab.transition)
      return;
    const id = run.sessionId();
    if (id === null || id === tab.seen) return;
    tab.seen = id;
    if (
      tab.clientSession === null ||
      tab.clientSession === id ||
      terminal.managedTui() === null
    )
      return;
    tab.transition = true;
    try {
      const error = await stopTui(tab.adapter, terminal);
      if (error !== null || tab.closed) return;
      const command = run.tuiCommand();
      tab.seen = run.sessionId();
      if (!("reason" in command)) {
        const launched = await terminal.launch(command, tab.seen);
        if (launched.ok) tab.clientSession = tab.seen;
      }
    } finally {
      tab.transition = false;
    }
  }

  async function gui(request: AcpTabRequest): Promise<void> {
    const { terminal, harness } = request;
    const key = request.key ?? terminal?.id;
    const cwd = request.cwd ?? terminal?.cwd;
    if (key === undefined || cwd === undefined) {
      throw new Error("background harness request needs key and cwd");
    }
    const adapter = ctx.adapterOf(harness);
    const { finishOpening, ...session } = ctx.acp.open({
      terminal,
      ...(request.key === undefined ? {} : { key: request.key }),
      harness,
      title: harness,
      ...(request.sideChat === undefined ? {} : { sideChat: request.sideChat }),
      handoff: adapter?.handoff ?? "restart",
    });
    // plugin을 끈 사이처럼 GUI가 서지 않은 harness다. handle은 열어 두고 까닭을 끝난 turn으로 보인다.
    if (adapter === null) {
      fail(session, {
        code: "unavailable",
        message: `harness ${harness} has no GUI`,
      });
      finishOpening();
      return;
    }
    const tab: Tab = {
      terminal,
      request,
      clientSession: null,
      transition: false,
      adapter,
      session,
      run: null,
      closed: false,
      seen: request.resume ?? null,
    };
    tabs.set(key, tab);
    session.onClose(() => {
      tab.closed = true;
      if (tabs.get(key) === tab) tabs.delete(key);
      const run = tab.run;
      tab.run = null;
      if (request.sideChat === undefined) keepCarry(key, run);
      // 닫힌 handle이라 오류를 보일 곳이 없다.
      run?.stop().catch(() => {});
    });

    try {
      // TUI가 foreground에 있으면(TUI → GUI) 먼저 끈다. 한 session을 두 process가 같이 쓰지 않는다.
      // tracker가 TUI를 떠나면 session id를 잊으므로 `resume`은 요청이 이미 들고 있다.
      if (terminal !== null) {
        const error = await stopTui(adapter, terminal);
        if (error !== null) return fail(session, error);
      }
      if (tab.closed) return;

      const carry = request.carry ?? carried.get(key);
      const started = await adapter.start({
        terminal,
        cwd,
        ...(request.resume === undefined ? {} : { resume: request.resume }),
        ...(request.forkFrom === undefined
          ? {}
          : { forkFrom: request.forkFrom }),
        ...(request.sideChat === undefined
          ? {}
          : { sideChat: request.sideChat }),
        ...(request.args === undefined ? {} : { args: request.args }),
        ...(carry === undefined ? {} : { carry }),
        ...(request.launch === undefined ? {} : { launch: request.launch }),
        ...(request.member === undefined ? {} : { member: request.member }),
        session: receivedSends({
          ...session,
          publish(update) {
            session.publish(update);
            if (adapter.handoff === "shared" && terminal !== null)
              void followSession(tab).catch(() => {});
          },
          ...(session.commit === undefined
            ? {}
            : {
                commit(updates) {
                  session.commit!(updates);
                  if (adapter.handoff === "shared" && terminal !== null)
                    void followSession(tab).catch(() => {});
                },
              }),
        }),
        // env는 (spawn이 얹는 login shell) < 탭의 hook env < 요청 env(background 자격·session) < adapter가 바꾸는 칸 순서다.
        // 탭의 hook env 덕에 GUI가 띄운 CLI의 hook도 같은 탭으로 와서 GUI turn 동안에도 탭의 상태 점이 맞는다.
        env: { ...terminal?.env, ...request.env },
        spawn: ctx.spawn,
        clock: ctx.clock,
        ids: ctx.ids,
      });
      if (!started.ok) return fail(session, started.error);
      // 시작하는 동안 handle이 닫혔다.
      if (tab.closed) return void started.value.stop().catch(() => {});
      tab.run = started.value;
      tab.seen = started.value.sessionId() ?? tab.seen;
    } catch (cause) {
      // adapter가 던진 것은 예상하지 못한 것이다. handle을 빈 GUI로 두지 않고 turn 오류로 보인다.
      fail(session, {
        code: "internal",
        message: redactCredentials(
          cause instanceof Error ? cause.message : String(cause),
        ),
      });
    } finally {
      finishOpening();
    }
  }

  async function tui(terminalId: string): Promise<void> {
    const tab = tabs.get(terminalId);
    if (tab === undefined || tab.terminal === null) return;
    if (tab.transition)
      throw new Error("The terminal is already switching sessions.");
    const { run, terminal } = tab;
    const restart = tab.adapter.handoff === "restart";
    if (run === null) {
      tab.session.close();
      return;
    }
    let command = run.tuiCommand();
    if ("reason" in command) throw new Error(command.reason);

    tab.transition = true;
    try {
      if (terminal.managedTui() !== null) {
        if (restart || tab.clientSession === null) {
          throw new Error(
            "A coding agent is already running in this terminal.",
          );
        }
        if (tab.clientSession === run.sessionId()) return;
        const error = await stopTui(tab.adapter, terminal);
        if (error !== null) throw new Error(error.message);
        if (tab.closed) return;
        command = run.tuiCommand();
      }
      if (terminal.state() !== "shell") {
        throw new Error(
          "A different coding agent is running in this terminal.",
        );
      }
      if (restart) {
        keepCarry(terminalId, run);
        let stopFailure = "The coding agent did not stop in 8 seconds.";
        const stopped = await within(
          STOP_WAIT_MS,
          run.stop().then(
            () => true,
            (cause) => {
              stopFailure = redactCredentials(
                cause instanceof Error ? cause.message : String(cause),
              );
              return false;
            },
          ),
          false,
        );
        if (!stopped) throw new Error(stopFailure);
        if (tab.closed) return;
        tab.run = null;
        command = run.tuiCommand();
      }

      const id = run.sessionId();
      const error =
        "reason" in command
          ? command.reason
          : await terminal
              .launch(command, id)
              .then((result) => (result.ok ? null : result.error.message));
      if (tab.closed) return;
      if (error !== null) {
        if (restart) {
          // The GUI process has exited. Resume its session in chat if the shell could not start the TUI.
          await gui({ ...tab.request, ...(id === null ? {} : { resume: id }) });
        }
        throw new Error(error);
      }
      if (restart) tab.session.close();
      else tab.clientSession = id;
    } finally {
      tab.transition = false;
    }
  }

  const running = (terminalId: string) =>
    tabs.get(terminalId)?.run?.running() ?? null;
  function activeGuiSessionIds(harness: string) {
    return new Set(
      [...tabs.values()]
        .filter((tab) => !tab.closed && tab.request.harness === harness)
        .map((tab) => tab.run?.sessionId()),
    );
  }

  const sessions = async (terminalId: string) => {
    const tab = tabs.get(terminalId);
    if (tab === undefined) return [];
    const rows = (await tab.run?.sessions?.()) ?? [];
    const active = activeGuiSessionIds(tab.request.harness);
    return rows.map((row) =>
      active.has(row.id) && row.actions?.includes("archive")
        ? {
            ...row,
            actions: row.actions.filter((action) => action !== "archive"),
          }
        : row,
    );
  };

  async function sessionAction(
    terminalId: string,
    action: CliSessionAction,
  ): Promise<Result<null>> {
    const tab = tabs.get(terminalId);
    const run = tab?.run;
    if (
      tab === undefined ||
      run?.sessionAction === undefined ||
      run.sessions === undefined
    ) {
      return err({
        code: "unavailable",
        message: "Session actions are unavailable.",
      });
    }
    const entry = (await run.sessions()).find(
      (one) => one.id === action.session,
    );
    if (entry === undefined) {
      return err({
        code: "not_found",
        message: "That session is no longer in this list.",
      });
    }
    if (
      tab.closed ||
      tab.transition ||
      tabs.get(terminalId)?.run !== run ||
      !entry.actions?.includes(action.type) ||
      (action.type === "archive" &&
        activeGuiSessionIds(tab.request.harness).has(action.session))
    ) {
      return err({
        code: "conflict",
        message: "That action is no longer available.",
      });
    }
    return run.sessionAction(action);
  }
  const rewindPreview = async (terminalId: string, message: string) =>
    (await tabs.get(terminalId)?.run?.rewindPreview?.(message)) ?? null;
  const mentionItems = async (
    terminalId: string,
    query: string,
    limit: number,
  ) => {
    try {
      return (
        (await tabs.get(terminalId)?.run?.mentionItems?.(query, limit)) ?? []
      );
    } catch {
      return [];
    }
  };
  const offTab = ctx.acp.onTab({
    gui,
    tui,
    sideChatCarry: (terminalId) => tabs.get(terminalId)?.run?.carry?.(),
    running,
    sessions,
    sessionAction,
    rewindPreview,
    mentionItems,
  });
  return () => {
    offTab();
    for (const tab of [...tabs.values()]) tab.session.close();
  };
}
