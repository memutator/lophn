import type { Clock } from "../../../base/clock.ts";
import type { IdSource } from "../../../base/id.ts";
import { err, ok, type Result } from "../../../base/mod.ts";
import { redactCredentials } from "../../../base/telemetry/log.ts";
import type {
  AcpInput,
  AcpSessionHandle,
  AcpTerminal,
  AcpUpdate,
  CliSpawn,
  HarnessGuiAdapter,
  HarnessGuiRun,
} from "../../../protocol/acp/mod.ts";
import {
  HARNESS_ASK_MS,
  type HarnessCoreMessage,
  type HarnessTerminalInfo,
} from "../../../protocol/plugins/harness.ts";
import type { HarnessPeer } from "./endpoint.ts";

// harness 쪽 끝: core가 보내는 `harness.*` 메시지를 adapter 호출로 옮기고 adapter가 handle과 탭에 하는 일을 메시지로 되돌린다.
// plugin backend process도 같은 함수를 쓴다. 내장 loopback은 `spawn`·`clock`·`ids`를 매번 core 것으로 건넨다(`builtin.ts`).
export type ServeDeps = { spawn: CliSpawn; clock: Clock; ids: IdSource };

type Terminal = AcpTerminal & {
  info: HarnessTerminalInfo;
  exits: Set<() => void>;
};

type Run = {
  terminal: Terminal | null;
  inputs: Array<(input: AcpInput) => void>;
  closers: Array<() => void>;
  closed: boolean;
  run: HarnessGuiRun | null;
  // core에 마지막으로 민 값(JSON). 바뀐 것만 다시 민다.
  pushed: string;
};

function failure(cause: unknown): Result<never> {
  return err({
    code: "internal",
    message: redactCredentials(
      cause instanceof Error ? cause.message : String(cause),
    ),
  });
}

export function serveHarness(
  harness: string,
  adapter: HarnessGuiAdapter,
  peer: HarnessPeer,
  deps: ServeDeps,
): () => void {
  const runs = new Map<string, Run>();
  const terminals = new Map<string, Terminal>();
  const catalogs = new Map<string, AbortController>();
  const writes = new Map<string, (path: string | null) => void>();
  let writeCalls = 0;

  const answer = (call: string, result: Result<unknown>) =>
    peer.send({ type: "harness.result", call, result });

  function terminalOf(info: HarnessTerminalInfo): Terminal {
    const known = terminals.get(info.id);
    if (known !== undefined) {
      known.info = info;
      return known;
    }
    const terminal: Terminal = {
      info,
      exits: new Set(),
      id: info.id,
      cwd: info.cwd,
      harness: info.harness,
      env: info.env,
      state: () => terminal.info.state,
      sessionId: () => terminal.info.session_id,
      type: (text) =>
        peer.send({ type: "harness.terminal_type", terminal: info.id, text }),
      onForegroundExit(listener) {
        terminal.exits.add(listener);
        return () => void terminal.exits.delete(listener);
      },
      writeImage: (image) =>
        new Promise((resolve) => {
          const call = `img${++writeCalls}`;
          const timer = setTimeout(() => {
            writes.delete(call);
            resolve(null);
          }, HARNESS_ASK_MS.write_image);
          writes.set(call, (path) => {
            clearTimeout(timer);
            writes.delete(call);
            resolve(path);
          });
          peer.send({
            type: "harness.write_image",
            call,
            terminal: info.id,
            name: image.name,
            data: Buffer.from(image.data).toString("base64"),
          });
        }),
    };
    terminals.set(info.id, terminal);
    return terminal;
  }

  // core가 동기로 읽는 값(`sessionId()`, `tuiCommand()`, `running()`, `carry()`)은 process를 건너 물을 수 없어 바뀔 때 민다.
  function refresh(id: string, state: Run): void {
    const run = state.run;
    if (run === null) return;
    const carry = run.carry?.() ?? null;
    const message = {
      type: "harness.run",
      run: id,
      session_id: run.sessionId(),
      tui_command: run.tuiCommand(),
      running: run.running(),
      carry,
    } as const;
    const text = JSON.stringify(message);
    if (text === state.pushed) return;
    state.pushed = text;
    peer.send(message);
  }

  function fireClosed(state: Run): void {
    if (state.closed) return;
    state.closed = true;
    for (const listener of state.closers) listener();
  }

  function handleFor(id: string, state: Run): AcpSessionHandle {
    // publish 앞뒤로 값을 민다: 앞은 adapter가 publish하는 때의 값을 core가 같은 때에 읽게 하고, 뒤는 publish가 바꾼 값이다.
    const around = (send: () => void) => {
      refresh(id, state);
      send();
      refresh(id, state);
    };
    return {
      id,
      publish: (update: AcpUpdate) =>
        around(() => peer.send({ type: "harness.publish", run: id, update })),
      commit: (updates) =>
        around(() => peer.send({ type: "harness.commit", run: id, updates })),
      onInput: (listener) => void state.inputs.push(listener),
      onClose: (listener) => void state.closers.push(listener),
      close() {
        if (state.closed) return;
        peer.send({ type: "harness.close", run: id });
        fireClosed(state);
      },
    };
  }

  const spawnWith =
    (spawn: CliSpawn, env: Readonly<Record<string, string>>): CliSpawn =>
    (command, args, options) =>
      spawn(command, args, {
        ...options,
        env: { ...env, ...options?.env },
      });

  async function start(
    message: Extract<HarnessCoreMessage, { type: "harness.start" }>,
  ): Promise<void> {
    const id = message.run;
    // 내장 loopback은 호출마다 `deps`를 core 것으로 바꿔 건네므로 이 run이 시작될 때의 값을 쥔다.
    const { spawn, clock, ids } = deps;
    const state: Run = {
      terminal: message.terminal === null ? null : terminalOf(message.terminal),
      inputs: [],
      closers: [],
      closed: false,
      run: null,
      pushed: "",
    };
    runs.set(id, state);
    try {
      const started = await adapter.start({
        terminal: state.terminal,
        cwd: message.cwd,
        ...(message.resume === undefined ? {} : { resume: message.resume }),
        ...(message.fork_from === undefined
          ? {}
          : { forkFrom: message.fork_from }),
        ...(message.side_chat === undefined
          ? {}
          : { sideChat: message.side_chat }),
        ...(message.args === undefined ? {} : { args: message.args }),
        ...(message.carry === undefined ? {} : { carry: message.carry }),
        ...(message.launch === undefined ? {} : { launch: message.launch }),
        ...(message.member === undefined ? {} : { member: message.member }),
        env: message.env,
        session: handleFor(id, state),
        spawn: spawnWith(spawn, message.env),
        clock,
        ids,
      });
      if (!started.ok) {
        runs.delete(id);
        dropTerminal(state.terminal);
        return answer(message.call, started);
      }
      state.run = started.value;
      // 값을 먼저 밀어야 core가 시작 답을 받는 순간 `sessionId()`를 읽을 수 있다.
      refresh(id, state);
      answer(message.call, ok(null));
    } catch (cause) {
      runs.delete(id);
      dropTerminal(state.terminal);
      answer(message.call, failure(cause));
    }
  }

  async function reply(
    call: string,
    work: () => Promise<Result<unknown>>,
  ): Promise<void> {
    try {
      answer(call, await work());
    } catch (cause) {
      answer(call, failure(cause));
    }
  }

  function dropTerminal(terminal: Terminal | null): void {
    if (terminal === null) return;
    if ([...runs.values()].some((state) => state.terminal === terminal)) return;
    terminals.delete(terminal.id);
  }

  const off = peer.on((message) => {
    switch (message.type) {
      case "harness.catalog": {
        if (message.harness !== harness) return;
        const controller = new AbortController();
        const { spawn } = deps;
        catalogs.set(message.call, controller);
        void reply(message.call, () =>
          adapter.fetchCatalog({
            ...(message.cwd === null ? {} : { cwd: message.cwd }),
            spawn: spawnWith(spawn, message.env),
            signal: controller.signal,
          }),
        ).finally(() => catalogs.delete(message.call));
        return;
      }
      case "harness.cancel":
        catalogs.get(message.call)?.abort();
        return;
      case "harness.start":
        if (message.harness !== harness) return;
        void start(message);
        return;
      case "harness.input": {
        const state = runs.get(message.run);
        if (state === undefined) return;
        for (const listener of state.inputs) listener(message.input);
        refresh(message.run, state);
        return;
      }
      case "harness.closed": {
        const state = runs.get(message.run);
        if (state !== undefined) fireClosed(state);
        return;
      }
      case "harness.stop": {
        const state = runs.get(message.run);
        if (state === undefined) return;
        void reply(message.call, async () => {
          try {
            const run = state.run;
            if (run !== null) {
              await run.stop();
              refresh(message.run, state);
            }
            return ok(null);
          } finally {
            runs.delete(message.run);
            dropTerminal(state.terminal);
          }
        });
        return;
      }
      case "harness.sessions": {
        const state = runs.get(message.run);
        if (state === undefined) return;
        void reply(message.call, async () =>
          ok((await state.run?.sessions?.()) ?? []),
        );
        return;
      }
      case "harness.session_action": {
        void reply(message.call, async () => {
          const state = runs.get(message.run);
          const run = state?.run;
          if (run?.sessionAction === undefined) {
            return err({
              code: "unavailable",
              message: "Session actions are unavailable.",
            });
          }
          return run.sessionAction(message.action);
        });
        return;
      }
      case "harness.rewind_preview": {
        const state = runs.get(message.run);
        if (state === undefined) return;
        void reply(message.call, async () => {
          const preview = state.run?.rewindPreview;
          if (preview === undefined) {
            return err({
              code: "not_found",
              message: "this harness has no rewind preview",
            });
          }
          return ok(await preview(message.message));
        });
        return;
      }
      case "harness.mention_items": {
        const state = runs.get(message.run);
        if (state === undefined) return;
        void reply(message.call, async () =>
          ok({
            items:
              (await state.run?.mentionItems?.(message.query, message.limit)) ??
              [],
          }),
        );
        return;
      }
      case "harness.exit_tui": {
        if (message.harness !== harness) return;
        const terminal = terminalOf(message.terminal);
        void reply(message.call, async () => {
          try {
            return await adapter.exitTui(terminal);
          } finally {
            dropTerminal(terminal);
          }
        });
        return;
      }
      case "harness.terminal": {
        const terminal = terminals.get(message.terminal);
        if (terminal === undefined) return;
        terminal.info = {
          ...terminal.info,
          state: message.state,
          session_id: message.session_id,
        };
        return;
      }
      case "harness.foreground_exit": {
        const terminal = terminals.get(message.terminal);
        if (terminal === undefined) return;
        for (const listener of [...terminal.exits]) listener();
        return;
      }
      case "harness.image_written":
        writes.get(message.call)?.(message.path);
        return;
    }
  });

  peer.send({
    type: "harness.register",
    harness,
    handoff: adapter.handoff,
    catalog_scope: adapter.catalogScope,
    capabilities: {
      sessions: adapter.capabilities?.sessions === true,
      ...(adapter.capabilities?.sessionActions
        ? { session_actions: true }
        : {}),
      rewind_preview: adapter.capabilities?.rewindPreview === true,
      mention_items: adapter.capabilities?.mentionItems === true,
    },
  });
  return off;
}
