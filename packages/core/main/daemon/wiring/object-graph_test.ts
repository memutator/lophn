import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { ok } from "../../../../base/mod.ts";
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

// `objects.remove`는 memory route가 지우는 object(workflow, artifact)를 지우는 길이라 권한 경계다: 사람이나 agent, 다른 machine 자격이 부르면
// 아무것도 지우지 않고, 자기 command가 있는 kind는 거기서 지우므로 여기서 지우지 않는다.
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
          lives: "ledger",
          lifecycle: ["delete"],
          viaObjectsRemove: true,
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

test("objects.remove는 object graph의 core 안 자격만 받고 그 밖의 자격과 자기 command가 있는 kind는 아무것도 지우지 않는다", () => {
  const { run, exists, addAgent } = setup();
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
  // 자기 command가 있는 kind는 거절한다. agent는 file에 살아도 `agent.delete`가 lophn·내장 coding agent를 막은 뒤 지운다.
  for (const [kind, table, id] of [
    ["app", "apps", "a1"],
    ["agent", "agents", "agt_1"],
  ] as const) {
    if (kind === "agent") addAgent(id);
    const refused = run(OBJECT_GRAPH_CONTEXT, kind, id);
    assert.ok(!refused.ok);
    assert.equal(refused.error.code, "invalid_input");
    assert.equal(exists(table, id), id);
  }
  assert.equal(exists("files", "f1"), "f1");

  const removed = run(OBJECT_GRAPH_CONTEXT, "workflow", "f1");
  assert.ok(removed.ok);
  assert.deepEqual(removed.value.removed, [{ kind: "workflow", id: "f1" }]);
  assert.equal(exists("files", "f1"), null);
  assert.equal(exists("apps", "a1"), "a1");
});
