import process from "node:process";
import { err, type IdSource, ok, type Result } from "../../base/mod.ts";
import {
  BACKEND_DROPPED_ENV,
  type BackendToCoreMessage,
  backendToCoreMessageSchema,
  type Contribution,
  type CoreToBackendMessage,
  PLUGIN_CONTRACT_VERSION,
  type PluginFailure,
  type PluginSettingValues,
  type ValueOwner,
} from "../../protocol/plugins/mod.ts";
import type { PluginCopyPort } from "./copies.ts";
import type { PluginFailures, PluginLogs } from "./records.ts";
import type { PluginValues } from "./values.ts";

// backend 자식 process다. 믿고 켜진 plugin만 띄운다(띄우는 것은 `lifecycle.ts`). core의 내부 env(LOPHN_*, ELECTRON_*, NODE_CHANNEL_FD)는 주지 않는다.
// 죽으면 1초, 4초, 16초 뒤에 다시 띄우고 5분 안에 네 번째로 죽으면 `failed`로 둔다(`plugins/reload`나 켜기로만 다시 뜬다).
// `ready`를 10초 안에 받지 못하면 `start_failed`다. 멈출 때 `stop`을 보내고 2초 뒤에도 살아 있으면 끈다.
// 돌지 않는 backend에는 보내지 않는다(쌓아 두지 않는다: event는 켜져 있는 동안만 받는다).
// 띄울 때마다(다시 띄울 때도) 승인한 hash의 사본(`copies.ts`)을 받아 그 폴더에서 띄운다. 사본의 hash가 승인한 것과 다르면 띄우지 않는다.

export const BACKEND_READY_MS = 10_000;
export const BACKEND_STOP_MS = 2_000;
export const BACKEND_RESTART_DELAYS_MS = [1_000, 4_000, 16_000] as const;
export const BACKEND_DEATH_WINDOW_MS = 5 * 60_000;

// core가 물려받은 env에서 내부 이름을 지운다. API key 같은 사용자 env는 남긴다.
// Electron을 Node로 돌리는 환경(설치본, test runner)에서는 자식도 Node로 떠야 해서 그 표지만 다시 넣는다.
export function backendEnv(
  base: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(base)) {
    if (value === undefined || BACKEND_DROPPED_ENV.test(name)) continue;
    out[name] = value;
  }
  if (
    base.ELECTRON_RUN_AS_NODE === "1" ||
    process.versions.electron !== undefined
  ) {
    out.ELECTRON_RUN_AS_NODE = "1";
  }
  return out;
}

// 자식 process 하나다. `launch`가 `child_process.fork`를 감싸고 test는 가짜를 끼운다.
export type BackendChild = {
  send(message: unknown): void;
  onMessage(handler: (message: unknown) => void): void;
  onLine(handler: (stream: "stdout" | "stderr", text: string) => void): void;
  onExit(
    handler: (info: { code: number | null; signal: string | null }) => void,
  ): void;
  kill(): void | Promise<void>;
};
export type LaunchBackend = (input: {
  // 승인한 hash의 사본 폴더다.
  dir: string;
  // 폴더 안 상대 경로다.
  entry: string;
}) => BackendChild | Promise<BackendChild>;

export type Timers = {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
};

export type BackendStatus = "none" | "running" | "restarting" | "failed";

export type BackendStart = {
  // plugin의 폴더다(사본의 원본). 띄우는 것은 이것의 사본이다.
  dir: string;
  entry: string;
  sha256: string;
  contract: string | null;
};
// ensure: 이미 돌거나 `failed`이면 그대로 둔다. retry: `failed`였으면 다시 띄운다. restart: 늘 멈추고 다시 띄운다.
export type StartMode = "ensure" | "retry" | "restart";

// 답을 기다리는 메시지다. hook은 `hook_result`로, attachment_*는 `attachment_result`로, `harness.*`는 `harness.result`로 답이 온다.
type Asked = Extract<
  CoreToBackendMessage,
  {
    type:
      | "hook"
      | "attachment_search"
      | "attachment_resolve"
      | "harness.catalog"
      | "harness.start"
      | "harness.stop"
      | "harness.sessions"
      | "harness.session_action"
      | "harness.rewind_preview"
      | "harness.mention_items"
      | "harness.exit_tui";
  }
>;
type DistributiveOmit<T, K extends string> = T extends unknown
  ? Omit<T, K>
  : never;
export type AskMessage = DistributiveOmit<Asked, "call">;
export type AskReason =
  | "not_running"
  | "timeout"
  | "exited"
  | "handler_threw"
  | "cancelled";

export type PluginBackends = {
  start(
    plugin: string,
    source: BackendStart,
    mode: StartMode,
  ): Promise<"started" | PluginFailure>;
  stop(plugin: string): Promise<void>;
  stopAll(): Promise<void>;
  // 돌지 않으면 보내지 않고 false다.
  send(plugin: string, message: CoreToBackendMessage): boolean;
  // 답(`hook_result`의 result, `harness.result`의 value)을 기다린다. 실패는 `unavailable`이고 `details.reason`이 갈래다.
  // `harness.result`가 낸 오류는 그 오류 그대로다. `signal`이 서면 backend에 `harness.cancel`을 보내고 `cancelled`로 끝낸다.
  ask(
    plugin: string,
    message: AskMessage,
    deadlineMs: number,
    signal?: AbortSignal,
  ): Promise<Result<unknown>>;
  // backend가 보낸 메시지를 듣는다. 돌려준 함수로 푼다.
  on<T extends BackendToCoreMessage["type"]>(
    plugin: string,
    type: T,
    handler: (message: Extract<BackendToCoreMessage, { type: T }>) => void,
  ): () => void;
  status(plugin: string): BackendStatus;
};

type Phase = "starting" | "running" | "restarting" | "failed";

type Entry = {
  plugin: string;
  source: BackendStart;
  phase: Phase;
  child: BackendChild | null;
  // 이 값이 아닌 세대의 child가 보낸 것은 버린다.
  generation: number;
  deaths: number[];
  ready: Promise<"started" | PluginFailure>;
  settle: (result: "started" | PluginFailure) => void;
  lastFailure: PluginFailure | null;
  exited: Promise<void>;
  readyTimer: unknown;
  restartTimer: unknown;
  asks: Map<
    string,
    { resolve: (result: Result<unknown>) => void; timer: unknown }
  >;
};

export function createPluginBackends(deps: {
  launch: LaunchBackend;
  copy: PluginCopyPort;
  timers: Timers;
  nowMs(): number;
  ids: IdSource;
  failures: PluginFailures;
  logs: PluginLogs;
  values: PluginValues;
  lophnVersion: string;
  contributionOf(plugin: string, id: string): Contribution | undefined;
  settingsOf(plugin: string): PluginSettingValues;
  // backend 상태가 바뀌었다(`StateChanged plugins`).
  changed(): void;
}): PluginBackends {
  const entries = new Map<string, Entry>();
  const handlers = new Map<
    string,
    Map<string, Set<(message: never) => void>>
  >();
  const owner = (plugin: string): ValueOwner => ({ kind: "plugin", plugin });

  const fail = (
    entry: Entry,
    code: PluginFailure["code"],
    message: string,
  ): Promise<PluginFailure> =>
    deps.failures.record({
      plugin: entry.plugin,
      contribution: null,
      place: "backend",
      code,
      message,
      plugin_sha256: entry.source.sha256,
    });

  function endAsks(entry: Entry) {
    for (const [call, ask] of entry.asks) {
      deps.timers.clear(ask.timer);
      ask.resolve(
        err({
          code: "unavailable",
          message: "plugin backend exited",
          details: { reason: "exited" satisfies AskReason },
        }),
      );
      entry.asks.delete(call);
    }
  }

  // 이 child의 뒷일(타이머, 대기하던 ask, 값)을 끊고 이 세대의 소식은 더 받지 않는다.
  function detach(entry: Entry) {
    entry.generation += 1;
    deps.timers.clear(entry.readyTimer);
    deps.timers.clear(entry.restartTimer);
    endAsks(entry);
    deps.values.clear(owner(entry.plugin));
  }

  async function died(entry: Entry, message: string) {
    detach(entry);
    entry.child = null;
    const now = deps.nowMs();
    entry.deaths = [...entry.deaths, now].filter(
      (at) => now - at < BACKEND_DEATH_WINDOW_MS,
    );
    const delay = BACKEND_RESTART_DELAYS_MS[entry.deaths.length - 1];
    if (delay === undefined) {
      entry.phase = "failed";
      entry.lastFailure = await fail(
        entry,
        "process_exited",
        `${message}; stopped restarting after ${entry.deaths.length} exits in 5 minutes`,
      );
      deps.changed();
      return;
    }
    entry.phase = "restarting";
    await fail(entry, "process_exited", message);
    deps.changed();
    const generation = entry.generation;
    entry.restartTimer = deps.timers.set(() => {
      if (
        entry.generation === generation &&
        entries.get(entry.plugin) === entry
      ) {
        void spawn(entry);
      }
    }, delay);
  }

  async function startFailed(entry: Entry, message: string) {
    detach(entry);
    entry.child?.kill();
    entry.child = null;
    entry.phase = "failed";
    entry.lastFailure = await fail(entry, "start_failed", message);
    entry.settle(entry.lastFailure);
    deps.changed();
  }

  // 시작 중이던 child가 못 떴다. 처음 띄우는 것이면 start_failed로 끝내고, 다시 띄우던 것이면 죽은 것으로 센다.
  function startMissed(entry: Entry, message: string) {
    if (entry.phase === "restarting") {
      entry.child?.kill();
      void died(entry, message);
    } else {
      void startFailed(entry, message);
    }
  }

  function receive(entry: Entry, raw: unknown) {
    const parsed = backendToCoreMessageSchema.safeParse(raw);
    if (!parsed.success) {
      void fail(entry, "result_invalid", "invalid message from the backend");
      return;
    }
    const message = parsed.data;
    switch (message.type) {
      case "ready":
        deps.timers.clear(entry.readyTimer);
        entry.phase = "running";
        entry.settle("started");
        deps.changed();
        break;
      case "hook_result":
      case "attachment_result": {
        const ask = entry.asks.get(message.call);
        if (ask !== undefined) {
          deps.timers.clear(ask.timer);
          entry.asks.delete(message.call);
          ask.resolve(ok(message.result));
        }
        break;
      }
      case "harness.result": {
        const ask = entry.asks.get(message.call);
        if (ask !== undefined) {
          deps.timers.clear(ask.timer);
          entry.asks.delete(message.call);
          ask.resolve(
            message.result.ok
              ? ok(message.result.value)
              : err(message.result.error),
          );
        }
        break;
      }
      case "set_value": {
        const contribution = deps.contributionOf(
          entry.plugin,
          message.contribution,
        );
        if (contribution?.kind !== "value") {
          void deps.failures.record({
            plugin: entry.plugin,
            contribution: message.contribution,
            place: "backend",
            code: "value_invalid",
            message: "set_value names a contribution that is not a value",
          });
          break;
        }
        const problem = deps.values.set(
          owner(entry.plugin),
          contribution.id,
          contribution.place,
          message.target,
          message.surface,
        );
        if (problem !== null) {
          void deps.failures.record({
            plugin: entry.plugin,
            contribution: contribution.id,
            code: "value_invalid",
            message: problem,
          });
        }
        break;
      }
      case "fail": {
        void deps.failures.record({
          plugin: entry.plugin,
          contribution: message.contribution,
          code: "handler_threw",
          message: message.message,
        });
        // 던진 것이 hook이면 기다리던 call을 기한 전에 끝낸다. 실패는 위에서 한 번만 적었다.
        const ask =
          message.call === undefined ? undefined : entry.asks.get(message.call);
        if (ask !== undefined && message.call !== undefined) {
          deps.timers.clear(ask.timer);
          entry.asks.delete(message.call);
          ask.resolve(
            err({
              code: "unavailable",
              message: "plugin hook handler threw",
              details: { reason: "handler_threw" satisfies AskReason },
            }),
          );
        }
        break;
      }
    }
    for (const handler of handlers.get(entry.plugin)?.get(message.type) ?? []) {
      (handler as (m: BackendToCoreMessage) => void)(message);
    }
  }

  async function spawn(entry: Entry): Promise<void> {
    entry.generation += 1;
    const generation = entry.generation;
    const live = () => entry.generation === generation;
    let child: BackendChild;
    try {
      const copied = await deps.copy(entry.plugin, {
        dir: entry.source.dir,
        sha256: entry.source.sha256,
      });
      if (!live()) return;
      if (!copied.ok) {
        startMissed(entry, copied.error.message);
        return;
      }
      child = await deps.launch({
        dir: copied.value,
        entry: entry.source.entry,
      });
      if (!live()) {
        child.kill();
        return;
      }
    } catch (thrown) {
      if (live()) {
        startMissed(
          entry,
          thrown instanceof Error
            ? thrown.message
            : "could not start the backend",
        );
      }
      return;
    }
    entry.child = child;
    entry.exited = new Promise<void>((resolve) =>
      child.onExit(() => resolve()),
    );
    child.onMessage((message) => {
      if (live()) receive(entry, message);
    });
    child.onLine((stream, text) => {
      if (!live()) return;
      void deps.logs.append(entry.plugin, {
        source: "backend",
        level: stream === "stderr" ? "error" : "log",
        text,
      });
    });
    child.onExit((info) => {
      if (!live()) return;
      const how =
        info.signal !== null
          ? `signal ${info.signal}`
          : `code ${info.code ?? "unknown"}`;
      if (entry.phase === "running")
        void died(entry, `backend exited (${how})`);
      else startMissed(entry, `backend exited before it was ready (${how})`);
    });
    entry.readyTimer = deps.timers.set(() => {
      if (live()) {
        startMissed(
          entry,
          `backend was not ready in ${BACKEND_READY_MS / 1000} seconds`,
        );
      }
    }, BACKEND_READY_MS);
    child.send({
      type: "start",
      plugin: entry.plugin,
      contract: entry.source.contract ?? PLUGIN_CONTRACT_VERSION,
      lophn_version: deps.lophnVersion,
      settings: deps.settingsOf(entry.plugin),
    } satisfies CoreToBackendMessage);
  }

  async function stop(plugin: string): Promise<void> {
    const entry = entries.get(plugin);
    if (entry === undefined) return;
    entries.delete(plugin);
    const child = entry.child;
    detach(entry);
    entry.child = null;
    entry.settle("started");
    if (child !== null) {
      child.send({ type: "stop" } satisfies CoreToBackendMessage);
      let timer: unknown;
      await Promise.race([
        entry.exited,
        new Promise<void>((resolve) => {
          timer = deps.timers.set(resolve, BACKEND_STOP_MS);
        }),
      ]);
      deps.timers.clear(timer);
      await child.kill();
    }
    deps.changed();
  }

  return {
    async start(plugin, source, mode) {
      const existing = entries.get(plugin);
      if (existing !== undefined) {
        const same =
          existing.source.sha256 === source.sha256 &&
          existing.source.entry === source.entry;
        if (mode !== "restart" && same) {
          if (existing.phase !== "failed") return await existing.ready;
          if (mode === "ensure") return existing.lastFailure as PluginFailure;
        }
        await stop(plugin);
      }
      let settle!: Entry["settle"];
      const entry: Entry = {
        plugin,
        source,
        phase: "starting",
        child: null,
        generation: 0,
        deaths: [],
        ready: new Promise((resolve) => {
          settle = resolve;
        }),
        settle: (result) => settle(result),
        lastFailure: null,
        exited: Promise.resolve(),
        readyTimer: null,
        restartTimer: null,
        asks: new Map(),
      };
      entries.set(plugin, entry);
      void spawn(entry);
      return await entry.ready;
    },
    stop,
    async stopAll() {
      await Promise.all([...entries.keys()].map((plugin) => stop(plugin)));
    },
    send(plugin, message) {
      const entry = entries.get(plugin);
      if (entry?.phase !== "running" || entry.child === null) return false;
      entry.child.send(message);
      return true;
    },
    ask(plugin, message, deadlineMs, signal) {
      const entry = entries.get(plugin);
      if (entry?.phase !== "running" || entry.child === null) {
        return Promise.resolve(
          err({
            code: "unavailable",
            message: "plugin backend is not running",
            details: { reason: "not_running" satisfies AskReason },
          }),
        );
      }
      if (signal?.aborted === true) {
        return Promise.resolve(
          err({
            code: "unavailable",
            message: "cancelled",
            details: { reason: "cancelled" satisfies AskReason },
          }),
        );
      }
      const call = deps.ids.newId("cal");
      const child = entry.child;
      return new Promise<Result<unknown>>((resolve) => {
        const timer = deps.timers.set(() => {
          entry.asks.delete(call);
          resolve(
            err({
              code: "unavailable",
              message: "plugin backend did not answer in time",
              details: { reason: "timeout" satisfies AskReason },
            }),
          );
        }, deadlineMs);
        entry.asks.set(call, { resolve, timer });
        const cancel = () => {
          if (entry.asks.delete(call)) {
            deps.timers.clear(timer);
            child.send({ type: "harness.cancel", call });
            resolve(
              err({
                code: "unavailable",
                message: "cancelled",
                details: { reason: "cancelled" satisfies AskReason },
              }),
            );
          }
        };
        signal?.addEventListener("abort", cancel, { once: true });
        child.send({ ...message, call } as CoreToBackendMessage);
      });
    },
    on(plugin, type, handler) {
      const byType = handlers.get(plugin) ?? new Map();
      handlers.set(plugin, byType);
      const set = byType.get(type) ?? new Set();
      byType.set(type, set);
      set.add(handler as (message: never) => void);
      return () => {
        set.delete(handler as (message: never) => void);
      };
    },
    status(plugin) {
      const phase = entries.get(plugin)?.phase;
      return phase === undefined
        ? "none"
        : phase === "starting"
          ? "running"
          : phase;
    },
  };
}
