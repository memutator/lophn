import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { manualClock, ok } from "../../../base/mod.ts";
import { OBJECT_KINDS } from "../../../protocol/objects/kinds.ts";
import {
  type RequestContext,
  TargetAuthorization,
  type Tx,
} from "../../../protocol/server/mod.ts";
import { createObjectGraphMain } from "../../object-graph/main.ts";
import { objectGraph } from "../../object-graph/ports.ts";
import { createObjectRegistry } from "../../object-graph/registry.ts";
import { createObjectGraphTx } from "../../object-graph/remove.ts";
import { createProjectCommands } from "../../projects/registry/commands.ts";
import { afterCommit } from "../../storage/ledger/after-commit.ts";
import { createSql } from "../../storage/ledger/sqlite.ts";
import { applyMigrations } from "../../storage/migration/mod.ts";
import { TEAMS, WIRINGS } from "./assembly.ts";
import { OBJECT_DECLARATIONS } from "./object-declarations.ts";
import { assemble } from "./registration.ts";

// 다른 object의 id를 담는 ledger 칸이 선언 없이 생기면 그 object를 지울 때 그 칸이 조용히 남는다(지운 대상을 가리키는 기록). 선언이 먼저고
// 이 test는 선언 없이 object 이름을 가진 칸을 찾아 묻는다. 설정과 file 참조는 칸 이름으로 가릴 수 없어 보지 않는다.

// 참조가 아닌 칸이다. 키는 "<표>.<칸>"이고 값은 이유다. 칸이 없어지면 이 줄도 지워야 한다(낡은 줄이 남지 않게).
const RELEASE =
  "release는 앱의 하위 행이다. 같은 행의 app 칸(또는 release를 가진 표의 app 칸)이 선언돼 앱을 지울 때 같이 지운다";
const KEPT_SESSION =
  "미확인: session을 지워도 남는 기록 칸이다(keep으로 선언하지 않았다)";
const OTHER_MACHINE =
  "다른 컴퓨터의 id도 담는다. 이 컴퓨터가 그 지움을 알 길이 없다(roadmap 정한 것 8)";
const NOT_REFERENCES: Record<string, string> = {
  "acp_items.session": "FK on delete cascade가 session 행과 같이 지운다",
  "ui_surfaces.session": "FK on delete cascade가 session 행과 같이 지운다",
  "annotation_refs.annotation":
    "annotation의 하위 행이다. `deleteAnnotations`가 annotation과 같이 지운다",
  "app_folders.app": "app kind의 erase가 지운다",
  "app_icons.app": "app kind의 erase가 지운다",
  "apps.active_release": "app 자신의 표의 칸이다(그 app의 release)",
  "project_folders.project": "project kind의 erase가 지운다",
  "project_icons.project": "project kind의 erase가 지운다",
  "job_runs.job": "job의 하위 행이다. job kind의 erase(`deleteJob`)가 지운다",
  "session_harness_ids.session":
    "FK on delete cascade가 session 행과 같이 지운다",
  "provider_credential_model_blocks.credential":
    "계정 record의 하위 행(`model_blocks`)이다",
  "annotation_batches.target_kind": "id가 아니라 대상 종류를 가르는 칸이다",
  "annotation_refs.owner_kind": "id가 아니라 소유자 종류를 가르는 칸이다",
  "annotation_refs.owner_id":
    "미확인: session 메시지 id다. session을 지울 때 지우지 않고 annotation sweep이 annotation과 같이 거둔다",
  "blob_refs.owner_kind": "id가 아니라 소유자 종류를 가르는 칸이다",
  "domains.owner_kind": "옛 표다(domain을 걷어냈다). 새 행이 생기지 않는다",
  "domains.owner_id": "옛 표다(domain을 걷어냈다). 새 행이 생기지 않는다",
  "events.subject":
    "고칠 수 없는 event 기록이다. 지운 object를 가리켜도 남는다",
  "follow_up_items.workspace_id":
    "앱이면 `apps.sdk_reviews.app`의 erase가 같이 지운다",
  "memory_entry_changes.owner":
    "미확인: 항목 이력 줄의 주인 범위다. session을 지울 때 `memory_entry_changes.session`이 지운다",
  "revert_items.target":
    "session의 되돌리기 항목이 적은 대상이다. session을 지울 때 같이 지운다",
  "runs.target":
    "미확인: run 기록이 남기는 대상 JSON(agent·앱)이다. run은 기록으로 남는다",
  "sessions.workspace_id":
    "종류에 따라 `lophn-agent.sessions.app`이나 `lophn-agent.sessions.project`가 같이 지운다",
  "notices.project":
    "지난 알림의 workspace id다. project를 지운 뒤에도 알림 기록은 남는다",
  "activation_consents.release": RELEASE,
  "annotations.release": RELEASE,
  "app_data_records.release": RELEASE,
  "app_event_publications.release": RELEASE,
  "app_rewinds.release": RELEASE,
  "app_sync_log.release": RELEASE,
  "invocations.release": RELEASE,
  "flow_sdk_reviews.workflow":
    "workflow 이름이다(옛 칸). id 칸 `workflow_id`가 선언됐다",
  "workflow_instances.workflow":
    "workflow 이름이다(옛 칸). id 칸 `workflow_id`가 선언됐다",
  "folder_events_seen.app": OTHER_MACHINE,
  "folder_held.app": OTHER_MACHINE,
  "folder_reads.app": OTHER_MACHINE,
  "folder_streams.app": OTHER_MACHINE,
  "folder_written.app": OTHER_MACHINE,
  "app_remote_calls.app": "다른 컴퓨터의 앱 id다. " + OTHER_MACHINE,
  "agent_calls.remote_session": "다른 컴퓨터의 session id다. " + OTHER_MACHINE,
  "agent_assignments.agent":
    "옛 표다(정의 file의 `apps`로 옮겼다). 새 행이 생기지 않는다",
  "messages.origin_app":
    "보낼 때의 `<앱 id>|<slug>`를 얼린 이름표다. 앱을 지워도 대화 글은 남는다",
  "rewind_apps.app":
    "session의 되돌리기 기록이 적은 앱이다. 앱을 지워도 남고 session을 지울 때 같이 지운다",
  "coordinator_runs.project":
    "run의 root session이 있는 project다. project를 지우면 그 session이 지워지고, 행은 그 project의 목록으로만 읽혀 남아도 보이지 않는다",
  "coordinator_runs.workflow":
    "시작할 때의 정의 이름을 얼린 글이다(참조는 workflow_id)",
  "runs.job":
    "미확인: job을 지워도 run이 남는 칸이다(keep으로 선언하지 않았다)",
  "app_remote_calls.caller_app":
    "미확인: 앱을 지워도 남는 호출 기록 칸이다(keep으로 선언하지 않았다)",
  "app_remote_calls.session": KEPT_SESSION,
  "agent_calls.from_session": KEPT_SESSION,
  "invocations.session": KEPT_SESSION,
  "session_waits.session": KEPT_SESSION,
  "sdk_reviews.session": KEPT_SESSION,
  "follow_up_items.session": KEPT_SESSION,
  "platform_reviews.session": KEPT_SESSION,
  "flow_sdk_reviews.session": KEPT_SESSION,
  "workflow_instances.editor_session": KEPT_SESSION,
  "workflow_instances.flow_agent":
    "미확인: agent를 가리키는 칸(이름이거나 id)이다",
};

// 실제 기동과 같은 적용기로 빈 DB에 모든 step을 차례로 적용한다(`schema-steps_test.ts`의 `registeredSteps`와 같은 목록).
async function withAppliedDatabase(
  use: (db: DatabaseSync) => void | Promise<void>,
  readOnly = true,
) {
  const wirings = WIRINGS.map((make) => make());
  const assembled = assemble(TEAMS, {});
  assert.ok(assembled.ok);
  const steps = [
    ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
    ...assembled.value.schemaSteps,
    ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
  ];
  const dir = mkdtempSync(join(tmpdir(), "lophn-object-declarations-"));
  const path = join(dir, "ledger.sqlite");
  try {
    const applied = await applyMigrations(path, steps, {
      clock: manualClock(0),
    });
    assert.ok(applied.ok);
    const db = new DatabaseSync(path, { readOnly });
    try {
      await use(db);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// provider 계정은 칸 이름에 `credential`로도 나온다. 어느 kind든 가리킬 수 있는 칸(`workspace_id`, `owner*`, `target*`, `subject`)도 본다.
const candidate = (column: string) =>
  [...OBJECT_KINDS, "credential"].some(
    (kind) =>
      column === kind ||
      column.endsWith(`_${kind}`) ||
      column.endsWith(`_${kind}_id`),
  ) ||
  column === "workspace_id" ||
  column === "subject" ||
  column.startsWith("owner") ||
  column.startsWith("target");

test("ledger의 다른 object id 칸은 모두 참조로 선언되거나 이유와 함께 빠진다", async () => {
  const found = new Set<string>();
  await withAppliedDatabase((db) => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => String(row["name"]));
    for (const table of tables) {
      for (const column of db.prepare(`PRAGMA table_info("${table}")`).all()) {
        if (candidate(String(column["name"]))) {
          found.add(`${table}.${String(column["name"])}`);
        }
      }
    }
  });
  const declared = new Set(
    OBJECT_DECLARATIONS.flatMap((one) => one.references ?? []).map(
      (reference) => `${reference.table}.${reference.column.split(".$")[0]}`,
    ),
  );
  const missing = [...found]
    .filter((key) => !declared.has(key) && !(key in NOT_REFERENCES))
    .sort();
  assert.deepEqual(
    missing,
    [],
    "선언이 없는 칸이다. objects.ts에 참조로 선언하거나 참조가 아니면 NOT_REFERENCES에 이유와 함께 둔다",
  );
  const stale = Object.keys(NOT_REFERENCES)
    .filter((key) => !found.has(key))
    .sort();
  assert.deepEqual(stale, [], "NOT_REFERENCES에 가리키는 칸이 없는 줄이 있다");
});

// 새 ledger나 되돌린 ledger는 지운 일이 없는 것과 같다. 기동 뒤 정리가 폴더·secret·설정이 "없어 보여" 지우면 사람의 data를 잃는다.
test("새 ledger로 기동 뒤 정리를 돌려도 앱 폴더, tool 결과, 계정 폴더, secret, 설정은 그대로다", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lophn-removal-sweep-"));
  try {
    const kept = [
      "apps/app_01hzzzzzzzzzzzzzzzzzzzzzza/source/main.ts",
      "tool-results/ses_01hzzzzzzzzzzzzzzzzzzzzzza/a.json",
      "harness-accounts/claude/hac_01hzzzzzzzzzzzzzzzzzzzzzza/auth.json",
    ];
    for (const path of kept) {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), "x");
    }
    const secrets = new Map([["provider.crd_01hzzzzzzzzzzzzzzzzzzzzzza", "k"]]);
    const registry = createObjectRegistry(OBJECT_DECLARATIONS);
    assert.ok(registry.ok);
    const writes: unknown[] = [];
    const graph = createObjectGraphMain({
      registry: registry.value,
      settings: () =>
        ({
          get: () => ({ app_01hzzzzzzzzzzzzzzzzzzzzzza: "local" }),
        }) as never,
      settingsUpdate: (changes) => {
        writes.push(changes);
        return ok({ rejected: [] });
      },
      publish: () => {},
      clock: { now: () => "t", nowMs: () => 0 },
      newKey: () => "k",
      context: {} as never,
      writer: () => {
        throw new Error("not used");
      },
      log: () => {},
      clearJournal: () => ok(undefined),
      schedule: () => () => {},
    });
    // 지운 object의 정리와 같은 일을 하는 정리다(폴더와 secret을 지운다).
    const cleanup = (
      kind: "app" | "session" | "harness_account" | "provider_account",
      name: string,
      run: (id: string) => void,
    ) =>
      graph.main.cleanup({
        kind,
        name,
        on: "removed",
        run(id) {
          run(id);
          return Promise.resolve(ok(undefined));
        },
      });
    const drop = (path: string) =>
      rmSync(join(dir, path), { recursive: true, force: true });
    cleanup("app", "test.app", (id) => drop(`apps/${id}`));
    cleanup("session", "test.session", (id) => drop(`tool-results/${id}`));
    cleanup("harness_account", "test.hac", (id) =>
      drop(`harness-accounts/claude/${id}`),
    );
    cleanup("provider_account", "test.secret", (id) =>
      secrets.delete(`provider.${id}`),
    );

    await withAppliedDatabase(async (db) => {
      const sql = createSql(db, () => true);
      const swept = await graph.sweepRemovals((fn) => ok(fn(sql)));
      assert.deepEqual(swept, { cleaned: 0, cleared: 0 });
    });
    for (const path of kept) assert.ok(existsSync(join(dir, path)), path);
    assert.equal(secrets.size, 1);
    assert.deepEqual(writes, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("project delete checks revision and graph blockers, then removes only its own data", async () => {
  await withAppliedDatabase((db) => {
    const project = "prj_00000000000000000000000001";
    const other = "prj_00000000000000000000000002";
    const sql = createSql(db, () => true);
    const registry = createObjectRegistry(OBJECT_DECLARATIONS);
    assert.ok(registry.ok);
    const pushed: unknown[] = [];
    const tx = {
      sql,
      now: () => "2026-12-01T00:00:00.000Z",
      port(key: unknown) {
        if (key === objectGraph) return createObjectGraphTx(tx, registry.value);
        if (key === TargetAuthorization) return () => ok(undefined);
        assert.equal(key, afterCommit);
        return { push: (_topic: string, data: unknown) => pushed.push(data) };
      },
    } as unknown as Tx;
    const command = createProjectCommands().delete;
    const context: RequestContext = {
      principal: "user",
      actor: "user",
      scope: { operations: [], targets: {} },
      conditions: {},
      credential_ref: "user",
    };
    const remove = (base_revision: string) =>
      command.handle(tx, context, { project }, { base_revision });
    const inTransaction = (run: () => void) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        run();
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    };

    sql.run(
      "INSERT INTO projects (id, name, title, purpose, revision, status, identity) VALUES (?, 'one', 'One', '', '2', 'active', 'pri_00000000000000000000000001'), (?, 'two', 'Two', '', '1', 'active', 'pri_00000000000000000000000002')",
      [project, other],
    );
    sql.run(
      "INSERT INTO project_folders (project, position, path, description) VALUES (?, 0, '/work/one', ''), (?, 0, '/work/two', '')",
      [project, other],
    );
    sql.run(
      "INSERT INTO project_icons (project, content_type, data) VALUES (?, 'image/png', 'AA==')",
      [project],
    );
    sql.run("INSERT INTO project_worktree_settings (project_id) VALUES (?)", [
      project,
    ]);
    const addSession = (id: string, workspace: string) =>
      sql.run(
        `INSERT INTO sessions (id, agent, project, workspace_kind, workspace_id, created_seq, state_seq)
       VALUES (?1, 'lophn_home', ?2, 'project', ?2, 1, 1)`,
        [id, workspace],
      );
    addSession("ses_00000000000000000000000001", project);
    addSession("ses_00000000000000000000000002", other);
    sql.run(
      "INSERT INTO workflow_definitions (id, project, name) VALUES ('wfl_1', ?, 'one'), ('wfl_2', ?, 'two')",
      [project, other],
    );
    sql.run(
      `INSERT INTO workflow_instances (id, project, workflow, input, state, participants, steps, started_by, created_at, state_seq)
       VALUES ('wfi_1', ?, 'one', '', 'running', '{}', '[]', '{}', '2026-12-01', 1)`,
      [project],
    );

    inTransaction(() => {
      assert.deepEqual(remove("2"), {
        ok: false,
        error: {
          code: "conflict",
          message: "archive the project before deleting it",
        },
      });
      sql.run("UPDATE projects SET status = 'archived' WHERE id = ?", [
        project,
      ]);
      const stale = remove("1");
      assert.ok(!stale.ok && stale.error.code === "conflict");
      const blocked = remove("2");
      assert.ok(!blocked.ok && blocked.error.code === "conflict");
      assert.equal(pushed.length, 0);
      assert.equal(
        db.prepare("SELECT count(*) AS count FROM sessions").get()?.["count"],
        2,
      );
      assert.equal(
        db
          .prepare("SELECT count(*) AS count FROM workflow_definitions")
          .get()?.["count"],
        2,
      );
    });

    inTransaction(() => {
      sql.run(
        "UPDATE workflow_instances SET state = 'stopped', finished_at = '2026-12-01' WHERE id = 'wfi_1'",
        [],
      );
      assert.deepEqual(remove("2"), ok({ project }));
    });
    for (const [table, field] of [
      ["projects", "id"],
      ["project_folders", "project"],
      ["sessions", "project"],
      ["workflow_definitions", "project"],
    ]) {
      assert.deepEqual(
        sql
          .all(`SELECT ${field} AS id FROM ${table}`, [])
          .map((row) => row["id"]),
        [other],
      );
    }
    assert.equal(
      sql.get(
        "SELECT project FROM workflow_instances WHERE id = 'wfi_1'",
        [],
      )?.["project"],
      project,
    );
    assert.equal(
      sql.get("SELECT project FROM project_icons WHERE project = ?", [project]),
      undefined,
    );
    assert.equal(
      sql.get(
        "SELECT project_id FROM project_worktree_settings WHERE project_id = ?",
        [project],
      ),
      undefined,
    );
    assert.equal(
      sql.get(
        "SELECT id FROM object_removals WHERE kind = 'project' AND id = ?",
        [project],
      )?.["id"],
      project,
    );
  }, false);
});
