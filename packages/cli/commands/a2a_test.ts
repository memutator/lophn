import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../base/mod.ts";
import { A2A_COMMANDS } from "./a2a.ts";
import type { CommandContext } from "./types.ts";

// 같은 tool call로 spawn, message, resume을 다시 부르면 session과 call이 하나만 생기는 것은 dedup이 tool call의 id(key)여서다.
// run-loop가 실패한 read를 같은 id로 다시 부르므로, 입력에서 받은 값이 dedup이 되면 재시도가 session을 하나 더 만든다.
test("spawn, message and resume send the tool call id as dedup and as the idempotency key", async () => {
  const seen: { input: unknown; key: string }[] = [];
  const ctx = {
    core: {
      command: (_route: unknown, input: unknown, options: { key: string }) => {
        seen.push({ input, key: options.key });
        return Promise.resolve(
          ok({
            session: "ses_1",
            call: "cal_1",
            state: "accepted",
            fail_reason: null,
          }),
        );
      },
    },
    key: "tcl_1",
  } as unknown as CommandContext;
  const command = (name: string) =>
    A2A_COMMANDS.find((one) => one.name === name)!;
  const runs: [string, Record<string, unknown>][] = [
    ["spawn", { agent: "reviewer", body: "hi" }],
    ["message", { session: "ses_00000000000000000000000001", body: "hi" }],
    ["resume", { session: "ses_00000000000000000000000001", body: "hi" }],
  ];
  for (const [name, args] of runs) {
    const spawn = command(name);
    const input = spawn.input.parse(args) as Record<string, unknown>;
    for (let i = 0; i < 2; i++) assert.ok((await spawn.run(input, ctx)).ok);
  }
  assert.deepStrictEqual(
    seen.map((one) => [(one.input as { dedup: string }).dedup, one.key]),
    Array(6).fill(["tcl_1", "tcl_1"]),
  );
});
