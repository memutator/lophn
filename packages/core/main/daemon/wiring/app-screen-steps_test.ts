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
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  createIdSource,
  manualClock,
  seededRandom,
} from "../../../../base/mod.ts";
import {
  appLaunchSetting,
  keybindingsSetting,
  quickLaunchSetting,
} from "../../../config/shell-settings.ts";
import { appPanelOneScreenStep } from "./app-screen-steps.ts";

test("saved app panels migrate by app without losing other layout and settings data", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-app-panel-"));
  try {
    await mkdir(join(root, "shell/workspaces"), { recursive: true });
    const deps = {
      ids: createIdSource({ clock: manualClock(0), random: seededRandom(1) }),
    };
    const app = "app_00000000000000000000000000";
    const panel = (key: string, surface: string) => ({
      kind: "app_panel",
      key,
      app,
      surface,
    });
    const otherTab = {
      kind: "browser",
      key: "browser",
      url: "https://example.invalid",
    };
    const badPanel = {
      kind: "app_panel",
      key: "unconvertible",
      surface: "keep",
    };
    const quick = {
      apps: [
        { app, surface: "z" },
        { app, surface: "a" },
      ],
      order: ["terminal", `pin:${app}:z`, "browser", `pin:${app}:a`],
      hidden: [`pin:${app}:a`, `pin:${app}:z`],
    };
    const nextQuick = {
      apps: [{ app }],
      order: ["terminal", `pin:${app}`, "browser"],
      hidden: [`pin:${app}`],
    };
    const rect = { x: 10, y: 20, width: 100, height: 200 };
    const layout = {
      active_desk: "_default",
      desks: {
        _default: {
          label: "Main",
          tabs: [panel("pane-z", "z"), otherTab, panel("pane-a", "a")],
          selected_tab: "pane-a",
          floats: [{ tab: panel("float", "z"), rect, minimized: false }],
          detached: [{ tab: panel("detached", "a"), bounds: rect }],
        },
      },
      quick,
    };
    const nextLayout = {
      ...layout,
      quick: nextQuick,
      desks: {
        _default: {
          ...layout.desks._default,
          tabs: [
            { kind: "app_panel", key: "pane-z", app },
            otherTab,
            { kind: "app_panel", key: "pane-a", app },
          ],
          floats: [
            {
              tab: { kind: "app_panel", key: "float", app },
              rect,
              minimized: false,
            },
          ],
          detached: [
            { tab: { kind: "app_panel", key: "detached", app }, bounds: rect },
          ],
        },
      },
    };
    const float = (tab: unknown, minimized = false) => ({
      workspace: { kind: "home" },
      tab,
      rect,
      minimized,
    });
    const globalPath = "shell/global-floats.json";
    const layout14 = "shell/workspaces/home.json";
    const layout13 = "shell/workspaces/prj_00000000000000000000000000.json";
    const malformedLayoutPath = "shell/workspaces/bad-panel.json";
    const malformedLayout = {
      ...layout,
      quick: nextQuick,
      desks: {
        _default: {
          ...layout.desks._default,
          tabs: [badPanel],
          selected_tab: null,
          floats: [
            { tab: panel("bad-float", "keep"), rect: null, minimized: false },
          ],
          detached: [],
        },
      },
    };
    const unaffected = {
      "shell/workspaces/future.json":
        ' { "schema_version": 16, "desks": {} }\n',
      "shell/workspaces/broken.json": "{ broken",
      "shell/workspaces/missing-desks.json": '{"schema_version":14}',
    };
    const settings = {
      "shell.quick_launch": quick,
      "shell.app_launch": {
        [`${app}:z`]: { open: "dock" },
        [`${app}:a`]: { open: "float", rect },
      },
      "shell.keybindings": {
        mac: {
          [`app.panel:${app}:z`]: ["F9"],
          [`app.panel:${app}:a`]: ["F8"],
          "tab.close": ["F7"],
        },
        other: { [`app.panel:${app}:p`]: ["F1"], "tab.close": ["F2"] },
      },
      "shell.tray_off": [{ app, screen: "same" }],
    };
    const commands = [
      { id: "a", label: "Keep this", command: "echo retained" },
    ];
    const self = "mch_00000000000000000000000000";
    const remote = "mch_00000000000000000000000001";
    const otherRemote = "mch_00000000000000000000000002";
    const localFloat = {
      ...float({ ...panel(`global:${app}:z`, "z"), machine: self }, true),
      workspace: { kind: "home", machine: remote },
    };
    const inheritedFloat = {
      ...float(panel(`global:${app}:remote`, "remote")),
      workspace: { kind: "home", machine: remote },
    };
    const overrideFloat = {
      ...float({
        ...panel(`global:${app}:override`, "override"),
        machine: otherRemote,
      }),
      workspace: { kind: "home", machine: remote },
    };
    const malformedFloat = {
      ...float(panel(`global:${app}:malformed`, "malformed")),
      rect: null,
    };
    const machine = JSON.stringify({
      id: self,
      name: null,
      binding: null,
      created_at: "2026-01-01T00:00:00.000Z",
      cloned_from: null,
      cloned_at: null,
    });
    const files = {
      [globalPath]: JSON.stringify({
        schema_version: 4,
        floats: [
          malformedFloat,
          localFloat,
          float(otherTab),
          inheritedFloat,
          overrideFloat,
          float(panel(`global:${app}:a`, "a")),
        ],
      }),
      [layout14]: JSON.stringify({ ...layout, schema_version: 14 }),
      [layout13]: JSON.stringify({ ...layout, schema_version: 13, commands }),
      [malformedLayoutPath]: JSON.stringify({
        ...malformedLayout,
        schema_version: 14,
      }),
      "settings.json": JSON.stringify(settings),
      "machine.json": machine,
      ...unaffected,
    };
    const read = (name: string) => readFile(join(root, name), "utf8");
    for (const [name, body] of Object.entries(files)) {
      await writeFile(join(root, name), body);
    }
    await chmod(join(root, "settings.json"), 0o640);

    assert.deepEqual(await appPanelOneScreenStep.run(root, deps), {
      ok: true,
      value: undefined,
    });
    assert.deepEqual(JSON.parse(await read(layout14)), {
      ...nextLayout,
      schema_version: 15,
    });
    assert.deepEqual(JSON.parse(await read(layout13)), {
      ...nextLayout,
      schema_version: 13,
      commands,
    });
    assert.deepEqual(JSON.parse(await read(malformedLayoutPath)), {
      ...malformedLayout,
      schema_version: 15,
    });
    assert.deepEqual(JSON.parse(await read(globalPath)), {
      schema_version: 5,
      floats: [
        malformedFloat,
        {
          ...localFloat,
          tab: { kind: "app_panel", key: `global:${app}`, app, machine: self },
        },
        float(otherTab),
        {
          ...inheritedFloat,
          tab: { kind: "app_panel", key: `global:${remote}:${app}`, app },
        },
        {
          ...overrideFloat,
          tab: {
            kind: "app_panel",
            key: `global:${otherRemote}:${app}`,
            app,
            machine: otherRemote,
          },
        },
      ],
    });
    const next = JSON.parse(await read("settings.json"));
    assert.deepEqual(next, {
      ...settings,
      "shell.quick_launch": nextQuick,
      "shell.app_launch": { [app]: { open: "float", rect } },
      "shell.keybindings": {
        mac: { [`app.panel:${app}`]: ["F8"], "tab.close": ["F7"] },
        other: { [`app.panel:${app}`]: ["F1"], "tab.close": ["F2"] },
      },
    });
    quickLaunchSetting.type.parse(next["shell.quick_launch"]);
    appLaunchSetting.type.parse(next["shell.app_launch"]);
    const keys = keybindingsSetting.type.parse(next["shell.keybindings"]);
    assert.deepEqual(keybindingsSetting.check?.(keys, {} as never), []);
    if (process.platform !== "win32")
      assert.equal(
        (await stat(join(root, "settings.json"))).mode & 0o777,
        0o640,
      );
    for (const [name, body] of Object.entries(unaffected)) {
      assert.equal(await read(name), body);
    }

    const names = Object.keys(files);
    const before = await Promise.all(names.map(read));
    assert.deepEqual(await appPanelOneScreenStep.run(root, deps), {
      ok: true,
      value: undefined,
    });
    assert.deepEqual(await Promise.all(names.map(read)), before);
    await writeFile(join(root, "settings.json"), "{unconvertible");
    await writeFile(join(root, globalPath), "{unconvertible");
    assert.deepEqual(await appPanelOneScreenStep.run(root, deps), {
      ok: true,
      value: undefined,
    });
    assert.equal(await read("settings.json"), "{unconvertible");
    assert.equal(await read(globalPath), "{unconvertible");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
