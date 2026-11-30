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
import { WORKFLOW_DEFINITIONS_SCHEMA_STEP } from "../../../workflows/definitions.ts";
import { workflowModesByIdStep } from "./workflow-modes-step.ts";

const PRJ = "prj_01hzzzzzzzzzzzzzzzzzzzzzza";
const PRJ_GONE = "prj_01hzzzzzzzzzzzzzzzzzzzzzzb";
const WFL = "wfl_01hzzzzzzzzzzzzzzzzzzzzzza";
const deps = {
  ids: createIdSource({ clock: manualClock(0), random: seededRandom(1) }),
};

// 사람이 쌓은 기억된 권한 단계다. key를 옮기다 값을 잃거나 없는 project의 줄을 추측으로 지우면 사람의 설정이 사라진다.
test("data step 뒤 workflow mode의 key는 workflow id가 되고 값은 그대로이며 정의가 없는 key만 빠지고 다시 돌려도 같다", async () => {
  const root = await mkdtemp(join(tmpdir(), "workflow-modes-"));
  try {
    const db = new DatabaseSync(join(root, "lophn.db"));
    db.exec(WORKFLOW_DEFINITIONS_SCHEMA_STEP.sql);
    db.prepare(
      "INSERT INTO workflow_definitions (id, project, name) VALUES (?, ?, ?)",
    ).run(WFL, PRJ, "deploy");
    db.close();
    // project 폴더는 있고 `deploy`만 정의가 있다. `gone`은 정의가 없다(이미 지운 workflow).
    await mkdir(join(root, "projects", PRJ, "workflows", "deploy"), {
      recursive: true,
    });
    const modes = { planner: "full", reviewer: "read_only" };
    const path = join(root, "settings.json");
    await writeFile(
      path,
      JSON.stringify({
        "shell.theme": "dark",
        "approvals.workflow_modes": {
          [`${PRJ}/deploy`]: modes,
          [`${PRJ}/gone`]: { planner: "ask" },
          // project가 이 컴퓨터에 없다: 추측으로 지우지 않는다.
          [`${PRJ_GONE}/deploy`]: { planner: "ask" },
        },
      }),
    );

    for (let round = 0; round < 2; round += 1) {
      assert.ok((await workflowModesByIdStep.run(root, deps)).ok);
      const settings = JSON.parse(await readFile(path, "utf8"));
      assert.equal(settings["shell.theme"], "dark");
      assert.deepEqual(settings["approvals.workflow_modes"], {
        [WFL]: modes,
        [`${PRJ_GONE}/deploy`]: { planner: "ask" },
      });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
