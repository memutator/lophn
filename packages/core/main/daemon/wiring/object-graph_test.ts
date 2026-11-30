import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { ok } from "../../../../base/mod.ts";
import { CODING_BUILTINS } from "../../../../protocol/lophn-agent/mod.ts";
import type {
  AuthenticatedContext,
  RequestContext,
  Tx,
} from "../../../../protocol/server/mod.ts";
import { createObjectRegistry } from "../../../object-graph/registry.ts";
import { createObjectGraphTx } from "../../../object-graph/remove.ts";
import { afterCommit } from "../../../storage/ledger/mod.ts";
import { createSql } from "../../../storage/ledger/sqlite.ts";
import {
  createObjectRemoveCommand,
  OBJECT_GRAPH_CONTEXT,
} from "./object-graph.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../../../object-graph/schema.ts";

// `objects.remove`는 file에 사는 object를 memory route 대신 지우는 길이라 권한 경계다: 사람이나 agent, 다른 machine 자격이 부르면
// 아무것도 지우지 않고, ledger에 사는 kind는 자기 command가 지우므로 여기서 지우지 않는다.
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  db.exec(`
    CREATE TABLE files (id TEXT PRIMARY KEY);
    CREATE TABLE apps (id TEXT PRIMARY KEY);
    CREATE TABLE agents (id TEXT PRIMARY KEY);
    INSERT INTO files VALUES ('f1');
    INSERT INTO apps VALUES ('a1');
  `);
  const sql = createSql(db, () => true);
  const exists = (table: string, id: string) =>
    sql.get(`SELECT id FROM ${table} WHERE id = ?`, [id]) === undefined
      ? null
      : id;
  const registry = createObjectRegistry([
    {
      kinds: [
        {
          kind: "workflow",
          lives: "file",
          lifecycle: ["delete"],
          label: (q, id) => exists("files", id),
          erase(tx, id) {
            tx.sql.run("DELETE FROM files WHERE id = ?", [id]);
            return ok(undefined);
          },
        },
        {
          kind: "agent",
          lives: "file",
          lifecycle: ["delete"],
          label: (q, id) => exists("agents", id),
          erase(tx, id) {
            tx.sql.run("DELETE FROM agents WHERE id = ?", [id]);
            return ok(undefined);
          },
        },
        {
          kind: "app",
          lives: "ledger",
          lifecycle: ["delete"],
          label: (q, id) => exists("apps", id),
          erase(tx, id) {
            tx.sql.run("DELETE FROM apps WHERE id = ?", [id]);
            return ok(undefined);
          },
        },
      ],
    },
  ]);
  assert.ok(registry.ok);
  const tx = {
    sql,
    now: () => "2026-11-30T00:00:00.000Z",
    port: (key: unknown) =>
      key === afterCommit
        ? { push() {} }
        : createObjectGraphTx(tx, registry.value),
  } as unknown as Tx;
  const command = createObjectRemoveCommand(registry.value);
  const run = (
    ctx: AuthenticatedContext,
    kind: "workflow" | "app" | "agent",
    id: string,
  ) => command.handle(tx, ctx as RequestContext, { kind, id }, {});
  const addAgent = (id: string) =>
    sql.run("INSERT INTO agents VALUES (?)", [id]);
  return { run, exists, addAgent };
}

test("objects.remove는 object graph의 core 안 자격만 받고 그 밖의 자격과 file에 살지 않는 kind는 아무것도 지우지 않는다", () => {
  const { run, exists } = setup();
  const person = {
    ...OBJECT_GRAPH_CONTEXT,
    principal: "usr_1",
    actor: "user",
  } as AuthenticatedContext;
  const agent = {
    ...OBJECT_GRAPH_CONTEXT,
    principal: "agt_1",
    actor: "agent:agt_1",
  } as AuthenticatedContext;
  const otherMachine = {
    ...OBJECT_GRAPH_CONTEXT,
    principal: "machine:rewind",
  };
  for (const ctx of [person, agent, otherMachine]) {
    const refused = run(ctx, "workflow", "f1");
    assert.ok(!refused.ok);
    assert.equal(refused.error.code, "forbidden");
  }
  const ledgerKind = run(OBJECT_GRAPH_CONTEXT, "app", "a1");
  assert.ok(!ledgerKind.ok);
  assert.equal(ledgerKind.error.code, "invalid_input");
  assert.equal(exists("files", "f1"), "f1");

  const removed = run(OBJECT_GRAPH_CONTEXT, "workflow", "f1");
  assert.ok(removed.ok);
  assert.deepEqual(removed.value.removed, [{ kind: "workflow", id: "f1" }]);
  assert.equal(exists("files", "f1"), null);
  assert.equal(exists("apps", "a1"), "a1");
});

// lophn(workspace마다 하나)과 내장 coding agent는 사람의 agent.delete도 막는다. 이 길이 그 막음을 우회하면 정의 file이 지워진다.
test("objects.remove는 lophn과 내장 coding agent의 정의를 지우지 않고 사람이 만든 agent는 지운다", () => {
  const { run, exists, addAgent } = setup();
  const protectedIds = [
    "lophn_home",
    "lophn_app_01hzzzzzzzzzzzzzzzzzzzzzza",
    CODING_BUILTINS[0]!.id,
  ];
  for (const id of protectedIds) addAgent(id);
  addAgent("agt_01hzzzzzzzzzzzzzzzzzzzzzzc");
  for (const id of protectedIds) {
    const refused = run(OBJECT_GRAPH_CONTEXT, "agent", id);
    assert.ok(!refused.ok, id);
    assert.equal(refused.error.code, "forbidden");
    assert.equal(exists("agents", id), id);
  }
  const removed = run(
    OBJECT_GRAPH_CONTEXT,
    "agent",
    "agt_01hzzzzzzzzzzzzzzzzzzzzzzc",
  );
  assert.ok(removed.ok);
  assert.equal(exists("agents", "agt_01hzzzzzzzzzzzzzzzzzzzzzzc"), null);
});
