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
        step: (input.step as { step: string }).step,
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
  const service = createWorkflowService({
    files: {} as never,
    projects: {} as never,
    turns: {
      stopSession: (session: string) => {
        stopped.push(session);
        return Promise.resolve(ok(undefined));
      },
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
          task: first,
          step: first,
          assignee: { role, participant: by, human },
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
  return { db, service, routed, stopped, start, tasks, task, state, finish };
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
      { kind: "agent", session: h.task(id, "design").handle_ref as Id<"ses"> },
    );
    const research = await h.service.edit(
      { instance: id, op: "add_task", step: "research", text: "screens again" },
      { kind: "user" },
    );
    assert.ok(research.ok);
    assert.equal(research.value.tasks[0]?.outcome, "handed");

    const out = await h.finish(id, "research", ["design"]);
    assert.deepStrictEqual(
      out.tasks.map((t) => [t.task, t.outcome]),
      [["design#2", "handed"]],
    );
    assert.deepStrictEqual(h.task(id, "design#2").after, ["research"]);
    assert.equal(h.task(id, "design#2").state, "started");

    // 다른 갈래가 end로 끝나도 열린 task(design, design#2)가 있으면 run은 돈다.
    await h.finish(id, "implement", ["review"]);
    await h.finish(id, "review", ["land"]);
    const landed = await h.finish(id, "land", ["end"]);
    assert.equal(landed.instance_state, "running");
    assert.equal(h.state(id), "running");

    await h.finish(id, "design#2", ["end"]);
    assert.equal(h.state(id), "running");
    // 마지막 열린 task를 취소하면 끝난다.
    const cancelled = await h.service.edit(
      { instance: id, op: "cancel_task", task: "design" },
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
    await h.finish(id, "split", ["review", "review-ui"]);

    const first = await h.finish(id, "review", ["land"]);
    assert.deepStrictEqual(first.tasks, [
      {
        task: "land",
        step: "land",
        outcome: "waiting",
        waiting_for: [{ task: "review-ui", state: "started" }],
      },
    ]);
    assert.deepStrictEqual(h.task(id, "land").after, ["review", "review-ui"]);
    assert.equal(h.task(id, "land").state, "pending");

    // review-ui가 land가 아닌 end로 끝나도 land는 기다린 task가 모두 끝나 시작한다. 두 번째 land는 없다.
    const second = await h.finish(id, "review-ui", ["end"]);
    assert.deepStrictEqual(
      second.tasks.map((t) => [t.task, t.outcome]),
      [["land", "handed"]],
    );
    assert.equal(h.task(id, "land").state, "started");
    assert.equal(h.tasks(id).filter((t) => t.step === "land").length, 1);
    assert.equal(h.state(id), "running");
    await h.finish(id, "land", ["end"]);
    assert.equal(h.state(id), "ended");
  } finally {
    h.db.close();
  }
});

test("두 번째 needs report는 기다리는 task에 붙고 any 합류는 첫 완료로 시작하며 남은 선행 task를 취소한다", async () => {
  const h = harness();
  try {
    const all = h.start(PEOPLE, JOIN, "split");
    await h.finish(all, "split", ["review", "review-ui"]);
    await h.finish(all, "review", ["land"]);
    const joined = await h.finish(all, "review-ui", ["land"]);
    assert.deepStrictEqual(
      joined.tasks.map((t) => [t.task, t.outcome]),
      [["land", "handed"]],
    );
    assert.equal(h.tasks(all).filter((t) => t.step === "land").length, 1);

    const any = h.start(PEOPLE, JOIN, "split");
    await h.finish(any, "split", ["review", "review-ui"]);
    const uiSession = h.task(any, "review-ui").handle_ref;
    const picked = await h.finish(any, "review", ["pick"]);
    assert.deepStrictEqual(
      picked.tasks.map((t) => [t.task, t.outcome]),
      [
        ["pick", "handed"],
        ["review-ui", "cancelled"],
      ],
    );
    assert.equal(h.task(any, "review-ui").state, "cancelled");
    assert.ok(h.stopped.includes(uiSession!));
  } finally {
    h.db.close();
  }
});

// 그 갈래에서 실제로 일한 agent에게 되돌아간다. set_participant는 앞으로의 기본값만 바꾸고 지난 task의 기록을 바꾸지 않는다.
test("되돌려 보낸 task와 같은 자리의 다음 task는 그 갈래에서 그 자리를 맡은 agent에게 가고 set_participant는 지난 기록을 바꾸지 않는다", async () => {
  const h = harness();
  try {
    const id = h.start(PEOPLE, FEATURE, "design");
    const designer = h.task(id, "design").handle_ref as Id<"ses">;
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
    assert.equal(agentOf("implement"), "claude-opus");

    await h.finish(id, "implement", ["review"]);
    assert.equal(agentOf("review"), "reviewer");
    await h.finish(id, "review", ["implement"]);
    assert.equal(agentOf("implement#2"), "claude-opus");
    await h.finish(id, "implement#2", ["review"]);
    await h.finish(id, "review#2", ["land"]);
    assert.equal(agentOf("land"), "claude-opus");

    const swapped = await h.service.edit(
      {
        instance: id,
        op: "set_participant",
        key: "builder",
        participant: { agent: "builder-opus" },
      },
      { kind: "user" },
    );
    assert.ok(swapped.ok);
    assert.equal(agentOf("implement"), "claude-opus");
    assert.equal(agentOf("land"), "claude-opus");
    const fresh = await h.service.edit(
      { instance: id, op: "add_task", step: "implement" },
      { kind: "user" },
    );
    assert.ok(fresh.ok);
    assert.equal(agentOf("implement#3"), "builder-opus");
    assert.deepStrictEqual(
      h.routed.filter((r) => r.step === "implement").map((r) => r.agent),
      ["claude-opus", "claude-opus", "builder-opus"],
    );
  } finally {
    h.db.close();
  }
});
