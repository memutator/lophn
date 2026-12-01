import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { ok } from "../../../base/mod.ts";
import {
  type AgentId,
  LOPHN_HOME_ID,
  MESSAGE_BODY_OWNER_KIND,
} from "../../../protocol/lophn-agent/mod.ts";
import type { RequestContext, Sql, Tx } from "../../../protocol/server/mod.ts";
import { JOB_OBJECTS } from "../../jobs/objects.ts";
import { jobsTestSteps } from "../../jobs/test-steps.ts";
import { agentDeleteWiring } from "../../main/daemon/wiring/agent-delete.ts";
import type { WiringContext } from "../../main/daemon/wiring/context.ts";
import { objectGraph, type ObjectCleanup } from "../../object-graph/ports.ts";
import { createObjectRegistry } from "../../object-graph/registry.ts";
import { createObjectGraphTx } from "../../object-graph/remove.ts";
import { installRouterEnvironment } from "../../router/environment.ts";
import { appSenderSchemaSteps } from "../../router/app-sender-schema.ts";
import { ROUTER_OBJECTS } from "../../router/objects.ts";
import {
  createCallStore,
  remoteSenderCallsSchemaSteps,
  workflowCallSchemaSteps,
  ROUTER_SCHEMA_STEPS,
} from "../../router/mod.ts";
import { LEDGER_SCHEMA_STEPS } from "../../storage/ledger/schema.ts";
import { MEMORY_DECLARATIONS } from "../memory/objects.ts";
import { MEMORY_SCHEMA_STEP } from "../memory/schema.ts";
import { turnSchemaSteps } from "../run-loop/schema.ts";
import { SESSION_OBJECTS } from "../session/objects.ts";
import { revertSchemaSteps } from "../session/rewind/mod.ts";
import { conversationTestSteps } from "../session/test-steps.ts";
import { toolsSchemaSteps } from "../tools/model.ts";
import { usageSchemaSteps } from "../usage/model.ts";
import { createNodeAgentFiles } from "./adapters/node-fs.ts";
import { createAgentCommands } from "./commands.ts";
import { createAgentDirectory } from "./directory.ts";
import { openAgentContext } from "./inspect.ts";
import { agentObjects } from "./objects.ts";
import type { AgentLookups } from "./ports.ts";
import { agentSlotOf, createAgentStore } from "./store.ts";
import type { Query } from "../../object-graph/declare.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../../object-graph/schema.ts";

const AGENT = "agt_00000000000000000000000001";
const OTHER = "agt_00000000000000000000000002";
const user = {} as RequestContext;
const agent = {
  actor: "agent:ses_00000000000000000000000001",
} as RequestContext;
const tx = { sql: {} } as unknown as Tx;

const lookups: AgentLookups = {
  workspaces: () => [],
  workspaceExists: () => false,
  workspaceArchived: () => false,
  skills: () => [],
  reaching: () => [],
  shared: () => [],
  mcp: () => [],
  sharedCommands: () => [],
  modelInfo: () => null,
  modelDefault: () => null,
  workspaceModel: () => null,
};

test("lophn은 지우거나 handle·avatar를 바꿀 수 없고, handle은 전역에 하나이고 바뀌지 않으며, agent 자격은 mcp_servers·skip·deployed_skills·remote_apps·extensions를 넣지 못한다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-agent-commands-"));
  try {
    const files = createNodeAgentFiles();
    const store = createAgentStore(files, root);
    const lophnSlot = agentSlotOf(root, LOPHN_HOME_ID);
    assert.ok(store.write(lophnSlot, "").ok);
    const before = store.read(lophnSlot);
    assert.ok(before.ok && before.value !== null);
    const beforeHash = before.value.hash;
    const commands = createAgentCommands({
      files,
      lookups: () => lookups,
      dataRoot: root,
    });
    const create = (
      id: string,
      definition: Record<string, unknown>,
      ctx: RequestContext = user,
    ) =>
      commands.create.handle(tx, ctx, { id, definition } as never, {} as never);
    const change = (definition: Record<string, unknown>) =>
      commands.change.handle(
        tx,
        user,
        { agent: LOPHN_HOME_ID, definition } as never,
        { hash: beforeHash },
      );

    const deleted = commands.delete.handle(
      tx,
      user,
      { agent: LOPHN_HOME_ID },
      { hash: beforeHash },
    );
    assert.ok(!deleted.ok);
    assert.equal(deleted.error.code, "forbidden");

    const avatarChange = change({
      handle: "lophn",
      name: "lophn",
      avatar: { kind: "character", shape: "arch", color: "sage" },
      body: "x",
    });
    assert.ok(!avatarChange.ok);
    assert.equal(avatarChange.error.code, "forbidden");
    const handleChange = change({ handle: "other", name: "lophn", body: "x" });
    assert.ok(!handleChange.ok);
    assert.equal(handleChange.error.code, "invalid_input");

    for (const handle of ["lophn", " LOPHN "]) {
      const refused = create(AGENT, { handle, name: "x", body: "x" });
      assert.ok(!refused.ok);
      assert.equal(refused.error.code, "invalid_input");
      assert.ok(
        (refused.error.details as { issues: { field: string }[] }).issues.some(
          (issue) => issue.field === "handle",
        ),
      );
    }

    assert.ok(
      create(AGENT, { handle: "reviewer", name: "Reviewer", body: "x" }).ok,
    );
    const twin = create(OTHER, {
      handle: "Reviewer",
      name: "Other",
      body: "x",
    });
    assert.ok(!twin.ok);
    assert.equal(twin.error.code, "invalid_input");
    // 보이는 이름은 겹쳐도 된다.
    assert.ok(
      create(OTHER, { handle: "reviewer2", name: "Reviewer", body: "x" }).ok,
    );
    const reviewer = store.read(agentSlotOf(root, AGENT));
    assert.ok(reviewer.ok && reviewer.value !== null);
    const reviewerHash = reviewer.value.hash;
    const moved = commands.change.handle(
      tx,
      user,
      {
        agent: AGENT,
        definition: { handle: "renamed", name: "Reviewer", body: "x" },
      } as never,
      { hash: reviewerHash },
    );
    assert.ok(!moved.ok);
    assert.equal(moved.error.code, "invalid_input");

    const humanOnly: Record<string, unknown> = {
      permission_mode: "full",
      mcp_servers: [],
      deployed_skills: [{ app: "notes", skill: "notes-guide" }],
      remote_apps: [
        {
          machine: "mch_00000000000000000000000001",
          app: "app_00000000000000000000000001",
          name: "notes",
          removed: [],
        },
      ],
    };
    for (const field of Object.keys(humanOnly)) {
      const refused = create(
        "agt_00000000000000000000000003",
        {
          handle: `with-${field}`.replace("_", "-"),
          name: `with-${field}`,
          body: "x",
          [field]: humanOnly[field],
        },
        agent,
      );
      assert.ok(!refused.ok, field);
      assert.equal(refused.error.code, "forbidden", field);
    }
    const refusedChange = commands.change.handle(
      tx,
      agent,
      {
        agent: LOPHN_HOME_ID,
        definition: {
          handle: "lophn",
          name: "lophn",
          body: "x",
          deployed_skills: [{ app: "notes", skill: "notes-guide" }],
        },
      } as never,
      { hash: beforeHash },
    );
    assert.ok(!refusedChange.ok);
    assert.equal(refusedChange.error.code, "forbidden");
    const refusedRemote = commands.change.handle(
      tx,
      agent,
      {
        agent: LOPHN_HOME_ID,
        definition: {
          handle: "lophn",
          name: "lophn",
          body: "x",
          remote_apps: humanOnly.remote_apps,
        },
      } as never,
      { hash: beforeHash },
    );
    assert.ok(!refusedRemote.ok);
    assert.equal(refusedRemote.error.code, "forbidden");

    // `skills_off`는 앱 skill이 닿는지도 정한다: 사람이 끈 것을 agent가 다시 켜지 못하고, 더 끄는 것은 된다.
    const base = { handle: "reviewer", name: "Reviewer", body: "x" };
    const person = commands.change.handle(
      tx,
      user,
      { agent: AGENT, definition: { ...base, skills_off: ["guide"] } } as never,
      { hash: reviewerHash },
    );
    assert.ok(person.ok);
    const turnedOff = store.read(agentSlotOf(root, AGENT));
    assert.ok(turnedOff.ok && turnedOff.value !== null);
    const tryChange = (skills_off: string[]) =>
      commands.change.handle(
        tx,
        agent,
        { agent: AGENT, definition: { ...base, skills_off } } as never,
        { hash: turnedOff.value!.hash },
      );
    const cleared = tryChange([]);
    assert.ok(!cleared.ok && cleared.error.code === "forbidden");
    const swapped = tryChange(["other"]);
    assert.ok(!swapped.ok && swapped.error.code === "forbidden");
    assert.ok(tryChange(["guide", "other"]).ok);

    // `mcp_off`도 같다.
    const afterSkills = store.read(agentSlotOf(root, AGENT));
    assert.ok(afterSkills.ok && afterSkills.value !== null);
    const mcpOff = [{ server_name: "fetch" }];
    const personMcp = commands.change.handle(
      tx,
      user,
      {
        agent: AGENT,
        definition: {
          ...base,
          skills_off: ["guide", "other"],
          mcp_off: mcpOff,
        },
      } as never,
      { hash: afterSkills.value.hash },
    );
    assert.ok(personMcp.ok);
    const withMcp = store.read(agentSlotOf(root, AGENT));
    assert.ok(withMcp.ok && withMcp.value !== null);
    const tryMcp = (mcp_off: unknown[]) =>
      commands.change.handle(
        tx,
        agent,
        {
          agent: AGENT,
          definition: { ...base, skills_off: ["guide", "other"], mcp_off },
        } as never,
        { hash: withMcp.value!.hash },
      );
    for (const dropped of [[], [{ server_name: "other" }]]) {
      const refusedMcp = tryMcp(dropped);
      assert.ok(!refusedMcp.ok && refusedMcp.error.code === "forbidden");
    }
    assert.ok(tryMcp([...mcpOff, { server_name: "docs" }]).ok);

    const after = store.read(lophnSlot);
    assert.ok(after.ok && after.value?.hash === beforeHash);
    const ids = store.agentIds();
    assert.ok(ids.ok);
    assert.deepEqual(ids.value, [AGENT, OTHER]);
  } finally {
    await rm(root, { recursive: true });
  }
});

test("옛 hash로 agent를 고치면 충돌이고 파일은 그대로다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-agent-commands-"));
  try {
    const files = createNodeAgentFiles();
    const commands = createAgentCommands({
      files,
      lookups: () => lookups,
      dataRoot: root,
    });
    const made = commands.create.handle(
      tx,
      user,
      {
        id: AGENT,
        definition: { handle: "reviewer", name: "reviewer", body: "v1" },
      },
      {} as never,
    );
    assert.ok(made.ok);
    const stale = commands.change.handle(
      tx,
      user,
      {
        agent: AGENT,
        definition: { handle: "reviewer", name: "reviewer", body: "v2" },
      },
      { hash: "0".repeat(64) },
    );
    assert.ok(!stale.ok);
    assert.equal(stale.error.code, "conflict");
    const store = createAgentStore(files, root);
    const kept = store.read(agentSlotOf(root, AGENT));
    assert.ok(kept.ok && kept.value?.hash === made.value.hash);
  } finally {
    await rm(root, { recursive: true });
  }
});

test("custom이 고른 tool 이름이 아무것도 아니면 저장을 거절하고, 내장 tool·MCP tool·extension tool만 받고 lophn 명령과 앱 command 이름은 거절한다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-agent-commands-"));
  try {
    const commands = createAgentCommands({
      files: createNodeAgentFiles(),
      lookups: () => lookups,
      dataRoot: root,
    });
    const create = (id: string, tools: string[]) =>
      commands.create.handle(
        tx,
        user,
        {
          id,
          definition: {
            handle: id,
            name: id,
            runtime: "custom",
            tools,
            body: "x",
          },
        } as never,
        {} as never,
      );
    const refused = create(AGENT, [
      "file.read",
      "call.reply",
      "notes.add-item",
      "lophn",
      "mcp__github",
      "ext__web",
    ]);
    assert.ok(!refused.ok);
    assert.equal(refused.error.code, "invalid_input");
    assert.deepEqual((refused.error.details as { issues: unknown[] }).issues, [
      { field: "tools.1", code: "unknown" },
      { field: "tools.2", code: "unknown" },
      { field: "tools.3", code: "unknown" },
      { field: "tools.4", code: "unknown" },
      { field: "tools.5", code: "unknown" },
    ]);
    assert.ok(create(OTHER, ["file.read", "mcp__github__create_issue"]).ok);
  } finally {
    await rm(root, { recursive: true });
  }
});

// 범위는 만든 session의 workspace로 정해진다. agent가 다른 workspace를 적어도 따르지 않는다.
test("agent가 만든 agent는 부른 session의 workspace에 범위가 잡히고 home이면 전역이다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-agent-commands-"));
  try {
    const files = createNodeAgentFiles();
    const sessionAt = (kind: string | null, id: string | null) =>
      ({
        sql: {
          get: () => ({
            id: "ses_00000000000000000000000001",
            agent: LOPHN_HOME_ID,
            workspace_kind: kind,
            workspace_id: id,
            lifecycle: "open",
            permission_mode: "workspace",
            created_seq: "1",
            state_seq: "1",
          }),
        },
      }) as unknown as Tx;
    const commands = createAgentCommands({
      files,
      lookups: () => ({ ...lookups, workspaceExists: () => true }),
      dataRoot: root,
    });
    const APP = "app_00000000000000000000000001";
    const made = (agentId: string, at: Tx) =>
      commands.create.handle(
        at,
        agent,
        {
          id: agentId,
          definition: {
            handle: agentId.slice(-3),
            name: "x",
            body: "x",
            workspace: {
              kind: "project",
              id: "prj_00000000000000000000000001",
            },
          },
        } as never,
        {} as never,
      );
    assert.ok(made(AGENT, sessionAt("app", APP)).ok);
    assert.ok(made(OTHER, sessionAt(null, null)).ok);
    const store = createAgentStore(files, root);
    const read = (id: string) => {
      const file = store.read(agentSlotOf(root, id));
      assert.ok(file.ok && file.value !== null);
      return file.value.text;
    };
    assert.match(
      read(AGENT),
      new RegExp(`workspace:\\n  kind: app\\n  id: ${APP}`),
    );
    assert.doesNotMatch(read(OTHER), /workspace:/);
  } finally {
    await rm(root, { recursive: true });
  }
});

// browser profile은 agent가 쓰는 cookie와 저장 login을 정한다. 깨지면 agent가 스스로 다른 profile의 로그인으로 옮겨 간다.
test("agent 자격은 정의의 browser_profile을 넣거나 바꾸지 못하고(forbidden) 사람은 된다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-agent-commands-"));
  try {
    const files = createNodeAgentFiles();
    const commands = createAgentCommands({
      files,
      lookups: () => lookups,
      dataRoot: root,
    });
    const WORK = `bpf_${"1".repeat(26)}`;
    const SHOP = `bpf_${"2".repeat(26)}`;
    const base = { handle: "shopper", name: "Shopper" };
    const refusedCreate = commands.create.handle(
      tx,
      agent,
      { id: OTHER, definition: { ...base, body: "x", browser_profile: WORK } },
      {} as never,
    );
    assert.ok(!refusedCreate.ok);
    assert.equal(refusedCreate.error.code, "forbidden");
    const made = commands.create.handle(
      tx,
      user,
      { id: AGENT, definition: { ...base, body: "v1", browser_profile: WORK } },
      {} as never,
    );
    assert.ok(made.ok);
    let hash = made.value.hash;
    const change = (ctx: RequestContext, definition: object) =>
      commands.change.handle(
        tx,
        ctx,
        { agent: AGENT, definition: { ...base, ...definition } } as never,
        { hash },
      );
    // 그대로 두면 agent도 다른 칸을 고친다.
    const kept = change(agent, { body: "v2", browser_profile: WORK });
    assert.ok(kept.ok);
    hash = kept.value.hash;
    for (const definition of [
      { body: "v3", browser_profile: SHOP },
      { body: "v3" },
    ]) {
      const refused = change(agent, definition);
      assert.ok(!refused.ok);
      assert.equal(refused.error.code, "forbidden");
    }
    const moved = change(user, { body: "v3", browser_profile: SHOP });
    assert.ok(moved.ok);
    const stored = createAgentStore(files, root).read(agentSlotOf(root, AGENT));
    assert.ok(stored.ok && stored.value !== null);
    assert.ok(stored.value.text.includes(`browser_profile: ${SHOP}`));
  } finally {
    await rm(root, { recursive: true });
  }
});

// agent를 지우면 사람 앞에서 그 agent의 session(보관한 것 포함)과 기록, 그 agent가 만들었거나 부르는 job, memory, 정의 file이 사라져야 하고
// 다른 agent의 것은 남아야 한다. 범위 밖 workspace의 agent 자격은 아무것도 지우지 못한다(권한 경계). 입력(`agent.delete`)부터 그래프를 거쳐
// session kind의 erase까지 이어 보고, 정의 file은 commit 뒤 정리 등록으로 지운다.
const GRAPH_STEPS = [
  ...LEDGER_SCHEMA_STEPS.filter((step) =>
    ["common-tables", "erase-windows", "blob-refs"].includes(step.id),
  ),
  ...conversationTestSteps,
  ...turnSchemaSteps,
  ...toolsSchemaSteps,
  ...usageSchemaSteps,
  ...revertSchemaSteps,
  ...ROUTER_SCHEMA_STEPS,
  ...appSenderSchemaSteps,
  ...remoteSenderCallsSchemaSteps,
  ...workflowCallSchemaSteps,
  ...jobsTestSteps,
  MEMORY_SCHEMA_STEP,
];

const PRJ_A = "prj_00000000000000000000000001";
const PRJ_B = "prj_00000000000000000000000002";
const AGT_GLOBAL = "agt_00000000000000000000000011" as AgentId;
const AGT_A = "agt_00000000000000000000000012" as AgentId;
const AGT_B = "agt_00000000000000000000000013" as AgentId;
const CALLER = "ses_00000000000000000000000099";
const AGT_KEEP = "agt_00000000000000000000000014" as AgentId;
const AT = "2026-11-23T00:00:00.000Z";

async function agentCleanups(root: string, secrets = new Set<string>()) {
  const cleanups: ObjectCleanup[] = [];
  const built = await agentDeleteWiring().build!({
    root: { path: root },
    secretStore: {
      names: () => ok([...secrets]),
      delete: async (name: string) => {
        secrets.delete(name);
        return ok({ name, configured: false });
      },
    },
    objects: { cleanup: (entry: ObjectCleanup) => cleanups.push(entry) },
  } as unknown as WiringContext);
  assert.ok(built.ok);
  return (name: string) => cleanups.find((entry) => entry.name === name)!;
}

async function graphFixture() {
  const root = await mkdtemp(join(tmpdir(), "lophn-agent-delete-"));
  const files = createNodeAgentFiles();
  const store = createAgentStore(files, root);
  const deps = {
    files,
    lookups: () => ({ ...lookups, workspaceExists: () => true }),
    dataRoot: root,
  };
  const commands = createAgentCommands(deps);
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  for (const step of GRAPH_STEPS) db.exec(step.sql);
  const sql: Sql = {
    run: (query, params = []) => db.prepare(query).run(...params),
    get: (query, params = []) => db.prepare(query).get(...params) as never,
    all: (query, params = []) => db.prepare(query).all(...params) as never,
  };
  const registry = createObjectRegistry([
    SESSION_OBJECTS,
    ROUTER_OBJECTS,
    agentObjects({
      directory: createAgentDirectory((q) => openAgentContext(deps, q)),
    }),
    JOB_OBJECTS,
    MEMORY_DECLARATIONS,
  ]);
  assert.ok(registry.ok);
  const tx = { sql, now: () => AT } as unknown as Tx;
  (tx as unknown as { port: unknown }).port = (key: unknown) =>
    key === objectGraph
      ? createObjectGraphTx(tx, registry.value)
      : { push: () => {} };
  installRouterEnvironment({
    deps: () =>
      ({
        directory: { find: () => null, membersUnder: () => [] },
        store: createCallStore(),
      }) as never,
    unattendedTurn: () => false,
  });
  const hashes = new Map<string, string>();
  for (const [id, workspace] of [
    [AGT_GLOBAL, undefined],
    [AGT_A, { kind: "project", id: PRJ_A }],
    [AGT_B, { kind: "project", id: PRJ_B }],
  ] as const) {
    const made = commands.create.handle(
      tx,
      {} as RequestContext,
      {
        id,
        definition: {
          handle: `bot-${id.slice(-2)}`,
          name: id,
          body: "x",
          workspace,
        },
      } as never,
      {} as never,
    );
    assert.ok(made.ok);
    hashes.set(id, made.value.hash);
  }
  let seq = 0;
  const seed = {
    session(
      id: string,
      agent: string,
      lifecycle: "open" | "archived",
      project?: string,
    ) {
      seq += 1;
      sql.run(
        `insert into sessions (id, agent, project, workspace_kind, workspace_id, lifecycle, created_seq, state_seq)
         values (?1, ?2, ?3, ?4, ?3, ?5, ?6, ?6)`,
        [
          id,
          agent,
          project ?? null,
          project ? "project" : null,
          lifecycle,
          seq,
        ],
      );
      // 기록 한 줄: 메시지와 그 본문 blob 참조가 session과 같이 가야 한다.
      const hash = "a".repeat(64);
      sql.run(
        `insert into messages (id, session, from_kind, body, created_seq, created_at, state_seq)
         values (?1, ?2, 'human', ?3, ?4, ?5, ?4)`,
        [`msg_${id}`, id, hash, 1000 + seq, AT],
      );
      sql.run("insert into blob_refs values (?, ?, 'body', ?, 1, 1)", [
        MESSAGE_BODY_OWNER_KIND,
        `msg_${id}`,
        hash,
      ]);
    },
    job(id: string, creator: string, runs: string) {
      sql.run(
        `insert into jobs (id, title, creator_agent, creator_workspace, every, at, trigger, action, missed_policy, enabled, created_at, updated_at)
         values (?1, ?1, ?2, null, '1h', null, null, ?3, 'run', 1, ?4, ?4)`,
        [
          id,
          creator,
          JSON.stringify({
            kind: "agent_run",
            agent: runs,
            agent_workspace: null,
            prompt: "hi",
          }),
          AT,
        ],
      );
      sql.run(
        "insert into job_runs (id, job, due_at, missed_count, state, created_at) values (?, ?, ?, 0, 'done', ?)",
        [`jbr_${id}`, id, AT, AT],
      );
    },
    memory(id: string, agent: string) {
      sql.run(
        `insert into memory_entries (id, scope, owner, text, written_at, version, seq)
         values (?, 'agent', ?, 'note', ?, 1, 1)`,
        [id, agent, AT],
      );
    },
  };
  const rowsOf = () =>
    Object.fromEntries(
      Object.entries({
        sessions: "select id from sessions",
        messages: "select id from messages",
        blob_refs: "select owner_key as id from blob_refs",
        jobs: "select id from jobs",
        job_runs: "select id from job_runs",
        memory: "select id from memory_entries",
      }).map(([name, query]) => [
        name,
        sql.all(`${query} order by id`, []).map((row) => String(row["id"])),
      ]),
    );
  return { root, store, commands, tx, hashes, seed, rowsOf };
}

// 이름의 `_<tag>`가 그 agent의 것이다(G: 전역, A: project A, B: project B).
const TAGS = [
  ["G", AGT_GLOBAL],
  ["A", AGT_A],
  ["B", AGT_B],
] as const;
type Tag = (typeof TAGS)[number][0];

type Case = {
  name: string;
  // 부르는 쪽: 사람이거나, 그 session의 workspace에서 부르는 agent(null은 Home).
  caller: "user" | { project: string | null };
  target: Tag;
  deleted: boolean;
};

const CASES: Case[] = [
  {
    name: "사람은 어느 범위의 agent든 지운다",
    caller: "user",
    target: "A",
    deleted: true,
  },
  {
    name: "Home agent는 project 범위의 agent를 지운다",
    caller: { project: null },
    target: "B",
    deleted: true,
  },
  {
    name: "project agent는 자기 범위의 agent를 지운다",
    caller: { project: PRJ_A },
    target: "A",
    deleted: true,
  },
  {
    name: "project agent는 전역 agent를 못 지운다",
    caller: { project: PRJ_A },
    target: "G",
    deleted: false,
  },
  {
    name: "project agent는 다른 project의 agent를 못 지운다",
    caller: { project: PRJ_A },
    target: "B",
    deleted: false,
  },
];

for (const row of CASES) {
  test(`agent.delete: ${row.name}`, async () => {
    const f = await graphFixture();
    try {
      // agent마다 열린 session과 보관한 session, 그 agent가 만든 job, 그 agent를 부르는 job, memory 항목을 둔다.
      for (const [tag, agent] of TAGS) {
        f.seed.session(`ses_${tag}_open`, agent, "open");
        f.seed.session(`ses_${tag}_old`, agent, "archived");
        f.seed.job(`job_${tag}_made`, agent, AGT_KEEP);
        f.seed.job(`job_${tag}_call`, AGT_KEEP, agent);
        f.seed.memory(`mem_${tag}`, agent);
      }
      // 부르는 agent의 session. 그 session의 workspace가 범위다.
      f.seed.session(
        CALLER,
        AGT_KEEP,
        "open",
        row.caller === "user" ? undefined : (row.caller.project ?? undefined),
      );
      const before = f.rowsOf();
      const target = TAGS.find(([tag]) => tag === row.target)![1];
      const done = f.commands.delete.handle(
        f.tx,
        (row.caller === "user"
          ? { actor: "user" }
          : { actor: `agent:${CALLER}` }) as RequestContext,
        { agent: target },
        { hash: f.hashes.get(target)! },
      );
      const after = f.rowsOf();
      if (!row.deleted) {
        assert.ok(!done.ok);
        assert.equal(done.error.code, "forbidden");
        assert.deepStrictEqual(after, before);
        return;
      }
      assert.ok(done.ok, JSON.stringify(done));
      const mine = new RegExp(`_${row.target}(_|$)`);
      const kept = (rows: string[]) => rows.filter((id) => !mine.test(id));
      assert.deepStrictEqual(after, {
        sessions: kept(before.sessions),
        messages: kept(before.messages),
        blob_refs: kept(before.blob_refs),
        jobs: kept(before.jobs),
        job_runs: kept(before.job_runs),
        memory: kept(before.memory),
      });
      // 정의 file은 commit 뒤 정리가 지운다. 지운 agent의 것만 간다.
      const cleanup = (await agentCleanups(f.root))("agents.files");
      assert.equal(cleanup.kind, "agent");
      assert.ok((await cleanup.run(target)).ok);
      const left = f.store.agentIds();
      assert.ok(left.ok);
      assert.deepStrictEqual(
        left.value,
        TAGS.map(([, id]) => id)
          .filter((id) => id !== target)
          .sort(),
      );
    } finally {
      await rm(f.root, { recursive: true, force: true });
    }
  });
}

// MCP secret은 지운 agent의 것만 가야 하고, 되풀이해도 같아야 한다(실패하면 그래프가 다시 한다). `provider.*`와 다른 agent의 secret이 지워지면 못 쓴다.
test("agent를 지운 뒤의 정리는 mcp.<agent>.·mcp-oauth.<agent>. secret만 지우고 두 번 돌아도 같다", async () => {
  const secrets = new Set([
    `mcp.${AGT_A}.github.token`,
    `mcp-oauth.${AGT_A}.notion.access`,
    `mcp.${AGT_B}.github.token`,
    "mcp.global.docs.token",
    "provider.anthropic.key",
  ]);
  const secretsCleanup = (await agentCleanups("/unused", secrets))(
    "agents.mcp-secrets",
  );
  assert.deepStrictEqual(await secretsCleanup.preview!(AGT_A), {
    label: "MCP secret",
    count: 2,
  });
  const rest = [
    `mcp.${AGT_B}.github.token`,
    "mcp.global.docs.token",
    "provider.anthropic.key",
  ].sort();
  for (let again = 0; again < 2; again++) {
    assert.ok((await secretsCleanup.run(AGT_A)).ok);
    assert.deepStrictEqual([...secrets].sort(), rest);
  }
  assert.equal(await secretsCleanup.preview!(AGT_A), null);
});

// 앱의 lophn은 file이 없어도 agent라 정의를 쓰기 전에는 앱을 지울 때 "지워지는 agent"로 세면 안 된다(미리보기가 거짓이 된다).
test("앱 범위 agent 참조는 앱의 lophn을 정의 file을 쓴 뒤에만 찾는다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-agent-app-ref-"));
  try {
    const app = "app_00000000000000000000000001";
    const lophn = `lophn_${app}` as AgentId;
    const deps = {
      files: createNodeAgentFiles(),
      lookups: () => ({
        ...lookups,
        workspaces: () => [{ kind: "app" as const, id: app }],
        workspaceExists: () => true,
      }),
      dataRoot: root,
    };
    const ref = agentObjects({
      directory: createAgentDirectory((q) => openAgentContext(deps, q)),
    }).files![0]!;
    const q = {} as Query;
    assert.deepStrictEqual(ref.find(q, app), []);
    await mkdir(join(root, "agents"), { recursive: true });
    await writeFile(join(root, "agents", `${lophn}.md`), "");
    assert.deepStrictEqual(
      ref.find(q, app).map((found) => found.id),
      [lophn],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
