import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test } from "node:test";
import { ok } from "../../../base/mod.ts";
import {
  LOPHN_EVENTS,
  type LophnEventName,
  lophnEventScope,
} from "../../../protocol/events/lophn.ts";
import { HARNESS_LAUNCH_SCHEMA_STEP } from "./harness-launch-schema.ts";
import { createSessionLifecycle } from "./lifecycle.ts";
import { REMOTE_ORIGIN_SCHEMA_STEP } from "./remote-origin-schema.ts";

const id = (prefix: string, suffix: string) =>
  `${prefix}_${"0".repeat(24)}${suffix}`;
const PROJECT = id("prj", "a1");

// session이 낸 대화 event(turn, 받은 메시지, tool call, 권한 물음)는 schema에 맞고 본문·인자 문자열을 싣지 않으며 workspace를 scope로 낸다.
test("session에서 난 대화 event는 schema에 맞고 본문을 싣지 않으며 workspace를 scope로 낸다", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE sessions (id TEXT, agent TEXT, project TEXT, app TEXT, workspace_kind TEXT, workspace_id TEXT, title TEXT, lifecycle TEXT, forked_from_session TEXT, forked_from_through_seq TEXT, model_selection TEXT, compaction_through_seq TEXT, compaction_summary_call TEXT, skip INTEGER DEFAULT 0, permission_mode TEXT DEFAULT 'workspace', harness TEXT, in_tab INTEGER DEFAULT 0, called_from_kind TEXT, called_from_id TEXT, spawned_by TEXT, opened_by_app TEXT, opened_by_machine TEXT, runs_on TEXT, workflow_origin TEXT, opener TEXT, worktree_id TEXT, credentials TEXT, harness_account TEXT, dispatch_held INTEGER DEFAULT 0, created_seq TEXT, state_seq TEXT);" +
      "CREATE TABLE turns (id TEXT, session TEXT, state TEXT, state_seq TEXT, started_at TEXT, finished_at TEXT);",
  );
  db.exec(HARNESS_LAUNCH_SCHEMA_STEP.sql);
  db.exec(REMOTE_ORIGIN_SCHEMA_STEP.sql);
  const open = id("ses", "a1");
  db.prepare(
    "insert into sessions (id, agent, project, workspace_kind, workspace_id, lifecycle, created_seq, state_seq) values (?1, 'agt_00000000000000000000000001', ?2, 'project', ?2, 'open', '1', '1')",
  ).run(open, PROJECT);
  const published: { event: LophnEventName; payload: unknown }[] = [];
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
    activities: { get: () => null },
    folders: () => ({ cwd: null, folders: [] }),
    harnessSession: () => null,
    emit: () => {},
    anySubscriber: () => true,
    publishLophn: (event, payload) => published.push({ event, payload }),
    interruptTerminal: async () => ok(undefined),
    stopTurn: async () => ok(undefined),
    recordAppStop: async () => {},
  });

  const turn = id("trn", "01");
  const call = id("tcl", "01");
  const at = "2026-11-29T00:00:00.000Z";
  const send = (type: string, payload: unknown) =>
    lifecycle.onAgentEvent({ session: open, type, at, payload } as never);
  send("TurnStarted", { turn, input_message: id("msg", "01") });
  send("MessageReceived", {
    message: id("msg", "01"),
    body: [{ type: "text", text: "secret body" }],
    from: { kind: "human" },
    call: null,
    reply_to: null,
    steer: false,
  });
  send("ToolCallStarted", {
    turn,
    tool_call: call,
    tool: "shell",
    display: { category: "execute", title: "rm -rf secret" },
  });
  send("TurnRequestOpened", {
    request: {
      id: id("apr", "01"),
      session: open,
      turn,
      tool_call: call,
      subject: {
        kind: "harness",
        harness: "claude",
        tool: null,
        summary: null,
      },
      always_patterns: [],
      allowed_choices: ["once"],
      reason: null,
      outside_rewind: false,
      to_parent: false,
      created_at: at,
    },
  });

  assert.equal(published.length, 4);
  for (const { event, payload } of published) {
    assert.deepStrictEqual(lophnEventScope(event, payload), {
      kind: "project",
      id: PROJECT,
    });
    assert.equal(LOPHN_EVENTS[event].payload.safeParse(payload).success, true);
    assert.equal(JSON.stringify(payload).includes("secret"), false);
  }
});
