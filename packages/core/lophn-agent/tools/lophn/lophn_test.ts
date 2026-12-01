import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../../../base/mod.ts";
import { routePath } from "../../../../protocol/base/route.ts";
import { a2aSpawn } from "../../../../protocol/lophn-agent/a2a.ts";
import { askWait } from "../../../../protocol/lophn-agent/ask-tool.ts";
import { a2aSpawnRemote } from "../../../../protocol/lophn-agent/mail.ts";
import {
  memoryAdd,
  memoryRemove,
  memoryUpdate,
} from "../../../../protocol/lophn-agent/memory.ts";
import { OBJECT_DECLARATIONS } from "../../../main/daemon/object-declarations.ts";
import { memoryCommands } from "../../memory/commands.ts";
import { restoreMemory } from "../../memory/rewind.ts";
import { entriesOf } from "../../memory/store.ts";
import { PRJ, seedSession, setupLedger } from "../../memory/test-ledger.ts";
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
});

// lophn agent가 `lophn` tool로 memory를 쓰면 그 tool call id가 route에 실려야 rewind 기록이 남는다. 안 실리면 쓰기는 되지만 되돌릴 수 없다.
test("lophn tool로 쓴 memory 항목은 그 tool call로 기록되어 rewind가 쓰기 전으로 되돌린다", async () => {
  const { db, tx, ctxOf } = setupLedger(OBJECT_DECLARATIONS);
  db.exec(`insert into projects (id) values ('${PRJ}')`);
  const run = seedSession(db, 1, `lophn_${PRJ}`);
  const workspace = {
    kind: "workspace",
    workspace: { kind: "project", id: PRJ },
  } as const;
  const person = memoryCommands.add.handle(
    tx,
    ctxOf("user") as never,
    { scope: workspace, text: "original" },
    {} as never,
  );
  assert.ok(person.ok);
  const handlers = new Map<string, (typeof memoryCommands)["add"]>([
    [routePath(memoryAdd), memoryCommands.add as never],
    [routePath(memoryUpdate), memoryCommands.update as never],
    [routePath(memoryRemove), memoryCommands.remove as never],
  ]);
  const ctx = {
    kind: "project",
    session: run.session,
    turn: run.turn,
    tool_call: run.tool_call,
    scope: { read: [] },
    listed: commandTools("project"),
    core: (path: string, body: unknown) =>
      Promise.resolve(
        handlers
          .get(path)!
          .handle(
            tx,
            ctxOf(`agent:${run.session}`) as never,
            (body as { input: never }).input,
            {} as never,
          ),
      ),
  } as unknown as ToolContext;
  const lophn = async (args: string[]) => {
    const target = dispatchTarget("lophn", { args });
    const ran = await executeToolCall(ctx, target.name, target.input);
    assert.equal(ran.outcome.kind, "success", ran.result.summary);
  };

  await lophn(["agent", "memory", "add", "note by agent"]);
  await lophn(["agent", "memory", "update", person.value.entry.id, "changed"]);
  const texts = () => entriesOf(tx.sql, workspace).map((entry) => entry.text);
  assert.deepEqual(texts().toSorted(), ["changed", "note by agent"]);

  assert.ok(
    restoreMemory(tx, { session: run.session, checkpoint: run.message }).ok,
  );
  assert.deepEqual(texts(), ["original"]);
});

// lophn agent의 질문 카드는 그 tool call에 묶인다(카드가 `ask question` 줄에 붙는다). harness는 id를 보내지 않는다.
test("lophn tool의 ask question은 그 tool call id와 질문을 askWait에 싣는다", async () => {
  const bodies: unknown[] = [];
  const ctx = {
    kind: "home",
    tool_call: "tcl_7",
    scope: { read: [] },
    listed: commandTools("home"),
    core: (path: string, body: unknown) => {
      assert.equal(path, routePath(askWait));
      bodies.push(body);
      return Promise.resolve(ok({ outcome: "unattended" }));
    },
  } as unknown as ToolContext;
  const questions = [
    {
      question: "Which?",
      header: "Pick",
      options: [
        { label: "A", description: "first" },
        { label: "B", description: "second" },
      ],
      multiSelect: false,
    },
  ];
  const target = dispatchTarget("lophn", {
    args: ["ask", "question", "--questions", JSON.stringify(questions[0])],
  });
  const ran = await executeToolCall(ctx, target.name, target.input);
  assert.equal(ran.outcome.kind, "success", ran.result.summary);
  assert.deepStrictEqual(bodies, [{ tool_call: "tcl_7", questions }]);
});
