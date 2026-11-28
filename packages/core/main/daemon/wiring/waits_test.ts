import assert from "node:assert/strict";
import { test } from "node:test";
import type { Wait } from "../../../../protocol/lophn-agent/waits.ts";
import { terminalWatchCall } from "./waits.ts";

// 터미널 기다림은 core의 machine 자격이 아니라 기다림을 건 session의 자격으로 지켜본다. 터미널 쪽이 그 session이 연 탭만 보여 주므로,
// 남이 연 탭이나 사람의 터미널을 기다림으로 엿볼 수 없다.
test("a terminal wait watches the tab as the session that set it, not as core", () => {
  const wait: Wait = {
    id: "wai_01hzzzzzzzzzzzzzzzzzzzzz01",
    session: "ses_01hzzzzzzzzzzzzzzzzzzzzz01",
    spec: {
      kind: "terminal",
      tab: "tab_01hzzzzzzzzzzzzzzzzzzzzz01",
      match: "done",
    },
    label: "terminal",
    note: null,
    created_at: "2026-11-29T00:00:00.000Z",
    due_at: "2026-11-30T00:00:00.000Z",
    state: "active",
    ended_at: null,
  };
  const call = terminalWatchCall(wait);
  assert.ok(call !== null);
  const [who, input] = call;
  assert.equal(who.actor, `agent:${wait.session}`);
  assert.deepEqual(who.conditions, { session: wait.session });
  assert.deepEqual(input, {
    tab: "tab_01hzzzzzzzzzzzzzzzzzzzzz01",
    regex: "done",
    timeout_ms: 25_000,
  });
  assert.equal(terminalWatchCall({ ...wait, spec: { kind: "timer" } }), null);
});
