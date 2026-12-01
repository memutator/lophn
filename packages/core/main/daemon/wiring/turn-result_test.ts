import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../../../base/mod.ts";
import {
  createTurnResult,
  EMPTY_RESULT_TEXT,
  type TurnResultPorts,
} from "./turn-result.ts";

// 부모에게 결과가 정확히 한 번 돌아오는지가 깨지면 곤란하다. call 상태는 router가 가진 규칙(닫힌 call은 다시 보내지 않는다)을 대역으로 흉내 낸다.
const SESSION = "ses_1";

function setup(options: {
  taken: {
    call: string;
    ask?: boolean;
    parent?: string | null;
    hold?: boolean;
  }[];
  input?: string | null;
  waiting?: number;
  queued?: boolean;
  explicit?: boolean;
  answer?: string | null;
}) {
  const sent: { call: string; text: string; also?: readonly string[] }[] = [];
  let open = options.taken.map((one) => ({
    call: one.call,
    ask: one.ask === true,
    parent: one.parent === undefined ? "ses_parent" : one.parent,
    hold: one.hold === true,
  }));
  let waiting = options.waiting ?? 0;
  let queued = options.queued ?? false;
  const ports: TurnResultPorts = {
    turn: () =>
      Promise.resolve(
        ok({ session: SESSION, input_message: "msg_1", unattended: false }),
      ),
    inputCallOf: () => Promise.resolve(ok(options.input ?? null)),
    taken: () => Promise.resolve(ok(open)),
    waiting: () => Promise.resolve(ok(waiting)),
    queued: () => Promise.resolve(ok(queued)),
    explicitAnswer: () => Promise.resolve(ok(options.explicit === true)),
    answer: () =>
      Promise.resolve(
        ok(options.answer === undefined ? "the answer" : options.answer),
      ),
    reply: (input) => {
      sent.push({
        call: input.call,
        text: input.text,
        ...(input.also === undefined ? {} : { also: input.also }),
      });
      const closed = new Set([input.call, ...(input.also ?? [])]);
      open = open.filter((one) => !closed.has(one.call));
      return Promise.resolve(ok(undefined));
    },
  };
  const turnEnded = createTurnResult(ports);
  const end = (kind = "completed") =>
    turnEnded({ turn: "trn_1", outcome: { kind } });
  return {
    sent,
    end,
    release(call: string) {
      open = open.map((one) =>
        one.call === call ? { ...one, hold: false } : one,
      );
    },
    children(count: number) {
      waiting = count;
    },
    inbox(has: boolean) {
      queued = has;
    },
  };
}

test("the last message of a turn that took a parent's work goes back once, whichever runtime", async () => {
  const { sent, end } = setup({ taken: [{ call: "cal_1" }], input: "cal_1" });
  await end();
  await end();
  assert.deepStrictEqual(sent, [{ call: "cal_1", text: "the answer" }]);
});

test("a turn that stopped or failed returns nothing, and one that ended without a final message returns the fixed line", async () => {
  for (const kind of ["stopped", "failed"]) {
    const { sent, end } = setup({ taken: [{ call: "cal_1" }], input: "cal_1" });
    await end(kind);
    assert.deepStrictEqual(sent, [], kind);
  }
  // lophn runtime에는 답 명령이 없어 열어 두면 부모가 영영 기다린다.
  const empty = setup({
    taken: [{ call: "cal_1" }],
    input: "cal_1",
    answer: null,
  });
  await empty.end();
  assert.deepStrictEqual(empty.sent, [
    { call: "cal_1", text: EMPTY_RESULT_TEXT },
  ]);
});

test("while the session waits on its own children the result is held and goes at the first later turn end with none open", async () => {
  const world = setup({
    taken: [{ call: "cal_1" }],
    input: "cal_1",
    waiting: 2,
  });
  await world.end();
  assert.deepStrictEqual(world.sent, []);
  // 자식 하나의 결과가 돌아와 그 turn이 끝났다. 아직 하나가 남았다.
  world.children(1);
  await world.end();
  assert.deepStrictEqual(world.sent, []);
  world.children(0);
  await world.end();
  assert.deepStrictEqual(world.sent, [{ call: "cal_1", text: "the answer" }]);
});

test("nothing goes back when the session took no work from a parent, as with a message from a sibling or a result input", async () => {
  const { sent, end } = setup({ taken: [], input: "cal_9" });
  await end();
  assert.deepStrictEqual(sent, []);
});

test("an ask to a lophn parent is answered with `ask answer` only; other runtimes answer it with the last message", async () => {
  const lophn = setup({
    taken: [{ call: "cal_ask", ask: true }],
    input: "cal_ask",
    explicit: true,
  });
  await lophn.end();
  assert.deepStrictEqual(lophn.sent, []);
  const other = setup({
    taken: [{ call: "cal_ask", ask: true }],
    input: "cal_ask",
  });
  await other.end();
  assert.deepStrictEqual(other.sent, [{ call: "cal_ask", text: "the answer" }]);
});

// 여러 부모 일을 쥐고 있었으면 풀리는 turn의 끝에 모두 같은 마지막 글로 답하고, 이 session이 받을 입력이 쌓여 있으면 아직 쥔다.
test("every taken unanswered result call gets the final text once the session waits on nothing and has no queued input", async () => {
  const world = setup({
    taken: [{ call: "cal_1" }, { call: "cal_2" }],
    input: "cal_2",
    waiting: 1,
    queued: true,
  });
  await world.end();
  assert.deepStrictEqual(world.sent, []);
  // 손자의 결과가 도는 중에 와서 쌓인 입력이 있으면 그 turn이 끝날 때까지 쥔다.
  world.children(0);
  await world.end();
  assert.deepStrictEqual(world.sent, []);
  world.inbox(false);
  await world.end();
  assert.deepStrictEqual(world.sent, [
    { call: "cal_1", also: ["cal_2"], text: "the answer" },
  ]);
});

// 같은 부모가 준 일이 여럿이어도 부모에게는 결과 입력 하나만 간다. 다른 부모나 다른 컴퓨터가 준 일은 따로 간다.
test("several result calls from one parent give that parent one result input, and other senders still get their own", async () => {
  const world = setup({
    taken: [
      { call: "cal_1" },
      { call: "cal_2", parent: "ses_other" },
      { call: "cal_3" },
      { call: "cal_4", parent: null },
    ],
    input: "cal_3",
  });
  await world.end();
  assert.deepStrictEqual(world.sent, [
    { call: "cal_1", also: ["cal_3"], text: "the answer" },
    { call: "cal_2", text: "the answer" },
    { call: "cal_4", text: "the answer" },
  ]);
});

// 사람과 말하는 workflow task는 대화 turn마다 끝나면 안 된다. 끝내겠다고 `lophn result`를 부른 turn의 끝에서만 결과가 나간다.
test("a workflow call a person is working on stays open turn after turn until the session runs `lophn result`", async () => {
  const { sent, end, release } = setup({
    taken: [{ call: "cal_1", parent: null, hold: true }],
    input: "cal_1",
  });
  await end();
  await end();
  assert.deepStrictEqual(sent, []);
  release("cal_1");
  await end();
  assert.deepStrictEqual(sent, [{ call: "cal_1", text: "the answer" }]);
});
