import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { createIdSource, ok } from "../../../../base/mod.ts";
import { appDelete } from "../../../../protocol/apps/mod.ts";
import type { FollowUpItem, Id } from "../../../../protocol/base/mod.ts";
import {
  sendMessage,
  workspaceSessionOpen,
} from "../../../../protocol/lophn-agent/mod.ts";
import {
  TargetAuthorization,
  type Tx,
} from "../../../../protocol/server/mod.ts";
import { APP_OBJECTS } from "../../../apps/objects.ts";
import { createAppCommands } from "../../../apps/registration/commands.ts";
import { CONFIG_OBJECT_REFERENCES } from "../../../config/object-references.ts";
import { quickLaunchSetting } from "../../../config/shell-settings.ts";
import {
  FOLLOW_UP_SESSION_SCHEMA_STEP,
  listFollowUps,
  WORKSPACE_LIFECYCLE_SCHEMA_STEP,
} from "../../../follow-ups/mod.ts";
import { SKILL_DEPLOYMENT_SETTINGS } from "../../../lophn-agent/extensions/objects.ts";
import { createObjectGraphMain } from "../../../object-graph/main.ts";
import { OBJECTS_CHANGED_TOPIC } from "../../../object-graph/ports.ts";
import { createObjectRegistry } from "../../../object-graph/registry.ts";
import { createCommandDispatch } from "../../../storage/ledger/dispatch.ts";
import {
  afterCommit,
  openConnection,
  requestPrincipal,
} from "../../../storage/ledger/mod.ts";
import { createSql } from "../../../storage/ledger/sqlite.ts";
import { TEAMS, WIRINGS } from "../assembly.ts";
import { OBJECT_DECLARATIONS } from "../object-declarations.ts";
import { assemble } from "../registration.ts";
import { agentDeleteWiring } from "./agent-delete.ts";
import { appsDeleteWiring } from "./apps-delete.ts";
import { cascadeWiring } from "./cascade.ts";
import type { WiringContext } from "./context.ts";

const GONE = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
const KEPT = "app_01hzzzzzzzzzzzzzzzzzzzzzzb";

// 아무 일도 안 하는 object graph다. 지운 앱의 정리 등록이 필요 없는 test와 영향 읽기 test가 쓴다.
const noObjects = {
  cleanup: () => {},
  preview: (_q: unknown, ref: { kind: string; id: string }, action: string) =>
    Promise.resolve(
      ok({
        action,
        target: { ...ref, label: ref.id },
        groups: [],
        objects: [],
      }),
    ),
};

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

// 지운 앱의 폴더(읽기 전용 하위 폴더 포함)와 고정이 사라지고, 다른 앱과 secret 파일은 그대로다.
test("app.delete가 끝나면 그 앱의 폴더와 고정만 지워지고 다른 앱과 secret은 남는다", async () => {
  const root = await mkdtemp(`${tmpdir()}/lophn-app-delete-`);
  try {
    for (const app of [GONE, KEPT]) {
      await mkdir(`${root}/apps/${app}/bundles/h`, { recursive: true });
      await writeFile(`${root}/apps/${app}/bundles/h/index.js`, "x");
    }
    await chmod(`${root}/apps/${GONE}/bundles/h`, 0o555);
    await writeFile(`${root}/secrets.json`, "{}");

    const settings: Record<string, unknown> = {
      [quickLaunchSetting.key]: {
        order: [`pin:${GONE}`, `pin:${KEPT}`],
        apps: [{ app: GONE }, { app: KEPT }],
      },
    };
    // 배포 기록은 앱 id로 앱을 가리킨다. 지운 앱의 것만 거두어진다.
    settings["lophn-agent.extensions.deployed_skills"] = [
      { app: GONE, skill: "guide" },
      { app: KEPT, skill: "guide" },
    ];
    settings["coding-agent.deployed_skills"] = [{ app: GONE, skill: "guide" }];
    const wiring = appsDeleteWiring();
    const settingsReader = {
      get: (setting: { key: string }) => settings[setting.key],
    };
    const registry = createObjectRegistry([
      APP_OBJECTS,
      CONFIG_OBJECT_REFERENCES,
      SKILL_DEPLOYMENT_SETTINGS,
    ]);
    assert.ok(registry.ok);
    // 정리는 object graph가 commit 뒤에 돌린다(진짜 실행). wiring은 build에서 정리를 등록한다.
    const settingsUpdate = (
      changes: readonly { key: string; value: unknown }[],
    ) => {
      for (const change of changes) settings[change.key] = change.value;
      return ok({ rejected: [] });
    };
    const graph = createObjectGraphMain({
      registry: registry.value,
      settings: () => settingsReader as never,
      settingsUpdate,
      publish: () => {},
      clock: { now: () => "2026-02-01T00:00:00.000Z", nowMs: () => 0 },
      newKey: () => "k",
      context: {} as never,
      writer: () => {
        throw new Error("not used");
      },
      log: () => {},
      clearJournal: () => ok(undefined),
      schedule: () => () => {},
    });
    const built = await wiring.build!({
      telemetry: { logger: { error: () => {} } },
      root: { path: root },
      bus: { publish: () => {} },
      clock: { now: () => "2026-02-01T00:00:00.000Z" },
      objects: graph.main,
      appsControl: {
        facts: { app: () => Promise.resolve(ok(null)) },
        previews: { current: () => Promise.resolve(ok(null)) },
      },
      rewindFiles: { store: { removeSession: () => Promise.resolve() } },
      settings: settingsReader,
      settingsUpdate,
    } as unknown as WiringContext);
    assert.ok(built.ok);
    const writer = built.value.writer!(
      graph.writer({
        command: () =>
          Promise.resolve(
            ok({
              result: { id: GONE, slug: "gone", sessions: [] },
              replayed: false,
              first_seq: null,
              last_seq: null,
              after_commit: [
                {
                  topic: OBJECTS_CHANGED_TOPIC,
                  data: {
                    removed: [{ kind: "app", id: GONE }],
                    archived: [],
                    restored: [],
                    renamed: [],
                  },
                },
              ],
            }),
          ),
      } as never),
    );
    const done = await writer.command(
      {} as never,
      {
        command: appDelete.name,
        input: { app: GONE },
      } as never,
    );
    assert.ok(done.ok);

    assert.strictEqual(await exists(`${root}/apps/${GONE}`), false);
    assert.strictEqual(
      await exists(`${root}/apps/${KEPT}/bundles/h/index.js`),
      true,
    );
    assert.strictEqual(await exists(`${root}/secrets.json`), true);
    assert.deepStrictEqual(settings["lophn-agent.extensions.deployed_skills"], [
      { app: KEPT, skill: "guide" },
    ]);
    assert.deepStrictEqual(settings["coding-agent.deployed_skills"], []);
    assert.deepStrictEqual(settings[quickLaunchSetting.key], {
      order: [`pin:${KEPT}`],
      apps: [{ app: KEPT }],
    });
  } finally {
    await chmod(`${root}/apps/${GONE}/bundles/h`, 0o755).catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});

// 보관한 앱의 process가 아직 살아 있으면 지우기는 시작하지 않는다.
test("supervisor가 이 앱의 process를 아직 갖고 있으면 app.delete는 unavailable이고 폴더가 남는다", async () => {
  const root = await mkdtemp(`${tmpdir()}/lophn-app-delete-`);
  try {
    await mkdir(`${root}/apps/${GONE}`, { recursive: true });
    let innerCalled = false;
    const built = await appsDeleteWiring().build!({
      telemetry: { logger: { error: () => {} } },
      root: { path: root },
      bus: { publish: () => {} },
      clock: { now: () => "2026-02-01T00:00:00.000Z" },
      objects: noObjects,
      appsControl: {
        facts: { app: () => Promise.resolve(ok({ status: "archived" })) },
        previews: { current: () => Promise.resolve(ok(null)) },
        client: {
          observe: () =>
            Promise.resolve(ok({ process_nonce: "n1", app: GONE })),
        },
      },
    } as unknown as WiringContext);
    assert.ok(built.ok);
    const writer = built.value.writer!({
      command: () => {
        innerCalled = true;
        return Promise.resolve(ok({ result: {}, replayed: false }));
      },
    } as never);
    const done = await writer.command(
      {} as never,
      {
        command: appDelete.name,
        input: { app: GONE },
      } as never,
    );
    assert.ok(!done.ok);
    assert.strictEqual(done.error.code, "unavailable");
    assert.strictEqual(innerCalled, false);
    assert.strictEqual(await exists(`${root}/apps/${GONE}`), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function setupCascadeLedger(ledgerPath: string, withSecondConsumer: boolean) {
  const opened = openConnection(ledgerPath);
  assert.ok(opened.ok);
  const { sql } = opened.value;
  try {
    opened.value.exec(`
      CREATE TABLE apps (
        id TEXT PRIMARY KEY NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        planning_version TEXT,
        source_path TEXT,
        active_release TEXT,
        revision TEXT NOT NULL,
        run_enabled INTEGER NOT NULL,
        status TEXT NOT NULL
      ) STRICT;
      CREATE TABLE app_folders (
        app TEXT NOT NULL,
        position INTEGER NOT NULL,
        path TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT ''
      ) STRICT;
      CREATE TABLE releases (
        id TEXT PRIMARY KEY NOT NULL,
        app TEXT NOT NULL,
        number INTEGER NOT NULL,
        code_commit TEXT NOT NULL,
        bundle_hash TEXT NOT NULL,
        declaration_hash TEXT NOT NULL,
        data_schema INTEGER NOT NULL,
        data_changes TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        status TEXT NOT NULL,
        activation TEXT,
        activated_at TEXT,
        failure TEXT,
        declaration TEXT NOT NULL,
        facts TEXT NOT NULL
      ) STRICT;
      CREATE TABLE projects (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL,
        revision TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE project_folders (
        project TEXT NOT NULL,
        position INTEGER NOT NULL,
        path TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT ''
      ) STRICT;
      CREATE TABLE jobs (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        creator_agent TEXT NOT NULL,
        creator_workspace TEXT,
        every TEXT,
        at TEXT,
        trigger TEXT,
        action TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        next_due_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE sdk_reviews (id TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL) STRICT;
      CREATE TABLE sdk_features (
        id TEXT PRIMARY KEY NOT NULL,
        review TEXT NOT NULL,
        app TEXT NOT NULL,
        title TEXT NOT NULL,
        proposal TEXT NOT NULL,
        note_file TEXT NOT NULL,
        state TEXT NOT NULL,
        outcome TEXT,
        state_at TEXT NOT NULL
      ) STRICT;
    `);
    opened.value.exec(WORKSPACE_LIFECYCLE_SCHEMA_STEP.sql);
    opened.value.exec(FOLLOW_UP_SESSION_SCHEMA_STEP.sql);

    sql.run(
      `INSERT INTO apps VALUES (?, 'gone', 'Gone App', 'Gone', NULL, NULL, NULL, '1', 0, 'archived')`,
      [GONE],
    );
    sql.run(
      `INSERT INTO apps VALUES (?, 'kept', 'Kept App', 'Kept', NULL, NULL, 'rel_01hzzzzzzzzzzzzzzzzzzzzzzb', '1', 1, 'active')`,
      [KEPT],
    );
    const keptDecl = {
      name: "Kept App",
      description: "Kept",
      screens: [],
      operations: [],
      commands: [],
      app_connections: [
        { app: "gone", commands: ["sync"], reason: "pulls items from gone" },
      ],
      subscriptions: [],
    };
    sql.run(
      `INSERT INTO releases VALUES (
        'rel_01hzzzzzzzzzzzzzzzzzzzzzzb', ?, 1,
        '0000000000000000000000000000000000000000',
        '${"a".repeat(64)}', '${"b".repeat(64)}', 0, '[]', 'user',
        '2026-02-01T00:00:00.000Z', 'active', NULL, '2026-02-01T00:00:00.000Z', NULL, ?, '{}'
      )`,
      [KEPT, JSON.stringify(keptDecl)],
    );
    sql.run(
      `INSERT INTO jobs VALUES (
        'job_01hzzzzzzzzzzzzzzzzzzzzzza', 'Sync gone', 'lophn_home', ?,
        '1h', NULL, NULL, ?, 1, NULL, '2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z'
      )`,
      [
        withSecondConsumer ? null : KEPT,
        JSON.stringify({ kind: "tool_run", app: GONE, tool: "sync" }),
      ],
    );
  } finally {
    opened.value.close();
  }
}

test("app.delete의 clean_up=later와 clean_up=now(단일 그릇 직행 / 복수 그릇 Home 경유)가 follow-up과 handoff를 만든다", async () => {
  for (const scenario of [
    { name: "later-single", cleanUp: "later" as const, multi: false },
    { name: "now-single", cleanUp: "now" as const, multi: false },
    { name: "now-multi", cleanUp: "now" as const, multi: true },
  ]) {
    const root = await mkdtemp(`${tmpdir()}/lophn-cascade-${scenario.name}-`);
    try {
      const ledgerPath = `${root}/lophn.db`;
      setupCascadeLedger(ledgerPath, scenario.multi);

      const delivered: { command: string; input: unknown }[] = [];
      const clock = {
        now: () => "2026-02-01T00:00:00.000Z",
        nowMs: () => Date.parse("2026-02-01T00:00:00.000Z"),
      };
      let n = 1;
      const random = {
        fill(bytes: Uint8Array) {
          bytes.fill(n++);
        },
      };
      const ids = createIdSource({ clock, random });
      const cascade = cascadeWiring();
      const ctx = {
        ledgerPath,
        root: { path: root },
        clock,
        random,
        bus: { publish: () => {} },
        objects: noObjects,
        peek: {},
        telemetry: { logger: { warn: () => {}, error: () => {} } },
        writer: {
          command: (
            _auth: unknown,
            env: { command: string; input: unknown },
          ) => {
            delivered.push({ command: env.command, input: env.input });
            if (env.command === workspaceSessionOpen.name) {
              const id = (env.input as { id?: string }).id ?? ids.newId("ses");
              return Promise.resolve(ok({ result: { id }, replayed: false }));
            }
            return Promise.resolve(ok({ result: {}, replayed: false }));
          },
        },
      } as unknown as WiringContext;

      const built = await cascade.build!(ctx);
      assert.ok(built.ok);
      const wrapped = built.value.writer!({
        command: () =>
          Promise.resolve(
            ok({
              result: { id: GONE, slug: "gone", sessions: [] },
              replayed: false,
            }),
          ),
      } as never);

      const done = await wrapped.command(
        {
          actor: "user",
          principal: "user:local",
          scope: { operations: [], targets: {} },
          conditions: {},
          credential_ref: "user",
        } as never,
        {
          command: appDelete.name,
          input: { app: GONE, clean_up: scenario.cleanUp },
        } as never,
      );
      assert.ok(done.ok);
      const res = done.value.result as {
        follow_ups: FollowUpItem[];
        handoff_session: Id<"ses"> | null;
        erased_jobs?: { id: string; title: string; summary: string }[];
      };

      const expectedCount = scenario.multi ? 2 : 1;
      assert.strictEqual(res.follow_ups.length, expectedCount);
      assert.strictEqual(res.erased_jobs?.length, 1);

      const opened = openConnection(ledgerPath);
      assert.ok(opened.ok);
      const stored = listFollowUps(opened.value.sql, { origin: "cascade" });
      opened.value.close();
      assert.strictEqual(stored.length, expectedCount);
      for (const item of stored) {
        assert.strictEqual(item.state, "open");
        assert.strictEqual(item.source_ref, `app:${GONE}`);
        assert.ok(item.body.includes("LOPHN.md"));
        assert.ok(item.body.includes("agent.memory"));
        assert.ok(item.body.includes("[Resume with updated code]"));
        assert.ok(item.body.includes(`lophn follow-up report ${item.id}`));
        assert.ok(item.body.includes("Sync gone"));
      }

      if (scenario.cleanUp === "later") {
        assert.strictEqual(res.handoff_session, null);
        assert.strictEqual(delivered.length, 0);
      } else {
        assert.notStrictEqual(res.handoff_session, null);
        const openCmd = delivered.find(
          (d) => d.command === workspaceSessionOpen.name,
        );
        const sendCmd = delivered.find((d) => d.command === sendMessage.name);
        assert.ok(openCmd !== undefined);
        assert.ok(sendCmd !== undefined);
        const openInput = openCmd.input as {
          agent: string;
          workspace: { kind: string; id: string } | null;
        };
        if (scenario.multi) {
          assert.strictEqual(openInput.agent, "lophn_home");
          assert.strictEqual(openInput.workspace, null);
        } else {
          assert.strictEqual(openInput.agent, `lophn_${KEPT}`);
          assert.deepStrictEqual(openInput.workspace, {
            kind: "app",
            id: KEPT,
          });
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

// 앱 지우기는 실제 ledger와 같은 순서의 step 전체와 진짜 선언 위에서 돌아야 한다. 고른 step만 쓰면 뒤 step이 표를 다시 만들며 지우는 창 조건이
// 빠진 trigger(`grants_no_delete`가 그랬다)를 놓치고, 가짜 선언은 선언이 지우는 범위(다른 앱의 것까지 지우는 조건, 지울 것을 빠뜨리는 조건)를
// 못 본다. 앱 둘(지울 A와 남을 B)에 같은 것을 심고 A의 것만 사라지는지 본다. 설정과 폴더는 commit 뒤 정리까지 진짜로 돌린다.
// 앱 범위 agent의 정의 file은 tx 안이 아니라 commit 뒤 정리(`agents.files`)가 지운다.
const A = GONE;
const B = KEPT;
const AGENT: Record<string, string> = {
  [A]: "agt_01hzzzzzzzzzzzzzzzzzzzzzzc",
  [B]: "agt_01hzzzzzzzzzzzzzzzzzzzzzzd",
};
const PROJECT = "prj_01hzzzzzzzzzzzzzzzzzzzzzzp";

test("앱을 지우면 실제 ledger의 전체 step 위에서 그 앱의 기록, session, agent, job, memory, 설정, 폴더만 지워지고 다른 앱의 것은 그대로다", async () => {
  const root = await mkdtemp(`${tmpdir()}/lophn-app-delete-full-`);
  try {
    const assembled = assemble(TEAMS, {});
    assert.ok(assembled.ok);
    const wirings = WIRINGS.map((make) => make());
    const db = new DatabaseSync(`${root}/lophn.db`);
    db.exec("PRAGMA foreign_keys = ON");
    // migration 적용기가 만드는 표다. 어떤 step이 읽는다.
    db.exec("create table schema_migrations (version integer primary key)");
    for (const step of [
      ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
      ...assembled.value.schemaSteps,
      ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
    ]) {
      db.exec(step.sql);
    }
    await mkdir(`${root}/agents`, { recursive: true });
    let seq = 0;
    for (const app of [A, B]) {
      const tag = app === A ? "a" : "b";
      const agent = AGENT[app];
      db.prepare(
        `INSERT INTO apps (id, slug, name, description, run_enabled, revision, status)
         VALUES (?, ?, ?, 'does things', 0, '1', 'archived')`,
      ).run(app, `app-${tag}`, `app-${tag}`);
      db.prepare(
        `INSERT INTO releases (id, app, number, code_commit, bundle_hash, declaration_hash,
           data_schema, data_changes, created_by, created_at, status, declaration, facts)
         VALUES (?, ?, 1, ?, ?, ?, 0, '[]', 'x', '2026-01-01', 'prepared', '{}', '{}')`,
      ).run(`rel_${tag}`, app, "c".repeat(40), "b".repeat(64), "d".repeat(64));
      db.prepare(
        `INSERT INTO grants (id, app, kind, scope, status, created_at)
         VALUES (?, ?, 'net.fetch', 'x', 'active', '2026-01-01')`,
      ).run(`grt_${tag}`, app);
      db.prepare(
        `INSERT INTO invocations (id, app, release, mode, operation, effect, status, summary)
         VALUES (?, ?, ?, 'live', '{}', 'write', 'running', 's')`,
      ).run(`inv_${tag}`, app, `rel_${tag}`);
      db.prepare(
        `INSERT INTO notices (id, source, app, kind, title, body, persistent, created_at)
         VALUES (?, 'app', ?, 'app', 't', 'b', 1, '2026-01-01')`,
      ).run(`ntc_${tag}`, app);
      db.prepare(
        `INSERT INTO sdk_reviews (id, app, session, decision, through, created_at)
         VALUES (?, ?, 'ses_x', 'leave', '{}', '2026-01-01')`,
      ).run(`sdr_${tag}`, app);
      db.prepare(
        `INSERT INTO follow_up_items (id, workspace_kind, workspace_id, origin, source_ref, title, body, state, created_at, updated_at, outcome)
         VALUES (?, 'app', ?, 'app_sdk', 'n.md', 't', 'p', 'open', '2026-01-01', '2026-01-01', NULL)`,
      ).run(`fup_${tag}`, app);
      db.prepare(
        `INSERT INTO packages (id, name, description, owner_app) VALUES (?, ?, 'd', ?)`,
      ).run(`pkg_${tag}`, `@me/pkg-${tag}`, app);
      // 앱이 보낸 call 행.
      db.prepare(
        `INSERT INTO agent_calls (call, "to", reply, state, created_at, state_at, from_app)
         VALUES (?, 'lophn_home', 'none', 'done', 'x', 'x', ?)`,
      ).run(`cal_${tag}`, `${app}|app-${tag}`);
      // session: 앱 workspace, 그 앱 범위 agent의 다른 workspace, 앱이 다른 workspace에 연 것(남긴다).
      const session = (id: string, columns: string, values: string[]) => {
        seq += 1;
        db.prepare(
          `INSERT INTO sessions (id, ${columns}, created_seq, state_seq) VALUES (?, ${values.map(() => "?").join(", ")}, ${seq}, ${seq})`,
        ).run(id, ...values);
      };
      session(`ses_${tag}_app`, "agent, app, workspace_kind, workspace_id", [
        `lophn_${app}`,
        app,
        "app",
        app,
      ]);
      session(
        `ses_${tag}_agent`,
        "agent, project, workspace_kind, workspace_id",
        [agent, PROJECT, "project", PROJECT],
      );
      session(
        `ses_${tag}_opened`,
        "agent, project, workspace_kind, workspace_id, opened_by_app",
        ["lophn_home", PROJECT, "project", PROJECT, app],
      );
      // 앱 범위 agent 정의 file과 그 agent의 job.
      await writeFile(
        `${root}/agents/${agent}.md`,
        `---\nhandle: helper-${tag}\nname: Helper ${tag}\nworkspace:\n  kind: app\n  id: ${app}\n---\nhelp\n`,
      );
      // 앱의 lophn 정의 file도 앱과 같이 지워진다.
      await writeFile(
        `${root}/agents/lophn_${app}.md`,
        `---\nname: Lophn ${tag}\n---\n`,
      );
      // job: 조건 넷과 다른 컴퓨터의 앱 event로 도는 것(남긴다). 각각 run 하나.
      const job = (
        id: string,
        workspace: string | null,
        trigger: object | null,
        action: object,
      ) => {
        db.prepare(
          `INSERT INTO jobs (id, title, creator_agent, creator_workspace, every, trigger, action,
             missed_policy, enabled, created_at, updated_at)
           VALUES (?, ?, 'lophn_home', ?, ?, ?, ?, 'run', 1, 'x', 'x')`,
        ).run(
          id,
          id,
          workspace,
          trigger === null ? "1h" : null,
          trigger === null ? null : JSON.stringify(trigger),
          JSON.stringify(action),
        );
        db.prepare(
          `INSERT INTO job_runs (id, job, due_at, missed_count, state, created_at)
           VALUES (?, ?, 'x', 0, 'done', 'x')`,
        ).run(`jbr_${id}`, id);
      };
      const tool = { kind: "tool_run", app: "app_other", tool: "t" };
      job(`job_${tag}_creator`, app, null, tool);
      job(`job_${tag}_trigger`, null, { app, event: "e" }, tool);
      job(`job_${tag}_tool`, null, null, { ...tool, app });
      job(`job_${tag}_agent`, null, null, {
        kind: "agent_run",
        agent: "lophn_home",
        agent_workspace: { kind: "app", id: app },
      });
      job(
        `job_${tag}_remote`,
        null,
        { app, event: "e", source_machine: "mch_x" },
        tool,
      );
      // memory 항목: 앱 workspace의 것, agent의 것, 그 앱만 가리키는 것(같이 지운다), 다른 것도 가리키는 것(남긴다).
      const memory = (
        id: string,
        scope: string,
        owner: string | null,
        refs: [string, string][],
      ) => {
        db.prepare(
          `INSERT INTO memory_entries (id, scope, owner, text, written_at, version, seq)
           VALUES (?, ?, ?, 'note', 'x', 1, ?)`,
        ).run(id, scope, owner, (seq += 1));
        for (const [kind, object] of refs) {
          db.prepare(
            "INSERT INTO memory_entry_refs (entry, kind, object) VALUES (?, ?, ?)",
          ).run(id, kind, object);
        }
      };
      memory(`mem_${tag}_ws`, "workspace", app, []);
      memory(`mem_${tag}_ag`, "agent", agent, []);
      memory(`mem_${tag}_only`, "global", null, [["app", app]]);
      memory(`mem_${tag}_shared`, "global", null, [
        ["app", app],
        ["project", PROJECT],
      ]);
      await mkdir(`${root}/apps/${app}`, { recursive: true });
      await writeFile(`${root}/apps/${app}/data.txt`, tag);
    }

    const settings: Record<string, unknown> = {
      "shell.quick_launch": {
        order: [`pin:${A}`, `pin:${B}`],
        apps: [{ app: A }, { app: B }],
      },
      "shell.app_launch": {
        [`${A}`]: { open: "dock" },
        [`${B}`]: { open: "dock" },
      },
      "shell.file_viewers": {
        txt: `app.${A}.view`,
        md: `app.${B}.view`,
        png: "builtin:image",
      },
      "shell.keybindings": {
        mac: {
          [`app.${A}.open`]: ["Cmd+KeyU"],
          [`app.${B}.open`]: ["Cmd+KeyI"],
        },
        other: {
          [`app.${A}.open`]: ["Ctrl+KeyU"],
          [`app.panel:${A}`]: ["Ctrl+KeyO"],
          "tab.next": ["Ctrl+Tab"],
        },
      },
      "shell.sidebar_panels_off": [
        { app: A, contribution: "s" },
        { app: B, contribution: "s" },
      ],
      "shell.tray_off": [
        { app: A, contribution: "s" },
        { app: B, contribution: "s" },
      ],
      "shell.tray_order": [
        { app: A, contribution: "s" },
        { app: B, contribution: "s" },
      ],
    };
    const settingsUpdate = (
      changes: readonly { key: string; value: unknown }[],
    ) => {
      for (const change of changes) settings[change.key] = change.value;
      return ok({ rejected: [] });
    };
    const registry = createObjectRegistry(OBJECT_DECLARATIONS);
    assert.ok(registry.ok);

    // tx 안: 진짜 command 목록으로 tx.call을, 진짜 tx port 등록으로 port를 돌린다.
    const names = assembled.value.commands.map((command) => command.route.name);
    const user = {
      principal: "user",
      actor: "user",
      scope: { operations: names, targets: {} },
      conditions: {},
      credential_ref: "user",
    };
    const dispatch = createCommandDispatch(
      new Map(assembled.value.commands.map((c) => [c.route.name, c])),
      user as never,
      user as never,
      appDelete.name,
    );
    const pending: { topic: string; data: unknown }[] = [];
    const lookups = new Map<unknown, unknown>();
    const extra = new Map<unknown, unknown>([
      [TargetAuthorization, () => ok(undefined)],
      [
        afterCommit,
        {
          push: (topic: string, data: unknown) => pending.push({ topic, data }),
        },
      ],
      [requestPrincipal, { principal: () => "user" }],
    ]);
    const tx: Tx = {
      sql: createSql(db, () => true),
      now: () => "2026-02-01T00:00:00.000Z",
      emit: () => "1",
      newId: (prefix: string) => `${prefix}_new`,
      call: (route: never, input: never, compare: never) =>
        dispatch.call(tx, route, input, compare) as never,
      port: (key: unknown) => {
        if (extra.has(key)) return extra.get(key);
        if (!lookups.has(key)) {
          const found = assembled.value.ports.find(
            (registration) => registration.key === key,
          );
          assert.ok(
            found,
            `port is registered: ${(key as { name: string }).name}`,
          );
          lookups.set(key, found.create(tx));
        }
        return lookups.get(key);
      },
    } as never;
    const removed = (
      createAppCommands().delete.handle as (...args: unknown[]) => {
        ok: boolean;
        error?: unknown;
      }
    )(tx, user, { app: A }, { base_revision: "1" });
    assert.strictEqual(removed.ok, true, JSON.stringify(removed.error));

    // commit 뒤: 진짜 object graph main이 정리와 설정 참조를 돌린다(앱 폴더는 appsDeleteWiring이 등록한 정리다).
    const graph = createObjectGraphMain({
      registry: registry.value,
      settings: () =>
        ({ get: (s: { key: string }) => settings[s.key] }) as never,
      settingsUpdate,
      publish: () => {},
      clock: { now: () => "2026-02-01T00:00:00.000Z", nowMs: () => 0 },
      newKey: () => "k",
      context: {} as never,
      writer: () => {
        throw new Error("not used");
      },
      log: (event, fields) => assert.fail(`${event} ${JSON.stringify(fields)}`),
      clearJournal: () => ok(undefined),
      schedule: () => () => {},
    });
    const built = await appsDeleteWiring().build!({
      telemetry: { logger: { error: () => {} } },
      root: { path: root },
      ledgerPath: `${root}/lophn.db`,
      bus: { publish: () => {} },
      clock: { now: () => "2026-02-01T00:00:00.000Z" },
      objects: graph.main,
      appsControl: {
        facts: { app: () => Promise.resolve(ok(null)) },
        previews: { current: () => Promise.resolve(ok(null)) },
        forget: () => {},
      },
      rewindFiles: { store: { removeSession: () => Promise.resolve() } },
      settings: { get: (s: { key: string }) => settings[s.key] },
      settingsUpdate,
    } as unknown as WiringContext);
    assert.ok(built.ok);
    // agent의 정의 file과 secret은 agent kind의 commit 뒤 정리가 지운다.
    const agentCleanup = await agentDeleteWiring().build!({
      root: { path: root },
      secretStore: {
        names: () => ok([]),
        delete: () => Promise.resolve(ok({})),
      },
      objects: graph.main,
    } as unknown as WiringContext);
    assert.ok(agentCleanup.ok);
    const done = await built.value.writer!(
      graph.writer({
        command: () =>
          Promise.resolve(
            ok({
              result: {},
              replayed: false,
              first_seq: null,
              last_seq: null,
              after_commit: pending,
            }),
          ),
      } as never),
    ).command(
      {} as never,
      { command: appDelete.name, input: { app: A } } as never,
    );
    assert.ok(done.ok);

    // A의 것은 사라지고 B의 것은 그대로다.
    const n = (sql: string, ...params: string[]) =>
      Number(db.prepare(sql).get(...params)?.["n"]);
    // A: 앱 행과 딸린 것, 앱 workspace의 session, 앱 범위 agent와 그 agent의 session, 그 앱에 묶인 job 넷, memory 중 앱 workspace·agent·그 앱만 가리키는 것.
    assert.strictEqual(n("SELECT count(*) AS n FROM apps WHERE id = ?", A), 0);
    for (const table of [
      "releases",
      "grants",
      "invocations",
      "notices",
      "sdk_reviews",
      "follow_up_items",
    ]) {
      const column = table === "follow_up_items" ? "workspace_id" : "app";
      assert.strictEqual(
        n(`SELECT count(*) AS n FROM ${table} WHERE ${column} = ?`, A),
        0,
        `${table} of the deleted app`,
      );
      assert.strictEqual(
        n(`SELECT count(*) AS n FROM ${table} WHERE ${column} = ?`, B),
        1,
        `${table} of the other app`,
      );
    }
    assert.strictEqual(
      n("SELECT count(*) AS n FROM agent_calls WHERE call = 'cal_a'"),
      0,
    );
    assert.strictEqual(
      n("SELECT count(*) AS n FROM agent_calls WHERE call = 'cal_b'"),
      1,
    );
    assert.strictEqual(
      n(
        "SELECT count(*) AS n FROM sessions WHERE id IN ('ses_a_app', 'ses_a_agent')",
      ),
      0,
    );
    assert.strictEqual(
      n(
        "SELECT count(*) AS n FROM sessions WHERE id IN ('ses_b_app', 'ses_b_agent', 'ses_a_opened', 'ses_b_opened')",
      ),
      4,
    );
    assert.strictEqual(
      n(
        "SELECT count(*) AS n FROM jobs WHERE id IN ('job_a_creator','job_a_trigger','job_a_tool','job_a_agent')",
      ),
      0,
    );
    assert.strictEqual(
      n(
        "SELECT count(*) AS n FROM job_runs WHERE id LIKE 'jbr_job_a_%' AND job != 'job_a_remote'",
      ),
      0,
    );
    assert.strictEqual(
      n(
        "SELECT count(*) AS n FROM jobs WHERE id LIKE 'job_b_%' OR id = 'job_a_remote'",
      ),
      6,
    );
    assert.strictEqual(
      n(
        "SELECT count(*) AS n FROM job_runs WHERE job LIKE 'job_b_%' OR job = 'job_a_remote'",
      ),
      6,
    );
    assert.strictEqual(
      n(
        "SELECT count(*) AS n FROM memory_entries WHERE id IN ('mem_a_ws', 'mem_a_ag', 'mem_a_only')",
      ),
      0,
    );
    assert.strictEqual(
      n(
        "SELECT count(*) AS n FROM memory_entries WHERE id IN ('mem_a_shared', 'mem_b_ws', 'mem_b_ag', 'mem_b_only', 'mem_b_shared')",
      ),
      5,
    );
    // package는 남고 지운 앱이 주인이던 것만 주인이 빈다.
    assert.deepStrictEqual(
      db
        .prepare("SELECT id, owner_app FROM packages ORDER BY id")
        .all()
        .map((row) => [row["id"], row["owner_app"]]),
      [
        ["pkg_a", null],
        ["pkg_b", B],
      ],
    );
    // file: A의 앱 폴더와 agent 정의는 사라지고 B의 것은 그대로다.
    assert.strictEqual(await exists(`${root}/apps/${A}`), false);
    assert.strictEqual(await exists(`${root}/apps/${B}/data.txt`), true);
    assert.strictEqual(await exists(`${root}/agents/${AGENT[A]}.md`), false);
    assert.strictEqual(await exists(`${root}/agents/${AGENT[B]}.md`), true);
    assert.strictEqual(await exists(`${root}/agents/lophn_${A}.md`), false);
    assert.strictEqual(await exists(`${root}/agents/lophn_${B}.md`), true);
    // 설정: A를 가리키는 것만 빠진다.
    assert.deepStrictEqual(settings["shell.quick_launch"], {
      order: [`pin:${B}`],
      apps: [{ app: B }],
    });
    assert.deepStrictEqual(settings["shell.app_launch"], {
      [`${B}`]: { open: "dock" },
    });
    assert.deepStrictEqual(settings["shell.file_viewers"], {
      md: `app.${B}.view`,
      png: "builtin:image",
    });
    assert.deepStrictEqual(settings["shell.keybindings"], {
      mac: { [`app.${B}.open`]: ["Cmd+KeyI"] },
      other: { "tab.next": ["Ctrl+Tab"] },
    });
    for (const key of [
      "shell.sidebar_panels_off",
      "shell.tray_off",
      "shell.tray_order",
    ]) {
      assert.deepStrictEqual(
        settings[key],
        [{ app: B, contribution: "s" }],
        key,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
