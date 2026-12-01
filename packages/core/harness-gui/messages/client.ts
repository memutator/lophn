import type { Clock } from "../../../base/clock.ts";
import type { IdSource } from "../../../base/id.ts";
import { ok, type Result } from "../../../base/mod.ts";
import type {
  AcpCliSession,
  AcpRewindPreview,
  AcpSessionHandle,
  AcpTerminal,
  HarnessCatalogResult,
  HarnessGuiAdapter,
  HarnessGuiCarry,
  HarnessGuiRun,
  MentionCandidate,
  TuiCommand,
} from "../../../protocol/acp/mod.ts";
import {
  HARNESS_ASK_MS,
  type HarnessBackendMessage,
  type HarnessRegister,
  type HarnessTerminalInfo,
} from "../../../protocol/plugins/harness.ts";
import type { HarnessEndpoint } from "./endpoint.ts";

// core 쪽 끝: 메시지로 닿는 harness를 `HarnessGuiAdapter`로 보인다. `harness-gui/index.ts`는 내장과 plugin harness를 구별하지 않는다.
export type HarnessClient = HarnessGuiAdapter & {
  // backend가 멈췄다. 열린 run마다 그 오류로 끝난 turn을 handle에 내고 run 표를 비운다(handle은 닫지 않는다).
  dispose(error: { code: "unavailable" | "internal"; message: string }): void;
};

type Entry = {
  session: AcpSessionHandle;
  clock: Clock;
  ids: IdSource;
  unwatch: () => void;
  // core가 동기로 읽는 값. harness 쪽이 `harness.run`으로 민 마지막 것이다.
  sessionId: string | null;
  tuiCommand: TuiCommand;
  running: { turn: boolean; tasks: number };
  carry: HarnessGuiCarry | null;
};

type Run = Extract<HarnessBackendMessage, { type: "harness.run" }>;

function infoOf(terminal: AcpTerminal): HarnessTerminalInfo {
  return {
    id: terminal.id,
    cwd: terminal.cwd,
    harness: terminal.harness,
    env: { ...terminal.env },
    state: terminal.state(),
    session_id: terminal.sessionId(),
  };
}

export function harnessClient(
  endpoint: HarnessEndpoint,
  info: HarnessRegister,
): HarnessClient {
  const entries = new Map<string, Entry>();
  // 탭 상태는 process를 건너 동기로 읽을 수 없어 harness 쪽이 마지막으로 민 값을 쓴다. 탭의 foreground가 끝나면 상태를 다시 읽어
  // `foreground_exit` 앞에 밀므로 그 순간 `state()`는 shell이다. 탭 하나에 구독은 하나다.
  const watched = new Map<
    string,
    { terminal: AcpTerminal; count: number; off: () => void }
  >();

  function pushTerminal(terminal: AcpTerminal): void {
    endpoint.send({
      type: "harness.terminal",
      terminal: terminal.id,
      state: terminal.state(),
      session_id: terminal.sessionId(),
    });
  }

  function watch(terminal: AcpTerminal): () => void {
    let one = watched.get(terminal.id);
    if (one === undefined) {
      const made: { terminal: AcpTerminal; count: number; off: () => void } = {
        terminal,
        count: 0,
        off: terminal.onForegroundExit(() => {
          pushTerminal(made.terminal);
          endpoint.send({
            type: "harness.foreground_exit",
            terminal: made.terminal.id,
          });
        }),
      };
      one = made;
      watched.set(terminal.id, made);
    }
    one.count += 1;
    one.terminal = terminal;
    const owner = one;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      owner.count -= 1;
      if (owner.count === 0) {
        owner.off();
        watched.delete(terminal.id);
      }
    };
  }

  function release(id: string): void {
    const entry = entries.get(id);
    if (entry === undefined) return;
    entries.delete(id);
    entry.unwatch();
  }

  async function writeImage(
    message: Extract<HarnessBackendMessage, { type: "harness.write_image" }>,
  ): Promise<void> {
    const terminal = watched.get(message.terminal)?.terminal;
    const path =
      terminal === undefined
        ? null
        : await terminal
            .writeImage({
              name: message.name,
              data: Buffer.from(message.data, "base64"),
            })
            .catch(() => null);
    endpoint.send({
      type: "harness.image_written",
      call: message.call,
      path,
    });
  }

  function setRun(entry: Entry, message: Run): void {
    entry.sessionId = message.session_id;
    entry.tuiCommand = message.tui_command;
    entry.running = message.running;
    entry.carry = message.carry;
  }

  // 모르는 `run`·`terminal`의 메시지는 버린다.
  endpoint.on((message) => {
    switch (message.type) {
      case "harness.publish":
        entries.get(message.run)?.session.publish(message.update);
        return;
      case "harness.commit": {
        const session = entries.get(message.run)?.session;
        if (session === undefined) return;
        if (session.commit !== undefined) session.commit(message.updates);
        else for (const update of message.updates) session.publish(update);
        return;
      }
      case "harness.close":
        entries.get(message.run)?.session.close();
        return;
      case "harness.run": {
        const entry = entries.get(message.run);
        if (entry !== undefined) setRun(entry, message);
        return;
      }
      case "harness.terminal_type": {
        const terminal = watched.get(message.terminal)?.terminal;
        if (terminal === undefined) return;
        terminal.type(message.text);
        pushTerminal(terminal);
        return;
      }
      case "harness.write_image":
        void writeImage(message);
        return;
      case "harness.register":
      case "harness.result":
        return;
    }
  });

  async function question<T>(
    ask: Promise<Result<unknown>>,
  ): Promise<Result<T>> {
    const answer = await ask;
    return answer.ok ? ok(answer.value as T) : answer;
  }

  return {
    handoff: info.handoff,
    catalogScope: info.catalog_scope,
    capabilities: {
      ...(info.capabilities.sessions ? { sessions: true as const } : {}),
      ...(info.capabilities.session_actions
        ? { sessionActions: true as const }
        : {}),
      ...(info.capabilities.rewind_preview
        ? { rewindPreview: true as const }
        : {}),
      ...(info.capabilities.mention_items
        ? { mentionItems: true as const }
        : {}),
    },
    fetchCatalog: (options) =>
      question<HarnessCatalogResult>(
        endpoint.ask(
          {
            type: "harness.catalog",
            harness: info.harness,
            cwd: options.cwd ?? null,
            env: {},
          },
          HARNESS_ASK_MS.catalog,
          options.signal,
        ),
      ),
    async start(options) {
      const run = options.ids.newId("run");
      const { terminal, session } = options;
      const entry: Entry = {
        session,
        clock: options.clock,
        ids: options.ids,
        unwatch: terminal === null ? () => {} : watch(terminal),
        sessionId: null,
        tuiCommand: { reason: "The terminal view is not ready yet." },
        running: { turn: false, tasks: 0 },
        carry: null,
      };
      entries.set(run, entry);
      session.onClose(() => endpoint.send({ type: "harness.closed", run }));
      const started = await endpoint.ask(
        {
          type: "harness.start",
          run,
          harness: info.harness,
          terminal: terminal === null ? null : infoOf(terminal),
          cwd: options.cwd,
          ...(options.resume === undefined ? {} : { resume: options.resume }),
          ...(options.forkFrom === undefined
            ? {}
            : { fork_from: options.forkFrom }),
          ...(options.sideChat === undefined
            ? {}
            : { side_chat: options.sideChat }),
          ...(options.args === undefined ? {} : { args: options.args }),
          ...(options.carry === undefined ? {} : { carry: options.carry }),
          ...(options.launch === undefined ? {} : { launch: options.launch }),
          ...(options.member === undefined ? {} : { member: options.member }),
          env: { ...options.env },
        },
        HARNESS_ASK_MS.start,
      );
      if (!started.ok) {
        release(run);
        return started;
      }
      // 입력은 adapter가 listener를 단 뒤에야 건넨다(그 전 입력은 handle이 쥐고 있다).
      session.onInput((input) =>
        endpoint.send({ type: "harness.input", run, input }),
      );
      // 끝난 run의 stop을 다시 불러도 같은 답이다(harness 쪽은 끝난 run의 메시지를 버린다).
      let stopping: Promise<void> | null = null;
      const value: HarnessGuiRun = {
        stop() {
          stopping ??= (async () => {
            try {
              const stopped = await endpoint.ask(
                { type: "harness.stop", run },
                HARNESS_ASK_MS.stop,
              );
              if (!stopped.ok) throw new Error(stopped.error.message);
            } finally {
              release(run);
            }
          })();
          return stopping;
        },
        tuiCommand: () => entry.tuiCommand,
        sessionId: () => entry.sessionId,
        running: () => entry.running,
        ...(entry.carry === null ? {} : { carry: () => entry.carry ?? {} }),
        ...(info.capabilities.sessions
          ? {
              async sessions() {
                const answer = await question<AcpCliSession[]>(
                  endpoint.ask(
                    { type: "harness.sessions", run },
                    HARNESS_ASK_MS.sessions,
                  ),
                );
                if (!answer.ok) throw new Error(answer.error.message);
                return answer.value;
              },
            }
          : {}),
        ...(info.capabilities.session_actions
          ? {
              sessionAction: (action) =>
                question<null>(
                  endpoint.ask(
                    { type: "harness.session_action", run, action },
                    HARNESS_ASK_MS.session_action,
                  ),
                ),
            }
          : {}),
        ...(info.capabilities.rewind_preview
          ? {
              async rewindPreview(message: string) {
                const answer = await question<AcpRewindPreview>(
                  endpoint.ask(
                    { type: "harness.rewind_preview", run, message },
                    HARNESS_ASK_MS.rewind_preview,
                  ),
                );
                if (!answer.ok) throw new Error(answer.error.message);
                return answer.value;
              },
            }
          : {}),
        ...(info.capabilities.mention_items
          ? {
              async mentionItems(query: string, limit: number) {
                const answer = await question<{ items: MentionCandidate[] }>(
                  endpoint.ask(
                    { type: "harness.mention_items", run, query, limit },
                    HARNESS_ASK_MS.mention_items,
                  ),
                );
                return answer.ok ? answer.value.items : [];
              },
            }
          : {}),
      };
      return ok(value);
    },
    async exitTui(terminal) {
      const unwatch = watch(terminal);
      try {
        return await question<void>(
          endpoint.ask(
            {
              type: "harness.exit_tui",
              harness: info.harness,
              terminal: infoOf(terminal),
            },
            HARNESS_ASK_MS.exit_tui,
          ),
        );
      } finally {
        unwatch();
      }
    },
    dispose(error) {
      for (const [id, entry] of [...entries]) {
        entry.session.publish({
          type: "turn_ended",
          turn: entry.ids.newId("trn"),
          at: entry.clock.now(),
          outcome: "failed",
          active_ms: null,
          error,
          messages: [],
          seq: 1,
        });
        release(id);
      }
    },
  };
}
