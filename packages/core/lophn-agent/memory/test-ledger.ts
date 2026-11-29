import { DatabaseSync } from "node:sqlite";
import { ok } from "../../../base/mod.ts";
import type { Tx } from "../../../protocol/server/mod.ts";
import type { ObjectDeclarations } from "../../object-graph/declare.ts";
import { objectGraph, objectGraphRead } from "../../object-graph/ports.ts";
import { createObjectRegistry } from "../../object-graph/registry.ts";
import { createObjectGraphTx } from "../../object-graph/remove.ts";
import { createObjectGraphRead } from "../../object-graph/state.ts";
import { afterCommit } from "../../storage/ledger/mod.ts";
import { createSql } from "../../storage/ledger/sqlite.ts";
import { MEMORY_DECLARATIONS } from "./objects.ts";
import { MEMORY_SCHEMA_STEP } from "./schema.ts";

export const APP = "app_0aaaaaaaaaaaaaaaaaaaaaaaaa";
export const APP_B = "app_0bbbbbbbbbbbbbbbbbbbbbbbbb";
export const PRJ = "prj_0aaaaaaaaaaaaaaaaaaaaaaaaa";
export const AGT = "agt_0aaaaaaaaaaaaaaaaaaaaaaaaa";
export const AGT_B = "agt_0bbbbbbbbbbbbbbbbbbbbbbbbb";

// 실제 memory schema step 그대로인 표와, memory가 기대는 다른 표의 최소 모양이다. app·project·agent는 있는지와 보관됐는지만 묻는 가짜
// kind 하나씩이다(그 kind의 지우기 규칙은 이 module의 몫이 아니다).
export function setupLedger() {
  const db = new DatabaseSync(":memory:");
  db.exec("pragma foreign_keys = on");
  db.exec(`
    create table sessions (id text primary key, agent text not null);
    create table turns (id text primary key, session text, input_message text, state text);
    create table tool_calls (id text primary key, turn text);
    create table messages (id text primary key, created_seq integer);
    create table apps (id text primary key, status text not null default 'active');
    create table projects (id text primary key, status text not null default 'active');
    create table agents (id text primary key);
  `);
  db.exec(MEMORY_SCHEMA_STEP.sql);
  const sql = createSql(db, () => true);
  const fakeKind = (kind: "app" | "project" | "agent", table: string) => ({
    kind,
    lives: "ledger" as const,
    lifecycle: ["delete", "archive"] as const,
    label: (q: Pick<typeof sql, "get">, id: string) =>
      q.get(`select id from ${table} where id = ?`, [id]) === undefined
        ? null
        : id,
    status: (q: Pick<typeof sql, "get">, id: string) =>
      table === "agents" ||
      q.get(`select status from ${table} where id = ?`, [id])?.["status"] ===
        "active"
        ? ("active" as const)
        : ("archived" as const),
    erase(tx: Tx, id: string) {
      tx.sql.run(`delete from ${table} where id = ?`, [id]);
      return ok(undefined);
    },
  });
  const fakes: ObjectDeclarations = {
    kinds: [
      fakeKind("app", "apps"),
      fakeKind("project", "projects"),
      fakeKind("agent", "agents"),
    ],
  };
  const registry = createObjectRegistry([fakes, MEMORY_DECLARATIONS]);
  if (!registry.ok) throw new Error(registry.error.message);
  let counter = 0;
  const tx = {
    sql,
    now: () => "2026-01-01T00:00:00.000Z",
    newId: (prefix: string) =>
      `${prefix}_${String(++counter).padStart(26, "0")}`,
    port: (key: unknown) => {
      if (key === afterCommit) return { push: () => undefined };
      if (key === objectGraph) return createObjectGraphTx(tx, registry.value);
      if (key === objectGraphRead) {
        return createObjectGraphRead(sql, registry.value);
      }
      throw new Error("unexpected port");
    },
  } as unknown as Tx;
  const ctxOf = (actor: string) => ({
    principal: actor,
    actor,
    scope: { operations: [], targets: {} },
    conditions: {},
    credential_ref: actor,
  });
  return { db, sql, tx, registry: registry.value, ctxOf };
}

// 도는 turn 하나와 그 turn의 tool call이 있는 session이다. actor `agent:<session>`이 id 꼴을 요구해 session id를 꼴에 맞춘다.
export function seedSession(
  db: DatabaseSync,
  label: number,
  agent: string,
  seq = 1,
): { session: string; turn: string; tool_call: string; message: string } {
  const session = `ses_${String(label).padStart(26, "0")}`;
  const turn = `trn_${label}`;
  const message = `msg_${label}`;
  db.prepare("insert into sessions values (?, ?)").run(session, agent);
  db.prepare("insert into messages values (?, ?)").run(message, seq);
  db.prepare("insert into turns values (?, ?, ?, 'running')").run(
    turn,
    session,
    message,
  );
  const tool_call = `tcl_${label}`;
  db.prepare("insert into tool_calls values (?, ?)").run(tool_call, turn);
  return { session, turn, tool_call, message };
}
