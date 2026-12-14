import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createIdSource,
  type ErrorCode,
  err,
  ok,
  type Result,
} from "../../../base/mod.ts";
import { DEFAULT_PERMISSION_RULES_SETTING } from "../../../protocol/approvals/mod.ts";
import { createApprovals } from "../../approvals/approvals.ts";
import { permissionRuleLayers } from "../../approvals/permission-rules/mod.ts";
import { createNativeWindowManager, type InvokeCaller } from "./manager.ts";
import type {
  BackendInvokeResult,
  BackendListResult,
  BackendObservation,
  BackendVerifyResult,
  ControlIdentity,
  InvokeBackendOptions,
  NativeWindowBackend,
  WindowIdentity,
} from "./types.ts";
import { createWindowsNativeBackend } from "./windows-backend.ts";

const SESSION_A = "ses_0000000000000000000000000a" as const;
const SESSION_B = "ses_0000000000000000000000000b" as const;
const MSG_1 = "msg_00000000000000000000000001" as const;
const MSG_2 = "msg_00000000000000000000000002" as const;
const TURN_1 = "trn_00000000000000000000000001" as const;
const TURN_2 = "trn_00000000000000000000000002" as const;
const TCL_1 = "tcl_00000000000000000000000001" as const;
const TCL_2 = "tcl_00000000000000000000000002" as const;

const WIN_A: WindowIdentity = {
  hwnd: "0x1001",
  pid: 4100,
  process_start_time: "133500000000000001",
  process_name: "DemoApp",
  app_name: "Demo Counter",
  class_name: "WindowsForms10.Window.8",
  title: "Demo Counter - 0",
};

const WIN_B: WindowIdentity = {
  hwnd: "0x2002",
  pid: 4200,
  process_start_time: "133500000000000002",
  process_name: "OtherApp",
  app_name: "Other Native App",
  class_name: "WindowsForms10.Window.8",
  title: "Other Window - Secret",
};

const BTN_INC: ControlIdentity = {
  runtime_id: [42, 4097, 1],
  automation_id: "btnIncrement",
  name: "Increment",
  class_name: "WindowsForms10.BUTTON.app",
  tree_path: [0, 1],
};

const CALLER_ATTENDED: InvokeCaller = {
  agent: "lophn",
  workspace: null,
  mode: "workspace",
  context: "attended",
};

function createFakeClock() {
  let ms = 1_700_000_000_000;
  return {
    now: () => new Date((ms += 1000)).toISOString(),
    nowMs: () => (ms += 1000),
  };
}

function createHarness(overrides?: {
  list?: () => Promise<Result<BackendListResult>>;
  observe?: (window: WindowIdentity) => Promise<Result<BackendObservation>>;
  verify?: (
    window: WindowIdentity,
    control: ControlIdentity,
  ) => Promise<Result<BackendVerifyResult>>;
  invoke?: (
    window: WindowIdentity,
    control: ControlIdentity,
    options?: InvokeBackendOptions,
  ) => Promise<BackendInvokeResult>;
  redact?: (text: string) => string | null;
  requireConfirmedSend?: boolean;
  checkMessageIsNew?: (
    session: string,
    message: string,
  ) => Promise<Result<void>> | Result<void>;
  verifyActiveTurnRequest?: (
    session: string,
    turn: string,
    message: string,
    expectedBodyHash: string,
  ) => Promise<Result<void>> | Result<void>;
}) {
  const clock = createFakeClock();
  let randSeed = 1;
  const ids = createIdSource({
    clock,
    random: {
      fill(bytes: Uint8Array) {
        bytes.fill(randSeed++ & 0xff);
      },
    },
  });
  const events: { type: string; session?: string; payload?: unknown }[] = [];
  const approvals = createApprovals({
    appAccessOf: async () =>
      ok({ reached: false, slug: "none", skills: [], mayDeploy: false }),
    permissionRules: (ws) =>
      permissionRuleLayers(DEFAULT_PERMISSION_RULES_SETTING, ws),
    bus: {
      publish(event) {
        events.push(
          event as { type: string; session?: string; payload?: unknown },
        );
      },
    },
    clock,
    ids,
  });

  let counter = 0;
  const invokeCalls: { window: WindowIdentity; control: ControlIdentity }[] =
    [];
  const observeCalls: WindowIdentity[] = [];
  let turnRunning = true;

  const backend: NativeWindowBackend = {
    async list() {
      if (overrides?.list !== undefined) return overrides.list();
      return ok({ available: true, windows: [WIN_A, WIN_B] });
    },
    async observe(window) {
      observeCalls.push(window);
      if (overrides?.observe !== undefined) return overrides.observe(window);
      return ok({
        window_title: `Demo Counter - ${counter}`,
        screenshot_png_base64: Buffer.from(`png-${counter}`).toString("base64"),
        screenshot_sha256: `sha-${counter}`,
        buttons: [BTN_INC],
        non_invokable_button_count: 0,
      });
    },
    async verify(window, control) {
      if (overrides?.verify !== undefined)
        return overrides.verify(window, control);
      return ok({
        window_title: `Demo Counter - ${counter}`,
        control_name: control.name,
      });
    },
    async invoke(window, control, _signal, options) {
      if (overrides?.invoke !== undefined) {
        return overrides.invoke(window, control, options);
      }
      if (options?.beforeCommit !== undefined) {
        const checked = await options.beforeCommit();
        if (!checked.ok) {
          return {
            ok: false,
            dispatched: false,
            code: checked.error.code,
            message: checked.error.message,
          };
        }
      }
      invokeCalls.push({ window, control });
      counter += 1;
      return {
        ok: true,
        dispatched: true,
        window_title: `Demo Counter - ${counter}`,
        control_name: control.name,
      };
    },
  };

  const manager = createNativeWindowManager({
    backend,
    approvals,
    ids,
    redact: overrides?.redact ?? ((text) => text),
    sessionEligibility: () => ok({ eligible: true }),
    verifyActiveTurnRequest: (...args) =>
      turnRunning
        ? (overrides?.verifyActiveTurnRequest?.(...args) ?? ok(undefined))
        : err({ code: "forbidden", message: "turn ended" }),
    ...(overrides?.requireConfirmedSend === undefined
      ? {}
      : { requireConfirmedSend: overrides.requireConfirmedSend }),
    ...(overrides?.checkMessageIsNew === undefined
      ? {}
      : { checkMessageIsNew: overrides.checkMessageIsNew }),
    settleMs: 0,
    sleep: async () => {},
  });

  async function shareAndStart(
    session: typeof SESSION_A | typeof SESSION_B = SESSION_A,
    msg: typeof MSG_1 | typeof MSG_2 = MSG_1,
    turn: typeof TURN_1 | typeof TURN_2 = TURN_1,
  ) {
    const listed = await manager.list();
    assert.ok(listed.ok && listed.value.available);
    const target = listed.value.windows.find(
      (w) => w.app_name === "Demo Counter",
    );
    assert.ok(target !== undefined);
    const shared = await manager.share({
      session,
      message: msg,
      window_id: target.window_id,
    });
    assert.ok(shared.ok);
    manager.onTurnStarted(session, turn, msg, "attended");
    return shared.value.share;
  }

  async function waitForPending(session: string) {
    for (let i = 0; i < 20; i += 1) {
      const list = approvals.turnRequests(session);
      if (list.length > 0) return list;
      await Promise.resolve();
    }
    return approvals.turnRequests(session);
  }

  return {
    manager,
    approvals,
    events,
    invokeCalls,
    observeCalls,
    shareAndStart,
    waitForPending,
    setTurnRunning(value: boolean) {
      turnRunning = value;
    },
  };
}

test("단일 turn 공유 → 관찰 → 로컬 일회성 승인 → 1회 버튼 실행 → 재관찰 확인, 같은 turn 2회차 및 다음 turn·타 대화는 차단된다", async () => {
  const h = createHarness();
  await h.shareAndStart(SESSION_A, MSG_1, TURN_1);

  // 다른 대화·다른 turn은 접근 불가(forbidden)이며 비공유 창은 관찰되지 않는다.
  const otherSession = await h.manager.observe({
    session: SESSION_B,
    turn: TURN_1,
  });
  assert.ok(!otherSession.ok && otherSession.error.code === "forbidden");

  const otherTurn = await h.manager.observe({
    session: SESSION_A,
    turn: TURN_2,
  });
  assert.ok(!otherTurn.ok && otherTurn.error.code === "forbidden");

  // 공유된 창 관찰.
  const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
  assert.ok(obs.ok);
  assert.strictEqual(obs.value.buttons.length, 1);
  assert.strictEqual(
    h.observeCalls.every((w) => w.hwnd === WIN_A.hwnd),
    true,
  );

  // 버튼 실행 요청 → 기존 승인 카드(once | reject, outside_rewind: true)가 열린다.
  const invokePromise = h.manager.invoke(
    {
      session: SESSION_A,
      turn: TURN_1,
      tool_call: TCL_1,
      ref: obs.value.buttons[0].ref,
    },
    { ...CALLER_ATTENDED, mode: "full" },
  );

  // 승인 전에는 OS 실행이 일어나지 않는다.
  const pending = await h.waitForPending(SESSION_A);
  assert.strictEqual(h.invokeCalls.length, 0);
  assert.strictEqual(pending.length, 1);
  assert.deepStrictEqual(pending[0].allowed_choices, ["once", "reject"]);
  assert.strictEqual(pending[0].outside_rewind, true);
  assert.deepStrictEqual(pending[0].subject, {
    kind: "native_window_action",
    app: "Demo Counter",
    window_title: "Demo Counter - 0",
    button: "Increment",
  });

  // session·always 선택지는 허용되지 않는다.
  const badChoice = await h.approvals.decide(
    { actor: "user" },
    { session: SESSION_A, request: pending[0].id, choice: { kind: "session" } },
  );
  assert.ok(!badChoice.ok && badChoice.error.code === "invalid_input");

  // 로컬 사용자가 once로 승인하면 정확히 1회 실행 후 호출 결과와 재관찰 증거를 분리 반환한다(verified: false).
  const decided = await h.approvals.decide(
    { actor: "user" },
    { session: SESSION_A, request: pending[0].id, choice: { kind: "once" } },
  );
  assert.ok(decided.ok);
  const invoked = await invokePromise;
  assert.ok(invoked.ok);
  assert.strictEqual(invoked.value.status, "uncertain");
  assert.deepStrictEqual(invoked.value.invocation, {
    dispatched: true,
    accepted: true,
  });
  assert.deepStrictEqual(invoked.value.reobservation, {
    available: true,
    screenshot_changed: true,
    title_changed: true,
    buttons_changed: false,
  });
  assert.strictEqual(invoked.value.verified, false);
  assert.strictEqual(
    invoked.value.observation?.window_title,
    "Demo Counter - 1",
  );
  assert.strictEqual(h.invokeCalls.length, 1);
  assert.strictEqual(h.invokeCalls[0].window.hwnd, WIN_A.hwnd);

  // 같은 공유 turn에서 2회차 버튼 실행은 conflict로 차단되고 OS에 전달되지 않는다.
  const secondRef = invoked.value.observation!.buttons[0].ref;
  const second = await h.manager.invoke(
    { session: SESSION_A, turn: TURN_1, tool_call: TCL_2, ref: secondRef },
    CALLER_ATTENDED,
  );
  assert.ok(!second.ok && second.error.code === "conflict");
  assert.strictEqual(h.invokeCalls.length, 1);

  // turn 종료 후 같은 대화의 다음 turn에는 공유가 남아 있지 않다.
  h.manager.onTurnEnded(SESSION_A, TURN_1);
  const nextTurn = await h.manager.observe({
    session: SESSION_A,
    turn: TURN_2,
  });
  assert.ok(!nextTurn.ok && nextTurn.error.code === "forbidden");
});

test("오래된 참조·빈 입력·관찰 전 실행·신원 변경·닫힘·미지원 버튼은 정확히 분류되고 미전달된다", async () => {
  const h = createHarness();
  await h.shareAndStart();

  // 빈 입력 → invalid_input
  const emptyRef = await h.manager.invoke(
    { session: SESSION_A, turn: TURN_1, tool_call: TCL_1, ref: "   " },
    CALLER_ATTENDED,
  );
  assert.ok(!emptyRef.ok && emptyRef.error.code === "invalid_input");

  // 관찰 전 실행 → conflict
  const beforeObs = await h.manager.invoke(
    { session: SESSION_A, turn: TURN_1, tool_call: TCL_1, ref: "wref_1_0" },
    CALLER_ATTENDED,
  );
  assert.ok(!beforeObs.ok && beforeObs.error.code === "conflict");

  // 1차 관찰 후 2차 관찰 → 1차 참조는 즉시 무효(conflict)
  const obs1 = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
  assert.ok(obs1.ok);
  const obs2 = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
  assert.ok(obs2.ok);
  const stale = await h.manager.invoke(
    {
      session: SESSION_A,
      turn: TURN_1,
      tool_call: TCL_1,
      ref: obs1.value.buttons[0].ref,
    },
    CALLER_ATTENDED,
  );
  assert.ok(!stale.ok && stale.error.code === "conflict");
  assert.strictEqual(h.invokeCalls.length, 0);

  // verify 단계의 각 실패 코드가 승인 카드 없이 정확히 전달되고 OS 실행은 0회다.
  const cases: readonly { code: ErrorCode; message: string }[] = [
    { code: "not_found", message: "The shared window closed." },
    { code: "conflict", message: "The target button was replaced." },
    {
      code: "unavailable",
      message: "The target button has no accessible invoke action.",
    },
  ];
  for (const one of cases) {
    const sub = createHarness({
      verify: async () => err({ code: one.code, message: one.message }),
    });
    await sub.shareAndStart();
    const o = await sub.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(o.ok);
    const res = await sub.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: o.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    assert.ok(!res.ok && res.error.code === one.code);
    assert.strictEqual(sub.approvals.turnRequests(SESSION_A).length, 0);
    assert.strictEqual(sub.invokeCalls.length, 0);
  }
});

test("승인 거절, 대기 중 공유 해제·turn 중지 시 미전달되고 늦은 승인은 무효다", async () => {
  // 1. 승인 거절 → forbidden, 미전달
  {
    const h = createHarness();
    await h.shareAndStart();
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs.ok);
    const p = h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: obs.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    const [req] = await h.waitForPending(SESSION_A);
    await h.approvals.decide(
      { actor: "user" },
      {
        session: SESSION_A,
        request: req.id,
        choice: { kind: "reject", reason: "wrong button" },
      },
    );
    const res = await p;
    assert.ok(!res.ok && res.error.code === "forbidden");
    assert.match(res.error.message, /wrong button/);
    assert.strictEqual(h.invokeCalls.length, 0);
  }

  // 2. 승인 대기 중 공유 해제 → 대기 승인 폐기, 미전달, 늦은 승인 무효
  {
    const h = createHarness();
    await h.shareAndStart();
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs.ok);
    const p = h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: obs.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    const [req] = await h.waitForPending(SESSION_A);
    assert.deepStrictEqual(h.manager.unshare(SESSION_A), { revoked: true });

    const late = await h.approvals.decide(
      { actor: "user" },
      { session: SESSION_A, request: req.id, choice: { kind: "once" } },
    );
    assert.ok(!late.ok && late.error.code === "not_found");
    const res = await p;
    assert.ok(!res.ok && res.error.code === "forbidden");
    assert.strictEqual(h.invokeCalls.length, 0);
  }

  // 3. 승인 대기 중 turn 중지/종료 → 대기 승인 폐기, 미전달, 늦은 승인 무효
  {
    const h = createHarness();
    await h.shareAndStart();
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs.ok);
    const p = h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: obs.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    const [req] = await h.waitForPending(SESSION_A);
    h.setTurnRunning(false);
    h.manager.onTurnEnded(SESSION_A, TURN_1);

    const late = await h.approvals.decide(
      { actor: "user" },
      { session: SESSION_A, request: req.id, choice: { kind: "once" } },
    );
    assert.ok(!late.ok && late.error.code === "not_found");
    const res = await p;
    assert.ok(!res.ok && res.error.code === "forbidden");
    assert.strictEqual(h.invokeCalls.length, 0);
  }
});

test("승인 직후 호출 직전 창 닫힘·버튼 교체는 미전달 실패이고, 실행 후 재관찰 불가·무변화는 uncertain으로 보고한다", async () => {
  // 1. 승인 직후 호출 직전 창 닫힘(dispatched: false) → not_found, 미전달
  {
    const h = createHarness({
      invoke: async () => ({
        ok: false,
        dispatched: false,
        code: "not_found",
        message: "The shared window closed before invocation.",
      }),
    });
    await h.shareAndStart();
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs.ok);
    const p = h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: obs.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    const [req] = await h.waitForPending(SESSION_A);
    await h.approvals.decide(
      { actor: "user" },
      { session: SESSION_A, request: req.id, choice: { kind: "once" } },
    );
    const res = await p;
    assert.ok(!res.ok && res.error.code === "not_found");
  }

  // 2. 실행 후 재관찰 불가 → 성공으로 보고하지 않고 uncertain 반환, 2회차 차단
  {
    let obsCount = 0;
    const h = createHarness({
      observe: async () => {
        obsCount += 1;
        if (obsCount === 1) {
          return ok({
            window_title: "Demo Counter - 0",
            screenshot_png_base64: Buffer.from("png-0").toString("base64"),
            screenshot_sha256: "sha-0",
            buttons: [BTN_INC],
            non_invokable_button_count: 0,
          });
        }
        return err({
          code: "unavailable",
          message: "Desktop locked after invocation.",
        });
      },
    });
    await h.shareAndStart();
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs.ok);
    const p = h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: obs.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    const [req] = await h.waitForPending(SESSION_A);
    await h.approvals.decide(
      { actor: "user" },
      { session: SESSION_A, request: req.id, choice: { kind: "once" } },
    );
    const res = await p;
    assert.ok(res.ok);
    assert.strictEqual(res.value.status, "uncertain");
    assert.deepStrictEqual(res.value.invocation, {
      dispatched: true,
      accepted: true,
    });
    assert.deepStrictEqual(res.value.reobservation, {
      available: false,
      screenshot_changed: false,
      title_changed: false,
      buttons_changed: false,
    });
    assert.strictEqual(res.value.verified, false);
    assert.strictEqual(h.invokeCalls.length, 1);
  }

  // 3. 실행 후 재관찰에서 변화가 보이지 않음 → uncertain으로 보고
  {
    const h = createHarness({
      observe: async () =>
        ok({
          window_title: "Demo Counter - 0",
          screenshot_png_base64: Buffer.from("same").toString("base64"),
          screenshot_sha256: "sha-same",
          buttons: [BTN_INC],
          non_invokable_button_count: 0,
        }),
      invoke: async () => ({
        ok: true,
        dispatched: true,
        window_title: "Demo Counter - 0",
        control_name: "Increment",
      }),
    });
    await h.shareAndStart();
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs.ok);
    const p = h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: obs.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    const [req] = await h.waitForPending(SESSION_A);
    await h.approvals.decide(
      { actor: "user" },
      { session: SESSION_A, request: req.id, choice: { kind: "once" } },
    );
    const res = await p;
    assert.ok(res.ok);
    assert.strictEqual(res.value.status, "uncertain");
    assert.strictEqual(res.value.verified, false);
    assert.deepStrictEqual(res.value.reobservation, {
      available: true,
      screenshot_changed: false,
      title_changed: false,
      buttons_changed: false,
    });
  }
});

test("새 공유의 ref는 공유 ID에 묶여 이전 공유·turn ref와 충돌하지 않고 재사용이 거부된다", async () => {
  const h = createHarness();
  await h.shareAndStart(SESSION_A, MSG_1, TURN_1);
  const obs1 = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
  assert.ok(obs1.ok);
  const oldRef = obs1.value.buttons[0].ref;
  h.manager.onTurnEnded(SESSION_A, TURN_1);

  // 새 공유·새 turn의 첫 관찰 ref는 이전 공유 ref와 다르고, 이전 ref 재사용은 conflict로 거절된다.
  await h.shareAndStart(SESSION_A, MSG_2, TURN_2);
  const obs2 = await h.manager.observe({ session: SESSION_A, turn: TURN_2 });
  assert.ok(obs2.ok);
  const newRef = obs2.value.buttons[0].ref;
  assert.notStrictEqual(oldRef, newRef);

  const reused = await h.manager.invoke(
    { session: SESSION_A, turn: TURN_2, tool_call: TCL_1, ref: oldRef },
    CALLER_ATTENDED,
  );
  assert.ok(!reused.ok && reused.error.code === "conflict");
  assert.strictEqual(h.invokeCalls.length, 0);
});

test("전달 불확실(dispatched: true)은 1회 한도를 소진하고 재시도를 막으며, COMMIT 직전 취소는 미전달로 중단한다", async () => {
  // 1) helper timeout/파싱 오류 등 dispatched: true 불확실 실패 → 한도 소진 & 2회차 conflict
  {
    const h = createHarness({
      invoke: async () => ({
        ok: false,
        dispatched: true,
        code: "unavailable",
        message: "helper timed out after COMMIT",
      }),
    });
    await h.shareAndStart();
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs.ok);
    const p = h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: obs.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    const [req] = await h.waitForPending(SESSION_A);
    await h.approvals.decide(
      { actor: "user" },
      { session: SESSION_A, request: req.id, choice: { kind: "once" } },
    );
    const res = await p;
    assert.ok(res.ok);
    assert.strictEqual(res.value.status, "uncertain");
    assert.deepStrictEqual(res.value.invocation, {
      dispatched: true,
      accepted: false,
    });
    assert.strictEqual(res.value.verified, false);

    // 새 관찰을 받아도 이미 1회 한도를 소진했으므로 2회차는 conflict다.
    const obs2 = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs2.ok);
    const retry = await h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_2,
        ref: obs2.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    assert.ok(!retry.ok && retry.error.code === "conflict");
  }

  // 2) helper ready_to_invoke → beforeCommit 직전에 unshare가 끼어들면 COMMIT하지 않고 미전달(forbidden)
  {
    let osDispatched = 0;
    let unshareDuringHandshake!: () => void;
    const h = createHarness({
      invoke: async (_win, _ctrl, options) => {
        // UIA 탐색이 끝난 시점에 공유 해제 발생
        unshareDuringHandshake();
        const checked = await options!.beforeCommit!();
        if (!checked.ok) {
          return {
            ok: false,
            dispatched: false,
            code: checked.error.code,
            message: checked.error.message,
          };
        }
        osDispatched += 1;
        return {
          ok: true,
          dispatched: true,
          window_title: "Demo",
          control_name: "Increment",
        };
      },
    });
    unshareDuringHandshake = () => {
      h.manager.unshare(SESSION_A);
    };
    await h.shareAndStart();
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs.ok);
    const p = h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: obs.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    const [req] = await h.waitForPending(SESSION_A);
    await h.approvals.decide(
      { actor: "user" },
      { session: SESSION_A, request: req.id, choice: { kind: "once" } },
    );
    const res = await p;
    assert.ok(!res.ok && res.error.code === "forbidden");
    assert.strictEqual(osDispatched, 0);
  }
});

test("비동기 share() 준비 중 unshare·메시지 변조가 일어나면 뒤늦게 공유가 활성화되지 않는다", async () => {
  // 1) share()가 backend.list()를 기다리는 도중 unshare() 호출 → 뒤늦은 share 활성화 차단
  {
    let releaseSecondList!: () => void;
    let listCalls = 0;
    const h = createHarness({
      list: async () => {
        listCalls += 1;
        if (listCalls === 2) {
          await new Promise<void>((r) => {
            releaseSecondList = r;
          });
        }
        return ok({ available: true, windows: [WIN_A] });
      },
    });
    const listed = await h.manager.list();
    assert.ok(listed.ok && listed.value.available);
    const sharePromise = h.manager.share({
      session: SESSION_A,
      message: MSG_1,
      window_id: listed.value.windows[0].window_id,
    });
    // share()가 두 번째 list()에서 대기할 때 unshare 호출
    await Promise.resolve();
    await Promise.resolve();
    const unshared = h.manager.unshare(SESSION_A);
    assert.strictEqual(unshared.revoked, true);
    releaseSecondList();
    const shared = await sharePromise;
    assert.ok(!shared.ok && shared.error.code === "forbidden");
    assert.strictEqual(h.manager.status(SESSION_A), null);
  }

  // 2) 로컬 writer 확인 없이 기존 ledger row만 있는 공유는 활성화되지 않고, 본문 해시 변경 시 즉시 폐기된다.
  {
    let currentBodyHash = "hash_v1";
    const h = createHarness({
      requireConfirmedSend: true,
      checkMessageIsNew: (_ses, msg) =>
        msg === MSG_2
          ? err({ code: "conflict", message: "existing message" })
          : ok(undefined),
      verifyActiveTurnRequest: (_ses, _trn, _msg, expected) =>
        expected === currentBodyHash
          ? ok(undefined)
          : err({ code: "forbidden", message: "message body changed" }),
    });
    const listed = await h.manager.list();
    assert.ok(listed.ok && listed.value.available);

    // 이미 존재하는 메시지 ID는 share 단계에서 conflict로 거절된다.
    const existingMsg = await h.manager.share({
      session: SESSION_A,
      message: MSG_2,
      window_id: listed.value.windows[0].window_id,
    });
    assert.ok(!existingMsg.ok && existingMsg.error.code === "conflict");

    // 새 메시지 ID로 share했지만 로컬 writer 확정이 없으면 TurnStarted/observe에서 활성화되지 않는다.
    const unconfirmed = await h.manager.share({
      session: SESSION_A,
      message: MSG_1,
      window_id: listed.value.windows[0].window_id,
    });
    assert.ok(unconfirmed.ok);
    h.manager.onTurnStarted(SESSION_A, TURN_1, MSG_1, "attended");
    const obsUnconfirmed = await h.manager.observe({
      session: SESSION_A,
      turn: TURN_1,
      turn_input_message: MSG_1,
      turn_mode: "attended",
    });
    assert.ok(!obsUnconfirmed.ok && obsUnconfirmed.error.code === "forbidden");
    assert.strictEqual(h.manager.status(SESSION_A), null);

    // 로컬 writer가 새 next_turn 전송과 불변 본문을 확정한 뒤, 본문이 바뀌면 observe에서 폐기된다.
    const shared = await h.manager.share({
      session: SESSION_A,
      message: MSG_1,
      window_id: listed.value.windows[0].window_id,
    });
    assert.ok(shared.ok);
    h.manager.confirmLocalNextTurnSend(SESSION_A, MSG_1, "hash_v1");

    currentBodyHash = "hash_tampered";
    h.manager.onTurnStarted(SESSION_A, TURN_1, MSG_1, "attended");
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(!obs.ok && obs.error.code === "forbidden");
    assert.strictEqual(h.manager.status(SESSION_A), null);
  }
});

test("활성 turn에 새 steer가 들어오면 공유와 대기 승인을 즉시 무효화한다", async () => {
  const h = createHarness();
  await h.shareAndStart();
  const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
  assert.ok(obs.ok);

  const invokeP = h.manager.invoke(
    {
      session: SESSION_A,
      turn: TURN_1,
      tool_call: TCL_1,
      ref: obs.value.buttons[0].ref,
    },
    CALLER_ATTENDED,
  );
  const [req] = await h.waitForPending(SESSION_A);
  assert.ok(req !== undefined);

  // 승인 대기 중 활성 turn에 새 steer가 도착한다.
  h.manager.onTurnSteered(SESSION_A, MSG_2);

  // 늦은 승인은 무효이고, 공유는 폐기되며, OS 실행은 0회다.
  const late = await h.approvals.decide(
    { actor: "user" },
    { session: SESSION_A, request: req.id, choice: { kind: "once" } },
  );
  assert.ok(!late.ok);
  const res = await invokeP;
  assert.ok(!res.ok && res.error.code === "forbidden");
  assert.strictEqual(h.manager.status(SESSION_A), null);
  assert.strictEqual(h.invokeCalls.length, 0);
});

test("이름이 없거나 동일 표시 이름으로 구분할 수 없는 버튼은 승인 전에 차단한다", async () => {
  // 1) 이름 없는 버튼은 관찰에서 제외되고, verify가 빈 이름을 돌려주면 승인 카드 없이 unavailable로 차단한다.
  {
    const unnamed: ControlIdentity = {
      runtime_id: [42, 4097, 9],
      automation_id: "btnBlank",
      name: "   ",
      class_name: "Button",
      tree_path: [0, 9],
    };
    const h = createHarness({
      observe: async () =>
        ok({
          window_title: "Demo",
          screenshot_png_base64: Buffer.from("png").toString("base64"),
          screenshot_sha256: "sha-u",
          buttons: [unnamed, BTN_INC],
          non_invokable_button_count: 0,
        }),
      verify: async () => ok({ window_title: "Demo", control_name: "   " }),
    });
    await h.shareAndStart();
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs.ok);
    // 빈 이름 버튼은 관찰 결과에서 제외되고 non_invokable_button_count에 합산된다.
    assert.strictEqual(obs.value.buttons.length, 1);
    assert.strictEqual(obs.value.non_invokable_button_count, 1);

    // verify 시점에 이름이 사라진 경우 승인 카드 없이 unavailable
    const inv = await h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: obs.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    assert.ok(!inv.ok && inv.error.code === "unavailable");
    assert.strictEqual(h.approvals.turnRequests(SESSION_A).length, 0);
    assert.strictEqual(h.invokeCalls.length, 0);
  }

  // 2) 동일 표시 이름 버튼이 여럿이면 승인 카드 없이 conflict로 차단한다.
  {
    const dup1: ControlIdentity = {
      runtime_id: [42, 4097, 11],
      automation_id: "btnSubmit1",
      name: "Submit",
      class_name: "Button",
      tree_path: [0, 1],
    };
    const dup2: ControlIdentity = {
      runtime_id: [42, 4097, 12],
      automation_id: "btnSubmit2",
      name: " submit ",
      class_name: "Button",
      tree_path: [0, 2],
    };
    const h = createHarness({
      observe: async () =>
        ok({
          window_title: "Demo",
          screenshot_png_base64: Buffer.from("png").toString("base64"),
          screenshot_sha256: "sha-d",
          buttons: [dup1, dup2],
          non_invokable_button_count: 0,
        }),
      verify: async (_w, ctrl) =>
        ok({ window_title: "Demo", control_name: ctrl.name }),
    });
    await h.shareAndStart();
    const obs = await h.manager.observe({ session: SESSION_A, turn: TURN_1 });
    assert.ok(obs.ok);
    const inv = await h.manager.invoke(
      {
        session: SESSION_A,
        turn: TURN_1,
        tool_call: TCL_1,
        ref: obs.value.buttons[0].ref,
      },
      CALLER_ATTENDED,
    );
    assert.ok(!inv.ok && inv.error.code === "conflict");
    assert.strictEqual(h.approvals.turnRequests(SESSION_A).length, 0);
    assert.strictEqual(h.invokeCalls.length, 0);
  }
});

test("미지원 플랫폼·아키텍처는 unavailable로 거절한다", async () => {
  for (const env of [
    { platform: "linux" as const, arch: "x64" },
    { platform: "darwin" as const, arch: "arm64" },
    { platform: "win32" as const, arch: "arm64" },
  ]) {
    const backend = createWindowsNativeBackend(env);
    const listed = await backend.list();
    assert.ok(listed.ok && listed.value.available === false);
    const observed = await backend.observe(WIN_A);
    assert.ok(!observed.ok && observed.error.code === "unavailable");
    const invoked = await backend.invoke(WIN_A, BTN_INC);
    assert.strictEqual(invoked.ok, false);
    assert.strictEqual(invoked.dispatched, false);
    assert.strictEqual(invoked.code, "unavailable");
  }
});

test("일시 조회 장애는 실행만 막고 복구 후에도 같은 공유에서 중복 전달하지 않는다", async () => {
  let check: Result<void> = ok(undefined);
  const busy: Result<void> = err({
    code: "unavailable",
    message: "ledger busy",
  });
  let attempts = 0;
  let delivered = 0;
  const h = createHarness({
    verifyActiveTurnRequest: () => check,
    invoke: async (_win, _ctrl, options) => {
      if (++attempts === 1) check = busy;
      const valid = await options!.beforeCommit!();
      if (!valid.ok)
        return {
          ok: false,
          dispatched: false,
          code: valid.error.code,
          message: valid.error.message,
        };
      delivered++;
      return {
        ok: false,
        dispatched: true,
        code: "unavailable",
        message: "lost reply after dispatch",
      };
    },
  });
  const share = await h.shareAndStart();
  const seat = { session: SESSION_A, turn: TURN_1 };
  const observed = await h.manager.observe(seat);
  assert.ok(observed.ok);
  const invoke = (tool_call: typeof TCL_1 | typeof TCL_2) =>
    h.manager.invoke(
      { ...seat, tool_call, ref: observed.value.buttons[0]!.ref },
      CALLER_ATTENDED,
    );
  const first = invoke(TCL_1);
  const [request] = await h.waitForPending(SESSION_A);
  check = busy;
  const blocked = await h.manager.observe(seat);
  assert.ok(!blocked.ok && blocked.error.code === "unavailable");
  assert.equal(h.observeCalls.length, 1);
  assert.equal(h.approvals.turnRequests(SESSION_A)[0]?.id, request.id);
  assert.equal(h.manager.status(SESSION_A)?.share_id, share.share_id);
  assert.equal(delivered, 0);
  check = ok(undefined);
  const decide = (id: typeof request.id) =>
    h.approvals.decide(
      { actor: "user" },
      { session: SESSION_A, request: id, choice: { kind: "once" } },
    );
  assert.ok((await decide(request.id)).ok);
  const held = await first;
  assert.ok(!held.ok && held.error.code === "unavailable");
  assert.equal(delivered, 0);
  assert.equal(h.manager.status(SESSION_A)?.invoked, false);
  check = ok(undefined);
  const second = invoke(TCL_2);
  const [fresh] = await h.waitForPending(SESSION_A);
  assert.notEqual(fresh.id, request.id);
  assert.ok((await decide(fresh.id)).ok);
  const uncertain = await second;
  assert.ok(uncertain.ok && uncertain.value.status === "uncertain");
  check = busy;
  assert.ok(!(await h.manager.observe(seat)).ok);
  check = ok(undefined);
  const retry = await invoke(TCL_2);
  assert.ok(!retry.ok && retry.error.code === "conflict");
  assert.equal(delivered, 1);
  assert.equal(h.manager.status(SESSION_A)?.invoked, true);

  const changed = createHarness({ verifyActiveTurnRequest: () => check });
  await changed.shareAndStart();
  const obs = await changed.manager.observe(seat);
  assert.ok(obs.ok);
  const pending = changed.manager.invoke(
    { ...seat, tool_call: TCL_1, ref: obs.value.buttons[0]!.ref },
    CALLER_ATTENDED,
  );
  assert.equal((await changed.waitForPending(SESSION_A)).length, 1);
  check = err({ code: "forbidden", message: "request changed" });
  assert.ok(!(await changed.manager.observe(seat)).ok);
  assert.equal(changed.manager.status(SESSION_A), null);
  assert.equal(changed.approvals.turnRequests(SESSION_A).length, 0);
  assert.ok(!(await pending).ok);
  assert.equal(changed.invokeCalls.length, 0);
});
