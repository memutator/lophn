import { loadThemes } from "../../../../design/themes.ts";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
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
  SETTING_ENTRY_MAX_BYTES,
  THEME_ENTRY_MAX_BYTES,
} from "../../../../protocol/config/mod.ts";
import {
  appearanceThemeStyleStep,
  appearanceThemeSurfacesStep,
  appearanceThemesStep,
} from "./appearance-themes.ts";

// 이 step은 ids를 쓰지 않지만 DataStep은 deps를 늘 받는다.
const stepDeps = {
  ids: createIdSource({ clock: manualClock(0), random: seededRandom(1) }),
};

// 옛 값이 남으면 settings 전체가 거절된다. 사람이 고른 모양은 새 key로 이어지고 다른 설정은 그대로여야 한다.
test("old theme, background and accent move to mode, themes and an accent color, run twice", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-appearance-themes-"));
  try {
    const path = join(root, "settings.json");
    const cases: [Record<string, unknown>, Record<string, unknown>][] = [
      [
        {
          "shell.theme": "dark",
          "shell.background": "cool",
          "shell.accent": "purple",
          "shell.density": "compact",
        },
        {
          "shell.mode": "dark",
          "shell.light_theme": "cool-light",
          "shell.dark_theme": "cool-dark",
          "shell.accent": "#6b3fc4",
          "shell.density": "compact",
        },
      ],
      [{ "shell.background": "warm", "shell.accent": "ink" }, {}],
    ];
    for (const [before, after] of cases) {
      await writeFile(path, JSON.stringify(before));
      for (let round = 0; round < 2; round += 1) {
        assert.equal((await appearanceThemesStep.run(root, stepDeps)).ok, true);
      }
      assert.deepEqual(JSON.parse(await readFile(path, "utf8")), after);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("theme data migration keeps inherited effects, other data and files outside the themes folder", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-theme-style-"));
  const folder = join(root, "themes");
  try {
    await mkdir(folder);
    const parent = join(folder, "parent.json");
    const child = join(folder, "child.json");
    const outside = join(root, "outside.json");
    const outsideText = '{"mode":"light","shape":{"shadow":"#123"}}';
    const parentData = {
      mode: "light",
      colors: { "color.border.subtle": "#123456" },
      shape: {
        shadow: "#111",
        glow: { color: "#def", size: 8 },
        wallpaper: { image: "my wall.jpg" },
      },
      other: "",
    };
    parentData.other = "x".repeat(
      SETTING_ENTRY_MAX_BYTES - Buffer.byteLength(JSON.stringify(parentData)),
    );
    const childData = {
      extends: "parent",
      colors: { "color.border.subtle": "#778899" },
      shape: { shadow: "#222", elevation: { raised: [] } },
    };
    await Promise.all([
      writeFile(parent, JSON.stringify(parentData)),
      writeFile(child, JSON.stringify(childData)),
      writeFile(outside, outsideText),
    ]);
    await symlink(outside, join(folder, "linked.json"));

    assert.ok((await appearanceThemeStyleStep.run(root, stepDeps)).ok);
    const parentText = await readFile(parent, "utf8");
    assert.ok(Buffer.byteLength(parentText) <= THEME_ENTRY_MAX_BYTES);
    const parentAfter = JSON.parse(parentText);
    assert.equal(parentAfter.other, parentData.other);
    assert.deepEqual(parentAfter.colors, parentData.colors);
    assert.deepEqual(parentAfter.shape.wallpaper, parentData.shape.wallpaper);
    assert.deepEqual(parentAfter.shape.elevation.card, [
      { x: 0, y: 0, blur: 0, spread: 1, color: "#def" },
      { x: 0, y: 0, blur: 8, spread: 0, color: "#def" },
    ]);
    const childText = await readFile(child, "utf8");
    const childAfter = JSON.parse(childText);
    assert.deepEqual(childAfter.shape.elevation.raised, []);
    assert.deepEqual(childAfter.shape.elevation.floating, [
      { x: 0, y: 4, blur: 16, spread: 0, color: "#222" },
      { x: 0, y: 0, blur: 0, spread: 1, color: "#778899" },
      ...parentAfter.shape.elevation.card,
    ]);
    assert.equal(await readFile(outside, "utf8"), outsideText);
    assert.equal(
      await readFile(join(folder, "linked.json"), "utf8"),
      outsideText,
    );

    // The record is written after the file changes, so interrupted runs retry.
    assert.ok((await appearanceThemeStyleStep.run(root, stepDeps)).ok);
    assert.equal(await readFile(child, "utf8"), childText);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("surface migration preserves overrides, inheritance and retries", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-theme-surfaces-"));
  const folder = join(root, "themes");
  try {
    await mkdir(folder);
    const parent = join(folder, "parent.json");
    const child = join(folder, "child.json");
    const shadow = { x: 0, y: 8, blur: 16, spread: 0, color: "#00000088" };
    await writeFile(
      parent,
      JSON.stringify({
        mode: "dark",
        shape: {
          opacity: 0.45,
          blur: 40,
          wallpaper: { image: "wall.webp" },
          elevation: { dialog: [shadow] },
          texture: {
            target: "card",
            pattern: "scanlines",
            opacity: 0.2,
            blend: "multiply",
          },
          window: { material: "glass", tint: 0.45 },
        },
      }),
    );
    await writeFile(
      child,
      JSON.stringify({
        extends: "parent",
        shape: { opacity: 0.6, blur: 18 },
        surfaces: { card: { opacity: 0.7 }, floating: { opacity: 0.92 } },
      }),
    );
    const invalid = join(folder, "draft.json");
    await writeFile(invalid, "unfinished");

    assert.ok((await appearanceThemeSurfacesStep.run(root, stepDeps)).ok);
    const parentText = await readFile(parent, "utf8");
    const childText = await readFile(child, "utf8");
    assert.deepEqual(JSON.parse(parentText), {
      mode: "dark",
      shape: { wallpaper: { image: "wall.webp" } },
      surfaces: {
        card: {
          opacity: 0.45,
          blur: 40,
          texture: { pattern: "scanlines", opacity: 0.2, blend: "multiply" },
        },
        floating: { opacity: 0.45, blur: 40 },
        panel: { opacity: 0.45, blur: 40, elevation: [shadow] },
      },
      window: { material: "glass", tint: 0.45 },
    });
    const { list } = loadThemes([
      { id: "parent", text: parentText },
      { id: "child", text: childText },
    ]);
    const inherited = list.find((theme) => theme.id === "child");
    assert.equal(inherited?.surfaces.card?.opacity, 0.7);
    assert.equal(inherited?.surfaces.card?.blur, 18);
    assert.deepEqual(inherited?.surfaces.floating, { opacity: 0.92, blur: 18 });
    assert.equal(inherited?.surfaces.panel?.opacity, 0.6);
    assert.equal(inherited?.surfaces.panel?.blur, 18);
    assert.deepEqual(inherited?.surfaces.panel?.elevation, [shadow]);
    assert.deepEqual(inherited?.window, { material: "glass", tint: 0.45 });
    assert.equal(await readFile(invalid, "utf8"), "unfinished");

    assert.ok((await appearanceThemeSurfacesStep.run(root, stepDeps)).ok);
    assert.equal(await readFile(parent, "utf8"), parentText);
    assert.equal(await readFile(child, "utf8"), childText);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
