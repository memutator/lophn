import assert from "node:assert/strict";
import { test } from "node:test";
import { OBJECT_DECLARATIONS } from "../../main/daemon/object-declarations.ts";
import { memoryCommands } from "./commands.ts";
import { restoreMemory } from "./rewind.ts";
import { entriesOf } from "./store.ts";
import { PRJ, seedSession, setupLedger } from "./test-ledger.ts";

// rewind가 사람의 글을 덮으면 사람이 고친 것을 잃는다. 되돌리는 것은 그 session이 쓴 것뿐이고 그 뒤 사람이 고친 항목은 건드리지 않는다.
test("session을 rewind하면 더한 항목은 없어지고 고친 항목은 쓰기 전 글로, 지운 항목은 같은 id로 돌아오며 그 뒤 사람이 고친 항목은 그대로다", () => {
  const { db, tx, ctxOf } = setupLedger(OBJECT_DECLARATIONS);
  db.exec(`insert into projects (id) values ('${PRJ}')`);
  const run = seedSession(db, 1, `lophn_${PRJ}`);
  const workspace = {
    kind: "workspace",
    workspace: { kind: "project", id: PRJ },
  } as const;
  const person = (text: string) => {
    const added = memoryCommands.add.handle(
      tx,
      ctxOf("user") as never,
      { scope: workspace, text },
      {} as never,
    );
    assert.ok(added.ok);
    return added.value.entry.id;
  };
  const [a, b, c, d] = ["A", "B", "C", "D"].map((name) =>
    person(`${name} original`),
  );
  const as = ctxOf(`agent:${run.session}`) as never;
  const agent = { tool_call: run.tool_call as never };
  const ok = (result: { ok: boolean }) => assert.ok(result.ok);
  const added = memoryCommands.add.handle(
    tx,
    as,
    { text: "N by agent", ...agent },
    {} as never,
  );
  assert.ok(added.ok);
  ok(
    memoryCommands.update.handle(
      tx,
      as,
      { entry: a as never, text: "A by agent", ...agent },
      {} as never,
    ),
  );
  ok(
    memoryCommands.update.handle(
      tx,
      as,
      { entry: a as never, text: "A by agent twice", ...agent },
      {} as never,
    ),
  );
  ok(
    memoryCommands.remove.handle(
      tx,
      as,
      { entry: b as never, ...agent },
      {} as never,
    ),
  );
  for (const entry of [c, d]) {
    ok(
      memoryCommands.update.handle(
        tx,
        as,
        { entry: entry as never, text: "by agent", ...agent },
        {} as never,
      ),
    );
  }
  // 그 뒤 사람이 C를 고쳤다.
  ok(
    memoryCommands.update.handle(
      tx,
      ctxOf("user") as never,
      { entry: c as never, text: "C by person" },
      {} as never,
    ),
  );

  ok(restoreMemory(tx, { session: run.session, checkpoint: run.message }));
  const texts = () =>
    entriesOf(tx.sql, workspace).map((entry) => [entry.id, entry.text]);
  const expected = [
    [a, "A original"],
    [b, "B original"],
    [c, "C by person"],
    [d, "D original"],
  ];
  assert.deepEqual(texts(), expected);
  // 되돌린 줄은 다시 쓰지 않는다.
  ok(restoreMemory(tx, { session: run.session, checkpoint: run.message }));
  assert.deepEqual(texts(), expected);
});
