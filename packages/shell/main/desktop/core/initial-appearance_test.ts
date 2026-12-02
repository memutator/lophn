import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { APPEARANCE_DEFAULTS } from "../../../../design/appearance.ts";
import { desktopWindowAppearance } from "../window.ts";
import {
  parseStoredAppearance,
  readInitialAppearance,
} from "./initial-appearance.ts";

const linux = {
  platform: "linux",
  osRelease: "",
  headless: false,
  osDark: true,
  preferOpaque: false,
  linuxGlassAtLaunch: false,
  linuxGlass: false,
} as const;

test("partial settings.json preserves saved light mode and falls back omitted fields to defaults", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-appearance-"));
  try {
    await writeFile(
      join(root, "settings.json"),
      JSON.stringify({
        "shell.mode": "light",
        "shell.dark_theme": "neutral-dark",
        "shell.accent": "#1b7a3c",
        "shell.font": "custom",
        "shell.font_custom": "Pretendard",
      }),
    );
    const initial = readInitialAppearance(root);
    assert.equal(initial.appearance.mode, "light");
    assert.equal(
      initial.appearance.light_theme,
      APPEARANCE_DEFAULTS.light_theme,
    );
    assert.equal(initial.appearance.dark_theme, "neutral-dark");
    assert.equal(initial.appearance.accent, "#1b7a3c");
    assert.equal(initial.appearance.font, "custom");
    assert.equal(initial.appearance.font_custom, "Pretendard");
    assert.equal(
      initial.appearance.font_weight,
      APPEARANCE_DEFAULTS.font_weight,
    );
    // OS가 dark여도 저장된 light 모드의 바탕색을 돌려준다.
    assert.equal(
      desktopWindowAppearance(initial.appearance, initial.themes, linux).options
        .backgroundColor,
      "#f3f2ef",
    );
    assert.ok(initial.css.includes("Pretendard"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("loads a saved glass theme before core and keeps unsupported window backgrounds opaque", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-appearance-"));
  try {
    await mkdir(join(root, "themes"), { recursive: true });
    await writeFile(
      join(root, "themes", "paper-light.json"),
      JSON.stringify({
        name: "Paper Light",
        mode: "light",
        colors: { "color.surface.shell": "#faf8f244" },
        shape: { window: { material: "glass", tint: 0.3 } },
      }),
    );
    await writeFile(
      join(root, "settings.json"),
      JSON.stringify({
        "shell.mode": "light",
        "shell.light_theme": "paper-light",
        "shell.density": "invalid-density",
        "shell.linux_glass": true,
      }),
    );
    const initial = readInitialAppearance(root);
    assert.equal(initial.appearance.mode, "light");
    assert.equal(initial.appearance.light_theme, "paper-light");
    assert.equal(initial.appearance.density, APPEARANCE_DEFAULTS.density);
    assert.equal(initial.linuxGlass, true);

    const atLaunch = {
      ...linux,
      linuxGlassAtLaunch: initial.linuxGlass,
      linuxGlass: initial.linuxGlass,
    };
    const pick = (env: Parameters<typeof desktopWindowAppearance>[2]) =>
      desktopWindowAppearance(initial.appearance, initial.themes, env);
    const fallback = pick({ ...linux, linuxGlass: true });
    assert.equal(fallback.status.glass, "wallpaper");
    assert.equal(fallback.status.restartRequired, true);
    assert.deepEqual(fallback.options, { backgroundColor: "#faf8f2" });
    assert.match(initial.shellCss, /#faf8f244/);

    const enabled = pick(atLaunch);
    assert.equal(enabled.status.glass, "compositor");
    assert.equal(enabled.status.restartRequired, false);
    assert.deepEqual(enabled.options, {
      backgroundColor: "#00000000",
      transparent: true,
    });
    assert.match(enabled.css, /#faf8f2 88%/);
    assert.match(enabled.blurredCss, /#faf8f2 30%/);
    assert.equal(
      pick({ ...atLaunch, linuxGlass: false }).status.restartRequired,
      true,
    );
    assert.equal(
      pick({ ...atLaunch, preferOpaque: true }).status.glass,
      "wallpaper",
    );

    const windows = { ...linux, platform: "win32" } as const;
    assert.equal(
      pick({ ...windows, osRelease: "10.0.22000" }).status.glass,
      "wallpaper",
    );
    assert.deepEqual(pick({ ...windows, osRelease: "10.0.22621" }).options, {
      backgroundColor: "#00000000",
      backgroundMaterial: "acrylic",
    });
    assert.deepEqual(pick({ ...linux, platform: "darwin" }).options, {
      backgroundColor: "#00000000",
      vibrancy: "under-window",
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("missing or malformed settings.json falls back cleanly to defaults", () => {
  assert.deepStrictEqual(parseStoredAppearance(undefined), APPEARANCE_DEFAULTS);
  assert.deepStrictEqual(
    parseStoredAppearance("not-an-object"),
    APPEARANCE_DEFAULTS,
  );
  assert.deepStrictEqual(parseStoredAppearance(["array"]), APPEARANCE_DEFAULTS);
});
