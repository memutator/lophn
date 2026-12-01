import type { Clock } from "../../base/mod.ts";
import { err, ok, type Result } from "../../base/mod.ts";
import { parseActor } from "../../protocol/base/actor.ts";
import type { JsonObject } from "../../protocol/base/json-values.ts";
import { PLUGIN_ID } from "../../protocol/plugins/ids.ts";
import {
  PLUGIN_SETTINGS_FOLDER,
  type PluginTrustEntry,
  pluginsAction,
  pluginsAttachmentResolve,
  pluginsAttachmentSearch,
  pluginsBundle,
  pluginsDelete,
  pluginsFailures,
  pluginsList,
  pluginsLogs,
  pluginsReload,
  pluginsReport,
  pluginsSetEnabled,
  pluginsSetValue,
  pluginsSlots,
  pluginsStatus,
  pluginsTrust,
  pluginsUntrust,
  pluginsValues,
} from "../../protocol/plugins/mod.ts";
import type { AuthenticatedContext } from "../../protocol/server/mod.ts";
import type { MemoryHandler, ReadHandler } from "../server/mod.ts";
import { createPluginAttachmentHandlers } from "./attachments.ts";
import type { PluginBackends, Timers } from "./backends.ts";
import type { PluginBundles } from "./bundle.ts";
import { PLUGIN_COPIES_FOLDER } from "./copies.ts";
import { hashPluginFolder, PLUGINS_FOLDER } from "./folder.ts";
import type { PluginFs } from "./fs.ts";
import type { PluginHost } from "./host.ts";
import type { PluginLifecycle } from "./lifecycle.ts";
import type { PluginFailures, PluginLogs } from "./records.ts";
import type { PluginReports } from "./reports.ts";
import { slotsHandler } from "./slots.ts";
import type { PluginValues } from "./values.ts";

// `plugins/*` route의 처리기다. 사람의 신뢰를 쓰는 길(trust·untrust)과 기계가 가진 plugin의 code와 값(bundle·report·values·action)은
// agent도 기기도 부르지 못한다: 믿음은 사람이 이 컴퓨터에서 지금 내용을 보고 주는 것이고, plugin의 code와 값은 이 컴퓨터의 창의 것이다.

export const RENDER_WAIT_MS = 3_000;

export type PluginRouteDeps = {
  dataRoot: string;
  host: PluginHost;
  callApp(
    app: string,
    release: string,
    command: string,
    input: JsonObject,
    contribution: string,
    readOnly?: true,
  ): Promise<Result<unknown>>;
  backends: PluginBackends;
  failures: PluginFailures;
  logs: PluginLogs;
  values: PluginValues;
  bundles: PluginBundles;
  lifecycle: PluginLifecycle;
  reports: PluginReports;
  fs: PluginFs;
  timers: Timers;
  clock: Clock;
  trust: {
    get(): readonly PluginTrustEntry[];
    save(next: PluginTrustEntry[]): Result<void>;
  };
  off: {
    get(): readonly string[];
    save(next: string[]): Result<void>;
  };
  // 다른 컴퓨터의 기기 자격인가(`device:<id>`).
  isDevice(who: AuthenticatedContext): boolean;
  // shell이 붙어 있나. 붙어 있지 않으면 render를 기다리지 않는다.
  attached(): boolean;
};

const key = (route: { resource: string; method: string }) =>
  `${route.resource}/${route.method}`;

export function createPluginRoutes(deps: PluginRouteDeps): {
  reads: [string, ReadHandler][];
  memory: [string, MemoryHandler][];
} {
  const { host } = deps;

  // 이 컴퓨터의 사람(창이나 shell main)만이다.
  const localHuman = (who: AuthenticatedContext): Result<void> => {
    if (who.actor !== "user") {
      return err({ code: "forbidden", message: "only the person may do this" });
    }
    return deps.isDevice(who)
      ? err({
          code: "forbidden",
          message: "only this computer's person may do this",
        })
      : ok(undefined);
  };

  const unknown = (plugin: string): Result<never> =>
    err({ code: "not_found", message: `no plugin ${plugin}` });

  const list: ReadHandler = () => ok({ plugins: host.entries() });

  const status: ReadHandler = async (_who, raw) => {
    const { plugin } = pluginsStatus.input.parse(raw);
    const entry = host.entry(plugin);
    if (entry?.owner.kind !== "machine") return unknown(plugin);
    const failed = deps.failures.inHash(plugin, entry.sha256);
    const fallbacks = deps.reports.registrations();
    const stateOf = (id: string): "on" | "fallback" | "off" => {
      if (entry.state !== "on") return "off";
      if (
        failed.some(
          (f) => f.code === "declaration_invalid" && f.contribution === id,
        )
      ) {
        return "off";
      }
      return fallbacks.some(
        (r) =>
          r.plugin === plugin &&
          r.contribution === id &&
          r.state === "fallback",
      )
        ? "fallback"
        : "on";
    };
    return ok({
      ...entry,
      contributions: entry.contributes.map((c) => ({
        id: c.id,
        kind: c.kind,
        state: stateOf(c.id),
      })),
      backend: deps.backends.status(plugin),
      recent: (await deps.failures.read({ plugin, limit: 20 })).failures,
    });
  };

  const failures: ReadHandler = async (_who, raw) => {
    const input = pluginsFailures.input.parse(raw);
    if (input.plugin !== undefined && host.entry(input.plugin) === undefined) {
      return unknown(input.plugin);
    }
    return ok(await deps.failures.read(input));
  };

  const logs: ReadHandler = async (_who, raw) => {
    const input = pluginsLogs.input.parse(raw);
    if (host.entry(input.plugin) === undefined) return unknown(input.plugin);
    return ok(await deps.logs.read(input));
  };

  const values: ReadHandler = (who, raw) => {
    const local = localHuman(who);
    if (!local.ok) return local;
    return ok({
      values: deps.values.list(pluginsValues.input.parse(raw).place),
    });
  };

  const trust: MemoryHandler = async (who, raw) => {
    const local = localHuman(who);
    if (!local.ok) return local;
    const { plugin, sha256 } = pluginsTrust.input.parse(raw);
    const entry = host.entry(plugin);
    const source = host.source(plugin);
    if (entry?.owner.kind !== "machine" || source === undefined)
      return unknown(plugin);
    if (source.bundled) {
      return err({
        code: "forbidden",
        message: "bundled plugins are managed by the installation",
      });
    }
    // 사람이 본 hash가 지금 폴더의 hash와 같을 때만 믿는다. 본 뒤에 바뀐 file은 믿지 않는다.
    const now = await hashPluginFolder(source.dir, deps.fs);
    if (now.sha256 === null || entry.state === "invalid") {
      return err({
        code: "conflict",
        message:
          "the plugin is invalid and cannot be trusted; read its problem and fix it",
      });
    }
    if (now.sha256 !== sha256) {
      return err({
        code: "conflict",
        message:
          "the plugin files changed after you read them; read the plugin again",
      });
    }
    const saved = deps.trust.save([
      ...deps.trust.get().filter((one) => one.plugin !== plugin),
      { plugin, sha256, trusted_at: deps.clock.now() },
    ]);
    if (!saved.ok) return saved;
    await host.rescan(plugin);
    await deps.lifecycle.apply(plugin, "retry");
    return ok({ trusted: true });
  };

  const untrust: MemoryHandler = async (who, raw) => {
    const local = localHuman(who);
    if (!local.ok) return local;
    const { plugin } = pluginsUntrust.input.parse(raw);
    if (host.entry(plugin)?.owner.kind !== "machine") return unknown(plugin);
    if (host.source(plugin)?.bundled) {
      return err({
        code: "forbidden",
        message: "bundled plugins are managed by the installation",
      });
    }
    const saved = deps.trust.save(
      deps.trust.get().filter((one) => one.plugin !== plugin),
    );
    if (!saved.ok) return saved;
    await host.rescan(plugin);
    await deps.lifecycle.apply(plugin);
    return ok({ trusted: false });
  };

  const remove: MemoryHandler = async (who, raw) => {
    const local = localHuman(who);
    if (!local.ok) return local;
    const { plugin } = pluginsDelete.input.parse(raw);
    if (host.entry(plugin)?.owner.kind !== "machine") return unknown(plugin);
    if (host.source(plugin)?.bundled) {
      return err({
        code: "forbidden",
        message: "bundled plugins are managed by the installation",
      });
    }
    const nextTrust = deps.trust.get().filter((one) => one.plugin !== plugin);
    if (nextTrust.length !== deps.trust.get().length) {
      const savedTrust = deps.trust.save(nextTrust);
      if (!savedTrust.ok) return savedTrust;
    }
    const nextOff = deps.off.get().filter((id) => id !== plugin);
    if (nextOff.length !== deps.off.get().length) {
      const savedOff = deps.off.save(nextOff);
      if (!savedOff.ok) return savedOff;
    }
    await deps.fs.remove(`${deps.dataRoot}/${PLUGINS_FOLDER}/${plugin}`);
    await host.rescan(plugin);
    await deps.lifecycle.apply(plugin);
    await deps.fs.remove(`${deps.dataRoot}/${PLUGIN_COPIES_FOLDER}/${plugin}`);
    await deps.fs.remove(
      `${deps.dataRoot}/${PLUGIN_SETTINGS_FOLDER}/${plugin}.json`,
    );
    return ok({ deleted: true });
  };

  const setEnabled: MemoryHandler = async (_who, raw) => {
    const { plugin, enabled } = pluginsSetEnabled.input.parse(raw);
    const ids =
      plugin === "*"
        ? host
            .entries()
            .filter((entry) => entry.owner.kind === "machine")
            .map((entry) => entry.id)
        : [plugin];
    if (plugin !== "*" && host.entry(plugin)?.owner.kind !== "machine") {
      return unknown(plugin);
    }
    const off = deps.off.get().filter((id) => !ids.includes(id));
    const saved = deps.off.save(enabled ? off : [...off, ...ids]);
    if (!saved.ok) return saved;
    await host.rescan();
    for (const id of ids) {
      await deps.lifecycle.apply(id, enabled ? "retry" : "ensure");
    }
    return ok({ plugins: [...deps.off.get()] });
  };

  const reload: MemoryHandler = async (_who, raw) => {
    const { plugin } = pluginsReload.input.parse(raw);
    if (!PLUGIN_ID.test(plugin)) return unknown(plugin);
    await host.rescan(plugin);
    const found = host.entry(plugin);
    if (found === undefined) return unknown(plugin);
    // shell이 붙어 있으면 새 hash의 첫 render를 기다린다. 보고가 먼저 닿을 수 있어 모으기부터 걸어 둔다.
    const collecting =
      deps.attached() && found.state === "on" && found.sha256 !== null
        ? deps.reports.collect(plugin, found.sha256, RENDER_WAIT_MS)
        : null;
    const applied = await deps.lifecycle.apply(plugin, "restart");
    host.notify();
    return ok({
      check: host.source(plugin)?.issues ?? [],
      ...applied,
      render: collecting === null ? null : await collecting,
    });
  };

  const bundle: ReadHandler = async (who, raw) => {
    const local = localHuman(who);
    if (!local.ok) return local;
    const { plugin, sha256, file } = pluginsBundle.input.parse(raw);
    const entry = host.entry(plugin);
    // 믿고 켜진 plugin의 지금 hash만 준다.
    if (entry?.state !== "on" || entry.sha256 !== sha256) {
      return unknown(plugin);
    }
    const built = await deps.bundles.get(plugin);
    if (built === "none" || !("js" in built)) {
      return err({ code: "not_found", message: `no bundle for ${plugin}` });
    }
    if (file === "ui.css") {
      return built.css === null
        ? err({ code: "not_found", message: "the bundle has no css" })
        : ok({ content_type: "text/css", text: built.css });
    }
    return ok({ content_type: "text/javascript", text: built.js });
  };

  const setValue: MemoryHandler = (who, raw) => {
    const actor = parseActor(who.actor);
    if (actor?.kind !== "app" || who.conditions.mode !== "live") {
      return err({
        code: "forbidden",
        message: "only a live app may set its values",
      });
    }
    const { contribution, target, surface } = pluginsSetValue.input.parse(raw);
    const value = host.appValueContribution(actor.id, contribution);
    if (value === undefined) {
      return err({
        code: "invalid_input",
        message: "the app has no such value contribution",
      });
    }
    if (who.conditions.release !== value.release) {
      return err({
        code: "conflict",
        message:
          "the app credential and value contribution belong to different releases",
      });
    }
    const problem = deps.values.set(
      { kind: "app", app: actor.id },
      contribution,
      value.contribution.place,
      target,
      surface,
    );
    return problem === null
      ? ok({ set: true })
      : err({ code: "invalid_input", message: problem });
  };

  const action: MemoryHandler = async (who, raw) => {
    const local = localHuman(who);
    if (!local.ok) return local;
    const input = pluginsAction.input.parse(raw);
    if (input.owner.kind === "app") {
      const { app } = input.owner;
      const value = host.appValueContribution(app, input.contribution);
      if (value?.contribution.on_action === undefined) {
        return err({ code: "not_found", message: "no such app value action" });
      }
      const called = await deps.callApp(
        app,
        value.release,
        value.contribution.on_action.app_command,
        {
          target: input.target,
          action: input.action,
        },
        input.contribution,
      );
      return called.ok
        ? ok({})
        : err({ code: "unavailable", message: called.error.message });
    }
    if (host.entry(input.owner.plugin)?.state !== "on") {
      return unknown(input.owner.plugin);
    }
    return deps.backends.send(input.owner.plugin, {
      type: "action",
      contribution: input.contribution,
      target: input.target,
      action: input.action,
    })
      ? ok({})
      : err({
          code: "unavailable",
          message: "the plugin backend is not running",
        });
  };

  const report: MemoryHandler = async (who, raw) => {
    const local = localHuman(who);
    if (!local.ok) return local;
    const input = pluginsReport.input.parse(raw);
    for (const one of input.failures) {
      // 창은 contract 판을 모른다. plugin이 있으면 core가 가진 선언의 판으로 채운다(`contract_changed`는 record가 정한다).
      const contract =
        one.plugin === null ? null : host.entry(one.plugin)?.contract;
      deps.reports.failed(
        await deps.failures.record({
          ...one,
          contract_version: one.contract_version ?? contract ?? null,
          window: input.window,
        }),
      );
    }
    for (const line of input.logs) {
      if (host.entry(line.plugin) === undefined) continue;
      await deps.logs.append(line.plugin, {
        source: "ui",
        level: line.level,
        text: line.text,
        window: input.window,
      });
    }
    if (input.registrations !== undefined) {
      deps.reports.setRegistrations(input.window, input.registrations);
    }
    if (input.rendered !== undefined) {
      deps.reports.rendered(input.window, input.rendered);
    }
    return ok({});
  };

  const attachments = createPluginAttachmentHandlers({
    host,
    backends: deps.backends,
    failures: deps.failures,
    timers: deps.timers,
    callApp: deps.callApp,
    isDevice: deps.isDevice,
  });

  return {
    reads: [
      [key(pluginsList), list],
      [key(pluginsStatus), status],
      [key(pluginsFailures), failures],
      [key(pluginsLogs), logs],
      [key(pluginsSlots), slotsHandler(deps.reports)],
      [key(pluginsValues), values],
      [key(pluginsBundle), bundle],
      [key(pluginsAttachmentSearch), attachments.search],
      [key(pluginsAttachmentResolve), attachments.resolve],
    ],
    memory: [
      [key(pluginsTrust), trust],
      [key(pluginsUntrust), untrust],
      [key(pluginsDelete), remove],
      [key(pluginsSetEnabled), setEnabled],
      [key(pluginsReload), reload],
      [key(pluginsAction), action],
      [key(pluginsSetValue), setValue],
      [key(pluginsReport), report],
    ],
  };
}
