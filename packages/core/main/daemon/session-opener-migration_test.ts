import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { manualClock } from "../../../base/mod.ts";
import { applyMigrations } from "../../storage/migration/mod.ts";
import { TEAMS, WIRINGS } from "./assembly.ts";
import { assemble } from "./registration.ts";

// root의 형제(도달 규칙)가 session마다 다시 계산한 값에서 흔들리지 않게, 열 때 정한 칸을 옛 ledger의 표시로 채운다. 표시가 하나도 없는
// 것만 사람이 연 root다(job 기록이 지워져도, 옛 call로 열린 것도 사람 root가 되지 않는다).
test("session opener는 옛 session의 남은 표시로 채워지고 그 뒤 바뀌지 않는다", async () => {
  const wirings = WIRINGS.map((make) => make());
  const assembled = assemble(TEAMS, {});
  assert.ok(assembled.ok);
  const steps = [
    ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
    ...assembled.value.schemaSteps,
    ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
  ];
  const mine = steps.findIndex(
    (step) => step.id === "lophn-agent.sessions.opener",
  );
  assert.ok(mine > 0);
  const root = await mkdtemp(join(tmpdir(), "session-opener-"));
  const path = join(root, "ledger.db");
  const clock = manualClock(Date.UTC(2026, 0, 1));
  try {
    const before = await applyMigrations(path, steps.slice(0, mine), { clock });
    assert.ok(before.ok);
    const db = new DatabaseSync(path);
    let seq = 0;
    const open = (id: string, columns: string) => {
      seq += 1;
      const [names, values] = columns === "" ? ["", ""] : columns.split("|");
      db.exec(
        `insert into sessions (id, agent, created_seq, state_seq${names === "" ? "" : `, ${names}`})
         values ('${id}', 'lophn', ${seq}, ${seq}${values === "" ? "" : `, ${values}`})`,
      );
    };
    open("ses_person", "");
    open("ses_called", "called_from_kind, called_from_id|'project', 'prj_x'");
    open("ses_spawned", "spawned_by|'ses_person'");
    open(
      "ses_flow",
      `workflow_origin|'{"project":"prj_x","workflow":"w","instance":"wfi_1","step":"s"}'`,
    );
    open("ses_app", "opened_by_app|'app_x'");
    open("ses_mail", "opened_by_machine|'mch_x'");
    open("ses_job", "");
    open("ses_run", "");
    // 표시가 없으면 첫 메시지를 보낸 쪽이 연 쪽이다.
    let message = 0;
    const first = (
      session: string,
      kind: string,
      ref: string | null,
      step = false,
    ) => {
      message += 1;
      db.exec(
        `insert into messages (id, session, from_kind, from_ref, step_instance, step_name, body, created_seq, created_at, state_seq)
         values ('msg_${message}', '${session}', '${kind}', ${ref === null ? "null" : `'${ref}'`},
           ${step ? "'wfi_1', 's'" : "null, null"}, '${"a".repeat(64)}', ${message}, 't', ${message})`,
      );
    };
    for (const id of [
      "ses_old_call",
      "ses_old_step",
      "ses_old_remote",
      "ses_old_app",
      "ses_old_program",
      "ses_old_human",
    ])
      open(id, "");
    first("ses_old_call", "agent", "ses_person");
    first("ses_old_step", "program", null, true);
    first("ses_old_remote", "remote", "{}");
    first("ses_old_app", "app", "app_x");
    first("ses_old_program", "program", null);
    first("ses_old_human", "human", null);
    first("ses_old_human", "agent", "ses_person");
    db.exec(`insert into job_runs (id, job, due_at, missed_count, state, session, created_at)
      values ('jrn_1', 'job_1', 't', 0, 'done', 'ses_job', 't')`);
    db.exec(`insert into runs (id, kind, target, session_opened, state, created_at, state_seq, session, finished_at)
      values ('run_1', 'agent', '{}', 1, 'done', 't', 1, 'ses_run', 't')`);
    db.close();

    const after = await applyMigrations(path, steps, { clock });
    assert.ok(after.ok, JSON.stringify(after));
    const next = new DatabaseSync(path);
    assert.deepStrictEqual(
      next
        .prepare("select id, opener from sessions order by created_seq")
        .all()
        .map((row) => [row["id"], row["opener"]]),
      [
        ["ses_person", "person"],
        ["ses_called", "agent"],
        ["ses_spawned", "agent"],
        ["ses_flow", "workflow"],
        ["ses_app", "app"],
        ["ses_mail", "machine"],
        ["ses_job", "job"],
        ["ses_run", "run"],
        ["ses_old_call", "agent"],
        ["ses_old_step", "workflow"],
        ["ses_old_remote", "machine"],
        ["ses_old_app", "app"],
        ["ses_old_program", "person"],
        ["ses_old_human", "person"],
      ],
    );
    assert.throws(() =>
      next.exec("update sessions set opener = 'person' where id = 'ses_job'"),
    );
    next.close();
  } finally {
    await rm(root, { recursive: true });
  }
});
