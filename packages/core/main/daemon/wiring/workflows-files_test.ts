import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  createIdSource,
  manualClock,
  seededRandom,
} from "../../../../base/mod.ts";
import { projectsSchemaSteps, projectsSchemaSteps } from "../../../projects/registry/schema.ts";
import { WORKFLOW_DEFINITIONS_SCHEMA_STEP } from "../../../workflows/definitions.ts";
import {
  createWorkflowDefinitions,
  createWorkflowFiles,
  workflowDefinitionIdsStep,
  workflowLayoutIdsStep,
  workflowLedgerIdsStep,
} from "./workflows-files.ts";

const id = (prefix: string, n: number) =>
  `${prefix}_01h${String(n).padStart(23, "0")}`;
const PRJ_A = id("prj", 1);
const PRJ_B = id("prj", 2);

// 옛 data root: 정의 폴더(두 project에 같은 이름 하나, 앞에 주석·`%YAML` 지시자가 있는 yaml, symlink인 yaml, yaml이 없는 폴더,
// 앞 판이 적은 `id:` 줄), 이름으로 가리키던 ledger 행과 창 배치.
test("data step 셋은 정의 폴더마다 ledger에 id를 한 번 주고 workflow.yaml은 건드리지 않으며 이름으로 가리키던 것을 그 id로 옮기고 두 번 돌려도 같다", async () => {
  const root = await mkdtemp(join(tmpdir(), "workflow-ids-"));
  try {
    const yamls: Record<string, string> = {
      [`${PRJ_A}/deploy`]: "# deploy\nparticipants: {}\n",
      [`${PRJ_A}/shared`]: "%YAML 1.2\n---\nparticipants: {}\n",
      [`${PRJ_B}/shared`]: `id: ${id("wfl", 77)}\nparticipants: {}\n`,
      [`${PRJ_B}/broken`]: "participants: [\n",
    };
    const folderOf = (key: string) =>
      join(
        root,
        "projects",
        ...key
          .split("/")
          .flatMap((part, at) => (at === 0 ? [part, "workflows"] : [part])),
      );
    for (const [key, text] of Object.entries(yamls)) {
      await mkdir(folderOf(key), { recursive: true });
      await writeFile(join(folderOf(key), "workflow.yaml"), text);
    }
    // symlink인 workflow.yaml과 workflow.yaml이 없는 폴더도 정의 폴더다.
    await mkdir(join(root, "elsewhere"), { recursive: true });
    await writeFile(join(root, "elsewhere", "real.yaml"), "# linked\n");
    await mkdir(folderOf(`${PRJ_A}/linked`), { recursive: true });
    await symlink(
      join(root, "elsewhere", "real.yaml"),
      join(folderOf(`${PRJ_A}/linked`), "workflow.yaml"),
    );
    await mkdir(folderOf(`${PRJ_A}/bare`), { recursive: true });
    const names = [
      `${PRJ_A}/deploy`,
      `${PRJ_A}/shared`,
      `${PRJ_B}/shared`,
      `${PRJ_B}/broken`,
      `${PRJ_A}/linked`,
      `${PRJ_A}/bare`,
    ];

    const db = new DatabaseSync(join(root, "lophn.db"));
    db.exec(WORKFLOW_DEFINITIONS_SCHEMA_STEP.sql);
    for (const step of projectsSchemaSteps) db.exec(step.sql);
    const addProject = db.prepare(
      "INSERT INTO projects (id, name, title, purpose, revision, status) VALUES (?, ?, ?, '', '1', 'active')",
    );
    addProject.run(PRJ_A, "project-1", "Project 1");
    addProject.run(PRJ_B, "project-2", "Project 2");
    db.exec(`
      CREATE TABLE workflow_instances (id TEXT, project TEXT, workflow TEXT, one_off INTEGER NOT NULL DEFAULT 0, workflow_id TEXT);
      CREATE TABLE flow_sdk_reviews (id TEXT, project TEXT, workflow TEXT, workflow_id TEXT);
      CREATE TABLE jobs (id TEXT, action TEXT);
      INSERT INTO workflow_instances (id, project, workflow, one_off) VALUES
        ('${id("wfi", 1)}', '${PRJ_A}', 'deploy', 0), ('${id("wfi", 2)}', '${PRJ_B}', 'shared', 0),
        ('${id("wfi", 3)}', '${PRJ_A}', 'deploy', 1), ('${id("wfi", 4)}', '${PRJ_A}', 'gone', 0);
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
        [id("wfi", 1)]: {
          label: "run",
          workflow: "deploy",
          workflow_instance: id("wfi", 1),
          tabs: [
            {
              kind: "workflow",
              key: `workflow-instance:${id("wfi", 1)}`,
              workflow: "deploy",
              instance: id("wfi", 1),
            },
          ],
          selected_tab: `workflow-instance:${id("wfi", 1)}`,
        },
        [id("wfi", 4)]: {
          label: "old run",
          workflow: "gone",
          workflow_instance: id("wfi", 4),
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
    const layoutFile = join(root, "shell", "workspaces", `${PRJ_A}.json`);
    const snapshot = async () => {
      const read = new DatabaseSync(join(root, "lophn.db"), { readOnly: true });
      const dump = (sql: string) => read.prepare(sql).all();
      const state = [
        dump("SELECT * FROM workflow_definitions ORDER BY id"),
        dump("SELECT * FROM workflow_instances ORDER BY id"),
        dump("SELECT * FROM flow_sdk_reviews ORDER BY id"),
        dump("SELECT * FROM jobs ORDER BY id"),
      ];
      read.close();
      return JSON.stringify([
        state,
        await readFile(layoutFile, "utf8"),
        ...(await Promise.all(
          names
            .filter((key) => !key.endsWith("/bare"))
            .map((key) =>
              readFile(join(folderOf(key), "workflow.yaml"), "utf8"),
            ),
        )),
        await readlink(join(folderOf(`${PRJ_A}/linked`), "workflow.yaml")),
      ]);
    };
    const yamlsBefore = await Promise.all(
      names
        .filter((key) => !key.endsWith("/bare"))
        .map((key) => readFile(join(folderOf(key), "workflow.yaml"), "utf8")),
    );

    for (const step of steps) assert.ok((await step.run(root, deps)).ok);

    // workflow.yaml은 바이트 그대로다(앞 판이 적은 `id:` 줄도 그대로 두고 읽지 않는다).
    const yamlsAfter = await Promise.all(
      names
        .filter((key) => !key.endsWith("/bare"))
        .map((key) => readFile(join(folderOf(key), "workflow.yaml"), "utf8")),
    );
    assert.deepEqual(yamlsAfter, yamlsBefore);

    const read = new DatabaseSync(join(root, "lophn.db"), { readOnly: true });
    const idOf = (project: string, name: string) =>
      read
        .prepare(
          "SELECT id FROM workflow_definitions WHERE project = ? AND name = ?",
        )
        .get(project, name)?.["id"] as string | undefined;
    const given = names.map((key) => {
      const [project, name] = key.split("/") as [string, string];
      return idOf(project, name);
    });
    assert.ok(given.every((one) => typeof one === "string"));
    assert.equal(new Set(given).size, names.length);
    assert.notEqual(idOf(PRJ_B, "shared"), id("wfl", 77));
    const deploy = idOf(PRJ_A, "deploy")!;
    const sharedA = idOf(PRJ_A, "shared");
    const sharedB = idOf(PRJ_B, "shared");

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

    const after = JSON.parse(await readFile(layoutFile, "utf8"));
    assert.equal(after.active_desk, deploy);
    assert.deepEqual(Object.keys(after.desks), [
      "_default",
      deploy,
      id("wfi", 1),
      id("wfi", 4),
    ]);
    assert.equal(after.desks[deploy].workflow, deploy);
    assert.deepEqual(
      after.desks[deploy].tabs.map((tab: { key: string }) => tab.key),
      [
        `workflow:${deploy}`,
        `artifact-workflow:${PRJ_A}:${deploy}:static`,
        "workflow:gone",
      ],
    );
    // instance desk와 탭은 시작한 때의 이름을 두고 그 instance가 시작한 정의의 id를 더한다. 맞는 정의가 없으면 그대로다.
    assert.equal(after.desks[id("wfi", 1)].workflow, "deploy");
    assert.equal(after.desks[id("wfi", 1)].workflow_id, deploy);
    assert.equal(after.desks[id("wfi", 1)].tabs[0].workflow, "deploy");
    assert.equal(after.desks[id("wfi", 1)].tabs[0].workflow_id, deploy);
    assert.equal(after.desks[id("wfi", 4)].workflow_id, undefined);

    const first = await snapshot();
    for (const step of steps) assert.ok((await step.run(root, deps)).ok);
    assert.equal(await snapshot(), first);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// 폴더를 복사하면 새 id, 이름을 바꾸면 같은 id, yaml을 다시 써도 같은 id다. 읽을 수 없는 정의도 폴더가 있으면 id를 받는다.
test("workflow 목록은 처음 본 폴더마다 id를 한 번 주고 복사한 폴더는 새 id를, lophn이 이름을 바꾼 폴더는 같은 id를 가진다", async () => {
  const root = await mkdtemp(join(tmpdir(), "workflow-ids-"));
  try {
    const db = new DatabaseSync(join(root, "lophn.db"));
    db.exec(WORKFLOW_DEFINITIONS_SCHEMA_STEP.sql);
    for (const step of projectsSchemaSteps) db.exec(step.sql);
    db.prepare(
      "INSERT INTO projects (id, name, title, purpose, revision, status) VALUES (?, 'project', 'Project', '', '1', 'active')",
    ).run(PRJ_A);
    db.close();
    let n = 0;
    const definitions = createWorkflowDefinitions(join(root, "lophn.db"), {
      newId: (prefix) => id(prefix, (n += 1)),
    });
    const files = createWorkflowFiles(root, definitions);
    const folder = (name: string) =>
      join(root, "projects", PRJ_A, "workflows", name);
    await mkdir(folder("deploy"), { recursive: true });
    await writeFile(
      join(folder("deploy"), "workflow.yaml"),
      "participants: {}\n",
    );
    await mkdir(folder("broken"), { recursive: true });
    await writeFile(join(folder("broken"), "workflow.yaml"), "a: [\n");

    const idsOf = async () => {
      const listed = await files.list(PRJ_A as never);
      assert.ok(listed.ok);
      return Object.fromEntries(listed.value.map((one) => [one.name, one.id]));
    };
    const first = await idsOf();
    assert.ok(first["deploy"] !== undefined && first["broken"] !== undefined);
    assert.deepEqual(await idsOf(), first);

    // 폴더를 복사하면 원본의 id를 가져가지 않는다. yaml에 id 줄이 있어도 읽지 않는다.
    await mkdir(folder("copy"), { recursive: true });
    await writeFile(
      join(folder("copy"), "workflow.yaml"),
      `id: ${first["deploy"]}\nparticipants: {}\n`,
    );
    const copied = await idsOf();
    assert.notEqual(copied["copy"], first["deploy"]);
    assert.equal(copied["deploy"], first["deploy"]);

    // yaml을 다시 써도 id는 그대로다.
    await writeFile(join(folder("deploy"), "workflow.yaml"), "agent: lophn\n");
    assert.equal((await idsOf())["deploy"], first["deploy"]);

    // lophn이 이름을 바꾸면 id가 따라간다. 같은 이름의 새 폴더는 새 id다.
    const renamed = await files.rename!(PRJ_A as never, "deploy", "ship");
    assert.ok(renamed.ok);
    await mkdir(folder("deploy"), { recursive: true });
    await writeFile(
      join(folder("deploy"), "workflow.yaml"),
      "participants: {}\n",
    );
    const later = await idsOf();
    assert.equal(later["ship"], first["deploy"]);
    assert.notEqual(later["deploy"], first["deploy"]);
    assert.deepEqual(definitions.where(first["deploy"]!), {
      project: PRJ_A,
      name: "ship",
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
