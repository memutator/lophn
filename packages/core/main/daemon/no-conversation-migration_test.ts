import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { manualClock } from "../../../base/mod.ts";
import { applyMigrations } from "../../storage/migration/mod.ts";
import { TEAMS, WIRINGS } from "./assembly.ts";
import { assemble } from "./registration.ts";

// 옛 ledger의 conversation 답 방식은 새 뜻으로 옮겨진다: 열려 있던 agent 보낸 conversation call은 closed로 닫히고, 나머지는 none이 된다.
// 사람의 ledger를 잃거나 열리지 않게 하는 step이라 낸 행의 모양이 그대로인지(끝난 행 불변 trigger가 산다)까지 본다.
test("옛 conversation call과 메시지가 새 뜻으로 옮겨지고 불변 trigger는 그대로 산다", async () => {
  const wirings = WIRINGS.map((make) => make());
  const assembled = assemble(TEAMS, {});
  assert.ok(assembled.ok);
  const steps = [
    ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
    ...assembled.value.schemaSteps,
    ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
  ];
  const mine = steps.findIndex((step) => step.id === "router.no-conversation");
  assert.ok(mine > 0);
  const root = await mkdtemp(join(tmpdir(), "no-conversation-"));
  const path = join(root, "ledger.db");
  const clock = manualClock(Date.UTC(2026, 0, 1));
  try {
    const before = await applyMigrations(path, steps.slice(0, mine), { clock });
    assert.ok(before.ok);
    const db = new DatabaseSync(path);
    db.exec(
      `insert into sessions (id, agent, created_seq, state_seq) values ('ses_a', 'lophn', 1, 1), ('ses_b', 'lophn', 2, 2)`,
    );
    const call = (id: string, reply: string, state: string) =>
      db.exec(`insert into agent_calls (call, from_session, "to", receiver_session, reply, state, created_at, state_at${state === "failed" ? ", fail_reason" : ""})
        values ('${id}', 'ses_a', '{}', 'ses_b', '${reply}', '${state}', 't', 't'${state === "failed" ? ", 'closed'" : ""})`);
    call("cal_open_talk", "conversation", "accepted");
    call("cal_done_talk", "conversation", "done");
    call("cal_open_result", "result", "accepted");
    // 이미 가져간 열린 conversation은 닫힌 것이 아니라 끝난(done) call이다. 닫힌 call의 아직 내지 않은 mail은 지운다.
    call("cal_taken_talk", "conversation", "accepted");
    db.exec(
      "update agent_calls set consumed = 1 where call = 'cal_taken_talk'",
    );
    for (const [id, call] of [
      ["mal_1", "cal_open_talk"],
      ["mal_2", "cal_open_result"],
    ]) {
      db.exec(`insert into mail_outbox (id, peer, seq, call, kind, mail, sent_at, expires_at)
        values ('${id}', 'mch_x', ${id === "mal_1" ? 1 : 2}, '${call}', 'call', '{"reply":"conversation"}', 't', 't')`);
    }
    db.exec(`insert into messages (id, session, from_kind, from_ref, call, reply, body, created_seq, created_at, state_seq)
      values ('msg_talk', 'ses_b', 'agent', 'ses_a', 'cal_open_talk', 'conversation', '${"a".repeat(64)}', 1, 't', 1)`);
    db.close();

    const after = await applyMigrations(path, steps, { clock });
    assert.ok(after.ok, JSON.stringify(after));

    const next = new DatabaseSync(path);
    const row = (id: string) =>
      next
        .prepare(
          "select reply, state, fail_reason from agent_calls where call = ?",
        )
        .get(id);
    assert.deepStrictEqual(
      { ...row("cal_open_talk") },
      { reply: "none", state: "failed", fail_reason: "closed" },
    );
    assert.deepStrictEqual(
      { ...row("cal_done_talk") },
      { reply: "none", state: "done", fail_reason: null },
    );
    assert.deepStrictEqual(
      { ...row("cal_taken_talk") },
      { reply: "none", state: "done", fail_reason: null },
    );
    // 닫힌 call의 mail은 지우고 열려 있는 call의 mail은 reply만 바꿔 남긴다.
    assert.deepStrictEqual(
      next
        .prepare(
          "select id, json_extract(mail, '$.reply') as reply from mail_outbox",
        )
        .all()
        .map((one) => ({ ...one })),
      [{ id: "mal_2", reply: "none" }],
    );
    // 이어 가는 결과 call은 건드리지 않는다.
    assert.deepStrictEqual(
      { ...row("cal_open_result") },
      { reply: "result", state: "accepted", fail_reason: null },
    );
    assert.equal(
      next.prepare("select reply from messages where id = 'msg_talk'").get()?.[
        "reply"
      ],
      "none",
    );
    // 끝난 call과 확정된 메시지는 다시 바뀌지 않는다.
    assert.throws(() =>
      next.exec(
        "update agent_calls set state = 'accepted' where call = 'cal_open_talk'",
      ),
    );
    assert.throws(() =>
      next.exec("update messages set reply = 'result' where id = 'msg_talk'"),
    );
    next.close();
  } finally {
    await rm(root, { recursive: true });
  }
});
