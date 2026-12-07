import assert from "node:assert/strict";
import { test } from "node:test";
import { manualClock } from "../../base/mod.ts";
import { createPhoneWake, WAKE_GAP_MS } from "./phone-wake.ts";

test("폰마다 간격 안의 계기는 하나로 묶여 간격이 찰 때 한 번 가고, 앞에 있는 폰은 깨우지 않는다", () => {
  const clock = manualClock(1_000_000);
  const timers: { fn: () => void; at: number }[] = [];
  const sent: string[] = [];
  const present = new Set<string>();
  const wake = createPhoneWake({
    clock,
    timers: {
      set: (fn, ms) => timers.push({ fn, at: clock.nowMs() + ms }),
      clear: () => {},
    },
    targets: () => [
      { id: "dev_a", token: "ExponentPushToken[a]" },
      { id: "dev_b", token: "ExponentPushToken[b]" },
    ],
    present: (id) => present.has(id),
    host: () => "host-key",
    send: async (push) => {
      assert.deepEqual(push.data, { host: "host-key", kind: "carry" });
      sent.push(push.to);
    },
  });

  present.add("dev_b");
  wake.wake();
  assert.deepEqual(sent, ["ExponentPushToken[a]"]);

  // 간격 안의 계기 여럿은 timer 하나다.
  clock.advance(60_000);
  wake.wake();
  wake.wake();
  assert.equal(timers.length, 1);
  assert.equal(timers[0]!.at, 1_000_000 + WAKE_GAP_MS);
  clock.set(timers[0]!.at);
  timers[0]!.fn();
  assert.deepEqual(sent, ["ExponentPushToken[a]", "ExponentPushToken[a]"]);

  // 앞에서 물러난 폰은 다음 계기에 바로 간다.
  present.delete("dev_b");
  wake.wake();
  assert.deepEqual(sent.slice(2), ["ExponentPushToken[b]"]);
});
