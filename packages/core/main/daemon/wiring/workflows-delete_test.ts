import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { err, ok } from "../../../../base/mod.ts";
import type { Tx } from "../../../../protocol/server/mod.ts";
import { FLOW_SDK_REVIEW_OBJECTS } from "../../../follow-ups/objects.ts";
import { createJobCommands } from "../../../jobs/commands.ts";
import { JOB_OBJECTS } from "../../../jobs/objects.ts";
import {
  jobEventPolicyPort,
  jobMachinePort,
  jobTargetsPort,
  jobWorkflowModesPort,
  jobZonePort,
} from "../../../jobs/ports.ts";
import { createJobReads } from "../../../jobs/reads.ts";
import { jobsTestSteps, THIS_MACHINE } from "../../../jobs/test-steps.ts";
import { SESSION_OBJECTS } from "../../../lophn-agent/session/objects.ts";
import { objectGraph, objectGraphRead } from "../../../object-graph/ports.ts";
import { createObjectRegistry } from "../../../object-graph/registry.ts";
import { createObjectGraphTx } from "../../../object-graph/remove.ts";
import { OBJECT_REMOVALS_SCHEMA_STEP } from "../../../object-graph/schema.ts";
import { projectsSchemaSteps, projectsSchemaSteps } from "../../../projects/registry/schema.ts";
import { afterCommit } from "../../../storage/ledger/mod.ts";
import { createSql } from "../../../storage/ledger/sqlite.ts";
import { WORKFLOW_DEFINITIONS_SCHEMA_STEP } from "../../../workflows/definitions.ts";
import { workflowObjects } from "../../../workflows/objects.ts";
import { createWorkflowService } from "../../../workflows/service.ts";
import { createJobStarter } from "./jobs.ts";
import {
  createObjectRemoveCommand,
  OBJECT_GRAPH_CONTEXT,
} from "./object-graph.ts";
import {
  createWorkflowDefinitions,
  createWorkflowDirectory,
  createWorkflowFiles,
  removeWorkflowFromLayouts,
} from "./workflows-files.ts";

const id = (prefix: string, n: number) =>
  `${prefix}_01h${String(n).padStart(23, "0")}`;
const PRJ_A = id("prj", 1);
const PRJ_B = id("prj", 2);
const SES = id("ses", 1);
const JBR_A = id("jbr", 1);
const JBR_B = id("jbr", 2);
const logger = {
  log: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  flush: () => Promise.resolve(),
};

// 입력(workflows/delete, workflows/rename)에서 그래프와 job 읽기·시작까지 이어 본다: 지우기는 그 workflow를 가리키는 것만 지우고,
// 이름 바꿈은 폴더만 바꾸는데도 job이 바뀐 폴더로 시작하고 바뀐 이름으로 읽힌다.
test("workflow를 지우면 그 workflow의 job·run·SDK 검토 기록만 지워지고 다른 project의 같은 이름과 instance·session은 남으며, 이름을 바꾼 workflow의 job은 바뀐 폴더로 시작된다", async () => {
  const root = await mkdtemp(join(tmpdir(), "workflow-delete-"));
  // 정의 id를 쓰는 길(`createWorkflowDefinitions`)이 ledger 파일을 따로 열어서 파일 DB다.
  const ledgerPath = join(root, "lophn.db");
  const db = new DatabaseSync(ledgerPath);
  db.exec(OBJECT_REMOVALS_SCHEMA_STEP.sql);
  try {
    db.exec(WORKFLOW_DEFINITIONS_SCHEMA_STEP.sql);
    for (const step of projectsSchemaSteps) db.exec(step.sql);
    const addProject = db.prepare(
      "INSERT INTO projects (id, name, title, purpose, revision, status) VALUES (?, ?, ?, '', '1', 'active')",
    );
    addProject.run(PRJ_A, "project-1", "Project 1");
    addProject.run(PRJ_B, "project-2", "Project 2");
    let n = 0;
    const definitions = createWorkflowDefinitions(ledgerPath, {
      newId: (prefix) => id(prefix, (n += 1) + 100),
    });
    const files = createWorkflowFiles(root, definitions);
    for (const [project, name] of [
      [PRJ_A, "shared"],
      [PRJ_A, "other"],
      [PRJ_B, "shared"],
    ] as const) {
      const folder = join(root, "projects", project, "workflows", name);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "workflow.yaml"), "participants: {}\n");
    }
    for (const project of [PRJ_A, PRJ_B]) await files.list(project as never);
    const directory = createWorkflowDirectory(
      createSql(db, () => true),
      root,
    );
    const sharedA = directory.idOf(PRJ_A, "shared")!;
    const otherA = directory.idOf(PRJ_A, "other")!;
    const sharedB = directory.idOf(PRJ_B, "shared")!;

    for (const step of jobsTestSteps) db.exec(step.sql);
    db.exec(`
      CREATE TABLE flow_sdk_reviews (id TEXT, project TEXT, workflow TEXT, workflow_id TEXT);
      CREATE TABLE workflow_instances (id TEXT, workflow_id TEXT);
      CREATE TABLE sessions (id TEXT, title TEXT, workflow_origin TEXT);
      INSERT INTO flow_sdk_reviews VALUES ('sdr_a', '${PRJ_A}', 'shared', '${sharedA}'), ('sdr_b', '${PRJ_B}', 'shared', '${sharedB}');
      INSERT INTO workflow_instances VALUES ('wfi_a', '${sharedA}');
      INSERT INTO sessions VALUES ('ses_a', 'step', '{"instance":"wfi_a"}');
    `);
    const sql = createSql(db, () => true);
    const pushed: unknown[] = [];
    const names = new Map([
      ["alpha", PRJ_A],
      ["beta", PRJ_B],
    ]);
    const targets = {
      creatorOf: () => ({ agent: "lophn_home", workspace: null }),
      resolveProject: (ref: string) => ok(names.get(ref)!),
      resolveWorkflow: (project: string, name: string) => {
        const found = directory.idOf(project, name);
        return found === null
          ? err({ code: "not_found" as const, message: "workflow not found" })
          : ok(found);
      },
      workflowName: (workflow: string) =>
        directory.where(workflow)?.name ?? null,
    };
    const ports = new Map<unknown, unknown>([
      [jobTargetsPort, targets],
      [jobZonePort, { zone: () => "UTC" }],
      [jobMachinePort, { id: () => ok(THIS_MACHINE) }],
      [objectGraphRead, { state: () => "active" }],
      [jobWorkflowModesPort, { workflowModesOf: () => ({}) }],
      [jobEventPolicyPort, { declares: () => true }],
      [afterCommit, { push: (...args: unknown[]) => pushed.push(args) }],
    ]);
    let seq = 0;
    const tx = {
      sql,
      now: () => "2026-11-30T00:00:00.000Z",
      newId: (prefix: string) =>
        `${prefix}_01hzzzzzzzzzzzzzzzzzzzzzz${String.fromCharCode(97 + seq++)}`,
      port: (key: unknown) => ports.get(key),
    } as unknown as Tx;

    const commands = createJobCommands();
    const create = (workflow: string) => {
      const created = commands.create.handle(
        tx,
        { actor: `agent:${SES}` } as never,
        {
          title: workflow,
          every: "1h",
          action: { kind: "workflow_start", workflow, text: "go" },
          missed_policy: "run",
        },
        {} as never,
      );
      assert.ok(created.ok);
      return created.value.job.id;
    };
    const jobSharedA = create("alpha/shared");
    const jobOtherA = create("alpha/other");
    const jobSharedB = create("beta/shared");
    db.exec(
      `INSERT INTO job_runs (id, job, due_at, missed_count, state, created_at) VALUES ('${JBR_A}', '${jobSharedA}', '2026-11-30T00:00:00.000Z', 0, 'done', '2026-11-30T00:00:00.000Z'), ('${JBR_B}', '${jobSharedB}', '2026-11-30T00:00:00.000Z', 0, 'done', '2026-11-30T00:00:00.000Z')`,
    );

    const registry = createObjectRegistry([
      SESSION_OBJECTS,
      JOB_OBJECTS,
      workflowObjects({
        directory: () => directory,
        accounts: { provider: () => null, harness: () => null },
      }),
      FLOW_SDK_REVIEW_OBJECTS,
    ]);
    assert.ok(registry.ok);
    const removeCommand = createObjectRemoveCommand(registry.value);
    const service = createWorkflowService({
      files,
      projects: {
        resolve: (ref) =>
          Promise.resolve(ok({ id: ref as never, name: String(ref) })),
        nameOf: () => Promise.resolve(ok("demo")),
      },
      turns: {} as never,
      store: { running: () => Promise.resolve(ok([])) } as never,
      flows: {} as never,
      remote: {} as never,
      // 실제 `objects.remove` handler를 지난다: 그래프를 직접 부르면 handler가 workflow kind를 거절하는 것을 놓친다.
      objects: {
        remove: (ref) =>
          Promise.resolve(
            removeCommand.handle(
              {
                ...tx,
                port: (key: never) =>
                  key === (objectGraph as unknown)
                    ? createObjectGraphTx(tx, registry.value)
                    : tx.port(key),
              } as unknown as Tx,
              OBJECT_GRAPH_CONTEXT as never,
              ref,
              {} as never,
            ),
          ),
      },
      ids: { newId: (prefix: string) => id(prefix, 999) } as never,
      logger,
    });

    const rows = (table: string) =>
      db
        .prepare(`SELECT id FROM ${table} ORDER BY id`)
        .all()
        .map((row) => row["id"]);

    // 창 배치: 정의 desk와 그 정의가 시작한 instance desk(`workflow_id`)는 같이 걷히고, 이름만 같은 다른 project의 workflow와 다른 정의의 것은 남는다.
    const desk = (workflow: string, extra: object = {}) => ({
      label: workflow,
      workflow,
      tabs: [],
      selected_tab: null,
      groups: [],
      floats: [],
      detached: [],
      ...extra,
    });
    await mkdir(join(root, "shell", "workspaces"), { recursive: true });
    const layoutOf = (project: string) =>
      join(root, "shell", "workspaces", `${project}.json`);
    await writeFile(
      layoutOf(PRJ_A),
      JSON.stringify({
        active_desk: "_default",
        desks: {
          _default: desk("Main", { workflow: undefined }),
          [sharedA]: desk(sharedA),
          [id("wfi", 1)]: desk("shared", {
            workflow_instance: id("wfi", 1),
            workflow_id: sharedA,
          }),
          [id("wfi", 2)]: desk("other", {
            workflow_instance: id("wfi", 2),
            workflow_id: otherA,
          }),
        },
      }),
    );
    const layoutB = JSON.stringify({
      active_desk: "_default",
      desks: {
        _default: desk("Main", { workflow: undefined }),
        [sharedB]: desk(sharedB),
        [id("wfi", 3)]: desk("shared", {
          workflow_instance: id("wfi", 3),
          workflow_id: sharedB,
        }),
      },
    });
    await writeFile(layoutOf(PRJ_B), layoutB);

    const deleted = await service.remove(
      { project: PRJ_A as never, name: "shared" },
      null,
    );
    assert.ok(deleted.ok);
    assert.equal(deleted.value.erased_jobs, 1);
    assert.deepEqual(rows("jobs"), [jobOtherA, jobSharedB].sort());
    assert.deepEqual(rows("job_runs"), [JBR_B]);
    assert.deepEqual(rows("flow_sdk_reviews"), ["sdr_b"]);
    assert.deepEqual(rows("workflow_instances"), ["wfi_a"]);
    assert.deepEqual(rows("sessions"), ["ses_a"]);
    assert.equal(directory.idOf(PRJ_A, "shared"), null);
    assert.equal(directory.where(sharedA), null);
    assert.equal(directory.idOf(PRJ_B, "shared"), sharedB);

    // 지운 뒤(행도 폴더도 없다) 창 배치를 걷는다: 폴더나 이름이 없어도 id로 걷는다.
    assert.ok((await removeWorkflowFromLayouts(root, sharedA)).ok);
    assert.deepEqual(
      Object.keys(JSON.parse(await readFile(layoutOf(PRJ_A), "utf8")).desks),
      ["_default", id("wfi", 2)],
    );
    assert.equal(await readFile(layoutOf(PRJ_B), "utf8"), layoutB);

    const refused = async (
      result: Promise<{ ok: boolean; error?: { code: string } }>,
    ) => (await result).error?.code;
    assert.equal(
      await refused(
        service.remove({ project: PRJ_A as never, name: "ghost" }, null),
      ),
      "not_found",
    );
    assert.equal(
      await refused(
        service.rename(
          { project: PRJ_A as never, from: "ghost", to: "x" },
          null,
        ),
      ),
      "not_found",
    );
    assert.equal(
      await refused(
        service.rename(
          { project: PRJ_A as never, from: "other", to: "other" },
          null,
        ),
      ),
      "conflict",
    );

    // 이름을 바꾸면 폴더와 id 표의 이름만 바뀐다(id는 그대로). job은 id로 가리키므로 바뀐 이름으로 읽히고 바뀐 폴더로 시작한다.
    const renamed = await service.rename(
      { project: PRJ_A as never, from: "other", to: "renamed" },
      null,
    );
    assert.ok(renamed.ok);
    assert.equal(directory.idOf(PRJ_A, "renamed"), otherA);
    assert.equal(directory.idOf(PRJ_A, "other"), null);
    const listed = createJobReads().list.handle(
      { ...tx, as_of_seq: "1" } as never,
      { actor: "user" } as never,
      {},
    );
    assert.ok(listed.ok, JSON.stringify(listed));
    const shown = listed.value.jobs.find((job) => job.id === jobOtherA)!;
    assert.equal(
      shown.action.kind === "workflow_start" && shown.action.workflow,
      "renamed",
    );

    const started: string[] = [];
    const starter = createJobStarter({
      workflowService: {
        start: (input: { workflow: string }) => {
          started.push(input.workflow);
          return Promise.resolve(ok({ instance: { id: "wfi_new" } } as never));
        },
      },
      runService: {} as never,
      instanceState: () => Promise.reject(new Error("unused")),
      isClosing: () => false,
      workflowName: (workflow) => targets.workflowName(workflow),
    });
    const job = listed.value.jobs.find((one) => one.id === jobOtherA)!;
    await starter.start(job, { id: "jbr_x", event: null } as never);
    assert.deepEqual(started, [`${PRJ_A}/renamed`]);
  } finally {
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
