import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test } from "node:test";
import { ok } from "../../../base/mod.ts";
import {
  type SessionInfo,
  sessionInfoSchema,
} from "../../../protocol/lophn-agent/session-lifecycle.ts";
import type { RequestContext, Sql, Tx } from "../../../protocol/server/mod.ts";
import { turnSchemaSteps } from "../run-loop/schema.ts";
import type { EndDeps } from "../workspaces/ports.ts";
import { UNWIRED_END_DEPS } from "../workspaces/unwired.ts";
import { createConversationCommands } from "./commands.ts";
import { HARNESS_LAUNCH_SCHEMA_STEP } from "./harness-launch-schema.ts";
import { createSessionLifecycle } from "./lifecycle.ts";
import { REMOTE_ORIGIN_SCHEMA_STEP } from "./remote-origin-schema.ts";
import { conversationTestSteps } from "./test-steps.ts";

const prj = (suffix: string) => `prj_${"0".repeat(24)}${suffix}`;
const app = (suffix: string) => `app_${"0".repeat(24)}${suffix}`;
const OPEN = prj("o1");
const ME = app("m1");
// 터미널 탭이 쥔 coding 대화의 기록.
const OPEN_RECORD = `ses_${"0".repeat(24)}e1`;

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE sessions (id TEXT, agent TEXT, project TEXT, app TEXT, workspace_kind TEXT, workspace_id TEXT, title TEXT, lifecycle TEXT, forked_from_session TEXT, forked_from_through_seq TEXT, model_selection TEXT, compaction_through_seq TEXT, compaction_summary_call TEXT, skip INTEGER DEFAULT 0, permission_mode TEXT DEFAULT 'workspace', harness TEXT, in_tab INTEGER DEFAULT 0, called_from_kind TEXT, called_from_id TEXT, spawned_by TEXT, opened_by_app TEXT, opened_by_machine TEXT, runs_on TEXT, workflow_origin TEXT, opener TEXT, worktree_id TEXT, credentials TEXT, harness_account TEXT, dispatch_held INTEGER DEFAULT 0, created_seq TEXT, state_seq TEXT);" +
      "CREATE TABLE turns (id TEXT, session TEXT, state TEXT, state_seq TEXT, started_at TEXT, finished_at TEXT);",
  );
  db.exec(HARNESS_LAUNCH_SCHEMA_STEP.sql);
  db.exec(REMOTE_ORIGIN_SCHEMA_STEP.sql);
  const emitted: { name: string; info: SessionInfo }[] = [];
  const interrupted: string[] = [];
  const lifecycle = createSessionLifecycle({
    sql: {
      get: (query, params = []) =>
        db.prepare(query).get(...(params as SQLInputValue[])) as never,
      all: (query, params = []) =>
        db.prepare(query).all(...(params as SQLInputValue[])) as never,
    },
    agent: () => ({ handle: "x", name: "x", runtime: "lophn" }),
    harnessId: (runtime) => runtime,
    waits: () => ({ approval: false, question: false }),
    activities: {
      // 탭이 쥔 대화는 탭이 보고한 활동을 읽는다.
      get: (session) =>
        session === OPEN_RECORD
          ? {
              known: true,
              turn: { phase: "running" },
              waiting_for: null,
              work: [],
            }
          : null,
    },
    folders: () => ({ cwd: null, folders: [] }),
    harnessSession: (session) => (session === OPEN_RECORD ? "cli-1" : null),
    emit: (name, info) => emitted.push({ name, info }),
    anySubscriber: () => true,
    publishLophn: () => {},
    interruptTerminal: async (tab) => {
      interrupted.push(tab);
      return ok(undefined);
    },
    stopTurn: async () => ok(undefined),
    recordAppStop: async () => {},
  });
  for (const [id, project] of [[OPEN_RECORD, OPEN]]) {
    db.prepare(
      `insert into sessions
        (id, agent, project, workspace_kind, workspace_id, lifecycle, skip, harness, in_tab, created_seq, state_seq)
       values (?, 'agt_00000000000000000000000001', ?, 'project', ?, 'open', 0, 'claude-code', 1, ?, ?)`,
    ).run(id!, project!, project!, id === OPEN_RECORD ? "1" : "2", "1");
  }
  const report = (project: string, ref: string, session: string | null) => ({
    terminal_ref: ref,
    session,
    project: project as never,
    harness: "claude",
    state: "running" as const,
    harness_session: null,
    title: null,
    cwd: null,
    shell_pid: 123,
    view: "tui" as const,
    handoff: null,
    foreground: true,
  });
  lifecycle.reportTerminals([
    report(OPEN, "t-open", OPEN_RECORD),
    // harness가 session id를 알리기 전의 탭은 대화가 아니라 목록에 없다.
    report(OPEN, "t-unknown", null),
  ]);
  return { db, lifecycle, emitted, interrupted };
}

// 터미널 탭에서 쓰는 coding 대화도 기록 하나로 나오고 탭은 `terminal`이 말한다. 없는 session 멈추기는 not_found다.
test("coding 대화는 기록 하나로 나오고 탭은 terminal이며, 없는 session 멈추기는 not_found다", async () => {
  const { lifecycle, emitted, interrupted } = setup();
  const listed = lifecycle.list({});
  assert.deepStrictEqual(
    listed.map((one) => one.session),
    [OPEN_RECORD],
  );
  const open = listed[0]!;
  assert.equal(open.kind, "coding");
  assert.equal(open.harness_session, "cli-1");
  assert.deepStrictEqual(open.terminal, { tab: "t-open", shell_pid: 123 });
  assert.equal(open.state, "running");
  assert.ok(emitted.some((one) => one.info.session === OPEN_RECORD));
  const refused = await lifecycle.stop(ME, `ses_${"0".repeat(24)}e9`);
  assert.ok(!refused.ok);
  assert.equal(refused.error.code, "not_found");
  assert.deepStrictEqual(interrupted, []);
  const allowed = await lifecycle.stop(ME, OPEN_RECORD);
  assert.ok(allowed.ok);
  assert.deepStrictEqual(interrupted, ["t-open"]);
  // 탭이 대화를 놓으면 기록은 남고 terminal만 null이다.
  lifecycle.reportTerminals([]);
  assert.equal(lifecycle.find(OPEN_RECORD)?.terminal, null);
});

// sessions.workflow_origin이 있으면 SessionInfo.workflow에 그대로 투영하고, 일반 session과 탭의 대화는 null이다.
test("SessionInfo.workflow는 workflow_origin을 투영하고 일반 session은 null이다", () => {
  const { db, lifecycle, emitted } = setup();
  const wfProject = prj("a1");
  const sesWf = `ses_${"0".repeat(24)}w1`;
  const sesPlain = `ses_${"0".repeat(24)}p1`;
  const sesGui = `ses_${"0".repeat(24)}g1`;
  const sesBad = `ses_${"0".repeat(24)}b1`;
  const wfi = `wfi_${"0".repeat(24)}01`;
  const origin = {
    project: wfProject,
    workflow: "release-check",
    instance: wfi,
    step: "review",
  };
  const insert = db.prepare(
    `insert into sessions
      (id, agent, project, app, workspace_kind, workspace_id, title, lifecycle, skip, harness, in_tab, runs_on, workflow_origin, created_seq, state_seq)
     values (?, 'agt_00000000000000000000000001', ?, null, 'project', ?, ?, 'open', 0, null, ?, null, ?, ?, ?)`,
  );
  insert.run(
    sesWf,
    wfProject,
    wfProject,
    "wf",
    0,
    JSON.stringify(origin),
    "1",
    "1",
  );
  insert.run(sesPlain, wfProject, wfProject, "plain", 0, null, "2", "2");
  insert.run(
    sesGui,
    wfProject,
    wfProject,
    "gui",
    1,
    JSON.stringify(origin),
    "3",
    "3",
  );
  insert.run(sesBad, wfProject, wfProject, "bad", 0, "{not-json", "4", "4");

  const byId = new Map(lifecycle.list({}).map((one) => [one.session, one]));
  assert.equal(byId.has(sesGui), true);
  assert.deepStrictEqual(byId.get(sesWf)?.workflow, origin);
  assert.equal(byId.get(sesPlain)?.workflow, null);
  assert.equal(byId.get(sesBad)?.workflow, null);
  assert.equal(byId.get(OPEN_RECORD)?.workflow, null);
  for (const id of [sesWf, sesPlain, sesBad]) {
    assert.equal(sessionInfoSchema.safeParse(byId.get(id)).success, true);
  }

  emitted.length = 0;
  lifecycle.onAgentEvent({
    type: "SessionStarted",
    session: sesWf,
  } as never);
  assert.equal(emitted.length, 1);
  assert.deepStrictEqual(emitted[0]?.info.workflow, origin);
});

// 다른 기기가 방금 시작한 turn이 도는 중에는 확인(`stop_turn: true`) 없는 보관이 conflict(turn_running)로 거절되고 turn이 멈추지 않는다.
test("도는 turn이 있는 session은 stop_turn 없이 archive하면 conflict(turn_running)이고, stop_turn: true로만 멈추고 archive한다", () => {
  const db = new DatabaseSync(":memory:");
  for (const step of [...conversationTestSteps, ...turnSchemaSteps]) {
    db.exec(step.sql);
  }
  const hash = "a".repeat(64);
  db.exec(`
    insert into sessions (id, agent, lifecycle, created_seq, state_seq)
      values ('ses_running', 'lophn', 'open', 1, 1),
             ('ses_idle', 'lophn', 'open', 2, 2);
    insert into messages (id, session, from_kind, delivery, body, created_seq, created_at, state_seq)
      values ('msg_1', 'ses_running', 'human', 'next_turn', '${hash}', 1, '2026-11-19T00:00:00.000Z', 1),
             ('msg_2', 'ses_idle', 'human', 'next_turn', '${hash}', 2, '2026-11-19T00:00:00.000Z', 2);
    insert into turns (id, session, input_message, state, basis, started_at, limits, mode, finished_at, outcome_kind, outcome_reason, result, state_seq)
      values ('trn_1', 'ses_running', 'msg_1', 'running', '${hash}', '2026-11-19T00:00:00.000Z', '{}', 'attended', null, null, null, null, 1),
             ('trn_2', 'ses_idle', 'msg_2', 'finished', '${hash}', '2026-11-19T00:00:00.000Z', '{}', 'attended', '2026-11-19T00:00:01.000Z', 'completed', 'done', '{}', 2);
  `);
  const sql: Sql = {
    run: (query, params = []) => db.prepare(query).run(...params),
    get: (query, params = []) => db.prepare(query).get(...params) as never,
    all: (query, params = []) => db.prepare(query).all(...params) as never,
  };
  const interrupted: string[] = [];
  const ended: string[] = [];
  const end: EndDeps = {
    ...UNWIRED_END_DEPS,
    interruptRunningTurns: (_tx, session) => {
      interrupted.push(session);
      return ok(undefined);
    },
    publish: (_tx, event) => ended.push(event.type),
  };
  const commands = createConversationCommands({ end } as never);
  const tx = {
    sql,
    now: () => "2026-11-19T00:00:01.000Z",
    port: () => ({ archive: () => ok(undefined) }),
  } as unknown as Tx;
  const user = { actor: "user" } as RequestContext;

  // 도는 turn이 있으면 확인 없이 보관할 수 없다.
  const refused = commands.archive.handle(
    tx,
    user,
    { session: "ses_running" },
    { state_seq: "1" },
  );
  assert.ok(!refused.ok);
  assert.equal(refused.error.code, "conflict");
  assert.deepStrictEqual(refused.error.details, { reason: "turn_running" });
  assert.equal(
    sql.get("select lifecycle from sessions where id = ?", ["ses_running"])?.[
      "lifecycle"
    ],
    "open",
  );
  assert.deepStrictEqual(interrupted, []);
  assert.deepStrictEqual(ended, []);

  // stop_turn: true로 확인하면 turn을 멈추고 보관한다.
  const confirmed = commands.archive.handle(
    tx,
    user,
    { session: "ses_running", stop_turn: true },
    { state_seq: "1" },
  );
  assert.ok(confirmed.ok);
  assert.equal(confirmed.value.archived, true);
  assert.equal(
    sql.get("select lifecycle from sessions where id = ?", ["ses_running"])?.[
      "lifecycle"
    ],
    "archived",
  );
  assert.deepStrictEqual(interrupted, ["ses_running"]);
  assert.deepStrictEqual(ended, ["SessionEnded"]);

  // 끝난 turn만 있는 session은 stop_turn 없이 바로 보관된다.
  const idle = commands.archive.handle(
    tx,
    user,
    { session: "ses_idle" },
    { state_seq: "2" },
  );
  assert.ok(idle.ok);
  assert.equal(
    sql.get("select lifecycle from sessions where id = ?", ["ses_idle"])?.[
      "lifecycle"
    ],
    "archived",
  );
});
