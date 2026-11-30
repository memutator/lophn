import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { err, ok } from "../../base/mod.ts";
import type { Tx } from "../../protocol/server/mod.ts";
import { createSql } from "../storage/ledger/sqlite.ts";
import { afterCommit } from "../storage/ledger/mod.ts";
import type { ObjectDeclarations } from "./declare.ts";
import { OBJECTS_CHANGED_TOPIC } from "./ports.ts";
import { createObjectRegistry } from "./registry.ts";
import { createObjectGraphTx } from "./remove.ts";

// 지우기는 데이터를 잃는 일이라 순서(FK 자식, 남의 참조, 자기 행)와 범위(다른 대상의 행은 남긴다), 막힘(아무것도 안 지운다)을 본다.
// 대상 app에 job(다른 module의 kind. 그 job의 run이 딸린다), 메모, 떼는 칸이 기댄다. 전부 FK로 걸려 있어 순서가 틀리면 지우기가 실패한다.
function setup(options: { locked?: boolean; failing?: boolean } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(`
    CREATE TABLE apps (id TEXT PRIMARY KEY);
    CREATE TABLE notes (id TEXT PRIMARY KEY, app TEXT NOT NULL REFERENCES apps(id));
    CREATE TABLE pins (id TEXT PRIMARY KEY, app TEXT);
    CREATE TABLE jobs (id TEXT PRIMARY KEY, app TEXT NOT NULL REFERENCES apps(id));
    CREATE TABLE job_runs (id TEXT PRIMARY KEY, job TEXT NOT NULL REFERENCES jobs(id));
    CREATE TABLE locks (id TEXT PRIMARY KEY, job TEXT NOT NULL);
    CREATE TABLE object_removals (kind TEXT NOT NULL, id TEXT NOT NULL, removed_at TEXT NOT NULL, PRIMARY KEY (kind, id));
    INSERT INTO apps VALUES ('a1'), ('a2');
    INSERT INTO notes VALUES ('n1', 'a1'), ('n2', 'a2');
    INSERT INTO pins VALUES ('p1', 'a1'), ('p2', 'a2');
    INSERT INTO jobs VALUES ('j1', 'a1'), ('j2', 'a2');
    INSERT INTO job_runs VALUES ('r1', 'j1'), ('r2', 'j2');
  `);
  if (options.locked) db.exec("INSERT INTO locks VALUES ('l1', 'j1')");
  const sql = createSql(db, () => true);
  const pushed: { topic: string; data: unknown }[] = [];
  const tx = {
    sql,
    now: () => "2026-11-30T00:00:00.000Z",
    port: (key: unknown) => {
      if (key !== afterCommit) throw new Error("unexpected port");
      return {
        push: (topic: string, data: unknown) => pushed.push({ topic, data }),
      };
    },
  } as unknown as Tx;
  const rows = (table: string, where = "1 = 1") =>
    db
      .prepare(`SELECT id FROM ${table} WHERE ${where} ORDER BY id`)
      .all()
      .map((row) => String(row["id"]));
  const find =
    (table: string, column: string) =>
    (q: { all: Tx["sql"]["all"] }, target: string) =>
      q
        .all(`SELECT id FROM ${table} WHERE ${column} = ?`, [target])
        .map((row) => ({ id: String(row["id"]), label: String(row["id"]) }));
  const label = (table: string) => (q: Tx["sql"], id: string) =>
    q.get(`SELECT id FROM ${table} WHERE id = ?`, [id]) === undefined
      ? null
      : id;
  const declarations: ObjectDeclarations[] = [
    {
      kinds: [
        {
          kind: "app",
          lives: "ledger",
          lifecycle: ["delete"],
          label: label("apps"),
          erase(tx, id) {
            tx.sql.run("DELETE FROM apps WHERE id = ?", [id]);
            return ok(undefined);
          },
        },
      ],
      references: [
        {
          name: "test.notes.app",
          from: null,
          to: "app",
          by: "id",
          table: "notes",
          column: "app",
          on_delete: "cascade",
          on_archive: "keep",
          find: find("notes", "app"),
          erase(tx, id) {
            tx.sql.run("DELETE FROM notes WHERE app = ?", [id]);
            return ok(undefined);
          },
        },
        {
          name: "test.pins.app",
          from: null,
          to: "app",
          by: "id",
          table: "pins",
          column: "app",
          on_delete: "detach",
          on_archive: "keep",
          find: find("pins", "app"),
          detach(tx, id) {
            tx.sql.run("UPDATE pins SET app = NULL WHERE app = ?", [id]);
            return ok(undefined);
          },
        },
      ],
    },
    {
      kinds: [
        {
          kind: "job",
          lives: "ledger",
          lifecycle: ["delete"],
          label: label("jobs"),
          erase(tx, id) {
            tx.sql.run("DELETE FROM jobs WHERE id = ?", [id]);
            return ok(undefined);
          },
        },
      ],
      references: [
        {
          name: "test.jobs.app",
          from: "job",
          to: "app",
          by: "id",
          table: "jobs",
          column: "app",
          on_delete: "cascade",
          on_archive: "keep",
          find: find("jobs", "app"),
        },
        {
          name: "test.job_runs.job",
          from: null,
          to: "job",
          by: "id",
          table: "job_runs",
          column: "job",
          on_delete: "cascade",
          on_archive: "keep",
          find: find("job_runs", "job"),
          erase(tx, id) {
            tx.sql.run("DELETE FROM job_runs WHERE job = ?", [id]);
            return ok(undefined);
          },
        },
        ...(options.failing
          ? [
              // 자식(job)의 참조 하나가 실패한다. 앞의 job_runs는 이미 지워진 뒤다.
              {
                name: "test.failing.job",
                from: null,
                to: "job" as const,
                by: "id" as const,
                table: "none",
                column: "job",
                on_delete: "cascade" as const,
                on_archive: "keep" as const,
                find: () => [],
                erase: () =>
                  err({
                    code: "unavailable" as const,
                    message: "child failed",
                  }),
              },
            ]
          : []),
        {
          name: "test.locks.job",
          from: null,
          to: "job",
          by: "id",
          table: "locks",
          column: "job",
          on_delete: "block",
          on_archive: "keep",
          find: find("locks", "job"),
        },
      ],
    },
  ];
  const registry = createObjectRegistry(declarations);
  assert.ok(registry.ok);
  return {
    db,
    graph: createObjectGraphTx(tx, registry.value),
    rows,
    pushed,
  };
}

test("지우기는 남의 참조, 자기 참조, 자기 행 순서로 돌아 FK 자식이 있는 표도 지우고, 대상에 걸린 행만 지우며 다른 대상의 행은 남긴다", () => {
  const { graph, rows, pushed } = setup();
  const removed = graph.remove({ kind: "app", id: "a1" });
  assert.ok(removed.ok);
  assert.deepEqual(removed.value.removed, [
    { kind: "job", id: "j1" },
    { kind: "app", id: "a1" },
  ]);
  assert.deepEqual(rows("apps"), ["a2"]);
  assert.deepEqual(rows("jobs"), ["j2"]);
  assert.deepEqual(rows("job_runs"), ["r2"]);
  assert.deepEqual(rows("notes"), ["n2"]);
  // detach는 행을 두고 칸만 비운다.
  assert.deepEqual(rows("pins"), ["p1", "p2"]);
  assert.deepEqual(rows("pins", "app IS NULL"), ["p1"]);
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0]!.topic, OBJECTS_CHANGED_TOPIC);
});

test("block 참조가 하나라도 있으면 remove는 conflict이고 어떤 행도 지우지 않는다", () => {
  const { graph, rows, pushed } = setup({ locked: true });
  const removed = graph.remove({ kind: "app", id: "a1" });
  assert.ok(!removed.ok);
  assert.equal(removed.error.code, "conflict");
  assert.deepEqual(removed.error.details, {
    reason: "blocked",
    by: ["test.locks.job"],
  });
  assert.deepEqual(rows("apps"), ["a1", "a2"]);
  assert.deepEqual(rows("notes"), ["n1", "n2"]);
  assert.deepEqual(rows("jobs"), ["j1", "j2"]);
  assert.deepEqual(rows("job_runs"), ["r1", "r2"]);
  assert.deepEqual(rows("pins", "app IS NULL"), []);
  assert.equal(pushed.length, 0);
});

// 그래프는 tx 안에서 돈다. 자식 object를 지우다 실패하면 오류를 그대로 돌려줘야 지우는 command가 실패하고 writer가 tx를 되돌린다.
// 성공으로 알리거나 ObjectRemoved를 낼 사실을 남기면 반쯤 지운 채 커밋한다.
test("자식 object의 erase가 실패하면 remove는 그 오류를 그대로 돌려주고 아무것도 알리지 않으며, tx를 되돌리면 어떤 행도 지워지지 않는다", () => {
  const { db, graph, rows, pushed } = setup({ failing: true });
  db.exec("BEGIN");
  const removed = graph.remove({ kind: "app", id: "a1" });
  assert.ok(!removed.ok);
  assert.equal(removed.error.code, "unavailable");
  assert.equal(removed.error.message, "child failed");
  assert.equal(pushed.length, 0);
  db.exec("ROLLBACK");
  assert.deepEqual(rows("apps"), ["a1", "a2"]);
  assert.deepEqual(rows("jobs"), ["j1", "j2"]);
  assert.deepEqual(rows("job_runs"), ["r1", "r2"]);
  assert.deepEqual(rows("notes"), ["n1", "n2"]);
  assert.deepEqual(rows("pins", "app IS NULL"), []);
});
