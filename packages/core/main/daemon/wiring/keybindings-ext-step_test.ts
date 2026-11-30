import assert from "node:assert/strict";
import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createIdSource,
  manualClock,
  seededRandom,
} from "../../../../base/mod.ts";
import { keybindingsSetting } from "../../../config/shell-settings.ts";
import { keybindingsNoExtStep } from "./keybindings-ext-step.ts";

test("legacy shortcut migration preserves the user's rewind override and other settings", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-keybindings-"));
  try {
    const path = join(root, "settings.json");
    const ids = createIdSource({
      clock: manualClock(0),
      random: seededRandom(1),
    });
    const migrate = async () =>
      assert.deepEqual(await keybindingsNoExtStep.run(root, { ids }), {
        ok: true,
        value: undefined,
      });

    await migrate();
    await assert.rejects(readFile(path), { code: "ENOENT" });
    await writeFile(path, "invalid JSON");
    await migrate();
    assert.equal(await readFile(path, "utf8"), "invalid JSON");

    const other = { "tab.rename": ["Ctrl+KeyJ"] };
    const untouched = {
      "shell.taskbar": false,
      "shell.sidebar_panels": [{ app: "a", contribution: "b" }],
    };
    const settings = {
      ...untouched,
      "shell.keybindings": {
        other: {
          ...other,
          "ext.harness-gui.rewind": ["Escape Escape"],
          "ext.other.command": ["F4"],
        },
        mac: { "ext.harness-gui.rewind": ["F4"], "agent.rewind": [] },
      },
    };
    await writeFile(path, JSON.stringify(settings));
    await chmod(path, 0o640);
    await migrate();
    const migrated = await readFile(path, "utf8");
    const expected = {
      ...untouched,
      "shell.keybindings": {
        other: { ...other, "agent.rewind": ["Escape Escape"] },
        mac: { "agent.rewind": [] },
      },
    };
    assert.equal(migrated, `${JSON.stringify(expected, null, 2)}\n`);
    assert.equal((await stat(path)).mode & 0o777, 0o640);
    const parsed = keybindingsSetting.type.parse(
      JSON.parse(migrated)["shell.keybindings"],
    );
    assert.deepEqual(keybindingsSetting.check?.(parsed, {} as never), []);
    await migrate();
    assert.equal(await readFile(path, "utf8"), migrated);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
