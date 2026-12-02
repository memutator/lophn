// 색이 background·accent preset 두 축에서 모드별 theme과 accent 색 하나로 바뀌었다. `settings.json`의 옛 값을 옮긴다:
// `shell.theme`(light·dark·system)은 `shell.mode`로, `shell.background`는 같은 이름의 light·dark 내장 theme으로,
// 이름 accent는 그 preset의 light 바탕색으로(ink는 theme을 따르는 기본으로) 간다. 모르는 key나 틀린 값 하나가
// settings 전체를 거절시키므로 옛 key는 지운다.
import { Buffer } from "node:buffer";
import {
  lstat,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { err, errorCode, ok, type Result } from "../../../../base/mod.ts";
import {
  type ColorTheme,
  isThemeFileId,
  loadThemes,
} from "../../../../design/themes.ts";
import { THEME_ENTRY_MAX_BYTES } from "../../../../protocol/config/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";

// 옛 accent preset의 light ink 바탕색(packages/design의 옛 presets.ts). 옮긴 뒤에는 쓰지 않는 고정 표다.
const ACCENT_HEX: Readonly<Record<string, string>> = {
  blue: "#1d5bbf",
  green: "#1b7a3c",
  purple: "#6b3fc4",
  orange: "#b34a0c",
};
const BACKGROUNDS = new Set(["neutral", "cool"]);
const MODES = new Set(["light", "dark", "system"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** 옮긴 settings. 옮길 것이 없으면 undefined다. */
export function migrateAppearanceSettings(
  settings: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const accent = settings["shell.accent"];
  const oldAccent =
    typeof accent === "string" && !accent.startsWith("#") && accent !== "theme";
  if (
    !("shell.theme" in settings) &&
    !("shell.background" in settings) &&
    !oldAccent
  ) {
    return undefined;
  }
  const next = { ...settings };
  const mode = next["shell.theme"];
  delete next["shell.theme"];
  if (typeof mode === "string" && MODES.has(mode) && !("shell.mode" in next)) {
    next["shell.mode"] = mode;
  }
  const background = next["shell.background"];
  delete next["shell.background"];
  if (typeof background === "string" && BACKGROUNDS.has(background)) {
    next["shell.light_theme"] ??= `${background}-light`;
    next["shell.dark_theme"] ??= `${background}-dark`;
  }
  if (oldAccent) {
    const hex = ACCENT_HEX[accent];
    if (hex === undefined) delete next["shell.accent"];
    else next["shell.accent"] = hex;
  }
  return next;
}

// 다시 돌아도 같다: 옛 key·값이 없으면 아무것도 쓰지 않는다.
export const appearanceThemesStep: DataStep = {
  id: "settings.appearance-themes",
  async run(root): Promise<Result<void>> {
    const path = `${root}/settings.json`;
    try {
      let text: string;
      try {
        text = await readFile(path, "utf8");
      } catch (thrown) {
        if (errorCode(thrown) === "ENOENT") return ok(undefined);
        throw thrown;
      }
      let settings: unknown;
      try {
        settings = JSON.parse(text);
      } catch {
        // 사람이 고칠 파일이다. 옮길 수 없으면 그대로 둔다.
        return ok(undefined);
      }
      if (!isRecord(settings)) return ok(undefined);
      const next = migrateAppearanceSettings(settings);
      if (next === undefined) return ok(undefined);
      const mode = (await stat(path)).mode & 0o777;
      await writeFile(`${path}.tmp`, `${JSON.stringify(next, null, 2)}\n`, {
        mode,
      });
      await rename(`${path}.tmp`, path);
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message:
          "settings.json의 옛 theme·background·accent 값을 옮기지 못했다",
      });
    }
  },
};

type LegacyElevation = {
  readonly shadow?: string;
  readonly glow?: { readonly color: string; readonly size: number };
  readonly depth: number;
};

// Preserve the exact old input rules independently of the current theme model.
const LEGACY_HEX = /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i;
const legacyHex = (value: unknown): value is string =>
  typeof value === "string" && LEGACY_HEX.test(value);

const NEON_ELEVATION: LegacyElevation = {
  shadow: "#000000b3",
  glow: { color: "#00e5ff66", size: 14 },
  depth: 0,
};

function legacyGlow(raw: unknown): LegacyElevation["glow"] {
  if (
    !isRecord(raw) ||
    !legacyHex(raw.color) ||
    Object.keys(raw).some((key) => key !== "color" && key !== "size")
  ) {
    return undefined;
  }
  const size = raw.size ?? 0;
  if (
    typeof size !== "number" ||
    !Number.isFinite(size) ||
    size < 0 ||
    size > 32
  )
    return undefined;
  return { color: raw.color, size };
}

function elevationOf(theme: ColorTheme, legacy: LegacyElevation) {
  if (legacy.shadow === undefined && legacy.glow === undefined) return {};
  const layer = (y: number, blur: number, spread: number, color: string) => ({
    x: 0,
    y,
    blur,
    spread,
    color,
  });
  const glow = legacy.glow;
  const card =
    glow === undefined
      ? []
      : [
          layer(0, 0, 1, glow.color),
          ...(glow.size === 0 ? [] : [layer(0, glow.size, 0, glow.color)]),
        ];
  const dark = theme.mode === "dark";
  const border =
    legacy.shadow === undefined
      ? dark
        ? "#2c2c2a"
        : "#1a1a180f"
      : theme.colors["color.border.subtle"]!;
  const floating = layer(
    4,
    16,
    0,
    legacy.shadow ?? (dark ? "#00000052" : "#1a1a1814"),
  );
  const dialog = layer(
    16,
    48,
    0,
    legacy.shadow ?? (dark ? "#0000007a" : "#1a1a1829"),
  );
  const outline = layer(0, 0, 1, border);
  return {
    ...(glow === undefined ? {} : { card }),
    floating: [floating, outline, ...card],
    dialog: [dialog, outline, ...card],
  };
}

type StoredTheme = {
  readonly id: string;
  readonly path: string;
  readonly mode: number;
  readonly text: string;
  readonly value: Record<string, unknown>;
};

async function readStoredTheme(
  folder: string,
  name: string,
): Promise<StoredTheme | undefined> {
  if (!name.endsWith(".json")) return undefined;
  const id = name.slice(0, -".json".length);
  if (!isThemeFileId(id)) return undefined;
  const path = join(folder, name);
  const info = await lstat(path);
  if (!info.isFile() || info.size > THEME_ENTRY_MAX_BYTES) return undefined;
  const text = await readFile(path, "utf8");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Invalid JSON belongs to the person who can repair it.
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  return { id, path, mode: info.mode & 0o777, text, value };
}

async function replaceTheme(
  file: StoredTheme,
  temp: string,
  value: Record<string, unknown>,
): Promise<void> {
  const formatted = `${JSON.stringify(value, null, 2)}\n`;
  const text =
    Buffer.byteLength(formatted) <= THEME_ENTRY_MAX_BYTES
      ? formatted
      : JSON.stringify(value);
  if (Buffer.byteLength(text) > THEME_ENTRY_MAX_BYTES) {
    throw new Error("migrated theme exceeds the entry size limit");
  }
  const handle = await open(temp, "wx", file.mode);
  try {
    try {
      await handle.writeFile(text);
      await handle.chmod(file.mode);
    } finally {
      await handle.close();
    }
    // An edit during startup must survive the migration. Retrying reads it afresh.
    if (
      !(await lstat(file.path)).isFile() ||
      (await readFile(file.path, "utf8")) !== file.text
    ) {
      throw new Error("theme changed during migration");
    }
    await rename(temp, file.path);
  } finally {
    await rm(temp, { force: true });
  }
}

export const appearanceThemeStyleStep: DataStep = {
  id: "settings.theme-style",
  async run(root, { ids }): Promise<Result<void>> {
    const folder = join(root, "themes");
    try {
      const directory = await lstat(folder).catch((failure: unknown) => {
        if (errorCode(failure) !== "ENOENT") throw failure;
        return undefined;
      });
      if (!directory?.isDirectory()) return ok(undefined);
      const files = new Map<string, StoredTheme>();
      for (const name of await readdir(folder)) {
        const file = await readStoredTheme(folder, name);
        if (file !== undefined) files.set(file.id, file);
      }
      const themes = new Map(
        loadThemes([...files.values()]).list.map((theme) => [theme.id, theme]),
      );
      const cached = new Map<string, LegacyElevation>();
      const legacyOf = (id: string | undefined): LegacyElevation => {
        if (id === "neon") return NEON_ELEVATION;
        const theme = id === undefined ? undefined : themes.get(id);
        if (theme === undefined || theme.builtIn) return { depth: 0 };
        const resolved = cached.get(theme.id);
        if (resolved !== undefined) return resolved;
        const file = files.get(theme.id)!;
        const parent = legacyOf(
          typeof file.value.extends === "string"
            ? file.value.extends
            : undefined,
        );
        const shape = isRecord(file.value.shape) ? file.value.shape : {};
        const shadow = legacyHex(shape.shadow) ? shape.shadow : parent.shadow;
        const glow = legacyGlow(shape.glow) ?? parent.glow;
        const result = {
          ...(shadow === undefined ? {} : { shadow }),
          ...(glow === undefined ? {} : { glow }),
          depth: parent.depth + 1,
        };
        cached.set(theme.id, result);
        return result;
      };
      const changes = [];
      for (const file of files.values()) {
        const theme = themes.get(file.id);
        if (theme === undefined || theme.builtIn) continue;
        const shape = isRecord(file.value.shape) ? file.value.shape : {};
        const parentId =
          typeof file.value.extends === "string"
            ? file.value.extends
            : undefined;
        const legacy = legacyOf(file.id);
        const elevation = elevationOf(theme, legacy);
        const parent =
          parentId === undefined ? undefined : themes.get(parentId);
        const inherited =
          parent === undefined ? {} : elevationOf(parent, legacyOf(parentId));
        if (
          !Object.hasOwn(shape, "shadow") &&
          !Object.hasOwn(shape, "glow") &&
          JSON.stringify(elevation) === JSON.stringify(inherited)
        ) {
          continue;
        }
        const nextShape = { ...shape };
        delete nextShape.shadow;
        delete nextShape.glow;
        const modern = nextShape.elevation;
        if (Object.keys(elevation).length > 0) {
          nextShape.elevation = {
            ...elevation,
            ...(isRecord(modern) ? modern : {}),
          };
        }
        const value = { ...file.value, shape: nextShape };
        if (JSON.stringify(file.value) !== JSON.stringify(value)) {
          changes.push({ file, depth: legacy.depth, value });
        }
      }
      // Commit descendants first so an interrupted retry can still resolve each
      // untouched child's independently inherited shadow and glow.
      changes.sort((a, b) => b.depth - a.depth);
      for (const { file, value } of changes) {
        await replaceTheme(
          file,
          join(folder, `.${ids.newId("tmp")}.tmp`),
          value,
        );
      }
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "theme file의 옛 shadow와 glow를 옮기지 못했다",
      });
    }
  },
};

function migrateThemeSurfaces(
  value: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!isRecord(value.shape)) return undefined;
  const { opacity, blur, elevation, border, fill, texture, window, ...shape } =
    value.shape;
  if (
    [opacity, blur, elevation, border, fill, texture, window].every(
      (entry) => entry === undefined,
    )
  )
    return undefined;

  const surfaces = isRecord(value.surfaces) ? { ...value.surfaces } : {};
  const put = (role: string, field: string, entry: unknown) => {
    if (entry === undefined) return;
    const existing = surfaces[role];
    surfaces[role] = {
      [field]: entry,
      ...(isRecord(existing) ? existing : {}),
    };
  };
  for (const role of ["card", "floating", "panel"]) {
    put(role, "opacity", opacity);
    put(role, "blur", blur);
  }
  for (const role of ["card", "raised", "floating", "inset"]) {
    if (isRecord(elevation)) put(role, "elevation", elevation[role]);
    if (isRecord(border)) put(role, "border", border[role]);
  }
  if (isRecord(elevation)) {
    put("panel", "elevation", elevation.dialog);
  }
  if (isRecord(border)) put("panel", "border", border.floating);
  if (isRecord(fill)) {
    put("card", "fill", fill.card);
    if (fill.ink !== undefined && shape.ink === undefined) shape.ink = fill.ink;
  }
  if (isRecord(texture)) {
    const { target, ...layer } = texture;
    if (target === "window" || target === "card") put(target, "texture", layer);
  }

  return {
    ...value,
    shape,
    ...(Object.keys(surfaces).length ? { surfaces } : {}),
    ...(value.window === undefined && window !== undefined ? { window } : {}),
  };
}

export const appearanceThemeSurfacesStep: DataStep = {
  id: "settings.theme-surface-roles",
  async run(root, { ids }): Promise<Result<void>> {
    const folder = join(root, "themes");
    try {
      const directory = await lstat(folder).catch((failure: unknown) => {
        if (errorCode(failure) !== "ENOENT") throw failure;
        return undefined;
      });
      if (!directory?.isDirectory()) return ok(undefined);
      for (const name of await readdir(folder)) {
        const file = await readStoredTheme(folder, name);
        if (file === undefined) continue;
        const next = migrateThemeSurfaces(file.value);
        if (next === undefined) continue;
        await replaceTheme(
          file,
          join(folder, `.${ids.newId("tmp")}.tmp`),
          next,
        );
      }
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "theme file의 옛 shape 값을 surface role로 옮기지 못했다",
      });
    }
  },
};
