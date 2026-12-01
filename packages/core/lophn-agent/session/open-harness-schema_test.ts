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

// session 행은 사람의 data다. harness check를 넓히는 표 다시 짓기가 행·trigger를 잃거나 바꾸면 안 되고, plugin runtime 이름이 들어가야 한다.
test("open-harness step은 session 행을 그대로 두고 plugin runtime 이름을 harness로 받는다", async () => {
  const wirings = WIRINGS.map((make) => make());
  const assembled = assemble(TEAMS, {});
  assert.ok(assembled.ok);
  const steps = [
    ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
    ...assembled.value.schemaSteps,
    ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
  ];
  const mine = steps.findIndex(
    (step) => step.id === "lophn-agent.sessions.open-harness",
  );
  assert.ok(mine >= 0);
  const root = await mkdtemp(join(tmpdir(), "open-harness-"));
  const path = join(root, "ledger.db");
  const clock = manualClock(Date.UTC(2026, 0, 1));
  try {
    const before = await applyMigrations(path, steps.slice(0, mine), { clock });
    assert.ok(before.ok);
    const db = new DatabaseSync(path);
    db.exec(`
      insert into sessions (id, agent, created_seq, state_seq) values ('ses_plain', 'lophn', 1, 1);
      insert into sessions (id, agent, created_seq, state_seq, harness, harness_session, harness_gui)
        values ('ses_claude', 'coding_claude', 2, 2, 'claude-code', 'cli-1', 1);
      insert into sessions (id, agent, created_seq, state_seq, harness, title, permission_mode, opener)
        values ('ses_codex', 'coding_codex', 3, 3, 'codex', 'A title', 'ask', 'agent');`);
    const kept = JSON.stringify(
      db.prepare("select * from sessions order by created_seq").all(),
    );
    const triggersBefore = JSON.stringify(
      db
        .prepare(
          "select name from sqlite_master where type = 'trigger' and tbl_name = 'sessions' order by name",
        )
        .all(),
    );
    db.close();

    // 이 step까지만 적용한다(뒤 step이 칸을 바꾼다).
    const after = await applyMigrations(path, steps.slice(0, mine + 1), {
      clock,
    });
    assert.ok(after.ok);
    const next = new DatabaseSync(path);
    assert.equal(
      JSON.stringify(
        next.prepare("select * from sessions order by created_seq").all(),
      ),
      kept,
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

    next.exec(`
      insert into sessions (id, agent, created_seq, state_seq, harness, harness_session, harness_gui)
        values ('ses_plugin', 'agt_x', 4, 4, 'plugin.mine.good', 'cli-9', 1);`);
    assert.throws(() =>
      next.exec(
        "insert into sessions (id, agent, created_seq, state_seq, harness) values ('ses_empty', 'agt_x', 5, 5, '')",
      ),
    );
    // harness는 열 때 정해 바뀌지 않는다.
    assert.throws(() =>
      next.exec(
        "update sessions set harness = 'codex' where id = 'ses_plugin'",
      ),
    );
    next.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
