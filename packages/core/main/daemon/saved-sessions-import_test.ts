import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createIdSource,
  manualClock,
  seededRandom,
} from "../../../base/mod.ts";
import {
  cardOf,
  importSavedSessions,
  insertRecord,
  resolveHarnessId,
  savedSessionsFolder,
} from "../../agent-sessions/mod.ts";
import { openConnection } from "../../storage/ledger/mod.ts";
import { applyMigrations } from "../../storage/migration/mod.ts";
import { TEAMS, WIRINGS } from "./assembly.ts";
import { assemble } from "./registration.ts";

const PROJECT = "prj_00000000000000000000000001";
const saved = (external: string, extra: Record<string, unknown> = {}) => ({
  harness: "claude",
  external_session: external,
  project: PROJECT,
  folder_ref: `${PROJECT}_0`,
  cwd: "/work/repo",
  title: "fix the build",
  name: null,
  pinned: false,
  started_at: 1000,
  last_at: 2000,
  harness_account: null,
  ...extra,
});

// Recent JSON은 사람이 이어 가던 대화의 기록이다. 들여오다 기록을 잃거나, 이미 있는 팀원 행 옆에 같은 대화의 둘째 기록을 만들면 안 되고,
// 읽지 못하는 파일은 그대로 남아야 한다.
test("Recent JSON은 같은 harness id의 기존 행에는 카드만 채우고 없는 것은 새 기록으로 들여오며, 비었거나 읽지 못하는 파일은 지우지 않는다", async () => {
  const wirings = WIRINGS.map((make) => make());
  const assembled = assemble(TEAMS, {});
  assert.ok(assembled.ok);
  const steps = [
    ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
    ...assembled.value.schemaSteps,
    ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
  ];
  const root = await mkdtemp(join(tmpdir(), "saved-sessions-import-"));
  try {
    const migrated = await applyMigrations(join(root, "lophn.db"), steps, {
      clock: manualClock(0),
    });
    assert.ok(migrated.ok);
    const folder = savedSessionsFolder(root);
    await mkdir(folder, { recursive: true });
    const write = (name: string, body: string) =>
      writeFile(join(folder, name), body);
    await write(
      `${PROJECT}.json`,
      JSON.stringify({
        sessions: [
          saved("cli-1", { name: "my name", pinned: true }),
          saved("cli-9"),
        ],
      }),
    );
    await write(
      "home.json",
      JSON.stringify({ sessions: [saved("cli-h", { project: "home" })] }),
    );
    await write(
      "prj_00000000000000000000000002.json",
      JSON.stringify({ sessions: [] }),
    );
    await write("prj_00000000000000000000000003.json", "{ not json");

    const db = openConnection(join(root, "lophn.db"));
    assert.ok(db.ok);
    try {
      // GUI 탭 팀원이던 기존 행이다.
      insertRecord(db.value.sql, {
        id: "ses_member",
        harness: "claude-code",
        harness_id: "cli-1",
        project: PROJECT,
        worktree_id: null,
        account: null,
        origin: "created",
        at: 500,
      });
      const ids = createIdSource({
        clock: manualClock(0),
        random: seededRandom(1),
      });
      for (let run = 0; run < 2; run += 1) {
        assert.ok((await importSavedSessions(root, db.value, ids)).ok);
      }
      const count = (table: string) =>
        Number(
          db.value.sql.get(`select count(*) as n from ${table}`, [])?.["n"],
        );
      assert.equal(count("sessions"), 3);
      assert.equal(
        resolveHarnessId(db.value.sql, "claude-code", "cli-1"),
        "ses_member",
      );
      const member = cardOf(db.value.sql, "ses_member");
      assert.equal(member?.name, "my name");
      assert.equal(member?.pinned, true);
      assert.equal(member?.cwd, "/work/repo");
      assert.equal(member?.last_at, 2000);
      const fresh = resolveHarnessId(db.value.sql, "claude-code", "cli-9");
      assert.ok(fresh !== null && fresh !== "ses_member");
      assert.equal(cardOf(db.value.sql, fresh)?.title, "fix the build");
      const home = resolveHarnessId(db.value.sql, "claude-code", "cli-h");
      assert.equal(cardOf(db.value.sql, home!)?.project, "home");
    } finally {
      db.value.close();
    }
    assert.equal(existsSync(join(folder, `${PROJECT}.json`)), false);
    assert.equal(existsSync(join(folder, "home.json")), false);
    assert.equal(
      existsSync(join(folder, "prj_00000000000000000000000002.json")),
      true,
    );
    assert.equal(
      existsSync(join(folder, "prj_00000000000000000000000003.json")),
      true,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
