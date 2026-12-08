import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { projectsSchemaSteps } from "../../../projects/registry/schema.ts";
import { WORKFLOW_DEFINITIONS_SCHEMA_STEP } from "../../../workflows/definitions.ts";
import {
  createWorkflowDefinitions,
  createWorkflowFiles,
} from "./workflows-files.ts";

const id = (prefix: string, n: number) =>
  `${prefix}_01h${String(n).padStart(23, "0")}`;
const PRJ_A = id("prj", 1);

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
