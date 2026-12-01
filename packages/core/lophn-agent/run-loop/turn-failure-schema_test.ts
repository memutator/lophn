import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { manualClock } from "../../../base/mod.ts";
import { TEAMS, WIRINGS } from "../../main/daemon/assembly.ts";
import { assemble } from "../../main/daemon/registration.ts";
import { applyMigrations } from "../../storage/migration/mod.ts";
import { TURN_FAILURE_SCHEMA_STEP } from "./turn-failure-schema.ts";

// 끝난 turn은 사람의 기록이다. 원인 칸을 더하는 step이 끝난 turn의 결과를 바꾸거나, 옛 원인 한 줄을 잃거나, 끝난 turn을 다시 열 수 있게
// 두면 안 된다.
test("turns.failure step은 옛 원인 한 줄을 원인으로 옮기고, session에 가장 늦게 끝난 turn을 남기며, 끝난 turn은 여전히 바뀌지 않는다", async () => {
  const wirings = WIRINGS.map((make) => make());
  const assembled = assemble(TEAMS, {});
  assert.ok(assembled.ok);
  const steps = [
    ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
    ...assembled.value.schemaSteps,
    ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
  ];
  const mine = steps.findIndex(
    (step) => step.id === TURN_FAILURE_SCHEMA_STEP.id,
  );
  assert.equal(mine, steps.length - 1);
  const root = await mkdtemp(join(tmpdir(), "turn-failure-"));
  const path = join(root, "ledger.db");
  const clock = manualClock(Date.UTC(2026, 0, 1));
  try {
    const before = await applyMigrations(path, steps.slice(0, mine), {
      clock,
    });
    assert.ok(before.ok);
    const db = new DatabaseSync(path);
    const turn = (
      id: string,
      session: string,
      finished: string,
      kind: string,
      reason: string,
      facts: string | null,
    ) =>
      db
        .prepare(
          `insert into turns (id, session, input_message, state, basis, started_at, limits, mode, finished_at,
             outcome_kind, outcome_reason, result, result_facts, state_seq)
           values (?, ?, ?, 'finished', ?, ?, '{}', 'attended', ?, ?, ?, ?, ?, 1)`,
        )
        .run(
          id,
          session,
          `msg_${id}`,
          "a".repeat(64),
          "2026-01-01T00:00:00.000Z",
          finished,
          kind,
          reason,
          "b".repeat(64),
          facts,
        );
    db.exec(`
      insert into sessions (id, agent, created_seq, state_seq) values ('ses_a', 'lophn', 1, 1);
      insert into sessions (id, agent, created_seq, state_seq) values ('ses_b', 'lophn', 2, 2);`);
    turn(
      "trn_1",
      "ses_a",
      "2026-01-01T00:01:00.000Z",
      "completed",
      "answer_completed",
      null,
    );
    turn(
      "trn_2",
      "ses_a",
      "2026-01-01T00:02:00.000Z",
      "failed",
      "configuration_unavailable",
      JSON.stringify({
        failure_detail: "the pinned account waits for its limit",
      }),
    );
    const outcomes = db
      .prepare(
        "select id, outcome_kind, outcome_reason, result from turns order by id",
      )
      .all();
    db.close();

    const after = await applyMigrations(path, steps, { clock });
    assert.ok(after.ok);
    const next = new DatabaseSync(path);
    try {
      assert.deepEqual(
        next
          .prepare(
            "select id, outcome_kind, outcome_reason, result from turns order by id",
          )
          .all(),
        outcomes,
      );
      const moved = next
        .prepare("select failure, result_facts from turns where id = 'trn_2'")
        .get() as { failure: string; result_facts: string | null };
      assert.equal(moved.result_facts, null);
      assert.match(
        (JSON.parse(moved.failure) as { message: string }).message,
        /the pinned account waits for its limit/,
      );
      const last = next
        .prepare("select id, last_turn from sessions order by id")
        .all() as { id: string; last_turn: string | null }[];
      assert.deepEqual(JSON.parse(last[0]!.last_turn!), {
        turn: "trn_2",
        outcome: "failed",
        at: "2026-01-01T00:02:00.000Z",
        failure: JSON.parse(moved.failure),
      });
      assert.equal(last[1]!.last_turn, null);
      assert.throws(() =>
        next.exec(
          "update turns set outcome_reason = 'internal' where id = 'trn_1'",
        ),
      );
    } finally {
      next.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
