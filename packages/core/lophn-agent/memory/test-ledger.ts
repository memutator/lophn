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
import { agentObjects } from "../agents/objects.ts";
import { MEMORY_DECLARATIONS } from "./objects.ts";
import { MEMORY_SCHEMA_STEP } from "./schema.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../../object-graph/schema.ts";

export const APP = "app_0aaaaaaaaaaaaaaaaaaaaaaaaa";
export const APP_B = "app_0bbbbbbbbbbbbbbbbbbbbbbbbb";
export const PRJ = "prj_0aaaaaaaaaaaaaaaaaaaaaaaaa";
export const AGT = "agt_0aaaaaaaaaaaaaaaaaaaaaaaaa";
export const AGT_B = "agt_0bbbbbbbbbbbbbbbbbbbbbbbbb";

// 실제 memory schema step 그대로인 표와, memory가 기대는 다른 표의 최소 모양이다. project·agent kind는 실제 선언(실제 `OBJECT_DECLARATIONS`에서 받은 것,
// `agentObjects`)이고 agent 조회만 가짜 표로 꽂는다. app kind는 지우기가 수십 표를 건드려 있는지와 보관됐는지만 묻는 가짜 선언이다
// (실제 `OBJECT_DECLARATIONS`에 app·project·agent가 다 있는지는 objects_test가 따로 본다).
export function setupLedger(declared: readonly ObjectDeclarations[]) {
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  db.exec("pragma foreign_keys = on");
  db.exec(`
    create table sessions (id text primary key, agent text not null, workspace_kind text, workspace_id text);
    create table turns (id text primary key, session text, input_message text, state text);
    create table tool_calls (id text primary key, turn text);
    create table messages (id text primary key, created_seq integer);
    create table apps (id text primary key, status text not null default 'active');
    create table projects (id text primary key, title text not null default 'p', status text not null default 'active');
    create table agents (id text primary key);
  `);
  db.exec(MEMORY_SCHEMA_STEP.sql);
  const sql = createSql(db, () => true);
  const fakeApp: ObjectDeclarations = {
    kinds: [
      {
        kind: "app",
        lives: "ledger",
        lifecycle: ["delete", "archive"],
        label: (q, id) =>
          q.get("select id from apps where id = ?", [id]) === undefined
            ? null
            : id,
        status: (q, id) =>
          q.get("select status from apps where id = ?", [id])?.["status"] ===
          "active"
            ? "active"
            : "archived",
        erase(tx: Tx, id: string) {
          tx.sql.run("delete from apps where id = ?", [id]);
          return ok(undefined);
        },
      },
    ],
  };
  // project kind는 실제 선언 목록의 것을 쓴다: 목록에 빠지면 이 시험이 실패한다.
  const projectDeclarations = declared.find((one) =>
    one.kinds?.some((kind) => kind.kind === "project"),
  );
  if (projectDeclarations === undefined) {
    throw new Error("project kind is not declared in the declared list");
  }
  const agents = agentObjects({
    directory: (q) =>
      ({
        agents: () => [],
        agent: (id: string) =>
          q.get("select id from agents where id = ?", [id]) === undefined
            ? null
            : { name: id },
      }) as never,
  });
  const registry = createObjectRegistry([
    fakeApp,
    projectDeclarations,
    agents,
    MEMORY_DECLARATIONS,
  ]);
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
  workspace: { kind: "project" | "app"; id: string } | null = null,
): { session: string; turn: string; tool_call: string; message: string } {
  const session = `ses_${String(label).padStart(26, "0")}`;
  const turn = `trn_${label}`;
  const message = `msg_${label}`;
  db.prepare("insert into sessions values (?, ?, ?, ?)").run(
    session,
    agent,
    workspace?.kind ?? null,
    workspace?.id ?? null,
  );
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
