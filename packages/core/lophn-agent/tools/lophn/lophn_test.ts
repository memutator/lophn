import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../../../base/mod.ts";
import { routePath } from "../../../../protocol/base/route.ts";
import { a2aSpawn } from "../../../../protocol/lophn-agent/a2a.ts";
import { a2aSpawnRemote } from "../../../../protocol/lophn-agent/mail.ts";
import { dispatchTarget } from "../dispatch.ts";
import type { ToolContext } from "../mod.ts";
import { executeToolCall } from "../work.ts";
import { commandTools } from "./command-tool.ts";

// `--on`이 붙은 spawn이 이 컴퓨터의 session으로 가거나, `--on`이 빠진 spawn이 다른 컴퓨터로 가면 일이 엉뚱한 곳에서 돈다.
// 가짜 core는 route마다 다른 call id를 답하고, 판정은 tool 결과의 call id로 한다.
const LOCAL = "cal_00000000000000000000000001";
const REMOTE = "cal_00000000000000000000000002";

test("lophn tool의 spawn --on <컴퓨터>는 a2a/spawn_remote로 가고 --on 없는 spawn은 a2a/spawn으로 간다", async () => {
  const bodies: unknown[] = [];
  const ctx = {
    kind: "project",
    tool_call: "tcl_1",
    scope: { read: [] },
    listed: commandTools("project"),
    core: (path: string, body: unknown) => {
      bodies.push(body);
      const call =
        path === routePath(a2aSpawn)
          ? LOCAL
          : path === routePath(a2aSpawnRemote)
            ? REMOTE
            : undefined;
      return Promise.resolve(
        ok(
          call === undefined
            ? {}
            : { call, session: "ses_00000000000000000000000001" },
        ),
      );
    },
  } as unknown as ToolContext;
  const spawn = async (args: string[]) => {
    const target = dispatchTarget("lophn", { args });
    const ran = await executeToolCall(ctx, target.name, target.input);
    return (ran.result.content as { call?: string } | undefined)?.call;
  };

  assert.equal(
    await spawn(["spawn", "reviewer", "--body", "look", "--on", "laptop"]),
    REMOTE,
  );
  assert.deepStrictEqual(bodies.at(-1), {
    agent: "reviewer",
    machine: "laptop",
    body: [{ type: "text", text: "look" }],
    dedup: "tcl_1",
  });
  assert.equal(await spawn(["spawn", "reviewer", "--body", "look"]), LOCAL);
  const selected = [
    "spawn",
    "reviewer",
    "--body",
    "look",
    "--harness-choice",
    "deep",
  ];
  assert.equal(await spawn(selected), LOCAL);
  assert.deepStrictEqual((bodies.at(-1) as { input: unknown }).input, {
    agent: "reviewer",
    harness_choice: "deep",
    body: [{ type: "text", text: "look" }],
    dedup: "tcl_1",
  });
  const sent = bodies.length;
  assert.equal(await spawn([...selected, "--on", "laptop"]), undefined);
  assert.equal(bodies.length, sent);
});
