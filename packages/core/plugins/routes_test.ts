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
} from "../../protocol/plugins/mod.ts";
import type { AuthenticatedContext } from "../../protocol/server/mod.ts";
import { type BackendChild, createPluginBackends } from "./backends.ts";
import { createPluginBundles } from "./bundle.ts";
import { createCopyPort } from "./copies.ts";
import { hashPluginFolder } from "./folder.ts";
import { nodePluginFs } from "./fs.ts";
import { createPluginHost } from "./host.ts";
import { createPluginLifecycle } from "./lifecycle.ts";
import { createPluginFailures, createPluginLogs } from "./records.ts";
import { createPluginReports } from "./reports.ts";
import { createPluginRoutes } from "./routes.ts";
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
async function prepare() {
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
    host,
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
  return {
    dir,
    write,
    launched,
    built,
    host,
    trusted: () => trusted,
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
