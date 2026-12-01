import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import {
  createIdSource,
  cryptoRandom,
  err,
  manualClock,
  ok,
} from "../../base/mod.ts";
import {
  PLUGIN_CONTRACT_VERSION,
  type PluginTrustEntry,
  pluginsSetValue,
} from "../../protocol/plugins/mod.ts";
import type { AuthenticatedContext } from "../../protocol/server/mod.ts";
import { type BackendChild, createPluginBackends } from "./backends.ts";
import { createPluginBundles } from "./bundle.ts";
import { createCopyPort } from "./copies.ts";
import { hashPluginFolder } from "./folder.ts";
import { nodePluginFs } from "./fs.ts";
import { type AppPluginSource, createPluginHost } from "./host.ts";
import { createPluginLifecycle } from "./lifecycle.ts";
import { createPluginFailures, createPluginLogs } from "./records.ts";
import { createPluginReports } from "./reports.ts";
import { createPluginRoutes, type PluginRouteDeps } from "./routes.ts";
import { createPluginValues } from "./values.ts";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

const who = (actor: string, principal = "local"): AuthenticatedContext => ({
  principal,
  actor,
  scope: { operations: [], targets: {} },
  conditions: {},
  credential_ref: "ref",
});
const person = who("user");
const agent = who("agent:ses_01JABCDEFGHJKMNPQRSTVWXYZ0", "agent");
const device = who("user", "device:other-computer");

// 자식 process를 띄우지 않는다. `launch`는 가짜이고 `start`를 받으면 바로 `ready`를 낸다.
async function prepare(options?: {
  apps: () => Promise<readonly AppPluginSource[]>;
  callApp: PluginRouteDeps["callApp"];
}) {
  const root = await mkdtemp(join(tmpdir(), "plugin-routes-"));
  roots.push(root);
  const dir = join(root, "plugins", "demo");
  await mkdir(dir, { recursive: true });
  const write = (name: string, text: string) =>
    writeFile(join(dir, name), text);
  await write(
    "plugin.json",
    JSON.stringify({
      id: "demo",
      name: "Demo",
      contract: PLUGIN_CONTRACT_VERSION,
      ui: "ui.js",
      backend: "backend.js",
      contributes: [
        { kind: "value", id: "badge", place: "session_badge", title: "Badge" },
      ],
    }),
  );
  await write("ui.js", "export const a = 1;");
  await write("backend.js", "export default { activate() {} };");

  const clock = manualClock(Date.UTC(2026, 0, 1));
  let trusted: PluginTrustEntry[] = [];
  let off: string[] = [];
  const launched: string[] = [];
  const built: string[] = [];
  const launch = ({ dir: where }: { dir: string }): BackendChild => {
    launched.push(where);
    let deliver: (message: unknown) => void = () => undefined;
    const exits: (() => void)[] = [];
    return {
      send(message) {
        const type = (message as { type: string }).type;
        if (type === "start") queueMicrotask(() => deliver({ type: "ready" }));
        if (type === "stop") for (const exit of exits) exit();
      },
      onMessage: (handler) => {
        deliver = handler;
      },
      onLine: () => undefined,
      onExit: (handler) => {
        exits.push(() => handler({ code: 0, signal: null }));
      },
      kill: () => undefined,
    };
  };
  const timers = { set: () => 0, clear: () => undefined };
  const fs = nodePluginFs;
  let host!: ReturnType<typeof createPluginHost>;
  const failures = createPluginFailures({
    dataRoot: root,
    fs,
    clock,
    redact: (text) => text,
    lophnVersion: "0.0.0",
    info: (plugin) => {
      const entry = host?.entry(plugin);
      return (
        entry && {
          sha256: entry.sha256,
          contract: entry.contract,
          off: entry.state === "off",
        }
      );
    },
    contributionOf: (plugin, id) => host?.contributionOf(plugin, id),
  });
  const logs = createPluginLogs({
    dataRoot: root,
    fs,
    clock,
    redact: (t) => t,
  });
  const values = createPluginValues({ clock, publish: () => undefined });
  host = createPluginHost({
    clock,
    apps: options?.apps ?? (async () => []),
    dataRoot: root,
    fs,
    trust: () => trusted,
    off: () => off,
    storedSettings: async () => ({}),
    failures,
    publish: () => undefined,
  });
  const backends = createPluginBackends({
    launch,
    copy: createCopyPort({
      dataRoot: root,
      fs,
      rescan: (plugin) => host.rescan(plugin),
    }),
    timers,
    nowMs: () => clock.nowMs(),
    ids: createIdSource({ clock, random: cryptoRandom }),
    failures,
    logs,
    values,
    lophnVersion: "0.0.0",
    contributionOf: (plugin, id) => host.contributionOf(plugin, id),
    settingsOf: () => ({}),
    changed: () => undefined,
  });
  const bundles = createPluginBundles({
    host,
    fs,
    build: async () => {
      built.push("ui");
      return ok({ js: "bundled", css: null });
    },
    failures,
  });
  const lifecycle = createPluginLifecycle({
    host,
    bundles,
    backends,
    dataRoot: root,
    fs,
  });
  const routes = createPluginRoutes({
    dataRoot: root,
    host,
    callApp:
      options?.callApp ??
      (() => Promise.resolve(err({ code: "unavailable", message: "no app" }))),
    backends,
    failures,
    logs,
    values,
    bundles,
    lifecycle,
    reports: createPluginReports(timers),
    fs,
    timers,
    clock,
    trust: {
      get: () => trusted,
      save: (next) => {
        trusted = next;
        return ok(undefined);
      },
    },
    off: {
      get: () => off,
      save: (next) => {
        off = next;
        return ok(undefined);
      },
    },
    isDevice: (context) => context.principal.startsWith("device:"),
    attached: () => false,
  });
  const handlers = new Map([...routes.reads, ...routes.memory]);
  await host.rescan();
  await host.rescanApps();
  return {
    root,
    dir,
    write,
    launched,
    built,
    host,
    trusted: () => trusted,
    off: () => off,
    hash: async () => (await hashPluginFolder(dir, fs)).sha256 as string,
    call: async (
      route: string,
      context: AuthenticatedContext,
      input: unknown,
    ) => {
      const handler = handlers.get(route);
      if (handler === undefined)
        return err({ code: "internal" as const, message: route });
      return await handler(context, input);
    },
  };
}

const code = (result: { ok: boolean; error?: { code: string } }) =>
  result.ok ? "ok" : result.error?.code;

test("a plugin that is not approved or changed after approval loads nothing until the person approves its current hash", async () => {
  const t = await prepare();
  const first = await t.hash();
  const bundle = (sha256: string) =>
    t.call("plugins/bundle", person, { plugin: "demo", sha256, file: "ui.js" });

  // 믿지 않은 plugin: 묶음도 backend도 없다.
  assert.equal(t.host.entry("demo")?.state, "untrusted");
  assert.equal(code(await bundle(first)), "not_found");
  assert.deepEqual(t.launched, []);

  // agent와 다른 컴퓨터는 승인하지 못하고, 사람이 본 것과 다른 hash의 승인은 conflict다.
  const trust = (context: AuthenticatedContext, sha256: string) =>
    t.call("plugins/trust", context, { plugin: "demo", sha256 });
  assert.equal(code(await trust(agent, first)), "forbidden");
  assert.equal(code(await trust(device, first)), "forbidden");
  assert.equal(code(await trust(person, "0".repeat(64))), "conflict");
  assert.deepEqual(t.trusted(), []);
  assert.deepEqual(t.launched, []);

  // 사람이 지금 hash를 승인하면 묶음이 오고 backend가 뜬다.
  assert.equal(code(await trust(person, first)), "ok");
  assert.equal(code(await bundle(first)), "ok");
  assert.equal(t.launched.length, 1);
  assert.equal(
    code(
      await t.call("plugins/bundle", agent, {
        plugin: "demo",
        sha256: first,
        file: "ui.js",
      }),
    ),
    "forbidden",
  );

  // 승인 뒤 file 하나를 고치면(reload는 agent도 부른다) changed다: 묶음도 없고 backend도 멈춘다.
  await t.write("ui.js", "export const a = 2;");
  assert.equal(
    code(await t.call("plugins/reload", agent, { plugin: "demo" })),
    "ok",
  );
  const second = await t.hash();
  assert.notEqual(second, first);
  assert.equal(t.host.entry("demo")?.state, "changed");
  assert.equal(code(await bundle(first)), "not_found");
  assert.equal(code(await bundle(second)), "not_found");
  assert.equal(t.launched.length, 1);
  const status = await t.call("plugins/status", agent, { plugin: "demo" });
  assert.equal(
    (status as { value: { backend: string } }).value.backend,
    "none",
  );

  // 새 내용을 사람이 승인해야 다시 선다.
  assert.equal(code(await trust(person, second)), "ok");
  assert.equal(code(await bundle(second)), "ok");
  assert.equal(t.launched.length, 2);
});

test("a bundle is not handed out once a file changed after approval, even without a rescan", async () => {
  const t = await prepare();
  const approved = await t.hash();
  await t.call("plugins/trust", person, { plugin: "demo", sha256: approved });
  await t.write("backend.js", "export default { activate() { throw 1; } };");
  const result = await t.call("plugins/bundle", person, {
    plugin: "demo",
    sha256: approved,
    file: "ui.js",
  });
  assert.equal(code(result), "not_found");
  assert.equal(t.host.entry("demo")?.state, "changed");
});

test("app credentials can only publish their own values and actions stay with that app and release", async () => {
  const app = "app_01h455vb4pex5v6nkc6gd5fd01";
  const other = "app_01h455vb4pex5v6nkc6gd5fd02";
  const oldRelease = "rel_01h455vb4pex5v6nkc6gd5fd01";
  const newRelease = "rel_01h455vb4pex5v6nkc6gd5fd02";
  const value = (id: string, command: string) => ({
    kind: "value",
    id,
    place: "session_badge",
    title: id,
    on_action: { app_command: command },
  });
  let activeRelease = oldRelease;
  const dispatched: unknown[] = [];
  const t = await prepare({
    apps: async () => [
      {
        app,
        release: activeRelease,
        name: "First",
        description: "",
        contributes: [
          { kind: "tray", id: "badge", title: "Badge", app_screen: {} },
          value(
            "badge",
            activeRelease === oldRelease ? "open-first" : "open-new",
          ),
        ],
      },
      {
        app: other,
        release: oldRelease,
        name: "Second",
        description: "",
        contributes: [
          value("badge", "open-second"),
          value("other-only", "open-other"),
        ],
      },
    ],
    async callApp(owner, release, command, input) {
      if (release !== (owner === app ? activeRelease : oldRelease)) {
        return err({
          code: "unavailable",
          message: "the contribution's release is no longer active",
        });
      }
      dispatched.push({ owner, release, command, input });
      return ok(undefined);
    },
  });
  const actor = {
    ...who(`app:${app}`),
    conditions: { app, mode: "live", release: oldRelease },
  };
  const otherActor = {
    ...who(`app:${other}`),
    conditions: { app: other, mode: "live", release: oldRelease },
  };
  const input = {
    contribution: "badge",
    target: { session: "ses_01h455vb4pex5v6nkc6gd5fd01" },
    surface: ["first"],
  };
  const set = (who: AuthenticatedContext, body: unknown) =>
    t.call("plugins/set_value", who, body);
  assert.equal(
    pluginsSetValue.input.safeParse({ ...input, app: other }).success,
    false,
  );
  assert.equal(code(await set(person, input)), "forbidden");
  assert.equal(
    code(await set(actor, { ...input, contribution: "other-only" })),
    "invalid_input",
  );
  assert.equal(
    code(await set(actor, { ...input, surface: ["x".repeat(16384)] })),
    "invalid_input",
  );
  assert.equal(code(await set(actor, input)), "ok");
  assert.equal(
    code(await set(otherActor, { ...input, surface: ["second"] })),
    "ok",
  );
  assert.equal(code(await set(actor, { ...input, surface: null })), "ok");
  const read = await t.call("plugins/values", person, {});
  assert.ok(read.ok);
  assert.deepEqual((read.value as { values: unknown[] }).values, [
    {
      owner: { kind: "app", app: other },
      contribution: "badge",
      place: "session_badge",
      target: input.target,
      surface: ["second"],
      at: "2026-01-01T00:00:00.000Z",
    },
  ]);

  const action = { name: "open", context: { command: "spoofed" } };
  const click = (owner: string, contribution = "badge") =>
    t.call("plugins/action", person, {
      owner: { kind: "app", app: owner },
      contribution,
      target: input.target,
      action,
    });
  assert.equal(code(await click(app, "other-only")), "not_found");
  assert.equal(code(await click(app)), "ok");
  assert.equal(code(await click(other)), "ok");
  activeRelease = newRelease;
  assert.equal(code(await click(app)), "unavailable");
  await t.host.rescanApps();
  assert.equal(code(await set(actor, input)), "conflict");
  assert.equal(code(await click(app)), "ok");
  assert.deepEqual(dispatched, [
    {
      owner: app,
      release: oldRelease,
      command: "open-first",
      input: { target: input.target, action },
    },
    {
      owner: other,
      release: oldRelease,
      command: "open-second",
      input: { target: input.target, action },
    },
    {
      owner: app,
      release: newRelease,
      command: "open-new",
      input: { target: input.target, action },
    },
  ]);
  for (const [route, extra] of [
    ["status", {}],
    ["set_enabled", { enabled: false }],
    ["reload", {}],
    ["trust", { sha256: "a".repeat(64) }],
    ["untrust", {}],
  ] as const) {
    assert.equal(
      code(await t.call(`plugins/${route}`, person, { plugin: app, ...extra })),
      "not_found",
      route,
    );
  }
});

test("only a local person can use an active app's declared attachment commands", async () => {
  const app = "app_01h455vb4pex5v6nkc6gd5fd01";
  const release = "rel_01h455vb4pex5v6nkc6gd5fd01";
  let active = true;
  const calls: unknown[] = [];
  const t = await prepare({
    apps: async () =>
      active
        ? [
            {
              app,
              release,
              name: "Memo",
              description: "",
              contributes: [
                {
                  kind: "attachment_source",
                  id: "notes",
                  title: "Notes",
                  search: { app_command: "notes.search" },
                  resolve: { app_command: "notes.resolve" },
                },
              ],
            },
          ]
        : [],
    async callApp(app, release, command, input, contribution, readOnly) {
      calls.push({ app, release, command, input, contribution, readOnly });
      return command === "notes.search"
        ? ok({ items: [{ id: "note/1", title: "First note" }] })
        : ok({ text: "note body", title: "First note" });
    },
  });

  const search = (who: AuthenticatedContext, contribution = "notes") =>
    t.call("plugins/attachment_search", who, {
      app,
      contribution,
      query: "first",
      limit: 1,
    });
  const resolve = (who: AuthenticatedContext) =>
    t.call("plugins/attachment_resolve", who, {
      app,
      contribution: "notes",
      id: "note/1",
    });
  for (const who of [agent, device]) {
    assert.equal(code(await search(who)), "forbidden");
    assert.equal(code(await resolve(who)), "forbidden");
  }
  assert.equal(code(await search(person, "unknown")), "not_found");
  assert.deepEqual(calls, []);
  assert.deepEqual(
    await search(person),
    ok({ items: [{ id: "note/1", title: "First note" }] }),
  );
  assert.deepEqual(
    await resolve(person),
    ok({
      text: "note body",
      title: "First note",
      uri: `lophn-attachment:app.${app}.notes/note%2F1`,
      truncated: false,
    }),
  );
  assert.deepEqual(calls, [
    {
      app,
      release,
      command: "notes.search",
      input: { query: "first", limit: 1 },
      contribution: "notes",
      readOnly: true,
    },
    {
      app,
      release,
      command: "notes.resolve",
      input: { id: "note/1" },
      contribution: "notes",
      readOnly: true,
    },
  ]);

  active = false;
  await t.host.rescanApps();
  assert.equal(code(await search(person)), "not_found");
  assert.equal(code(await resolve(person)), "not_found");
  assert.equal(calls.length, 2);
});

test("plugins/delete is local-human only, clears trust/off/files/copies/settings, and refuses unknown plugins", async () => {
  const t = await prepare();
  const sha256 = await t.hash();
  assert.equal(
    code(await t.call("plugins/trust", person, { plugin: "demo", sha256 })),
    "ok",
  );
  assert.equal(
    code(
      await t.call("plugins/set_enabled", person, {
        plugin: "demo",
        enabled: false,
      }),
    ),
    "ok",
  );
  await mkdir(join(t.root, "plugin-copies", "demo", sha256), {
    recursive: true,
  });
  await mkdir(join(t.root, "plugin-settings"), { recursive: true });
  await writeFile(join(t.root, "plugin-settings", "demo.json"), "{}");

  assert.equal(
    code(await t.call("plugins/delete", agent, { plugin: "demo" })),
    "forbidden",
  );
  assert.equal(
    code(await t.call("plugins/delete", device, { plugin: "demo" })),
    "forbidden",
  );
  assert.equal(
    code(await t.call("plugins/delete", person, { plugin: "missing" })),
    "not_found",
  );

  assert.deepEqual(
    await t.call("plugins/delete", person, { plugin: "demo" }),
    ok({ deleted: true }),
  );
  assert.deepEqual(t.trusted(), []);
  assert.deepEqual(t.off(), []);
  assert.equal(t.host.entry("demo"), undefined);
  assert.equal(await nodePluginFs.kindOf(t.dir), null);
  assert.equal(
    await nodePluginFs.kindOf(join(t.root, "plugin-copies", "demo")),
    null,
  );
  assert.equal(
    await nodePluginFs.kindOf(join(t.root, "plugin-settings", "demo.json")),
    null,
  );
});
