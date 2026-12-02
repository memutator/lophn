import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { ok } from "../../../base/mod.ts";
import {
  type forkSession,
  isLophn,
  LOPHN_HOME_ID,
  lophnIdOf,
  type Workspace,
  workspaceOfLophn,
} from "../../../protocol/lophn-agent/mod.ts";
import type {
  CommandDefinition,
  RequestContext,
  Sql,
  Tx,
} from "../../../protocol/server/mod.ts";
import type { ObjectGraphRead } from "../../object-graph/ports.ts";
import { turnSchemaSteps } from "../run-loop/schema.ts";
import { createConversationCommands } from "../session/commands.ts";
import { loadSession } from "../session/model.ts";
import { SESSION_REOPEN_SCHEMA_STEP } from "../session/reopen-schema.ts";
import { revertSchemaSteps } from "../session/rewind/mod.ts";
import { conversationTestSteps } from "../session/test-steps.ts";
import { createSessionDirectory } from "./directory.ts";
import { startSession } from "./lifecycle.ts";
import { acceptsInput } from "./model.ts";
import type { OpenDeps } from "./ports.ts";
import { UNWIRED_END_DEPS, UNWIRED_WORKSPACE_DEPS } from "./unwired.ts";

const PROJECT = "prj_00000000000000000000000001";
const APP = "app_00000000000000000000000001";
const OTHER_APP = "app_00000000000000000000000002";
const REVIEWER = "agt_00000000000000000000000001";
const MISSING_AGENT = "agt_00000000000000000000000009";
// APP 범위 agent. 그 workspace에서만 열린다.
const SCOPED = "agt_00000000000000000000000003";

// 저장소만 쓴다. 표는 실제 schema step 그대로다.
function store() {
  const db = new DatabaseSync(":memory:");
  for (const step of [
    ...conversationTestSteps,
    ...turnSchemaSteps,
    ...revertSchemaSteps,
    SESSION_REOPEN_SCHEMA_STEP,
  ]) {
    db.exec(step.sql);
  }
  // fork가 복사한 메시지의 이미지 참조를 읽는다.
  db.exec(
    `create table blob_refs (owner_kind text, owner_key text, field text,
       hash text, size_bytes integer, registered_seq integer)`,
  );
  const sql: Sql = {
    run: (query, params) => db.prepare(query).run(...params),
    get: (query, params) => db.prepare(query).get(...params) as never,
    all: (query, params) => db.prepare(query).all(...params) as never,
  };
  let counter = 0;
  const tx = {
    sql,
    now: () => "2026-10-16T00:00:00.000Z",
    newId: (prefix: string) =>
      `${prefix}_${String(++counter).padStart(26, "0")}`,
    registerBlobRef: () => ok(undefined),
    port: () => ({
      archive: () => ok(undefined),
      restore: (ref: unknown) => {
        restoredByGraph.push(ref);
        return ok(undefined);
      },
    }),
  } as unknown as Tx;
  return { db, sql, tx };
}

const archivedWorkspaces = new Set<string>();
const restoredByGraph: unknown[] = [];
const goneWorkspaces = new Set<string>();
const graph: ObjectGraphRead = {
  state: (ref) =>
    ref.id === OTHER_APP || goneWorkspaces.has(ref.id)
      ? "missing"
      : archivedWorkspaces.has(ref.id)
        ? "archived"
        : "active",
};
let reviewerMode: "full" | undefined;
const deps: OpenDeps = {
  graph,
  projects: {
    project: (id) => ({ id, archived: archivedWorkspaces.has(id) }) as never,
    projectByName: () => null,
  },
  apps: {
    app: (id) =>
      id === OTHER_APP
        ? null
        : ({ id, archived: archivedWorkspaces.has(id) } as never),
    appByName: () => ({
      ok: false,
      error: { code: "not_found", message: "app not found" },
    }),
  },
  agents: {
    agent: (id) =>
      id === SCOPED
        ? {
            id,
            handle: "scoped",
            name: "scoped",
            workspace: { kind: "app" as const, id: APP },
            runtime: "lophn" as const,
            defined: true,
            deployedSkills: [],
            browserProfile: null,
          }
        : id === REVIEWER
          ? {
              id,
              handle: "reviewer",
              workspace: null,
              name: "reviewer",
              ...(reviewerMode === undefined
                ? {}
                : { permissionMode: reviewerMode }),
              runtime: "lophn" as const,
              defined: true,
              deployedSkills: [],
              browserProfile: null,
            }
          : isLophn(id)
            ? {
                id,
                handle: "lophn",
                workspace: workspaceOfLophn(id),
                name: "lophn",
                runtime: "lophn" as const,
                defined: true,
                deployedSkills: [],
                browserProfile: null,
              }
            : null,
    agents: () => [],
    cardOf: () => null,
  },
  names: UNWIRED_WORKSPACE_DEPS.names,
  publish: () => {},
};

const user: RequestContext = {
  principal: "user",
  actor: "user",
  scope: { operations: [], targets: {} },
  conditions: {},
  credential_ref: "user",
};

function commandsOf() {
  return createConversationCommands({
    send: {
      router: { route: () => ok({ session: null }) },
      directory: { find: () => null, app: () => null },
    },
    catalog: () => [],
    open: () => deps,
    end: UNWIRED_END_DEPS,
  });
}

function open(
  tx: Tx,
  input: { id: string; agent: string; workspace: Workspace | null },
) {
  return commandsOf().open.handle(tx, user, input as never, {} as never);
}

test("archive한 session은 입력을 받지 않고 보관한 workspace의 session도 받지 않는다", () => {
  const { sql, tx } = store();
  archivedWorkspaces.clear();
  const directory = createSessionDirectory({ ...deps, sql: () => sql });
  const opened = open(tx, {
    id: "ses_a",
    agent: REVIEWER,
    workspace: { kind: "app", id: APP },
  });
  assert.ok(opened.ok);
  const session = opened.value.id as never;
  assert.deepStrictEqual(directory.find(session)?.accepting, true);

  // workspace를 보관하면 session은 열린 채 남고 입력만 거절한다. 다시 꺼내면 이어서 받는다.
  archivedWorkspaces.add(APP);
  assert.deepStrictEqual(directory.find(session)?.accepting, false);
  assert.deepStrictEqual(
    sql.get("select lifecycle from sessions where id = ?", [session])?.[
      "lifecycle"
    ],
    "open",
  );
  archivedWorkspaces.delete(APP);
  assert.deepStrictEqual(directory.find(session)?.accepting, true);

  const row = sql.get("select state_seq from sessions where id = ?", [session]);
  const archived = commandsOf().archive.handle(
    tx,
    user,
    { session },
    { state_seq: String(row?.["state_seq"]) },
  );
  assert.ok(archived.ok);
  assert.deepStrictEqual(directory.find(session)?.accepting, false);
  assert.deepStrictEqual(acceptsInput({ lifecycle: "archived" }, false), false);

  // resume은 보관한 session을 다시 연다. 다시 열면 입력을 받고, 그 workspace가 보관돼 있으면 열지 않는다.
  archivedWorkspaces.add(APP);
  const blocked = directory.reopen(tx, session);
  assert.ok(!blocked.ok && blocked.error.code === "conflict");
  archivedWorkspaces.delete(APP);
  // 되살림은 그래프를 지나야 `restored` 정리가 돈다. 보관한 workspace 때문에 거절된 시도는 부르지 않는다.
  assert.deepStrictEqual(restoredByGraph, []);
  assert.ok(directory.reopen(tx, session).ok);
  assert.deepStrictEqual(restoredByGraph, [{ kind: "session", id: session }]);
  assert.deepStrictEqual(directory.find(session)?.accepting, true);

  // 보관한 workspace에는 새 session도 열리지 않는다.
  archivedWorkspaces.add(APP);
  const refused = open(tx, {
    id: "ses_b",
    agent: REVIEWER,
    workspace: { kind: "app", id: APP },
  });
  assert.ok(!refused.ok && refused.error.code === "conflict");
  archivedWorkspaces.clear();
});

// agent가 archived 앱 workspace로 보낸 call은 없는 앱과 같이 not_found다. 사람이 그 workspace를 여는 길은 conflict 그대로다.
test("agent가 archived 앱 workspace에 session을 열면 not_found이고 사람은 conflict다", () => {
  const { sql, tx } = store();
  archivedWorkspaces.clear();
  const directory = createSessionDirectory({ ...deps, sql: () => sql });
  const target = {
    agent: REVIEWER,
    workspace: { kind: "app" as const, id: APP },
  } as never;
  archivedWorkspaces.add(APP);
  const byAgent = directory.open(
    tx,
    target,
    { kind: "agent", session: "ses_from" as never },
    null,
  );
  assert.ok(!byAgent.ok && byAgent.error.code === "not_found");
  const byHuman = directory.open(tx, target, { kind: "human" }, null);
  assert.ok(!byHuman.ok && byHuman.error.code === "conflict");
  archivedWorkspaces.clear();

  // 없는 앱(`missing`)은 보관한 앱과 달리 agent에게도 workspace 검사의 conflict다(not_found는 보관한 앱만).
  const gone = {
    agent: REVIEWER,
    workspace: { kind: "app" as const, id: OTHER_APP },
  } as never;
  const goneByAgent = directory.open(
    tx,
    gone,
    { kind: "agent", session: "ses_from" as never },
    null,
  );
  assert.ok(!goneByAgent.ok && goneByAgent.error.code === "conflict");
});

// 앱이 없어진 workspace의 session도 보관한 workspace처럼 새 입력을 받지 않는다.
test("없는 workspace의 열린 session은 입력을 받지 않는다", () => {
  const { sql, tx } = store();
  archivedWorkspaces.clear();
  const directory = createSessionDirectory({ ...deps, sql: () => sql });
  const opened = open(tx, {
    id: "ses_gone",
    agent: REVIEWER,
    workspace: { kind: "app", id: APP },
  });
  assert.ok(opened.ok);
  assert.deepStrictEqual(
    directory.find(opened.value.id as never)?.accepting,
    true,
  );
  goneWorkspaces.add(APP);
  const found = directory.find(opened.value.id as never);
  assert.deepStrictEqual(found?.workspace_archived, true);
  assert.deepStrictEqual(found?.accepting, false);
  goneWorkspaces.clear();
});

test("fork는 이력만 복사하고 허락, 대기 요청, 열린 call, rewind 기록은 가져오지 않는다", () => {
  const { sql, tx } = store();
  archivedWorkspaces.clear();
  const opened = open(tx, {
    id: "ses_source",
    agent: REVIEWER,
    workspace: { kind: "app", id: APP },
  });
  assert.ok(opened.ok);
  const source = opened.value.id;
  const body = "a".repeat(64);
  for (const [seq, from] of [
    [1, "human"],
    [2, "agent"],
  ] as const) {
    sql.run(
      `insert into messages (id, session, from_kind, from_ref, call, reply_to,
         refs, delivery, turn, body, created_seq, created_at, state_seq)
       values (?, ?, ?, ?, ?, null, '[]', 'next_turn', 'trn_x', ?, ?, ?, ?)`,
      [
        `msg_${seq}`,
        source,
        from,
        from === "human" ? null : "ses_other",
        from === "human" ? null : "cal_open",
        body,
        seq,
        "2026-10-16T00:00:00.000Z",
        seq,
      ],
    );
  }
  // `!` 기록: 원본 turn이 가져간 것(3)과 아직 가져가지 않은 것(4).
  for (const [seq, turn] of [
    [3, "trn_x"],
    [4, null],
  ] as const) {
    sql.run(
      `insert into messages (id, session, from_kind, refs, delivery, shell, turn, body,
         created_seq, created_at, state_seq)
       values (?, ?, 'human', '[]', 'next_turn', 1, ?, ?, ?, ?, ?)`,
      [`msg_${seq}`, source, turn, body, seq, "2026-10-16T00:00:00.000Z", seq],
    );
  }
  sql.run(
    `update sessions set compaction_through_seq = 1, compaction_summary_call = 'mcl_x'
     where id = ?`,
    [source],
  );

  const fork = commandsOf().fork as CommandDefinition<typeof forkSession>;
  const forked = fork.handle(
    tx,
    user,
    { id: "ses_fork", source, through_seq: "4" },
    undefined as never,
  );
  assert.ok(forked.ok);
  assert.deepStrictEqual(forked.value.copied_messages, 4);

  const copies = sql.all(
    "select from_kind, call, turn from messages where session = ? order by created_seq",
    ["ses_fork"],
  );
  assert.deepStrictEqual(
    copies.map((row) => row["from_kind"]),
    ["human", "agent", "human", "human"],
  );
  // 열린 call과 turn은 원래 session에 묶여 있어 새 session의 turn이 가져간 적이 없다. 다만 원본 turn이 이미 가져간
  // `!` 기록은 가져간 채로 복사해, 복사본의 첫 turn이 다시 가져가지 않는다.
  assert.deepStrictEqual(
    copies.map((row) => row["turn"]),
    [null, null, "trn_x", null],
  );
  const forkedRow = sql.get("select * from sessions where id = ?", [
    "ses_fork",
  ]);
  assert.deepStrictEqual(forkedRow?.["agent"], REVIEWER);
  assert.deepStrictEqual(forkedRow?.["workspace_kind"], "app");
  assert.deepStrictEqual(forkedRow?.["workspace_id"], APP);
  assert.deepStrictEqual(forkedRow?.["compaction_through_seq"], null);
  assert.deepStrictEqual(forkedRow?.["forked_from_session"], source);
});

test("열린 session의 agent와 workspace는 바뀌지 않고, 정의가 없는 agent나 없거나 보관한 workspace에는 열리지 않는다", () => {
  const { sql, tx } = store();
  archivedWorkspaces.clear();
  const rows = () =>
    Number(sql.get("select count(*) as n from sessions", [])?.["n"]);

  archivedWorkspaces.add(PROJECT);
  const refused: [string, Workspace | null, string][] = [
    [MISSING_AGENT, null, "not_found"],
    [REVIEWER, { kind: "app", id: OTHER_APP }, "conflict"],
    [REVIEWER, { kind: "project", id: PROJECT }, "conflict"],
    // 범위 agent는 자기 workspace 밖(home, 다른 workspace)에서는 없는 agent다.
    [SCOPED, null, "not_found"],
    [SCOPED, { kind: "project", id: PROJECT }, "not_found"],
    // lophn도 자기 workspace 밖에서는 없는 agent다. Home lophn은 Home에서만 열린다.
    [LOPHN_HOME_ID, { kind: "project", id: PROJECT }, "not_found"],
    [lophnIdOf({ kind: "project", id: PROJECT }), null, "not_found"],
  ];
  for (const [agent, workspace, code] of refused) {
    const done = open(tx, { id: "ses_bad", agent, workspace });
    assert.ok(!done.ok && done.error.code === code, `${agent} ${code}`);
    assert.deepStrictEqual(rows(), 0);
  }
  archivedWorkspaces.clear();

  assert.ok(
    open(tx, {
      id: "ses_scoped",
      agent: SCOPED,
      workspace: { kind: "app", id: APP },
    }).ok,
  );
  // 그 project의 lophn @ project, agt_… @ app은 열린다.
  assert.ok(
    open(tx, {
      id: "ses_project",
      agent: lophnIdOf({ kind: "project", id: PROJECT }),
      workspace: { kind: "project", id: PROJECT },
    }).ok,
  );
  reviewerMode = "full";
  assert.ok(
    open(tx, {
      id: "ses_app",
      agent: REVIEWER,
      workspace: { kind: "app", id: APP },
    }).ok,
  );
  reviewerMode = undefined;
  assert.deepStrictEqual(
    sql.get("select permission_mode from sessions where id = 'ses_app'", [])?.[
      "permission_mode"
    ],
    "full",
  );

  // 같은 id로 다른 workspace나 다른 agent를 열면 conflict이고 행은 그대로다.
  for (const input of [
    {
      id: "ses_app",
      agent: REVIEWER,
      workspace: { kind: "app", id: OTHER_APP },
    },
    {
      id: "ses_app",
      agent: LOPHN_HOME_ID,
      workspace: { kind: "app", id: APP },
    },
  ] as const) {
    const done = open(tx, input);
    assert.ok(!done.ok && done.error.code === "conflict");
  }
  const row = sql.get(
    "select agent, workspace_kind, workspace_id from sessions where id = 'ses_app'",
    [],
  );
  assert.deepStrictEqual(
    [row?.["agent"], row?.["workspace_kind"], row?.["workspace_id"]],
    [REVIEWER, "app", APP],
  );

  // 열린 행의 agent와 workspace는 trigger가 지킨다.
  assert.throws(() =>
    sql.run("update sessions set agent = 'lophn' where id = 'ses_app'", []),
  );
  assert.throws(() =>
    sql.run(
      "update sessions set workspace_kind = 'project', workspace_id = 'prj_x' where id = 'ses_app'",
      [],
    ),
  );
});

// 팀. root R 밑에서 spawn한 session은 R의 자손이고, 상한을 넘는 spawn은 session을 남기지 않는다.
function teamWorld() {
  const { sql, tx } = store();
  archivedWorkspaces.clear();
  const directory = createSessionDirectory({ ...deps, sql: () => sql });
  const at = { agent: REVIEWER, workspace: null } as never;
  const spawn = (parent: string | null) => {
    const opened = directory.open(
      tx,
      at,
      parent === null
        ? { kind: "human" }
        : { kind: "agent", session: parent as never },
      parent as never,
    );
    return opened.ok ? opened.value.session : opened;
  };
  const count = () =>
    Number(sql.get("select count(*) as n from sessions", [])?.["n"]);
  return { sql, tx, spawn, count };
}

test("max_depth와 max_members를 넘는 spawn은 conflict이고 session이 남지 않는다", () => {
  const { tx, spawn, count } = teamWorld();
  const root = commandsOf().open.handle(
    tx,
    user,
    { id: "ses_root", agent: REVIEWER, workspace: null } as never,
    {} as never,
  );
  assert.ok(root.ok);
  // 깊이: root 0 → 1 → 2는 되고 3은 안 된다(기본 max_depth 2).
  let parent = "ses_root";
  for (let depth = 1; depth <= 2; depth += 1) {
    parent = String(spawn(parent));
  }
  const before = count();
  const tooDeep = spawn(parent) as { ok: false; error: { code: string } };
  assert.deepStrictEqual(tooDeep.error.code, "conflict");
  assert.deepStrictEqual(count(), before);
  // 폭: root 아래 열린 자손이 이미 2다. 기본 max_members 8에 닿을 때까지 채우면 다음은 conflict다.
  for (let n = 2; n < 8; n += 1)
    assert.equal(typeof spawn("ses_root"), "string");
  const beforeFull = count();
  const full = spawn("ses_root") as { ok: false; error: { code: string } };
  assert.deepStrictEqual(full.error.code, "conflict");
  assert.deepStrictEqual(count(), beforeFull);
});

// 권한 경계다: 자식을 끝내고 새로 열고 끝난 자식을 되살리는 길로 팀 상한을 넘지 못한다.
test("끝난 자식을 되살려도 팀 상한을 넘지 못한다", () => {
  const { sql, tx, spawn } = teamWorld();
  const root = commandsOf().open.handle(
    tx,
    user,
    { id: "ses_root", agent: REVIEWER, workspace: null } as never,
    {} as never,
  );
  assert.ok(root.ok);
  const directory = createSessionDirectory({ ...deps, sql: () => sql });
  const children = Array.from({ length: 8 }, () => String(spawn("ses_root")));
  assert.ok(children.every((id) => id.startsWith("ses_")));
  sql.run("update sessions set lifecycle = 'archived' where id = ?", [
    children[0],
  ]);
  // 빈 자리에 새 자식이 들어가 다시 가득 찼다.
  assert.equal(typeof spawn("ses_root"), "string");
  const full = directory.reopen(tx, children[0] as never);
  assert.ok(!full.ok && full.error.code === "conflict");
  assert.deepStrictEqual(
    sql.get("select lifecycle from sessions where id = ?", [children[0]])?.[
      "lifecycle"
    ],
    "archived",
  );
  // 자리가 나면 되살아난다.
  sql.run("update sessions set lifecycle = 'archived' where id = ?", [
    children[1],
  ]);
  assert.ok(directory.reopen(tx, children[0] as never).ok);
});

// root의 보이지 않는 부모는 열 때 적은 opener 하나로 정한다. 여는 길마다 맞는 값이 적혀야 형제가 잘못 생기지 않는다.
test("session은 여는 길마다 맞는 opener로 열린다", () => {
  const { sql, tx, spawn } = teamWorld();
  const directory = createSessionDirectory({ ...deps, sql: () => sql });
  const at = { agent: REVIEWER, workspace: null } as never;
  const openerOf = (session: unknown) =>
    sql.get("select opener from sessions where id = ?", [String(session)])?.[
      "opener"
    ];
  const commands = commandsOf();
  const person = commands.open.handle(
    tx,
    user,
    { id: "ses_person", agent: REVIEWER, workspace: null } as never,
    {} as never,
  );
  assert.ok(person.ok);
  const run = commands.open.handle(
    tx,
    { ...user, principal: "machine:runs" },
    { id: "ses_run", agent: REVIEWER, workspace: null } as never,
    {} as never,
  );
  assert.ok(run.ok);
  const app = commands.appOpen.handle(
    tx,
    {
      ...user,
      principal: "machine:app-runtime",
      actor: "machine",
    } as RequestContext,
    {
      id: "ses_app",
      agent: REVIEWER,
      workspace: null,
      app: APP,
    } as never,
    {} as never,
  );
  assert.ok(app.ok, JSON.stringify(app));
  const flow = directory.open(tx, at, { kind: "program" }, null, {
    workflowOrigin: {
      project: PROJECT as never,
      workflow: "demo",
      instance: "wfi_00000000000000000000000001" as never,
      step: "a",
    },
  });
  assert.ok(flow.ok);
  const mail = directory.open(
    tx,
    at,
    {
      kind: "remote",
      machine: "mch_0aaaaaaaaaaaaaaaaaaaaaaaaa" as never,
      computer: "laptop",
      agent: "lophn",
      session: null,
      name: "Lophn",
    },
    null,
  );
  assert.ok(mail.ok, JSON.stringify(mail));
  const child = spawn("ses_person");
  assert.equal(typeof child, "string");
  assert.deepStrictEqual(
    [
      "ses_person",
      "ses_run",
      "ses_app",
      flow.value.session,
      mail.value.session,
      child,
    ].map(openerOf),
    ["person", "run", "app", "workflow", "machine", "agent"],
  );
});

// `/update` handoff만 팀 상한을 세지 않는다. 상한이 가득 차도 unlimited가 아닌 spawn은 conflict다.
test("가득 찬 팀에도 unlimited로 연 자식만 들어간다", () => {
  const { sql, tx, spawn } = teamWorld();
  const root = commandsOf().open.handle(
    tx,
    user,
    { id: "ses_root", agent: REVIEWER, workspace: null } as never,
    {} as never,
  );
  assert.ok(root.ok);
  for (let n = 0; n < 8; n += 1)
    assert.equal(typeof spawn("ses_root"), "string");
  const directory = createSessionDirectory({ ...deps, sql: () => sql });
  const open = (options?: { unlimited: true }) =>
    directory.open(
      tx,
      { agent: REVIEWER, workspace: null } as never,
      { kind: "agent", session: "ses_root" as never },
      "ses_root" as never,
      options,
    );
  const refused = open();
  assert.ok(!refused.ok && refused.error.code === "conflict");
  assert.ok(open({ unlimited: true }).ok);
});

// workflow_origin은 step을 넘길 때마다 바뀌고, spawn 자식만 열 때 부모 것을 이어받는다(일반 call로 열린 session은 아니다).
test("workflow_origin은 갱신되고 spawn 자식만 이어받으며 SessionStarted에 실린다", () => {
  const { sql, tx } = teamWorld();
  const events: Array<{ session: string; type: string; payload: unknown }> = [];
  const directory = createSessionDirectory({
    ...deps,
    publish: (event) => events.push(event as never),
    sql: () => sql,
  });
  const origin = (step: string) => ({
    project: PROJECT as never,
    workflow: "demo",
    instance: "wfi_00000000000000000000000001" as never,
    step,
  });
  const originOf = (session: string) =>
    sql.get("select workflow_origin from sessions where id = ?", [session])?.[
      "workflow_origin"
    ];
  const wfRoot = directory.open(
    tx,
    { agent: REVIEWER, workspace: null } as never,
    { kind: "program" },
    null,
    { workflowOrigin: origin("a") },
  );
  assert.ok(wfRoot.ok);
  const root = String(wfRoot.value.session);
  assert.deepStrictEqual(
    (events.at(-1)?.payload as { workflow_origin?: unknown })?.workflow_origin,
    origin("a"),
  );
  directory.setWorkflowOrigin(tx, root as never, origin("b"));
  assert.deepStrictEqual(JSON.parse(String(originOf(root))).step, "b");

  const spawned = directory.open(
    tx,
    { agent: REVIEWER, workspace: null } as never,
    { kind: "agent", session: root as never },
    root as never,
  );
  assert.ok(spawned.ok);
  const child = String(spawned.value.session);
  assert.deepStrictEqual(originOf(child), originOf(root));
  assert.deepStrictEqual(
    (events.at(-1)?.payload as { workflow_origin?: unknown })?.workflow_origin,
    origin("b"),
  );

  const called = directory.open(
    tx,
    { agent: REVIEWER, workspace: null } as never,
    { kind: "agent", session: root as never },
    null,
  );
  assert.ok(called.ok);
  assert.deepStrictEqual(originOf(called.value.session), null);
  assert.strictEqual(
    (events.at(-1)?.payload as { workflow_origin?: unknown })?.workflow_origin,
    undefined,
  );
});

test("session end는 자기 엄격한 자손만 잎부터 끝내고 형제의 자식은 forbidden이다", () => {
  const { sql, tx, spawn } = teamWorld();
  const root = String(spawn(null));
  const a = String(spawn(root));
  const b = String(spawn(root));
  const aChild = String(spawn(a));
  const as = (session: string): RequestContext => ({
    ...user,
    actor: `agent:${session}`,
  });
  const end = (by: string, target: string) =>
    commandsOf().sessionEnd.handle(
      tx,
      as(by),
      { session: target } as never,
      {} as never,
    );
  // b는 형제 a의 자식을 끝내지 못하고, 자기 자신이나 부모도 끝내지 못한다. 아무것도 닫히지 않는다.
  for (const target of [aChild, b, root]) {
    const refused = end(b, target);
    assert.ok(!refused.ok && refused.error.code === "forbidden");
  }
  const open = () =>
    sql.all("select id from sessions where lifecycle = 'open'", []).length;
  assert.deepStrictEqual(open(), 4);
  // root는 아래 어디든 끝낼 수 있고 대상 밑까지 닫는다.
  const done = end(root, a);
  assert.ok(done.ok);
  assert.deepStrictEqual(done.value.ended, [aChild, a]);
  assert.deepStrictEqual(open(), 2);
});

// project에서 부른 내장 coding agent는 그 project의 GUI 탭 팀원이 된다(core가 탭을 연다). Home과 앱에서 부른 것은 background다.
test("a built-in coding agent called into a project opens as a GUI tab member; Home and apps run in background", () => {
  const root = mkdtempSync(join(tmpdir(), "lophn-coding-member-"));
  try {
    const db = new DatabaseSync(join(root, "lophn.db"));
    for (const step of [...conversationTestSteps]) db.exec(step.sql);
    const sql: Sql = {
      run: (query, params) => db.prepare(query).run(...params),
      get: (query, params) => db.prepare(query).get(...params) as never,
      all: (query, params) => db.prepare(query).all(...params) as never,
    };
    let counter = 0;
    const tx = {
      sql,
      now: () => "2026-10-16T00:00:00.000Z",
      newId: (prefix: string) =>
        `${prefix}_${String(++counter).padStart(26, "0")}`,
      registerBlobRef: () => ok(undefined),
    } as unknown as Tx;
    const coding = {
      ...deps,
      agents: {
        ...deps.agents,
        agent: (id: string) =>
          id === "coding_claude"
            ? {
                id: "coding_claude" as never,
                handle: "claude",
                workspace: null,
                name: "Claude Code",
                runtime: "claude-code" as const,
                defined: true,
                deployedSkills: [],
                browserProfile: null,
              }
            : deps.agents.agent(id as never),
      },
    };
    const directory = createSessionDirectory({
      ...coding,
      sql: () => sql,
    });
    const call = (workspace: Workspace | null) =>
      directory.open(
        tx,
        { agent: "coding_claude", workspace } as never,
        { kind: "agent", session: "ses_from" as never },
        null,
      );
    const mark = (session: string) =>
      Number(
        sql.get("select in_tab from sessions where id = ?", [session])?.[
          "in_tab"
        ],
      );

    const member = call({ kind: "project", id: PROJECT });
    assert.ok(member.ok);
    assert.equal(mark(member.value.session), 1);
    for (const workspace of [null, { kind: "app" as const, id: APP }]) {
      const background = call(workspace);
      assert.ok(background.ok);
      assert.equal(mark(background.value.session), 0);
    }

    // 내장 coding agent도 open: "background"로 덮어쓰면 background(in_tab = 0)로 열린다.
    const forcedBg = directory.open(
      tx,
      {
        agent: "coding_claude",
        workspace: { kind: "project", id: PROJECT },
      } as never,
      { kind: "program" },
      null,
      { open: "background" },
    );
    assert.ok(forcedBg.ok);
    assert.equal(mark(forcedBg.value.session), 0);

    // custom harness agent도 agent 정의 open: "tab" 또는 options.open: "tab"이면 project에서 GUI 탭 팀원(in_tab = 1)으로 열린다.
    const customDir = createSessionDirectory({
      ...coding,
      agents: {
        ...coding.agents,
        agent: (id: string) =>
          id === "agt_custom_tab"
            ? {
                id: id as never,
                handle: "builder-neon",
                workspace: null,
                name: "Builder Neon",
                runtime: "antigravity" as const,
                open: "tab" as const,
                defined: true,
                deployedSkills: [],
                browserProfile: null,
              }
            : id === "agt_custom_bg"
              ? {
                  id: id as never,
                  handle: "reviewer",
                  workspace: null,
                  name: "Reviewer",
                  runtime: "antigravity" as const,
                  defined: true,
                  deployedSkills: [],
                  browserProfile: null,
                }
              : coding.agents.agent(id as never),
      },
      sql: () => sql,
    });
    const customDefaultTab = customDir.open(
      tx,
      {
        agent: "agt_custom_tab",
        workspace: { kind: "project", id: PROJECT },
      } as never,
      { kind: "program" },
      null,
    );
    assert.ok(customDefaultTab.ok);
    assert.equal(mark(customDefaultTab.value.session), 1);

    const customDefaultBg = customDir.open(
      tx,
      {
        agent: "agt_custom_bg",
        workspace: { kind: "project", id: PROJECT },
      } as never,
      { kind: "program" },
      null,
    );
    assert.ok(customDefaultBg.ok);
    assert.equal(mark(customDefaultBg.value.session), 0);

    const customOverrideTab = customDir.open(
      tx,
      {
        agent: "agt_custom_bg",
        workspace: { kind: "project", id: PROJECT },
      } as never,
      { kind: "program" },
      null,
      { open: "tab" },
    );
    assert.ok(customOverrideTab.ok);
    assert.equal(mark(customOverrideTab.value.session), 1);

    db.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// 느린 VPS에서 session 목록이 형제마다 명함을 만들어(model catalog 수백 KB를 매번 읽고 검사) read 기한을 넘겼고,
// reader가 격리돼 turn이 끝나지 못했다. 목록은 명함을 만들지 않고 agent 정의는 agent마다 한 번만 읽는다.
test("a harness choice is pinned when the session opens", () => {
  const { db, tx } = store();
  const first = {
    harness: "claude-code",
    config: { model: "deep-model", options: { effort: "high" } },
  };
  let choice = first;
  const openDeps: OpenDeps = {
    ...deps,
    agents: {
      ...deps.agents,
      agent(id) {
        const profile = deps.agents.agent(id);
        return profile === null
          ? null
          : {
              ...profile,
              runtime: "codex",
              harnessChoices: { deep: choice },
              defaultHarnessChoice: "deep",
            };
      },
    },
  };
  try {
    const openWith = (harnessChoice?: string) =>
      startSession(tx, openDeps, {
        id: tx.newId("ses"),
        agent: REVIEWER,
        workspace: null,
        harnessChoice,
      });
    const opened = openWith();
    assert.ok(opened.ok);
    choice = {
      harness: "opencode",
      config: { model: "new-model", options: { effort: "low" } },
    };
    assert.equal(opened.value.harness, "claude-code");
    assert.deepEqual(loadSession(tx, opened.value.id)?.harness_launch, {
      key: "deep",
      ...first,
    });
    const later = openWith("deep");
    assert.ok(later.ok);
    assert.deepEqual(later.value.harness_launch, { key: "deep", ...choice });
    const primary = openWith("default");
    assert.ok(primary.ok);
    assert.deepEqual(primary.value.harness_launch, {
      key: "default",
      harness: "codex",
    });
    const missing = openWith("missing");
    assert.ok(!missing.ok);
    assert.equal(missing.error.code, "invalid_input");
    assert.equal(
      db.prepare("select count(*) from sessions").get()?.["count(*)"],
      3,
    );
  } finally {
    db.close();
  }
});

test("session 목록은 명함을 만들지 않고 agent 정의는 agent마다 한 번만 읽는다", () => {
  const { sql, tx } = store();
  for (let n = 0; n < 5; n += 1) {
    assert.ok(
      open(tx, { id: `ses_r${n}`, agent: REVIEWER, workspace: null }).ok,
    );
  }
  let described = 0;
  const directory = createSessionDirectory({
    ...deps,
    agents: {
      ...deps.agents,
      cardOf: () => assert.fail("session listing built an agent card"),
    },
    names: {
      ...deps.names,
      describe: (agent) => {
        described += 1;
        return deps.names.describe(agent);
      },
    },
    sql: () => sql,
  });
  const listed = directory.listAround("ses_r0" as never).listed;
  assert.equal(listed.length, 4);
  assert.equal(described, 1);
});
