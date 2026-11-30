// backend 자식 process의 입구다. 사용: node backend-host.ts <plugin 폴더> <backend 입구(폴더 안 상대 경로)>
// plugin의 backend module을 import하고, core의 `start`를 받으면 `activate(host)`를 불러 `ready`를 보낸다.
// handler가 던지면 process를 죽이지 않고 `fail`로 알린다. `stop`을 받거나 IPC가 끊기면 `deactivate()` 뒤 끝난다.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { createIdSource, cryptoRandom, systemClock } from "../../base/mod.ts";
import type { HarnessCoreMessage } from "../../protocol/plugins/harness.ts";
import type {
  BackendToCoreMessage,
  CoreToBackendMessage,
  PluginBackendHandlers,
  PluginBackendHost,
  PluginBackendModule,
  PluginSettingValues,
} from "../../protocol/plugins/mod.ts";
import { createHarnessHost, type HarnessHostDeps } from "./harness/host.ts";
import { createPluginCliProcesses } from "./harness/spawn.ts";

type Start = Extract<CoreToBackendMessage, { type: "start" }>;

const text = (thrown: unknown) =>
  thrown instanceof Error ? thrown.message : String(thrown);

// host를 만드는 곳은 여기 하나다. `harness.*` 메시지는 `host.harness`가 세운 adapter로 간다(`harness/host.ts`).
export function createPluginBackendHost(
  start: Start,
  send: (message: BackendToCoreMessage) => void,
  harness: Omit<HarnessHostDeps, "plugin" | "send">,
): {
  host: PluginBackendHost;
  handlers: Partial<PluginBackendHandlers>;
  applySettings(values: PluginSettingValues): void;
  deliverHarness(message: HarnessCoreMessage): void;
} {
  const handlers: Partial<PluginBackendHandlers> = {};
  const served = createHarnessHost({ ...harness, plugin: start.plugin, send });
  let settings = start.settings;
  const host: PluginBackendHost = {
    plugin: start.plugin,
    contract: start.contract,
    lophnVersion: start.lophn_version,
    get settings() {
      return settings;
    },
    on(event, handler) {
      (handlers as Record<string, unknown>)[event] = handler;
    },
    setValue(contribution, target, surface) {
      send({ type: "set_value", contribution, target, surface });
    },
    harness: served.api,
  };
  return {
    host,
    handlers,
    deliverHarness: served.deliver,
    applySettings(values) {
      settings = values;
      handlers.settings?.(values);
    },
  };
}

async function main(folder: string, entry: string): Promise<void> {
  const send = (message: BackendToCoreMessage) => {
    if (process.connected) process.send?.(message);
  };
  const mod = (await import(pathToFileURL(`${folder}/${entry}`).href)) as {
    default?: PluginBackendModule;
  };
  const backend = mod.default;
  if (typeof backend?.activate !== "function") {
    throw new Error("backend module must export default { activate }");
  }
  let built: ReturnType<typeof createPluginBackendHost> | undefined;
  let stopping = false;
  const cli = createPluginCliProcesses();
  // handler 하나가 던진 것은 그 기여의 실패다. process는 계속 돈다.
  const guarded = async (
    contribution: string | null,
    run: () => unknown,
    call?: string,
  ): Promise<{ done: true; value: unknown } | { done: false }> => {
    try {
      return { done: true, value: await run() };
    } catch (thrown) {
      send({
        type: "fail",
        contribution,
        message: text(thrown),
        ...(call === undefined ? {} : { call }),
      });
      return { done: false };
    }
  };
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await guarded(null, () => backend.deactivate?.());
    await cli.stopAll();
    process.exit(0);
  };

  process.on("message", (raw) => {
    const message = raw as CoreToBackendMessage;
    switch (message.type) {
      case "start": {
        const next = createPluginBackendHost(message, send, {
          folder,
          spawn: cli.spawn,
          clock: systemClock,
          ids: createIdSource({ clock: systemClock, random: cryptoRandom }),
          home: homedir(),
          readFile: (path) => readFile(path),
        });
        built = next;
        void guarded(null, () => backend.activate(next.host)).then((result) => {
          if (result.done) send({ type: "ready" });
          else void cli.stopAll().then(() => process.exit(1));
        });
        break;
      }
      case "settings":
        void guarded(null, () => built?.applySettings(message.values));
        break;
      case "event":
        void guarded(message.subscription, () =>
          built?.handlers.event?.({
            subscription: message.subscription,
            name: message.name,
            payload: message.payload,
            at: message.at,
          }),
        );
        break;
      case "hook":
        void guarded(
          message.hook,
          () =>
            built?.handlers.hook?.({
              hook: message.hook,
              point: message.point,
              input: message.input,
              deadline_ms: message.deadline_ms,
            }),
          message.call,
        ).then((result) => {
          if (result.done) {
            send({
              type: "hook_result",
              call: message.call,
              result: result.value,
            });
          }
        });
        break;
      case "action":
        void guarded(message.contribution, () =>
          built?.handlers.action?.({
            contribution: message.contribution,
            target: message.target,
            action: message.action,
          }),
        );
        break;
      case "stop":
        void stop();
        break;
      case "attachment_search":
        void guarded(
          message.contribution,
          () =>
            built?.handlers.attachment_search?.({
              contribution: message.contribution,
              query: message.query,
              limit: message.limit,
              deadline_ms: message.deadline_ms,
            }),
          message.call,
        ).then((result) => {
          if (result.done) {
            send({
              type: "attachment_result",
              call: message.call,
              result: result.value,
            });
          }
        });
        break;
      case "attachment_resolve":
        void guarded(
          message.contribution,
          () =>
            built?.handlers.attachment_resolve?.({
              contribution: message.contribution,
              id: message.id,
              deadline_ms: message.deadline_ms,
            }),
          message.call,
        ).then((result) => {
          if (result.done) {
            send({
              type: "attachment_result",
              call: message.call,
              result: result.value,
            });
          }
        });
        break;
      default:
        built?.deliverHarness(message);
    }
  });
  process.on("disconnect", () => void stop());
}

if (process.send !== undefined) {
  const [folder, entry] = process.argv.slice(2);
  if (folder === undefined || entry === undefined) {
    throw new Error("backend host arguments are missing");
  }
  main(folder, entry).catch((thrown) => {
    process.stderr.write(`${text(thrown)}\n`);
    process.exit(1);
  });
}
