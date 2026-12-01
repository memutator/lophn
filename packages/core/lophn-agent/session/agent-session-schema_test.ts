import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { manualClock } from "../../../base/mod.ts";
import {
  currentHarnessId,
  resolveHarnessId,
} from "../../agent-sessions/mod.ts";
import { TEAMS, WIRINGS } from "../../main/daemon/assembly.ts";
import { assemble } from "../../main/daemon/registration.ts";
import { applyMigrations } from "../../storage/migration/mod.ts";
import { AGENT_SESSION_SCHEMA_STEP_ID } from "./agent-session-schema.ts";

// session 행과 그 harness session id는 사람의 data다. 표를 다시 짓는 step이 id를 잃거나, 같은 id를 가진 행이 둘이라고 기동이 막히면 안 된다.
test("harness-ids step은 member 행의 harness_session을 사슬 첫 고리로 옮기고 그 id로 기록을 찾는다", async () => {
  const wirings = WIRINGS.map((make) => make());
  const assembled = assemble(TEAMS, {});
  assert.ok(assembled.ok);
  const steps = [
    ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
    ...assembled.value.schemaSteps,
    ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
  ];
  const mine = steps.findIndex(
    (step) => step.id === AGENT_SESSION_SCHEMA_STEP_ID,
  );
  // 그 뒤에 `in-tab`(칸 이름 바꾸기), `sessions.turn-state`(마지막 결과, 보류), `turns.failure`(turn 원인) step이 붙는다.
  assert.equal(mine, steps.length - 4);
  const root = await mkdtemp(join(tmpdir(), "harness-ids-"));
  const path = join(root, "ledger.db");
  const clock = manualClock(Date.UTC(2026, 0, 1));
  try {
    const before = await applyMigrations(path, steps.slice(0, mine), { clock });
    assert.ok(before.ok);
    const db = new DatabaseSync(path);
    db.exec(`
      insert into sessions (id, agent, created_seq, state_seq) values ('ses_plain', 'lophn', 1, 1);
      insert into sessions (id, agent, created_seq, state_seq, harness, harness_session, harness_gui)
        values ('ses_member', 'coding_claude', 2, 2, 'claude-code', 'cli-1', 1);
      -- 보관한 팀원을 다시 열어 같은 CLI session의 행이 둘이다.
      insert into sessions (id, agent, created_seq, state_seq, harness, harness_session, harness_gui, lifecycle)
        values ('ses_old', 'coding_codex', 3, 3, 'codex', 'cli-2', 1, 'archived'),
               ('ses_new', 'coding_codex', 4, 4, 'codex', 'cli-2', 1, 'open');`);
    const before_rows = db
      .prepare(
        "select id, agent, harness, harness_gui as in_tab, lifecycle, created_seq, state_seq from sessions order by created_seq",
      )
      .all();
    const triggersBefore = JSON.stringify(
      db
        .prepare(
          "select name from sqlite_master where type = 'trigger' and tbl_name = 'sessions' order by name",
        )
        .all(),
    );
    db.close();

    const after = await applyMigrations(path, steps, { clock });
    assert.ok(after.ok);
    const next = new DatabaseSync(path);
    const sql = {
      get: (query: string, params: readonly (string | number)[]) =>
        next.prepare(query).get(...params) as never,
    };
    // 행은 하나도 잃지 않고 trigger도 그대로다.
    assert.deepEqual(
      next
        .prepare(
          "select id, agent, harness, in_tab, lifecycle, created_seq, state_seq from sessions order by created_seq",
        )
        .all(),
      before_rows,
    );
    assert.equal(
      JSON.stringify(
        next
          .prepare(
            "select name from sqlite_master where type = 'trigger' and tbl_name = 'sessions' order by name",
          )
          .all(),
      ),
      triggersBefore,
    );
    assert.deepEqual(next.prepare("pragma foreign_key_check").all(), []);
    // 옛 id는 사슬 첫 고리(created)이고 그 id로 기록을 찾는다.
    assert.equal(resolveHarnessId(sql, "claude-code", "cli-1"), "ses_member");
    assert.equal(currentHarnessId(sql, "ses_member"), "cli-1");
    assert.equal(
      next
        .prepare(
          "select seq, origin from session_harness_ids where session = 'ses_member'",
        )
        .get()?.["origin"],
      "created",
    );
    assert.equal(currentHarnessId(sql, "ses_plain"), null);
    // 같은 id를 가진 행이 둘이면 열린 새 행이 id를 갖고, 옛 행은 id 없이 남는다.
    assert.equal(resolveHarnessId(sql, "codex", "cli-2"), "ses_new");
    assert.equal(currentHarnessId(sql, "ses_old"), null);
    next.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
