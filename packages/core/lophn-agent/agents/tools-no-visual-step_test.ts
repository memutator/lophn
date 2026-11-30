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
import { agentToolsNoVisualStep } from "./tools-no-visual-step.ts";

test("retired tool migration preserves other selections, unrelated files and message bytes across two passes", async () => {
  const root = await mkdtemp(
    join(
      process.env["LOPHN_COMPONENTS_FIXTURES"] ?? tmpdir(),
      "tools-no-visual-",
    ),
  );
  const deps = {
    ids: createIdSource({ clock: manualClock(0), random: seededRandom(1) }),
  };
  const agents = join(root, "agents");
  const body = "한글 body\r\ntools: [visual.show]\r\n";
  const mixed = "agt_mixed.md";
  const only = "agt_only.md";
  const untouched = {
    "agt_malformed.md": "---\ntools: [visual.show\n---\nx",
    "agt_scalar.md": "---\ntools: visual.show\n---\nx",
    "agt_no_frontmatter.md": "tools: [visual.show]\n",
    "agt_clean.md": "---\ntools: [agent.memory]\n---\nx",
    "other.md": "---\ntools: [visual.show]\n---\nx",
  };
  const run = () => agentToolsNoVisualStep.run(root, deps);
  const read = (name: string) => readFile(join(agents, name), "utf8");
  try {
    assert.ok((await run()).ok);
    await mkdir(agents);
    for (const [name, value] of Object.entries({
      ...untouched,
      [mixed]: `---\r\nname: Worker\r\ntools: [visual.show, agent.memory, local__review]\r\nother: { count: 1 }\r\n---\r\n${body}`,
      [only]: "---\ntools: [visual.show]\nname: Other\n---\nx",
    })) {
      await writeFile(join(agents, name), value);
    }
    assert.ok((await run()).ok);
    const migrated = await read(mixed);
    const empty = await read(only);
    assert.deepEqual(parse(migrated.split("---\n")[1]!), {
      name: "Worker",
      tools: ["agent.memory", "local__review"],
      other: { count: 1 },
    });
    assert.ok(migrated.endsWith(`---\n${body}`));
    assert.deepEqual(parse(empty.split("---\n")[1]!), { name: "Other" });
    assert.ok((await run()).ok);
    assert.equal(await read(mixed), migrated);
    assert.equal(await read(only), empty);
    for (const [name, value] of Object.entries(untouched))
      assert.equal(await read(name), value);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
