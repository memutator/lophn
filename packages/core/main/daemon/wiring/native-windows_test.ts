import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import { DEFAULT_PERMISSION_RULES_SETTING } from "../../../../protocol/approvals/mod.ts";
import type { Id } from "../../../../protocol/base/ids.ts";
import { routePath } from "../../../../protocol/base/mod.ts";
import { sendMessage } from "../../../../protocol/lophn-agent/inputs.ts";
import { editQueuedMessage } from "../../../../protocol/lophn-agent/messages.ts";
import {
  type CallModel,
  TURN_BLOB_PURPOSES,
  turnRead,
} from "../../../../protocol/lophn-agent/mod.ts";
import type { NativeWindowShareState } from "../../../../protocol/lophn-agent/native-windows.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import type { ChildMessage } from "../../../../protocol/supervision/mod.ts";
import { createApprovals } from "../../../approvals/approvals.ts";
import { permissionRuleLayers } from "../../../approvals/permission-rules/mod.ts";
import { createNativeWindowManager } from "../../../lophn-agent/native-windows/manager.ts";
import type { NativeWindowBackend } from "../../../lophn-agent/native-windows/types.ts";
import type { HistoryMessage } from "../../../lophn-agent/prompt-assembly/mod.ts";
import type {
  Transport,
  TransportRequest,
} from "../../../lophn-agent/providers/adapters/auth-transport.ts";
import {
  type AuthTransport,
  createAuthTransport,
  createFetchTransport,
  createInvokeModelCall,
  withRequestHeaders,
} from "../../../lophn-agent/providers/mod.ts";
import { createCorePorts } from "../../../lophn-agent/run-loop/core-ports.ts";
import {
  EPHEMERAL_WINDOW_RESULT,
  historyResultParts,
  type WindowSources,
  OMITTED_RESULT,
} from "../../../lophn-agent/run-loop/history.ts";
import { WINDOW_TOOLS } from "../../../lophn-agent/tools/bundles/window.ts";
import { executeToolCall } from "../../../lophn-agent/tools/work.ts";
import { createQueue } from "../../../lophn-agent/run-loop/queue.ts";
import {
  createLophnInputTransport,
  createQueueApplier,
  createTurnStarter,
} from "../../../lophn-agent/run-loop/work.ts";
import { publishAfterCommit } from "../../../lophn-agent/run-loop/turn-events.ts";
import { createTurnCommands } from "../../../lophn-agent/run-loop/commands.ts";
import { TURN_FAILURE_SCHEMA_STEP } from "../../../lophn-agent/run-loop/turn-failure-schema.ts";
import { moveQueuedCommand } from "../../../lophn-agent/session/queued-move.ts";
import { takeSteering } from "../../../lophn-agent/session/model.ts";
import {
  CARRY_STEERING_STEP,
  turnSchemaSteps,
} from "../../../lophn-agent/run-loop/schema.ts";
import { executeCommand } from "../../../storage/ledger/executor.ts";
import { createSql } from "../../../storage/ledger/sqlite.ts";
import { TurnLimiter } from "../../../lophn-agent/run-loop/limits.ts";
import { type LoopState, runTurn } from "../../../lophn-agent/run-loop/turn.ts";
import {
  createMessageCommands,
  STEER_ACCEPTED_TOPIC,
} from "../../../lophn-agent/session/message-commands.ts";
import { revertSchemaSteps } from "../../../lophn-agent/session/rewind/mod.ts";
import { conversationTestSteps } from "../../../lophn-agent/session/test-steps.ts";
import {
  createAfterCommitCollector,
  LEDGER_SCHEMA_STEPS,
  type LedgerConnection,
  type Writer,
} from "../../../storage/ledger/mod.ts";
import { createSecretLink } from "../../agent-runtime/secret-link.ts";
import {
  sanitizePersistedApprovalSubject,
  sanitizePersistedPermissionDenial,
} from "./acp-build.ts";
import {
  createCoreRegistration as createAcpCoreRegistration,
  sanitizePersistedAcpItemData,
} from "./acp-registration.ts";
import {
  checkLedgerSessionLocality,
  checkLedgerShareMessage,
  verifyLedgerTurnRequest,
  resolveAgentWindowStatus,
  wrapNativeWindowWriter,
} from "./native-windows.ts";

const LOCAL_USER: AuthenticatedContext = {
  principal: "user:local",
  actor: "user",
  scope: { operations: [sendMessage.name], targets: {} },
  conditions: {},
  credential_ref: "local",
};

const REMOTE_DEVICE: AuthenticatedContext = {
  principal: "device:phone_1",
  actor: "user",
  scope: { operations: ["*"], targets: {} },
  conditions: {},
  credential_ref: "device:phone_1",
};

test("checkLedgerSessionLocality는 ledger 조회 실패·세션 누락·원격 runs_on을 모두 fail closed로 거절한다", () => {
  const failed = checkLedgerSessionLocality(
    err({ code: "unavailable", message: "db locked" }),
  );
  assert.ok(!failed.ok && failed.error.code === "unavailable");

  const missing = checkLedgerSessionLocality(ok(undefined));
  assert.ok(missing.ok && !missing.value.eligible);
  assert.strictEqual(missing.value.code, "not_found");

  const remote = checkLedgerSessionLocality(ok({ runs_on: "cmp_remote" }));
  assert.ok(remote.ok && !remote.value.eligible);
  assert.strictEqual(remote.value.code, "forbidden");

  const local = checkLedgerSessionLocality(ok({ runs_on: null }));
  assert.ok(local.ok && local.value.eligible);
});

test("checkLedgerShareMessage와 writer 감시기는 미확정 해시·재전송(replayed)·steer·원격 queued edit·원격 sendMessage를 차단한다", async () => {
  // 빈 expectedBodyHash(로컬 writer 미확정)는 기존 ledger row만으로 보충하지 않고 즉시 거절한다.
  const unconfirmed = checkLedgerShareMessage(
    ok({
      from_kind: "human",
      delivery: "next_turn",
      body: "hash_original",
      created_seq: 1,
    }),
    "",
  );
  assert.ok(!unconfirmed.ok && unconfirmed.error.code === "forbidden");

  // 본문 해시가 바뀌면 forbidden으로 거절
  const mismatch = checkLedgerShareMessage(
    ok({
      from_kind: "human",
      delivery: "next_turn",
      body: "hash_edited",
      created_seq: 1,
    }),
    "hash_original",
  );
  assert.ok(!mismatch.ok && mismatch.error.code === "forbidden");

  // 활성 turn에 새 steer가 도착했으면(extraSteerCount > 0) 거절
  const hasExtraSteer = checkLedgerShareMessage(
    ok({
      from_kind: "human",
      delivery: "next_turn",
      body: "hash_original",
      created_seq: 1,
    }),
    "hash_original",
    1,
  );
  assert.ok(!hasExtraSteer.ok && hasExtraSteer.error.code === "forbidden");

  const steered = checkLedgerShareMessage(
    ok({
      from_kind: "human",
      delivery: "steer",
      body: "hash_original",
      created_seq: 1,
    }),
    "hash_original",
  );
  assert.ok(!steered.ok && steered.error.code === "forbidden");

  // writer 감시기: 새 로컬 next_turn만 확정하고, replayed·steer·원격 sendMessage·queued edit은 모두 무효화한다.
  let confirmedHash: string | null = null;
  const mutated: [string, string][] = [];
  const steeredSessions: string[] = [];
  let replayFlag = false;
  const staged: NativeWindowShareState = {
    share_id: "nws_1",
    session: "ses_0000000000000000000000000a",
    message: "msg_00000000000000000000000001",
    turn: null,
    state: "pending_turn",
    app_name: "Demo",
    process_name: "Demo",
    title: "Demo",
    invoked: false,
  };
  const inner: Writer = {
    async command() {
      return ok({
        replayed: replayFlag,
        first_seq: "1",
        last_seq: "1",
        result: {},
      });
    },
    async readResult() {
      return ok(null);
    },
    async close() {},
  };
  const wrapped = wrapNativeWindowWriter(inner, {
    service: {
      status: () => staged,
      confirmLocalNextTurnSend: (_s, _m, hash) => {
        confirmedHash = hash;
      },
      onMessageMutated: (s, m) => {
        mutated.push([s, m]);
      },
      onMessageRemoved: () => {},
      onTurnSteered: (s) => {
        steeredSessions.push(s);
      },
    },
    readMessageRow: () =>
      ok({
        from_kind: "human",
        delivery: "next_turn",
        body: "hash_original",
        created_seq: 1,
      }),
  });

  // 1) replayed sendMessage는 새 전송이 아니므로 확정하지 않고 무효화한다.
  replayFlag = true;
  await wrapped.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      session: staged.session,
      id: staged.message,
      delivery: "next_turn",
    },
    idempotency_key: "k0",
    compare: {},
    prepared: [],
  });
  assert.strictEqual(confirmedHash, null);
  assert.strictEqual(mutated.length, 1);

  // 2) 새 로컬 사용자 next_turn sendMessage -> body hash 확정
  replayFlag = false;
  await wrapped.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      session: staged.session,
      id: staged.message,
      delivery: "next_turn",
    },
    idempotency_key: "k1",
    compare: {},
    prepared: [],
  });
  assert.strictEqual(confirmedHash, "hash_original");

  // 3) 원격 queued edit가 같은 message ID로 들어오면 즉시 무효화
  await wrapped.command(REMOTE_DEVICE, {
    command: editQueuedMessage.name,
    input: { session: staged.session, message: staged.message },
    idempotency_key: "k2",
    compare: {},
    prepared: [],
  });
  assert.strictEqual(mutated.length, 2);

  // 4) 원격 기기가 예약 message ID로 sendMessage를 보내면 즉시 무효화
  await wrapped.command(REMOTE_DEVICE, {
    command: sendMessage.name,
    input: {
      session: staged.session,
      id: staged.message,
      delivery: "next_turn",
    },
    idempotency_key: "k3",
    compare: {},
    prepared: [],
  });
  assert.strictEqual(mutated.length, 3);

  // 5) 커밋된 after_commit(STEER_ACCEPTED_TOPIC) 기반 판정:
  //    보조 조회(readMessageRow)가 실패해도 replay·실패·타 turn은 공유를 보존하고, 커밋된 신규 활성 turn steer만 취소한다.
  let steerCommandOutcome: Result<{
    replayed: boolean;
    value: unknown;
    after_commit?: { topic: string; data: unknown }[];
  }> = ok({
    replayed: false,
    value: { message: "msg_00000000000000000000000009", state_seq: "10" },
  });
  const steerWriter = wrapNativeWindowWriter(
    {
      async command() {
        return steerCommandOutcome as never;
      },
    } as unknown as Writer,
    {
      service: {
        status: () => ({ ...staged, state: "active", turn: "trn_1" as never }),
        confirmLocalNextTurnSend: () => {},
        onMessageMutated: () => {},
        onMessageRemoved: () => {},
        onTurnSteered: (session, message, targetTurn) => {
          (steeredSessions as string[]).push(
            `${session}:${message ?? ""}:${targetTurn ?? ""}`,
          );
        },
      },
      // 보조 조회가 완전히 실패해도 커밋 결과만으로 정확히 판정해야 한다.
      readMessageRow: () =>
        err({ code: "unavailable", message: "auxiliary lookup unavailable" }),
    },
  );

  // 5a) writer idempotency replay(replayed: true) -> 활성 공유 취소 금지
  steerCommandOutcome = ok({
    replayed: true,
    value: { message: "msg_replay_idem", state_seq: "3" },
    after_commit: [
      {
        topic: STEER_ACCEPTED_TOPIC,
        data: {
          session: staged.session,
          message: "msg_replay_idem",
          turn: "trn_1",
        },
      },
    ],
  });
  await steerWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      session: staged.session,
      id: "msg_replay_idem",
      delivery: "steer",
    },
    idempotency_key: "k_replay_idem",
    compare: {},
    prepared: [],
  });
  assert.deepStrictEqual(steeredSessions, []);

  // 5b) message-commands.ts의 기존 message-ID 재처리(새 idempotency_key -> after_commit 없음) -> 활성 공유 취소 금지
  steerCommandOutcome = ok({
    replayed: false,
    value: { message: "msg_old_steer", state_seq: "3" },
  });
  await steerWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      session: staged.session,
      id: "msg_old_steer",
      delivery: "steer",
    },
    idempotency_key: "k_new_key_same_msg_id",
    compare: {},
    prepared: [],
  });
  assert.deepStrictEqual(steeredSessions, []);

  // 5c) 실패한 steer sendMessage(conflict 등) -> 활성 공유 취소 금지
  steerCommandOutcome = err({
    code: "conflict",
    message: "message id already used for other input",
  });
  await steerWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      session: staged.session,
      id: "msg_old_steer",
      delivery: "steer",
    },
    idempotency_key: "k_conflict_steer",
    compare: {},
    prepared: [],
  });
  assert.deepStrictEqual(steeredSessions, []);

  // 5d) 타 turn(trn_other)에 커밋된 steer -> 현재 활성 turn(trn_1) 공유 취소 금지
  steerCommandOutcome = ok({
    replayed: false,
    value: { message: "msg_other_turn_steer", state_seq: "9" },
    after_commit: [
      {
        topic: STEER_ACCEPTED_TOPIC,
        data: {
          session: staged.session,
          message: "msg_other_turn_steer",
          turn: "trn_other",
        },
      },
    ],
  });
  await steerWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      session: staged.session,
      id: "msg_other_turn_steer",
      delivery: "steer",
    },
    idempotency_key: "k_other_turn",
    compare: {},
    prepared: [],
  });
  assert.deepStrictEqual(steeredSessions, []);

  // 5e) 실제 새 활성 turn(trn_1) steer 커밋 -> 즉시 onTurnSteered 호출(공유·대기 승인 취소)
  steerCommandOutcome = ok({
    replayed: false,
    value: { message: "msg_00000000000000000000000009", state_seq: "10" },
    after_commit: [
      {
        topic: STEER_ACCEPTED_TOPIC,
        data: {
          session: staged.session,
          message: "msg_00000000000000000000000009",
          turn: "trn_1",
        },
      },
    ],
  });
  await steerWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      session: staged.session,
      id: "msg_00000000000000000000000009",
      delivery: "steer",
    },
    idempotency_key: "k4",
    compare: {},
    prepared: [],
  });
  assert.deepStrictEqual(steeredSessions, [
    `${staged.session}:msg_00000000000000000000000009:trn_1`,
  ]);
});

test("영속 ACP 승인 항목(acp_items)은 native_window_action의 원본 앱·창 제목·버튼명을 저장·복원하지 않는다", () => {
  const liveSubject = {
    kind: "native_window_action" as const,
    app: "Private Banking App",
    window_title: "Account #12345 - Transfer",
    button: "Confirm Wire",
  };
  const persisted = sanitizePersistedApprovalSubject(liveSubject);
  const serialized = JSON.stringify(persisted);
  assert.ok(!serialized.includes("Private Banking App"));
  assert.ok(!serialized.includes("Account #12345"));
  assert.ok(!serialized.includes("Confirm Wire"));
  assert.strictEqual(persisted.kind, "native_window_action");

  const sanitizedJson = sanitizePersistedAcpItemData(
    "approval",
    JSON.stringify({
      subject: liveSubject,
      outcome: "allowed",
      choice: "once",
    }),
  );
  assert.ok(sanitizedJson !== null);
  assert.ok(!sanitizedJson.includes("Private Banking App"));
  assert.ok(!sanitizedJson.includes("Account #12345"));
  assert.ok(!sanitizedJson.includes("Confirm Wire"));

  // 일반 승인 종류(shell 등)는 그대로 보존된다.
  const shellSubject = { kind: "shell" as const, command: "ls -la" };
  assert.deepStrictEqual(
    sanitizePersistedApprovalSubject(shellSubject),
    shellSubject,
  );

  // read-only 등 정책 거부 notice(PermissionDenied)도 영속 acp_items 저장·복원 시 창 제목·버튼명을 남기지 않는다.
  const rawWindowDenial = {
    tool: "window.click_button",
    category: "native_window_action" as const,
    target_summary:
      "Private Banking App — Account #12345 - Transfer: Confirm Wire",
    reason_kind: "mode" as const,
    rule_pattern: null,
    message: "read_only mode blocks native window button actions.",
    recovery_hint: "Switch permission mode out of read_only.",
    recovery_action: null,
  };
  const sanitizedDenial = sanitizePersistedPermissionDenial(rawWindowDenial);
  const denialJson = JSON.stringify(sanitizedDenial);
  assert.ok(!denialJson.includes("Private Banking App"));
  assert.ok(!denialJson.includes("Account #12345"));
  assert.ok(!denialJson.includes("Confirm Wire"));

  // 실제 acp_items SQLite allocate 저장 경계에서 window notice는 제거되고 일반 shell notice는 유지된다.
  const db = new DatabaseSync(":memory:");
  db.exec(`create table sessions (id text primary key);`);
  db.exec(
    `insert into sessions (id) values ('ses_0000000000000000000000000a');`,
  );
  const acpReg = createAcpCoreRegistration();
  for (const step of acpReg.schemaSteps) {
    db.exec(step.sql);
  }
  const sql = {
    get: (stmt: string, params: readonly (string | number | null)[] = []) =>
      db.prepare(stmt).get(...params) as Record<string, unknown> | undefined,
    run: (stmt: string, params: readonly (string | number | null)[] = []) => {
      db.prepare(stmt).run(...params);
    },
  };
  const allocateCmd = acpReg.commands[0];
  assert.ok(allocateCmd);
  const shellDenial = {
    tool: "shell.run",
    category: "shell" as const,
    target_summary: "rm -rf /tmp/demo",
    reason_kind: "mode" as const,
    rule_pattern: null,
    message: "read_only mode blocks shell.",
    recovery_hint: null,
    recovery_action: null,
  };
  const allocated = allocateCmd.handle(
    { sql } as never,
    LOCAL_USER,
    {
      session: "ses_0000000000000000000000000a",
      items: [
        {
          id: "pdn_window",
          kind: "notice",
          turn: "trn_00000000000000000000000001",
          at: "2026-12-13T00:00:00.000Z",
          data: JSON.stringify({
            type: "permission_denied",
            tool_call: "tcl_1",
            denial: rawWindowDenial,
          }),
        },
        {
          id: "pdn_shell",
          kind: "notice",
          turn: "trn_00000000000000000000000001",
          at: "2026-12-13T00:00:01.000Z",
          data: JSON.stringify({
            type: "permission_denied",
            tool_call: "tcl_2",
            denial: shellDenial,
          }),
        },
      ],
    },
    {} as never,
  );
  assert.strictEqual(allocated.ok, true);
  const storedWindow = sql.get(
    "select data from acp_items where id = 'pdn_window'",
  );
  const storedShell = sql.get(
    "select data from acp_items where id = 'pdn_shell'",
  );
  const storedWindowText = String(storedWindow?.["data"] ?? "");
  const storedShellText = String(storedShell?.["data"] ?? "");
  assert.ok(!storedWindowText.includes("Private Banking App"));
  assert.ok(!storedWindowText.includes("Account #12345"));
  assert.ok(!storedWindowText.includes("Confirm Wire"));
  assert.ok(storedShellText.includes("rm -rf /tmp/demo"));
  db.close();
});

test("resolveAgentWindowStatus는 비동기 검증 도중 binding이 바뀌거나 해제되면 fail closed로 null을 반환한다", async () => {
  const share1: NativeWindowShareState = {
    share_id: "nws_1",
    session: "ses_0000000000000000000000000a",
    message: "msg_00000000000000000000000001",
    turn: "trn_00000000000000000000000001",
    state: "active",
    app_name: "Demo",
    process_name: "Demo",
    title: "Demo A",
    invoked: false,
  };
  const share2: NativeWindowShareState = {
    ...share1,
    share_id: "nws_2",
    message: "msg_00000000000000000000000002",
  };

  let current: {
    share: NativeWindowShareState;
    message: string;
    bodyHash: string | null;
  } | null = { share: share1, message: share1.message, bodyHash: "hash_1" };
  let unshared = 0;
  let releaseVerify!: (res: Result<void>) => void;

  // 1) 검증 대기 중 공유가 다른 binding으로 바뀌고 이전 검증이 ok로 끝나면 null 반환(새 binding 오용 금지)
  const p1 = resolveAgentWindowStatus({
    session: share1.session,
    turn: share1.turn!,
    activeTurnBinding: () => current,
    verifyActiveTurnRequest: () =>
      new Promise((resolve) => {
        releaseVerify = resolve;
      }),
    unshare: () => {
      unshared += 1;
    },
  });
  current = { share: share2, message: share2.message, bodyHash: "hash_2" };
  releaseVerify(ok(undefined));
  assert.strictEqual(await p1, null);
  assert.strictEqual(unshared, 0);

  // 2) 검증 대기 중 공유가 다른 binding으로 바뀌고 이전 검증이 실패해도 새 binding을 잘못 해제하지 않는다.
  current = { share: share1, message: share1.message, bodyHash: "hash_1" };
  const p2 = resolveAgentWindowStatus({
    session: share1.session,
    turn: share1.turn!,
    activeTurnBinding: () => current,
    verifyActiveTurnRequest: () =>
      new Promise((resolve) => {
        releaseVerify = resolve;
      }),
    unshare: () => {
      unshared += 1;
    },
  });
  current = { share: share2, message: share2.message, bodyHash: "hash_2" };
  releaseVerify(err({ code: "forbidden", message: "stale check failed" }));
  assert.strictEqual(await p2, null);
  assert.strictEqual(unshared, 0);
});

test("미반영 steer migration은 다음 요청과 checkpoint를 복구하고 이미 반영된 steer는 보존한다", async () => {
  const db = new DatabaseSync(":memory:");
  for (const step of [
    ...conversationTestSteps,
    ...turnSchemaSteps,
    ...revertSchemaSteps,
  ])
    db.exec(step.sql);
  const sql = createSql(db, () => db.isOpen);
  db.exec(
    "insert into sessions (id,agent,lifecycle,created_seq,state_seq) values ('s','lophn_home','open',1,1)",
  );
  const hash = "b".repeat(64);
  function add(
    id: string,
    delivery: string,
    turn: string | null,
    n: number,
    shell = 0,
    from = "human",
  ) {
    sql.run(
      `insert into messages (id,session,from_kind,from_ref,delivery,turn,body,created_at,created_seq,state_seq,shell)
      values (?,'s',?,?,?,?,?,'t',?,?,?)`,
      [
        id,
        from,
        from === "human" ? null : "ses_s",
        delivery,
        turn,
        hash,
        n,
        n,
        shell,
      ],
    );
  }
  add("taken", "steer", "t1", 1);
  add("left", "steer", null, 2);
  db.exec(
    "insert into sessions (id,agent,lifecycle,forked_from_session,forked_from_through_seq,created_seq,state_seq) values ('fork','lophn_home','open','s',2,2,2)",
  );
  sql.run(
    "insert into messages (id,session,from_kind,delivery,turn,body,created_at,created_seq,state_seq) values ('copy','fork','human','steer',null,?,'t',8,8)",
    [hash],
  );
  db.exec(CARRY_STEERING_STEP.sql);
  assert.deepEqual(
    sql.all("select id,delivery,turn from messages order by created_seq", []),
    [
      { id: "taken", delivery: "steer", turn: "t1" },
      { id: "left", delivery: "next_turn", turn: null },
      { id: "copy", delivery: "steer", turn: null },
    ],
  );
  assert.deepEqual(sql.all("select message from checkpoints", []), [
    { message: "left" },
  ]);
  assert.throws(() =>
    db.exec("update messages set delivery='next_turn' where id='taken'"),
  );
  assert.throws(() =>
    db.exec("update messages set delivery='steer' where id='left'"),
  );
  add("request", "next_turn", "t2", 3);
  add("shell", "next_turn", "t2", 4, 1);
  add("answer", "next_turn", "t2", 5, 0, "agent");
  add("future", "next_turn", null, 6);
  sql.run(
    "insert into turns (id,session,input_message,state,basis,started_at,limits,mode,state_seq) values ('t2','s','request','running',?,'t','{}','attended',1)",
    [hash],
  );
  const verify = () => verifyLedgerTurnRequest(sql, "s", "t2", "request", hash);
  assert.ok(verify().ok);
  // MessageSteered가 도착하기 전에도 실행 직전 확인은 저장된 승격을 본다.
  db.exec("begin");
  const promoted = await moveQueuedCommand().handle(
    { sql, now: () => "t", port: () => ({ push() {} }) } as never,
    { actor: "machine" } as never,
    { session: "s", message: "future", direction: "steer", turn: "t2" },
    {},
  );
  assert.ok(promoted.ok);
  const changed = verify();
  assert.ok(!changed.ok && changed.error.code === "forbidden");
  db.exec("rollback");
  assert.ok(verify().ok);
  add("new", "steer", null, 7);
  assert.throws(() =>
    db.exec("update messages set delivery='next_turn' where id='new'"),
  );
  assert.ok(!verify().ok);
  db.exec("update messages set turn='t2' where id='new'");
  assert.ok(!verify().ok);
  db.exec(
    "delete from messages where id='new'; update messages set turn='t2' where id='future'",
  );
  assert.ok(!verify().ok);
  db.close();
});

test("createInvokeModelCall → createAuthTransport → createSecretLink 최종 송신 경계에서 최초 인증 대기·401 갱신 중 공유 철회·교체 시 원본 창 데이터가 절대 송신되지 않는다", async () => {
  const sseOk = () =>
    new Response(
      'data: {"type":"response.output_text.delta","delta":"ok"}\n\n' +
        'data: {"type":"response.completed","response":{"status":"completed"}}\n\n',
      { headers: { "content-type": "text/event-stream" } },
    ).body;

  const LIVE_MARKER = "RAW_SHARED_WINDOW_PNG_AND_TITLE_NWS1";
  const FALLBACK_MARKER = "SANITIZED_FALLBACK_ONLY";

  function makeAuthPipeline(options: {
    onSecretRequest: (
      msg: Extract<ChildMessage, { type: "secret_send_request" }>,
      reply: (token: string) => void,
    ) => void;
    transport: Transport;
  }) {
    const secretLink = createSecretLink({
      send: async (msg) => {
        if (msg.type === "secret_send_request") {
          options.onSecretRequest(msg, (token) => {
            secretLink.onParent({
              type: "secret_send_response",
              request_id: msg.request_id,
              ok: true,
              value: token,
            });
          });
        }
      },
      timeoutMs: 5000,
    });
    const authTransport = withRequestHeaders(
      createAuthTransport({
        attach: secretLink.attach,
        transport: options.transport,
        context: {} as never,
        use: {
          name: "provider.test",
          destination: { kind: "https", origin: "https://provider.test" },
        },
        operation: "model.call",
        headerName: "authorization",
        kind: "bearer",
      }),
      { "x-option-header": "kept" },
    );
    return createInvokeModelCall({
      transport: authTransport,
      nowMs: () => 1000,
      at: (ms) => new Date(ms).toISOString(),
    });
  }

  function makeCallInput(
    activeGrant: () => string | null,
    expectedGrant: string,
  ) {
    return {
      callId: "mcl_1",
      turn: "trn_1",
      session: "ses_1",
      purpose: "judgment" as const,
      model: { protocol: "openai-responses" } as CallModel,
      endpoint: "https://provider.test/v1",
      inputHash: "a".repeat(64),
      contextBasisHash: "b".repeat(64),
      body: {
        input: [{ role: "user", content: LIVE_MARKER }],
      },
      ephemeralBodyGuard: {
        fallbackBody: {
          input: [{ role: "user", content: FALLBACK_MARKER }],
        },
        allowLiveBody: async () => activeGrant() === expectedGrant,
      },
      usageRevision: "1",
    };
  }

  // 1) 최초 인증 대기(secretLink.send) 중 공유 철회 -> 최종 wire 송신에 원본 창 데이터 없음
  {
    let currentGrant: string | null = "nws_1";
    const wireRequests: TransportRequest[] = [];
    const invoke = makeAuthPipeline({
      onSecretRequest: (_req, reply) => {
        // 비동기 인증 대기 중 사용자가 공유를 해제한다.
        queueMicrotask(() => {
          currentGrant = null;
          reply("tok_initial_1");
        });
      },
      transport: async (req) => {
        wireRequests.push(req);
        return ok({
          status: 200,
          headers: new Headers({ "content-type": "text/event-stream" }),
          stream: sseOk(),
          json: null,
        });
      },
    });
    const res = await invoke(
      makeCallInput(() => currentGrant, "nws_1"),
      new AbortController().signal,
    );
    assert.strictEqual(res.ok, true);
    assert.strictEqual(wireRequests.length, 1);
    assert.strictEqual(
      wireRequests[0]?.headers["authorization"],
      "Bearer tok_initial_1",
    );
    assert.strictEqual(wireRequests[0]?.headers["x-option-header"], "kept");
    assert.ok(!wireRequests[0]!.body.includes(LIVE_MARKER));
    assert.ok(wireRequests[0]!.body.includes(FALLBACK_MARKER));
  }

  // 2) 401 후 OAuth 토큰 갱신 대기(refresh: true) 중 공유 철회 -> 첫 송신은 live, 401 재전송은 fallback(원본 없음)
  {
    let currentGrant: string | null = "nws_1";
    const wireRequests: TransportRequest[] = [];
    const secretReqs: Array<{ refresh?: boolean }> = [];
    const invoke = makeAuthPipeline({
      onSecretRequest: (req, reply) => {
        secretReqs.push({ refresh: req.refresh });
        queueMicrotask(() => {
          if (req.refresh === true) {
            // 401 토큰 갱신 대기 도중 공유 철회!
            currentGrant = null;
            reply("tok_refreshed_2");
          } else {
            reply("tok_expired_1");
          }
        });
      },
      transport: async (req) => {
        wireRequests.push(req);
        if (wireRequests.length === 1) {
          return ok({
            status: 401,
            headers: new Headers({ "content-type": "application/json" }),
            stream: null,
            json: '{"error":{"message":"expired"}}',
          });
        }
        return ok({
          status: 200,
          headers: new Headers({ "content-type": "text/event-stream" }),
          stream: sseOk(),
          json: null,
        });
      },
    });
    const res = await invoke(
      makeCallInput(() => currentGrant, "nws_1"),
      new AbortController().signal,
    );
    assert.strictEqual(res.ok, true);
    assert.strictEqual(secretReqs.length, 2);
    assert.strictEqual(secretReqs[1]?.refresh, true);
    assert.strictEqual(wireRequests.length, 2);
    // 첫 송신은 공유 활성 상태였으므로 원본 포함, 401 재전송은 철회됐으므로 원본 절대 없음.
    assert.ok(wireRequests[0]!.body.includes(LIVE_MARKER));
    assert.ok(!wireRequests[1]!.body.includes(LIVE_MARKER));
    assert.ok(wireRequests[1]!.body.includes(FALLBACK_MARKER));
    assert.strictEqual(
      wireRequests[1]?.headers["authorization"],
      "Bearer tok_refreshed_2",
    );
  }

  // 3) 401 갱신 중 다른 grant(nws_2)로 교체돼도 옛 nws_1 본문을 다시 허용하지 않는다.
  {
    let currentGrant: string | null = "nws_1";
    const wireRequests: TransportRequest[] = [];
    const invoke = makeAuthPipeline({
      onSecretRequest: (req, reply) => {
        queueMicrotask(() => {
          if (req.refresh === true) {
            currentGrant = "nws_2";
            reply("tok_refreshed_grant2");
          } else {
            reply("tok_expired_grant1");
          }
        });
      },
      transport: async (req) => {
        wireRequests.push(req);
        if (wireRequests.length === 1) {
          return ok({
            status: 401,
            headers: new Headers({ "content-type": "application/json" }),
            stream: null,
            json: '{"error":{"message":"expired"}}',
          });
        }
        return ok({
          status: 200,
          headers: new Headers({ "content-type": "text/event-stream" }),
          stream: sseOk(),
          json: null,
        });
      },
    });
    const res = await invoke(
      makeCallInput(() => currentGrant, "nws_1"),
      new AbortController().signal,
    );
    assert.strictEqual(res.ok, true);
    assert.strictEqual(wireRequests.length, 2);
    assert.ok(wireRequests[0]!.body.includes(LIVE_MARKER));
    assert.ok(!wireRequests[1]!.body.includes(LIVE_MARKER));
    assert.ok(wireRequests[1]!.body.includes(FALLBACK_MARKER));
  }

  // 4) 공유 유지 정상 경로: 최초 인증과 401 갱신 후 모두 동일 grant(nws_1)가 활성이면 원본 본문이 정상 송신된다.
  {
    const currentGrant = "nws_1";
    const wireRequests: TransportRequest[] = [];
    const invoke = makeAuthPipeline({
      onSecretRequest: (req, reply) => {
        queueMicrotask(() =>
          reply(req.refresh === true ? "tok_good_2" : "tok_good_1"),
        );
      },
      transport: async (req) => {
        wireRequests.push(req);
        if (wireRequests.length === 1) {
          return ok({
            status: 401,
            headers: new Headers({ "content-type": "application/json" }),
            stream: null,
            json: '{"error":{"message":"expired"}}',
          });
        }
        return ok({
          status: 200,
          headers: new Headers({ "content-type": "text/event-stream" }),
          stream: sseOk(),
          json: null,
        });
      },
    });
    const res = await invoke(
      makeCallInput(() => currentGrant, "nws_1"),
      new AbortController().signal,
    );
    assert.strictEqual(res.ok, true);
    assert.strictEqual(wireRequests.length, 2);
    assert.ok(wireRequests[0]!.body.includes(LIVE_MARKER));
    assert.ok(wireRequests[1]!.body.includes(LIVE_MARKER));
  }

  // 5) 401 갱신 대기 중 turn AbortSignal 취소 -> 401 재전송 자체가 발생하지 않는다(송신 1회만).
  {
    const controller = new AbortController();
    const wireRequests: TransportRequest[] = [];
    const invoke = makeAuthPipeline({
      onSecretRequest: (req, reply) => {
        queueMicrotask(() => {
          if (req.refresh === true) {
            controller.abort();
            reply("tok_after_abort");
          } else {
            reply("tok_before_abort");
          }
        });
      },
      transport: async (req) => {
        wireRequests.push(req);
        return ok({
          status: 401,
          headers: new Headers({ "content-type": "application/json" }),
          stream: null,
          json: '{"error":{"message":"expired"}}',
        });
      },
    });
    const res = await invoke(
      makeCallInput(() => "nws_1", "nws_1"),
      controller.signal,
    );
    assert.strictEqual(res.ok, true);
    if (res.ok) assert.strictEqual(res.value.outcome.kind, "cancelled");
    assert.strictEqual(wireRequests.length, 1);
  }

  // 6) 무인증(credential.kind === "none") createFetchTransport 경로 및 prepareSend 미지원 transport fail-closed 검증
  {
    let currentGrant: string | null = null;
    const fetchBodies: string[] = [];
    const fetchTransport = createFetchTransport(async (_url, init) => {
      fetchBodies.push(String(init?.body ?? ""));
      return new Response(
        'data: {"type":"response.completed","response":{"status":"completed"}}\n\n',
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    });
    const invokeNoAuth = createInvokeModelCall({
      transport: { send: fetchTransport },
      nowMs: () => 1000,
      at: (ms) => new Date(ms).toISOString(),
    });
    await invokeNoAuth(
      makeCallInput(() => currentGrant, "nws_1"),
      new AbortController().signal,
    );
    assert.strictEqual(fetchBodies.length, 1);
    assert.ok(!fetchBodies[0]!.includes(LIVE_MARKER));
    assert.ok(fetchBodies[0]!.includes(FALLBACK_MARKER));

    // prepareSend를 호출하지 않는 알 수 없는 transport도 기본 본문이 fallbackBody이므로 원본이 절대 나가지 않는다.
    const rawFallbackSeen: string[] = [];
    const dumbTransport: AuthTransport = {
      send: async (req) => {
        rawFallbackSeen.push(req.body);
        return ok({
          status: 200,
          headers: new Headers({ "content-type": "text/event-stream" }),
          stream: sseOk(),
          json: null,
        });
      },
    };
    const invokeDumb = createInvokeModelCall({
      transport: dumbTransport,
      nowMs: () => 1000,
      at: (ms) => new Date(ms).toISOString(),
    });
    currentGrant = "nws_1";
    await invokeDumb(
      makeCallInput(() => currentGrant, "nws_1"),
      new AbortController().signal,
    );
    assert.strictEqual(rawFallbackSeen.length, 1);
    assert.ok(!rawFallbackSeen[0]!.includes(LIVE_MARKER));
    assert.ok(rawFallbackSeen[0]!.includes(FALLBACK_MARKER));
  }

  // 7) 기존 무공유 모델 호출(ephemeralBodyGuard 없음)은 createAuthTransport + 401 갱신 포함 그대로 동작한다.
  {
    const wireRequests: TransportRequest[] = [];
    const invoke = makeAuthPipeline({
      onSecretRequest: (req, reply) => {
        queueMicrotask(() =>
          reply(req.refresh === true ? "tok_plain_2" : "tok_plain_1"),
        );
      },
      transport: async (req) => {
        wireRequests.push(req);
        if (wireRequests.length === 1) {
          return ok({
            status: 401,
            headers: new Headers({ "content-type": "application/json" }),
            stream: null,
            json: '{"error":{"message":"expired"}}',
          });
        }
        return ok({
          status: 200,
          headers: new Headers({ "content-type": "text/event-stream" }),
          stream: sseOk(),
          json: null,
        });
      },
    });
    const res = await invoke(
      {
        callId: "mcl_plain",
        turn: "trn_1",
        session: "ses_1",
        purpose: "judgment",
        model: { protocol: "openai-responses" } as CallModel,
        endpoint: "https://provider.test/v1",
        inputHash: "a".repeat(64),
        contextBasisHash: "b".repeat(64),
        body: { input: [{ role: "user", content: "NORMAL_UNSHARED_PROMPT" }] },
        usageRevision: "1",
      },
      new AbortController().signal,
    );
    assert.strictEqual(res.ok, true);
    assert.strictEqual(wireRequests.length, 2);
    assert.ok(wireRequests[0]!.body.includes("NORMAL_UNSHARED_PROMPT"));
    assert.ok(wireRequests[1]!.body.includes("NORMAL_UNSHARED_PROMPT"));
  }
});

test("실제 오프라인 모델 파이프라인(runTurn → createCorePorts → createInvokeModelCall → createAuthTransport → createSecretLink)에서 출처 누락·손상·placeholder·고아 이미지·혼재는 활성 공유로 보충하지 않고 비원본 진행하며 일반 첨부·도구·저장 본문을 보존한다", async () => {
  const sseOk = () =>
    new Response(
      'data: {"type":"response.output_text.delta","delta":"done"}\n\n' +
        'data: {"type":"response.completed","response":{"status":"completed"}}\n\n',
      { headers: { "content-type": "text/event-stream" } },
    ).body;

  const SES = "ses_0000000000000000000000000a";
  const TRN = "trn_00000000000000000000000001";
  const MSG = "msg_00000000000000000000000001";

  const baseRegularHistory = (): HistoryMessage[] => [
    {
      role: "assistant",
      parts: [
        {
          kind: "tool_use",
          id: "reg_1",
          name: "file.read",
          input: { path: "readme.md" },
        },
      ],
    },
    {
      role: "user",
      parts: [
        {
          kind: "tool_result",
          id: "reg_1",
          text: '{"content":"REGULAR_TOOL_DATA"}',
        },
        {
          kind: "tool_result_image",
          id: "reg_1",
          media_type: "image/png",
          data_base64: "REGULAR_TOOL_PNG",
        },
      ],
    },
  ];

  async function issuedHistory() {
    const { result } = await executeToolCall(
      {
        listed: WINDOW_TOOLS,
        session: SES,
        turn: TRN,
        core: async () =>
          ok({
            share_id: "nws_1",
            observation_id: "nws_1:obs:1",
            app_name: "Demo",
            window_title: "Private Window",
            non_invokable_button_count: 0,
            buttons: [{ ref: "wref_nws_1_1_0", name: "Approve" }],
            image: { media_type: "image/png", data_base64: "LIVE_WINDOW_PNG" },
          }),
      } as never,
      "window_observe",
      {},
    );
    assert.equal(result.status, "success");
    const windowSources: WindowSources = new WeakMap();
    const history: HistoryMessage[] = [
      ...baseRegularHistory(),
      {
        role: "assistant",
        parts: [
          { kind: "tool_use", id: "w1", name: "window.observe", input: {} },
        ],
      },
      {
        role: "user",
        parts: historyResultParts(
          {
            key: "w1",
            name: "window.observe",
            status: "success",
            code: "ok",
            result,
          },
          windowSources,
        ),
      },
    ];
    return { history, windowSources };
  }

  async function runOfflineModelTurn(opts: {
    windowSources?: WindowSources;
    history: HistoryMessage[];
    activeGrant: () => string | null;
    transport?: (
      req: TransportRequest,
      callIndex: number,
    ) => Promise<
      Result<{
        status: number;
        headers: Headers;
        stream: ReadableStream<Uint8Array> | null;
        json: string | null;
      }>
    >;
  }) {
    const wireRequests: TransportRequest[] = [];
    const persistedInputs: string[] = [];
    let seq = 0;
    let startedCall: unknown = null;
    const clock = {
      now: () => "2026-12-13T00:00:00.000Z",
      nowMs: () => 1_700_000_000_000,
    };

    const secretLink = createSecretLink({
      send: async (msg) => {
        if (msg.type === "secret_send_request") {
          queueMicrotask(() => {
            secretLink.onParent({
              type: "secret_send_response",
              request_id: msg.request_id,
              ok: true,
              value: "tok_offline_pipe",
            });
          });
        }
      },
      timeoutMs: 5000,
    });
    const authTransport = withRequestHeaders(
      createAuthTransport({
        attach: secretLink.attach,
        transport: async (req) => {
          wireRequests.push(req);
          if (opts.transport !== undefined) {
            return await opts.transport(req, wireRequests.length);
          }
          return ok({
            status: 200,
            headers: new Headers({ "content-type": "text/event-stream" }),
            stream: sseOk(),
            json: null,
          });
        },
        context: {} as never,
        use: {
          name: "provider.offline",
          destination: { kind: "https", origin: "https://provider.test" },
        },
        operation: "model.call",
        headerName: "authorization",
        kind: "bearer",
      }),
      {},
    );
    const invoke = createInvokeModelCall({
      transport: authTransport,
      nowMs: clock.nowMs,
      at: (ms) => new Date(ms).toISOString(),
    });

    const turnRecord = {
      turn: {
        id: TRN,
        session: SES,
        input_message: MSG,
        state: "running",
        basis: "a".repeat(64),
        started_at: clock.now(),
        limits: { stall_ms: 60_000 },
        mode: "attended",
        elapsed: { active_ms: 0, stall_ms: 0, checkpoint_at: null },
        finished_at: null,
        outcome: null,
        result: null,
        failure: null,
        state_seq: "1",
      },
      as_of_seq: "1",
      next_cursor: null,
    };

    const corePorts = createCorePorts({
      seat: { turn: TRN, session: SES },
      agentHash: "a".repeat(64),
      clock,
      ids: {
        newId: (prefix: string) =>
          `${prefix}_${String((seq += 1)).padStart(26, "0")}`,
      },
      machine: (path: string, body: unknown) => {
        if (path === routePath(turnRead))
          return Promise.resolve(ok(turnRecord));
        const input =
          (body as { input?: Record<string, unknown> })?.input ?? {};
        if (typeof input["call"] === "object" && input["call"] !== null) {
          startedCall = input["call"];
          return Promise.resolve(ok({ call: startedCall }));
        }
        if (typeof input["call"] === "string" && startedCall !== null) {
          return Promise.resolve(ok({ call: startedCall }));
        }
        return Promise.resolve(
          ok({
            turn: TRN,
            state_seq: "2",
            finished: true,
            message: MSG,
          }),
        );
      },
      blobs: {
        prepare: (purpose: string, bytes: Uint8Array) => {
          if (purpose === TURN_BLOB_PURPOSES.model_call_input) {
            persistedInputs.push(new TextDecoder().decode(bytes));
          }
          return Promise.resolve(
            ok({ hash: "a".repeat(64), size_bytes: bytes.length }),
          );
        },
      },
      redact: (text: string) => text,
      model: {
        call: {
          provider: "pvd_00000000000000000000000001",
          name: "offline-test",
          protocol: "openai-responses",
          credential_revision: 1,
          option_values: { requested: {}, applied: {} },
          limits: {
            context_limit: 100_000,
            input_limit: 50_000,
            output_limit: 4_000,
            supports_tools: true,
          },
          catalog_basis: {},
          price_basis: null,
          billing_route: "api",
        },
        endpoint: "https://provider.test/v1",
        usageRevision: "1",
        pack: (req: { messages: unknown }) => ({
          body: { input: req.messages },
          wire_bytes: JSON.stringify(req.messages).length,
          opaque_bytes: 0,
        }),
        available: async () => true,
        invoke,
      },
      turnInputs: {
        first: () => Promise.resolve(ok(null)),
        steering: () => Promise.resolve(ok([])),
        settled: () => Promise.resolve(ok(undefined)),
      },
      tools: {
        listed: [],
        context: () =>
          ({
            listed: [],
            core: () => {
              const grant = opts.activeGrant();
              return Promise.resolve(
                ok({
                  share:
                    grant !== null
                      ? {
                          share_id: grant,
                          session: SES,
                          message: MSG,
                          turn: TRN,
                          state: "active",
                          app_name: "Demo",
                          process_name: "Demo",
                          title: "Demo",
                          invoked: false,
                        }
                      : null,
                }),
              );
            },
            gate: { check: () => Promise.resolve(ok({ kind: "run" })) },
            questions: { ask: () => Promise.resolve(ok([])) },
          }) as never,
      },
      events: { publish() {}, output() {} },
    } as never);

    const ports = {
      ...corePorts,
      stop: async () => ({ stopped: false as const }),
      inputs: async () =>
        ok({
          request: [
            { kind: "text" as const, text: "check attachment" },
            {
              kind: "image" as const,
              media_type: "image/png",
              data_base64: "USER_ATTACH_PNG",
            },
          ],
          steering: [],
        }),
      context: async () =>
        ok({
          prompt: {
            workspace_kind_prompt: "test",
            tools: [],
            instructions: {
              global: "",
              home: "",
              project: "",
              app: "",
              agent: "",
              files: {},
            },
            memory: { global: "", workspace: "", agent: "" },
            skills: [],
            workspace: { text: "", agents: [] },
            limits: {
              context_limit: 100_000,
              input_limit: 50_000,
              output_limit: 4_000,
            },
            reserved_output: 4_000,
          },
          session: { compaction: null, messages: [] },
          notices: [],
          keep() {},
        }),
      checkpoint: async () => {},
      answer: async () => ok(undefined),
      finish: async () => ok({ finished: true as const }),
    };

    const state: LoopState = {
      deps: {
        clock,
        timeZone: "UTC",
        wait: async () => "elapsed",
        random: () => 0.5,
        ports,
      },
      input: {
        turn: TRN,
        session: SES,
        limits: { stall_ms: 60_000 },
        elapsed: { active_ms: 0, stall_ms: 0, checkpoint_at: null },
        attempts: 0,
      },
      limiter: new TurnLimiter({
        limits: { stall_ms: 60_000 },
        elapsed: { active_ms: 0, stall_ms: 0, checkpoint_at: null },
        attempts: 0,
        nowMs: clock.nowMs,
      }),
      pause: { begin() {}, end() {} },
      control: new AbortController(),
      flags: { stop: null, providerRevoked: false },
      modelCalls: new Set(),
      history: opts.history,
      windowSources: opts.windowSources,
      dated: true,
      closing: null,
      partialRun: 0,
      partialFailure: null,
      emptyRun: 0,
      repeat: null,
      anchor: null,
      sessionTokens: null,
      opening: null,
      overflowRecoveries: 0,
      dropImages: false,
      midTurnCompactions: 0,
      compactNext: false,
      facts: { changes: [], unexecuted: [], unknown_effects: [] },
    };

    await runTurn(state);
    return { wireRequests, persistedInputs };
  }

  // 1) 정상 동일 grant(nws_1): 최종 wire 송신에는 원본 포함 + 영속 model_call_input에는 원본 없음 + 일반 사용자 첨부/도구 보존
  {
    const { wireRequests, persistedInputs } = await runOfflineModelTurn({
      activeGrant: () => "nws_1",
      ...(await issuedHistory()),
    });
    assert.strictEqual(wireRequests.length, 1);
    assert.ok(wireRequests[0]!.body.includes("LIVE_WINDOW_PNG"));
    assert.ok(wireRequests[0]!.body.includes("USER_ATTACH_PNG"));
    assert.ok(wireRequests[0]!.body.includes("REGULAR_TOOL_PNG"));
    assert.ok(wireRequests[0]!.body.includes("REGULAR_TOOL_DATA"));
    assert.strictEqual(persistedInputs.length, 1);
    assert.ok(!persistedInputs[0]!.includes("LIVE_WINDOW_PNG"));
    assert.ok(!persistedInputs[0]!.includes("Private Window"));
    assert.ok(!persistedInputs[0]!.includes("wref_nws_1_1_0"));
    assert.ok(persistedInputs[0]!.includes("USER_ATTACH_PNG"));
    assert.ok(persistedInputs[0]!.includes("REGULAR_TOOL_PNG"));
  }

  // 2~7) 출처 누락, JSON 파싱 실패, placeholder+잔류 이미지, 고아 이미지, 유효/무효 혼재, grant A+B 혼재:
  //      현재 활성 공유(nws_1)가 살아 있어도 절대 보충하지 않고 비원본 안전 진행 + 일반 첨부/도구 보존
  const invalidCases: Array<{ label: string; extra: HistoryMessage[] }> = [
    {
      label: "missing share_id",
      extra: [
        {
          role: "assistant",
          parts: [
            { kind: "tool_use", id: "w1", name: "window.observe", input: {} },
          ],
        },
        {
          role: "user",
          parts: [
            {
              kind: "tool_result",
              id: "w1",
              text: '{"content":{"window_title":"NoGrant Window","buttons":[{"ref":"wref_nws_1_1_0","name":"Pay"}]}}',
            },
            {
              kind: "tool_result_image",
              id: "w1",
              media_type: "image/png",
              data_base64: "UNATTRIBUTED_WINDOW_PNG",
            },
          ],
        },
      ],
    },
    {
      label: "corrupt JSON",
      extra: [
        {
          role: "assistant",
          parts: [
            { kind: "tool_use", id: "w1", name: "window.observe", input: {} },
          ],
        },
        {
          role: "user",
          parts: [
            {
              kind: "tool_result",
              id: "w1",
              text: '{"content":{"share_id":"nws_1","window_title":"Corrupt',
            },
            {
              kind: "tool_result_image",
              id: "w1",
              media_type: "image/png",
              data_base64: "UNATTRIBUTED_WINDOW_PNG",
            },
          ],
        },
      ],
    },
    {
      label: "placeholder with leftover image",
      extra: [
        {
          role: "assistant",
          parts: [
            { kind: "tool_use", id: "w1", name: "window.observe", input: {} },
          ],
        },
        {
          role: "user",
          parts: [
            { kind: "tool_result", id: "w1", text: OMITTED_RESULT },
            {
              kind: "tool_result_image",
              id: "w1",
              media_type: "image/png",
              data_base64: "UNATTRIBUTED_WINDOW_PNG",
            },
          ],
        },
      ],
    },
    {
      label: "orphan tool_result_image",
      extra: [
        {
          role: "user",
          parts: [
            {
              kind: "tool_result_image",
              id: "orphan_call_id",
              media_type: "image/png",
              data_base64: "UNATTRIBUTED_WINDOW_PNG",
            },
          ],
        },
      ],
    },
    {
      label: "mixed valid and invalid blocks",
      extra: [
        {
          role: "assistant",
          parts: [
            { kind: "tool_use", id: "w1", name: "window.observe", input: {} },
            {
              kind: "tool_use",
              id: "w2",
              name: "window.click_button",
              input: { ref: "wref_nws_1_1_0" },
            },
          ],
        },
        {
          role: "user",
          parts: [
            {
              kind: "tool_result",
              id: "w1",
              text: '{"content":{"share_id":"nws_1","window_title":"ValidBlock"}}',
            },
            {
              kind: "tool_result_image",
              id: "w1",
              media_type: "image/png",
              data_base64: "UNATTRIBUTED_WINDOW_PNG",
            },
            {
              kind: "tool_result",
              id: "w2",
              text: EPHEMERAL_WINDOW_RESULT,
            },
          ],
        },
      ],
    },
    {
      label: "mixed grant A and grant B",
      extra: [
        {
          role: "assistant",
          parts: [
            { kind: "tool_use", id: "w1", name: "window.observe", input: {} },
            { kind: "tool_use", id: "w2", name: "window.observe", input: {} },
          ],
        },
        {
          role: "user",
          parts: [
            {
              kind: "tool_result",
              id: "w1",
              text: '{"content":{"share_id":"nws_1","window_title":"WindowA"}}',
            },
            {
              kind: "tool_result",
              id: "w2",
              text: '{"content":{"share_id":"nws_2","window_title":"WindowB"}}',
            },
            {
              kind: "tool_result_image",
              id: "w2",
              media_type: "image/png",
              data_base64: "UNATTRIBUTED_WINDOW_PNG",
            },
          ],
        },
      ],
    },
  ];

  for (const tc of invalidCases) {
    const { wireRequests, persistedInputs } = await runOfflineModelTurn({
      activeGrant: () => "nws_1",
      history: [...baseRegularHistory(), ...tc.extra],
    });
    assert.strictEqual(wireRequests.length, 1, tc.label);
    const wire = wireRequests[0]!.body;
    assert.ok(
      !wire.includes("UNATTRIBUTED_WINDOW_PNG"),
      `${tc.label}: png leaked`,
    );
    assert.ok(!wire.includes("NoGrant Window"), `${tc.label}: title leaked`);
    assert.ok(
      !wire.includes("ValidBlock"),
      `${tc.label}: mixed valid block leaked`,
    );
    assert.ok(!wire.includes("WindowA"), `${tc.label}: grant A leaked`);
    assert.ok(!wire.includes("WindowB"), `${tc.label}: grant B leaked`);
    assert.ok(!wire.includes("wref_nws_1_1_0"), `${tc.label}: ref leaked`);
    assert.ok(wire.includes("USER_ATTACH_PNG"), `${tc.label}: user image lost`);
    assert.ok(
      wire.includes("REGULAR_TOOL_PNG"),
      `${tc.label}: regular tool image lost`,
    );
    assert.ok(
      wire.includes("REGULAR_TOOL_DATA"),
      `${tc.label}: regular tool data lost`,
    );
    assert.ok(
      !persistedInputs[0]!.includes("UNATTRIBUTED_WINDOW_PNG"),
      tc.label,
    );
  }

  // 8) 명시적 grant A → B 교체 및 연속 retry(503 → 철회 → 503 → 타 grant nws_2 → 200):
  //    attempt 1만 nws_1 원본을 보내고 retry #1·#2는 원본 없이 전송한다.
  {
    let currentGrant: string | null = "nws_1";
    const { wireRequests } = await runOfflineModelTurn({
      activeGrant: () => currentGrant,
      ...(await issuedHistory()),
      transport: async (_req, callIndex) => {
        if (callIndex === 1) {
          currentGrant = null;
          return ok({
            status: 503,
            headers: new Headers({ "content-type": "application/json" }),
            stream: null,
            json: '{"error":{"message":"temporary"}}',
          });
        }
        if (callIndex === 2) {
          currentGrant = "nws_2";
          return ok({
            status: 503,
            headers: new Headers({ "content-type": "application/json" }),
            stream: null,
            json: '{"error":{"message":"temporary"}}',
          });
        }
        return ok({
          status: 200,
          headers: new Headers({ "content-type": "text/event-stream" }),
          stream: sseOk(),
          json: null,
        });
      },
    });
    assert.strictEqual(wireRequests.length, 3);
    assert.ok(wireRequests[0]!.body.includes("LIVE_WINDOW_PNG"));
    assert.ok(!wireRequests[1]!.body.includes("LIVE_WINDOW_PNG"));
    assert.ok(!wireRequests[2]!.body.includes("LIVE_WINDOW_PNG"));
    assert.ok(wireRequests[2]!.body.includes("USER_ATTACH_PNG"));
    assert.ok(wireRequests[2]!.body.includes("REGULAR_TOOL_DATA"));
  }
});

test("실제 message-commands + afterCommit + wrapNativeWindowWriter + NativeWindowManager 통합 회귀: 기존 ID 재처리·보조 조회 실패·충돌/실패·타 turn은 공유와 승인을 보존하고 신규 활성 turn steer만 취소한다", async () => {
  const db = new DatabaseSync(":memory:");
  for (const step of [
    LEDGER_SCHEMA_STEPS[0]!,
    ...conversationTestSteps,
    ...turnSchemaSteps,
    TURN_FAILURE_SCHEMA_STEP,
    ...revertSchemaSteps,
    CARRY_STEERING_STEP,
  ]) {
    db.exec(step.sql);
  }
  const sql = createSql(db, () => db.isOpen);
  const connection = {
    sql,
    exec: (statement: string) => db.exec(statement),
    inTransaction: () => db.isTransaction,
    failed: () => !db.isOpen,
    fault: () => db.close(),
  } as LedgerConnection;

  let fakeMs = 1_700_000_000_000;
  const clock = {
    now: () => new Date((fakeMs += 1000)).toISOString(),
    nowMs: () => (fakeMs += 1000),
  };
  let seed = 1;
  const ids = createIdSource({
    clock,
    random: {
      fill(bytes: Uint8Array) {
        for (let i = 0; i < bytes.length; i += 1) bytes[i] = (seed + i) & 0xff;
        seed += 1;
      },
    },
  });

  const SES = "ses_0000000000000000000000000a" as Id<"ses">;
  const TRN_PREV = "trn_00000000000000000000000001" as Id<"trn">;
  const TRN_CUR = "trn_00000000000000000000000002" as Id<"trn">;
  const MSG_OLD_STEER = "msg_00000000000000000000000001" as Id<"msg">;
  const MSG_SHARE = "msg_00000000000000000000000002" as Id<"msg">;
  const MSG_NEW_STEER = "msg_00000000000000000000000003" as Id<"msg">;
  const MSG_NO_TURN = "msg_00000000000000000000000004" as Id<"msg">;
  const MSG_RACE_PREV = "msg_00000000000000000000000005" as Id<"msg">;

  sql.run(
    `insert into sessions (id, agent, lifecycle, created_seq, state_seq)
     values (?, 'lophn_home', 'open', 1, 1)`,
    [SES],
  );
  const queue = createQueue();
  const starter = createTurnStarter({ queue });
  const apply = createQueueApplier({ queue, publish() {} });
  const transport = createLophnInputTransport({
    record() {
      throw new Error("expected a human message");
    },
  });
  let failRouter = false;
  const commands = createMessageCommands({
    router: {
      route(tx, input) {
        const put = transport.deliver(
          tx,
          { transport: "lophn", session: SES } as never,
          {
            ...input,
            call: null,
            reply: null,
            outcome: null,
            event: null,
            notice: null,
            unattended: false,
          },
        );
        if (!put.ok) return put;
        return failRouter
          ? err({ code: "unavailable", message: "router queue failed" })
          : ok({ session: SES });
      },
    },
    directory: {
      find: (_tx, s) =>
        s === SES
          ? ({
              id: SES,
              agent: "lophn_home",
              accepting: true,
              runs_on: null,
            } as never)
          : null,
      app: () => null,
    },
  });
  const sendCmd = commands.send;
  const collector = createAfterCommitCollector();
  const limits = { stall_ms: 60000 };
  const turns = createTurnCommands({
    turnLimits: () => ok(limits),
    publish: publishAfterCommit,
  });
  const definitions = new Map(
    [sendCmd, turns.start, turns.finish].map((cmd) => [
      cmd.route.name,
      collector.declared(cmd),
    ]),
  );
  const machine: AuthenticatedContext = {
    ...LOCAL_USER,
    actor: "machine",
    principal: "machine:test",
    scope: {
      operations: [turns.start.route.name, turns.finish.route.name],
      targets: {},
    },
  };
  const realInnerWriter: Writer = {
    command: async (who, envelope) => {
      const done = await collector.run(() =>
        executeCommand(
          connection,
          {
            clock,
            ids,
            ports: [collector.registration],
            registerBlobRef: ({ source, ...ref }) =>
              ok({
                ...ref,
                hash:
                  source.kind === "prepared"
                    ? source.blob.hash
                    : source.reference.hash,
              }),
            call: () => {
              throw new Error("unexpected nested command");
            },
            checkCredential: (ctx) => ok(ctx),
          },
          definitions,
          who,
          envelope,
        ),
      );
      if (done.ok) apply(done.value.after_commit ?? []);
      return done;
    },
    readResult: async () => ok(null),
    close: async () => db.close(),
  };

  const approvals = createApprovals({
    appAccessOf: async () =>
      ok({ reached: false, slug: "none", skills: [], mayDeploy: false }),
    permissionRules: (ws) =>
      permissionRuleLayers(DEFAULT_PERMISSION_RULES_SETTING, ws),
    bus: { publish() {} },
    clock,
    ids,
  });

  const WIN = {
    hwnd: "0x2001",
    pid: 5100,
    process_start_time: "133500000000000001",
    process_name: "DemoApp",
    app_name: "Demo App",
    class_name: "Form",
    title: "Demo App",
  };
  const BTN = {
    runtime_id: [42, 1],
    automation_id: "btnRun",
    name: "Run",
    class_name: "Button",
    tree_path: [0],
  };
  let backendInvokes = 0;
  const backend: NativeWindowBackend = {
    list: async () => ok({ available: true, windows: [WIN] }),
    observe: async () =>
      ok({
        window_title: WIN.title,
        screenshot_png_base64: "iVBORw0KGgo=",
        screenshot_sha256: "b".repeat(64),
        buttons: [BTN],
        non_invokable_button_count: 0,
      }),
    verify: async () => ok({ window_title: WIN.title, control_name: BTN.name }),
    invoke: async () => {
      backendInvokes += 1;
      return {
        ok: true,
        dispatched: true,
        window_title: WIN.title,
        control_name: BTN.name,
      };
    },
  };

  let unavailable = false;
  const verifyActiveTurnRequest = async (
    session: string,
    turn: string,
    message: string,
    body: string,
  ): Promise<Result<void>> =>
    unavailable
      ? err({ code: "unavailable", message: "temporary snapshot failure" })
      : verifyLedgerTurnRequest(sql, session, turn, message, body);
  const manager = createNativeWindowManager({
    backend,
    approvals,
    ids,
    redact: (t) => t,
    sessionEligibility: () => ok({ eligible: true }),
    requireConfirmedSend: true,
    verifyActiveTurnRequest,
  });

  // 보조 조회(readMessageRow)를 의도적으로 실패/누락 상태로 전환할 수 있게 한다.
  let lookupMode: "fail" | "missing" | "read" = "read";
  const wrappedWriter = wrapNativeWindowWriter(realInnerWriter, {
    service: manager,
    readMessageRow: (session, message) => {
      if (lookupMode === "read") {
        const row = sql.get(
          "select from_kind, delivery, body, created_seq from messages where id = ? and session = ?",
          [message, session],
        );
        return ok(
          row && {
            from_kind: String(row.from_kind),
            delivery: String(row.delivery),
            body: String(row.body),
            created_seq: Number(row.created_seq),
          },
        );
      }
      return lookupMode === "fail"
        ? err({ code: "unavailable", message: "snapshot read failed" })
        : ok(undefined);
    },
  });

  async function start(turn: Id<"trn">, message: Id<"msg">) {
    assert.equal(starter.next()?.input.message, message);
    const started = await realInnerWriter.command(machine, {
      command: turns.start.route.name,
      input: {
        session: SES,
        id: turn,
        input_message: message,
        basis: "a".repeat(64),
        limits,
        mode: "attended",
      },
      idempotency_key: turn,
      compare: {},
      prepared: [],
    });
    assert.ok(started.ok, JSON.stringify(started));
    assert.equal(starter.began(SES, message)?.message, message);
    manager.onTurnStarted(SES, turn, message, "attended");
  }
  const first = "msg_00000000000000000000000006";
  const received = await wrappedWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      session: SES,
      id: first,
      content: [{ type: "text", text: "first" }],
      delivery: "next_turn",
      refs: [],
    },
    idempotency_key: first,
    compare: {},
    prepared: [],
  });
  assert.ok(received.ok);
  await start(TRN_PREV, first);

  // 0) 이전 turn(TRN_PREV)에서 기존 steer 메시지(MSG_OLD_STEER)를 미리 1회 접수해 둔다.
  const seededSteer = await wrappedWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      id: MSG_OLD_STEER,
      session: SES,
      content: [{ type: "text", text: "earlier steer" }],
      delivery: "steer",
      refs: [],
    },
    idempotency_key: "idem_old_steer_1",
    compare: {},
    prepared: [],
  });
  assert.ok(seededSteer.ok, JSON.stringify(seededSteer));

  db.exec("create table model_calls(id text primary key, turn text)");
  sql.run("insert into model_calls values ('mcl_1',?)", [TRN_PREV]);
  assert.ok(
    takeSteering({ sql } as never, { messages: [MSG_OLD_STEER], call: "mcl_1" })
      .ok,
  );
  queue.settleSteering(SES, 1);

  // 이전 turn의 응답이 새 turn에 도착해도 새 공유를 취소하지 않는다.
  const delayed: (() => ReturnType<Writer["command"]>)[] = [];
  async function delayResponse(id: string, delivery: string) {
    const envelope = {
      command: sendMessage.name,
      input: {
        session: SES,
        id,
        content: [{ type: "text", text: id }],
        delivery: "steer",
        refs: [],
      },
      idempotency_key: id,
      compare: {},
      prepared: [],
    };
    const done = await realInnerWriter.command(LOCAL_USER, envelope);
    assert.ok(done.ok, JSON.stringify(done));
    assert.equal(
      sql.get("select delivery from messages where id = ?", [id])?.delivery,
      delivery,
    );
    assert.equal(
      done.value.after_commit?.some(
        (action) => action.topic === STEER_ACCEPTED_TOPIC,
      ) ?? false,
      delivery === "steer",
    );
    const late = wrapNativeWindowWriter(
      { ...realInnerWriter, command: async () => done },
      {
        service: manager,
        readMessageRow: () => ok(undefined),
      },
    );
    delayed.push(() => late.command(LOCAL_USER, envelope));
  }
  const listed = await manager.list();
  assert.strictEqual(listed.ok, true);
  if (!listed.ok) throw new Error("list failed");
  const sh = await manager.share({
    session: SES,
    message: MSG_SHARE,
    window_id: listed.value.windows[0]!.window_id,
  });
  assert.strictEqual(sh.ok, true);
  const sharedSend = await wrappedWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      session: SES,
      id: MSG_SHARE,
      content: [{ type: "text", text: "check this window" }],
      delivery: "next_turn",
      refs: [],
    },
    idempotency_key: MSG_SHARE,
    compare: {},
    prepared: [],
  });
  assert.ok(sharedSend.ok, JSON.stringify(sharedSend));
  await delayResponse(MSG_RACE_PREV, "steer");
  assert.equal(queue.pendingSteering(SES)[0]?.message, MSG_RACE_PREV);
  const finished = await realInnerWriter.command(machine, {
    command: turns.finish.route.name,
    input: {
      turn: TRN_PREV,
      outcome: { kind: "completed", reason: "answer_completed" },
      result: "c".repeat(64),
    },
    idempotency_key: "finish_prev",
    compare: { state_seq: "1" },
    prepared: [],
  });
  assert.ok(finished.ok, JSON.stringify(finished));
  starter.ended(SES);
  manager.onTurnEnded(SES, TRN_PREV);
  assert.deepEqual(
    sql.get("select delivery,turn from messages where id=?", [MSG_OLD_STEER]),
    { delivery: "steer", turn: TRN_PREV },
  );
  assert.deepEqual(
    sql.get("select delivery,turn from messages where id=?", [MSG_RACE_PREV]),
    { delivery: "next_turn", turn: null },
  );
  assert.ok(
    sql.get("select 1 from checkpoints where message=?", [MSG_RACE_PREV]),
  );
  assert.equal(queue.find(SES, MSG_RACE_PREV)?.delivery, "next_turn");
  await delayResponse(MSG_NO_TURN, "next_turn");
  await start(TRN_CUR, MSG_SHARE);
  const status = () =>
    resolveAgentWindowStatus({
      session: SES,
      turn: TRN_CUR,
      activeTurnBinding: manager.activeTurnBinding,
      verifyActiveTurnRequest,
      unshare: manager.unshare,
    });
  const active = await status();
  assert.ok(active);
  const boundHash = manager.activeTurnBinding(SES, TRN_CUR)?.bodyHash;
  assert.ok(boundHash);
  const obs = await manager.observe({ session: SES, turn: TRN_CUR });
  assert.strictEqual(obs.ok, true);
  if (!obs.ok) throw new Error("observe failed");

  const invokeP = manager.invoke(
    {
      session: SES,
      turn: TRN_CUR,
      tool_call: "tcl_00000000000000000000000001" as Id<"tcl">,
      ref: obs.value.buttons[0]!.ref,
    },
    { agent: "lophn_home", workspace: null, mode: "full", context: "attended" },
  );
  // 승인 카드가 열릴 때까지 microtask 대기
  for (let i = 0; i < 10 && approvals.turnRequests(SES).length === 0; i += 1) {
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.strictEqual(approvals.turnRequests(SES).length, 1);

  const pending = approvals.turnRequests(SES)[0]!;
  unavailable = true;
  assert.equal(await status(), null);
  const blocked = await manager.observe({ session: SES, turn: TRN_CUR });
  assert.ok(!blocked.ok && blocked.error.code === "unavailable");
  assert.equal(backendInvokes, 0);
  assert.equal(manager.status(SES)?.share_id, active.share_id);
  assert.equal(approvals.turnRequests(SES)[0]?.id, pending.id);
  unavailable = false;
  assert.equal((await status())?.share_id, active.share_id);

  // 1) 같은 message ID 재처리 (기존 idempotency_key) + 보조 조회 실패 -> 공유·승인 유지
  lookupMode = "fail";
  const r1 = await wrappedWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      id: MSG_OLD_STEER,
      session: SES,
      content: [{ type: "text", text: "earlier steer" }],
      delivery: "steer",
      refs: [],
    },
    idempotency_key: "idem_old_steer_1",
    compare: {},
    prepared: [],
  });
  assert.ok(r1.ok && r1.value.replayed);
  assert.strictEqual(manager.status(SES)?.state, "active");
  assert.strictEqual(approvals.turnRequests(SES).length, 1);

  // 2) 같은 message ID 재처리 (새 idempotency_key -> message-commands writeHuman replay) + 보조 조회 실패/누락 -> 공유·승인 유지
  for (const mode of ["fail", "missing"] as const) {
    lookupMode = mode;
    const r2 = await wrappedWriter.command(LOCAL_USER, {
      command: sendMessage.name,
      input: {
        id: MSG_OLD_STEER,
        session: SES,
        content: [{ type: "text", text: "earlier steer" }],
        delivery: "steer",
        refs: [],
      },
      idempotency_key: `idem_old_steer_replay_${mode}`,
      compare: {},
      prepared: [],
    });
    assert.ok(r2.ok && !r2.value.replayed);
    assert.strictEqual(manager.status(SES)?.state, "active", mode);
    assert.strictEqual(approvals.turnRequests(SES).length, 1, mode);
  }

  // 3) 기존 message ID에 다른 본문(conflict) 및 router 실패(rollback) -> 공유·승인 유지
  const rConflict = await wrappedWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      id: MSG_OLD_STEER,
      session: SES,
      content: [{ type: "text", text: "different body conflict" }],
      delivery: "steer",
      refs: [],
    },
    idempotency_key: "idem_conflict",
    compare: {},
    prepared: [],
  });
  assert.ok(!rConflict.ok && rConflict.error.code === "conflict");
  assert.strictEqual(manager.status(SES)?.state, "active");
  assert.strictEqual(approvals.turnRequests(SES).length, 1);

  failRouter = true;
  const rRollback = await wrappedWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      id: MSG_NEW_STEER,
      session: SES,
      content: [{ type: "text", text: "will rollback" }],
      delivery: "steer",
      refs: [],
    },
    idempotency_key: "idem_rollback",
    compare: {},
    prepared: [],
  });
  failRouter = false;
  assert.ok(!rRollback.ok && rRollback.error.code === "unavailable");
  assert.strictEqual(manager.status(SES)?.state, "active");
  assert.strictEqual(approvals.turnRequests(SES).length, 1);

  assert.equal((await status())?.share_id, active.share_id);
  assert.equal(queue.pendingSteering(SES).length, 0);
  for (const response of delayed) {
    assert.ok((await response()).ok);
    assert.strictEqual(manager.status(SES)?.state, "active");
    assert.strictEqual(approvals.turnRequests(SES).length, 1);
  }

  lookupMode = "fail";
  const rNewSteer = await wrappedWriter.command(LOCAL_USER, {
    command: sendMessage.name,
    input: {
      id: MSG_NEW_STEER,
      session: SES,
      content: [{ type: "text", text: "real new steer for active turn" }],
      delivery: "steer",
      refs: [],
    },
    idempotency_key: "idem_real_new_steer",
    compare: {},
    prepared: [],
  });
  assert.strictEqual(rNewSteer.ok, true);
  assert.equal(queue.pendingSteering(SES)[0]?.message, MSG_NEW_STEER);
  const revoked = verifyLedgerTurnRequest(
    sql,
    SES,
    TRN_CUR,
    MSG_SHARE,
    boundHash,
  );
  assert.ok(!revoked.ok && revoked.error.code === "forbidden");
  assert.strictEqual(manager.status(SES), null);
  assert.strictEqual(approvals.turnRequests(SES).length, 0);
  const invRes = await invokeP;
  assert.strictEqual(invRes.ok, false);
  if (!invRes.ok) assert.strictEqual(invRes.error.code, "forbidden");
  assert.strictEqual(backendInvokes, 0);
  db.close();
});
