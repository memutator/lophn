import { DatabaseSync } from "node:sqlite";
import { ok, type Result } from "../../base/mod.ts";
import type { Sql } from "../../protocol/server/mod.ts";
import { type AgentSessions, createAgentSessions } from "./port.ts";
import {
  adoptRecord,
  appendHarnessId,
  applyCard,
  pinCardName,
  touchCard,
} from "./store.ts";

// 서비스 test용 port다: 메모리 sqlite 위에서 command 처리기와 같은 store 함수를 부른다. 표는 store 함수가 쓰는 칸만 가진다.
export function createMemoryAgentSessions(
  nowMs: () => number = () => 0,
): AgentSessions {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    create table sessions (
      id text primary key, agent text not null, project text, workspace_kind text, workspace_id text,
      lifecycle text not null default 'open', harness text, harness_gui integer not null default 0,
      worktree_id text, harness_account text, title text, name text, name_pinned integer not null default 0,
      cwd text, folder_ref text, last_at integer, spawned_by text, workflow_origin text,
      created_seq integer not null, state_seq integer not null);
    create table session_harness_ids (
      session text not null, seq integer not null, harness text not null, harness_id text not null,
      origin text not null, at integer not null, primary key (session, seq), unique (harness, harness_id));
    create table agent_calls (from_session text, receiver_session text);`);
  const sql: Sql = {
    run: (query, params) => db.prepare(query).run(...params),
    get: (query, params) => db.prepare(query).get(...params) as never,
    all: (query, params) => db.prepare(query).all(...params) as never,
  };
  let counter = 0;
  const done = <T>(value: T): Promise<Result<T>> => Promise.resolve(ok(value));
  return createAgentSessions({
    read: (fn) => ok(fn(sql)),
    command<T>(name: string, input: unknown): Promise<Result<T>> {
      const body = input as Record<string, never>;
      if (name === "AdoptHarnessSession") {
        return done(
          adoptRecord(sql, body as never, () => `ses_${(counter += 1)}`) as T,
        );
      }
      if (name === "LinkHarnessSession") {
        const linked = appendHarnessId(sql, {
          session: body["session"],
          harness_id: body["harness_id"],
          origin: body["origin"],
          at: nowMs(),
        });
        return Promise.resolve(linked as unknown as Result<T>);
      }
      if (name === "NoteHarnessSession") {
        const card = body["card"] as
          | {
              title: string | null;
              name: string | null;
              cwd: string;
              folder_ref: string;
            }
          | undefined;
        if (card === undefined) touchCard(sql, body["session"], body["at"]);
        else applyCard(sql, body["session"], { at: body["at"], ...card });
        return done({} as T);
      }
      pinCardName(sql, body["session"], body["name"]);
      return done({} as T);
    },
    async archive(_who, session) {
      sql.run("update sessions set lifecycle = 'archived' where id = ?", [
        session,
      ]);
      return ok(true);
    },
    nowMs,
  });
}
