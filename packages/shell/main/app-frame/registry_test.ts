import assert from "node:assert/strict";
import { test } from "node:test";

import { createMachineUpstream, VIEW_HEADER } from "./app-protocol.ts";
import type { AppSessionHandle } from "./session-policy.ts";
import { createAppCall } from "./app-call.ts";
import type { CoreCaller } from "./app-connection.ts";
import type { ViewHealthSignal } from "./crash.ts";
import { createViewDiagnostics } from "./diagnostics.ts";
import { createAppFrame } from "./registry.ts";
import type { AppViewContents } from "./view-model.ts";

const APP = "app_00000000000000000000000001";
const RELEASE = "rel_00000000000000000000000001";
const HASH = "a".repeat(64);
const WINDOW = "window-1";
const OTHER = "window-2";
const OPEN = {
  app: APP,
  mode: "live",
  release: RELEASE,
  place: "tab",
} as const;

const NEWER = "rel_00000000000000000000000002";
const SELF = "mch_00000000000000000000000000";
const MACHINE_A = "mch_0000000000000000000000000a";
const MACHINE_B = "mch_0000000000000000000000000b";

// fake core의 view 표. view를 기억하지 않는다(core가 view를 잃은 뒤와 같다). open은 지금 도는 release에 묶고, 준 release가
// 그것과 다르면 conflict다. params는 core가 정규화한 값(기본값 `page: 1`을 채운다)을 돌려준다. 받은 요청은 `calls`에 남는다.
function fakeCore() {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const state = { running: RELEASE };
  const call: CoreCaller = async (_kind, resource, method, body) => {
    if (resource === "apps" && method === "screen_file") {
      calls.push({ method, body: body as Record<string, unknown> });
      return { ok: true, value: { content_type: "text/html", base64: "" } };
    }
    assert.equal(resource, "app_views");
    const input = body as Record<string, unknown>;
    calls.push({ method, body: input });
    if (method === "close") return { ok: true, value: { closed: true } };
    if (method === "call") {
      return { ok: true, value: { outcome: { ok: true, value: null } } };
    }
    if (input.release !== null && input.release !== state.running) {
      return {
        ok: false,
        error: {
          code: "conflict",
          message: "the app now runs another release",
        },
      };
    }
    const params = input.params as Record<string, unknown> | undefined;
    return {
      ok: true,
      value: {
        view: input.view,
        release: state.running,
        bundle_hash: state.running === RELEASE ? HASH : "b".repeat(64),
        process_nonce: "nonce",
        phone_capabilities: [],
        screen: state.running === RELEASE ? "panel" : "next",
        params: params === undefined ? null : { ...params, page: 1 },
      },
    };
  };
  return { call, calls, state };
}

// fake 창·guest. guest id는 실제 Electron처럼 그 webContents id를 그대로 쓴다. 기계마다 따로 fake core가 선다(null은 이 컴퓨터).
function createFrame() {
  let contentsId = 0;
  let tokenId = 0;
  const guestProtocols = new Map<
    string,
    Parameters<AppSessionHandle["handleProtocol"]>[1]
  >();
  const guestHeaders = new Map<
    string,
    Parameters<AppSessionHandle["onBeforeSendHeaders"]>[0]
  >();
  const health = new Map<number, (signal: ViewHealthSignal) => void>();
  const destroyed = new Map<number, () => void>();
  const cores = new Map<string | null, ReturnType<typeof fakeCore>>();
  const coreOf = (machine: string | null) => {
    let found = cores.get(machine);
    if (found === undefined) {
      found = fakeCore();
      cores.set(machine, found);
    }
    return found;
  };
  const core = coreOf(null);
  const frame = createAppFrame({
    core: (machine) => ({
      call: coreOf(machine).call,
      connector: {
        async hosts() {
          return { ok: true as const, value: [] };
        },
      },
      upstream: createMachineUpstream((input) =>
        coreOf(machine).call("file", "apps", "screen_file", input),
      ),
    }),
    self: () => SELF,
    views: {
      hasWindow: (window) => window === WINDOW || window === OTHER,
      guest(guest, rules) {
        health.set(guest.id, (signal) => rules.onHealth?.(signal));
        destroyed.set(guest.id, rules.onDestroyed);
        return {
          id: guest.id,
          async capture() {
            return new Uint8Array();
          },
          pageUrl: () => null,
          send() {},
        } satisfies AppViewContents;
      },
    },
    sessionHandle: (partition) => ({
      denyPermissions() {},
      onDownload() {},
      onBeforeRequest() {},
      onBeforeSendHeaders(listener) {
        guestHeaders.set(partition, listener);
      },
      handleProtocol(_scheme, handler) {
        guestProtocols.set(partition, handler);
      },
      async clearCache() {},
    }),
    platformPorts: () => [],
    diagnostics: createViewDiagnostics({
      send: () => true,
      log: () => {},
      clock: { nowIso: () => "2026-01-01T00:00:00.000Z" },
    }),
    ids: {
      viewSession: () => `view-${++contentsId}`,
      token: () => `token-${++tokenId}`,
    },
    clock: { nowMs: () => 0 },
  });
  return {
    frame,
    health,
    destroyed,
    calls: core.calls,
    core: core.state,
    callsOf: (machine: string | null) => coreOf(machine).calls,
    callerOf: (machine: string | null) => coreOf(machine).call,
    stateOfCore: (machine: string) => coreOf(machine).state,
    serveGuest(partition: string, src: string, webContentsId: number) {
      return new Promise<Response>((resolve) => {
        guestHeaders.get(partition)!(
          {
            url: src,
            resourceType: "mainFrame",
            webContentsId,
            requestHeaders: {},
          },
          ({ requestHeaders }) => {
            assert.ok(requestHeaders[VIEW_HEADER]);
            resolve(
              guestProtocols.get(partition)!(
                new Request(src, { headers: requestHeaders }),
              ),
            );
          },
        );
      });
    },
  };
}

test("open은 src를 내고, acceptGuest는 그 창의 그 src만 한 번 받는다", async () => {
  const { frame } = createFrame();
  const opened = await frame.open(WINDOW, OPEN);
  assert.equal(opened.ok, true);
  if (!opened.ok) return;
  const { src, view_session } = opened.value;
  assert.match(
    src,
    /^lophn-app:\/\/app-[0-9a-z]+\/panel\/index\.html\?view_session=view-\d+&place=tab&mount=1$/,
  );
  assert.equal(frame.owner(view_session), WINDOW);

  // 다른 창·모르는 src는 받지 않는다.
  assert.equal(frame.acceptGuest(OTHER, src), undefined);
  assert.equal(
    frame.acceptGuest(WINDOW, src.replace("mount=1", "mount=2")),
    undefined,
  );

  const accepted = frame.acceptGuest(WINDOW, src);
  assert.ok(accepted !== undefined);
  assert.equal(accepted.src, src);
  assert.match(accepted.partition, /^persist:app-app_[0-9a-z]+:live$/);
  // 같은 src는 한 번만 쓴다.
  assert.equal(frame.acceptGuest(WINDOW, src), undefined);
});

test("bindGuest는 guest id로 신원을 묶고, guest가 사라지면 푼다", async () => {
  const { frame, destroyed } = createFrame();
  const opened = await frame.open(WINDOW, OPEN);
  if (!opened.ok) return assert.fail("view did not open");
  const accepted = frame.acceptGuest(WINDOW, opened.value.src);
  assert.ok(accepted !== undefined);
  frame.bindGuest(accepted, { id: 7 });
  assert.equal(frame.senderView(7)?.view_session, opened.value.view_session);
  assert.equal(
    frame.senderAnnotateView(7)?.view_session,
    opened.value.view_session,
  );
  destroyed.get(7)?.();
  assert.equal(frame.senderView(7), undefined);
  assert.equal(frame.senderAnnotateView(7), undefined);
  // entry는 닫을 때까지 남는다.
  assert.equal(frame.owner(opened.value.view_session), WINDOW);
});

test("crash 뒤 reopen은 새 src·세대를 내고 옛 guest 신원을 버린다", async () => {
  const { frame, health } = createFrame();
  const opened = await frame.open(WINDOW, OPEN);
  if (!opened.ok) return assert.fail("view did not open");
  const { view_session, src } = opened.value;
  const accepted = frame.acceptGuest(WINDOW, src);
  assert.ok(accepted !== undefined);
  frame.bindGuest(accepted, { id: 7 });

  // 건강한 view는 다시 열지 않는다.
  const healthy = frame.reopen(WINDOW, view_session);
  assert.equal(healthy.ok, false);

  health.get(7)?.("gone");
  assert.equal(frame.state(view_session)?.viewHealth, "crashed");

  const reopened = frame.reopen(WINDOW, view_session);
  assert.equal(reopened.ok, true);
  if (!reopened.ok) return;
  assert.match(reopened.value.src, /&mount=2$/);
  assert.equal(reopened.value.viewHealth, "ok");
  // 옛 guest의 요청·신원은 새 화면이 열리는 순간 사라진다.
  assert.equal(frame.senderView(7), undefined);
  assert.equal(frame.acceptGuest(WINDOW, src), undefined);
  assert.ok(frame.acceptGuest(WINDOW, reopened.value.src) !== undefined);
});

test("다른 창은 이 창의 view를 닫거나 다시 열지 못하고, 창을 닫으면 core의 view도 닫는다", async () => {
  const { frame, calls } = createFrame();
  const opened = await frame.open(WINDOW, OPEN);
  if (!opened.ok) return assert.fail("view did not open");
  assert.equal(frame.reopen(OTHER, opened.value.view_session).ok, false);
  assert.equal(frame.state(opened.value.view_session)?.src, opened.value.src);
  frame.closeWindow(WINDOW);
  assert.equal(frame.owner(opened.value.view_session), undefined);
  assert.deepEqual(calls.at(-1), {
    method: "close",
    body: { view: opened.value.view_session },
  });
});

test("core가 정규화한 params만 화면 주소로 간다", async () => {
  const { frame, calls } = createFrame();
  const opened = await frame.open(WINDOW, {
    ...OPEN,
    params: { status: "open" },
    workspace: {
      kind: "project",
      id: "prj_1",
      identity: "pri_1",
      formerIdentities: ["pri_0"],
      folders: ["/work/a"],
    },
  });
  if (!opened.ok) return assert.fail("view did not open");
  // core에는 shell이 정한 view id와 받은 인자를 그대로 보낸다.
  assert.deepEqual(calls[0], {
    method: "open",
    body: {
      view: opened.value.view_session,
      ...OPEN,
      params: { status: "open" },
      workspace: {
        kind: "project",
        id: "prj_1",
        identity: "pri_1",
        formerIdentities: ["pri_0"],
        folders: ["/work/a"],
      },
    },
  });
  const query = new URL(opened.value.src).searchParams;
  assert.equal(query.get("place"), "tab");
  assert.deepEqual(JSON.parse(query.get("params") ?? ""), {
    status: "open",
    page: 1,
  });
  assert.deepEqual(JSON.parse(query.get("workspace") ?? ""), {
    kind: "project",
    id: "prj_1",
    identity: "pri_1",
    formerIdentities: ["pri_0"],
    folders: ["/work/a"],
  });
});

// 앱이 새 release를 채택한 뒤 core가 view를 잃으면(core 재시작, 내보냄) 처음 요청의 release로는 다시 열 수 없다.
test("core가 view를 잃은 뒤 앱이 새 release를 돌리면, card가 아닌 view는 새 release로 다시 열리고 card는 제 release를 지킨다", async () => {
  const { frame, core } = createFrame();
  const tab = await frame.open(WINDOW, OPEN);
  const card = await frame.open(
    WINDOW,
    { ...OPEN, place: "card", screen: "panel" },
    { message: "msg", block: "block" },
  );
  if (!tab.ok || !card.ok) return assert.fail("views did not open");
  core.running = NEWER;
  frame.viewEvent({ view: tab.value.view_session, kind: "lost" }, null);
  frame.viewEvent({ view: card.value.view_session, kind: "lost" }, null);
  await frame.refresh();

  const tabState = frame.state(tab.value.view_session);
  assert.equal(tabState?.release, NEWER);
  assert.equal(tabState?.screen, "next");
  assert.match(new URL(tabState!.src).pathname, /^\/next\//);
  assert.equal(tabState?.connectionState, "running");
  assert.notEqual(tabState?.src, tab.value.src);
  const cardState = frame.state(card.value.view_session);
  assert.equal(cardState?.release, RELEASE);
  assert.equal(cardState?.connectionState, "unavailable");
});

// 같은 앱 id라도 기계가 다르면 저장소(partition)와 origin(host label)을 같이 쓰지 않고, 앱 호출은 view가 묶인 기계로만 간다.
test("같은 앱을 이 컴퓨터·기계 A·기계 B에서 열면 partition과 origin이 셋 다 다르고, A의 view가 부른 호출은 A로만 간다", async () => {
  const { frame, callsOf, callerOf, stateOfCore, serveGuest } = createFrame();
  const here = await frame.open(WINDOW, OPEN);
  // 이 컴퓨터의 id를 적은 열기는 이 컴퓨터의 것이다.
  const self = await frame.open(WINDOW, { ...OPEN, machine: SELF });
  const a = await frame.open(WINDOW, { ...OPEN, machine: MACHINE_A });
  const b = await frame.open(WINDOW, { ...OPEN, machine: MACHINE_B });
  if (!here.ok || !self.ok || !a.ok || !b.ok) {
    return assert.fail("views did not open");
  }
  const guests = [here, self, a, b].map((opened, index) => {
    const accepted = frame.acceptGuest(WINDOW, opened.value.src);
    assert.ok(accepted !== undefined);
    frame.bindGuest(accepted, { id: 100 + index });
    return {
      partition: accepted.partition,
      origin: new URL(accepted.src).host,
    };
  });
  const [onHere, onSelf, onA, onB] = guests as [
    (typeof guests)[0],
    (typeof guests)[0],
    (typeof guests)[0],
    (typeof guests)[0],
  ];
  assert.deepEqual(onSelf, onHere);
  assert.equal(new Set([onHere, onA, onB].map((g) => g.partition)).size, 3);
  assert.equal(new Set([onHere, onA, onB].map((g) => g.origin)).size, 3);

  const view = frame.senderView(102);
  assert.equal(view?.machine, MACHINE_A);
  const appCall = createAppCall({
    call: callerOf,
    resume() {},
    rejected() {},
  });
  const before = [null, MACHINE_A, MACHINE_B].map((m) => callsOf(m).length);
  await appCall.call(view!, { operation: "list_orders", input: {} });
  const after = [null, MACHINE_A, MACHINE_B].map((m) => callsOf(m).length);
  assert.deepEqual(
    after.map((count, index) => count - before[index]!),
    [0, 1, 0],
  );
  assert.deepEqual(callsOf(MACHINE_A).at(-1), {
    method: "call",
    body: { view: a.value.view_session, operation: "list_orders", input: {} },
  });

  stateOfCore(MACHINE_A).running = NEWER;
  frame.viewEvent({ view: a.value.view_session, kind: "lost" }, MACHINE_A);
  await frame.refresh();
  const rebound = frame.state(a.value.view_session);
  assert.equal(rebound?.screen, "next");
  const guest = frame.acceptGuest(WINDOW, rebound!.src);
  assert.ok(guest);
  frame.bindGuest(guest, { id: 105 });
  assert.equal(
    (await serveGuest(guest.partition, rebound!.src, 105)).status,
    200,
  );
  assert.deepEqual(callsOf(MACHINE_A).at(-1), {
    method: "screen_file",
    body: {
      target: { mode: "live", app: APP, release: NEWER },
      screen: "next",
      path: "index.html",
    },
  });
  for (const machine of [null, MACHINE_B]) {
    assert.equal(
      callsOf(machine).some((call) => call.method === "screen_file"),
      false,
    );
  }
});
