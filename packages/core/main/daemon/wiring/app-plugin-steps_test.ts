import assert from "node:assert/strict";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { appPlacesContributionStep } from "./app-plugin-steps.ts";

test("app contribution settings migrate in order and preserve other values on a second pass", async () => {
  const scratch = new URL(
    "../../../../../.dev-data/app-declaration-places/",
    import.meta.url,
  );
  await mkdir(scratch, { recursive: true });
  const root = await mkdtemp(join(fileURLToPath(scratch), "settings-"));
  const deps = { ids: { newId: () => "unused" } };
  const file = join(root, "settings.json");
  try {
    assert.equal((await appPlacesContributionStep.run(root, deps)).ok, true);
    for (const bad of [
      "{incomplete",
      "null",
      "[]",
      '{"shell.tray_off":"malformed list"}',
    ]) {
      await writeFile(file, bad);
      assert.equal((await appPlacesContributionStep.run(root, deps)).ok, true);
      assert.equal(await readFile(file, "utf8"), bad);
    }
    const legacy = (app: string, screen: string) => ({ app, screen });
    const first = { ...legacy("app_a", "old_screen"), extra: 1 };
    const second = legacy("app_b", "order");
    const already = {
      app: "app_c",
      contribution: "already",
      screen: "left-alone",
    };
    const malformed = { app: "app_d", screen: 3 };
    const settings = {
      "shell.sidebar_panels_off": [first, malformed],
      "shell.tray_off": [second],
      "shell.tray_order": [second, first, already],
      "shell.keybindings": { other: { "app.app_a.open": ["Ctrl+KeyO"] } },
      "shell.file_viewers": { md: "app.app_a.preview" },
      unrelated: { items: [legacy("app_a", "unrelated")] },
    };
    await writeFile(file, JSON.stringify(settings));
    await chmod(file, 0o640);
    assert.equal((await appPlacesContributionStep.run(root, deps)).ok, true);
    const bytes = await readFile(file, "utf8");
    const migrated = { app: "app_a", contribution: "old_screen", extra: 1 };
    assert.deepEqual(JSON.parse(bytes), {
      ...settings,
      "shell.sidebar_panels_off": [migrated, malformed],
      "shell.tray_off": [{ app: "app_b", contribution: "order" }],
      "shell.tray_order": [
        { app: "app_b", contribution: "order" },
        migrated,
        already,
      ],
    });
    const statBefore = await stat(file);
    assert.equal(statBefore.mode & 0o777, 0o640);
    assert.equal((await appPlacesContributionStep.run(root, deps)).ok, true);
    assert.equal(await readFile(file, "utf8"), bytes);
    assert.equal((await stat(file)).ino, statBefore.ino);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
