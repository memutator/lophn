import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  createPluginRig,
  flushAll,
} from "../../../../tests/support/plugins/rig.ts";
import { manualClock } from "../../../base/clock.ts";
import { createIdSource } from "../../../base/id.ts";
import { ok } from "../../../base/mod.ts";
import { seededRandom } from "../../../base/random.ts";
import type {
  AcpSessionHandle,
  AcpUpdate,
  HarnessGuiAdapter,
} from "../../../protocol/acp/mod.ts";
import { builtinGuiAdapter } from "../../harness-gui/messages/builtin.ts";
import { createHarnessRegistry } from "../../harness-registry/mod.ts";
import { createPluginHarnesses } from "./bridge.ts";

// 한 plugin의 backend가 보낸 harness 메시지는 그 plugin이 연 run에만 닿고, 선언하지 않았거나 gui가 맞지 않는 harness는 등록에 붙지 않으며,
// backend가 멈추면 떼고 열린 run에 끝난 turn이 보인다.
const clock = manualClock(0);
const ids = createIdSource({ clock, random: seededRandom(1) });
const spawn = () => {
  throw new Error("not used");
};

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

const harness = (id: string, gui: unknown) => ({
  kind: "harness",
  id,
  label: id,
  terminal: {
    commands: [id],
    process: {},
    version_probe: null,
    interrupt_keys: [],
    skill_dir: null,
    hook: null,
    events: {},
    stdout: {},
    session: { id: [], name: [], resume: null },
  },
  gui,
  runtime: true,
});

function handle() {
  const published: AcpUpdate[] = [];
  const session: AcpSessionHandle = {
    id: "win_1",
    publish: (update) => void published.push(update),
    onInput: () => undefined,
    onClose: () => undefined,
    close: () => undefined,
  };
  return { session, published };
}

const register = (harness: string) => ({
  type: "harness.register",
  harness,
  handoff: "restart",
  catalog_scope: "global",
  capabilities: { sessions: false, rewind_preview: false },
});

async function setup() {
  const rig = await createPluginRig({
    a: {
      backend: true,
      contributes: [
        harness("one", { adapter: true }),
        harness("fixed", { acp: { command: ["x"], dialect: false } }),
        harness("nogui", null),
      ],
    },
    b: { backend: true, contributes: [harness("one", { adapter: true })] },
  });
  closers.push(rig.close);
  const registry = createHarnessRegistry({
    builtinGui: {},
    plugins: () => rig.host,
    failures: () => rig.failures,
    readFile: () => new Uint8Array(),
  });
  const harnesses = createPluginHarnesses({
    registry,
    backends: rig.backends,
    host: rig.host,
    failures: rig.failures,
    copy: rig.copy,
    home: "/home/test",
    readFile: () => Promise.reject(new Error("no files")),
  });
  rig.onChanged = () => void harnesses.reconcile();
  // 시작 요청에는 바로 답한다.
  rig.onReceive = (child, message) => {
    if (message.type === "harness.start") {
      child.emit({
        type: "harness.result",
        call: message.call,
        result: { ok: true, value: null },
      });
    }
  };
  await rig.approve("a");
  await rig.approve("b");
  await harnesses.reconcile();
  await rig.lifecycle.reconcile();
  await harnesses.reconcile();
  const child = (plugin: string) =>
    rig.children.filter((one) => one.plugin === plugin).at(-1);
  return { rig, registry, harnesses, child };
}

async function open(
  registry: ReturnType<typeof createHarnessRegistry>,
  id: string,
) {
  const { session, published } = handle();
  const started = await registry.entry(id)?.gui?.start({
    terminal: null,
    cwd: "/w",
    session,
    spawn,
    clock,
    ids,
    env: {},
  });
  assert.equal(started?.ok, true);
  return published;
}

const runOf = (child: { received: Record<string, unknown>[] } | undefined) =>
  child?.received.find((one) => one.type === "harness.start")?.run;

test("a backend's harness messages reach only the runs its own plugin opened", async () => {
  const { registry, child } = await setup();
  child("a")?.emit(register("plugin.a.one"));
  child("b")?.emit(register("plugin.b.one"));
  assert.notEqual(registry.entry("plugin.a.one")?.gui, null);
  assert.notEqual(registry.entry("plugin.b.one")?.gui, null);

  const fromA = await open(registry, "plugin.a.one");
  const fromB = await open(registry, "plugin.b.one");
  // 내장 harness의 run도 같은 handle 계약 위에 있다.
  const builtin = handle();
  const adapter: HarnessGuiAdapter = {
    handoff: "restart",
    catalogScope: "global",
    fetchCatalog: async () =>
      ok({ models: [], defaults: { model: null, options: {} } }),
    exitTui: async () => ok(undefined),
    start: async () =>
      ok({
        stop: async () => undefined,
        tuiCommand: () => ({ reason: "No terminal view" }),
        sessionId: () => null,
        running: () => ({ turn: false, tasks: 0 }),
      }),
  };
  await builtinGuiAdapter("claude", adapter).start({
    terminal: null,
    cwd: "/w",
    session: builtin.session,
    spawn,
    clock,
    ids,
    env: {},
  });

  const update: AcpUpdate = {
    type: "turn_started",
    turn: ids.newId("trn"),
    at: clock.now(),
  };
  child("a")?.emit({
    type: "harness.publish",
    run: runOf(child("a")),
    update,
  });
  assert.equal(fromA.length, 1);
  // A의 backend가 B의 run id를 대도 B의 handle에는 닿지 않는다.
  child("a")?.emit({
    type: "harness.publish",
    run: runOf(child("b")),
    update,
  });
  assert.deepEqual([fromB.length, builtin.published.length], [0, 0]);
});

test("a harness the plugin did not declare, or whose gui is not the backend's, does not attach and leaves a failure line", async () => {
  const { rig, registry, child } = await setup();
  child("a")?.emit(register("plugin.a.ghost"));
  child("a")?.emit(register("plugin.a.fixed"));
  child("a")?.emit(register("plugin.a.nogui"));
  // 다른 plugin의 이름으로 올린 register도 붙지 않는다.
  child("a")?.emit(register("plugin.b.one"));
  assert.equal(registry.entry("plugin.a.ghost"), null);
  assert.equal(registry.entry("plugin.a.nogui")?.gui ?? null, null);
  assert.equal(registry.entry("plugin.b.one")?.gui ?? null, null);
  await flushAll();
  const lines = rig.failures.inHash("a", await rig.hash("a"));
  assert.deepEqual(lines.map((one) => [one.code, one.place]).sort(), [
    ["declaration_invalid", "harness:fixed"],
    ["declaration_invalid", "harness:ghost"],
    ["declaration_invalid", "harness:nogui"],
    ["declaration_invalid", "harness:plugin.b.one"],
  ]);
});

test("when the backend stops the adapter is detached and an open run shows an ended turn", async () => {
  const { rig, registry, harnesses, child } = await setup();
  child("a")?.emit(register("plugin.a.one"));
  const published = await open(registry, "plugin.a.one");
  assert.equal(published.length, 0);

  await rig.backends.stop("a");
  await harnesses.reconcile();
  assert.equal(registry.entry("plugin.a.one")?.gui, null);
  const ended = published.at(-1);
  assert.equal(ended?.type, "turn_ended");
  assert.match(JSON.stringify(ended), /plugin a stopped/);
});
