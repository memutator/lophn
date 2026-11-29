import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test } from "node:test";
import { ok } from "../../../base/mod.ts";
import {
  LOPHN_EVENTS,
  type LophnEventName,
  lophnEventScope,
} from "../../../protocol/events/lophn.ts";
import {
  type CallPolicy,
  mayReachWorkspace,
} from "../../../protocol/lophn-agent/call-policy.ts";
import { createSessionLifecycle } from "./lifecycle.ts";

const id = (prefix: string, suffix: string) =>
  `${prefix}_${"0".repeat(24)}${suffix}`;
const OPEN = id("prj", "a1");
const PRIVATE = id("prj", "p1");
const ME = id("app", "m1");

// private workspace의 session이 낸 대화 event(turn, 받은 메시지, tool call, 권한 물음)는 그 workspace에 닿지 못하는 앱의 보이는 범위에 들지 않는다.
test("private project의 session에서 난 대화 event는 그 project에 닿지 못하는 앱에게 안 보인다", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE sessions (id TEXT, agent TEXT, project TEXT, app TEXT, workspace_kind TEXT, workspace_id TEXT, title TEXT, lifecycle TEXT, forked_from_session TEXT, forked_from_through_seq TEXT, model_selection TEXT, compaction_through_seq TEXT, compaction_summary_call TEXT, skip INTEGER DEFAULT 0, permission_mode TEXT DEFAULT 'workspace', harness TEXT, harness_session TEXT, harness_gui INTEGER DEFAULT 0, called_from_kind TEXT, called_from_id TEXT, spawned_by TEXT, opened_by_app TEXT, opened_by_machine TEXT, runs_on TEXT, workflow_origin TEXT, opener TEXT, worktree_id TEXT, credentials TEXT, harness_account TEXT, created_seq TEXT, state_seq TEXT);" +
      "CREATE TABLE turns (id TEXT, session TEXT, state TEXT, state_seq TEXT, started_at TEXT, finished_at TEXT);",
  );
  const open = id("ses", "a1");
  const closed = id("ses", "p1");
  for (const [session, project] of [
    [open, OPEN],
    [closed, PRIVATE],
  ]) {
    db.prepare(
      "insert into sessions (id, agent, project, workspace_kind, workspace_id, lifecycle, created_seq, state_seq) values (?1, 'agt_00000000000000000000000001', ?2, 'project', ?2, 'open', '1', '1')",
    ).run(session, project);
  }
  const policy: CallPolicy = {
    private: [{ kind: "project", id: PRIVATE } as never],
    workspaces: [],
  };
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
    folders: () => ({ cwd: null, folders: [] }),
    projectFolders: () => [],
    policy: () => policy,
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
  const fire = (session: string) => {
    const send = (type: string, payload: unknown) =>
      lifecycle.onAgentEvent({ session, type, at, payload } as never);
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
        session,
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
  };
  fire(open);
  const fromOpen = published.splice(0);
  fire(closed);
  const fromPrivate = published.splice(0);

  assert.equal(fromOpen.length, 4);
  assert.equal(fromPrivate.length, 4);
  const sees = ({ event, payload }: (typeof published)[number]) =>
    mayReachWorkspace(
      policy,
      { kind: "app", id: ME } as never,
      lophnEventScope(event, payload),
    );
  assert.deepStrictEqual(fromOpen.map(sees), [true, true, true, true]);
  assert.deepStrictEqual(fromPrivate.map(sees), [false, false, false, false]);
  for (const { event, payload } of fromOpen) {
    assert.equal(LOPHN_EVENTS[event].payload.safeParse(payload).success, true);
    assert.equal(JSON.stringify(payload).includes("secret"), false);
  }
});
