import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { type Logger, ok } from "../../base/mod.ts";
import type { Id } from "../../protocol/base/mod.ts";
import type { Tx } from "../../protocol/server/mod.ts";
import type {
  InstanceStep,
  Participant,
  WorkflowTask,
} from "../../protocol/workflows/mod.ts";
import { createSql } from "../storage/ledger/sqlite.ts";
import { createWorkflowCommands } from "./commands.ts";
import { planHandoff } from "./plan.ts";
import type { WorkflowStore } from "./ports.ts";
import { createWorkflowReads } from "./reads.ts";
import { createWorkflowService } from "./service.ts";
import { checkResultNext } from "./result-check.ts";
import { loadInstance, loadTasks, runningInstances } from "./store.ts";
import { applyWorkflowSchema } from "./test-ledger.ts";

const PRJ = "prj_01hzzzzzzzzzzzzzzzzzzzzzza" as Id<"prj">;
const AT = "2026-11-28T00:00:00.000Z";
const CTX = { actor: "machine" } as never;
const logger: Logger = {
  log: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  flush: () => Promise.resolve(),
};

const step = (
  name: string,
  by: string,
  next: string[],
  extra: Partial<InstanceStep> = {},
): InstanceStep => ({
  name,
  by,
  with: null,
  prompt: `do ${name}`,
  in: "",
  out: "",
  next,
  ...extra,
});

// 실제 command·read·service 위에 넘기기만 가짜로 둔다. 넘길 때마다 새 session이 열린다.
function harness() {
  const db = new DatabaseSync(":memory:");
  applyWorkflowSchema(db);
  const sql = createSql(db, () => true);
  let ids = 0;
  const id = (prefix: string) => `${prefix}_${String(++ids).padStart(26, "0")}`;
  const tx = {
    sql,
    now: () => AT,
    newId: id,
    port: () => ({ push: () => {} }),
  } as unknown as Tx;
  const routed: { step: string; agent: string; session: string }[] = [];
  const router = {
    route: (_tx: Tx, input: Record<string, unknown>) => {
      const to = input.to as { agent?: string; session?: string };
      const session = to.session ?? id("ses");
      routed.push({
        step: (input.workflow as { task: string }).task.split("#")[0]!,
        agent: to.agent ?? "",
        session,
      });
      return ok({ call: null, state: "done", fail_reason: null, session });
    },
    cancel: () => ok(undefined),
  };
  const commands = createWorkflowCommands(() => ok(router as never));
  const reads = createWorkflowReads();
  const stopped: string[] = [];
  const store: WorkflowStore = {
    create: (input) =>
      Promise.resolve(commands.create.handle(tx, CTX, input, {})),
    apply: (input, compare) =>
      Promise.resolve(commands.apply.handle(tx, CTX, input, compare)),
    read: (instance) =>
      Promise.resolve(
        reads.read.handle({ sql, as_of_seq: "1" } as never, CTX, { instance }),
      ),
    running: () => Promise.resolve(runningInstances(sql)),
  };
  // 자식에게 맡긴 일과 걸어 둔 기다림의 수(turn이 끝나도 아직 일하는 중인지).
  const holding = { open: 0 };
  const service = createWorkflowService({
    files: {} as never,
    projects: {} as never,
    turns: {
      stopSession: (session: string) => {
        stopped.push(session);
        return Promise.resolve(ok(undefined));
      },
      openOutgoingCalls: () => Promise.resolve(ok(holding.open)),
    } as never,
    store,
    flows: {} as never,
    remote: {
      receivedStep: () => Promise.resolve(ok(null)),
      isPrivate: () => false,
    } as never,
    ids: {} as never,
    logger,
  });
  const start = (
    participants: Record<string, Participant>,
    steps: InstanceStep[],
    first: string,
  ) => {
    const instance = id("wfi") as Id<"wfi">;
    const def = steps.find((s) => s.name === first)!;
    const human = def.with !== null;
    const role = human ? def.with! : def.by;
    const by = participants[role] as { agent: string };
    const created = commands.create.handle(
      tx,
      CTX,
      {
        id: instance,
        project: PRJ,
        workflow: "feature",
        input: "build the feature",
        participants,
        steps,
        started_by: { kind: "user" },
        handoff: planHandoff({
          instance: { id: instance, project: PRJ, steps },
          task: `${first}#1`,
          step: first,
          assignee: { role, participant: by, human, override: false },
          cause: "start",
          session: null,
          received: "build the feature",
          same: null,
          remote: {} as never,
        }),
      },
      {},
    );
    assert.ok(created.ok, JSON.stringify(created));
    return instance;
  };
  const tasks = (instance: string): WorkflowTask[] => {
    const loaded = loadTasks(sql, instance);
    assert.ok(loaded.ok);
    return loaded.value;
  };
  const task = (instance: string, key: string) => {
    const found = tasks(instance).find((t) => t.key === key);
    assert.ok(found !== undefined, `no task ${key}`);
    return found;
  };
  const state = (instance: string) => {
    const loaded = loadInstance(sql, instance);
    assert.ok(loaded.ok && loaded.value !== null);
    return loaded.value.state;
  };
  // 그 task를 맡은 session이 report한다.
  const finish = async (instance: Id<"wfi">, key: string, next: string[]) => {
    const session = task(instance, key).handle_ref as Id<"ses">;
    const done = await service.report(
      { instance, task: key, text: `${key} done`, next },
      { kind: "agent", session },
    );
    assert.ok(done.ok, JSON.stringify(done));
    return done.value;
  };
  return {
    db,
    sql,
    service,
    routed,
    stopped,
    holding,
    start,
    tasks,
    task,
    state,
    finish,
  };
}

const FEATURE: InstanceStep[] = [
  step("research", "researcher", ["design"]),
  step("design", "me", ["implement", "research", "end"], { with: "planner" }),
  step("implement", "builder", ["review", "design"]),
  step("review", "reviewer", ["land", "implement"]),
  step("land", "builder", ["end"]),
];
const PEOPLE: Record<string, Participant> = {
  me: { kind: "human" },
  planner: { agent: "lophn" },
  researcher: { agent: "claude" },
  builder: { agent: "builder-neon" },
  reviewer: { agent: "reviewer" },
};

// 사람이 본 사고: implement가 열려 있고 implement.next에 design이 있을 때 research의 report가 implement를 기다리다 버려졌다.
test("선언하지 않은 합류를 추론하지 않아 report의 다음 task는 바로 시작하고 run은 열린 task가 남는 동안 끝나지 않는다", async () => {
  const h = harness();
  try {
    const id = h.start(PEOPLE, FEATURE, "design");
    await h.service.edit(
      { instance: id, op: "add_task", step: "implement" },
      {
        kind: "agent",
        session: h.task(id, "design#1").handle_ref as Id<"ses">,
      },
    );
    const research = await h.service.edit(
      { instance: id, op: "add_task", step: "research", text: "screens again" },
      { kind: "user" },
    );
    assert.ok(research.ok);
    assert.equal(research.value.tasks[0]?.outcome, "handed");

    const out = await h.finish(id, "research#1", ["design"]);
    assert.deepStrictEqual(
      out.tasks.map((t) => [t.task, t.outcome]),
      [["design#2", "handed"]],
    );
    assert.deepStrictEqual(h.task(id, "design#2").after, ["research#1"]);
    assert.equal(h.task(id, "design#2").state, "started");

    // 다른 갈래가 end로 끝나도 열린 task(design, design#2)가 있으면 run은 돈다.
    await h.finish(id, "implement#1", ["review"]);
    await h.finish(id, "review#1", ["land"]);
    const landed = await h.finish(id, "land#1", ["end"]);
    assert.equal(landed.instance_state, "running");
    assert.equal(h.state(id), "running");

    await h.finish(id, "design#2", ["end"]);
    assert.equal(h.state(id), "running");
    // 마지막 열린 task를 취소하면 끝난다.
    const cancelled = await h.service.edit(
      { instance: id, op: "cancel_task", task: "design#1" },
      { kind: "user" },
    );
    assert.ok(cancelled.ok);
    assert.equal(cancelled.value.instance_state, "ended");
    assert.equal(h.state(id), "ended");
  } finally {
    h.db.close();
  }
});

const JOIN: InstanceStep[] = [
  step("split", "planner", ["review", "review-ui"], { parallel: true }),
  step("review", "reviewer", ["land"]),
  step("review-ui", "reviewer", ["land", "end"]),
  step("land", "builder", ["end"], { needs: ["review", "review-ui"] }),
  step("pick", "builder", ["end"], {
    needs: ["review", "review-ui"],
    join: "any",
  }),
];

test("선언한 needs 합류는 task 하나를 만들고 다음 report는 거기 붙으며 다른 곳을 가리킨 선행 task도 끝나면 풀어 준다", async () => {
  const h = harness();
  try {
    const id = h.start(PEOPLE, JOIN, "split");
    await h.finish(id, "split#1", ["review", "review-ui"]);

    const first = await h.finish(id, "review#1", ["land"]);
    assert.deepStrictEqual(first.tasks, [
      {
        task: "land#1",
        step: "land",
        outcome: "waiting",
        waiting_for: [{ task: "review-ui#1", state: "started" }],
      },
    ]);
    assert.deepStrictEqual(h.task(id, "land#1").after, [
      "review#1",
      "review-ui#1",
    ]);
    assert.equal(h.task(id, "land#1").state, "pending");

    // review-ui가 land가 아닌 end로 끝나도 land는 기다린 task가 모두 끝나 시작한다. 두 번째 land는 없다.
    const second = await h.finish(id, "review-ui#1", ["end"]);
    assert.deepStrictEqual(
      second.tasks.map((t) => [t.task, t.outcome]),
      [["land#1", "handed"]],
    );
    assert.equal(h.task(id, "land#1").state, "started");
    assert.equal(h.tasks(id).filter((t) => t.step === "land").length, 1);
    assert.equal(h.state(id), "running");
    await h.finish(id, "land#1", ["end"]);
    assert.equal(h.state(id), "ended");
  } finally {
    h.db.close();
  }
});

test("두 번째 needs report는 기다리는 task에 붙고 any 합류는 첫 완료로 시작하며 남은 선행 task를 취소한다", async () => {
  const h = harness();
  try {
    const all = h.start(PEOPLE, JOIN, "split");
    await h.finish(all, "split#1", ["review", "review-ui"]);
    await h.finish(all, "review#1", ["land"]);
    const joined = await h.finish(all, "review-ui#1", ["land"]);
    assert.deepStrictEqual(
      joined.tasks.map((t) => [t.task, t.outcome]),
      [["land#1", "handed"]],
    );
    assert.equal(h.tasks(all).filter((t) => t.step === "land").length, 1);

    const any = h.start(PEOPLE, JOIN, "split");
    await h.finish(any, "split#1", ["review", "review-ui"]);
    const uiSession = h.task(any, "review-ui#1").handle_ref;
    const picked = await h.finish(any, "review#1", ["pick"]);
    assert.deepStrictEqual(
      picked.tasks.map((t) => [t.task, t.outcome]),
      [
        ["pick#1", "handed"],
        ["review-ui#1", "cancelled"],
      ],
    );
    assert.equal(h.task(any, "review-ui#1").state, "cancelled");
    assert.ok(h.stopped.includes(uiSession!));
  } finally {
    h.db.close();
  }
});

// by로 고른 agent는 그 갈래를 따라간다(되돌린 task, 같은 자리의 land). 고르지 않은 자리는 set_participant를 곧바로 따른다.
// 어느 쪽이든 지난 task의 기록은 바뀌지 않는다.
test("by로 고른 agent는 그 갈래의 되돌린 task와 같은 자리 task로 이어지고 고르지 않은 자리는 set_participant를 바로 따르며 지난 기록은 그대로다", async () => {
  const h = harness();
  try {
    const id = h.start(PEOPLE, FEATURE, "design");
    const designer = h.task(id, "design#1").handle_ref as Id<"ses">;
    const ui = await h.service.edit(
      {
        instance: id,
        op: "add_task",
        step: "implement",
        by: "claude-opus",
        text: "the UI part",
      },
      { kind: "agent", session: designer },
    );
    assert.ok(ui.ok);
    const agentOf = (key: string) =>
      h.task(id, key).assignee?.participant.agent;
    assert.equal(agentOf("implement#1"), "claude-opus");
    assert.equal(h.task(id, "implement#1").assignee?.override, true);

    await h.finish(id, "implement#1", ["review"]);
    assert.equal(agentOf("review#1"), "reviewer");
    await h.finish(id, "review#1", ["implement"]);
    assert.equal(agentOf("implement#2"), "claude-opus");
    // 둘째 round의 agent가 step 이름으로 report해도 끝난 첫 task가 아니라 열린 task를 끝낸다.
    const second = await h.service.report(
      { instance: id, task: "implement", text: "fixed", next: ["review"] },
      {
        kind: "agent",
        session: h.task(id, "implement#2").handle_ref as Id<"ses">,
      },
    );
    assert.ok(second.ok, JSON.stringify(second));
    assert.equal(second.value.task, "implement#2");
    await h.finish(id, "review#2", ["land"]);
    assert.equal(agentOf("land#1"), "claude-opus");

    // 고르지 않은 갈래: builder를 바꾸면 다음 되돌림부터 새 참가자다.
    const plain = h.start(PEOPLE, FEATURE, "implement");
    const plainAgent = (key: string) =>
      h.task(plain, key).assignee?.participant.agent;
    await h.finish(plain, "implement#1", ["review"]);
    const swapped = await h.service.edit(
      {
        instance: plain,
        op: "set_participant",
        key: "builder",
        participant: { agent: "builder-opus" },
      },
      { kind: "user" },
    );
    assert.ok(swapped.ok);
    await h.finish(plain, "review#1", ["implement"]);
    assert.equal(plainAgent("implement#2"), "builder-opus");
    assert.equal(h.task(plain, "implement#2").assignee?.override, false);

    // 지난 task의 기록은 그대로다.
    assert.equal(plainAgent("implement#1"), "builder-neon");
    assert.equal(agentOf("implement#1"), "claude-opus");
    assert.equal(agentOf("land#1"), "claude-opus");
    // 기다릴 task는 key로만 고른다. step 이름은 열린 task를 알려 주는 not_found다.
    const byName = await h.service.edit(
      { instance: id, op: "add_task", step: "review", after: ["design"] },
      { kind: "user" },
    );
    assert.ok(!byName.ok);
    assert.equal(byName.error.code, "not_found");
    assert.match(byName.error.message, /design#1/);
  } finally {
    h.db.close();
  }
});

test("`lophn result --next`가 없는 step을 주면 그 자리에서 invalid_input이고 task도 줄도 더하지 않으며, 있는 step이면 무엇이 시작될지를 돌려준다", () => {
  const h = harness();
  const id = h.start(PEOPLE, FEATURE, "research");
  const session = h.task(id, "research#1").handle_ref as Id<"ses">;
  const before = { tasks: h.tasks(id).length, lines: lineCount(h.sql, id) };
  const missing = checkResultNext(h.sql, {
    instance: id,
    task: "research#1",
    session,
    next: ["nope"],
  });
  assert.ok(!missing.ok && missing.error.code === "invalid_input");
  const both = checkResultNext(h.sql, {
    instance: id,
    task: "research#1",
    session,
    next: ["end", "design"],
  });
  assert.ok(!both.ok && both.error.code === "invalid_input");
  const checked = checkResultNext(h.sql, {
    instance: id,
    task: "research#1",
    session,
    next: ["design"],
  });
  assert.ok(checked.ok);
  assert.deepStrictEqual(
    checked.value.map((one) => [one.task, one.step, one.outcome]),
    [["design#1", "design", "started"]],
  );
  // 검사는 아무것도 적지 않는다.
  assert.deepStrictEqual(
    { tasks: h.tasks(id).length, lines: lineCount(h.sql, id) },
    before,
  );
});

test("turn이 실패하거나 멈춰 끝나면 열린 call과 기다림이 없을 때만 step_stalled로 task를 interrupted로 두고, 정상으로 끝난 turn은 stall이 아니다", async () => {
  const h = harness();
  const id = h.start(PEOPLE, FEATURE, "research");
  const session = h.task(id, "research#1").handle_ref as Id<"ses">;
  const stalls = () => lineCount(h.sql, id, "step_stalled");
  const failed = {
    session,
    outcome: { kind: "failed", reason: "model_error" } as const,
    error: { code: "model_error", message: "boom" },
  };
  // 정상으로 끝난 turn의 결과는 turn-result가 call의 결과로 보낸다.
  await h.service.turnEnded({
    session,
    outcome: { kind: "completed", reason: "answer_completed" },
  });
  assert.equal(h.task(id, "research#1").state, "started");
  assert.equal(stalls(), 0);
  // 자식에게 맡긴 일이나 기다림을 쥐고 있으면 실패한 turn도 stall이 아니다.
  h.holding.open = 1;
  await h.service.turnEnded(failed);
  assert.equal(h.task(id, "research#1").state, "started");
  assert.equal(stalls(), 0);
  h.holding.open = 0;
  await h.service.turnEnded(failed);
  assert.equal(h.task(id, "research#1").state, "interrupted");
  assert.equal(stalls(), 1);
  // 같은 시도는 두 번 남지 않는다.
  await h.service.turnEnded(failed);
  assert.equal(stalls(), 1);
});

function lineCount(
  sql: Parameters<typeof checkResultNext>[0],
  instance: string,
  kind?: string,
): number {
  return Number(
    sql.get(
      `SELECT count(*) AS n FROM workflow_lines WHERE instance = ? ${kind === undefined ? "" : "AND kind = ?"}`,
      kind === undefined ? [instance] : [instance, kind],
    )?.["n"],
  );
}

test("next 없이 turn이 끝난 결과는 마지막 step만 task를 끝내고 중간 step은 step_stalled로 사람에게 보이며, 명시한 end는 늘 끝낸다", async () => {
  const h = harness();
  const stalls = (id: string) => lineCount(h.sql, id, "step_stalled");
  // research는 중간 step(next: design)이라 next 없는 결과가 task를 끝내지 않는다.
  const middle = h.start(PEOPLE, FEATURE, "research");
  const session = h.task(middle, "research#1").handle_ref as Id<"ses">;
  const noted = await h.service.report(
    { instance: middle, task: "research#1", text: "found it" },
    { kind: "agent", session },
  );
  assert.ok(noted.ok, JSON.stringify(noted));
  assert.equal(h.task(middle, "research#1").state, "interrupted");
  assert.equal(stalls(middle), 1);
  assert.equal(h.state(middle), "running");
  // 같은 step이라도 명시한 `--next end`는 끝낸다.
  const explicit = h.start(PEOPLE, FEATURE, "research");
  await h.finish(explicit, "research#1", ["end"]);
  assert.equal(h.task(explicit, "research#1").state, "completed");
  // land는 마지막 step(next: [end])이라 next 없이도 끝나고 run이 닫힌다.
  const last = h.start(PEOPLE, FEATURE, "land");
  const lastSession = h.task(last, "land#1").handle_ref as Id<"ses">;
  const done = await h.service.report(
    { instance: last, task: "land#1", text: "landed" },
    { kind: "agent", session: lastSession },
  );
  assert.ok(done.ok, JSON.stringify(done));
  assert.equal(h.task(last, "land#1").state, "completed");
  assert.equal(stalls(last), 0);
  assert.equal(h.state(last), "ended");
});
