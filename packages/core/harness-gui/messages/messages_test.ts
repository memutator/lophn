import assert from "node:assert/strict";
import { test } from "node:test";
import { manualClock } from "../../../base/clock.ts";
import { createIdSource } from "../../../base/id.ts";
import { ok } from "../../../base/mod.ts";
import { seededRandom } from "../../../base/random.ts";
import type {
  AcpInput,
  AcpSessionHandle,
  AcpUpdate,
  HarnessGuiAdapter,
} from "../../../protocol/acp/mod.ts";
import { builtinGuiAdapter } from "./builtin.ts";
import { harnessClient } from "./client.ts";
import { loopback } from "./endpoint.ts";
import { serveHarness } from "./serve.ts";

// 내장 adapter를 메시지 계약으로 감싸도 시작·입력·멈춤·닫힘이 handle과 adapter 사이에 그대로 닿고, core가 동기로 읽는 run 값이
// adapter의 지금 값이며, 모르는 run의 메시지는 어느 handle에도 닿지 않는다.
const clock = manualClock(0);
const ids = createIdSource({ clock, random: seededRandom(1) });
const spawn = () => {
  throw new Error("not used");
};

function handle() {
  const published: AcpUpdate[] = [];
  const inputs: Array<(input: AcpInput) => void> = [];
  const closers: Array<() => void> = [];
  const session: AcpSessionHandle = {
    id: "win_1",
    publish: (update) => void published.push(update),
    onInput: (listener) => void inputs.push(listener),
    onClose: (listener) => void closers.push(listener),
    close: () => closers.forEach((listener) => listener()),
  };
  return { session, published, inputs };
}

function fakeAdapter(handoff: HarnessGuiAdapter["handoff"] = "shared") {
  const log: string[] = [];
  let cliSession = "cli-1";
  let turn = false;
  let release: () => void = () => {};
  const stopped = new Promise<void>((resolve) => (release = resolve));
  const adapter: HarnessGuiAdapter = {
    handoff,
    catalogScope: "global",
    capabilities: { sessions: true, sessionActions: true },
    fetchCatalog: async () =>
      ok({ models: [], defaults: { model: null, options: {} } }),
    exitTui: async () => ok(undefined),
    async start({ session, ids, clock }) {
      session.publish({
        type: "turn_started",
        turn: ids.newId("trn"),
        at: clock.now(),
      });
      session.onInput((input) => {
        log.push(`input:${input.type}`);
        cliSession = "cli-2";
        turn = true;
        session.publish({
          type: "turn_started",
          turn: ids.newId("trn"),
          at: clock.now(),
        });
      });
      session.onClose(() => void log.push("closed"));
      return ok({
        async stop() {
          await stopped;
          if (handoff === "restart") cliSession = "cli-3";
        },
        tuiCommand() {
          return { command: "cli", args: ["--resume", cliSession] };
        },
        sessionId: () => cliSession,
        running: () => ({ turn, tasks: 0 }),
        sessions: async () => [
          { id: "saved", title: null, updated_at: null, actions: ["archive"] },
        ],
        async sessionAction(action) {
          log.push(`${action.type}:${action.session}`);
          return ok(null);
        },
      });
    },
  };

  return { adapter, log, release: () => release() };
}

test("a builtin adapter behind the harness messages keeps start, input, stop and close", async () => {
  const { adapter, log, release } = fakeAdapter();

  const wrapped = builtinGuiAdapter("claude", adapter);
  const window = handle();
  const started = await wrapped.start({
    terminal: null,
    cwd: "/tmp",
    session: window.session,
    spawn,
    clock,
    ids,
  });
  assert.ok(started.ok);
  const run = started.value;
  assert.equal(window.published.length, 1);
  assert.equal(run.sessionId(), "cli-1");
  assert.deepEqual(run.tuiCommand(), {
    command: "cli",
    args: ["--resume", "cli-1"],
  });
  assert.deepEqual(run.running(), { turn: false, tasks: 0 });
  assert.deepEqual(await run.sessions?.(), [
    { id: "saved", title: null, updated_at: null, actions: ["archive"] },
  ]);
  assert.deepEqual(
    await run.sessionAction?.({ type: "archive", session: "saved" }),
    ok(null),
  );
  assert.deepEqual(log.splice(0), ["archive:saved"]);
  assert.equal(run.sessionId(), "cli-1");

  window.inputs[0]?.({
    type: "stop",
    turn: ids.newId("trn"),
    key: "k",
  });
  assert.deepEqual(log, ["input:stop"]);
  assert.equal(window.published.length, 2);
  assert.equal(run.sessionId(), "cli-2");
  assert.deepEqual(run.tuiCommand(), {
    command: "cli",
    args: ["--resume", "cli-2"],
  });
  assert.deepEqual(run.running(), { turn: true, tasks: 0 });

  window.session.close();
  assert.deepEqual(log, ["input:stop", "closed"]);

  let done = false;
  const stopping = run.stop().then(() => void (done = true));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(done, false);
  release();
  await stopping;
  assert.equal(done, true);
});

test("a restart adapter supplies its live TUI command and refreshes it after stop", async () => {
  const { adapter, release } = fakeAdapter("restart");
  const window = handle();
  const started = await builtinGuiAdapter("claude", adapter).start({
    terminal: null,
    cwd: "/tmp",
    session: window.session,
    spawn,
    clock,
    ids,
  });
  assert.ok(started.ok, started.ok ? undefined : started.error.message);
  const run = started.value;
  window.inputs[0]?.({
    type: "stop",
    turn: ids.newId("trn"),
    key: "k",
  });
  assert.equal(window.published.length, 2);
  assert.equal(run.sessionId(), "cli-2");

  assert.deepEqual(run.tuiCommand(), {
    command: "cli",
    args: ["--resume", "cli-2"],
  });
  const stopping = run.stop();
  release();
  await stopping;
  assert.deepEqual(run.tuiCommand(), {
    command: "cli",
    args: ["--resume", "cli-3"],
  });
});

test("a message for a run the client does not know reaches no handle", async () => {
  const { core, harness } = loopback();
  const { adapter } = fakeAdapter();
  serveHarness("claude", adapter, harness, { spawn, clock, ids });
  const client = harnessClient(core, {
    harness: "claude",
    handoff: "shared",
    catalog_scope: "global",
    capabilities: { sessions: false, rewind_preview: false },
  });
  const window = handle();
  const started = await client.start({
    terminal: null,
    cwd: "/tmp",
    session: window.session,
    spawn,
    clock,
    ids,
  });
  assert.ok(started.ok);
  assert.equal(window.published.length, 1);
  const update: AcpUpdate = {
    type: "turn_started",
    turn: ids.newId("trn"),
    at: clock.now(),
  };
  harness.send({ type: "harness.publish", run: "run_unknown", update });
  harness.send({ type: "harness.close", run: "run_unknown" });
  assert.equal(window.published.length, 1);
});
