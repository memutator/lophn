import assert from "node:assert/strict";
import { test } from "node:test";
import { createSocketKeeper, createSocketSlots } from "./socket-slots.ts";

// 번호가 겹치면 두 앱 자식이 같은 socket을 쓰고, 돌려주지 않으면 지운 앱까지 합쳐 64번째 앱부터 뜨지 못한다.
test("자리는 비어 있는 가장 작은 번호를 주고, 쥔 동안 같은 key는 같은 번호이며 두 key가 같은 번호를 갖지 않고, 돌려준 번호를 다시 쓰고, 한도에서 멈춘다", () => {
  const slots = createSocketSlots(3);
  assert.equal(slots.take("a"), 0);
  assert.equal(slots.take("b"), 1);
  assert.equal(slots.take("a"), 0);
  assert.equal(slots.take("c"), 2);
  assert.throws(() => slots.take("d"), /no free app socket slot/);
  assert.equal(slots.holds("d"), false);
  // 가운데 번호를 돌려주면 그 번호를 가장 먼저 쓰고, 쥔 번호는 건드리지 않는다.
  slots.release("b");
  assert.equal(slots.take("d"), 1);
  assert.equal(slots.take("a"), 0);
  assert.equal(slots.take("c"), 2);
  // 없는 key를 돌려줘도 아무 일이 없다.
  slots.release("zzz");
  assert.equal(slots.take("d"), 1);
});

// 앱을 잊거나 띄우다 실패했을 때 돌려주되, 살아 있는 자식의 자리는 그 자식이 끝날 때까지 지킨다(안 지키면 같은 번호가 다른 key에 간다).
test("자리를 돌려주는 쪽은 살아 있는 자식이 쥔 key를 건드리지 않고 그 자식이 끝나면 돌려준다", () => {
  const released: string[] = [];
  const keeper = createSocketKeeper((key) => released.push(key));
  keeper.free("idle");
  assert.deepEqual(released, ["idle"]);
  keeper.started("live");
  keeper.free("live");
  assert.deepEqual(released, ["idle"]);
  keeper.exited("live");
  assert.deepEqual(released, ["idle", "live"]);
  // 끝난 뒤에는 다시 돌려줄 수 있다.
  keeper.free("live");
  assert.deepEqual(released, ["idle", "live", "live"]);
});
