import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import { publishStateChanged } from "../../../../protocol/events/changes.ts";
import { DEFAULT_CALL_POLICY } from "../../../../protocol/lophn-agent/call-policy.ts";
import {
  PLUGIN_SETTINGS_FOLDER,
  PLUGIN_SETTINGS_KEY,
  PLUGINS_OFF_KEY,
  PLUGINS_TRUST_KEY,
} from "../../../../protocol/plugins/mod.ts";
import { callPolicySetting } from "../../../config/setting-declarations.ts";
import { nodeLaunchBackend } from "../../../plugins/backend-launch.ts";
import { createCopyPort } from "../../../plugins/copies.ts";
import { createPluginEvents } from "../../../plugins/events/mod.ts";
import {
  createHookHandler,
  createPluginHooks,
} from "../../../plugins/hooks/mod.ts";
import {
  createPluginBackends,
  createPluginBundles,
  createPluginFailures,
  createPluginHost,
  createPluginLifecycle,
  createPluginLogs,
  createPluginReports,
  createPluginRoutes,
  createPluginValues,
  nodePluginFs,
} from "../../../plugins/mod.ts";
import { createPluginHarnesses } from "../../../plugins/harness/bridge.ts";
import {
  pluginOffSetting,
  pluginTrustSetting,
} from "../../../plugins/settings.ts";
import { nodeUiBuilder } from "../../../plugins/ui-build-launch.ts";
import { isDevicePrincipal } from "./app-principal.ts";
import { createProductRedactor, type WiringFactory } from "./context.ts";
import { readProductVersion } from "./notices.ts";

const timers = {
  set: (run: () => void, ms: number) => setTimeout(run, ms),
  clear: (handle: unknown) => clearTimeout(handle as NodeJS.Timeout),
};

// 기계가 가진 plugin의 몸이다. `<data root>/plugins/<id>/`를 발견하고, 사람이 믿은(hash) 켜진 plugin의 ui를 묶고 backend를 띄운다.
// 믿지 않았거나 승인 뒤 file이 바뀐 plugin은 아무것도 싣지 않는다. 앱이 가진 plugin은 앱 wiring의 일이다.
export const pluginsWiring: WiringFactory = () => {
  let stopWatching: (() => void) | undefined;
  let stopBackends: (() => Promise<void>) | undefined;
  let stopEvents: (() => void) | undefined;
  let stopHarnesses: (() => void) | undefined;
  // build가 채운다.
  let startUp: (() => Promise<void>) | undefined;
  return {
    name: "plugins",
    async build(ctx) {
      const version = await readProductVersion();
      if (!version.ok) return version;
      const root = ctx.root.path;
      const fs = nodePluginFs;
      const log = (event: string, thrown: unknown) =>
        ctx.telemetry.logger.warn({
          component: "plugins",
          event,
          message: thrown instanceof Error ? thrown.message : String(thrown),
        });
      const save = (key: string, value: unknown): Result<void> => {
        const written = ctx.settingsUpdate([{ key, action: "set", value }]);
        return !written.ok || written.value.rejected.length > 0
          ? err({ code: "unavailable", message: `${key} could not be saved` })
          : ok(undefined);
      };
      const redactSource = {
        concern: "plugins",
        revision: "1",
        scope: "plugin-record",
      };
      const redact = (text: string) =>
        createProductRedactor(ctx.peek.knownSecrets)(
          redactSource,
          "text/plain",
          text,
        ) ??
        createProductRedactor()(redactSource, "text/plain", text) ??
        "";
      const changed = (name: "plugins" | "plugin_values") =>
        publishStateChanged(ctx.bus, ctx.clock.now(), [{ name, id: null }]);

      const trust = () => ctx.settings.get(pluginTrustSetting) ?? [];
      const off = () => ctx.settings.get(pluginOffSetting) ?? [];

      // host와 failures가 서로를 읽으므로 host는 늦게 묶는다.
      let host: ReturnType<typeof createPluginHost> | undefined;
      const failures = createPluginFailures({
        dataRoot: root,
        fs,
        clock: ctx.clock,
        redact,
        lophnVersion: version.value,
        info: (plugin) => {
          const entry = host?.entry(plugin);
          return entry === undefined
            ? undefined
            : {
                sha256: entry.sha256,
                contract: entry.contract,
                off: entry.state === "off",
              };
        },
        contributionOf: (plugin, id) => host?.contributionOf(plugin, id),
        onRecord: () => host?.refresh(),
      });
      const logs = createPluginLogs({
        dataRoot: root,
        fs,
        clock: ctx.clock,
        redact,
      });
      const values = createPluginValues({
        clock: ctx.clock,
        publish: () => changed("plugin_values"),
      });
      const pluginHost = createPluginHost({
        dataRoot: root,
        fs,
        trust,
        off,
        storedSettings: async (plugin) => {
          const text = await fs.readText(
            `${root}/${PLUGIN_SETTINGS_FOLDER}/${plugin}.json`,
          );
          if (text === null) return {};
          try {
            const parsed: unknown = JSON.parse(text);
            return typeof parsed === "object" &&
              parsed !== null &&
              !Array.isArray(parsed)
              ? (parsed as Record<string, unknown>)
              : {};
          } catch {
            return {};
          }
        },
        failures,
        publish: () => changed("plugins"),
      });
      host = pluginHost;
      // backend 상태가 바뀌면 등록에 붙은 adapter도 맞춘다(아래에서 채운다).
      let harnesses: ReturnType<typeof createPluginHarnesses> | undefined;
      const copy = createCopyPort({
        dataRoot: root,
        fs,
        rescan: (plugin) => pluginHost.rescan(plugin),
      });
      const backends = createPluginBackends({
        // 사람의 터미널이 쓰는 login shell env다: plugin이 띄우는 CLI가 사람의 PATH에서 찾혀야 한다. 열 때 읽는다(terminals wiring이 뒤에 선다).
        launch: nodeLaunchBackend(() => ctx.personEnv.env()),
        copy,
        timers,
        nowMs: () => ctx.clock.nowMs(),
        ids: createIdSource({ clock: ctx.clock, random: ctx.random }),
        failures,
        logs,
        values,
        lophnVersion: version.value,
        contributionOf: (plugin, id) => pluginHost.contributionOf(plugin, id),
        settingsOf: (plugin) => pluginHost.entry(plugin)?.settings ?? {},
        changed: () => {
          pluginHost.notify();
          harnesses?.reconcile().catch((thrown) => log("harnesses", thrown));
        },
      });
      const bundles = createPluginBundles({
        host: pluginHost,
        fs,
        build: nodeUiBuilder(),
        failures,
      });
      const lifecycle = createPluginLifecycle({
        host: pluginHost,
        bundles,
        backends,
        dataRoot: root,
        fs,
      });
      // 등록이 먼저 서므로(terminal-agents의 prepare) 여기서 읽는다. lifecycle보다 먼저 구독해 backend가 뜨기 전에 register를 들을 채비를 한다.
      const attached = createPluginHarnesses({
        registry: ctx.harnessRegistry,
        backends,
        host: pluginHost,
        failures,
        copy,
        home: homedir(),
        readFile: (path) => readFile(path),
      });
      harnesses = attached;
      stopHarnesses = attached.stop;
      pluginHost.subscribe(() => {
        attached.reconcile().catch((thrown) => log("harnesses", thrown));
      });
      const reports = createPluginReports(timers);
      pluginHost.subscribe(() => {
        lifecycle.reconcile().catch((thrown) => log("reconcile", thrown));
      });
      stopBackends = () => backends.stopAll();
      stopEvents = createPluginEvents({
        host: pluginHost,
        backends,
        failures,
        delivery: ctx.eventDelivery,
        policy: () =>
          ctx.settings.get(callPolicySetting) ?? DEFAULT_CALL_POLICY,
        clock: ctx.clock,
      }).stop;

      // 폴더는 지켜보지 않는다. 설정 `plugins.*`가 바뀔 때만 다시 읽는다(trust·off는 전부, 설정 값은 그 plugin만).
      stopWatching = ctx.bus.subscribe([{ types: ["StateChanged"] }], {
        send(event) {
          const changes = (
            event.payload as { changes: { name: string; id: string | null }[] }
          ).changes;
          for (const change of changes) {
            if (change.name !== "settings") continue;
            const entry = change.id?.startsWith(`${PLUGIN_SETTINGS_KEY}.`)
              ? change.id.slice(PLUGIN_SETTINGS_KEY.length + 1)
              : null;
            if (entry !== null) {
              host
                .rescan(entry)
                .then(() => {
                  const settings = pluginHost.entry(entry)?.settings;
                  if (settings !== undefined) {
                    backends.send(entry, {
                      type: "settings",
                      values: settings,
                    });
                  }
                })
                .catch((thrown) => log("settings", thrown));
            } else if (
              change.id === null ||
              change.id === PLUGINS_TRUST_KEY ||
              change.id === PLUGINS_OFF_KEY
            ) {
              pluginHost.rescan().catch((thrown) => log("settings", thrown));
            }
          }
        },
        close: () => undefined,
      });

      ctx.provide("pluginHost", pluginHost);
      ctx.provide("pluginBackends", backends);
      ctx.provide("pluginFailures", failures);
      ctx.provide("pluginLogs", logs);
      ctx.provide("pluginValues", values);
      ctx.provide("pluginReports", reports);
      const hooks = createPluginHooks({
        host: pluginHost,
        backends,
        failures,
        logs,
      });
      ctx.provide("pluginHooks", hooks);
      startUp = async () => {
        await pluginHost.rescan();
        for (const entry of pluginHost.entries()) await failures.seed(entry.id);
        pluginHost.refresh();
      };

      const routes = createPluginRoutes({
        host: pluginHost,
        backends,
        failures,
        logs,
        values,
        bundles,
        lifecycle,
        reports,
        fs,
        timers,
        clock: ctx.clock,
        trust: {
          get: trust,
          save: (next) => save(PLUGINS_TRUST_KEY, next),
        },
        off: { get: off, save: (next) => save(PLUGINS_OFF_KEY, next) },
        isDevice: isDevicePrincipal,
        attached: () => ctx.peek.hostLink?.attached() ?? false,
      });
      return ok({
        memory: [...routes.memory, ["plugins/hook", createHookHandler(hooks)]],
        reads: (reads) => {
          for (const [route, handler] of routes.reads)
            reads.set(route, handler);
        },
      });
    },
    async start() {
      await startUp?.();
      return ok(undefined);
    },
    closeIntake() {
      stopWatching?.();
      stopEvents?.();
      stopHarnesses?.();
    },
    async closeChildren() {
      await stopBackends?.();
    },
  };
};
