import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  createIdSource,
  manualClock,
  seededRandom,
} from "../../../../base/mod.ts";
import {
  slotsNeedingId,
  withWorkflowId,
  workflowDefinitionIdsStep,
  workflowIdOf,
  workflowLayoutIdsStep,
  workflowLedgerIdsStep,
} from "./workflows-files.ts";

const id = (prefix: string, n: number) =>
  `${prefix}_01h${String(n).padStart(23, "0")}`;
const PRJ_A = id("prj", 1);
const PRJ_B = id("prj", 2);

test("id 없는 workflow.yaml은 id를 받고 주석과 다른 칸은 그대로이며, 같은 id를 가진 두 폴더 가운데 늦은 쪽만 새 id를 받는다", () => {
  const text =
    "# deploy\nparticipants:\n  a: { agent: lophn } # me\nsteps: {}\n";
  const given = withWorkflowId(text, id("wfl", 7));
  assert.equal(given, `id: ${id("wfl", 7)}\n${text}`);
  assert.equal(workflowIdOf(given), id("wfl", 7));
  // 이미 id가 있으면 그 칸만 바뀐다.
  assert.equal(
    withWorkflowId(given!, id("wfl", 8)),
    `id: ${id("wfl", 8)}\n${text}`,
  );

  assert.deepEqual(
    slotsNeedingId([
      { key: "a/x", id: id("wfl", 1), mtimeMs: 200 },
      { key: "b/x", id: id("wfl", 1), mtimeMs: 100 },
      { key: "a/y", id: id("wfl", 2), mtimeMs: 300 },
      { key: "a/z", id: null, mtimeMs: 1 },
    ]),
    ["a/x", "a/z"],
  );
});

// 옛 data root: id 없는 정의 셋(두 project에 같은 이름 하나), 이름으로 가리키던 ledger 행과 창 배치.
test("data step 셋은 정의마다 다른 id를 주고 이름으로 가리키던 것을 그 id로 옮기며 두 번 돌려도 같다", async () => {
  const root = await mkdtemp(join(tmpdir(), "workflow-ids-"));
  try {
    const define = async (project: string, name: string, extra = "") => {
      const folder = join(root, "projects", project, "workflows", name);
      await mkdir(folder, { recursive: true });
      await writeFile(
        join(folder, "workflow.yaml"),
        `# ${name}\nparticipants: {}\n${extra}`,
      );
      return folder;
    };
    await define(PRJ_A, "deploy");
    await define(PRJ_A, "shared");
    await define(PRJ_B, "shared");

    const db = new DatabaseSync(join(root, "lophn.db"));
    db.exec(`
      CREATE TABLE workflow_instances (id TEXT, project TEXT, workflow TEXT, one_off INTEGER NOT NULL DEFAULT 0, workflow_id TEXT);
      CREATE TABLE flow_sdk_reviews (id TEXT, project TEXT, workflow TEXT, workflow_id TEXT);
      CREATE TABLE jobs (id TEXT, action TEXT);
      INSERT INTO workflow_instances (id, project, workflow, one_off) VALUES
        ('wfi_1', '${PRJ_A}', 'deploy', 0), ('wfi_2', '${PRJ_B}', 'shared', 0),
        ('wfi_3', '${PRJ_A}', 'deploy', 1), ('wfi_4', '${PRJ_A}', 'gone', 0);
      INSERT INTO flow_sdk_reviews (id, project, workflow) VALUES ('sdr_1', '${PRJ_A}', 'shared');
      INSERT INTO jobs (id, action) VALUES
        ('job_1', '{"kind":"workflow_start","project":"${PRJ_B}","workflow":"shared","text":"go"}'),
        ('job_2', '{"kind":"workflow_start","project":"${PRJ_A}","workflow":"gone","text":"go"}');
    `);
    db.close();

    const layout = {
      active_desk: "deploy",
      desks: {
        _default: { label: "Main", tabs: [], selected_tab: null },
        deploy: {
          label: "deploy",
          workflow: "deploy",
          tabs: [
            { kind: "workflow", key: "workflow:deploy", workflow: "deploy" },
            {
              kind: "artifact",
              key: `artifact-workflow:${PRJ_A}:deploy:static`,
              project: PRJ_A,
              workflow: "deploy",
              view: "static",
            },
            { kind: "workflow", key: "workflow:gone", workflow: "gone" },
          ],
          selected_tab: "workflow:deploy",
        },
        wfi_run: {
          label: "run",
          workflow: "deploy",
          workflow_instance: id("wfi", 9),
          tabs: [],
          selected_tab: null,
        },
      },
    };
    await mkdir(join(root, "shell", "workspaces"), { recursive: true });
    await writeFile(
      join(root, "shell", "workspaces", `${PRJ_A}.json`),
      JSON.stringify(layout),
    );

    const deps = {
      ids: createIdSource({ clock: manualClock(0), random: seededRandom(1) }),
    };
    const steps = [
      workflowDefinitionIdsStep,
      workflowLedgerIdsStep,
      workflowLayoutIdsStep,
    ];
    for (const step of steps) assert.ok((await step.run(root, deps)).ok);

    const idOf = async (project: string, name: string) =>
      workflowIdOf(
        await readFile(
          join(root, "projects", project, "workflows", name, "workflow.yaml"),
          "utf8",
        ),
      );
    const deploy = await idOf(PRJ_A, "deploy");
    const sharedA = await idOf(PRJ_A, "shared");
    const sharedB = await idOf(PRJ_B, "shared");
    assert.equal(new Set([deploy, sharedA, sharedB]).size, 3);
    assert.ok(deploy !== null && sharedA !== null && sharedB !== null);
    assert.equal(
      await readFile(
        join(root, "projects", PRJ_A, "workflows", "deploy", "workflow.yaml"),
        "utf8",
      ),
      `id: ${deploy}\n# deploy\nparticipants: {}\n`,
    );

    const read = new DatabaseSync(join(root, "lophn.db"), { readOnly: true });
    const column = (sql: string) =>
      read
        .prepare(sql)
        .all()
        .map((row) => row["v"]);
    assert.deepEqual(
      column("SELECT workflow_id AS v FROM workflow_instances ORDER BY id"),
      [deploy, sharedB, null, null],
    );
    assert.deepEqual(column("SELECT workflow_id AS v FROM flow_sdk_reviews"), [
      sharedA,
    ]);
    assert.deepEqual(
      column("SELECT action ->> '$.workflow_id' AS v FROM jobs ORDER BY id"),
      [sharedB, null],
    );
    read.close();

    const after = JSON.parse(
      await readFile(
        join(root, "shell", "workspaces", `${PRJ_A}.json`),
        "utf8",
      ),
    );
    assert.equal(after.active_desk, deploy);
    assert.deepEqual(Object.keys(after.desks), ["_default", deploy, "wfi_run"]);
    assert.equal(after.desks[deploy].workflow, deploy);
    assert.deepEqual(
      after.desks[deploy].tabs.map((tab: { key: string }) => tab.key),
      [
        `workflow:${deploy}`,
        `artifact-workflow:${PRJ_A}:${deploy}:static`,
        "workflow:gone",
      ],
    );
    assert.equal(after.desks[deploy].selected_tab, `workflow:${deploy}`);
    assert.equal(after.desks.wfi_run.workflow, "deploy");

    const snapshot = async () => [
      await readFile(join(root, "lophn.db")),
      await readFile(join(root, "shell", "workspaces", `${PRJ_A}.json`)),
      ...(await Promise.all(
        [
          [PRJ_A, "deploy"],
          [PRJ_A, "shared"],
          [PRJ_B, "shared"],
        ].map(([project, name]) =>
          readFile(
            join(
              root,
              "projects",
              project!,
              "workflows",
              name!,
              "workflow.yaml",
            ),
          ),
        ),
      )),
    ];
    const first = await snapshot();
    for (const step of steps) assert.ok((await step.run(root, deps)).ok);
    assert.deepEqual(await snapshot(), first);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
