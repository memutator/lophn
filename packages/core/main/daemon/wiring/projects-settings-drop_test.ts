import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { dropRetiredProjectsSettingsStep } from "./projects-settings-drop.ts";

test("dropRetiredProjectsSettingsStep strips retired project keys idempotently and preserves other keys", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-projects-settings-drop-"));
  const settingsPath = join(root, "settings.json");

  // Missing file is a no-op.
  const missing = await dropRetiredProjectsSettingsStep.run(root, {} as never);
  assert.ok(missing.ok);

  await writeFile(
    settingsPath,
    JSON.stringify(
      {
        "projects.folder": "/tmp/clones",
        "projects.worktrees_folder": "/tmp/worktrees",
        "team.name": "demo",
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );

  const first = await dropRetiredProjectsSettingsStep.run(root, {} as never);
  assert.ok(first.ok);
  const parsed = JSON.parse(await readFile(settingsPath, "utf8")) as Record<
    string,
    unknown
  >;
  assert.deepEqual(parsed, { "team.name": "demo" });
  assert.equal((await stat(settingsPath)).mode & 0o777, 0o600);

  // Second run is a no-op (does not rewrite mtime).
  const before = (await stat(settingsPath)).mtimeMs;
  const second = await dropRetiredProjectsSettingsStep.run(root, {} as never);
  assert.ok(second.ok);
  assert.equal((await stat(settingsPath)).mtimeMs, before);
});
