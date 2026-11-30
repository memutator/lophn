import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { err, ok, type Result } from "../../base/mod.ts";
import type { Tx } from "../../protocol/server/mod.ts";
import { afterCommit } from "../storage/ledger/mod.ts";
import { createSql } from "../storage/ledger/sqlite.ts";
import type { ObjectDeclarations, Query } from "./declare.ts";
import { createObjectGraphMain } from "./main.ts";
import { OBJECTS_CHANGED_TOPIC, type ObjectsChanged } from "./ports.ts";
import { createObjectRegistry } from "./registry.ts";
import { createObjectGraphTx } from "./remove.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "./schema.ts";

// 지운 일지는 "지운 일이 있었다"는 사실만 믿는다. 없어 보이는 폴더·secret·설정을 지우면 새 ledger나 되돌린 ledger에서 사람의 data를 잃는다.
// 그래서 일지에 없는 것은 건드리지 않는지, 정리가 실패한 줄은 남았다가 다음에 정리되는지를 본다.
const APP = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
const OTHER = "app_01hzzzzzzzzzzzzzzzzzzzzzzb";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "lophn-removals-"));
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  db.exec("CREATE TABLE apps (id TEXT PRIMARY KEY)");
  const sql = createSql(db, () => true);
  const declarations: ObjectDeclarations[] = [
    {
      kinds: [
        {
          kind: "app",
          lives: "ledger",
          lifecycle: ["delete"],
          label: (q, id) =>
            q.get("SELECT id FROM apps WHERE id = ?", [id]) === undefined
              ? null
              : id,
          erase(tx, id) {
            tx.sql.run("DELETE FROM apps WHERE id = ?", [id]);
            return ok(undefined);
          },
        },
      ],
    },
  ];
  const registry = createObjectRegistry(declarations);
  assert.ok(registry.ok);
  const settingsWrites: unknown[] = [];
  const cleared: string[] = [];
  const logs: string[] = [];
  const graph = createObjectGraphMain({
    registry: registry.value,
    settings: () => ({ get: () => undefined }) as never,
    settingsUpdate: (changes) => {
      settingsWrites.push(changes);
      return ok({ rejected: [] });
    },
    publish: () => {},
    clock: { now: () => "t", nowMs: () => 0 },
    newKey: () => "k",
    context: {} as never,
    writer: () => {
      throw new Error("not used");
    },
    log: (event) => logs.push(event),
    clearJournal: (refs) => {
      for (const ref of refs) {
        sql.run("DELETE FROM object_removals WHERE kind = ? AND id = ?", [
          ref.kind,
          ref.id,
        ]);
        cleared.push(ref.id);
      }
      return ok(undefined);
    },
    schedule: () => () => {},
  });
  const read = <T>(fn: (q: Query) => T): Result<T> => ok(fn(sql));
  const tx = {
    sql,
    now: () => "2026-11-30T00:00:00.000Z",
    port: (key: unknown) => {
      if (key !== afterCommit) throw new Error("unexpected port");
      return { push: () => {} };
    },
  } as unknown as Tx;
  const journal = () =>
    db
      .prepare("SELECT id FROM object_removals ORDER BY id")
      .all()
      .map((row) => String(row["id"]));
  return {
    dir,
    db,
    sql,
    registry: registry.value,
    graph,
    read,
    tx,
    journal,
    settingsWrites,
    cleared,
    logs,
    finish: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function folderCleanup(dir: string, fail: { value: boolean }) {
  return {
    kind: "app" as const,
    name: "test.folder",
    on: "removed" as const,
    run(id: string) {
      if (fail.value) {
        return Promise.resolve(
          err({ code: "unavailable" as const, message: "busy" }),
        );
      }
      rmSync(join(dir, "apps", id), { recursive: true, force: true });
      return Promise.resolve(ok(undefined));
    },
  };
}

test("일지가 비면 새 ledger에 폴더가 있어도 아무것도 지우지 않고, 같은 id로 다시 생긴 object의 줄은 정리 없이 버린다", async () => {
  const world = setup();
  try {
    for (const id of [APP, OTHER]) {
      mkdirSync(join(world.dir, "apps", id, "source"), { recursive: true });
    }
    world.graph.main.cleanup(folderCleanup(world.dir, { value: false }));

    // 새 ledger: 앱 행도 일지도 없다. 폴더와 설정이 있어도 지운 일이 없다.
    assert.deepEqual(await world.graph.sweepRemovals(world.read), {
      cleaned: 0,
      cleared: 0,
    });
    assert.ok(existsSync(join(world.dir, "apps", APP, "source")));
    assert.ok(existsSync(join(world.dir, "apps", OTHER, "source")));
    assert.deepEqual(world.settingsWrites, []);

    // 일지에 줄이 남은 채 같은 id의 object가 다시 생겼다(끊은 provider를 같은 id로 다시 이은 경우). 그 값은 지우지 않는다.
    world.sql.run("INSERT INTO apps (id) VALUES (?)", [APP]);
    world.sql.run(
      "INSERT INTO object_removals (kind, id, removed_at) VALUES ('app', ?, 't')",
      [APP],
    );
    await world.graph.sweepRemovals(world.read);
    assert.ok(existsSync(join(world.dir, "apps", APP, "source")));
    assert.deepEqual(world.journal(), []);
  } finally {
    world.finish();
  }
});

test("정리가 실패한 지운 object는 줄이 남았다가 다음 정리에서 지워지고, 성공하면 같은 번에 줄이 사라진다", async () => {
  const world = setup();
  try {
    const fail = { value: true };
    world.graph.main.cleanup(folderCleanup(world.dir, fail));
    mkdirSync(join(world.dir, "apps", APP, "source"), { recursive: true });
    mkdirSync(join(world.dir, "apps", OTHER, "source"), { recursive: true });
    world.sql.run("INSERT INTO apps (id) VALUES (?)", [APP]);
    world.sql.run("INSERT INTO apps (id) VALUES (?)", [OTHER]);

    // 지우기 tx가 일지를 같이 쓴다. 다른 앱은 그대로다.
    const removed = createObjectGraphTx(world.tx, world.registry).remove({
      kind: "app",
      id: APP,
    });
    assert.ok(removed.ok);
    assert.deepEqual(world.journal(), [APP]);

    // 정리가 실패하면 줄이 남고 폴더도 그대로다.
    assert.deepEqual(await world.graph.sweepRemovals(world.read), {
      cleaned: 0,
      cleared: 0,
    });
    assert.deepEqual(world.journal(), [APP]);
    assert.ok(existsSync(join(world.dir, "apps", APP, "source")));

    // 정리가 되면 그 앱의 폴더만 지우고 같은 번에 줄이 사라진다.
    fail.value = false;
    assert.deepEqual(await world.graph.sweepRemovals(world.read), {
      cleaned: 1,
      cleared: 1,
    });
    assert.deepEqual(world.journal(), []);
    assert.ok(!existsSync(join(world.dir, "apps", APP)));
    assert.ok(existsSync(join(world.dir, "apps", OTHER, "source")));
  } finally {
    world.finish();
  }
});

test("지운 직후 정리가 다 되면 줄을 지우고 하나라도 실패하면 줄을 남긴다", async () => {
  const world = setup();
  try {
    const fail = { value: true };
    world.graph.main.cleanup(folderCleanup(world.dir, fail));
    const changed: ObjectsChanged = {
      removed: [{ kind: "app", id: APP }],
      archived: [],
      restored: [],
      renamed: [],
    };
    const writer = world.graph.writer({
      command: () =>
        Promise.resolve(
          ok({
            replayed: false,
            after_commit: [{ topic: OBJECTS_CHANGED_TOPIC, data: changed }],
          } as never),
        ),
    } as never);
    const run = () => writer.command({} as never, { command: "x" } as never);

    await run();
    assert.deepEqual(world.cleared, []);
    fail.value = false;
    await run();
    assert.deepEqual(world.cleared, [APP]);
  } finally {
    world.finish();
  }
});
