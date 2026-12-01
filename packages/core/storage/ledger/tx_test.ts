import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { err, manualClock } from "../../../base/mod.ts";
import { validateOutput } from "./output.ts";
import type { LedgerConnection } from "./sqlite.ts";
import { runTransaction, type TxDeps } from "./tx.ts";

// corrupt 파일에는 다시 쓰지 않는다. 연결이 fault되고 다음 transaction은 SQL 없이 끝나야 한다.
test("corrupt failure faults the connection and later transactions run no SQL", () => {
  const statements: string[] = [];
  let dead = false;
  const connection = {
    exec(sql: string) {
      if (dead) throw new Error("used after fault");
      statements.push(sql);
      if (sql === "begin immediate") {
        throw Object.assign(new Error("database disk image is malformed"), {
          errcode: 11,
        });
      }
    },
    inTransaction: () => false,
    fault: () => {
      dead = true;
    },
    failed: () => dead,
  } as unknown as LedgerConnection;
  const deps = {
    clock: manualClock(0),
    ids: { newId: () => "x" },
    ports: [],
    registerBlobRef: () => err({ code: "internal", message: "unused" }),
    call: () => err({ code: "internal", message: "unused" }),
  } as unknown as TxDeps;
  const ctx = { actor: "usr_x", turn: null };
  const run = () => runTransaction(connection, ctx, deps, () => assert.fail());

  const first = run();
  assert.equal(first.ok, false);
  assert.equal(!first.ok && first.error.code, "unavailable");
  assert.equal(connection.failed(), true);

  const before = statements.length;
  const second = run();
  assert.equal(!second.ok && second.error.code, "unavailable");
  assert.equal(statements.length, before);
});

test("output reads getters once and isolates the wire value from revalidation", () => {
  let reads = 0;
  let passes = 0;
  const schema = z.unknown().transform((input) => {
    passes++;
    const value = input as { a: string; b: string };
    assert.deepEqual(Object.keys(value), ["a", "b"]);
    if (passes === 2) {
      value.b = "mutated";
      return { a: value.a, b: "wire" };
    }
    return value;
  });
  const result = validateOutput(schema, {
    get b() {
      reads++;
      return "wire";
    },
    a: "first",
  });
  assert.deepEqual(result, { ok: true, value: { a: "first", b: "wire" } });
  assert.equal(reads, 1);
  assert.equal(passes, 2);
  const invalid = validateOutput(z.object({}), {
    ignored: String.fromCharCode(0xd800),
  });
  assert.ok(!invalid.ok && invalid.error.code === "internal");
});
