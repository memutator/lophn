import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { RequestContext, Sql, Tx } from "../../../protocol/server/mod.ts";
import { currentHarnessId } from "../../agent-sessions/mod.ts";
import { createConversationCommands } from "./commands.ts";
import { createHarnessCommands, harnessOf } from "./harness.ts";
import { loadSession } from "./model.ts";
import { createConversationReads } from "./reads.ts";
import { conversationHarnessTestSteps } from "./test-steps.ts";

// host route는 runtime이 harness인 session만 고친다. 아니면 session 행이 그대로여야 한다.
test("harness host link cannot change a session whose runtime is not a harness", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const step of conversationHarnessTestSteps) db.exec(step.sql);
    db.exec(`
      insert into sessions (id, agent, harness, lifecycle, created_seq, state_seq)
        values ('ses_plain', 'lophn', null, 'open', 1, 1),
               ('ses_codex', 'agt_x', 'codex', 'open', 2, 2);
    `);
    const sql: Sql = {
      run: (query, params) => db.prepare(query).run(...params),
      get: (query, params) => db.prepare(query).get(...params) as never,
      all: (query, params) => db.prepare(query).all(...params) as never,
    };
    const tx = { sql, now: () => new Date(0).toISOString() } as unknown as Tx;
    const machine = { actor: "machine" } as unknown as RequestContext;
    const { link } = createHarnessCommands({} as never);
    const call = (session: string, ctx: RequestContext = machine) =>
      link.handle(
        tx,
        ctx,
        { session, harness_id: "ext-1", origin: "created" } as never,
        {},
      );

    const plain = call("ses_plain");
    assert.ok(!plain.ok && plain.error.code === "forbidden");
    assert.equal(currentHarnessId(sql, "ses_plain"), null);

    const user = call("ses_codex", { actor: "user" } as RequestContext);
    assert.ok(!user.ok && user.error.code === "forbidden");

    assert.ok(call("ses_codex").ok);
    assert.equal(currentHarnessId(sql, "ses_codex"), "ext-1");

    // 열 때 정한 harness와 탭 여부는 바뀌지 않는다.
    assert.throws(
      () =>
        db.exec(
          "update sessions set harness = 'opencode' where id = 'ses_codex'",
        ),
      /immutable/,
    );
    assert.throws(
      () => db.exec("update sessions set in_tab = 1 where id = 'ses_codex'"),
      /immutable/,
    );
    // harness 없는 session은 GUI 탭 팀원이 될 수 없다.
    assert.throws(() =>
      db.exec(`insert into sessions (id, agent, harness, in_tab, lifecycle, created_seq, state_seq)
        values ('ses_bad', 'lophn', null, 1, 'open', 4, 4)`),
    );
    assert.ok(!harnessOf(loadSession({ sql }, "ses_plain")).ok);
  } finally {
    db.close();
  }
});

// 팀원 session 열기와 harness call 실패 처리는 core(machine)만 부른다. 사람이나 agent는 forbidden이다.
test("only core opens or fails a harness session; a person or an agent is forbidden", () => {
  const commands = createConversationCommands({} as never);
  const input = {
    id: "ses_00000000000000000000000001",
    harness: "omp",
    project: "prj_00000000000000000000000001",
    external_session_id: null,
  } as never;
  const fail = {
    session: "ses_00000000000000000000000001",
    call: "cal_00000000000000000000000001",
  } as never;
  for (const actor of ["user", "agent"]) {
    const ctx = { actor } as unknown as RequestContext;
    const opened = commands.memberOpen.handle({} as Tx, ctx, input, {});
    assert.ok(!opened.ok && opened.error.code === "forbidden", actor);
    const failed = commands.memberFail.handle({} as Tx, ctx, fail, {});
    assert.ok(!failed.ok && failed.error.code === "forbidden", actor);
  }
});

// core가 harness call을 실패로 닫는 길은 harness session(탭·background 모두)에만 닿고 일반 lophn session은 거절한다.
test("core fails a call back for any harness session and refuses non-harness sessions", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const step of conversationHarnessTestSteps) db.exec(step.sql);
    db.exec(`
      insert into sessions (id, agent, harness, in_tab, lifecycle, created_seq, state_seq)
        values ('ses_00000000000000000000000000', 'lophn', null, 0, 'open', 1, 1),
               ('ses_00000000000000000000000001', 'coding_claude', 'claude-code', 0, 'open', 2, 2),
               ('ses_00000000000000000000000002', 'coding_claude', 'claude-code', 1, 'open', 3, 3);
    `);
    const sql: Sql = {
      run: (query, params) => db.prepare(query).run(...params),
      get: (query, params) => db.prepare(query).get(...params) as never,
      all: (query, params) => db.prepare(query).all(...params) as never,
    };
    const failed: string[] = [];
    const commands = createConversationCommands({
      failCall: (_tx: Tx, session: string) => {
        failed.push(session);
        return { ok: true, value: true };
      },
    } as never);
    const machine = { actor: "machine" } as unknown as RequestContext;
    const call = "cal_00000000000000000000000001";
    const plain = commands.memberFail.handle(
      { sql } as unknown as Tx,
      machine,
      { session: "ses_00000000000000000000000000", call } as never,
      {},
    );
    assert.ok(!plain.ok && plain.error.code === "forbidden");
    const background = commands.memberFail.handle(
      { sql } as unknown as Tx,
      machine,
      { session: "ses_00000000000000000000000001", call } as never,
      {},
    );
    assert.ok(background.ok);
    const member = commands.memberFail.handle(
      { sql } as unknown as Tx,
      machine,
      { session: "ses_00000000000000000000000002", call } as never,
      {},
    );
    assert.ok(member.ok);
    assert.deepEqual(failed, [
      "ses_00000000000000000000000001",
      "ses_00000000000000000000000002",
    ]);
  } finally {
    db.close();
  }
});

// GUI 탭 팀원은 그 터미널 탭이 화면의 자리다. 사람의 session 목록에 한 번 더 서면 같은 coding agent가 둘로 보인다.
test("the person's session list keeps background sessions and accepted messages, and skips empty or in-tab sessions", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const step of conversationHarnessTestSteps) db.exec(step.sql);
    db.exec(`
      create table turns (session text, started_at text, finished_at text);
      insert into sessions (id, agent, harness, in_tab, lifecycle, created_seq, state_seq, opener)
        values ('ses_00000000000000000000000001', 'coding_claude', 'claude-code', 0, 'open', 1, 1, 'agent'),
               ('ses_00000000000000000000000002', 'coding_claude', 'claude-code', 1, 'open', 2, 2, 'person'),
               ('ses_00000000000000000000000003', 'coding_claude', 'claude-code', 0, 'open', 3, 3, 'person'),
               ('ses_00000000000000000000000004', 'coding_claude', 'claude-code', 0, 'open', 4, 4, 'person');
      insert into turns (session, started_at) values
        ('ses_00000000000000000000000002', '2026-12-10T00:00:00.000Z');
      insert into messages (id, session, from_kind, body, created_seq, created_at, state_seq)
        values ('msg_first', 'ses_00000000000000000000000004', 'human',
                '${"a".repeat(64)}', 5, '2026-12-10T00:01:00.000Z', 5);
    `);
    const sql: Sql = {
      run: (query, params) => db.prepare(query).run(...params),
      get: (query, params) => db.prepare(query).get(...params) as never,
      all: (query, params) => db.prepare(query).all(...params) as never,
    };
    const listed = createConversationReads().sessions.handle(
      { sql, as_of_seq: "2" } as never,
      { actor: "user", principal: "user" } as never,
      { agent: "coding_claude", workspace: null } as never,
    );
    assert.ok(listed.ok);
    assert.deepEqual(
      listed.value.sessions.map((one) => one.id),
      ["ses_00000000000000000000000001", "ses_00000000000000000000000004"],
    );
    assert.equal(
      listed.value.sessions[1]?.last_active_at,
      "2026-12-10T00:01:00.000Z",
    );
  } finally {
    db.close();
  }
});

// 한 CLI session은 기록 하나다. 그 id의 기록이 이미 있으면 둘째 행을 열지 않고 그 기록이다. 다른 checkout의 기록은 이 탭의 팀원이 되지 못한다.
test("open_member returns the existing record of a CLI session and refuses another worktree's", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const step of conversationHarnessTestSteps) db.exec(step.sql);
    const project = "prj_00000000000000000000000001";
    db.exec(`
      insert into sessions (id, agent, harness, in_tab, project, workspace_kind, workspace_id, lifecycle, created_seq, state_seq)
        values ('ses_00000000000000000000000001', 'coding_claude', 'claude-code', 1, '${project}', 'project', '${project}', 'open', 1, 1),
               ('ses_00000000000000000000000002', 'coding_claude', 'claude-code', 0, '${project}', 'project', '${project}', 'open', 2, 2);
      insert into session_harness_ids (session, seq, harness, harness_id, origin, at)
        values ('ses_00000000000000000000000001', 1, 'claude-code', 'cli-1', 'created', 0),
               ('ses_00000000000000000000000002', 1, 'claude-code', 'cli-bg', 'created', 0);
    `);
    const sql: Sql = {
      run: (query, params) => db.prepare(query).run(...params),
      get: (query, params) => db.prepare(query).get(...params) as never,
      all: (query, params) => db.prepare(query).all(...params) as never,
    };
    const { memberOpen } = createConversationCommands({} as never);
    const machine = { actor: "machine" } as unknown as RequestContext;
    const open = (cli: string, worktree?: string) =>
      memberOpen.handle(
        { sql } as unknown as Tx,
        machine,
        {
          id: "ses_00000000000000000000000009",
          harness: "claude-code",
          project,
          external_session_id: cli,
          ...(worktree === undefined ? {} : { worktree_id: worktree }),
        } as never,
        {},
      );
    const same = open("cli-1");
    assert.ok(same.ok && same.value.id === "ses_00000000000000000000000001");
    const moved = open("cli-1", "wkt_00000000000000000000000001");
    assert.ok(!moved.ok && moved.error.code === "conflict");
    const background = open("cli-bg");
    assert.ok(!background.ok && background.error.code === "conflict");
  } finally {
    db.close();
  }
});
