import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  coordinatorRecord,
  coordinatorRuns,
} from "../../../protocol/coordinator/mod.ts";
import { skillDocumentRead } from "../../../protocol/lophn-agent/skill-settings.ts";
import type { ReadSnapshot } from "../../../protocol/server/mod.ts";
import { appsSchemaSteps } from "../../apps/registration/schema.ts";
import {
  COORDINATOR_AGENT_RUNTIMES_SCHEMA_STEP,
  COORDINATOR_START_OPTIONS_STEP,
  COORDINATOR_RUNS_SCHEMA_STEP,
} from "../../coordinator/schema.ts";
import { modelSchemaSteps } from "../../lophn-agent/models/schema.ts";
import { turnSchemaSteps } from "../../lophn-agent/run-loop/schema.ts";
import { conversationTestSteps } from "../../lophn-agent/session/test-steps.ts";
import {
  PROJECTS_FORMER_IDENTITY_STEPS,
  PROJECTS_IDENTITY_STEPS,
  PROJECTS_SEPARATED_STEPS,
  projectsSchemaSteps,
} from "../../projects/registry/schema.ts";
import { appSenderSchemaSteps } from "../../router/app-sender-schema.ts";
import { remoteSenderCallsSchemaSteps } from "../../router/remote-sender-schema.ts";
import { ROUTER_SCHEMA_STEPS } from "../../router/schema.ts";
import {
  composeReaderReads,
  openConnection,
  readerModulesOf,
} from "../../storage/ledger/mod.ts";
import { openReaderConnection } from "../../storage/ledger/reader-connection.ts";
import { executeRead } from "../../storage/ledger/reads.ts";
import { assembleWriter } from "../../storage/ledger/writer-assembly.ts";
import { TEAM_MODULES } from "./assembly.ts";

const PRJ = "prj_00000000000000000000000001";
const ses = (n: number) => `ses_${String(n).padStart(26, "0")}`;
const PARENT = ses(1);
const CHILD = ses(2);
const SIBLING = ses(3);
const OUTSIDER = ses(4);

test("ledger Worker의 팀 등록으로 coordinator run을 기록하고 읽는다", async () => {
  const root = mkdtempSync(join(tmpdir(), "lophn-coordinator-registration-"));
  const path = join(root, "lophn.db");
  const opened = openConnection(path);
  try {
    assert.ok(opened.ok);
    const connection = opened.value;
    connection.exec(COORDINATOR_RUNS_SCHEMA_STEP.sql);
    connection.exec(COORDINATOR_AGENT_RUNTIMES_SCHEMA_STEP.sql);
    connection.exec(COORDINATOR_START_OPTIONS_STEP.sql);
    connection.exec(`
      CREATE TABLE sessions (id TEXT PRIMARY KEY, harness TEXT, in_tab INTEGER, lifecycle TEXT, spawned_by TEXT, agent TEXT, title TEXT, harness_launch TEXT, last_turn TEXT, created_seq INTEGER);
      INSERT INTO sessions VALUES ('${PARENT}', 'codex', 1, 'open', NULL, 'lead', NULL, NULL, NULL, 1),
      ('${CHILD}', 'codex', 0, 'archived', '${PARENT}', 'builder', 'Build', '{"key":"deep","harness":"codex"}', NULL, 2);
    `);
    const writer = await assembleWriter(
      { path, modules: TEAM_MODULES, clock: 0, seed: 1 },
      connection,
    );
    const record = writer.commands.find(
      (entry) => entry.route === coordinatorRecord,
    );
    assert.ok(record);
    const input = {
      session: PARENT,
      project: PRJ,
      workflow_id: "wfl_00000000000000000000000001",
      workflow: "deploy",
      inputs: {},
      agent_runtimes: { agt_00000000000000000000000001: "deep" },
    };
    const started_at = "2026-12-10T00:00:00.000Z";
    const recorded = record.handle(
      { sql: connection.sql, now: () => started_at } as never,
      { actor: "machine" } as never,
      input,
      {},
    );
    assert.ok(recorded.ok);

    const reads = await composeReaderReads(TEAM_MODULES, new Map());
    const read = reads.get(
      `${coordinatorRuns.resource}.${coordinatorRuns.method}`,
    );
    assert.ok(read);
    const listed = read.read.handle(
      {
        sql: connection.sql,
        as_of_seq: "0",
        port() {
          throw new Error("unregistered read port");
        },
      },
      { actor: "user" } as never,
      { project: PRJ, workflow_id: input.workflow_id },
    );
    const detail = read.read.handle(
      { sql: connection.sql, as_of_seq: "0" } as never,
      { actor: "user" } as never,
      { project: PRJ, session: PARENT },
    );
    assert.ok(detail.ok);
    const activity = coordinatorRuns.output.parse(detail.value).runs[0]
      ?.activity;
    assert.deepEqual(
      activity?.map((item) => [
        item.session,
        item.open,
        item.in_tab,
        item.launch?.key,
      ]),
      [
        [PARENT, true, true, undefined],
        [CHILD, false, false, "deep"],
      ],
    );
    assert.deepEqual(listed, {
      ok: true,
      value: {
        runs: [
          {
            ...input,
            started_at,
            coding_tab: { harness: "codex", open: true },
          },
        ],
        as_of_seq: "0",
        next_cursor: null,
      },
    });
  } finally {
    if (opened.ok) opened.value.close();
    rmSync(root, { recursive: true, force: true });
  }
});

// reader Worker가 조립하는 그대로 read를 만든다(core가 고르는 module, Worker의 조립). project의 팀원이 session list에서
// 부모와 형제를 잃었던 것은 reader에 workspace 환경이 없어 project session이 모두 닫힌 것으로 읽혔기 때문이다.
test("reader에서 project의 팀원은 session list에서 부모와 형제를 handle로 본다", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "lophn-reader-reads-"));
  const db = new DatabaseSync(join(root, "lophn.db"));
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  for (const step of [
    ...projectsSchemaSteps,
    ...PROJECTS_IDENTITY_STEPS,
    ...PROJECTS_FORMER_IDENTITY_STEPS,
    ...PROJECTS_SEPARATED_STEPS,
    ...appsSchemaSteps,
    ...conversationTestSteps,
    ...modelSchemaSteps,
    ...turnSchemaSteps,
    ...ROUTER_SCHEMA_STEPS,
    appSenderSchemaSteps.find(
      (step) => step.id === "router.app-sender.agent-calls",
    )!,
    remoteSenderCallsSchemaSteps[0]!,
  ]) {
    db.exec(step.sql);
  }
  db.prepare(
    `insert into projects (id, name, title, purpose, revision, status, identity)
     values (?, 'site', 'site', '', '1', 'active', 'pri_00000000000000000000000001')`,
  ).run(PRJ);
  const insert = db.prepare(
    `insert into sessions (id, agent, project, workspace_kind, workspace_id, spawned_by,
       created_seq, state_seq) values (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const lophn = `lophn_${PRJ}`;
  insert.run(PARENT, lophn, PRJ, "project", PRJ, null, 1, 1);
  insert.run(CHILD, lophn, PRJ, "project", PRJ, PARENT, 2, 2);
  insert.run(SIBLING, lophn, PRJ, "project", PRJ, PARENT, 3, 3);
  insert.run(OUTSIDER, "lophn", null, null, null, null, 4, 4);

  const reads = await composeReaderReads(
    (await readerModulesOf(TEAM_MODULES)).map((url) => url.href),
    new Map(),
  );
  const snapshot = {
    as_of_seq: 1n,
    sql: {
      get: (query: string, params: never[]) => db.prepare(query).get(...params),
      all: (query: string, params: never[]) => db.prepare(query).all(...params),
    },
    port() {
      throw new Error("unregistered read port");
    },
  } as unknown as ReadSnapshot;
  const run = (key: string, who = CHILD) => {
    const result = reads
      .get(key)!
      .read.handle(snapshot, { actor: `agent:${who}` } as never, {});
    if (!result.ok) assert.fail(result.error.message);
    return result.value as Record<string, unknown>;
  };
  type Listing = {
    sessions: {
      session: string;
      agent: string;
      relation: string;
      state: string;
    }[];
    omitted_siblings: number;
  };
  const list = (who: string) => run("a2a.session_list", who) as Listing;
  const pairs = (who: string) =>
    list(who).sessions.map((one) => [one.session, one.relation]);

  const listed = list(CHILD);
  // 부모와 형제가 보이고 다른 root(사람이 연 다른 session)는 형제가 아니라 보이지 않는다.
  assert.deepEqual(
    listed.sessions.map((one) => [one.session, one.relation]),
    [
      [PARENT, "parent"],
      [SIBLING, "sibling"],
    ],
  );
  assert.deepEqual(
    listed.sessions.map((one) => one.agent),
    ["lophn", "lophn"],
  );

  // root의 눈: 자기 자식과 사람이 연 다른 root(형제)가 보이고 자기 자신과 남의 자식(조카)은 보이지 않는다.
  assert.deepEqual(pairs(PARENT), [
    [CHILD, "child"],
    [SIBLING, "child"],
    [OUTSIDER, "sibling"],
  ]);
  assert.deepEqual(pairs(OUTSIDER), [[PARENT, "sibling"]]);
  // 보관된 자식은 죽은 session으로 보이고, 보관된 root는 형제로 싣지 않는다.
  db.prepare("update sessions set lifecycle = 'archived' where id = ?").run(
    SIBLING,
  );
  assert.deepEqual(
    list(PARENT).sessions.map((one) => [one.session, one.state]),
    [
      [CHILD, "idle"],
      [SIBLING, "dead"],
      [OUTSIDER, "idle"],
    ],
  );
  insert.run(ses(99), "lophn", null, null, null, null, 99, 99);
  db.prepare("update sessions set lifecycle = 'archived' where id = ?").run(
    ses(99),
  );
  assert.deepEqual(
    list(PARENT).sessions.map((one) => one.session),
    [CHILD, SIBLING, OUTSIDER],
  );

  // 사람이 연 root는 가장 최근 30개만 싣고 나머지는 개수로 알린다.
  for (let n = 100; n < 135; n += 1) {
    insert.run(ses(n), "lophn", null, null, null, null, n, n);
  }
  const crowded = list(PARENT);
  assert.equal(
    crowded.sessions.filter((one) => one.relation === "sibling").length,
    30,
  );
  assert.equal(crowded.omitted_siblings, 6);
  assert.equal(
    crowded.sessions.filter((one) => one.relation === "child").length,
    2,
  );

  // 앱이 연 root와 다른 컴퓨터의 mail이 연 root는 부모가 없어 사람이 연 root와 형제가 아니고 서로도 아니다.
  const APP_ROOT = ses(210);
  const MAIL_ROOT = ses(211);
  for (const [id, opener, at] of [
    [APP_ROOT, "app", 210],
    [MAIL_ROOT, "machine", 211],
  ] as const) {
    db.prepare(
      `insert into sessions (id, agent, opener, created_seq, state_seq)
       values (?, 'lophn', ?, ?, ?)`,
    ).run(id, opener, at, at);
  }
  assert.deepEqual(pairs(APP_ROOT), []);
  assert.deepEqual(pairs(MAIL_ROOT), []);
  assert.ok(
    list(PARENT).sessions.every(
      (one) => one.session !== APP_ROOT && one.session !== MAIL_ROOT,
    ),
  );
});

test("reader returns a project skill document through the read response contract", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "lophn-reader-skill-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "lophn.db");
  {
    using db = new DatabaseSync(path);
    db.exec(
      "pragma journal_mode = WAL; create table events (seq integer); insert into events values (7);",
    );
    for (const step of projectsSchemaSteps) db.exec(step.sql);
    db.prepare(
      "insert into projects (id, name, title, purpose, revision, status) values (?, 'site', 'Site', '', '1', 'active')",
    ).run(PRJ);
  }

  const bundle = join(root, "projects", PRJ, "skills", "reader-guide");
  mkdirSync(bundle, { recursive: true });
  const text =
    "---\nname: reader-guide\ndescription: Reader guide\n---\nProject instructions.\n";
  writeFileSync(join(bundle, "SKILL.md"), text);
  const reads = await composeReaderReads(
    (await readerModulesOf(TEAM_MODULES)).map((url) => url.href),
    new Map(),
  );
  const registered = reads.get("skills.document");
  assert.ok(registered);
  const connection = openReaderConnection(path);
  assert.ok(connection.ok);
  try {
    const result = executeRead(
      connection.value,
      registered.read,
      registered.ports,
      {
        actor: "user",
        principal: "usr_1",
        credential_ref: "test-user",
        scope: { operations: [], targets: {} },
        conditions: {},
      },
      {
        workspace: PRJ,
        name: "reader-guide",
        source: "workspace-data",
        file: "SKILL.md",
      },
    );
    if (!result.ok)
      assert.fail(`${result.error.code}: ${result.error.message}`);
    const { revision, ...document } = skillDocumentRead.output.parse(
      result.value,
    );
    assert.deepEqual(document, {
      text,
      files: ["SKILL.md"],
      as_of_seq: "7",
      next_cursor: null,
    });
    assert.ok(revision);
    assert.match(revision, /^[0-9a-f]{64}$/);
  } finally {
    connection.value.close();
  }
});
