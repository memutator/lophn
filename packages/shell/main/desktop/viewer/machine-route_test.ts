import assert from "node:assert/strict";
import { test } from "node:test";

import type { Id } from "../../../../protocol/base/ids.ts";
import { CORE_CALL_CHANNEL, CORE_WATCH_CHANNEL } from "../../../ipc/core.ts";
import { startCoreConnection } from "../core/connection.ts";
import { checkCaller, ContentsRegistry, type IpcEvent } from "../ipc-guard.ts";
import { createMachineRoute, type MachineLink } from "./machine-route.ts";

const HOST = "mch_01jx0000000000000000000000" as Id<"mch">;
const OTHER = "mch_01jy0000000000000000000000" as Id<"mch">;
const SELF = "mch_01jz0000000000000000000000" as Id<"mch">;
const LOCAL_WINDOW = 3;

type Sent = Parameters<MachineLink["call"]>[0];

function readyLink(sent: Sent[]): MachineLink {
  return {
    call: (input) => {
      sent.push(input);
      return Promise.resolve({ ok: true, value: { from: "host" } });
    },
    watch: () => {},
  };
}

// A call that names machine A must never reach this computer or machine B: a send, an approval or a terminal key would act on
// the wrong machine.
test("a core call naming machine A reaches only A's link; one without a machine or naming this computer reaches only this computer", async () => {
  const route = createMachineRoute();
  const sent = new Map<string, Sent[]>([
    [HOST, []],
    [OTHER, []],
  ]);
  route.attach({
    link: (machine) => readyLink(sent.get(machine)!),
    self: () => SELF,
    selfKnown: Promise.resolve(),
  });
  const local: unknown[] = [];
  const here = (input: unknown) => () => {
    local.push(input);
    return { ok: true, value: { from: "this computer" } };
  };
  const writes = [
    { kind: "memory", resource: "acp", method: "send", body: { text: "hi" } },
    {
      kind: "memory",
      resource: "turn_requests",
      method: "decide",
      body: { choice: "once" },
    },
    {
      kind: "memory",
      resource: "terminals",
      method: "input",
      body: { data: "y" },
    },
  ];

  for (const call of writes) {
    const reply = await route.handle(
      CORE_CALL_CHANNEL,
      LOCAL_WINDOW,
      { ...call, machine: HOST },
      here(call),
      () => true,
    );
    assert.deepEqual(reply, { ok: true, value: { from: "host" } });
  }
  assert.deepEqual(
    sent.get(HOST),
    writes.map(({ resource, method, body }) => ({ resource, method, body })),
  );
  assert.deepEqual(sent.get(OTHER), []);
  assert.deepEqual(local, []);

  for (const call of [writes[0]!, { ...writes[1]!, machine: SELF }]) {
    const reply = await route.handle(
      CORE_CALL_CHANNEL,
      LOCAL_WINDOW,
      call,
      here(call),
      () => true,
    );
    assert.deepEqual(reply, { ok: true, value: { from: "this computer" } });
  }
  assert.equal(local.length, 2);
  assert.equal(sent.get(HOST)!.length, 3);
  assert.deepEqual(sent.get(OTHER), []);
});

test("terminal_view/watch keeps remote lease while another window watches and releases it when the last window closes", async () => {
  const route = createMachineRoute();
  const sent: Sent[] = [];
  route.attach({
    link: () => readyLink(sent),
    self: () => SELF,
    selfKnown: Promise.resolve(),
  });
  const watchCall = (win: number, on: boolean) =>
    route.handle(
      CORE_CALL_CHANNEL,
      win,
      {
        kind: "memory",
        resource: "terminal_view",
        method: "watch",
        body: on
          ? { terminal: "trm_1", on: true, tail: 200 }
          : { terminal: "trm_1", on: false },
        machine: HOST,
      },
      () => {
        throw new Error("must not route locally");
      },
      () => true,
    );

  // Two windows watch the same remote terminal.
  await watchCall(10, true);
  await watchCall(20, true);
  assert.equal(sent.length, 2);

  // First window closes its tab -> lease stays alive for window 20 (no on:false forwarded).
  const suppressed = await watchCall(10, false);
  assert.deepEqual(suppressed, { ok: true, value: {} });
  assert.equal(sent.length, 2);

  // Second (last) window closes its tab -> on:false forwarded immediately.
  await watchCall(20, false);
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[2], {
    resource: "terminal_view",
    method: "watch",
    body: { terminal: "trm_1", on: false },
  });

  // Closing the last watching window directly via forget() also sends on:false.
  await watchCall(30, true);
  await watchCall(40, true);
  assert.equal(sent.length, 5);
  route.forget(30);
  assert.equal(sent.length, 5);
  route.forget(40);
  assert.equal(sent.length, 6);
  assert.deepEqual(sent[5], {
    resource: "terminal_view",
    method: "watch",
    body: { terminal: "trm_1", on: false },
  });
});

test("remote core watch awaits link.watch and propagates failure to the caller", async () => {
  const route = createMachineRoute();
  route.attach({
    link: () => ({
      call: () => Promise.resolve({ ok: true, value: {} }),
      watch: () => Promise.reject(new Error("remote watch failed")),
    }),
    self: () => SELF,
    selfKnown: Promise.resolve(),
  });
  await assert.rejects(
    async () =>
      await route.handle(
        CORE_WATCH_CHANNEL,
        LOCAL_WINDOW,
        {
          machine: HOST,
          conditions: [{ types: ["AcpUpdated"] }],
        },
        () => {
          throw new Error("must not route locally");
        },
        () => true,
      ),
    /remote watch failed/,
  );
});

test("unregistered sender is rejected for local and remote core-call and core-watch", async () => {
  const route = createMachineRoute();
  const sent: Sent[] = [];
  let remoteWatches = 0;
  route.attach({
    link: () => ({
      call: (input) => {
        sent.push(input);
        return Promise.resolve({ ok: true, value: {} });
      },
      watch: () => {
        remoteWatches += 1;
      },
    }),
    self: () => SELF,
    selfKnown: Promise.resolve(),
  });
  let localCalls = 0;
  const local = () => {
    localCalls += 1;
    return { ok: true, value: {} };
  };
  const callBody = {
    kind: "memory",
    resource: "settings",
    method: "list",
    body: {},
  };

  for (const input of [
    callBody,
    { ...callBody, machine: SELF },
    { ...callBody, machine: HOST },
  ]) {
    const reply = (await route.handle(
      CORE_CALL_CHANNEL,
      LOCAL_WINDOW,
      input,
      local,
      () => false,
    )) as { ok: false; error: { code: string } };
    assert.equal(reply.ok, false);
    assert.equal(reply.error.code, "forbidden");
  }
  for (const input of [
    { conditions: [{ types: ["StateChanged"] }] },
    { machine: SELF, conditions: [{ types: ["StateChanged"] }] },
    { machine: HOST, conditions: [{ types: ["StateChanged"] }] },
  ]) {
    await route.handle(
      CORE_WATCH_CHANNEL,
      LOCAL_WINDOW,
      input,
      local,
      () => false,
    );
  }
  assert.equal(localCalls, 0);
  assert.equal(sent.length, 0);
  assert.equal(remoteWatches, 0);

  // startCoreConnection의 contentsRegistry 검사도 미등록·비-desktop sender를 거절한다.
  const registry = new ContentsRegistry();
  const overlayFrame = {
    parent: null,
    url: "lophn-shell://overlay/index.html",
  };
  const overlayContents = {
    id: 99,
    isDestroyed: () => false,
    mainFrame: overlayFrame,
  };
  registry.register({
    contents: overlayContents,
    origin: { scheme: "lophn-shell", host: "overlay", path: "/index.html" },
  });
  const handlers = new Map<
    string,
    (event: unknown, input: unknown) => Promise<unknown>
  >();
  const conn = startCoreConnection({
    launch: { repoRoot: "/unused", dataRoot: "/unused" },
    ipc: {
      handle: (channel, listener) => void handlers.set(channel, listener),
    },
    contentsRegistry: {
      checkCaller: (event) => {
        const caller = checkCaller(registry, event);
        return caller.ok && caller.value.origin.host === "desktop"
          ? { ok: true }
          : { ok: false };
      },
    },
    fetch: () => Promise.reject(new Error("unused")),
    sockets: {
      open: () => {
        throw new Error("unused");
      },
    },
    clock: { now: () => 0 },
  });
  try {
    const unregisteredEvent: IpcEvent = {
      sender: { id: 77, isDestroyed: () => false, mainFrame: overlayFrame },
      senderFrame: overlayFrame,
    };
    const overlayEvent: IpcEvent = {
      sender: overlayContents,
      senderFrame: overlayFrame,
    };
    const callHandler = handlers.get(CORE_CALL_CHANNEL)!;
    for (const event of [unregisteredEvent, overlayEvent]) {
      const reply = (await callHandler(event, callBody)) as {
        ok: false;
        error: { code: string };
      };
      assert.equal(reply.ok, false);
      assert.equal(reply.error.code, "forbidden");
    }
    const watchHandler = handlers.get(CORE_WATCH_CHANNEL)!;
    assert.equal(
      await watchHandler(unregisteredEvent, {
        conditions: [{ types: ["StateChanged"] }],
      }),
      undefined,
    );
  } finally {
    conn.detach();
  }
});
