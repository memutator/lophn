import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createIdSource, err, type Logger, ok } from "../../base/mod.ts";
import {
  createKnownSecretRegistry,
  createProductRedactor,
} from "../../base/redaction/mod.ts";
import type { Id } from "../../protocol/base/mod.ts";
import { blocksText } from "../../protocol/lophn-agent/mod.ts";
import type { Tx } from "../../protocol/server/mod.ts";
import { createWorkflowFiles } from "../main/daemon/wiring/workflows-files.ts";
import { createRouter } from "../router/mod.ts";
import type { RoutedInput } from "../router/ports.ts";
import { createSql } from "../storage/ledger/sqlite.ts";
import { createWorkflowCommands } from "./commands.ts";
import { entryOf } from "./declaration.ts";
import { redactJsonValues, stepBody } from "./plan.ts";
import type {
  DefinitionFile,
  StepTurn,
  WorkflowAgents,
  WorkflowDefinitions,
  WorkflowFiles,
  WorkflowFlows,
  WorkflowRemote,
  WorkflowWorktrees,
} from "./ports.ts";
import { createWorkflowReads } from "./reads.ts";
import { createWorkflowService } from "./service.ts";
import {
  appendLine,
  insertInstance,
  lastReports,
  loadInstance,
  loadLines,
  loadTasks,
  runningInstances,
} from "./store.ts";
import { applyWorkflowSchema } from "./test-ledger.ts";

// ledger 표 대신 메모리에 `(project, name)`마다 id를 준다. 이름을 바꿔도 id는 그대로다.
function testDefinitions(): WorkflowDefinitions {
  let n = 0;
  const rows = new Map<string, { project: string; name: string }>();
  const find = (project: string, name: string) =>
    [...rows].find(
      ([, row]) => row.project === project && row.name === name,
    )?.[0];
  return {
    ensure(project, names) {
      return ok(
        Object.fromEntries(
          names.map((name) => {
            const id =
              find(project, name) ??
              `wfl_01h${String((n += 1)).padStart(23, "0")}`;
            rows.set(id, { project, name });
            return [name, id];
          }),
        ),
      );
    },
    rename(project, from, to) {
      const id = find(project, from);
      if (id !== undefined) rows.set(id, { project, name: to });
      return ok(undefined);
    },
    where: (id) => rows.get(id) ?? null,
  };
}

const FLOW = "wfi_01hzzzzzzzzzzzzzzzzzzzzzza";
const AGENT = "wfi_01hzzzzzzzzzzzzzzzzzzzzzzb";
const PRJ = "prj_01hzzzzzzzzzzzzzzzzzzzzzza";
const AT = "2026-10-22T00:00:00.000Z";

function tasksOf(sql: Parameters<typeof loadTasks>[0], instance: string) {
  const tasks = loadTasks(sql, instance);
  assert.ok(tasks.ok);
  return tasks.value;
}

const logger: Logger = {
  log: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  flush: () => Promise.resolve(),
};

// 켤 때 code_snapshot과 checkpoint가 없는 pre-Phase-4 running flow instance는 replay하지 않고
// lophn_restarted 줄을 남겨 blocked(running)로 둔다. agent instance는 handed 줄이 없을 뿐 건드리지 않는다.
test("reconcile marks pre-Phase-4 running flow instance blocked without relaunching and leaves an agent instance alone", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    applyWorkflowSchema(db);
    const sql = createSql(db, () => true);
    const tx = {
      sql,
      now: () => AT,
      newId: (prefix: string) => `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzzc`,
      port: () => ({ push: () => {}, state: () => "active" }),
    } as unknown as Tx;
    const commands = createWorkflowCommands(() => {
      throw new Error("router is not used");
    });
    const ctx = { actor: "machine" } as never;
    const launched: unknown[] = [];
    const flows: WorkflowFlows = {
      launch: (start) => {
        launched.push(start);
        return Promise.resolve(ok(undefined));
      },
      stop: () => Promise.resolve(ok(undefined)),
    };
    const kinds = (id: string) => {
      const lines = loadLines(sql, id, { after: 0, limit: null });
      assert.ok(lines.ok);
      return lines.value.map((l) => l.kind);
    };
    const stateOf = (id: string) => {
      const loaded = loadInstance(sql, id);
      assert.ok(loaded.ok && loaded.value !== null);
      return loaded.value.state;
    };

    const created = commands.create.handle(
      tx,
      ctx,
      {
        id: FLOW,
        project: PRJ,
        workflow: "demo",
        input: "go",
        participants: {},
        steps: [],
        started_by: { kind: "user" },
        handoff: null,
      },
      {},
    );
    assert.ok(created.ok);
    insertInstance(sql, {
      id: AGENT,
      project: PRJ,
      workflow: "demo",
      input: "go",
      participants: { planner: { agent: "lophn" } },
      steps: [],
      started_by: { kind: "user" },
      created_at: AT,
    });
    appendLine(sql, AGENT, AT, {
      kind: "started",
      by: { kind: "user" },
      step: "a",
      text: "go",
    });

    const service = createWorkflowService({
      files: {} as never,
      projects: {
        resolve: () =>
          Promise.resolve(ok({ id: PRJ as Id<"prj">, name: "demo" })),
        nameOf: () => Promise.resolve(ok("demo")),
      },
      turns: {} as never,
      remote: {} as never,
      logger,
      store: {
        create: (input) =>
          Promise.resolve(commands.create.handle(tx, ctx, input, {})),
        apply: (input, compare) =>
          Promise.resolve(commands.apply.handle(tx, ctx, input, compare)),
        read: (id) => {
          const instance = loadInstance(sql, id);
          const lines = loadLines(sql, id, { after: 0, limit: null });
          const reports = lastReports(sql, id);
          assert.ok(
            instance.ok && instance.value !== null && lines.ok && reports.ok,
          );
          return Promise.resolve(
            ok({
              instance: instance.value,
              lines: lines.value,
              last_reports: reports.value,
              tasks: tasksOf(sql, id),
              next_cursor: null,
            } as never),
          );
        },
        running: () => Promise.resolve(runningInstances(sql)),
      },
      flows,
      ids: createIdSource({
        clock: { now: () => AT } as never,
        random: {} as never,
      }),
    });

    const agentBefore = kinds(AGENT);
    await service.reconcile();

    assert.deepStrictEqual(kinds(FLOW), ["started", "lophn_restarted"]);
    assert.deepStrictEqual(stateOf(FLOW), "running");
    assert.deepStrictEqual(kinds(AGENT), agentBefore);
    assert.deepStrictEqual(stateOf(AGENT), "running");
    assert.deepStrictEqual(launched, []);
  } finally {
    db.close();
  }
});

const SES_A = "ses_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"ses">;
const SES_B = "ses_01hzzzzzzzzzzzzzzzzzzzzzzb" as Id<"ses">;
const _TRN_1 = "trn_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"trn">;
const _TRN_2 = "trn_01hzzzzzzzzzzzzzzzzzzzzzzb" as Id<"trn">;
const lophnAtWorkspace = { agent: "lophn", workspace: null } as const;

function makeHarness(options?: {
  openCalls?: () => number;
  stepTurn?: () => StepTurn | null;
  resolveOpen?: () => boolean;
  pendingMessages?: () => boolean;
  turnRunning?: () => boolean;
  lastTurn?: () => StepTurn | null;
  worktrees?: WorkflowWorktrees;
}) {
  const db = new DatabaseSync(":memory:");
  applyWorkflowSchema(db);
  const sql = createSql(db, () => true);
  const delivered: { session: string; input: RoutedInput }[] = [];
  const openedHarnessChoices: (string | undefined)[] = [];
  let openedCount = 0;
  let openCalls = options?.openCalls ?? (() => 0);
  let stepTurn = options?.stepTurn ?? (() => null);
  let canResolve = options?.resolveOpen ?? (() => true);
  let pendingMessages = options?.pendingMessages ?? (() => false);
  let turnRunning = options?.turnRunning ?? (() => false);
  let lastTurn = options?.lastTurn ?? (() => null);
  const tx = {
    sql,
    now: () => AT,
    newId: (prefix: string) => `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzzc`,
    port: () => ({ push: () => {}, state: () => "active" }),
  } as unknown as Tx;
  const router = createRouter({
    directory: {
      find: (session) =>
        session === SES_A || session === SES_B
          ? ({
              session,
              transport: "lophn",
              agent: lophnAtWorkspace,
              accepting: true,
              open: true,
              spawned_by: null,
              opened_by_machine: null,
              virtual_parent: null,
              editor: null,
              runs_on: null,
            } as never)
          : null,
      resolveAddress: () =>
        canResolve()
          ? ok(lophnAtWorkspace)
          : err({ code: "not_found", message: "agent not found" }),
      archive: () => ok(false),
      listAround: () => ({ listed: [], omitted: 0 }),
      reopen: () => ok(undefined),
      membersOn: () => [],
      membersFrom: () => [],
      membersUnder: () => [],
      setWorkflowOrigin: () => {},
      openMember: () => err({ code: "forbidden", message: "not in this test" }),
      open: (_tx, _agent, _from, _parent, options) => {
        openedHarnessChoices.push(options?.harnessChoice);
        openedCount += 1;
        return ok({
          session: openedCount === 1 ? SES_A : SES_B,
          transport: "lophn",
          agent: lophnAtWorkspace,
          accepting: true,
          open: true,
          spawned_by: null,
          opened_by_machine: null,
          virtual_parent: null,
          editor: null,
          runs_on: null,
        } as never);
      },
      app: () => null,
      accepts: () => null,
      projectOfIdentity: () => null,
      identityOfProject: () => ok("pri_test"),
      appIdOf: () => err({ code: "not_found", message: "app not found" }),
    },
    store: { insert: () => ok(undefined) } as never,
    outbox: {} as never,
    seen: {} as never,
    self: () => "mch_self",
    steps: {} as never,
    announce: () => {},
    transport: {
      deliver: (_tx, to, input) => {
        delivered.push({ session: to.session, input });
        return ok(undefined);
      },
      cancel: () => ok(undefined),
      withdraw: () => ok(undefined),
    },
  });
  const commands = createWorkflowCommands(() => ok(router));
  const ctx = { actor: "machine" } as never;
  const remote: WorkflowRemote = {
    computer: () => err({ code: "not_found", message: "none" }),
    workspace: () => err({ code: "not_found", message: "none" }),
    handOf: () => ok(null),
  };
  const service = createWorkflowService({
    files: {} as never,
    projects: {
      resolve: () =>
        Promise.resolve(ok({ id: PRJ as Id<"prj">, name: "demo" })),
      nameOf: () => Promise.resolve(ok("demo")),
    },
    turns: {
      stopSession: () => Promise.resolve(ok(undefined)),
      stepTurn: () => Promise.resolve(ok(stepTurn())),
      openOutgoingCalls: () => Promise.resolve(ok(openCalls())),
      hasPendingMessages: () => Promise.resolve(ok(pendingMessages())),
      isTurnRunning: () => Promise.resolve(ok(turnRunning())),
      lastTurn: () => Promise.resolve(ok(lastTurn())),
    },
    remote,
    logger,
    store: {
      create: (input) =>
        Promise.resolve(commands.create.handle(tx, ctx, input, {})),
      apply: (input, compare) =>
        Promise.resolve(commands.apply.handle(tx, ctx, input, compare)),
      read: (id) => {
        const instance = loadInstance(sql, id);
        const lines = loadLines(sql, id, { after: 0, limit: null });
        const reports = lastReports(sql, id);
        assert.ok(
          instance.ok && instance.value !== null && lines.ok && reports.ok,
        );
        return Promise.resolve(
          ok({
            instance: instance.value,
            lines: lines.value,
            last_reports: reports.value,
            tasks: tasksOf(sql, id),
            remote_steps: [],
            as_of_seq: "1",
            next_cursor: null,
          }),
        );
      },
      running: () => Promise.resolve(runningInstances(sql)),
    },
    flows: {
      launch: () => Promise.resolve(ok(undefined)),
      stop: () => Promise.resolve(ok(undefined)),
    },
    ...(options?.worktrees === undefined
      ? {}
      : { worktrees: options.worktrees }),
    ids: createIdSource({
      clock: { now: () => AT } as never,
      random: {} as never,
    }),
  });
  const linesOf = (id: string) => {
    const lines = loadLines(sql, id, { after: 0, limit: null });
    assert.ok(lines.ok);
    return lines.value;
  };
  return {
    db,
    sql,
    tx,
    ctx,
    commands,
    service,
    delivered,
    openedHarnessChoices,
    linesOf,
    get openedCount() {
      return openedCount;
    },
    setOpenCalls(fn: () => number) {
      openCalls = fn;
    },
    setStepTurn(fn: () => StepTurn | null) {
      stepTurn = fn;
    },
    setCanResolve(fn: () => boolean) {
      canResolve = fn;
    },
    setPendingMessages(fn: () => boolean) {
      pendingMessages = fn;
    },
    setTurnRunning(fn: () => boolean) {
      turnRunning = fn;
    },
    setLastTurn(fn: () => StepTurn | null) {
      lastTurn = fn;
    },
  };
}

// Phase 3 Core: declaration invalid_inputs, ListWorkflows callable_agents, StartWorkflow validation
// (missing required, when-hidden skipped, callable agent check), YAML Inputs: injection, and
// recursive fail-closed redaction of inputs before persisting / launching flow.
test("declaration reports invalid_inputs without crashing and ListWorkflows returns inputs, outputs, and callable_agents", async () => {
  const validYaml = [
    "kind: agent",
    "inputs:",
    "  env:",
    "    type: select",
    "    options: [staging, prod]",
    "    default: staging",
    "outputs:",
    "  report:",
    "    type: path",
    "participants:",
    "  worker: { agent: lophn }",
    "steps:",
    "  run:",
    "    by: worker",
    "    prompt: do work",
  ].join("\n");
  const badSelectYaml = [
    "kind: agent",
    "inputs:",
    "  env:",
    "    type: select",
    "participants:",
    "  worker: { agent: lophn }",
    "steps:",
    "  run:",
    "    by: worker",
    "    prompt: do work",
  ].join("\n");
  const badTypeYaml = [
    "kind: agent",
    "inputs:",
    "  env:",
    "    type: not_a_type",
    "participants:",
    "  worker: { agent: lophn }",
    "steps:",
    "  run:",
    "    by: worker",
    "    prompt: do work",
  ].join("\n");

  const defFiles: DefinitionFile[] = [
    {
      name: "good",
      declaration: validYaml,
      flow: false,
      artifacts: { static: false, instance: false },
    },
    {
      name: "bad-select",
      declaration: badSelectYaml,
      flow: false,
      artifacts: { static: false, instance: false },
    },
    {
      name: "bad-type",
      declaration: badTypeYaml,
      flow: false,
      artifacts: { static: false, instance: false },
    },
  ];
  const directBad = entryOf(PRJ as Id<"prj">, "demo/bad-select", defFiles[1]!);
  assert.equal(directBad.state, "invalid");
  assert.equal(directBad.startable, false);
  assert.equal(directBad.problem?.reason, "invalid_inputs");
  assert.match(directBad.problem?.message ?? "", /inputs\.env/);

  const files: WorkflowFiles = {
    list: () => Promise.resolve(ok(defFiles)),
  };
  const agents: WorkflowAgents = {
    listCallable: () =>
      Promise.resolve(
        ok([
          { name: "lophn", label: "Lophn", kind: "lophn" },
          { name: "coding_codex", label: "Codex", kind: "codex" },
        ]),
      ),
  };
  const service = createWorkflowService({
    files,
    projects: {
      resolve: () =>
        Promise.resolve(ok({ id: PRJ as Id<"prj">, name: "demo" })),
      nameOf: () => Promise.resolve(ok("demo")),
    },
    agents,
    turns: {} as never,
    store: { insert: () => ok(undefined) } as never,
    flows: {} as never,
    remote: {} as never,
    ids: createIdSource({
      clock: { now: () => AT } as never,
      random: {} as never,
    }),
    logger,
  });

  const listed = await service.list({ project: "demo" }, null);
  assert.ok(listed.ok);
  assert.equal(listed.value.workflows.length, 3);
  assert.deepStrictEqual(listed.value.callable_agents, [
    { name: "lophn", label: "Lophn", kind: "lophn" },
    { name: "coding_codex", label: "Codex", kind: "codex" },
  ]);

  const good = listed.value.workflows.find((w) => w.name === "good")!;
  assert.equal(good.startable, true);
  assert.ok(good.inputs?.env !== undefined);
  assert.ok(good.outputs?.report !== undefined);

  const badSelect = listed.value.workflows.find(
    (w) => w.name === "bad-select",
  )!;
  assert.equal(badSelect.startable, false);
  assert.equal(badSelect.problem?.reason, "invalid_inputs");

  const badType = listed.value.workflows.find((w) => w.name === "bad-type")!;
  assert.equal(badType.startable, false);
  assert.equal(badType.problem?.reason, "invalid_inputs");
});

test("StartWorkflow validates inputs (required, when-hidden, callable agent), injects Inputs: into YAML body, and forwards redacted inputs to flow launch", async () => {
  const h = makeHarness();
  try {
    const agentYaml = [
      "kind: agent",
      "inputs:",
      "  mode:",
      "    type: select",
      "    options: [fast, deep]",
      "    default: fast",
      "  reviewer:",
      "    type: agent",
      "    required: true",
      "  deep_reason:",
      "    type: string",
      "    required: true",
      "    when:",
      "      field: mode",
      "      equals: deep",
      "  tags:",
      "    type: multiselect",
      "    options: [smoke, perf]",
      "participants:",
      "  worker: { agent: reviewer, harness_choice: fast }",
      "steps:",
      "  plan:",
      "    by: worker",
      "    prompt: Make a plan",
    ].join("\n");
    const flowYaml = [
      "kind: flow",
      'flow_sdk: "2.0.0"',
      "inputs:",
      "  token_note:",
      "    type: string",
      "    required: true",
      "  retries:",
      "    type: number",
      "    default: 2",
      "steps:",
      "  run: {}",
    ].join("\n");

    const launched: unknown[] = [];
    const secret = "SECRET_INPUT_VALUE_424242";
    const registry = createKnownSecretRegistry();
    registry.register([secret]);
    const readyRedactor = createProductRedactor({
      match: (t) => registry.match(t),
      ready: true,
    });
    const redactionSource = {
      concern: "workflows",
      revision: "1",
      scope: "step-text",
    };

    let idSeq = 0;
    const titleRequests: Array<{ instance: string; expected: string | null }> =
      [];
    const service = createWorkflowService({
      files: {
        list: () =>
          Promise.resolve(
            ok([
              {
                name: "agent-wf",
                declaration: agentYaml,
                flow: false,
                artifacts: { static: false, instance: false },
              },
              {
                name: "flow-wf",
                declaration: flowYaml,
                flow: true,
                artifacts: { static: false, instance: false },
              },
            ]),
          ),
      },
      projects: {
        resolve: () =>
          Promise.resolve(ok({ id: PRJ as Id<"prj">, name: "demo" })),
        nameOf: () => Promise.resolve(ok("demo")),
      },
      agents: {
        listCallable: () =>
          Promise.resolve(
            ok([
              { name: "lophn", label: "Lophn", kind: "lophn" },
              { name: "coding_codex", label: "Codex", kind: "codex" },
            ]),
          ),
      },
      turns: {
        stopSession: () => Promise.resolve(ok(undefined)),
        stepTurn: () => Promise.resolve(ok(null)),
        openOutgoingCalls: () => Promise.resolve(ok(0)),
      },
      remote: {
        computer: () => err({ code: "not_found", message: "none" }),
        workspace: () => err({ code: "not_found", message: "none" }),
        handOf: () => ok(null),
      },
      flows: {
        launch: (start) => {
          launched.push(start);
          return Promise.resolve(ok(undefined));
        },
        stop: () => Promise.resolve(ok(undefined)),
      },
      store: {
        create: (input) => {
          // withStepText와 같은 재귀 redaction 경로를 거쳐 저장된다.
          let redactedInputs = input.inputs;
          if (redactedInputs !== undefined) {
            const done = redactJsonValues(redactedInputs, (t) =>
              readyRedactor(redactionSource, "text/plain", t),
            );
            assert.ok(done.ok);
            redactedInputs = done.value as Record<string, unknown>;
          }
          return Promise.resolve(
            h.commands.create.handle(
              h.tx,
              h.ctx,
              {
                ...input,
                ...(redactedInputs !== undefined
                  ? { inputs: redactedInputs }
                  : {}),
              },
              {},
            ),
          );
        },
        apply: (input, compare) =>
          Promise.resolve(h.commands.apply.handle(h.tx, h.ctx, input, compare)),
        read: (id) => {
          const instance = loadInstance(h.sql, id);
          const lines = loadLines(h.sql, id, { after: 0, limit: null });
          const reports = lastReports(h.sql, id);
          assert.ok(
            instance.ok && instance.value !== null && lines.ok && reports.ok,
          );
          return Promise.resolve(
            ok({
              instance: instance.value,
              lines: lines.value,
              last_reports: reports.value,
              tasks: tasksOf(h.sql, id),
              remote_steps: [],
              as_of_seq: "1",
              next_cursor: null,
            }),
          );
        },
        running: () => Promise.resolve(runningInstances(h.sql)),
      },
      ids: {
        newId: (prefix: string) =>
          `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzz${String.fromCharCode(97 + idSeq++)}`,
      } as never,
      onTitleNeeded: (req) => {
        titleRequests.push(req);
      },
      logger,
    });

    // 1) missing required field -> invalid_input
    const missing = await service.start(
      { workflow: "demo/agent-wf", text: "go", inputs: {} },
      { kind: "user" },
    );
    assert.ok(!missing.ok);
    assert.equal(missing.error.code, "invalid_input");
    assert.match(missing.error.message, /reviewer/);

    // 2) invalid (uncallable) agent -> invalid_input
    const badAgent = await service.start(
      {
        workflow: "demo/agent-wf",
        text: "go",
        inputs: { reviewer: "ghost_agent" },
      },
      { kind: "user" },
    );
    assert.ok(!badAgent.ok);
    assert.equal(badAgent.error.code, "invalid_input");
    assert.match(badAgent.error.message, /ghost_agent/);

    // 3) when-hidden required field (deep_reason when mode=fast) is skipped and excluded;
    //    valid callable agent passes and Inputs: is injected into the first step hand-off body.
    const startedAgent = await service.start(
      {
        workflow: "demo/agent-wf",
        text: "Check latency",
        participant_harness_choices: { worker: "deep" },
        inputs: {
          reviewer: "coding_codex",
          tags: ["smoke", "perf"],
          deep_reason: "should be stripped",
        },
      },
      { kind: "user" },
    );
    assert.ok(startedAgent.ok);
    assert.deepEqual(startedAgent.value.instance.participants.worker, {
      agent: "reviewer",
      harness_choice: "deep",
    });
    assert.deepEqual(h.openedHarnessChoices, ["deep"]);
    assert.deepStrictEqual(startedAgent.value.instance.inputs, {
      mode: "fast",
      reviewer: "coding_codex",
      tags: ["smoke", "perf"],
    });
    assert.equal(h.delivered.length, 1);
    const bodyText = blocksText(h.delivered[0]!.input.body);
    assert.match(bodyText, /Inputs:/);
    assert.match(bodyText, /- mode: fast/);
    assert.match(bodyText, /- reviewer: coding_codex/);
    assert.match(bodyText, /- tags: smoke, perf/);
    assert.ok(!bodyText.includes("deep_reason"));
    assert.match(bodyText, /Received:\nCheck latency/);

    // 4) flow workflow persists redacted inputs and forwards redacted inputs to flows.launch
    const startedFlow = await service.start(
      {
        workflow: "demo/flow-wf",
        text: "run flow",
        inputs: { token_note: `bearer=${secret}` },
      },
      { kind: "user" },
    );
    assert.ok(startedFlow.ok);
    const storedNote = String(startedFlow.value.instance.inputs?.token_note);
    assert.ok(!storedNote.includes(secret));
    assert.equal(startedFlow.value.instance.inputs?.retries, 2);
    assert.equal(launched.length, 1);
    const launchArg = launched[0] as { inputs?: Record<string, unknown> };
    assert.deepStrictEqual(launchArg.inputs, startedFlow.value.instance.inputs);
    assert.equal(titleRequests.length, 2);
    assert.equal(startedAgent.value.instance.title, "Check latency");
    assert.equal(startedFlow.value.instance.title, "run flow");

    // 5) explicit title is stored verbatim (trimmed) and skips AI auto-title request
    const explicitAgent = await service.start(
      {
        workflow: "demo/agent-wf",
        title: "  Latency audit  ",
        text: "Check latency again",
        inputs: { reviewer: "coding_codex" },
      },
      { kind: "user" },
    );
    assert.ok(explicitAgent.ok);
    assert.equal(explicitAgent.value.instance.title, "Latency audit");
    assert.equal(titleRequests.length, 2);

    const explicitFlow = await service.start(
      {
        workflow: "demo/flow-wf",
        title: "Nightly release flow",
        text: "run flow again",
        inputs: { token_note: "ok" },
      },
      { kind: "user" },
    );
    assert.ok(explicitFlow.ok);
    assert.equal(explicitFlow.value.instance.title, "Nightly release flow");
    assert.equal(titleRequests.length, 2);
  } finally {
    h.db.close();
  }
});

test("redactJsonValues recursively redacts strings across nested objects/arrays and fails closed when unready", () => {
  const secret = "TOP_SECRET_NESTED_KEY_99999";
  const registry = createKnownSecretRegistry();
  registry.register([secret]);
  const ready = createProductRedactor({
    match: (t) => registry.match(t),
    ready: true,
  });
  const unready = createProductRedactor({
    match: (t) => registry.match(t),
    ready: false,
  });
  const src = { concern: "workflows", revision: "1", scope: "step-text" };
  const sample = {
    plain: "ok",
    token: `api=${secret}`,
    nested: {
      list: ["a", `inner=${secret}`],
      count: 3,
      flag: true,
      empty: null,
    },
  };

  const redacted = redactJsonValues(sample, (t) => ready(src, "text/plain", t));
  assert.ok(redacted.ok);
  const out = redacted.value as typeof sample;
  assert.equal(out.plain, "ok");
  assert.ok(!out.token.includes(secret));
  assert.ok(!String(out.nested.list[1]).includes(secret));
  assert.equal(out.nested.count, 3);
  assert.equal(out.nested.flag, true);
  assert.equal(out.nested.empty, null);

  const failedClosed = redactJsonValues(sample, (t) =>
    unready(src, "text/plain", t),
  );
  assert.equal(failedClosed.ok, false);

  // stepBody omits Inputs: when inputs is undefined or empty
  const noInputsBody = stepBody({
    task: "s",
    step: {
      name: "s",
      by: "w",
      with: null,
      prompt: "Prompt",
      in: "",
      out: "",
      next: [],
    },
    received: "hello",
    inputs: {},
  });
  assert.ok(!noInputsBody.includes("Inputs:"));
});

test("flow_sdk status blocks missing/old flow_sdk (< supported_from) in list and StartWorkflow while allowing available/current", async () => {
  const filesList: DefinitionFile[] = [
    {
      name: "unstamped",
      declaration: "agent: lophn\n",
      flow: true,
      artifacts: { static: false, instance: false },
    },
    {
      name: "old-sdk",
      declaration: 'flow_sdk: "1.0.0"\nagent: lophn\n',
      flow: true,
      artifacts: { static: false, instance: false },
    },
    {
      name: "available-sdk",
      declaration: 'flow_sdk: "2.0.0"\nagent: lophn\n',
      flow: true,
      artifacts: { static: false, instance: false },
    },
    {
      name: "current-sdk",
      declaration: 'flow_sdk: "2.1.0"\nagent: lophn\n',
      flow: true,
      artifacts: { static: false, instance: false },
    },
  ];
  const service = createWorkflowService({
    files: {
      list: () => Promise.resolve(ok(filesList)),
      flowSdkInfo: () =>
        Promise.resolve({ current: "2.1.0", supported_from: "2.0.0" }),
    },
    projects: {
      resolve: () =>
        Promise.resolve(ok({ id: PRJ as Id<"prj">, name: "demo" })),
      nameOf: () => Promise.resolve(ok("demo")),
    },
    turns: {} as never,
    store: { insert: () => ok(undefined) } as never,
    flows: {} as never,
    remote: {} as never,
    ids: createIdSource({
      clock: { now: () => AT } as never,
      random: {} as never,
    }),
    logger,
  });

  const listed = await service.list({ project: "demo" }, null);
  assert.ok(listed.ok);
  const byName = new Map(listed.value.workflows.map((w) => [w.name, w]));

  const unstamped = byName.get("unstamped")!;
  assert.equal(unstamped.flow_sdk, "1.0.0");
  assert.equal(unstamped.flow_sdk_status, "required");
  assert.equal(unstamped.startable, false);
  assert.equal(unstamped.problem?.reason, "broken_flow");

  const oldSdk = byName.get("old-sdk")!;
  assert.equal(oldSdk.flow_sdk, "1.0.0");
  assert.equal(oldSdk.flow_sdk_status, "required");
  assert.equal(oldSdk.startable, false);

  const availSdk = byName.get("available-sdk")!;
  assert.equal(availSdk.flow_sdk, "2.0.0");
  assert.equal(availSdk.flow_sdk_status, "available");
  assert.equal(availSdk.startable, true);

  const curSdk = byName.get("current-sdk")!;
  assert.equal(curSdk.flow_sdk, "2.1.0");
  assert.equal(curSdk.flow_sdk_status, "current");
  assert.equal(curSdk.startable, true);

  // StartWorkflow rejects required flow_sdk with conflict mentioning @lophn/flow migration.
  for (const blockedName of ["unstamped", "old-sdk"]) {
    const res = await service.start(
      { workflow: `demo/${blockedName}`, text: "go" },
      { kind: "user" },
    );
    assert.ok(!res.ok);
    assert.equal(res.error.code, "conflict");
    assert.match(res.error.message, /@lophn\/flow/);
  }
});

test("ExportWorkflow and ImportWorkflow round-trip workflow folders, skip symlinks/node_modules, enforce conflict/overwrite, and reject path traversal", async () => {
  const rootA = await mkdtemp(join(tmpdir(), "lophn-wf-export-a-"));
  const rootB = await mkdtemp(join(tmpdir(), "lophn-wf-export-b-"));
  const outside = await mkdtemp(join(tmpdir(), "lophn-wf-export-outside-"));
  try {
    const srcDir = join(rootA, "projects", PRJ, "workflows", "ship-it");
    await mkdir(join(srcDir, "artifacts", "static"), { recursive: true });
    await mkdir(join(srcDir, "node_modules", "pkg"), { recursive: true });
    await writeFile(
      join(srcDir, "workflow.yaml"),
      "participants:\n  a: { agent: lophn }\nsteps:\n  go: { by: a, prompt: hi }\n",
    );
    await writeFile(join(srcDir, "flow.ts"), "export const v = 1;\n");
    await writeFile(
      join(srcDir, "artifacts", "static", "index.html"),
      "<h1>hi</h1>",
    );
    await writeFile(join(srcDir, "node_modules", "pkg", "index.js"), "ignored");
    await writeFile(join(outside, "secret.txt"), "do-not-export");
    try {
      await symlink(join(outside, "secret.txt"), join(srcDir, "leak.txt"));
    } catch (thrown) {
      if (process.platform !== "win32") throw thrown;
      await symlink(outside, join(srcDir, "leak-dir"), "junction");
    }

    const makeSvc = (root: string) =>
      createWorkflowService({
        files: createWorkflowFiles(root, testDefinitions()),
        projects: {
          resolve: () =>
            Promise.resolve(ok({ id: PRJ as Id<"prj">, name: "demo" })),
          nameOf: () => Promise.resolve(ok("demo")),
        },
        turns: {} as never,
        store: { insert: () => ok(undefined) } as never,
        flows: {} as never,
        remote: {} as never,
        ids: {
          newId: (prefix: string) =>
            `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzze` as never,
        },
        logger,
      });

    const svcA = makeSvc(rootA);
    const svcB = makeSvc(rootB);

    const exported = await svcA.exportWorkflow({
      project: PRJ as Id<"prj">,
      name: "ship-it",
    });
    assert.ok(exported.ok);
    assert.deepEqual(
      exported.value.files.map((f) => f.path),
      ["artifacts/static/index.html", "flow.ts", "workflow.yaml"],
    );

    const firstImport = await svcB.importWorkflow({
      project: PRJ as Id<"prj">,
      name: "ship-it",
      files: exported.value.files,
    });
    assert.ok(firstImport.ok);
    assert.equal(firstImport.value.files_written, 3);
    assert.equal(
      await readFile(
        join(
          rootB,
          "projects",
          PRJ,
          "workflows",
          "ship-it",
          "artifacts",
          "static",
          "index.html",
        ),
        "utf8",
      ),
      "<h1>hi</h1>",
    );

    // 같은 이름이 이미 있으면 overwrite 없이 conflict로 거절한다.
    const dup = await svcB.importWorkflow({
      project: PRJ as Id<"prj">,
      name: "ship-it",
      files: exported.value.files,
    });
    assert.ok(!dup.ok);
    assert.equal(dup.error.code, "conflict");

    // overwrite: true면 기존 폴더를 원자적으로 교체한다.
    const updatedFiles = exported.value.files.map((f) =>
      f.path === "flow.ts"
        ? {
            ...f,
            content_base64: Buffer.from("export const v = 2;\n").toString(
              "base64",
            ),
          }
        : f,
    );
    const overwritten = await svcB.importWorkflow({
      project: PRJ as Id<"prj">,
      name: "ship-it",
      files: updatedFiles,
      overwrite: true,
    });
    assert.ok(overwritten.ok);
    assert.equal(
      await readFile(
        join(rootB, "projects", PRJ, "workflows", "ship-it", "flow.ts"),
        "utf8",
      ),
      "export const v = 2;\n",
    );

    // 상위 경로 탈출은 거절한다.
    const traversal = await svcB.importWorkflow({
      project: PRJ as Id<"prj">,
      name: "evil",
      files: [
        {
          path: "workflow.yaml",
          content_base64: Buffer.from("steps: {}\n").toString("base64"),
        },
        {
          path: "../escape.txt",
          content_base64: Buffer.from("nope").toString("base64"),
        },
      ],
    });
    assert.ok(!traversal.ok);
    assert.equal(traversal.error.code, "invalid_input");
  } finally {
    await rm(rootA, { recursive: true, force: true });
    await rm(rootB, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("SetWorkflowDefaults preserves YAML comments and anchors, validates inputs/symlinks, and StartWorkflow uses saved default_step", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-wf-defaults-"));
  const outside = await mkdtemp(join(tmpdir(), "lophn-wf-defaults-out-"));
  try {
    const wfDir = join(root, "projects", PRJ, "workflows", "cleanroom");
    await mkdir(wfDir, { recursive: true });
    const initialYaml = [
      "# top comment must stay",
      "inputs:",
      "  mode:",
      "    type: select",
      "    default: auto",
      "    options:",
      "      - auto",
      "      - never",
      "participants:",
      "  a: { agent: lophn }",
      "  b: { agent: lophn }",
      "steps:",
      "  first:",
      "    by: a",
      "    prompt: &shared_prompt |",
      "      do work",
      "    next: [end]",
      "  second:",
      "    by: b",
      "    prompt: *shared_prompt",
      "    next: [end]",
      "",
    ].join("\n");
    const declPath = join(wfDir, "workflow.yaml");
    await writeFile(declPath, initialYaml, "utf8");

    const files = createWorkflowFiles(root, testDefinitions());
    const db = new DatabaseSync(":memory:");
    try {
      applyWorkflowSchema(db);
      const sql = createSql(db, () => true);
      const tx = {
        sql,
        now: () => AT,
        newId: (prefix: string) => `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzzd`,
        port: () => ({ push: () => {}, state: () => "active" }),
      } as unknown as Tx;
      const delivered: { session: string; input: RoutedInput }[] = [];
      const router = createRouter({
        directory: {
          find: () => null,
          resolveAddress: () => ok(lophnAtWorkspace),
          archive: () => ok(false),
          listAround: () => ({ listed: [], omitted: 0 }),
          reopen: () => ok(undefined),
          membersOn: () => [],
          membersFrom: () => [],
          membersUnder: () => [],
          setWorkflowOrigin: () => {},
          openMember: () => err({ code: "forbidden", message: "none" }),
          open: () =>
            ok({
              session: SES_A,
              transport: "lophn",
              agent: lophnAtWorkspace,
              accepting: true,
              open: true,
              spawned_by: null,
              opened_by_machine: null,
              virtual_parent: null,
              editor: null,
              runs_on: null,
            } as never),
          app: () => null,
          accepts: () => null,
          projectOfIdentity: () => null,
          identityOfProject: () => ok("pri_test"),
          appIdOf: () => err({ code: "not_found", message: "none" }),
        },
        store: { insert: () => ok(undefined) } as never,
        outbox: {} as never,
        seen: {} as never,
        self: () => "mch_self",
        steps: {} as never,
        announce: () => {},
        transport: {
          deliver: (_tx, to, input) => {
            delivered.push({ session: to.session, input });
            return ok(undefined);
          },
          cancel: () => ok(undefined),
          withdraw: () => ok(undefined),
        },
      });
      const commands = createWorkflowCommands(() => ok(router));
      const ctx = { actor: "machine" } as never;
      const svc = createWorkflowService({
        files,
        projects: {
          resolve: () =>
            Promise.resolve(ok({ id: PRJ as Id<"prj">, name: "demo" })),
          nameOf: () => Promise.resolve(ok("demo")),
        },
        turns: {
          stopSession: () => Promise.resolve(ok(undefined)),
          stepTurn: () => Promise.resolve(ok(null)),
          openOutgoingCalls: () => Promise.resolve(ok(0)),
        },
        remote: {
          computer: () => err({ code: "not_found", message: "none" }),
          workspace: () => err({ code: "not_found", message: "none" }),
          handOf: () => ok(null),
        },
        logger,
        store: {
          create: (input) =>
            Promise.resolve(commands.create.handle(tx, ctx, input, {})),
          apply: (input, compare) =>
            Promise.resolve(commands.apply.handle(tx, ctx, input, compare)),
          read: () =>
            Promise.resolve(err({ code: "not_found", message: "none" })),
          running: () => Promise.resolve(ok([])),
        },
        flows: {
          launch: () => Promise.resolve(ok(undefined)),
          stop: () => Promise.resolve(ok(undefined)),
        },
        ids: {
          newId: (prefix: string) =>
            `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzze` as never,
        },
      });

      const saved = await svc.setDefaults({
        project: PRJ as Id<"prj">,
        workflow: "cleanroom",
        default_step: "second",
        step_open: { second: "tab" },
        inputs: { mode: "never" },
      });
      assert.ok(saved.ok);
      assert.equal(saved.value.entry.default_step, "second");
      assert.equal(saved.value.entry.inputs?.["mode"]?.default, "never");
      assert.equal(
        saved.value.entry.steps?.find((s) => s.name === "second")?.open,
        "tab",
      );

      const rewritten = await readFile(declPath, "utf8");
      assert.ok(rewritten.includes("# top comment must stay"));
      assert.ok(rewritten.includes("&shared_prompt"));
      assert.ok(rewritten.includes("*shared_prompt"));

      // invalid select option은 거절하고 파일은 그대로 유지한다.
      const invalid = await svc.setDefaults({
        project: PRJ as Id<"prj">,
        workflow: "cleanroom",
        inputs: { mode: "bogus" },
      });
      assert.ok(!invalid.ok);
      assert.equal(invalid.error.code, "invalid_input");

      // step을 생략하고 시작하면 저장된 default_step(second)으로 시작한다.
      const started = await svc.start(
        { workflow: "demo/cleanroom", text: "go" },
        { kind: "user" },
      );
      assert.ok(started.ok);
      assert.equal(started.value.handed?.step, "second");

      // symlink workflow.yaml 쓰기는 forbidden으로 차단한다.
      const outsideYaml = join(outside, "workflow.yaml");
      await writeFile(outsideYaml, initialYaml, "utf8");
      const symDir = join(root, "projects", PRJ, "workflows", "linked");
      await mkdir(symDir, { recursive: true });
      let hasFileSymlink = true;
      try {
        await symlink(outsideYaml, join(symDir, "workflow.yaml"));
      } catch (thrown) {
        if (process.platform !== "win32") throw thrown;
        hasFileSymlink = false;
        await rm(symDir, { recursive: true, force: true });
        await symlink(outside, symDir, "junction");
      }
      if (hasFileSymlink) {
        const symRes = await svc.setDefaults({
          project: PRJ as Id<"prj">,
          workflow: "linked",
          inputs: { mode: "never" },
        });
        assert.ok(!symRes.ok);
        assert.equal(symRes.error.code, "forbidden");
      } else {
        const directRes = await files.writeDeclaration!(
          PRJ as Id<"prj">,
          "linked",
          initialYaml,
        );
        assert.ok(!directRes.ok);
        assert.equal(directRes.error.code, "forbidden");
      }
    } finally {
      db.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("workflow participant_modes precedence, harness exclusion, and sub-workflow minPermissionMode clamping", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    applyWorkflowSchema(db);
    const sql = createSql(db, () => true);
    const tx = {
      sql,
      now: () => AT,
      newId: (prefix: string) => `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzz9`,
      port: () => ({ push: () => {}, state: () => "active" }),
    } as unknown as Tx;
    const routedModes: Array<{ step: string; mode: string | undefined }> = [];
    const fakeRouter = {
      route: (_tx: Tx, input: Record<string, unknown>) => {
        routedModes.push({
          step: String(
            (input.workflow as { task?: string } | undefined)?.task?.split(
              "#",
            )[0],
          ),
          mode: input.permissionMode as string | undefined,
        });
        return ok({
          call: null,
          state: "done",
          fail_reason: null,
          session: "ses_01hzzzzzzzzzzzzzzzzzzzzzza",
        });
      },
    };
    const commands = createWorkflowCommands(() => ok(fakeRouter as never));
    const machineCtx = { actor: "machine" } as never;

    const parentDecl = [
      "participants:",
      "  planner:",
      "    agent: lophn",
      "  reviewer:",
      "    agent: reviewer",
      "  helper:",
      "    agent: custom-helper",
      "  coder:",
      "    agent: claude",
      "  custom_harness:",
      "    agent: my-codex",
      "  me:",
      "    kind: human",
      "steps:",
      "  plan:",
      "    by: planner",
      "    prompt: plan it",
      "    next: [end]",
    ].join("\n");
    const childDecl = [
      "participants:",
      "  worker:",
      "    agent: lophn",
      "  narrow:",
      "    agent: reviewer",
      "  coder:",
      "    agent: codex",
      "steps:",
      "  run:",
      "    by: worker",
      "    prompt: do child work",
      "    next: [end]",
    ].join("\n");

    const files: WorkflowFiles = {
      list: () =>
        Promise.resolve(
          ok([
            {
              name: "parent-wf",
              declaration: parentDecl,
              flow: false,
              artifacts: { static: false, instance: false },
            },
            {
              name: "child-wf",
              declaration: childDecl,
              flow: false,
              artifacts: { static: false, instance: false },
            },
          ]),
        ),
    };
    const agents: WorkflowAgents = {
      listCallable: () =>
        Promise.resolve(
          ok([
            { name: "lophn", kind: "lophn" },
            { name: "reviewer", kind: "custom" },
            { name: "custom-helper", kind: "custom" },
            { name: "claude", kind: "claude-code" },
            { name: "codex", kind: "codex" },
            { name: "my-codex", kind: "codex" },
          ]),
        ),
    };
    const remote: WorkflowRemote = {
      computer: () => err({ code: "not_found", message: "no peer" }),
      workspace: () => err({ code: "not_found", message: "no ws" }),
      handOf: () => ok(null),
    };

    let seq = 0;
    const svc = createWorkflowService({
      files,
      projects: {
        resolve: () =>
          Promise.resolve(ok({ id: PRJ as Id<"prj">, name: "demo" })),
        nameOf: () => Promise.resolve(ok("demo")),
      },
      agents,
      turns: {
        stopSession: () => Promise.resolve(ok(undefined)),
        stepTurn: () => Promise.resolve(ok(null)),
        openOutgoingCalls: () => Promise.resolve(ok(0)),
      },
      store: {
        create: (input) =>
          Promise.resolve(commands.create.handle(tx, machineCtx, input, {})),
        apply: (input, compare) =>
          Promise.resolve(
            commands.apply.handle(tx, machineCtx, input, compare),
          ),
        read: (instance) => {
          const inst = loadInstance(sql, instance);
          if (!inst.ok || inst.value === null) {
            return Promise.resolve(
              err({ code: "not_found", message: "not found" }),
            );
          }
          const lines = loadLines(sql, instance, { after: 0, limit: null });
          const reports = lastReports(sql, instance);
          return Promise.resolve(
            ok({
              instance: inst.value,
              lines: lines.ok ? lines.value : [],
              last_reports: reports.ok ? reports.value : {},
              tasks: tasksOf(sql, instance),
              remote_steps: [],
              as_of_seq: "1",
              next_cursor: null,
            }),
          );
        },
        running: () => Promise.resolve(runningInstances(sql)),
      },
      flows: {
        launch: () => Promise.resolve(ok(undefined)),
        stop: () => Promise.resolve(ok(undefined)),
      },
      remote,
      rememberedModesOf: (_project, workflow) =>
        workflow === "parent-wf"
          ? ({
              planner: "full",
              reviewer: "read_only",
              coder: "full",
            } as Record<string, "read_only" | "ask" | "workspace" | "full">)
          : ({
              worker: "full",
              narrow: "read_only",
            } as Record<string, "read_only" | "ask" | "workspace" | "full">),
      agentDefaultModeOf: (agent) =>
        agent === "custom-helper" ? "ask" : undefined,
      globalDefaultMode: () => "workspace",
      ids: {
        newId: (prefix) =>
          `${prefix}_01hzzzzzzzzzzzzzzzzzzzzz${String(seq++).padStart(2, "0")}`,
      },
      logger,
    });

    // 1) precedence: explicit step_modes > explicit participant_modes > remembered ("step:<name>" > participant)
    //    > agent default ("ask" for custom-helper) > global default; harness/human excluded.
    const parentStarted = await svc.start(
      {
        workflow: "demo/parent-wf",
        text: "run parent",
        participant_modes: {
          planner: "workspace",
          coder: "full",
          custom_harness: "full",
        },
        step_modes: {
          plan: "ask",
          code: "full",
        },
      },
      { kind: "user" },
    );
    assert.ok(parentStarted.ok);
    assert.deepStrictEqual(parentStarted.value.instance.participant_modes, {
      planner: "workspace",
      reviewer: "read_only",
      helper: "ask",
    });
    // Per-step mode overrides participant mode for lophn-agent steps; harness steps stay undefined.
    assert.equal(
      parentStarted.value.instance.steps.find((s) => s.name === "plan")
        ?.permission_mode,
      "ask",
    );
    assert.equal(
      parentStarted.value.instance.steps.find((s) => s.name === "code")
        ?.permission_mode,
      undefined,
    );
    assert.deepStrictEqual(routedModes[0], { step: "plan", mode: "ask" });

    // 2) job start ignores explicit participant_modes and uses remembered -> agent default -> global default.
    const jobStarted = await svc.start(
      {
        workflow: "demo/parent-wf",
        text: "run from job",
        participant_modes: { planner: "read_only" },
      },
      { kind: "job", job: "job_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"job"> },
    );
    assert.ok(jobStarted.ok);
    assert.deepStrictEqual(jobStarted.value.instance.participant_modes, {
      planner: "full",
      reviewer: "read_only",
      helper: "ask",
    });

    // 3) sub-workflow started by parent-wf (current step 'plan' is planner with mode "ask"):
    //    child's worker remembered "full" is clamped to min("ask", "full") = "ask",
    //    while child's narrow remembered "read_only" stays "read_only" (never widened),
    //    and harness coder is excluded.
    const childStarted = await svc.start(
      { workflow: "demo/child-wf", text: "run child" },
      { kind: "workflow", instance: parentStarted.value.instance.id },
    );
    assert.ok(childStarted.ok);
    assert.deepStrictEqual(childStarted.value.instance.participant_modes, {
      worker: "ask",
      narrow: "read_only",
    });
    assert.deepStrictEqual(routedModes.at(-1), { step: "run", mode: "ask" });
  } finally {
    db.close();
  }
});

test("one-off workflows, per-instance start overrides, live edits/override-code, and save promotion", async () => {
  const root = await mkdtemp(join(tmpdir(), "wf-oneoff-"));
  const db = new DatabaseSync(":memory:");
  try {
    applyWorkflowSchema(db);
    const sql = createSql(db, () => true);
    const tx = {
      sql,
      now: () => AT,
      newId: (prefix: string) => `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzz9`,
      port: () => ({ push: () => {}, state: () => "active" }),
    } as unknown as Tx;
    const routed: Array<{ step: string; agent: string; body: string }> = [];
    const fakeRouter = {
      route: (_tx: Tx, input: Record<string, unknown>) => {
        const to = input.to as { agent?: string };
        const bodyBlocks = input.body as Array<{ text?: string }>;
        routed.push({
          step: String(
            (input.workflow as { task?: string } | undefined)?.task?.split(
              "#",
            )[0],
          ),
          agent: String(to.agent ?? ""),
          body: bodyBlocks.map((b) => b.text ?? "").join("\n"),
        });
        return ok({
          call: null,
          state: "done",
          fail_reason: null,
          session: "ses_01hzzzzzzzzzzzzzzzzzzzzzza",
        });
      },
    };
    const commands = createWorkflowCommands(() => ok(fakeRouter as never));
    const reads = createWorkflowReads();
    const machineCtx = { actor: "machine" } as never;
    const readSnapshot = { sql, as_of_seq: "1" } as never;

    // Seed a base YAML workflow and a base flow workflow on disk.
    const baseYamlDir = join(root, "projects", PRJ, "workflows", "base-yaml");
    await mkdir(baseYamlDir, { recursive: true });
    const baseYamlText = [
      "participants:",
      "  worker: { agent: lophn }",
      "steps:",
      "  first:",
      "    by: worker",
      "    prompt: original prompt",
      "    next: [end]",
    ].join("\n");
    await writeFile(join(baseYamlDir, "workflow.yaml"), baseYamlText, "utf8");

    const baseFlowDir = join(root, "projects", PRJ, "workflows", "base-flow");
    await mkdir(baseFlowDir, { recursive: true });
    await writeFile(
      join(baseFlowDir, "workflow.yaml"),
      "flow_sdk: 2.1.0\nagent: lophn\n",
      "utf8",
    );
    const baseFlowCode =
      'import { report } from "@lophn/flow";\nawait report({ step: "run", text: "base", next: "end" });\n';
    await writeFile(join(baseFlowDir, "flow.ts"), baseFlowCode, "utf8");

    // In-memory content-addressed blob store for snapshots.
    const blobs = new Map<string, Uint8Array>();
    const blobStore = {
      put: async (bytes: Uint8Array) => {
        const { createHash } = await import("node:crypto");
        const hash = createHash("sha256").update(bytes).digest("hex");
        blobs.set(hash, bytes);
        return ok({ hash, sizeBytes: bytes.byteLength });
      },
    };
    const {
      captureWorkflowFilesSnapshot,
      captureWorkflowSnapshot,
      readSnapshotFiles,
      readWorkflowFolderFiles,
    } = await import("./snapshot.ts");
    const launched: Array<{
      instance: string;
      agent: string;
      codeSnapshot?: string | null;
    }> = [];
    const stopped: string[] = [];
    let checkErrors: string[] = [];
    const checkedCalls: Record<string, string>[] = [];
    let idSeq = 0;

    const svc = createWorkflowService({
      files: createWorkflowFiles(root, testDefinitions()),
      projects: {
        resolve: (ref) =>
          ref === "demo" || ref === PRJ
            ? Promise.resolve(ok({ id: PRJ as Id<"prj">, name: "demo" }))
            : Promise.resolve(
                err({ code: "not_found", message: "project not found" }),
              ),
        nameOf: () => Promise.resolve(ok("demo")),
      },
      turns: {
        stopSession: () => Promise.resolve(ok(undefined)),
        stepTurn: () => Promise.resolve(ok(null)),
        openOutgoingCalls: () => Promise.resolve(ok(0)),
      },
      remote: {
        computer: () => err({ code: "not_found", message: "no peer" }),
        workspace: () => err({ code: "not_found", message: "no ws" }),
        handOf: () => ok(null),
      },
      store: {
        create: (input) =>
          Promise.resolve(commands.create.handle(tx, machineCtx, input, {})),
        apply: (input, compare) =>
          Promise.resolve(
            commands.apply.handle(tx, machineCtx, input, compare),
          ),
        read: (instance) =>
          Promise.resolve(
            reads.read.handle(readSnapshot, machineCtx, { instance }),
          ),
        running: () => Promise.resolve(ok([])),
        upsertCheckpoint: (input) =>
          Promise.resolve(
            commands.upsertCheckpoint.handle(tx, machineCtx, input, {}),
          ),
      },
      snapshots: {
        capture: (project, workflow) =>
          captureWorkflowSnapshot(
            join(root, "projects", project, "workflows", workflow),
            blobStore,
          ),
        captureFiles: (files) => captureWorkflowFilesSnapshot(files, blobStore),
        readFiles: (manifest) =>
          readSnapshotFiles(manifest, {
            readBlob: async (hash) => {
              const found = blobs.get(hash);
              return found === undefined
                ? err({ code: "not_found", message: "missing blob" })
                : ok(found);
            },
          }),
        readFolderFiles: (project, workflow) =>
          readWorkflowFolderFiles(
            join(root, "projects", project, "workflows", workflow),
          ),
      },
      flowChecker: async (files) => {
        checkedCalls.push({ ...files });
        return ok({ errors: checkErrors, sdkVersion: "2.1.0" });
      },
      flows: {
        launch: async (start) => {
          launched.push({
            instance: start.instance,
            agent: start.agent,
            codeSnapshot: start.codeSnapshot,
          });
          return ok(undefined);
        },
        stop: async (instance) => {
          stopped.push(instance);
          return ok(undefined);
        },
      },
      ids: {
        newId: (prefix: string) =>
          `${prefix}_01hzzzzzzzzzzzzzzzzzzzzz${String(++idSeq).padStart(2, "0")}` as never,
      },
      logger: { info() {}, warn() {}, error() {}, debug() {} } as never,
    });

    const agentBy = {
      kind: "agent" as const,
      session: "ses_01hzzzzzzzzzzzzzzzzzzzzzz1" as Id<"ses">,
    };

    // 1) One-off flow type-check fails BEFORE approval is ever asked.
    checkErrors = ["flow.ts(1,1): error TS2304: Cannot find name 'oops'."];
    let approverCalls = 0;
    const badFlow = await svc.run(
      {
        project: "demo",
        name: "quick-flow",
        text: "run quick check",
        files: { "flow.ts": "oops();" },
      },
      agentBy,
      {
        approver: async () => {
          approverCalls += 1;
          return ok(undefined);
        },
      },
    );
    assert.ok(!badFlow.ok);
    assert.equal(badFlow.error.code, "invalid_input");
    assert.equal(approverCalls, 0);

    // 2) One-off flow rejected by person creates no instance.
    checkErrors = [];
    const rejected = await svc.run(
      {
        project: "demo",
        name: "quick-flow",
        text: "run quick check",
        files: { "flow.ts": 'import { report } from "@lophn/flow";' },
      },
      agentBy,
      {
        approver: async () =>
          err({ code: "forbidden", message: "person rejected" }),
      },
    );
    assert.ok(!rejected.ok);
    assert.equal(rejected.error.code, "forbidden");
    assert.equal(launched.length, 0);

    // 3) One-off flow approved starts with one_off=true and flow_agent persisted; resume(use_latest_code) is blocked.
    const seenApprovals: Array<{ mode: string; lines: readonly string[] }> = [];
    const oneOffFlow = await svc.run(
      {
        project: "demo",
        name: "quick-flow",
        agent: "custom-agent",
        text: "audit repo",
        files: {
          "flow.ts":
            'import { report } from "@lophn/flow";\nawait report({ step: "audit", text: "ok", next: "end" });',
        },
      },
      agentBy,
      {
        approver: async (req) => {
          seenApprovals.push({ mode: req.mode, lines: req.lines });
          return ok(undefined);
        },
      },
    );
    assert.ok(oneOffFlow.ok);
    assert.equal(oneOffFlow.value.instance.one_off, true);
    assert.equal(oneOffFlow.value.instance.flow_agent, "custom-agent");
    assert.deepStrictEqual(oneOffFlow.value.instance.started_by, agentBy);
    assert.equal(seenApprovals[0]?.mode, "one_off");
    assert.equal(launched.at(-1)?.agent, "custom-agent");

    // Mark blocked via program_exited so resume can be tested.
    await svc.programExited({
      instance: oneOffFlow.value.instance.id as Id<"wfi">,
      code: 1,
      stderr_tail: "boom",
    });
    const latestOnOneOff = await svc.resume({
      instance: oneOffFlow.value.instance.id as Id<"wfi">,
      use_latest_code: true,
    });
    assert.ok(!latestOnOneOff.ok);
    assert.equal(latestOnOneOff.error.code, "conflict");

    // 4) Override base flow at start without mutating base-flow/flow.ts on disk.
    const overriddenFlow = await svc.run(
      {
        workflow: "demo/base-flow",
        text: "custom run",
        override: {
          files: {
            "flow.ts":
              'import { report } from "@lophn/flow";\nawait report({ step: "run", text: "custom", next: "end" });',
          },
          agent: "alt-agent",
        },
      },
      agentBy,
      {
        approver: async (req) => {
          seenApprovals.push({ mode: req.mode, lines: req.lines });
          return ok(undefined);
        },
      },
    );
    assert.ok(overriddenFlow.ok);
    assert.equal(overriddenFlow.value.instance.overridden, true);
    assert.equal(overriddenFlow.value.instance.flow_agent, "alt-agent");
    assert.equal(
      await readFile(join(baseFlowDir, "flow.ts"), "utf8"),
      baseFlowCode,
    );

    // 5) Live override-code rejects while an agent checkpoint is started, succeeds when not in-flight, and leaves base folder untouched.
    await commands.upsertCheckpoint.handle(
      tx,
      machineCtx,
      {
        instance: overriddenFlow.value.instance.id,
        key: "step1/agent#1",
        kind: "agent",
        state: "started",
      },
      {},
    );
    const blockedOverride = await svc.overrideCode(
      {
        instance: overriddenFlow.value.instance.id,
        files: { "flow.ts": "// patched" },
      },
      agentBy,
      { approver: async () => ok(undefined) },
    );
    assert.ok(!blockedOverride.ok);
    assert.equal(blockedOverride.error.code, "conflict");

    await commands.upsertCheckpoint.handle(
      tx,
      machineCtx,
      {
        instance: overriddenFlow.value.instance.id,
        key: "step1/agent#1",
        kind: "agent",
        state: "completed",
      },
      {},
    );
    const patchedFlow = await svc.overrideCode(
      {
        instance: overriddenFlow.value.instance.id,
        files: {
          "flow.ts": "// patched v2",
          "extra.ts": "export const x = 1;",
        },
      },
      agentBy,
      {
        approver: async (req) => {
          seenApprovals.push({ mode: req.mode, lines: req.lines });
          return ok(undefined);
        },
      },
    );
    assert.ok(patchedFlow.ok);
    assert.ok(stopped.includes(overriddenFlow.value.instance.id));
    assert.equal(seenApprovals.at(-1)?.mode, "override_code");
    assert.equal(
      await readFile(join(baseFlowDir, "flow.ts"), "utf8"),
      baseFlowCode,
    );

    // 6) Override base YAML at start + live set_participant/remove_participant via edit + save as permanent workflow (stripping permission_mode).
    const overriddenYaml = await svc.run(
      {
        workflow: "demo/base-yaml",
        text: "custom yaml run",
        override: {
          participants: { reviewer: { agent: "claude" } },
          patch_steps: {
            first: { prompt: "overridden prompt", next: ["review"] },
          },
          add_steps: [
            {
              step: {
                name: "review",
                by: "reviewer",
                prompt: "review it",
                next: ["end"],
              },
              after: "first",
            },
          ],
        },
      },
      agentBy,
      { approver: async () => ok(undefined) },
    );
    assert.ok(overriddenYaml.ok);
    assert.equal(overriddenYaml.value.instance.overridden, true);
    assert.ok(routed.at(-1)?.body.includes("overridden prompt"));
    assert.equal(
      (await readFile(join(baseYamlDir, "workflow.yaml"), "utf8")).replace(
        /^id: wfl_\S+\n/,
        "",
      ),
      baseYamlText,
    );

    const editedParticipant = await svc.edit(
      {
        instance: overriddenYaml.value.instance.id,
        op: "set_participant",
        key: "qa",
        participant: { agent: "codex" },
      },
      agentBy,
    );
    assert.ok(editedParticipant.ok);

    // Promote one-off flow and overridden YAML to permanent workflows.
    const savedFlow = await svc.save({
      instance: oneOffFlow.value.instance.id,
      name: "promoted-flow",
    });
    assert.ok(savedFlow.ok);
    assert.equal(savedFlow.value.kind, "flow");
    const promotedFlowYaml = await readFile(
      join(
        root,
        "projects",
        PRJ,
        "workflows",
        "promoted-flow",
        "workflow.yaml",
      ),
      "utf8",
    );
    assert.ok(promotedFlowYaml.includes("agent: custom-agent"));

    const savedYaml = await svc.save({
      instance: overriddenYaml.value.instance.id,
      name: "promoted-yaml",
    });
    assert.ok(savedYaml.ok);
    assert.equal(savedYaml.value.kind, "agent");
    const promotedYamlText = await readFile(
      join(
        root,
        "projects",
        PRJ,
        "workflows",
        "promoted-yaml",
        "workflow.yaml",
      ),
      "utf8",
    );
    assert.ok(promotedYamlText.includes("overridden prompt"));
    assert.ok(promotedYamlText.includes("qa:"));
    assert.ok(!promotedYamlText.includes("permission_mode"));

    // Conflict when overwrite is false; succeeds when overwrite is true.
    const conflictSave = await svc.save({
      instance: overriddenYaml.value.instance.id,
      name: "promoted-yaml",
    });
    assert.ok(!conflictSave.ok);
    assert.equal(conflictSave.error.code, "conflict");

    const overwriteSave = await svc.save({
      instance: overriddenYaml.value.instance.id,
      name: "promoted-yaml",
      overwrite: true,
    });
    assert.ok(overwriteSave.ok);

    // ListWorkflowInstances filters one_off cleanly.
    const oneOffList = reads.list.handle(readSnapshot, machineCtx, {
      project: PRJ as Id<"prj">,
      one_off: true,
    });
    assert.ok(oneOffList.ok);
    assert.equal(oneOffList.value.instances.length, 1);
    assert.equal(
      oneOffList.value.instances[0]!.id,
      oneOffFlow.value.instance.id,
    );
    assert.equal(oneOffList.value.instances[0]!.one_off, true);
  } finally {
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});

// 이 규칙이 깨지면 앞 step의 worktree가 missing·removed가 되었을 때 inherit 다음 step을
// blocked(worktree_failed)로 두지 않고 앞 step의 결과 처리 자체를 conflict로 실패시킨다.
test("worktree inherit blocks next step with worktree_failed without failing previous step report when worktree is not ready", async () => {
  const WKT = "wkt_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"wkt">;
  const h = makeHarness({
    worktrees: {
      create: async () =>
        ok({ id: WKT, branch: "feat", path: "/tmp/wt-feat", label: "feat" }),
      sessionWorktree: () => WKT,
      resolveReady: () =>
        err({
          code: "conflict",
          message: 'worktree "feat" is missing and cannot be used',
          details: { reason: "worktree_missing" },
        }),
    },
  });
  try {
    const created = h.commands.create.handle(
      h.tx,
      h.ctx,
      {
        id: AGENT,
        project: PRJ,
        workflow: "demo",
        input: "go",
        participants: {
          builder: { agent: "lophn" },
          reviewer: { agent: "lophn" },
        },
        steps: [
          {
            name: "build",
            by: "builder",
            with: null,
            prompt: "build",
            in: "",
            out: "done",
            next: ["review"],
            worktree: "new",
          },
          {
            name: "review",
            by: "reviewer",
            with: null,
            prompt: "review",
            in: "",
            out: "reviewed",
            next: ["end"],
            worktree: "inherit",
          },
        ],
        started_by: { kind: "user" },
        handoff: {
          task: "build#1",
          step: "build",
          participant: "builder",
          assignee: {
            role: "builder",
            participant: { agent: "lophn" },
            human: false,
            override: false,
          },
          human_turn: false,
          cause: "start",
          session: null,
          delivery: {
            to: { agent: "lophn", workspace: { project: PRJ } },
            body: "build",
          },
          unresolved: null,
        },
      },
      {},
    );
    assert.ok(created.ok);

    // build step이 완료 report를 제출하면 report 자체는 성공하고, 다음 review step만 worktree_failed로 blocked 된다.
    const reported = await h.service.report(
      {
        instance: AGENT,
        task: "build",
        text: "build done",
        next: ["review"],
      },
      { kind: "agent", session: SES_A },
    );
    assert.equal(reported.ok, true);
    const lines = h.linesOf(AGENT);
    assert.ok(
      lines.some((l) => l.kind === "report" && l.step === "build"),
      "build report must be recorded",
    );
    const blocked = lines.find(
      (l) => l.kind === "not_handed" && l.step === "review",
    );
    assert.ok(blocked !== undefined && blocked.kind === "not_handed");
    assert.equal(blocked.reason, "worktree_failed");
  } finally {
    h.db.close();
  }
});

test("forbidRemote blocks mail-opened agent sessions from directing workflow edit or run to another computer", async () => {
  const h = makeHarness();
  try {
    const created = h.commands.create.handle(
      h.tx,
      h.ctx,
      {
        id: AGENT,
        project: PRJ,
        workflow: "remote-check",
        input: "start",
        participants: {
          local: { agent: "lophn" },
          other: { agent: "lophn", on: "peer-c" },
        },
        steps: [
          {
            name: "first",
            by: "local",
            with: null,
            prompt: "local work",
            in: "",
            out: "",
            next: ["remote_step"],
          },
          {
            name: "remote_step",
            by: "other",
            with: null,
            prompt: "remote work",
            in: "",
            out: "",
            next: ["end"],
          },
        ],
        started_by: { kind: "user" },
        handoff: {
          task: "first#1",
          step: "first",
          participant: "local",
          assignee: {
            role: "local",
            participant: { agent: "lophn" },
            human: false,
            override: false,
          },
          human_turn: false,
          cause: "start",
          session: null,
          delivery: {
            to: { agent: "lophn", workspace: { project: PRJ } },
            body: "local work",
          },
          unresolved: null,
        },
      },
      {},
    );
    assert.ok(created.ok);

    // 1. edit set_participant with `on` is forbidden when forbidRemote is true.
    const setRemote = await h.service.edit(
      {
        instance: AGENT,
        op: "set_participant",
        key: "third",
        participant: { agent: "lophn", on: "peer-c" },
      },
      { kind: "agent", session: SES_A },
      { forbidRemote: true },
    );
    assert.equal(setRemote.ok, false);
    assert.equal(setRemote.error.code, "forbidden");

    // 2. edit add_task targeting a remote participant (even with after) is forbidden when forbidRemote is true.
    const addRemote = await h.service.edit(
      {
        instance: AGENT,
        op: "add_task",
        step: "remote_step",
        after: ["first#1"],
      },
      { kind: "agent", session: SES_A },
      { forbidRemote: true },
    );
    assert.equal(addRemote.ok, false);
    assert.equal(addRemote.error.code, "forbidden");

    // 3. edit add_task targeting a local participant still works when forbidRemote is true.
    const addLocal = await h.service.edit(
      {
        instance: AGENT,
        op: "add_task",
        step: "first",
      },
      { kind: "agent", session: SES_A },
      { forbidRemote: true },
    );
    assert.equal(addLocal.ok, true, JSON.stringify(addLocal));

    // 4. run one-off with a remote participant is forbidden when forbidRemote is true.
    const runRemote = await h.service.run(
      {
        project: PRJ,
        text: "go",
        participants: { remote: { agent: "lophn", on: "peer-c" } },
        steps: [{ name: "s1", by: "remote", prompt: "do" }],
      },
      { kind: "agent", session: SES_A },
      { forbidRemote: true },
    );
    assert.equal(runRemote.ok, false);
    assert.equal(runRemote.error.code, "forbidden");
  } finally {
    h.db.close();
  }
});

test("ListWorkflows exposes doc, flow_code, and participant open priority, and StartWorkflow allows empty text only when inputs are declared", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-playbook-start-"));
  const h = makeHarness();
  try {
    let idSeq = 0;
    const reads = createWorkflowReads({ dataRoot: root });
    const readSnapshot = { sql: h.sql } as never;

    const structuredDir = join(
      root,
      "projects",
      PRJ,
      "workflows",
      "structured-flow",
    );
    const plainDir = join(root, "projects", PRJ, "workflows", "plain-steps");
    await mkdir(structuredDir, { recursive: true });
    await mkdir(plainDir, { recursive: true });

    await writeFile(
      join(structuredDir, "workflow.yaml"),
      `flow_sdk: 2.1.0
inputs:
  branch:
    type: string
    default: main
participants:
  coder:
    agent: codex
    open: background
    worktree: new
steps:
  implement:
    by: coder
`,
      "utf8",
    );
    await writeFile(
      join(structuredDir, "workflow.md"),
      "# Structured Playbook\nRuns checks on the selected branch.\n",
      "utf8",
    );
    const flowSource =
      'import { input, inputs, report } from "@lophn/flow";\nawait report({ step: "implement", text: String(inputs.branch ?? input), next: "end" });\n';
    await writeFile(join(structuredDir, "flow.ts"), flowSource, "utf8");

    await writeFile(
      join(plainDir, "workflow.yaml"),
      `participants:
  reviewer:
    agent: lophn
    open: background
steps:
  review:
    by: reviewer
    prompt: Review changes
    next: [end]
`,
      "utf8",
    );

    const { readWorkflowFolderFiles } = await import("./snapshot.ts");
    const defs = testDefinitions();
    const svc = createWorkflowService({
      files: createWorkflowFiles(root, defs),
      definitions: defs,
      projects: {
        resolve: () =>
          Promise.resolve(ok({ id: PRJ as Id<"prj">, name: "demo" })),
        nameOf: () => Promise.resolve(ok("demo")),
      },
      agents: {
        listCallable: () =>
          Promise.resolve(ok([{ name: "lophn", label: "lophn" }])),
        defaultOpen: () => Promise.resolve("tab"),
      },
      turns: {
        stopSession: () => Promise.resolve(ok(undefined)),
        stepTurn: () => Promise.resolve(ok(null)),
        openOutgoingCalls: () => Promise.resolve(ok(0)),
      },
      remote: {
        computer: () => err({ code: "not_found", message: "none" }),
        workspace: () => err({ code: "not_found", message: "none" }),
        handOf: () => ok(null),
      },
      store: {
        create: (input) =>
          Promise.resolve(h.commands.create.handle(h.tx, h.ctx, input, {})),
        apply: (input, compare) =>
          Promise.resolve(h.commands.apply.handle(h.tx, h.ctx, input, compare)),
        read: (instance) =>
          Promise.resolve(reads.read.handle(readSnapshot, h.ctx, { instance })),
        running: () => Promise.resolve(ok([])),
      },
      snapshots: {
        capture: () => Promise.resolve(ok('{"version":1,"files":[]}')),
        readFolderFiles: (project, workflow) =>
          readWorkflowFolderFiles(
            join(root, "projects", project, "workflows", workflow),
          ),
      },
      flows: {
        launch: () => Promise.resolve(ok(undefined)),
        stop: () => Promise.resolve(ok(undefined)),
      },
      ids: {
        newId: (prefix: string) =>
          `${prefix}_01h${String((idSeq += 1)).padStart(23, "0")}` as never,
      },
      logger,
    });

    const listed = await svc.list({ project: "demo" }, null);
    assert.equal(listed.ok, true);
    const structured = listed.value.workflows.find(
      (w) => w.name === "structured-flow",
    );
    const plain = listed.value.workflows.find((w) => w.name === "plain-steps");
    assert.ok(structured !== undefined && plain !== undefined);
    assert.match(structured.doc ?? "", /Structured Playbook/);
    assert.equal(structured.flow_code, flowSource);
    // participants[by].open ("background") wins over agents.defaultOpen ("tab")!
    assert.equal(structured.steps?.[0]?.open, "background");
    assert.equal(structured.steps?.[0]?.worktree, "new");
    assert.equal(plain.steps?.[0]?.open, "background");

    // Empty text succeeds when structured inputs are declared.
    const startedStructured = await svc.start(
      { workflow: "demo/structured-flow", text: "" },
      { kind: "user" },
    );
    assert.equal(startedStructured.ok, true);
    assert.equal(startedStructured.value.instance.input, "");
    assert.deepEqual(startedStructured.value.instance.inputs, {
      branch: "main",
    });

    // Blank text is rejected when no structured inputs are declared.
    const rejectedPlain = await svc.start(
      { workflow: "demo/plain-steps", text: "   " },
      { kind: "user" },
    );
    assert.equal(rejectedPlain.ok, false);
    assert.equal(rejectedPlain.error.code, "invalid_input");
  } finally {
    h.db.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("run-level worktree, createFlowWorktree durable replay, explicit task worktree assignment, and worktree default", async () => {
  const WKT_RUN = "wkt_01hzzzzzzzzzzzzzzzzzzzzzz1" as Id<"wkt">;
  const WKT_TRACK = "wkt_01hzzzzzzzzzzzzzzzzzzzzzz2" as Id<"wkt">;
  const AGENT_SES = "ses_01hzzzzzzzzzzzzzzzzzzzzzz7" as Id<"ses">;
  let createdCount = 0;
  let idSeq = 500;
  const createCalls: { branch?: string; base?: string }[] = [];
  const launchedWorktrees: (Id<"wkt"> | null | undefined)[] = [];
  let yamlDoc = `flow_sdk: "2.9.0"\nparticipants:\n  builder:\n    agent: lophn\nsteps:\n  build:\n    by: builder\n    prompt: Build it\n    next: [end]\n`;

  const h = makeHarness();
  const reads = createWorkflowReads();
  const readSnapshot = {
    sql: h.sql,
    as_of_seq: "1",
    port: (() => undefined) as never,
  };
  const mockWorktrees = {
    async create(input: {
      project: Id<"prj">;
      branch?: string;
      base?: string;
      label?: string;
      branchSeed?: string;
    }) {
      createdCount += 1;
      createCalls.push({ branch: input.branch, base: input.base });
      const id = createdCount === 1 ? WKT_RUN : WKT_TRACK;
      return ok({
        id,
        branch: input.branch ?? `wt/run-${createdCount}`,
        path: `/tmp/${id}`,
        label: input.label ?? `run-${createdCount}`,
      });
    },
    sessionWorktree: () => null,
    resolveReady: (_project: Id<"prj">, id: Id<"wkt">) => ok({ id }),
  };
  try {
    const svc = createWorkflowService({
      files: {
        list: async () =>
          ok([
            {
              name: "flow-wt",
              id: "wfl_01hzzzzzzzzzzzzzzzzzzzzzz9",
              declaration: yamlDoc,
              flow: true,
              artifacts: { static: false, instance: false },
            },
            {
              name: "yaml-wt",
              id: "wfl_01hzzzzzzzzzzzzzzzzzzzzzz8",
              declaration: yamlDoc,
              flow: false,
              artifacts: { static: false, instance: false },
            },
          ]),
        writeDeclaration: async (_project, _name, next) => {
          yamlDoc = next;
          return ok(undefined);
        },
      },
      projects: {
        resolve: async () => ok({ id: PRJ, name: "demo" }),
        nameOf: async () => ok("demo"),
      },
      turns: {
        stopSession: async () => ok(undefined),
        stepTurn: async () => ok(null),
        openOutgoingCalls: async () => ok(0),
      },
      store: {
        create: (input) =>
          Promise.resolve(h.commands.create.handle(h.tx, h.ctx, input, {})),
        apply: (input, compare) =>
          Promise.resolve(h.commands.apply.handle(h.tx, h.ctx, input, compare)),
        upsertCheckpoint: (input) =>
          Promise.resolve(
            h.commands.upsertCheckpoint.handle(h.tx, h.ctx, input, {}),
          ),
        read: (instance) =>
          Promise.resolve(
            reads.read.handle(readSnapshot, h.ctx, {
              instance,
            }),
          ),
        running: () => Promise.resolve(ok([])),
      },
      remote: {
        computer: () => err({ code: "not_found", message: "none" }),
        workspace: () => err({ code: "not_found", message: "none" }),
        handOf: () => ok(null),
      },
      flows: {
        launch: async (start) => {
          launchedWorktrees.push(start.worktreeId);
          return ok(undefined);
        },
        stop: async () => ok(undefined),
      },
      worktrees: mockWorktrees,
      ids: {
        newId: (prefix: string) =>
          `${prefix}_01h${String((idSeq += 1)).padStart(23, "0")}` as never,
      },
      logger,
    });

    // 1. Start flow workflow with run-level new branch & base
    const started = await svc.start(
      {
        workflow: "demo/flow-wt",
        text: "Build new feature",
        worktree: { mode: "new", branch: "feat/wf-sc", base: "main" },
      },
      { kind: "user" },
    );
    assert.equal(started.ok, true);
    assert.equal(started.value.instance.worktree_id, WKT_RUN);
    assert.deepEqual(createCalls[0], { branch: "feat/wf-sc", base: "main" });
    assert.equal(launchedWorktrees[0], WKT_RUN);

    // 2. Durable createFlowWorktree: second call with same key replays without creating another worktree
    const wt1 = await svc.createFlowWorktree({
      instance: started.value.instance.id as Id<"wfi">,
      key: "track-a/worktree#1",
      branch: "feat/track-a",
      base: "main",
    });
    assert.equal(wt1.ok, true);
    if (wt1.ok) assert.equal(wt1.result.id, WKT_TRACK);
    assert.equal(createdCount, 2);

    const wt1Replay = await svc.createFlowWorktree({
      instance: started.value.instance.id as Id<"wfi">,
      key: "track-a/worktree#1",
      branch: "feat/track-a",
      base: "main",
    });
    assert.equal(wt1Replay.ok, true);
    if (wt1Replay.ok) assert.equal(wt1Replay.result.id, WKT_TRACK);
    assert.equal(createdCount, 2);

    // 3. SetWorkflowDefaults persists top-level worktree: new in workflow.yaml
    const saved = await svc.setDefaults({
      project: PRJ,
      workflow: "flow-wt",
      worktree: "new",
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.value.entry.worktree, "new");
    assert.match(yamlDoc, /^worktree:\s*new/m);

    // 4. Coordinator explicit worktree assignment via workflow.add (EditWorkflow add_task)
    const yamlStarted = await svc.start(
      {
        workflow: "demo/yaml-wt",
        text: "Track work",
        worktree: { mode: "existing", worktree_id: WKT_RUN },
      },
      { kind: "user" },
    );
    assert.equal(yamlStarted.ok, true);
    assert.equal(yamlStarted.value.instance.worktree_id, WKT_RUN);

    const added = await svc.edit(
      {
        instance: yamlStarted.value.instance.id as Id<"wfi">,
        op: "add_task",
        step: "build",
        text: "Second parallel track",
        worktree: WKT_TRACK,
      },
      { kind: "agent", session: AGENT_SES },
    );
    assert.equal(added.ok, true);
    assert.equal(added.value.tasks[0]?.outcome, "handed");
  } finally {
    h.db.close();
  }
});
