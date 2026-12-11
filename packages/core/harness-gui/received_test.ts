import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyReceived } from "./received.ts";

// 앱이 보낸 call의 tag는 `from="app:<slug>"`다. 그 앱의 이름이지 "app:boss"라는 이름의 agent가 아니다.
test("harness GUI는 app: 보낸 쪽을 앱 sender로 읽고 agent 이름으로 읽지 않는다", () => {
  const app = classifyReceived(
    '<lophn-call from="app:boss" call="cal_1" reply="result">\ndo it\n</lophn-call>',
  );
  assert.deepStrictEqual(app?.sender, { kind: "app", app: null, name: "boss" });
  assert.equal(app?.call, "cal_1");
});

test("harness transcript의 call과 reply에서 보낸 session을 복구한다", () => {
  const session = "ses_00000000000000000000000001";
  for (const tag of ["call", "reply"] as const) {
    const agent = classifyReceived(
      `<lophn-${tag} from="agent:${session}" call="cal_2">\nhi\n</lophn-${tag}>`,
    );
    assert.deepStrictEqual(agent?.sender, {
      kind: "agent",
      agent: null,
      name: null,
      session,
    });
    assert.equal(agent?.call, tag === "call" ? "cal_2" : null);
    assert.equal(agent?.reply_to, tag === "reply" ? "cal_2" : null);
  }
});
