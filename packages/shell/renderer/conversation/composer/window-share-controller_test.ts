import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  NativeWindowShareState,
  NativeWindowSummary,
} from "../../../../protocol/lophn-agent/native-windows.ts";
import {
  createWindowShareController,
  type WindowShareApi,
  type WindowShareSnapshot,
} from "./window-share-controller.ts";

const WIN_A: NativeWindowSummary = {
  window_id: "win_1",
  app_name: "Demo App",
  process_name: "DemoApp",
  title: "Demo App - A",
};

const SHARE_A: NativeWindowShareState = {
  share_id: "nws_1",
  session: "ses_0000000000000000000000000a",
  message: "msg_00000000000000000000000001",
  turn: null,
  state: "pending_turn",
  app_name: "Demo App",
  process_name: "DemoApp",
  title: "Demo App - A",
  invoked: false,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

test("공유 준비 중(ensureSession/prepareContent) 공유 해제하면 share와 메시지 전송을 모두 중단한다", async () => {
  let latest: WindowShareSnapshot | null = null;
  const ctl = createWindowShareController((snap) => {
    latest = snap;
  });
  ctl.setSession(SHARE_A.session);
  ctl.stage(WIN_A);

  const prepGate = deferred<string | null>();
  let shareCalls = 0;
  let dispatchCalls = 0;
  const api: WindowShareApi = {
    async share() {
      shareCalls += 1;
      return { ok: true, value: { share: SHARE_A } };
    },
    async unshare() {
      return { ok: true, value: { revoked: true } };
    },
    async status() {
      return { ok: true, value: { share: null } };
    },
  };

  const sendP = ctl.sendWithStagedWindow({
    api,
    ensureSession: async () => SHARE_A.session,
    prepareContent: () => prepGate.promise,
    createMessageId: () => SHARE_A.message,
    dispatch: async () => {
      dispatchCalls += 1;
    },
  });

  // 비동기 준비 도중 사용자가 공유 선택을 해제한다.
  ctl.stage(null);
  prepGate.resolve("hello");

  const outcome = await sendP;
  assert.strictEqual(outcome.kind, "cancelled");
  assert.strictEqual(shareCalls, 0);
  assert.strictEqual(dispatchCalls, 0);
  assert.strictEqual(ctl.snapshot().staged, null);
  assert.strictEqual(ctl.snapshot().active, null);
  assert.strictEqual(latest !== null, true);
});

test("share() 응답 대기 중 unshare가 끼어들면 늦은 share 결과를 즉시 unshare로 정리하고 메시지를 보내지 않는다", async () => {
  let latest: WindowShareSnapshot | null = null;
  const ctl = createWindowShareController((snap) => {
    latest = snap;
  });
  ctl.setSession(SHARE_A.session);
  ctl.stage(WIN_A);

  const shareGate = deferred<{
    ok: true;
    value: { share: NativeWindowShareState };
  }>();
  const unsharedSessions: string[] = [];
  let dispatchCalls = 0;

  const api: WindowShareApi = {
    share: () => shareGate.promise,
    async unshare(session) {
      unsharedSessions.push(session);
      return { ok: true, value: { revoked: true } };
    },
    async status() {
      return { ok: true, value: { share: null } };
    },
  };

  const sendP = ctl.sendWithStagedWindow({
    api,
    ensureSession: async () => SHARE_A.session,
    prepareContent: async () => ["hello"],
    createMessageId: () => SHARE_A.message,
    dispatch: async () => {
      dispatchCalls += 1;
    },
  });

  // share()가 서버에서 응답하기 전에 사용자가 unshare를 누른다.
  await Promise.resolve();
  await Promise.resolve();
  await ctl.unshare(api, SHARE_A.session);

  // 뒤늦게 share() 성공 응답이 도착한다.
  shareGate.resolve({ ok: true, value: { share: SHARE_A } });
  const outcome = await sendP;

  assert.strictEqual(outcome.kind, "cancelled");
  assert.strictEqual(dispatchCalls, 0);
  assert.strictEqual(ctl.snapshot().active, null);
  assert.strictEqual(ctl.snapshot().staged, null);
  assert.strictEqual(latest !== null, true);
  // unshare 시점 1회 + 늦은 share 응답 정리 1회
  assert.strictEqual(unsharedSessions.length, 2);
});

test("오래된 status() 응답이 unshare나 세션 전환 뒤에 active 배너를 되살리지 않는다", async () => {
  let latest: WindowShareSnapshot | null = null;
  const ctl = createWindowShareController((snap) => {
    latest = snap;
  });
  ctl.setSession(SHARE_A.session);

  const statusGate = deferred<{
    ok: true;
    value: { share: NativeWindowShareState | null };
  }>();
  const api: WindowShareApi = {
    async share() {
      return { ok: true, value: { share: SHARE_A } };
    },
    async unshare() {
      return { ok: true, value: { revoked: true } };
    },
    status: () => statusGate.promise,
  };

  const refreshP = ctl.refresh(api, SHARE_A.session);
  await ctl.unshare(api, SHARE_A.session);
  statusGate.resolve({ ok: true, value: { share: SHARE_A } });
  await refreshP;

  assert.strictEqual(ctl.snapshot().active, null);
  assert.strictEqual(latest !== null, true);
});

test("서버 unshare 실패 시 active 배너를 숨기지 않고 상태를 재확인해 다시 해제할 수 있게 유지한다", async () => {
  let latest: WindowShareSnapshot | null = null;
  const ctl = createWindowShareController((snap) => {
    latest = snap;
  });
  ctl.setSession(SHARE_A.session);

  let statusCalls = 0;
  let statusSucceeds = true;
  const api: WindowShareApi = {
    async share() {
      return { ok: true, value: { share: SHARE_A } };
    },
    async unshare() {
      return { ok: false, code: "unavailable", message: "network error" };
    },
    async status() {
      statusCalls += 1;
      if (!statusSucceeds) {
        return { ok: false, code: "unavailable", message: "offline" };
      }
      return { ok: true, value: { share: SHARE_A } };
    },
  };

  // 먼저 활성 공유 상태를 세팅한다.
  await ctl.refresh(api, SHARE_A.session);
  assert.strictEqual(ctl.snapshot().active?.share_id, SHARE_A.share_id);

  // 1) 서버 unshare 실패 + status 재조회 성공 -> false 반환, active 유지(숨기지 않음)
  const ok1 = await ctl.unshare(api, SHARE_A.session);
  assert.strictEqual(ok1, false);
  assert.strictEqual(ctl.snapshot().unsharing, false);
  assert.strictEqual(ctl.snapshot().active?.share_id, SHARE_A.share_id);
  assert.strictEqual(statusCalls, 2);

  // 2) 서버 unshare 실패 + status 재조회도 실패 -> 기존 active를 유지해 재시도 가능
  statusSucceeds = false;
  const ok2 = await ctl.unshare(api, SHARE_A.session);
  assert.strictEqual(ok2, false);
  assert.strictEqual(ctl.snapshot().active?.share_id, SHARE_A.share_id);
  assert.strictEqual(latest !== null, true);
});
