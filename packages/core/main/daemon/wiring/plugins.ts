import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import { appGet, appList } from "../../../../protocol/apps/apps.ts";
import { appTools } from "../../../../protocol/apps/declaration/read.ts";
import { publishStateChanged } from "../../../../protocol/events/changes.ts";
import {
  PLUGIN_SETTINGS_FOLDER,
  PLUGIN_SETTINGS_KEY,
  PLUGINS_OFF_KEY,
  PLUGINS_TRUST_KEY,
} from "../../../../protocol/plugins/mod.ts";
import type { RequestContext } from "../../../../protocol/server/mod.ts";
import { platformPath } from "../../../install-and-update/mod.ts";
import { nodeLaunchBackend } from "../../../plugins/backend-launch.ts";
import { createCopyPort } from "../../../plugins/copies.ts";
import { createPluginEvents } from "../../../plugins/events/mod.ts";
import { createPluginHarnesses } from "../../../plugins/harness/bridge.ts";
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
// 앱의 active release 선언은 같은 목록에 선언만 싣는다.
const APP_READS: RequestContext = {
  principal: "machine:plugins",
  actor: "machine",
  scope: {
    operations: [appGet.name, appList.name, appTools.name],
    targets: {},
  },
  conditions: {},
  credential_ref: "machine:plugins",
};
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
        bundled: new Map([
          [
            "lophn-quick-launch",
            platformPath(
              import.meta.url,
              "packages",
              "core",
              "plugins",
              "bundled",
              "lophn-quick-launch",
            ),
          ],
        ]),
        fs,
        clock: ctx.clock,
        apps: async () => {
          const readers = ctx.runtime.readers;
          let cursor: string | undefined;
          const sources = [];
          do {
            const listed = await readers.read(appList, APP_READS, {
              status: "active",
              ...(cursor === undefined ? {} : { cursor }),
            });
            if (!listed.ok) throw new Error(listed.error.message);
            const page = listed.value as ReturnType<
              typeof appList.output.parse
            >;
            for (const app of page.apps) {
              if (app.active_release === null) continue;
              const read = await readers.read(appTools, APP_READS, {
                app: app.id,
              });
              if (!read.ok) {
                if (read.error.code === "not_found") continue;
                throw new Error(read.error.message);
              }
              const declaration = read.value as ReturnType<
                typeof appTools.output.parse
              >;
              if (declaration.plugin === undefined) continue;
              sources.push({
                app: app.id,
                release: declaration.release,
                name: app.name,
                description: app.description,
                contributes: declaration.plugin.contributes,
              });
            }
            cursor = page.next_cursor ?? undefined;
          } while (cursor !== undefined);
          return sources;
        },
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
      let appReleases = new Map<string, string>();
      pluginHost.subscribe(() => {
        const next = new Map<string, string>();
        for (const entry of pluginHost.entries()) {
          if (entry.owner.kind === "app")
            next.set(entry.id, entry.owner.release);
        }
        for (const [app, release] of appReleases) {
          if (next.get(app) !== release) values.clear({ kind: "app", app });
        }
        appReleases = next;
      });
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
        clock: ctx.clock,
      }).stop;

      // 폴더는 지켜보지 않는다. 설정 `plugins.*`가 바뀔 때만 다시 읽는다(trust·off는 전부, 설정 값은 그 plugin만).
      stopWatching = ctx.bus.subscribe(
        [{ types: ["StateChanged", "AppViewChanged"] }],
        {
          send(event) {
            if (event.type === "AppViewChanged") {
              pluginHost
                .rescanApps()
                .catch((thrown) => log("app plugins", thrown));
              return;
            }
            const changes = (
              event.payload as {
                changes: { name: string; id: string | null }[];
              }
            ).changes;
            if (changes.some((change) => change.name === "apps")) {
              pluginHost
                .rescanApps()
                .catch((thrown) => log("app plugins", thrown));
            }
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
        },
      );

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
        await pluginHost.rescanApps();
      };

      const routes = createPluginRoutes({
        dataRoot: root,
        host: pluginHost,
        callApp: async (app, release, name, input, contribution, readOnly) => {
          const active = await ctx.runtime.readers.read(appGet, APP_READS, {
            app,
          });
          if (!active.ok) return active;
          const current = (
            active.value as ReturnType<typeof appGet.output.parse>
          ).app;
          if (
            current.status !== "active" ||
            current.active_release !== release
          ) {
            return err({
              code: "unavailable",
              message: "the contribution's release is no longer active",
            });
          }
          if (readOnly) {
            const found = await ctx.runtime.readers.read(appTools, APP_READS, {
              app,
              release,
            });
            if (!found.ok) return found;
            const { tools } = found.value as ReturnType<
              typeof appTools.output.parse
            >;
            if (
              !tools.some(
                (tool) => tool.name === name && tool.effect === "read",
              )
            ) {
              return err({
                code: "forbidden",
                message: "app attachment sources require a read command",
              });
            }
          }
          const path = ctx.peek.appCallPath;
          if (path === undefined)
            return err({
              code: "unavailable",
              message: "the app call path is not ready",
            });
          const called = await path.call(
            {
              target: { mode: "live", app, release },
              kind: "command",
              name,
              input,
              caller: {
                kind: "person",
                view_session: `${readOnly ? "plugin-attachment" : "plugin-value"}:${contribution}`,
              },
            },
            { actor: "user" },
          );
          if (!called.ok) return called;
          const outcome = called.value.outcome;
          return outcome.status === "succeeded"
            ? ok(outcome.result)
            : err({
                code: "unavailable",
                message:
                  outcome.status === "failed"
                    ? outcome.error.message
                    : "the app command is unavailable",
              });
        },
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
