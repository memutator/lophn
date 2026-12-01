import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import {
  createIdSource,
  manualClock,
  seededRandom,
} from "../../../base/mod.ts";
import { agentToolsNoAskMemoryStep } from "./tools-no-ask-memory-step.ts";

// 옛 custom은 `agent.memory`를 골라야 memory를 썼다. 고르지 않은 custom이 이 step 뒤에 조용히 쓰게 되면 사람이 끈 memory 쓰기가 켜진다.
test("custom 정의 가운데 agent.memory를 고르지 않은 것만 memory_write false를 받고(고른 것은 true) 두 번 돌려도 같다", async () => {
  const root = await mkdtemp(join(tmpdir(), "tools-no-ask-memory-"));
  const deps = {
    ids: createIdSource({ clock: manualClock(0), random: seededRandom(1) }),
  };
  const agents = join(root, "agents");
  const files: Record<string, string> = {
    "agt_picked.md":
      "---\nruntime: custom\ntools: [file.read, ask, agent.memory]\n---\nbody\n",
    "agt_lacked.md":
      "---\nruntime: custom\ntools: [file.read, ask]\n---\nbody\n",
    "agt_none.md": "---\nruntime: custom\nname: None\n---\nbody\n",
    "agt_explicit.md":
      "---\nruntime: custom\nmemory_write: true\ntools: [file.read]\n---\nbody\n",
    "agt_lophn.md": "---\nruntime: lophn\nname: L\n---\nbody\n",
    "agt_harness.md": "---\nruntime: codex\nname: H\n---\nbody\n",
  };
  const read = async (name: string) =>
    parse((await readFile(join(agents, name), "utf8")).split("---\n")[1]!);
  try {
    assert.ok((await agentToolsNoAskMemoryStep.run(root, deps)).ok);
    await mkdir(agents);
    for (const [name, text] of Object.entries(files)) {
      await writeFile(join(agents, name), text);
    }
    assert.ok((await agentToolsNoAskMemoryStep.run(root, deps)).ok);
    assert.deepEqual(await read("agt_picked.md"), {
      runtime: "custom",
      tools: ["file.read"],
      memory_write: true,
    });
    assert.deepEqual(await read("agt_lacked.md"), {
      runtime: "custom",
      tools: ["file.read"],
      memory_write: false,
    });
    assert.deepEqual(await read("agt_none.md"), {
      runtime: "custom",
      name: "None",
      memory_write: false,
    });
    assert.deepEqual(await read("agt_explicit.md"), {
      runtime: "custom",
      memory_write: true,
      tools: ["file.read"],
    });
    for (const name of ["agt_lophn.md", "agt_harness.md"]) {
      assert.equal(await readFile(join(agents, name), "utf8"), files[name]);
    }
    const first = await Promise.all(
      Object.keys(files).map((n) => readFile(join(agents, n), "utf8")),
    );
    assert.ok((await agentToolsNoAskMemoryStep.run(root, deps)).ok);
    const second = await Promise.all(
      Object.keys(files).map((n) => readFile(join(agents, n), "utf8")),
    );
    assert.deepEqual(second, first);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
