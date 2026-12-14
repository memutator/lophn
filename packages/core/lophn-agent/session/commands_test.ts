import {
  SESSION_TURN_STATE_SCHEMA_STEP,
  TURN_FAILURE_SCHEMA_STEP,
} from "../run-loop/turn-failure-schema.ts";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { ok } from "../../../base/mod.ts";
import {
  MESSAGE_BODY_OWNER_KIND,
  type PermissionMode,
} from "../../../protocol/lophn-agent/mod.ts";
import type { RequestContext, Sql, Tx } from "../../../protocol/server/mod.ts";
import { objectGraph } from "../../object-graph/ports.ts";
import { createObjectRegistry } from "../../object-graph/registry.ts";
import { createObjectGraphTx } from "../../object-graph/remove.ts";
import { installRouterEnvironment } from "../../router/environment.ts";
import { ROUTER_OBJECTS } from "../../router/objects.ts";
import { appSenderSchemaSteps } from "../../router/app-sender-schema.ts";
import {
  createCallStore,
  remoteSenderCallsSchemaSteps,
  ROUTER_SCHEMA_STEPS,
  workflowCallSchemaSteps,
  AGENT_CALLS_WAIT_STEP,
} from "../../router/mod.ts";
import { LEDGER_SCHEMA_STEPS } from "../../storage/ledger/schema.ts";
import { MEMORY_DECLARATIONS } from "../memory/objects.ts";
import { MEMORY_SCHEMA_STEP } from "../memory/schema.ts";
import { CARRY_STEERING_STEP, turnSchemaSteps } from "../run-loop/schema.ts";
import { toolsSchemaSteps } from "../tools/model.ts";
import { usageSchemaSteps } from "../usage/model.ts";
import { startSession } from "../workspaces/lifecycle.ts";
import type { OpenDeps } from "../workspaces/ports.ts";
import {
  UNWIRED_END_DEPS,
  UNWIRED_WORKSPACE_DEPS,
} from "../workspaces/unwired.ts";
import { createConversationCommands } from "./commands.ts";
import { SESSION_OBJECTS } from "./objects.ts";
import { guiMemberSchemaSteps } from "./gui-member-schema.ts";
import { conversationSchemaSteps } from "./model.ts";
import {
  appMessagesSchemaSteps,
  sessionOpenerSchemaSteps,
} from "./opener-schema.ts";
import { sessionPermissionModeSchemaSteps } from "./permission-mode-schema.ts";
import {
  memberRunsOnSchemaSteps,
  remoteSenderMessagesSchemaSteps,
} from "./remote-sender-schema.ts";
import { revertSchemaSteps } from "./rewind/mod.ts";
import { conversationTestSteps } from "./test-steps.ts";
import { workflowOriginSchemaSteps } from "./workflow-origin-schema.ts";
import {
  providerCodexModelVersionSchemaSteps,
  providerMultiCredentialsSchemaSteps,
  providerReportedModelLimitsSchemaSteps,
  providerSchemaSteps,
} from "../providers/schema.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../../object-graph/schema.ts";

const FULL_AGENT = "agt_00000000000000000000000001" as const;
const PLAIN_AGENT = "agt_00000000000000000000000002" as const;
const READONLY_AGENT = "agt_00000000000000000000000003" as const;

function setupDb(steps = conversationTestSteps) {
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  for (const step of steps) {
    db.exec(step.sql);
  }
  const sql: Sql = {
    run: (query, params = []) => db.prepare(query).run(...params),
    get: (query, params = []) => db.prepare(query).get(...params) as never,
    all: (query, params = []) => db.prepare(query).all(...params) as never,
  };
  let seq = 0;
  const tx = {
    sql,
    now: () => "2026-11-25T00:00:00.000Z",
    newId: (prefix: string) => `${prefix}_${String(++seq).padStart(26, "0")}`,
    registerBlobRef: () => ok(undefined),
  } as unknown as Tx;
  return { db, sql, tx };
}

function makeOpenDeps(defaultMode: PermissionMode = "workspace"): OpenDeps {
  return {
    graph: { state: () => "missing" },
    projects: { project: () => null, projectByName: () => null },
    apps: {
      app: () => null,
      appByName: () =>
        ({
          ok: false,
          error: { code: "not_found", message: "no app" },
        }) as never,
    },
    agents: {
      agent: (id) => {
        if (id === FULL_AGENT) {
          return {
            id,
            handle: "fuller",
            name: "Fuller",
            workspace: null,
            permissionMode: "full",
            runtime: "lophn",
            defined: true,
            deployedSkills: [],
            browserProfile: null,
          };
        }
        if (id === READONLY_AGENT) {
          return {
            id,
            handle: "reader",
            name: "Reader",
            workspace: null,
            permissionMode: "read_only",
            runtime: "lophn",
            defined: true,
            deployedSkills: [],
            browserProfile: null,
          };
        }
        if (id === PLAIN_AGENT) {
          return {
            id,
            handle: "plain",
            name: "Plain",
            workspace: null,
            runtime: "lophn",
            defined: true,
            deployedSkills: [],
            browserProfile: null,
          };
        }
        return null;
      },
      agents: () => [],
      cardOf: () => null,
    },
    names: UNWIRED_WORKSPACE_DEPS.names,
    defaultMode: () => defaultMode,
    publish: () => {},
  };
}

// 사람(로컬·원격 기기 모두)은 session 권한 단계를 자유롭게 바꾼다. agent는 forbidden이다.
test("sessions/change-mode는 로컬 user와 원격 device 모두에게 모든 단계 선택을 허용한다", () => {
  const { sql, tx } = setupDb();
  const openDeps = makeOpenDeps("workspace");
  const started = startSession(tx, openDeps, {
    id: "ses_01hzzzzzzzzzzzzzzzzzzzzz01",
    agent: FULL_AGENT,
    workspace: null,
  });
  assert.ok(started.ok);
  assert.equal(started.value.permission_mode, "full");

  const commands = createConversationCommands({
    open: () => openDeps,
    end: UNWIRED_END_DEPS,
  } as never);
  const localUser = { actor: "user", principal: "user" } as RequestContext;
  const phone = {
    actor: "user",
    principal: "device:dev_01hzzzzzzzzzzzzzzzzzzzzz01",
  } as RequestContext;
  const agent = {
    actor: `agent:${started.value.id}`,
    principal: `agent:${started.value.id}`,
  } as RequestContext;

  let stateSeq = started.value.state_seq;

  // 원격 기기가 full -> workspace -> ask -> read_only로 내릴 수 있다.
  for (const mode of ["workspace", "ask", "read_only"] as const) {
    const res = commands.changeMode.handle(
      tx,
      phone,
      { session: started.value.id, mode },
      { state_seq: stateSeq },
    );
    assert.ok(res.ok, `downgrade to ${mode}`);
    assert.equal(res.value.permission_mode, mode);
    stateSeq = res.value.state_seq;
  }

  // 원격 기기가 같은 단계를 요청하면 멱등 ok다.
  const sameReadOnly = commands.changeMode.handle(
    tx,
    phone,
    { session: started.value.id, mode: "read_only" },
    { state_seq: stateSeq },
  );
  assert.ok(sameReadOnly.ok);
  assert.equal(sameReadOnly.value.permission_mode, "read_only");

  // 원격 기기도 read_only -> ask -> workspace -> full로 단계를 올릴 수 있다.
  for (const mode of ["ask", "workspace", "full"] as const) {
    const raised = commands.changeMode.handle(
      tx,
      phone,
      { session: started.value.id, mode },
      { state_seq: stateSeq },
    );
    assert.ok(raised.ok, `upgrade to ${mode}`);
    assert.equal(raised.value.permission_mode, mode);
    stateSeq = raised.value.state_seq;
  }

  // 로컬 user도 자유롭게 바꾸고 같은 단계 요청은 멱등 ok다.
  const localSame = commands.changeMode.handle(
    tx,
    localUser,
    { session: started.value.id, mode: "full" },
    { state_seq: stateSeq },
  );
  assert.ok(localSame.ok);
  assert.equal(localSame.value.permission_mode, "full");

  // agent는 권한 단계를 바꾸지 못한다(forbidden).
  const byAgent = commands.changeMode.handle(
    tx,
    agent,
    { session: started.value.id, mode: "read_only" },
    { state_seq: stateSeq },
  );
  assert.ok(!byAgent.ok);
  assert.equal(byAgent.error.code, "forbidden");

  assert.equal(
    sql.get("select permission_mode from sessions where id = ?", [
      started.value.id,
    ])?.["permission_mode"],
    "full",
  );
});

// startSession의 mode 결정·팀 자식 상한(minPermissionMode)·비허락 mail 상한·fork 초기화를 확인한다.
test("startSession은 defaultMode·팀 자식 parentMode 상한·비허락 mail 상한을 지키고 fork는 출처 단계를 잇지 않는다", () => {
  const { db, sql, tx } = setupDb([
    ...conversationTestSteps,
    ...revertSchemaSteps,
  ]);
  void db;
  const openDeps = makeOpenDeps("ask");

  // 정의에 permission_mode가 없으면 defaultMode('ask')를 쓴다.
  const plain = startSession(tx, openDeps, {
    id: "ses_plain",
    agent: PLAIN_AGENT,
    workspace: null,
  });
  assert.ok(plain.ok);
  assert.equal(plain.value.permission_mode, "ask");

  // 명시적 permissionMode override(workflow participant 등)가 agent 정의보다 우선한다.
  const override = startSession(tx, openDeps, {
    id: "ses_override",
    agent: FULL_AGENT,
    workspace: null,
    permissionMode: "read_only",
  });
  assert.ok(override.ok);
  assert.equal(override.value.permission_mode, "read_only");

  // 팀 자식 session(spawnedBy)은 parentMode를 넘지 못한다.
  const childClamped = startSession(tx, openDeps, {
    id: "ses_child_clamped",
    agent: FULL_AGENT,
    workspace: null,
    spawnedBy: "ses_plain",
    parentMode: "ask",
  });
  assert.ok(childClamped.ok);
  assert.equal(childClamped.value.permission_mode, "ask");

  const childLower = startSession(tx, openDeps, {
    id: "ses_child_lower",
    agent: READONLY_AGENT,
    workspace: null,
    spawnedBy: "ses_override",
    parentMode: "full",
  });
  assert.ok(childLower.ok);
  assert.equal(childLower.value.permission_mode, "read_only");

  // 허락 없는 원격 mail(skipAllowed: false)은 최대 workspace다.
  const untrustedMail = startSession(tx, openDeps, {
    id: "ses_mail_clamped",
    agent: FULL_AGENT,
    workspace: null,
    skipAllowed: false,
  });
  assert.ok(untrustedMail.ok);
  assert.equal(untrustedMail.value.permission_mode, "workspace");

  // fork는 출처 session을 full로 올려 두었어도 agent 정의/defaultMode로 새로 시작한다.
  sql.run("update sessions set permission_mode = 'full' where id = ?", [
    "ses_plain",
  ]);
  sql.run(
    `insert into messages (id, session, from_kind, delivery, body, created_seq, created_at, state_seq)
     values ('msg_1', 'ses_plain', 'human', 'next_turn', ?, 1, '2026-11-25T00:00:00.000Z', 1)`,
    ["a".repeat(64)],
  );
  sql.run(
    "create table if not exists blob_refs (owner_kind text, owner_key text, field text, hash text, size_bytes integer, registered_seq integer)",
    [],
  );
  const commands = createConversationCommands({
    open: () => openDeps,
    end: UNWIRED_END_DEPS,
  } as never);
  const forked = commands.fork.handle(
    tx,
    { actor: "user", principal: "user" } as RequestContext,
    {
      id: "ses_01hzzzzzzzzzzzzzzzzzzzzz99",
      source: "ses_plain" as never,
      through_seq: "1",
    },
    {},
  );
  assert.ok(forked.ok, JSON.stringify(forked));
  assert.equal(
    sql.get("select permission_mode from sessions where id = ?", [
      "ses_01hzzzzzzzzzzzzzzzzzzzzz99",
    ])?.["permission_mode"],
    "ask",
  );
});

// 운영 schema step이 skip=1을 full로, turns.mode='skip'(진행 중·종료 모두)을 'attended'로 옮기고 두 trigger를 복구한다.
test("sessionPermissionModeSchemaSteps는 sessions·turns를 옮기고 turns 불변·종료 trigger를 보존한다", () => {
  const preSteps = [
    ...conversationSchemaSteps,
    ...appMessagesSchemaSteps,
    ...sessionOpenerSchemaSteps,
    ...guiMemberSchemaSteps,
    ...remoteSenderMessagesSchemaSteps,
    ...memberRunsOnSchemaSteps,
    ...workflowOriginSchemaSteps,
    ...turnSchemaSteps,
    SESSION_TURN_STATE_SCHEMA_STEP,
    TURN_FAILURE_SCHEMA_STEP,
  ];
  const { db } = setupDb(preSteps);
  const hash = "b".repeat(64);
  db.exec(`
    insert into sessions (id, agent, lifecycle, skip, created_seq, state_seq)
      values ('ses_skip', 'lophn_home', 'open', 1, 1, 1),
             ('ses_norm', 'lophn_home', 'open', 0, 2, 2);
    insert into messages (id, session, from_kind, delivery, body, created_seq, created_at, state_seq)
      values ('msg_1', 'ses_skip', 'human', 'next_turn', '${hash}', 1, '2026-11-25T00:00:00.000Z', 1),
             ('msg_2', 'ses_skip', 'human', 'next_turn', '${hash}', 2, '2026-11-25T00:00:00.000Z', 2);
    insert into turns (id, session, input_message, state, basis, started_at, limits, mode, finished_at, outcome_kind, outcome_reason, result, state_seq)
      values ('trn_run', 'ses_skip', 'msg_1', 'running', '${hash}', '2026-11-25T00:00:00.000Z', '{}', 'skip', null, null, null, null, 1),
             ('trn_fin', 'ses_skip', 'msg_2', 'finished', '${hash}', '2026-11-25T00:00:00.000Z', '{}', 'skip', '2026-11-25T00:00:01.000Z', 'completed', 'done', '{}', 2);
  `);

  for (const step of sessionPermissionModeSchemaSteps) {
    db.exec(step.sql);
  }

  const sessions = db
    .prepare("select id, permission_mode from sessions order by id")
    .all();
  assert.deepStrictEqual(
    sessions.map((r) => [r["id"], r["permission_mode"]]),
    [
      ["ses_norm", "workspace"],
      ["ses_skip", "full"],
    ],
  );
  const turns = db.prepare("select id, mode from turns order by id").all();
  assert.deepStrictEqual(
    turns.map((r) => [r["id"], r["mode"]]),
    [
      ["trn_fin", "attended"],
      ["trn_run", "attended"],
    ],
  );

  // 두 trigger가 다시 살아 있어 mode 변경과 finished turn 수정을 막아야 한다.
  assert.throws(
    () => db.exec("update turns set mode = 'unattended' where id = 'trn_run'"),
    /fixed once started/,
  );
  assert.throws(
    () => db.exec("update turns set state = 'running' where id = 'trn_fin'"),
    /never reopened/,
  );
});

// 계정 참조가 모호하거나 agent가 계정을 바꾸면 대화가 의도하지 않은 계정으로 나갈 수 있다.
test("사람만 lophn session의 계정을 turn 사이에 바꾼다", () => {
  const { sql, tx } = setupDb([
    ...conversationTestSteps,
    ...turnSchemaSteps,
    TURN_FAILURE_SCHEMA_STEP,
    ...providerSchemaSteps,
    ...providerReportedModelLimitsSchemaSteps,
    ...providerMultiCredentialsSchemaSteps,
    ...providerCodexModelVersionSchemaSteps,
  ]);
  sql.run(
    "insert into providers values ('pvd_1', 'Anthropic', 'anthropic', '{}', 'https://api.anthropic.com', 'anthropic-messages', 1)",
    [],
  );
  const credential = (
    id: string,
    active: number,
    label: string,
    email: string,
  ) =>
    sql.run(
      `insert into provider_credentials (id, provider, active, kind, secret_name, label, revision, state, logged_in_at, account)
       values (?, 'pvd_1', ?, 'oauth', ?, ?, 1, 'available', ?, ?)`,
      [
        id,
        active,
        `provider.${id}`,
        label,
        `2026-01-0${id.slice(-1)}`,
        JSON.stringify({ email }),
      ],
    );
  credential("crd_a1", 1, "home", "me@example.com");
  credential("crd_b2", 0, "work", "me@work.example");
  credential("crd_b3", 0, "Work", "other@work.example");
  const openDeps = makeOpenDeps();

  const byEmail = startSession(tx, openDeps, {
    id: "ses_email",
    agent: PLAIN_AGENT,
    workspace: null,
    credential: "ME@WORK.EXAMPLE",
  });
  assert.ok(byEmail.ok);
  assert.deepStrictEqual(JSON.parse(byEmail.value.credentials ?? "null"), {
    pvd_1: { credential: "crd_b2", source: "explicit" },
  });
  const ambiguous = startSession(tx, openDeps, {
    id: "ses_amb",
    agent: PLAIN_AGENT,
    workspace: null,
    credential: "work",
  });
  assert.ok(!ambiguous.ok);
  assert.deepStrictEqual(
    [
      ambiguous.error.code,
      (ambiguous.error.details as { reason: string }).reason,
    ],
    ["invalid_input", "ambiguous"],
  );
  assert.equal(
    sql.get("select id from sessions where id = 'ses_amb'", []),
    undefined,
  );

  const commands = createConversationCommands({
    open: () => openDeps,
    end: () => UNWIRED_END_DEPS,
    catalog: () => [],
  } as never);
  const user = { actor: "user", principal: "user:local" } as RequestContext;
  const fresh = startSession(tx, openDeps, {
    id: "ses_fresh",
    agent: PLAIN_AGENT,
    workspace: null,
  });
  assert.ok(fresh.ok);
  const changed = commands.changeCredential.handle(
    tx,
    user,
    { session: "ses_fresh", credential: "crd_b3" } as never,
    { state_seq: fresh.value.state_seq } as never,
  );
  assert.ok(changed.ok);
  sql.run(
    `insert into messages (id, session, from_kind, body, created_seq, created_at, state_seq)
     values ('msg_1', 'ses_fresh', 'human', ?, 900, '2026-01-01', 900)`,
    ["0".repeat(64)],
  );
  sql.run(
    `insert into turns (id, session, input_message, state, basis, started_at, limits, mode, state_seq)
     values ('trn_account', 'ses_fresh', 'msg_1', 'running', '{}', '2026-01-01', '{}', 'attended', 901)`,
    [],
  );
  const target = { session: "ses_fresh", credential: "home" } as never;
  const compare = { state_seq: changed.value.state_seq } as never;
  const locked = commands.changeCredential.handle(tx, user, target, compare);
  assert.ok(!locked.ok);
  assert.equal(locked.error.code, "conflict");

  sql.run(
    "update turns set state = 'finished', finished_at = started_at, outcome_kind = 'completed', outcome_reason = 'answered', result = '{}' where id = 'trn_account'",
    [],
  );
  const forbidden = commands.changeCredential.handle(
    tx,
    { actor: "agent:ses_fresh" } as RequestContext,
    target,
    compare,
  );
  assert.ok(!forbidden.ok);
  assert.equal(forbidden.error.code, "forbidden");
  const switched = commands.changeCredential.handle(tx, user, target, compare);
  assert.ok(switched.ok);
  assert.deepEqual(switched.value.credentials, [
    { provider: "pvd_1", credential: "crd_a1", source: "explicit" },
  ]);
  assert.equal(
    sql.get("select id from messages where id = 'msg_1'", [])?.["id"],
    "msg_1",
  );
});

// session을 지우면 사람 앞에서 그 session의 기록이 모두 사라져야 하고, 같은 agent의 다른 session은 건드리지 않아야 한다. 지우는 순서는 FK와
// 삭제 trigger가 틀리면 실패로 잡고, 사람 자격의 `session.delete`와 core 안(app·agent 지우기)의 그래프 호출이 같은 순서를 탄다.
const GRAPH_STEPS = [
  // 사건 표, blob 참조 표, 지우는 창만 쓴다(나머지 공통 표는 이 test에 필요 없다).
  ...LEDGER_SCHEMA_STEPS.filter((step) =>
    ["common-tables", "erase-windows", "blob-refs"].includes(step.id),
  ),
  ...conversationTestSteps,
  ...turnSchemaSteps,
  TURN_FAILURE_SCHEMA_STEP,
  ...toolsSchemaSteps,
  ...usageSchemaSteps,
  ...revertSchemaSteps,
  ...ROUTER_SCHEMA_STEPS,
  ...appSenderSchemaSteps,
  ...remoteSenderCallsSchemaSteps,
  ...workflowCallSchemaSteps,
  AGENT_CALLS_WAIT_STEP,
  CARRY_STEERING_STEP,
];

function seedSession(sql: Sql, id: string) {
  const at = "2026-11-25T00:00:00.000Z";
  const hash = "a".repeat(64);
  const message = `msg_${id}`;
  const turn = `trn_${id}`;
  const modelCall = `mcl_${id}`;
  sql.run(
    `insert into messages (id, session, from_kind, body, created_seq, created_at, state_seq)
     values (?1, ?2, 'human', ?3, ?4, ?5, ?4)`,
    [message, id, hash, id === "ses_a" ? 901 : 902, at],
  );
  sql.run("insert into blob_refs values (?, ?, 'body', ?, 1, 1)", [
    MESSAGE_BODY_OWNER_KIND,
    message,
    hash,
  ]);
  sql.run(
    `insert into turns (id, session, input_message, state, basis, started_at, limits, mode, finished_at,
       outcome_kind, outcome_reason, result, state_seq)
     values (?, ?, ?, 'finished', '{}', ?, '{}', 'attended', ?, 'completed', 'done', '{}', 1)`,
    [turn, id, message, at, at],
  );
  sql.run(
    `insert into model_calls (id, turn, session, model_use, agent_hash, purpose, attempt_kind, attempt_order,
       provider, model_name, protocol, call_model, input, context_basis, state, state_seq, started_seq,
       started_at, usage, cost)
     values (?, ?, ?, 'judgment', ?, 'judgment', 'initial', 1, 'p', 'm', 'anthropic-messages', '{}', 'i', 'b',
       'started', 0, 0, ?, '{}', '{}')`,
    [modelCall, turn, id, hash, at],
  );
  // compact의 요약 호출은 turn이 아니라 session을 가리킨다.
  sql.run(
    `insert into model_calls (id, turn, session, model_use, agent_hash, purpose, attempt_kind, attempt_order,
       provider, model_name, protocol, call_model, input, context_basis, state, state_seq, started_seq,
       started_at, usage, cost)
     values (?, null, ?, 'organizing', null, 'conversation_compression', 'initial', 1, 'p', 'm',
       'anthropic-messages', '{}', 'i', 'b', 'started', 0, 0, ?, '{}', '{}')`,
    [`${modelCall}_compact`, id, at],
  );
  sql.run(
    `insert into tool_calls (id, turn, model_call, response_key, response_order, tool, definition_revision,
       effect, confirm, input, attempt, state, state_seq)
     values (?, ?, ?, 'k', 0, 't', 'r', 'read', 0, '{}', 0, 'requested', 0)`,
    [`tcl_${id}`, turn, modelCall],
  );
  sql.run("insert into checkpoints (message, session) values (?, ?)", [
    message,
    id,
  ]);
  sql.run(
    `insert into reverts (id, session, choice, checkpoint, boundary_seq, outcome, preview_hash, result_seq)
     values (?, ?, 'messages_only', ?, 1, 'applied', ?, 1)`,
    [`rvt_${id}`, id, message, hash],
  );
  sql.run(
    "insert into session_compact_requests (session, state) values (?, 'requested')",
    [id],
  );
  sql.run(
    `insert into agent_calls (call, from_app, "to", receiver_session, reply, state, created_at, state_at, result)
     values (?, 'app_1|slug', 'x', ?, 'result', 'done', ?, ?, 'answer')`,
    [`cal_${id}`, id, at, at],
  );
}

// 그 session의 기록 행 수. 표마다 한 칸이다.
function recordsOf(sql: Sql, id: string): Record<string, number> {
  const queries: Record<string, string> = {
    sessions: "sessions where id = ?1",
    messages: "messages where session = ?1",
    blob_refs: "blob_refs where owner_key = 'msg_' || ?1",
    turns: "turns where session = ?1",
    model_calls: "model_calls where session = ?1",
    tool_calls: "tool_calls where turn = 'trn_' || ?1",
    checkpoints: "checkpoints where session = ?1",
    reverts: "reverts where session = ?1",
    compact_requests: "session_compact_requests where session = ?1",
    agent_calls: "agent_calls where receiver_session = ?1",
  };
  return Object.fromEntries(
    Object.entries(queries).map(([name, from]) => [
      name,
      Number(sql.get(`select count(*) as n from ${from}`, [id])?.["n"]),
    ]),
  );
}

for (const by of ["사람의 session.delete", "그래프의 remove"] as const) {
  test(`session 하나를 지우면 그 session의 기록과 행만 사라진다: ${by}`, () => {
    const registry = createObjectRegistry([SESSION_OBJECTS, ROUTER_OBJECTS]);
    assert.ok(registry.ok);
    const { sql, tx } = setupDb(GRAPH_STEPS);
    (tx as unknown as { port: unknown }).port = (key: unknown) =>
      key === objectGraph
        ? createObjectGraphTx(tx, registry.value)
        : { push: () => {} };
    // 끝내기가 받은 열린 call을 닫는 Router는 세운 쪽이 끼운다. 열린 call이 없으니 비어 있는 store면 된다.
    installRouterEnvironment({
      deps: () =>
        ({
          directory: { find: () => null, membersUnder: () => [] },
          store: createCallStore(),
        }) as never,
      unattendedTurn: () => false,
    });
    const openDeps = makeOpenDeps();
    for (const id of ["ses_a", "ses_b"]) {
      assert.ok(
        startSession(tx, openDeps, { id, agent: PLAIN_AGENT, workspace: null })
          .ok,
      );
      seedSession(sql, id);
    }
    const untouched = recordsOf(sql, "ses_b");
    assert.ok(Object.values(recordsOf(sql, "ses_a")).every((n) => n > 0));

    const deleted =
      by === "그래프의 remove"
        ? tx.port(objectGraph).remove({ kind: "session", id: "ses_a" })
        : createConversationCommands({
            send: {} as never,
            open: () => openDeps,
            end: UNWIRED_END_DEPS,
            catalog: () => [],
          }).delete.handle(
            tx,
            { actor: "user", principal: "user:local" } as RequestContext,
            { session: "ses_a" } as never,
            {
              state_seq: String(
                sql.get(
                  "select state_seq from sessions where id = 'ses_a'",
                  [],
                )?.["state_seq"],
              ),
            } as never,
          );
    assert.ok(deleted.ok, JSON.stringify(deleted));
    assert.ok(Object.values(recordsOf(sql, "ses_a")).every((n) => n === 0));
    assert.deepStrictEqual(recordsOf(sql, "ses_b"), untouched);
  });
}

// 지우기 전용 준비다: 그래프(session과 router 선언, 필요하면 memory 선언)로 돌리고 commit 뒤에 낼 것을 모은다.
function graphWorld(extra: { memory?: boolean } = {}) {
  const registry = createObjectRegistry([
    SESSION_OBJECTS,
    ROUTER_OBJECTS,
    ...(extra.memory ? [MEMORY_DECLARATIONS] : []),
  ]);
  assert.ok(registry.ok);
  const { db, sql, tx } = setupDb([
    ...GRAPH_STEPS,
    ...(extra.memory ? [MEMORY_SCHEMA_STEP] : []),
  ]);
  const pushed: { topic: string; data: unknown }[] = [];
  (tx as unknown as { port: unknown }).port = (key: unknown) =>
    key === objectGraph
      ? createObjectGraphTx(tx, registry.value)
      : {
          push: (topic: string, data: unknown) => pushed.push({ topic, data }),
        };
  installRouterEnvironment({
    deps: () =>
      ({
        directory: { find: () => null, membersUnder: () => [] },
        store: createCallStore(),
        announce: () => {},
      }) as never,
    unattendedTurn: () => false,
  });
  const openDeps = makeOpenDeps();
  const open = (id: string) =>
    assert.ok(
      startSession(tx, openDeps, { id, agent: PLAIN_AGENT, workspace: null })
        .ok,
    );
  return { db, sql, tx, pushed, open };
}

// 부모를 지워도 그 session이 낳은 자식과 fork 사본은 남는다(fork 사본은 출처를 지워도 남고, 부모가 지워져 끊긴 사슬은 남은 가장 위가 root다).
// 지우는 session의 도는 turn은 먼저 닫혀야 하고(안 닫으면 지우는 trigger가 막는다) 그 session이 받은 열린 call은 실패로 닫혀야 한다.
test("session을 지우면 도는 turn과 받은 열린 call을 먼저 끝내고, 그 session이 부모나 fork 출처인 session은 지우지 않는다", () => {
  const { sql, tx, pushed, open } = graphWorld();
  // call 행은 id 모양이 맞아야 읽힌다.
  const A = `ses_0${"a".repeat(25)}`;
  const SENDER = `ses_0${"b".repeat(25)}`;
  const CALL = `cal_0${"c".repeat(25)}`;
  for (const id of [A, SENDER]) open(id);
  // 이 두 칸은 session을 만들 때만 적힌다(trigger가 바꾸지 못하게 한다).
  sql.run(
    `insert into sessions (id, agent, spawned_by, created_seq, state_seq) values ('ses_child', ?, '${A}', 910, 910)`,
    [PLAIN_AGENT],
  );
  sql.run(
    `insert into sessions (id, agent, forked_from_session, forked_from_through_seq, created_seq, state_seq)
     values ('ses_fork', ?, '${A}', 1, 911, 911)`,
    [PLAIN_AGENT],
  );
  const at = "2026-11-25T00:00:00.000Z";
  sql.run(
    `insert into messages (id, session, from_kind, body, created_seq, created_at, state_seq)
     values ('msg_run', '${A}', 'human', ?, 905, ?, 905)`,
    ["a".repeat(64), at],
  );
  sql.run(
    `insert into turns (id, session, input_message, state, basis, started_at, limits, mode, state_seq)
     values ('trn_run', '${A}', 'msg_run', 'running', '{}', ?, '{}', 'attended', 1)`,
    [at],
  );
  sql.run(
    `insert into agent_calls (call, from_session, "to", receiver_session, reply, state, created_at, state_at)
     values ('${CALL}', '${SENDER}', ?, '${A}', 'result', 'accepted', ?, ?)`,
    [JSON.stringify({ kind: "open_session", session: A }), at, at],
  );

  const removed = tx.port(objectGraph).remove({ kind: "session", id: A });
  assert.ok(removed.ok, JSON.stringify(removed));
  assert.deepStrictEqual(removed.value.removed, [{ kind: "session", id: A }]);
  assert.equal(
    sql.get("select 1 as n from sessions where id = ?", [A]),
    undefined,
  );
  // 자식과 fork 사본은 그대로고 출처 칸도 그대로다.
  assert.deepStrictEqual(
    sql
      .all(
        "select id, spawned_by, forked_from_session from sessions where id in ('ses_child', 'ses_fork') order by id",
        [],
      )
      .map((row) => ({ ...row })),
    [
      { id: "ses_child", spawned_by: A, forked_from_session: null },
      { id: "ses_fork", spawned_by: null, forked_from_session: A },
    ],
  );
  // 받은 열린 call은 실패로 닫혔다. 도는 turn을 닫은 사실(TurnEnded)은 commit 뒤에 나간다.
  assert.deepStrictEqual(
    {
      ...sql.get("select state, fail_reason from agent_calls where call = ?", [
        CALL,
      ]),
    },
    { state: "failed", fail_reason: "receiver_ended" },
  );
  assert.ok(
    pushed.some(
      (one) =>
        (one.data as { type?: string; payload?: { turn?: string } }).type ===
          "TurnEnded" &&
        (one.data as { payload?: { turn?: string } }).payload?.turn ===
          "trn_run",
    ),
  );
});

// session을 지우면 그 session이 쓴 memory 이력(rewind가 읽는 줄)도 같이 가고, 다른 session의 이력과 항목은 남는다.
test("session을 지우면 그 session의 memory 이력 줄만 지우고 다른 session의 줄과 항목은 남긴다", () => {
  const { sql, tx, open } = graphWorld({ memory: true });
  for (const id of ["ses_a", "ses_b"]) open(id);
  for (const [entry, session] of [
    ["mem_1", "ses_a"],
    ["mem_2", "ses_a"],
    ["mem_3", "ses_b"],
  ] as const) {
    sql.run(
      `insert into memory_entries (id, scope, owner, text, written_at, session, version, seq)
       values (?, 'global', null, 'note', 'x', ?, 1, 1)`,
      [entry, session],
    );
    sql.run(
      `insert into memory_entry_changes (entry, version, session, turn, tool_call, checkpoint, scope, owner, seq)
       values (?, 1, ?, 't', 'c', 'k', 'global', null, 1)`,
      [entry, session],
    );
  }
  const removed = tx.port(objectGraph).remove({ kind: "session", id: "ses_a" });
  assert.ok(removed.ok, JSON.stringify(removed));
  assert.deepStrictEqual(
    sql
      .all("select entry, session from memory_entry_changes order by entry", [])
      .map((row) => [row["entry"], row["session"]]),
    [["mem_3", "ses_b"]],
  );
  // 항목은 session을 지워도 남는다(지금과 같다).
  assert.deepStrictEqual(
    sql
      .all("select id from memory_entries order by id", [])
      .map((row) => row["id"]),
    ["mem_1", "mem_2", "mem_3"],
  );
});
