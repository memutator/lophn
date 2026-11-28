import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { manualClock } from "../../base/mod.ts";
import type { WorkflowTask } from "../../protocol/workflows/mod.ts";
import { TEAMS, WIRINGS } from "../main/daemon/assembly.ts";
import { assemble } from "../main/daemon/registration.ts";
import { applyMigrations } from "../storage/migration/mod.ts";
import { instanceFromRow, lineFromRow, taskFromRow } from "./rows.ts";

const PRJ = "prj_01hzzzzzzzzzzzzzzzzzzzzzza";
const AT = "2026-11-20T00:00:00.000Z";
const END = "2026-11-21T00:00:00.000Z";
const ses = (n: number) =>
  `ses_01hzzzzzzzzzzzzzzzzzzzzz${String(n).padStart(2, "0")}`;
const wfi = (c: string) => `wfi_01hzzzzzzzzzzzzzzzzzzzzzz${c}`;
const INCIDENT = wfi("a");
const FLOW = wfi("b");
const OLD = wfi("c");
const RUNNING = wfi("d");

function registeredSteps() {
  const wirings = WIRINGS.map((make) => make());
  const assembled = assemble(TEAMS, {});
  assert.ok(assembled.ok);
  return [
    ...wirings.flatMap((wiring) => wiring.schemaSteps ?? []),
    ...assembled.value.schemaSteps,
    ...wirings.flatMap((wiring) => wiring.schemaStepsAfterTeams ?? []),
  ];
}

const step = (name: string, by: string, next: string[]) => ({
  name,
  by,
  with: by === "me" ? "planner" : null,
  prompt: name,
  in: "",
  out: "",
  next,
});

// 옛 data root의 모양: instance의 current_step·human_turn·active_steps_json, YAML step마다 `<step>#n` checkpoint,
// report의 next·next_steps, hand_now edit 줄. 사람의 ledger에 남은 incident run을 줄인 모양이다.
function seedOldLedger(db: DatabaseSync): void {
  const instance = (
    id: string,
    state: string,
    steps: unknown[],
    extra: { code?: string; active?: unknown[] } = {},
  ) =>
    db
      .prepare(
        `insert into workflow_instances (id, project, workflow, input, state, participants, steps, current_step,
           human_turn, started_by, created_at, finished_at, state_seq, code_snapshot, active_steps_json)
         values (?, ?, 'feature', 'go', ?, ?, ?, null, 0, '{"kind":"user"}', ?, ?, 1, ?, ?)`,
      )
      .run(
        id,
        PRJ,
        state,
        JSON.stringify({
          me: { kind: "human" },
          planner: { agent: "lophn" },
          researcher: { agent: "claude" },
          builder: { agent: "builder-opus" },
          reviewer: { agent: "reviewer" },
        }),
        JSON.stringify(steps),
        AT,
        state === "running" ? null : END,
        extra.code ?? null,
        JSON.stringify(extra.active ?? []),
      );
  const seq: Record<string, number> = {};
  const line = (
    id: string,
    kind: string,
    stepName: string | null,
    data: unknown,
    body: string | null = null,
    by: unknown = { kind: "lophn" },
  ) => {
    seq[id] = (seq[id] ?? 0) + 1;
    db.prepare(
      "insert into workflow_lines (instance, seq, at, kind, by, step, body, data) values (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(
      id,
      seq[id],
      AT,
      kind,
      JSON.stringify(by),
      stepName,
      body,
      data === null ? null : JSON.stringify(data),
    );
  };
  const handed = (
    id: string,
    name: string,
    participant: string,
    receiver: string,
    cause: string,
    human = false,
  ) =>
    line(id, "handed", name, {
      participant,
      receiver,
      human_turn: human,
      cause,
      session: cause === "start" ? null : "new",
      remote: null,
    });
  const report = (
    id: string,
    name: string,
    session: string,
    next: string | null,
    nextSteps?: string[],
  ) =>
    line(
      id,
      "report",
      name,
      {
        next,
        ...(nextSteps !== undefined ? { next_steps: nextSteps } : {}),
        session: "new",
      },
      `${name} done`,
      { kind: "agent", session },
    );
  const checkpoint = (
    id: string,
    key: string,
    kind: string,
    state: string,
    handle: string | null,
    error: unknown = null,
  ) =>
    db
      .prepare(
        `insert into workflow_checkpoints (instance, key, kind, state, handle_ref, output_json, error_json, started_at, finished_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        key,
        kind,
        state,
        handle,
        state === "completed"
          ? JSON.stringify({ summary: `${key} done` })
          : null,
        error === null ? null : JSON.stringify(error),
        AT,
        state === "started" ? null : END,
      );
  const session = (n: number, agent: string) =>
    db
      .prepare(
        "insert into sessions (id, agent, created_seq, state_seq) values (?, ?, ?, ?)",
      )
      .run(ses(n), agent, n, n);

  for (const [n, agent] of [
    [1, "claude"],
    [2, "lophn"],
    [3, "builder-neon"],
    [4, "reviewer"],
    [5, "builder-opus"],
    [6, "claude"],
    [7, "claude"],
    [8, "lophn"],
    [9, "reviewer"],
    [10, "reviewer"],
    [11, "reviewer"],
    [12, "builder-opus"],
  ] as const) {
    session(n, agent);
  }

  // incident: builder를 바꿔 가며 implement가 두 번 돌았다. research가 끝나 design으로 갔다.
  instance(INCIDENT, "ended", [
    step("research", "researcher", ["design"]),
    step("design", "me", ["implement", "end"]),
    step("implement", "builder", ["review", "design"]),
    step("review", "reviewer", ["implement", "end"]),
  ]);
  line(INCIDENT, "started", "research", null, "go", { kind: "user" });
  handed(INCIDENT, "research", "researcher", ses(1), "start");
  report(INCIDENT, "research", ses(1), "design");
  handed(INCIDENT, "design", "planner", ses(2), "report", true);
  line(
    INCIDENT,
    "edit",
    null,
    {
      op: "set_participant",
      detail: {
        op: "set_participant",
        key: "builder",
        participant: { agent: "builder-neon" },
      },
    },
    null,
    { kind: "agent", session: ses(2) },
  );
  line(
    INCIDENT,
    "edit",
    "implement",
    {
      op: "hand_now",
      detail: { op: "hand_now", step: "implement", text: "build the API" },
    },
    null,
    { kind: "agent", session: ses(2) },
  );
  handed(INCIDENT, "implement", "builder", ses(3), "edit");
  report(INCIDENT, "implement", ses(3), "review");
  handed(INCIDENT, "review", "reviewer", ses(4), "report");
  report(INCIDENT, "review", ses(4), "implement");
  line(
    INCIDENT,
    "edit",
    null,
    {
      op: "set_participant",
      detail: {
        op: "set_participant",
        key: "builder",
        participant: { agent: "builder-opus" },
      },
    },
    null,
    { kind: "user" },
  );
  handed(INCIDENT, "implement", "builder", ses(5), "report");
  report(INCIDENT, "implement", ses(5), "end");
  report(INCIDENT, "design", ses(2), "end");
  line(INCIDENT, "ended", null, null);
  checkpoint(INCIDENT, "research", "agent", "completed", ses(1));
  checkpoint(INCIDENT, "design", "human", "completed", ses(2));
  checkpoint(INCIDENT, "implement", "agent", "completed", ses(3));
  checkpoint(INCIDENT, "review", "agent", "completed", ses(4));
  checkpoint(INCIDENT, "implement#2", "agent", "completed", ses(5));

  // flow: step(key) 안의 agent() checkpoint가 붙는다.
  instance(FLOW, "ended", [], { code: '{"files":[]}' });
  line(FLOW, "started", null, null, "go", { kind: "user" });
  handed(FLOW, "build", "claude", ses(6), "start");
  line(FLOW, "ended", null, null);
  checkpoint(FLOW, "build", "step", "completed", null);
  checkpoint(FLOW, "build/agent#1", "agent", "completed", ses(6));

  // checkpoint를 남기기 전 판의 멈춘 YAML run.
  instance(OLD, "stopped", [step("research", "researcher", ["end"])]);
  line(OLD, "started", "research", null, "go", { kind: "user" });
  handed(OLD, "research", "researcher", ses(7), "start");
  line(OLD, "edit", null, { op: "end", detail: { op: "end" } }, null, {
    kind: "agent",
    session: ses(7),
  });
  line(OLD, "stopped", null, null, null, { kind: "user" });

  // 도는 run: split이 네 갈래로 나갔다. a는 넘긴 적 없는 x로 report했고(옛 추론 합류가 버린 것), b는 돌고,
  // c는 join any로 취소됐고, d는 report 없이 멈췄다(step_stalled).
  instance(
    RUNNING,
    "running",
    [
      step("split", "planner", ["a", "b", "c", "d"]),
      step("a", "reviewer", ["x"]),
      step("b", "reviewer", ["x"]),
      step("c", "reviewer", ["x"]),
      step("d", "builder", ["end"]),
      step("x", "builder", ["end"]),
    ],
    {
      active: [
        { step: "b", human_turn: false },
        { step: "d", human_turn: false },
      ],
    },
  );
  line(RUNNING, "started", "split", null, "go", { kind: "user" });
  handed(RUNNING, "split", "planner", ses(8), "start");
  report(RUNNING, "split", ses(8), null, ["a", "b", "c", "d"]);
  handed(RUNNING, "a", "reviewer", ses(9), "report");
  handed(RUNNING, "b", "reviewer", ses(10), "report");
  handed(RUNNING, "c", "reviewer", ses(11), "report");
  handed(RUNNING, "d", "builder", ses(12), "report");
  report(RUNNING, "a", ses(9), "x");
  line(RUNNING, "step_stalled", "d", {
    session: ses(12),
    message: "no report",
  });
  checkpoint(RUNNING, "split", "agent", "completed", ses(8));
  checkpoint(RUNNING, "a", "agent", "completed", ses(9));
  checkpoint(RUNNING, "b", "agent", "started", ses(10));
  checkpoint(RUNNING, "c", "agent", "interrupted", ses(11), {
    reason: "cancelled",
    message: "superseded by parallel join (any)",
  });
  checkpoint(RUNNING, "d", "agent", "started", ses(12));
}

test("workflows.tasks step이 옛 run을 task로 옮기고 실제로 일한 agent, after, 줄의 task key를 잇는다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-workflow-tasks-"));
  try {
    const steps = registeredSteps();
    const at = steps.findIndex((s) => s.id === "workflows.tasks");
    assert.equal(at, steps.length - 1);
    const ledger = join(root, "lophn.db");
    const deps = { clock: manualClock(0) };
    assert.ok((await applyMigrations(ledger, steps.slice(0, at), deps)).ok);
    const old = new DatabaseSync(ledger);
    seedOldLedger(old);
    old.close();
    const migrated = await applyMigrations(ledger, steps, deps);
    assert.ok(migrated.ok, JSON.stringify(migrated));

    const db = new DatabaseSync(ledger);
    try {
      const tasks = (id: string): WorkflowTask[] =>
        db
          .prepare(
            "select * from workflow_tasks where instance = ? order by seq",
          )
          .all(id)
          .map((row) => {
            const task = taskFromRow(row);
            assert.ok(task.ok, JSON.stringify(row));
            return task.value;
          });
      const brief = (id: string) =>
        tasks(id).map((t) => ({
          key: t.key,
          step: t.step,
          state: t.state,
          agent: t.assignee?.participant.agent ?? null,
          after: t.after,
        }));

      // 바꾼 뒤 builder가 builder-opus여도 첫 implement는 실제로 한 builder-neon이다.
      assert.deepStrictEqual(brief(INCIDENT), [
        {
          key: "research#1",
          step: "research",
          state: "completed",
          agent: "claude",
          after: [],
        },
        {
          key: "design#1",
          step: "design",
          state: "completed",
          agent: "lophn",
          after: ["research#1"],
        },
        {
          key: "implement#1",
          step: "implement",
          state: "completed",
          agent: "builder-neon",
          after: [],
        },
        {
          key: "review#1",
          step: "review",
          state: "completed",
          agent: "reviewer",
          after: ["implement#1"],
        },
        {
          key: "implement#2",
          step: "implement",
          state: "completed",
          agent: "builder-opus",
          after: ["review#1"],
        },
      ]);
      // 옛 task는 by로 고른 일이 없어 override가 아니다(새 task가 이어받지 않는다).
      assert.ok(
        [INCIDENT, OLD, RUNNING].every((id) =>
          tasks(id).every((t) => t.assignee?.override !== true),
        ),
      );
      const [, design, implement] = tasks(INCIDENT);
      assert.equal(design!.assignee?.human, true);
      assert.equal(design!.assignee?.role, "planner");
      assert.equal(implement!.input, "build the API");

      assert.deepStrictEqual(brief(FLOW), [
        {
          key: "build",
          step: null,
          state: "completed",
          agent: null,
          after: [],
        },
        {
          key: "build/agent#1",
          step: null,
          state: "completed",
          agent: "claude",
          after: [],
        },
      ]);
      assert.deepStrictEqual(brief(OLD), [
        {
          key: "research#1",
          step: "research",
          state: "cancelled",
          agent: "claude",
          after: [],
        },
      ]);
      // 버려진 report의 대상(x)을 위한 task는 만들지 않는다.
      assert.deepStrictEqual(brief(RUNNING), [
        {
          key: "split#1",
          step: "split",
          state: "completed",
          agent: "lophn",
          after: [],
        },
        {
          key: "a#1",
          step: "a",
          state: "completed",
          agent: "reviewer",
          after: ["split#1"],
        },
        {
          key: "b#1",
          step: "b",
          state: "started",
          agent: "reviewer",
          after: ["split#1"],
        },
        {
          key: "c#1",
          step: "c",
          state: "cancelled",
          agent: "reviewer",
          after: ["split#1"],
        },
        {
          key: "d#1",
          step: "d",
          state: "interrupted",
          agent: "builder-opus",
          after: ["split#1"],
        },
      ]);
      assert.equal(tasks(RUNNING)[4]!.error?.reason, "stalled");

      // 모든 줄이 새 schema로 읽히고 task를 이름 대로 잇는다.
      const lines = (id: string) =>
        db
          .prepare(
            "select * from workflow_lines where instance = ? order by seq",
          )
          .all(id)
          .map((row) => {
            const line = lineFromRow(row);
            assert.ok(line.ok, JSON.stringify(row));
            return line.value;
          });
      const tagged = (id: string) =>
        lines(id).flatMap((l) =>
          "task" in l
            ? [[l.kind, l.task, "next" in l ? l.next : undefined]]
            : [],
        );
      assert.deepStrictEqual(tagged(INCIDENT), [
        ["handed", "research#1", undefined],
        ["report", "research#1", ["design"]],
        ["handed", "design#1", undefined],
        ["edit", null, undefined],
        ["edit", "implement#1", undefined],
        ["handed", "implement#1", undefined],
        ["report", "implement#1", ["review"]],
        ["handed", "review#1", undefined],
        ["report", "review#1", ["implement"]],
        ["edit", null, undefined],
        ["handed", "implement#2", undefined],
        ["report", "implement#2", ["end"]],
        ["report", "design#1", ["end"]],
      ]);
      const ops = lines(INCIDENT).flatMap((l) =>
        l.kind === "edit" ? [l.op] : [],
      );
      assert.deepStrictEqual(ops, [
        "set_participant",
        "add_task",
        "set_participant",
      ]);
      assert.deepStrictEqual(tagged(RUNNING), [
        ["handed", "split#1", undefined],
        ["report", "split#1", ["a", "b", "c", "d"]],
        ["handed", "a#1", undefined],
        ["handed", "b#1", undefined],
        ["handed", "c#1", undefined],
        ["handed", "d#1", undefined],
        ["report", "a#1", ["x"]],
        ["step_stalled", "d#1", undefined],
      ]);
      assert.deepStrictEqual(
        lines(FLOW).flatMap((l) => (l.kind === "handed" ? [l.task] : [])),
        ["build/agent#1"],
      );
      // 옛 edit end(run을 끝냈다)는 task 없는 cancel_task로 읽힌다.
      assert.deepStrictEqual(
        lines(OLD).flatMap((l) => (l.kind === "edit" ? [[l.op, l.task]] : [])),
        [["cancel_task", null]],
      );

      for (const row of db.prepare("select * from workflow_instances").all()) {
        assert.ok(instanceFromRow(row).ok, JSON.stringify(row));
      }
      const columns = db
        .prepare("select name from pragma_table_info('workflow_instances')")
        .all()
        .map((r) => String(r.name));
      for (const gone of ["current_step", "human_turn", "active_steps_json"]) {
        assert.ok(!columns.includes(gone), gone);
      }
      const tables = db
        .prepare("select name from sqlite_master where type = 'table'")
        .all()
        .map((r) => String(r.name));
      assert.ok(!tables.includes("workflow_checkpoints"));
      assert.ok(!tables.includes("workflow_task_moves"));
      // 줄은 여전히 고칠 수 없다.
      assert.throws(() => db.exec("update workflow_lines set body = 'x'"));
    } finally {
      db.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
