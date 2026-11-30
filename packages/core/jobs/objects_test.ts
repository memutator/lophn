import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { ok } from "../../base/mod.ts";
import type { Tx } from "../../protocol/server/mod.ts";
import { createObjectRegistry } from "../object-graph/registry.ts";
import { createObjectGraphTx } from "../object-graph/remove.ts";
import { afterCommit } from "../storage/ledger/mod.ts";
import { createSql } from "../storage/ledger/sqlite.ts";
import { jobsReferencing } from "./commands.ts";
import { JOB_OBJECTS } from "./objects.ts";
import { jobsTestSteps } from "./test-steps.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../object-graph/schema.ts";

// 앱에 묶인 job을 고르는 SQL 조건 넷이 참조 넷으로 나뉘어 있다. 하나가 틀리면 다른 앱의 job을 지우거나 지울 job을 남긴다.
const GONE = "app_01hzzzzzzzzzzzzzzzzzzzzzza";
const KEPT = "app_01hzzzzzzzzzzzzzzzzzzzzzzb";

test("앱을 지우면 그 앱에 묶인 job(만든 workspace, trigger, tool_run, agent_run의 agent workspace)과 그 run 기록만 지워지고 다른 앱의 job과 다른 컴퓨터 trigger의 job은 남는다", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  for (const step of jobsTestSteps) db.exec(step.sql);
  const add = (
    id: string,
    parts: { workspace?: string; trigger?: object; action: object },
  ) => {
    db.prepare(
      `INSERT INTO jobs (id, title, creator_agent, creator_workspace, every, trigger, action,
         missed_policy, enabled, created_at, updated_at)
       VALUES (?, ?, 'lophn_home', ?, ?, ?, ?, 'run', 1, '2026-01-01', '2026-01-01')`,
    ).run(
      id,
      id,
      parts.workspace ?? null,
      parts.trigger === undefined ? "1h" : null,
      parts.trigger === undefined ? null : JSON.stringify(parts.trigger),
      JSON.stringify(parts.action),
    );
    db.prepare(
      `INSERT INTO job_runs (id, job, due_at, missed_count, state, created_at)
       VALUES (?, ?, '2026-01-01', 0, 'done', '2026-01-01')`,
    ).run(`run_${id}`, id);
  };
  const tool = (app: string) => ({ kind: "tool_run", app, tool: "sync" });
  // 지워질 것 넷(조건마다 하나)과 둘에 겹치는 것 하나.
  add("job_creator", { workspace: GONE, action: tool(KEPT) });
  add("job_trigger", {
    trigger: { app: GONE, event: "changed" },
    action: tool(KEPT),
  });
  add("job_tool", { action: tool(GONE) });
  add("job_agent", {
    action: {
      kind: "agent_run",
      agent: "agt_x",
      agent_workspace: { kind: "app", id: GONE },
    },
  });
  add("job_both", { workspace: GONE, action: tool(GONE) });
  // 남을 것: 다른 앱의 것, 다른 컴퓨터의 앱 event로 도는 것, 같은 id의 project workspace에서 도는 agent_run.
  add("job_other", { workspace: KEPT, action: tool(KEPT) });
  add("job_remote", {
    trigger: { app: GONE, event: "changed", source_machine: "mch_x" },
    action: tool(KEPT),
  });
  add("job_project", {
    action: {
      kind: "agent_run",
      agent: "agt_x",
      agent_workspace: { kind: "project", id: GONE },
    },
  });

  const sql = createSql(db, () => true);
  const pushed: unknown[] = [];
  const tx = {
    sql,
    now: () => "2026-11-30T00:00:00.000Z",
    port: (key: unknown) => {
      assert.equal(key, afterCommit);
      return { push: (_topic: string, data: unknown) => pushed.push(data) };
    },
  } as unknown as Tx;
  // 앱 kind는 이 test가 지키지 않는 자리라 가짜 선언 하나로 대신한다.
  const registry = createObjectRegistry([
    JOB_OBJECTS,
    {
      kinds: [
        {
          kind: "app",
          lives: "ledger",
          lifecycle: ["delete"],
          label: (_q, id) => id,
          erase: () => ok(undefined),
        },
      ],
    },
  ]);
  assert.ok(registry.ok);
  const removed = createObjectGraphTx(tx, registry.value).remove({
    kind: "app",
    id: GONE,
  });
  assert.ok(removed.ok);

  const left = (table: string) =>
    db
      .prepare(`SELECT id FROM ${table} ORDER BY id`)
      .all()
      .map((row) => String(row["id"]));
  assert.deepEqual(left("jobs"), ["job_other", "job_project", "job_remote"]);
  assert.deepEqual(left("job_runs"), [
    "run_job_other",
    "run_job_project",
    "run_job_remote",
  ]);
  // 두 조건에 걸리는 job은 한 번만 센다.
  assert.equal(
    removed.value.removed.filter((object) => object.kind === "job").length,
    5,
  );
});

// agent를 지우면 지워지는 job을 두 참조가 고른다. 틀리면 다른 agent의 job을 지우거나 follow-up에 실을 job을 빠뜨린다.
test("agent를 가리키는 job 참조 둘은 그 agent가 만든 job과 그 agent를 부르는 agent_run job만 찾고, jobsReferencing이 그 job들의 제목과 요약을 겹침 없이 돌려준다", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  for (const step of jobsTestSteps) db.exec(step.sql);
  const add = (id: string, creator: string, action: object, every = "1h") =>
    db
      .prepare(
        `INSERT INTO jobs (id, title, creator_agent, every, action, missed_policy, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'run', 1, '2026-01-01', '2026-01-01')`,
      )
      .run(id, `title ${id}`, creator, every, JSON.stringify(action));
  const run = (agent: string) => ({
    kind: "agent_run",
    agent,
    agent_workspace: null,
  });
  // 찾을 것: 만든 것, 부르는 것, 둘에 다 걸리는 것.
  add("job_made", "agt_x", { kind: "tool_run", app: "app_a", tool: "sync" });
  add("job_called", "agt_y", run("agt_x"), "2d");
  add("job_both", "agt_x", run("agt_x"));
  // 못 찾을 것: 다른 agent가 만든 것, 다른 agent를 부르는 것, workflow_start가 agent 칸 값을 우연히 가진 것.
  add("job_other_made", "agt_y", { kind: "tool_run", app: "app_a", tool: "x" });
  add("job_other_called", "agt_y", run("agt_y"));
  add("job_workflow", "agt_y", {
    kind: "workflow_start",
    project: "prj_a",
    workflow: "agt_x",
    agent: "agt_x",
  });

  const sql = createSql(db, () => true);
  const references = JOB_OBJECTS.references!.filter(
    (reference) => reference.to === "agent",
  );
  assert.deepEqual(
    references.map((reference) =>
      reference.find(sql, "agt_x").map((found) => found.id),
    ),
    [
      ["job_both", "job_made"],
      ["job_both", "job_called"],
    ],
  );
  assert.deepEqual(jobsReferencing(sql, { kind: "agent", id: "agt_x" }), [
    {
      id: "job_both",
      title: "title job_both",
      summary: "every 1h -> agent agt_x",
    },
    {
      id: "job_called",
      title: "title job_called",
      summary: "every 2d -> agent agt_x",
    },
    {
      id: "job_made",
      title: "title job_made",
      summary: "every 1h -> tool app_a.sync",
    },
  ]);
});
