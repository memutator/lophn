import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { ok } from "../../base/mod.ts";
import type {
  AgentAtWorkspace,
  PermissionMode,
} from "../../protocol/lophn-agent/mod.ts";
import type { Tx } from "../../protocol/server/mod.ts";
import { objectGraph, objectGraphRead } from "../object-graph/ports.ts";
import { createObjectRegistry } from "../object-graph/registry.ts";
import { createObjectGraphTx } from "../object-graph/remove.ts";
import { createSql } from "../storage/ledger/sqlite.ts";
import { createJobCommands } from "./commands.ts";
import { createDueCommands } from "./due.ts";
import { createEventCommands } from "./events.ts";
import { JOB_OBJECTS } from "./objects.ts";
import {
  hasModeEscalated,
  jobEventPolicyPort,
  jobMachinePort,
  jobTargetsPort,
  jobWorkflowModesPort,
  jobZonePort,
} from "./ports.ts";
import { createJobReads } from "./reads.ts";
import { loadJob, loadJobRuns } from "./store.ts";
import { jobsTestSteps, THIS_MACHINE } from "./test-steps.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../object-graph/schema.ts";

const APP = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
const WFL = "wfl_01hzzzzzzzzzzzzzzzzzzzzzza" as never;
const PRJ = "prj_01hzzzzzzzzzzzzzzzzzzzzzza";
const LOPHN_1 = "ses_01hzzzzzzzzzzzzzzzzzzzzzza";
const LOPHN_2 = "ses_01hzzzzzzzzzzzzzzzzzzzzzzb";
const LOPHN_PRJ = "ses_01hzzzzzzzzzzzzzzzzzzzzzzc";
const OTHER = "ses_01hzzzzzzzzzzzzzzzzzzzzzzd";
const OTHER_AGENT = "agt_01hzzzzzzzzzzzzzzzzzzzzzza";

const agents: Record<string, AgentAtWorkspace> = {
  [LOPHN_1]: { agent: "lophn_home", workspace: null },
  [LOPHN_2]: { agent: "lophn_home", workspace: null },
  [LOPHN_PRJ]: { agent: "lophn_home", workspace: { kind: "project", id: PRJ } },
  [OTHER]: { agent: OTHER_AGENT, workspace: null },
};

// 같은 agent라도 다른 workspace에 있으면 남의 job이다. 그 job을 고치면 남의 할당으로 일을 시키는 길이 된다.
test("agent는 같은 agent가 같은 workspace에서 만든 job만 고치고 지운다. 다른 workspace의 같은 agent와 다른 agent에게는 없는 job이고, 사람은 모두 고치고 지운다", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  try {
    for (const step of jobsTestSteps) db.exec(step.sql);
    const sql = createSql(db, () => true);
    const ports = new Map<unknown, unknown>([
      [
        jobTargetsPort,
        {
          creatorOf: (session: string) => agents[session],
          workflowName: () => "deploy",
          resolveApp: () => ok(APP),
        },
      ],
      [jobZonePort, { zone: () => "UTC" }],
      [jobMachinePort, { id: () => ok(THIS_MACHINE) }],
      [objectGraphRead, { state: () => "active" }],
    ]);
    const tx = {
      sql,
      now: () => "2026-10-22T00:00:00.000Z",
      newId: (prefix: string) => `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzzb`,
      port: (key: unknown) => ports.get(key) ?? { push: () => {} },
    } as unknown as Tx;
    const registry = createObjectRegistry([JOB_OBJECTS]);
    assert.ok(registry.ok);
    ports.set(objectGraph, createObjectGraphTx(tx, registry.value));
    const commands = createJobCommands();
    const agent = (session: string) => ({ actor: `agent:${session}` }) as never;
    const user = { actor: "user" } as never;

    const created = commands.create.handle(
      tx,
      agent(LOPHN_1),
      {
        title: "Nightly",
        every: "1d",
        action: { kind: "tool_run", app: "notes", tool: "sweep" },
        missed_policy: "run",
      },
      {} as never,
    );
    assert.ok(created.ok);
    const job = created.value.job.id;
    sql.run(
      `INSERT INTO job_runs (id, job, due_at, missed_count, state, created_at)
       VALUES ('jbr_01hzzzzzzzzzzzzzzzzzzzzzza', ?, ?, 0, 'done', ?)`,
      [job, "2026-10-23T00:00:00.000Z", "2026-10-23T00:00:00.000Z"],
    );

    const code = (result: { ok: boolean; error?: { code: string } }) =>
      result.ok ? "ok" : result.error!.code;
    const kept = loadJob(sql, job, THIS_MACHINE);
    assert.ok(kept.ok && kept.value !== null);
    const unchanged = kept;

    for (const [name, session] of [
      ["another workspace", LOPHN_PRJ],
      ["another agent", OTHER],
    ] as const) {
      assert.deepStrictEqual(
        code(
          commands.update.handle(
            tx,
            agent(session),
            { job, title: `Changed by ${name}` },
            {} as never,
          ),
        ),
        "not_found",
      );
      assert.deepStrictEqual(
        code(commands.remove.handle(tx, agent(session), { job }, {} as never)),
        "not_found",
      );
      assert.deepStrictEqual(loadJob(sql, job, THIS_MACHINE), unchanged);
    }

    // 같은 agent와 workspace의 다른 session은 같은 job을 다룬다.
    for (const [session, title] of [
      [LOPHN_2, "Renamed by another session"],
      [null, "Renamed by user"],
    ] as const) {
      const who = session === null ? user : agent(session);
      assert.deepStrictEqual(
        code(commands.update.handle(tx, who, { job, title }, {} as never)),
        "ok",
      );
      const renamed = loadJob(sql, job, THIS_MACHINE);
      assert.ok(renamed.ok && renamed.value?.title === title);
    }

    assert.deepStrictEqual(
      code(commands.remove.handle(tx, user, { job }, {} as never)),
      "ok",
    );
    const gone = loadJob(sql, job, THIS_MACHINE);
    assert.ok(gone.ok && gone.value === null);
    const runs = loadJobRuns(sql, job, { limit: 10 });
    assert.ok(runs.ok && runs.value.length === 0);
  } finally {
    db.close();
  }
});

test("workflow_start job persists and reads optional inputs", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  try {
    for (const step of jobsTestSteps) db.exec(step.sql);
    const sql = createSql(db, () => true);
    let seq = 0;
    const ports = new Map<unknown, unknown>([
      [
        jobTargetsPort,
        {
          creatorOf: (session: string) => agents[session],
          workflowName: () => "deploy",
          resolveProject: () => ok(PRJ),
          resolveWorkflow: () => ok(WFL),
        },
      ],
      [jobZonePort, { zone: () => "UTC" }],
      [jobMachinePort, { id: () => ok(THIS_MACHINE) }],
      [objectGraphRead, { state: () => "active" }],
    ]);
    const tx = {
      sql,
      now: () => "2026-10-22T00:00:00.000Z",
      newId: (prefix: string) =>
        `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzz${String.fromCharCode(97 + seq++)}`,
      port: (key: unknown) => ports.get(key) ?? { push: () => {} },
    } as unknown as Tx;
    const commands = createJobCommands();
    const agent = { actor: `agent:${LOPHN_1}` } as never;

    const withInputs = commands.create.handle(
      tx,
      agent,
      {
        title: "Deploy nightly",
        every: "1d",
        action: {
          kind: "workflow_start",
          workflow: "acme/deploy",
          text: "Run nightly deploy",
          step: "prepare",
          inputs: { env: "staging", dry_run: true, tags: ["a", "b"] },
        },
        missed_policy: "run",
      },
      {} as never,
    );
    assert.ok(withInputs.ok);
    const loaded = loadJob(sql, withInputs.value.job.id, THIS_MACHINE);
    assert.ok(loaded.ok && loaded.value !== null);
    assert.deepStrictEqual(loaded.value.action, {
      kind: "workflow_start",
      project: PRJ,
      workflow: "deploy",
      workflow_id: WFL,
      text: "Run nightly deploy",
      step: "prepare",
      inputs: { env: "staging", dry_run: true, tags: ["a", "b"] },
    });

    const withoutInputs = commands.create.handle(
      tx,
      agent,
      {
        title: "Plain workflow",
        every: "1d",
        action: {
          kind: "workflow_start",
          workflow: "acme/deploy",
          text: "Run plain",
        },
        missed_policy: "run",
      },
      {} as never,
    );
    assert.ok(withoutInputs.ok);
    const loadedPlain = loadJob(sql, withoutInputs.value.job.id, THIS_MACHINE);
    assert.ok(loadedPlain.ok && loadedPlain.value !== null);
    assert.deepStrictEqual(loadedPlain.value.action, {
      kind: "workflow_start",
      project: PRJ,
      workflow: "deploy",
      workflow_id: WFL,
      text: "Run plain",
    });
  } finally {
    db.close();
  }
});

test("workflow_start job snapshots approved_modes, pauses on escalation to full, reappears in pending, and resumes after re-approval", () => {
  // hasModeEscalated unit checks
  assert.equal(hasModeEscalated({ a: "workspace" }, { a: "workspace" }), false);
  assert.equal(hasModeEscalated({ a: "read_only" }, { a: "workspace" }), false);
  assert.equal(hasModeEscalated({ a: "workspace" }, { a: "full" }), true);
  assert.equal(hasModeEscalated(null, { a: "full" }), true);
  assert.equal(hasModeEscalated({ a: "full" }, { a: "full" }), false);
  assert.equal(hasModeEscalated({ a: "full" }, { a: "full", b: "full" }), true);

  const db = new DatabaseSync(":memory:");

  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  try {
    for (const step of jobsTestSteps) db.exec(step.sql);
    const sql = createSql(db, () => true);
    let now = "2026-11-25T00:00:00.000Z";
    let seq = 0;
    let currentModes: Record<string, PermissionMode> = {
      planner: "workspace",
      worker: "ask",
    };
    const ports = new Map<unknown, unknown>([
      [
        jobTargetsPort,
        {
          creatorOf: (session: string) => agents[session],
          workflowName: () => "deploy",
          resolveProject: () => ok(PRJ),
          resolveWorkflow: () => ok(WFL),
        },
      ],
      [jobZonePort, { zone: () => "UTC" }],
      [jobMachinePort, { id: () => ok(THIS_MACHINE) }],
      [objectGraphRead, { state: () => "active" }],
      [
        jobEventPolicyPort,
        {
          resolveSource: () => ok({ app: APP, slug: "notes" }),
          declares: () => true,
          drivenSession: () => false,
          reaches: () => true,
          isPrivate: () => false,
        },
      ],
      [
        jobWorkflowModesPort,
        {
          workflowModesOf: () => ({ ...currentModes }),
        },
      ],
    ]);
    const tx = {
      sql,
      now: () => now,
      as_of_seq: "1",
      newId: (prefix: string) =>
        `${prefix}_01hzzzzzzzzzzzzzzzzzzzzz${String(seq++).padStart(2, "0")}`,
      port: (key: unknown) => ports.get(key) ?? { push: () => {} },
    } as unknown as Tx;

    const commands = createJobCommands();
    const due = createDueCommands();
    const events = createEventCommands();
    const reads = createJobReads();
    const agent = { actor: `agent:${LOPHN_1}` } as never;
    const user = { actor: "user" } as never;
    const machine = { actor: "machine" } as never;

    // 1) 주기 workflow_start job + event workflow_start job 생성
    const createdScheduled = commands.create.handle(
      tx,
      agent,
      {
        title: "Hourly workflow",
        every: "1h",
        action: {
          kind: "workflow_start",
          workflow: "acme/deploy",
          text: "run deploy",
        },
        missed_policy: "run",
      },
      {} as never,
    );
    assert.ok(createdScheduled.ok);
    const schedId = createdScheduled.value.job.id;

    const createdEvent = commands.create.handle(
      tx,
      agent,
      {
        title: "Event workflow",
        trigger: { source: "notes", event: "saved" },
        action: {
          kind: "workflow_start",
          workflow: "acme/deploy",
          text: "on saved",
        },
      },
      {} as never,
    );
    assert.ok(createdEvent.ok);
    const eventId = createdEvent.value.job.id;

    // 승인 전 pending에는 현재 participant_modes가 보이고 approval_paused_reason은 null이다.
    const pendingBefore = reads.pending.handle(tx as never, user, {});
    assert.ok(pendingBefore.ok);
    assert.equal(pendingBefore.value.jobs.length, 2);
    assert.deepStrictEqual(pendingBefore.value.jobs[0]!.participant_modes, {
      planner: "workspace",
      worker: "ask",
    });
    assert.equal(pendingBefore.value.jobs[0]!.approval_paused_reason, null);

    // 2) 두 job 승인 -> approved_modes_json에 현재 단계 snapshot 저장
    for (const id of [schedId, eventId]) {
      const approved = commands.approve.handle(
        tx,
        user,
        { job: id, choice: "approve" },
        {} as never,
      );
      assert.ok(approved.ok && approved.value.job !== null);
      assert.deepStrictEqual(approved.value.job.participant_modes, {
        planner: "workspace",
        worker: "ask",
      });
      assert.equal(approved.value.job.approval_paused_reason, null);
    }
    const rawRow = db
      .prepare("SELECT approved_modes_json FROM jobs WHERE id = ?")
      .get(schedId) as { approved_modes_json: string };
    assert.deepStrictEqual(JSON.parse(rawRow.approved_modes_json), {
      planner: "workspace",
      worker: "ask",
    });

    // 아직 escalate되지 않았으므로 재승인은 conflict다.
    const dupApprove = commands.approve.handle(
      tx,
      user,
      { job: schedId, choice: "approve" },
      {} as never,
    );
    assert.ok(!dupApprove.ok && dupApprove.error.code === "conflict");

    // 3) 기억된 단계가 full로 올라가면 due.claimDue와 events.fire가 실행을 멈춘다.
    currentModes = { planner: "workspace", worker: "full" };

    // pending과 list에 mode_escalated로 다시 나타난다.
    const pendingEscalated = reads.pending.handle(tx as never, user, {});
    assert.ok(pendingEscalated.ok);
    assert.deepStrictEqual(
      pendingEscalated.value.jobs.map((j) => [
        j.id,
        j.approval_paused_reason,
        j.participant_modes,
      ]),
      [
        [schedId, "mode_escalated", { planner: "workspace", worker: "full" }],
        [eventId, "mode_escalated", { planner: "workspace", worker: "full" }],
      ],
    );

    const listedEscalated = reads.list.handle(tx as never, user, {});
    assert.ok(listedEscalated.ok);
    assert.equal(
      listedEscalated.value.jobs.every(
        (j) => j.approval_paused_reason === "mode_escalated",
      ),
      true,
    );

    now = "2026-11-25T01:00:00.000Z";
    const pausedClaim = due.claimDue.handle(
      tx,
      machine,
      { startup: false },
      {} as never,
    );
    assert.ok(pausedClaim.ok);
    assert.deepStrictEqual(pausedClaim.value.start, []);
    const runsWhilePaused = loadJobRuns(sql, schedId, { limit: 10 });
    assert.ok(runsWhilePaused.ok && runsWhilePaused.value.length === 0);

    const pausedFire = events.fire.handle(
      tx,
      machine,
      {
        publisher: APP,
        event: "saved",
        payload: { id: 1 },
        chain: [],
        session: null,
      },
      {} as never,
    );
    assert.ok(pausedFire.ok);
    assert.deepStrictEqual(pausedFire.value, { fired: 0, skipped: 0 });

    // 4) 사람이 재승인하면 approved_modes_json이 갱신되고 pending에서 사라지며 정상 실행된다.
    for (const id of [schedId, eventId]) {
      const reapproved = commands.approve.handle(
        tx,
        user,
        { job: id, choice: "approve" },
        {} as never,
      );
      assert.ok(reapproved.ok && reapproved.value.job !== null);
      assert.equal(reapproved.value.job.approval_paused_reason, null);
      assert.deepStrictEqual(reapproved.value.job.participant_modes, {
        planner: "workspace",
        worker: "full",
      });
    }

    const pendingAfter = reads.pending.handle(tx as never, user, {});
    assert.ok(pendingAfter.ok);
    assert.deepStrictEqual(pendingAfter.value.jobs, []);

    now = "2026-11-25T02:00:00.000Z";
    const resumedClaim = due.claimDue.handle(
      tx,
      machine,
      { startup: false },
      {} as never,
    );
    assert.ok(resumedClaim.ok);
    assert.deepStrictEqual(
      resumedClaim.value.start.map((t) => t.job.id),
      [schedId],
    );

    const resumedFire = events.fire.handle(
      tx,
      machine,
      {
        publisher: APP,
        event: "saved",
        payload: { id: 2 },
        chain: [],
        session: null,
      },
      {} as never,
    );
    assert.ok(resumedFire.ok);
    assert.deepStrictEqual(resumedFire.value, { fired: 1, skipped: 0 });
  } finally {
    db.close();
  }
});
