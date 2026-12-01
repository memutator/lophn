import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createIdSource,
  manualClock,
  seededRandom,
} from "../../../../base/mod.ts";
import { dropRetiredModelAttemptsSettingStep } from "./model-attempts-drop.ts";

const stepDeps = {
  ids: createIdSource({ clock: manualClock(0), random: seededRandom(1) }),
};

const RETIRED_KEY = "lophn-agent.run.model_attempts";

async function withRoot(run: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "lophn-drop-model-attempts-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("settings.json에서 걷어낸 model_attempts key만 지우고 다른 설정과 file mode를 보존하며 다시 돌아도 같다", async () => {
  await withRoot(async (root) => {
    const path = join(root, "settings.json");
    await writeFile(
      path,
      JSON.stringify({
        "shell.theme": "dark",
        [RETIRED_KEY]: 150,
        "lophn-agent.team": { max_members: 4, max_depth: 2 },
      }),
      { mode: 0o600 },
    );

    assert.equal(
      (await dropRetiredModelAttemptsSettingStep.run(root, stepDeps)).ok,
      true,
    );
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), {
      "shell.theme": "dark",
      "lophn-agent.team": { max_members: 4, max_depth: 2 },
    });
    assert.equal((await stat(path)).mode & 0o777, 0o600);

    const before = await readFile(path, "utf8");
    assert.equal(
      (await dropRetiredModelAttemptsSettingStep.run(root, stepDeps)).ok,
      true,
    );
    assert.equal(await readFile(path, "utf8"), before);
  });
});

test("settings.json이 없거나 깨진 JSON이거나 해당 key가 없으면 그대로 통과한다", async () => {
  await withRoot(async (root) => {
    assert.equal(
      (await dropRetiredModelAttemptsSettingStep.run(root, stepDeps)).ok,
      true,
    );

    const path = join(root, "settings.json");
    await writeFile(path, "{broken", "utf8");
    assert.equal(
      (await dropRetiredModelAttemptsSettingStep.run(root, stepDeps)).ok,
      true,
    );
    assert.equal(await readFile(path, "utf8"), "{broken");

    const plain = JSON.stringify({ "shell.theme": "light" });
    await writeFile(path, plain, "utf8");
    assert.equal(
      (await dropRetiredModelAttemptsSettingStep.run(root, stepDeps)).ok,
      true,
    );
    assert.equal(await readFile(path, "utf8"), plain);
  });
});
