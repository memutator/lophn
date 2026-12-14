import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import type { Sql } from "../../../protocol/server/mod.ts";
import { createTurnCommands } from "../run-loop/commands.ts";
import { interruptRunningTurns } from "../run-loop/interrupt.ts";
import { createQueue } from "../run-loop/queue.ts";
import { QUEUE_PUT_TOPIC } from "../run-loop/topics.ts";
import { TURN_FAILURE_SCHEMA_STEP } from "../run-loop/turn-failure-schema.ts";
import { publishAfterCommit } from "../run-loop/turn-events.ts";
import {
  createLophnInputTransport,
  createQueueApplier,
  createTurnStarter,
  createTurnSource,
} from "../run-loop/work.ts";
import { CARRY_STEERING_STEP, turnSchemaSteps } from "../run-loop/schema.ts";
import { revertSchemaSteps } from "./rewind/mod.ts";
import { err, ok } from "../../../base/mod.ts";
import { createAfterCommitCollector } from "../../storage/ledger/after-commit.ts";
import { createTurnDriver } from "../run-loop/driver.ts";
import { createTurnCredentials } from "../run-loop/credentials.ts";
import type { LoopEnd, TurnInputs } from "../run-loop/ports.ts";
import type { RequestContext, Tx } from "../../../protocol/server/mod.ts";
import {
  createMessageCommands,
  hasUnstartedSessionMessages,
  restoredInput,
  unstartedMessages,
} from "./message-commands.ts";
import { editQueuedCommand } from "./queued-edit.ts";
import { removeQueuedCommand } from "./queued-remove.ts";
import { moveQueuedCommand } from "./queued-move.ts";
import { receivedParts } from "../run-loop/input-text.ts";
import { loadMessage, receivedMessageOf, takeSteering } from "./model.ts";
import { conversationTestSteps } from "./test-steps.ts";

function setup(legacy = false) {
  const db = new DatabaseSync(":memory:");
  for (const step of [
    ...conversationTestSteps,
    ...turnSchemaSteps,
    ...revertSchemaSteps,
    TURN_FAILURE_SCHEMA_STEP,
  ]) {
    db.exec(step.sql);
  }
  if (!legacy) db.exec(CARRY_STEERING_STEP.sql);
  const sql: Sql = {
    run: (query, params) => db.prepare(query).run(...params),
    get: (query, params) => db.prepare(query).get(...params) as never,
    all: (query, params) => db.prepare(query).all(...params) as never,
  };
  const hash = "0".repeat(64);
  let seq = 0;
  const session = (id: string, forked: boolean, lifecycle = "open") =>
    sql.run(
      `insert into sessions (id, agent, lifecycle, forked_from_session,
         forked_from_through_seq, created_seq, state_seq)
       values (?, 'lophn', ?, ?, ?, 1, 1)`,
      [id, lifecycle, forked ? "ses_origin" : null, forked ? 1 : null],
    );
  const message = (
    id: string,
    sessionId: string,
    turn: string | null,
    from = "human",
    unattended = 0,
    shell = 0,
    delivery = "next_turn",
  ) => {
    seq += 1;
    sql.run(
      `insert into messages (id, session, from_kind, from_ref, turn, unattended, shell, delivery,
         body, created_seq, created_at, state_seq)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '2026-10-17T00:00:00.000Z', ?)`,
      [
        id,
        sessionId,
        from,
        from === "human" ? null : "ses_x",
        turn,
        unattended,
        shell,
        delivery,
        hash,
        seq,
        seq,
      ],
    );
  };
  return { db, sql, session, message };
}

// 재시작 때 queue에 되돌릴 입력을 가른다. 틀리면 Fork한 session마다 재시작할 때 옛 이력이 새 turn(model 호출)이 되거나, 줄에 서 있던 agent의
// call이 사라진다.
test("재시작 때 되돌리는 입력은 turn이 가져가지 않은 것만(보낸 쪽은 가리지 않는다)이고 Fork 복사본은 뺀다", () => {
  const { sql, session, message } = setup();
  session("ses_plain", false);
  message("m_taken", "ses_plain", "trn_1");
  message("m_queued", "ses_plain", null);
  message("m_call", "ses_plain", null, "agent");
  session("ses_archived", false, "archived");
  message("m_archived", "ses_archived", null);
  session("ses_fork", true);
  message("m_copy", "ses_fork", null);
  message("m_own_taken", "ses_fork", "trn_2");
  message("m_own_queued", "ses_fork", null);
  session("ses_fork_idle", true);
  message("m_copy_only", "ses_fork_idle", null);

  assert.deepStrictEqual(
    unstartedMessages(sql).map((item) => item.id),
    ["m_queued", "m_call", "m_own_queued"],
  );
  // agent reply 등 turn이 아직 소비하지 않은 세션 입력을 감지하고 shell·fork 복사본·닫힌 세션은 제외한다.
  assert.equal(hasUnstartedSessionMessages(sql, "ses_plain"), true);
  assert.equal(hasUnstartedSessionMessages(sql, "ses_archived"), false);
  assert.equal(hasUnstartedSessionMessages(sql, "ses_fork"), true);
  assert.equal(hasUnstartedSessionMessages(sql, "ses_fork_idle"), false);

  session("ses_reply_only", false);
  message("m_prev", "ses_reply_only", "trn_1");
  message("m_shell", "ses_reply_only", null, "human", 0, 1);
  assert.equal(hasUnstartedSessionMessages(sql, "ses_reply_only"), false);
  message("m_agent_reply", "ses_reply_only", null, "agent");
  assert.equal(hasUnstartedSessionMessages(sql, "ses_reply_only"), true);
});

test("일반·fork에서 이월 전후 재시작과 migration이 대기 순서를 보존하고 입력을 한 번만 소비한다", async () => {
  for (const fork of [false, true]) {
    for (const migration of ["current", "before_r", "after_r"]) {
      for (const interrupted of [false, true]) {
        await run(fork, migration, interrupted);
      }
    }
  }

  async function run(fork: boolean, migration: string, interrupted: boolean) {
    const legacy = migration !== "current";
    const { db, sql, session, message } = setup(legacy);
    try {
      db.exec(`create table events(seq integer primary key);
            create table tool_calls(id text, turn text, state text, outcome text, result text, finished_at text, state_seq integer);`);
      const tx = {
        sql,
        now: () => "2026-10-17T00:00:00.000Z",
      } as unknown as Tx;
      const who = {
        actor: "machine",
        principal: "machine:test",
      } as RequestContext;
      const limits = { stall_ms: 60000 };
      const turns = createTurnCommands({ turnLimits: () => ok(limits) });
      const ses = "ses_queue";
      session(ses, fork);
      if (fork) {
        message("msg_old_shell", ses, "trn_origin", "human", 0, 1);
        message("msg_copy", ses, null);
        message("msg_copy_steer", ses, null, "human", 0, 0, "steer");
      }
      let queue = createQueue();
      let starter = createTurnStarter({ queue });
      function receive(id: string, delivery: "next_turn" | "steer") {
        message(id, ses, null, "human", 0, 0, delivery);
        if (delivery === "next_turn")
          sql.run("insert into checkpoints(message,session) values (?,?)", [
            id,
            ses,
          ]);
        const input = restoredInput(
          receivedMessageOf(loadMessage({ sql }, id)!),
          [],
        );
        assert.ok(input);
        queue.put(ses, { ...input, delivery });
      }
      const waiting = () =>
        queue.list(ses).map((input) => {
          assert.ok(input.message);
          return input.message;
        });
      function restart(expected: string[]) {
        queue = createQueue();
        starter = createTurnStarter({ queue });
        const apply = createQueueApplier({ queue, publish() {} });
        for (const pending of unstartedMessages(sql)) {
          const input = restoredInput(pending, []);
          assert.ok(input);
          apply([
            {
              topic: QUEUE_PUT_TOPIC,
              data: { session: pending.session, input, at: pending.created_at },
            },
          ]);
        }
        assert.deepEqual(waiting(), expected);
        assert.equal(
          hasUnstartedSessionMessages(sql, ses),
          expected.length > 0,
        );
      }
      async function begin(id: `trn_${string}`, input: `msg_${string}`) {
        assert.equal(starter.next()?.input.message, input);
        const started = await turns.start.handle(
          tx,
          who,
          {
            id,
            session: ses,
            input_message: input,
            basis: "a".repeat(64),
            limits,
            mode: "attended",
          },
          {},
        );
        assert.ok(started.ok, JSON.stringify(started));
        assert.equal(starter.began(ses, input)?.message, input);
      }
      async function finish(turn: `trn_${string}`) {
        const finished = await turns.finish.handle(
          tx,
          who,
          {
            turn,
            outcome: { kind: "completed", reason: "answer_completed" },
            result: "b".repeat(64),
          },
          { state_seq: "1" },
        );
        assert.ok(finished.ok, JSON.stringify(finished));
      }
      receive("msg_first", "next_turn");
      if (!legacy) restart(["msg_first"]);
      await begin("trn_one", "msg_first");
      receive("msg_x", "steer");
      receive("msg_r", "next_turn");
      receive("msg_y", "steer");
      message("msg_taken", ses, "trn_one", "human", 0, 0, "steer");
      // 재시작 때는 migration이 먼저 돌고 Router가 아직 running인 turn을 닫는다.
      if (migration === "before_r" && interrupted)
        db.exec(CARRY_STEERING_STEP.sql);
      async function end() {
        if (interrupted)
          assert.deepEqual(
            interruptRunningTurns(tx, undefined, "restarted"),
            ok(1),
          );
        else await finish("trn_one");
      }
      const beforeEnd = () => [
        loadMessage({ sql }, "msg_x")?.delivery,
        sql.get("select message from checkpoints where message='msg_x'", []),
      ];
      const before = beforeEnd();
      db.exec("begin");
      await end();
      db.exec("rollback");
      assert.deepEqual(beforeEnd(), before);
      db.exec("begin");
      await end();
      db.exec("commit");
      starter.ended(ses);
      assert.deepEqual(waiting(), ["msg_r", "msg_x", "msg_y"]);
      if (migration !== "after_r") {
        if (legacy && !interrupted) db.exec(CARRY_STEERING_STEP.sql);
        // 과거에는 이월 시각이 없어서 접수 순서 X R Y를 복구한다.
        restart(legacy ? ["msg_x", "msg_r", "msg_y"] : waiting());
        for (const direction of ["up", "down"] as const) {
          if (legacy && direction === "up") continue;
          const moved = await moveQueuedCommand().handle(
            tx,
            who,
            { session: ses, message: "msg_x", direction },
            {},
          );
          assert.ok(moved.ok);
          assert.ok(queue.move(ses, "msg_x", direction));
          restart(waiting());
        }
      }
      await begin("trn_r", "msg_r");
      if (migration === "after_r" && interrupted)
        db.exec(CARRY_STEERING_STEP.sql);
      if (interrupted)
        assert.deepEqual(
          interruptRunningTurns(tx, undefined, "restarted"),
          ok(1),
        );
      else await finish("trn_r");
      if (migration === "after_r" && !interrupted)
        db.exec(CARRY_STEERING_STEP.sql);
      if (fork)
        assert.equal(loadMessage({ sql }, "msg_copy_steer")?.delivery, "steer");
      restart(["msg_x", "msg_y"]);
      receive("msg_later", "next_turn");
      restart(["msg_x", "msg_y", "msg_later"]);
      for (const suffix of ["x", "y", "later"] as const) {
        await begin(`trn_${suffix}`, `msg_${suffix}`);
        await finish(`trn_${suffix}`);
        starter.ended(ses);
        restart(waiting());
      }
      restart([]);
      assert.equal(sql.get("select count(*) as n from turns", [])?.n, 5);
    } finally {
      db.close();
    }
  }
});

function queueFixture(fork: boolean) {
  const { db, sql, session, message } = setup();
  const ses = "ses_00000000000000000000000001";
  const msg = (n: number) => `msg_${String(n).padStart(26, "0")}` as const;
  const first = msg(1),
    applied = msg(2),
    x = msg(3),
    r = msg(4),
    z = msg(5),
    y = msg(6),
    before = msg(7),
    between = msg(8),
    after = msg(9);
  session(ses, fork);
  if (fork) message("msg_copy", ses, null);
  db.exec(`create table events(seq integer primary key);
      create table model_calls(id text primary key, turn text);
      insert into model_calls values ('mcl_1','trn_00000000000000000000000001');
      create table tool_calls(id text, turn text, state text, outcome text, result text, finished_at text, state_seq integer);`);
  const collector = createAfterCommitCollector();
  const tx = {
    sql,
    now: () => "2026-10-17T00:00:00.000Z",
    registerBlobRef: () => ok(undefined),
    port: () => collector.registration.create(tx),
  } as unknown as Tx;
  const who = {
    actor: "machine",
    principal: "machine:test",
  } as RequestContext;
  const user = { actor: "user", principal: "user:test" } as RequestContext;
  const limits = { stall_ms: 60000 };
  const turns = createTurnCommands({
    turnLimits: () => ok(limits),
    publish: publishAfterCommit,
  });
  const transport = createLophnInputTransport({
    record() {
      throw Error("expected a human message");
    },
  });
  const { send } = createMessageCommands({
    directory: {
      find: () => ({ accepting: true, runs_on: null }) as never,
      app: () => null,
    },
    router: {
      route(tx, input) {
        const done = transport.deliver(
          tx,
          { transport: "lophn", session: ses } as never,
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
        return done.ok ? ok({ session: ses }) : done;
      },
    },
  });
  let queue = createQueue();
  let starter = createTurnStarter({ queue });
  const received = new Map<string, boolean>();
  const apply = () =>
    createQueueApplier({
      queue,
      publish(event) {
        if (event.type === "MessageReceived")
          received.set(event.payload.message, event.payload.steer);
      },
    });
  const list = () => queue.list(ses).map((x) => x.message);
  const stored = () => unstartedMessages(sql).map((row) => row.id);
  async function write(work: () => unknown, rollback = false, defer = false) {
    const result = await collector.run(async () => {
      db.exec("begin");
      const done = (await work()) as { ok: boolean };
      assert.ok(done.ok, JSON.stringify(done));
      db.exec(rollback ? "rollback" : "commit");
      return rollback
        ? err({ code: "conflict", message: "rollback" })
        : ok({
            result: done,
            replayed: false,
            first_seq: null,
            last_seq: null,
          });
    });
    if (!result.ok) {
      assert.ok(rollback);
      return;
    }
    const committed = result.value.after_commit ?? [];
    const deliver = () => apply()(committed);
    if (!defer) deliver();
    return deliver;
  }
  const receive = (id: string, delivery: "next_turn" | "steer" = "next_turn") =>
    write(() =>
      send.handle(
        tx,
        user,
        {
          id,
          session: ses,
          delivery,
          refs: [],
          content: [{ type: "text", text: id }],
        },
        {},
      ),
    );
  const startCommand = (id: string, input: string) =>
    turns.start.handle(
      tx,
      who,
      {
        id,
        session: ses,
        input_message: input,
        basis: "a".repeat(64),
        limits,
        mode: "attended",
      },
      {},
    );
  async function start(id: string, input: `msg_${string}`) {
    assert.equal(starter.next()?.input.message, input);
    await write(() => startCommand(id, input));
    assert.equal(starter.began(ses, input)?.message, input);
  }
  const finish = (turn: string) =>
    turns.finish.handle(
      tx,
      who,
      {
        turn,
        outcome: { kind: "completed", reason: "answer_completed" },
        result: "b".repeat(64),
      },
      { state_seq: "1" },
    );
  const move = moveQueuedCommand();
  const promote = (id: string, turn = "trn_00000000000000000000000001") =>
    move.handle(
      tx,
      who,
      move.route.input.parse({
        session: ses,
        message: id,
        direction: "steer",
        turn,
      }),
      {},
    );
  async function drain(
    expected: readonly `msg_${string}`[],
    lateSteer?: () => void,
  ) {
    assert.deepEqual(list(), expected);
    for (const [i, id] of expected.entries()) {
      queue = createQueue();
      starter = createTurnStarter({ queue });
      for (const row of unstartedMessages(sql)) {
        const input = restoredInput(row, []);
        assert.ok(input);
        apply()([
          {
            topic: QUEUE_PUT_TOPIC,
            data: { session: ses, input, at: row.created_at },
          },
        ]);
      }
      assert.deepEqual(list(), expected.slice(i));
      await start("trn_0000000000000000000000001" + i, id);
      if (i === 0 && lateSteer) {
        lateSteer();
        assert.deepEqual(queue.pendingSteering(ses), []);
        assert.deepEqual(list(), expected.slice(1));
      }
      await write(() => finish("trn_0000000000000000000000001" + i));
      starter.ended(ses);
    }
    assert.deepEqual(stored(), []);
    assert.equal(hasUnstartedSessionMessages(sql, ses), false);
  }
  return {
    db,
    sql,
    tx,
    who,
    ses,
    first,
    applied,
    x,
    r,
    z,
    y,
    before,
    between,
    after,
    queue,
    starter,
    receive,
    received,
    start,
    startCommand,
    finish,
    promote,
    write,
    stored,
    list,
    drain,
    turns,
    limits,
  } as const;
}

test("StartTurn commit부터 인증·began·종료까지 writer가 기록한 turn만 steer를 받고 미반영 입력은 한 번만 복구된다", async () => {
  for (const fork of [false, true]) {
    for (const phase of [
      "finish",
      "interrupt",
      "applied",
      "denied",
      "cancel",
      "early_finish",
      "early_interrupt",
    ]) {
      await run(fork, phase);
    }
  }
  async function run(fork: boolean, phase: string) {
    const {
      db,
      tx,
      who,
      ses,
      queue,
      starter,
      turns,
      limits,
      first,
      x,
      r,
      y,
      before,
      receive,
      received,
      write,
      startCommand,
      finish,
      stored,
      list,
      drain,
    } = queueFixture(fork);
    const turn = "trn_00000000000000000000000001";
    const source = createTurnSource({ queue, starter });
    const opening = Promise.withResolvers<void>();
    const issued = Promise.withResolvers<void>();
    const loop = Promise.withResolvers<LoopEnd>();
    const credentials = createTurnCredentials({
      process: "test",
      operations: [],
      issuer: {
        async issue() {
          opening.resolve();
          await issued.promise;
          return phase === "denied"
            ? err({ code: "unavailable", message: "test" })
            : ok({ token: "test", credential_ref: "test" });
        },
        endBy: () => 0,
      },
    });
    let inputs: TurnInputs | undefined;
    const driver = createTurnDriver({
      source,
      credentials,
      preparer: {
        forget() {},
        async prepare(request) {
          assert.equal(request.input.message, first);
          const basis = "a".repeat(64);
          return ok({
            kind: "ready" as const,
            turn: {
              turn,
              session: ses,
              begin: {
                turn,
                session: ses,
                kind: "home" as const,
                inputMessage: first,
                basis,
                limits,
                mode: "attended" as const,
              },
              async startTurn() {
                await write(() => startCommand(turn, first));
                return ok({ turn, state_seq: "1", basis });
              },
              async closeStarted() {
                if (queue.currentTurn(ses) !== turn) return;
                await write(() =>
                  turns.finish.handle(
                    tx,
                    who,
                    {
                      turn,
                      outcome: {
                        kind: "failed",
                        reason: "configuration_unavailable",
                      },
                      result: "b".repeat(64),
                    },
                    { state_seq: "1" },
                  ),
                );
              },
              loop(_credential: unknown, actual: TurnInputs) {
                inputs = actual;
                return {
                  provider: "test",
                  deps: {} as never,
                  input: {} as never,
                };
              },
            },
          });
        },
      },
      startLoop: () => ({
        done: loop.promise,
        stop() {},
        revoke() {},
        compactNext: () => false,
      }),
    });
    const interrupt = () =>
      interruptRunningTurns(tx, publishAfterCommit, "restarted");
    try {
      await receive(first);
      await write(() => startCommand(turn, first), true);
      assert.equal(queue.isRunning(ses), false);
      await receive(before, "steer");
      assert.equal(received.get(before), false);
      assert.deepEqual(list(), [first, before]);
      const pending = driver.startNext();
      await Promise.race([
        opening.promise,
        pending.then(() => assert.fail("credential did not open")),
      ]);
      assert.equal(queue.currentTurn(ses), turn);
      assert.equal(starter.next(), null);
      assert.deepEqual(list(), [before]);
      const lateSteer = await receive(x, "steer");
      assert.ok(lateSteer);
      await receive(x, "steer");
      await receive(r);
      assert.equal(received.get(x), true);
      assert.deepEqual(
        queue.pendingSteering(ses).map((item) => item.message),
        [x],
      );
      assert.deepEqual(list(), [before, r]);
      assert.deepEqual(stored(), list());
      if (phase === "early_interrupt") await write(interrupt);
      if (phase === "early_finish") await write(() => finish(turn));
      if (phase === "cancel") driver.endAll();
      issued.resolve();
      const started = await pending;
      const expected = [before, r];
      if (phase === "finish" || phase === "interrupt" || phase === "applied") {
        assert.equal(started.kind, "started");
        assert.ok(inputs);
        const firstInput = await inputs.first();
        assert.ok(firstInput.ok && firstInput.value?.message === first);
        await receive(y, "steer");
        const steering = await inputs.steering();
        assert.ok(steering.ok);
        assert.deepEqual(
          steering.value.map((item) => item.id),
          [x, y],
        );
        if (phase === "applied") {
          await write(() => takeSteering(tx, { messages: [x], call: "mcl_1" }));
          await inputs.settled(1);
        } else expected.push(x);
        expected.push(y);
        if (phase === "interrupt") {
          await write(interrupt);
          loop.resolve({ kind: "stopped", reason: "restarted" });
        } else {
          await write(() => finish(turn));
          loop.resolve({
            kind: "finished",
            outcome: { kind: "completed", reason: "answer_completed" },
          });
        }
        await started.done;
      } else {
        assert.equal(started.kind, "not_started");
        assert.equal(started.consumed, true);
        assert.equal(inputs, undefined);
        expected.push(x);
      }
      assert.equal(queue.isRunning(ses), false);
      assert.deepEqual(credentials.live(), []);
      assert.deepEqual(stored(), expected);
      await drain(expected, lateSteer);
    } finally {
      db.close();
    }
  }
});

test("지금 보내기와 직접 steer는 종료 commit에서 같은 순서로 이월되고 늦은 ended와 재시작에도 한 번만 실행된다", async () => {
  for (const fork of [false, true])
    for (const interrupted of [false, true])
      for (const delayed of [false, true])
        await run(fork, interrupted, delayed);

  async function run(fork: boolean, interrupted: boolean, delayed: boolean) {
    const {
      db,
      sql,
      tx,
      who,
      ses,
      first,
      applied,
      x,
      r,
      z,
      y,
      before,
      between,
      after,
      queue,
      starter,
      receive,
      start,
      finish,
      promote,
      write,
      stored,
      list,
      drain,
    } = queueFixture(fork);
    try {
      await receive(first);
      await start("trn_00000000000000000000000001", first);
      await receive(applied);
      await write(() => promote(applied));
      await write(() =>
        takeSteering(tx, { messages: [applied], call: "mcl_1" }),
      );
      assert.equal(
        sql.get("select message from checkpoints where message=?", [applied]),
        undefined,
      );
      // 중단 시 settled가 아직 안 왔더라도 소비한 입력은 다시 넣지 않는다.
      if (!interrupted) queue.settleSteering(ses, 1);
      await receive(x);
      await receive(r);
      await receive(z);
      await write(() => promote(x), true);
      assert.equal(
        (await promote(x, "trn_00000000000000000000000000")).ok,
        false,
      );
      assert.deepEqual(list(), [x, r, z]);
      assert.deepEqual(stored(), list());
      await write(() => promote(x));
      assert.equal((await promote(x)).ok, false);
      const promoted = { session: ses, message: x };
      for (const rejected of [
        await editQueuedCommand().handle(
          tx,
          who,
          { ...promoted, content: [{ type: "text", text: "late edit" }] },
          {},
        ),
        await removeQueuedCommand({
          eraseBlobRefs: () => ok(undefined),
        }).handle(tx, who, promoted, {}),
      ])
        assert.ok(!rejected.ok && rejected.error.code === "conflict");
      assert.deepEqual(stored(), [r, z]);
      await receive(y, "steer");
      await write(() => promote(z));
      const end = () =>
        interrupted
          ? interruptRunningTurns(tx, publishAfterCommit, "restarted")
          : finish("trn_00000000000000000000000001");
      await write(end, true);
      assert.deepEqual(stored(), [r]);
      assert.deepEqual(list(), stored());
      await receive(before);
      const applyEnd = await write(end, false, delayed);
      assert.ok(queue.isRunning(ses));
      assert.equal(starter.next(), null);
      const order = [r, before, x, y, z] as const;
      if (!delayed) assert.deepEqual(list(), order);
      assert.deepEqual(stored(), order);
      // 종료 commit 직후 접수한 입력이 먼저 메모리에 도착하는 경우까지 포함한다.
      await receive(between);
      if (delayed) applyEnd?.();
      assert.deepEqual(list(), [...order, between]);
      assert.deepEqual(list(), stored());
      starter.ended(ses);
      await receive(after);
      const expected = [...order, between, after] as const;
      await drain(expected);
    } finally {
      db.close();
    }
  }
});

// 실패로 닫힌 run의 입력이 켤 때 다시 돌면 attended turn이 생겨 바깥 효과가 두 번 난다.
test("켤 때 unattended 사람 메시지는 queue에 다시 들어가지 않는다. 실패로 닫힌 run의 입력이 다시 돌아 바깥 효과가 두 번 나지 않는다", () => {
  const { sql, session, message } = setup();
  session("ses_run", false);
  message("m_human", "ses_run", null);
  message("m_run", "ses_run", null, "human", 1);

  assert.deepStrictEqual(
    unstartedMessages(sql).map((item) => item.id),
    ["m_human"],
  );
});

// shell 기록이 queue에 들거나 켤 때 되돌아가면 사람이 친 `!`마다 model 호출(turn)이 하나씩 생긴다.
test("RecordShellMessage로 쓴 메시지는 Router에 넣지 않고 켤 때 queue에 되돌리지도 않는다", () => {
  const { sql, session } = setup();
  session("ses_shell", false);
  let routed = 0;
  const published: string[] = [];
  const { shell } = createMessageCommands({
    router: {
      route: () => {
        routed += 1;
        return ok({ session: null });
      },
    },
    directory: {
      find: () => ({ accepting: true, runs_on: null }) as never,
      app: () => null,
    },
    publish: (_tx, event) => published.push(event.type),
  });
  const tx = {
    sql,
    now: () => "2026-10-17T00:00:00.000Z",
    registerBlobRef: () => ok(undefined),
  } as unknown as Tx;
  const ctx = { principal: "user:me", actor: "user" } as RequestContext;
  const done = shell.handle(
    tx,
    ctx,
    {
      id: "msg_shell",
      session: "ses_shell",
      command: "echo hi",
      exit_code: 0,
      timed_out: false,
      stdout: "hi",
      stderr: "",
      truncated: false,
      duration_ms: 3,
    },
    {} as never,
  );

  assert.equal(done instanceof Promise ? false : done.ok, true);
  assert.equal(routed, 0);
  assert.deepStrictEqual(published, ["ShellRan"]);
  assert.deepStrictEqual(unstartedMessages(sql), []);
});

const SES = "ses_01hzzzzzzzzzzzzzzzzzzzzzza";
const CHAT = "msg_01hzzzzzzzzzzzzzzzzzzzzzza";
const VIEW = "msg_01hzzzzzzzzzzzzzzzzzzzzzzb";
// 앱 화면이 보낸 사람 메시지는 이름표만 붙는다. 보낸 쪽은 그대로 사람이고 model이 받는 글(받은 turn과 이력)은 채팅 탭에서 보낸 같은 메시지와 같다.
test("앱 화면이 보낸 메시지는 보낸 앱을 이름표로 얼리고 model이 받는 글은 채팅 탭에서 보낸 것과 같다", () => {
  const { sql, session } = setup();
  session(SES, false);
  const routed: unknown[] = [];
  const { send } = createMessageCommands({
    router: {
      route: (_tx, input) => {
        routed.push(input);
        return ok({ session: null });
      },
    },
    directory: {
      find: () => ({ accepting: true, runs_on: null }) as never,
      app: () => ({ slug: "masup" }),
    },
  });
  const tx = {
    sql,
    now: () => "2026-10-17T00:00:00.000Z",
    registerBlobRef: () => ok(undefined),
  } as unknown as Tx;
  const ctx = { principal: "user:me", actor: "user" } as RequestContext;
  const app = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
  const make = (id: string, via?: string) =>
    send.handle(
      tx,
      ctx,
      {
        id,
        session: SES,
        content: [{ type: "text", text: "go on" }],
        delivery: "next_turn",
        refs: [],
        ...(via === undefined ? {} : { via_app: via }),
      } as never,
      {} as never,
    );
  assert.ok((make(CHAT) as { ok: boolean }).ok);
  assert.ok((make(VIEW, app) as { ok: boolean }).ok);

  const rows = sql.all(
    "select id, from_kind, origin_app from messages order by created_seq",
    [],
  );
  assert.deepStrictEqual(
    rows.map((row) => [row["id"], row["from_kind"], row["origin_app"]]),
    [
      [CHAT, "human", null],
      [VIEW, "human", `${app}|masup`],
    ],
  );
  // Router에는 보낸 쪽 human 그대로 가고 이름표만 따로 간다.
  assert.deepStrictEqual(
    routed.map((input) => [
      (input as { from: unknown }).from,
      (input as { via: unknown }).via,
    ]),
    [
      [{ kind: "human" }, null],
      [{ kind: "human" }, { app, slug: "masup" }],
    ],
  );
  const textOf = (id: string) => {
    const row = loadMessage({ sql }, id)!;
    const received = receivedMessageOf(row);
    assert.deepStrictEqual(received.from, { kind: "human" });
    return JSON.stringify(
      receivedParts(received, [{ type: "text", text: "go on" }]),
    );
  };
  assert.equal(textOf(VIEW), textOf(CHAT));
  assert.deepStrictEqual(receivedMessageOf(loadMessage({ sql }, VIEW)!).via, {
    app,
    slug: "masup",
  });
  // 한 번 쓴 이름표는 바뀌지 않는다.
  assert.throws(() =>
    sql.run("update messages set origin_app = null where id = ?", [VIEW]),
  );
});

// 두 기기가 한 session에 쓸 때 늦게 보낸 쪽이 모르는 사람 메시지를 덮어 이어 말하면 안 된다. 거절하면 아무것도 남지 않아야 한다.
test("다른 기기의 사람 메시지가 seen 뒤에 있으면 보내기는 changed_elsewhere로 끝나고 아무것도 남지 않는다", () => {
  const { sql, session, message } = setup();
  const ses = "ses_01hzzzzzzzzzzzzzzzzzzzzzzc";
  session(ses, false);
  message("msg_01hzzzzzzzzzzzzzzzzzzzzzz1", ses, null);
  // 다른 기기의 `!` 명령은 사람 말이 아니다.
  message("msg_01hzzzzzzzzzzzzzzzzzzzzzz2", ses, null, "human", 0, 1);
  let routed = 0;
  const { send } = createMessageCommands({
    router: {
      route: () => {
        routed += 1;
        return ok({ session: null });
      },
    },
    directory: {
      find: () => ({ accepting: true, runs_on: null }) as never,
      app: () => null,
    },
  });
  const tx = {
    sql,
    now: () => "2026-10-17T00:00:00.000Z",
    registerBlobRef: () => ok(undefined),
  } as unknown as Tx;
  const ctx = { principal: "user:me", actor: "user" } as RequestContext;
  const make = (id: string, seen?: string | null) =>
    send.handle(
      tx,
      ctx,
      {
        id,
        session: ses,
        content: [{ type: "text", text: "go on" }],
        delivery: "next_turn",
        refs: [],
        ...(seen === undefined ? {} : { seen }),
      } as never,
      {} as never,
    ) as {
      ok: boolean;
      error?: { code: string; details?: unknown };
    };
  const count = () =>
    Number(sql.get("select count(*) as n from messages", [])!["n"]);

  // 첫 사람 메시지 뒤에 다른 것이 없다(둘째는 shell): 접수된다.
  const first = "msg_01hzzzzzzzzzzzzzzzzzzzzzz1";
  assert.ok(make("msg_01hzzzzzzzzzzzzzzzzzzzzzz3", first).ok);
  // 방금 접수된 메시지가 이제 seen 뒤에 있다.
  const before = count();
  const stale = make("msg_01hzzzzzzzzzzzzzzzzzzzzzz4", first);
  assert.equal(stale.ok, false);
  assert.equal(stale.error?.code, "conflict");
  assert.deepStrictEqual(stale.error?.details, { reason: "changed_elsewhere" });
  assert.equal(count(), before);
  assert.equal(routed, 1);
  // seen이 마지막 사람 메시지면 접수되고, null은 사람 메시지가 있으니 거절이고, 없으면 검사하지 않는다.
  assert.equal(
    make("msg_01hzzzzzzzzzzzzzzzzzzzzzz4", "msg_01hzzzzzzzzzzzzzzzzzzzzzz3").ok,
    true,
  );
  assert.equal(make("msg_01hzzzzzzzzzzzzzzzzzzzzzz5", null).ok, false);
  assert.equal(make("msg_01hzzzzzzzzzzzzzzzzzzzzzz5").ok, true);
  // 같은 id의 다시 보내기는 자기 메시지에 막히지 않는다.
  assert.equal(make("msg_01hzzzzzzzzzzzzzzzzzzzzzz3", first).ok, true);
  assert.equal(routed, 3);
});
