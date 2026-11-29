import assert from "node:assert/strict";
import { test } from "node:test";
import { OBJECT_DECLARATIONS } from "../../main/daemon/object-declarations.ts";
import { createObjectRegistry } from "../../object-graph/registry.ts";
import { createObjectGraphTx } from "../../object-graph/remove.ts";
import { memoryCommands } from "./commands.ts";
import { memoryText } from "./inject.ts";
import { entriesOf } from "./store.ts";
import { APP, APP_B, PRJ, setupLedger } from "./test-ledger.ts";

// 앱을 지울 때 사람의 글이 잘못 지워지거나(다른 것도 가리키는 항목) 남으면 안 된다.
test("앱을 지우면 그 앱만 가리키는 항목과 그 앱 workspace의 항목은 같이 지워지고 다른 것도 가리키는 항목은 남아 그 앱을 deleted로 싣는다", () => {
  const { db, tx, ctxOf, registry } = setupLedger(OBJECT_DECLARATIONS);
  db.exec(
    `insert into apps (id) values ('${APP}'), ('${APP_B}'); insert into projects (id) values ('${PRJ}');`,
  );
  const person = (
    scope:
      | { kind: "global" }
      | { kind: "workspace"; workspace: { kind: "app"; id: string } },
    text: string,
  ) => {
    const added = memoryCommands.add.handle(
      tx,
      ctxOf("user") as never,
      { scope: scope as never, text },
      {} as never,
    );
    assert.ok(added.ok);
    return added.value.entry.id;
  };
  const global = { kind: "global" } as const;
  const inApp = person(
    { kind: "workspace", workspace: { kind: "app", id: APP } },
    "notes of the app",
  );
  const only = person(global, `Mahas (${APP}) is for invoices`);
  const shared = person(global, `Mahas (${APP}) is copied into ${PRJ}`);
  const other = person(global, `Other (${APP_B}) is for mail`);
  const inOther = person(
    { kind: "workspace", workspace: { kind: "app", id: APP_B } },
    "notes of the other app",
  );

  // 보관하면 그 앱만 가리키는 항목은 싣지 않고, 다른 것도 가리키는 항목은 싣는다.
  const archived = new Map([
    [APP, { line: "app Mahas, slug mahas", archived: true }],
  ]);
  const loaded = memoryText(entriesOf(tx.sql, global), archived);
  assert.ok(!loaded.includes(`[${only}]`));
  assert.ok(loaded.includes(`[${shared}]`));
  assert.ok(loaded.includes(`${APP} (now: app Mahas, slug mahas, archived)`));

  const removed = createObjectGraphTx(tx, registry).remove({
    kind: "app",
    id: APP,
  });
  assert.ok(removed.ok);
  assert.deepEqual(
    entriesOf(tx.sql, global).map((entry) => entry.id),
    [shared, other],
  );
  assert.deepEqual(
    entriesOf(tx.sql, {
      kind: "workspace",
      workspace: { kind: "app", id: APP },
    } as never),
    [],
  );
  assert.equal(
    entriesOf(tx.sql, {
      kind: "workspace",
      workspace: { kind: "app", id: APP_B },
    } as never)[0]?.id,
    inOther,
  );
  assert.ok(inApp);
  const gone = new Map([[APP, { line: "deleted app", archived: false }]]);
  assert.ok(
    memoryText(entriesOf(tx.sql, global), gone).includes(
      `${APP} (now: deleted app)`,
    ),
  );
});

// memory 항목이 글 안의 id로 가리키는 kind는 실제 선언 목록에 다 있어야 한다. 하나라도 빠지면 그 id가 늘 "없음"이라 항목을 쓰지 못한다.
test("memory 항목이 가리키는 app·project·agent kind는 실제 object 선언 목록에 있다", () => {
  const registry = createObjectRegistry(OBJECT_DECLARATIONS);
  assert.ok(registry.ok);
  for (const kind of ["app", "project", "agent"] as const) {
    assert.ok(registry.value.kind(kind), kind);
  }
});
