import { isHexColor } from "./color.ts";
import {
  roleName,
  roleTokens,
  STATE_STRENGTHS,
  type SurfaceRole,
  type SurfaceState,
  surfaceRoleKeys,
} from "./surface-roles.ts";
import { tokens } from "./tokens.ts";

export const SHAPE_LIMITS = {
  radius: { min: 0, max: 1.5 },
  opacity: { min: 0.4, max: 1 },
  blur: { min: 0, max: 40 },
  offset: { min: -32, max: 32 },
  spread: { min: -32, max: 32 },
  shadowBlur: { min: 0, max: 48 },
  shadowLayers: { min: 0, max: 6 },
  borderWidth: { min: 0, max: 4 },
  angle: { min: 0, max: 360 },
  gradient: { min: 2, max: 4 },
  textureOpacity: { min: 0, max: 1 },
  textBlur: { min: 0, max: 32 },
  tint: { min: 0, max: 1 },
} as const;

const SIDES = ["top", "right", "bottom", "left"] as const;
const ROLES = surfaceRoleKeys.map(roleName);
const STATES = Object.keys(STATE_STRENGTHS) as SurfaceState[];
const FONT_ROLES = ["ui", "code", "reading"] as const;
export const TEXTURE_BLEND_MODES = [
  "normal",
  "multiply",
  "screen",
  "overlay",
  "soft-light",
] as const;

export type ThemeFonts = Readonly<
  Partial<Record<(typeof FONT_ROLES)[number], string>>
>;

interface ThemeShadow {
  readonly x: number;
  readonly y: number;
  readonly blur: number;
  readonly spread: number;
  readonly color: string;
  readonly inset?: boolean;
}

type ThemeBorder = Readonly<Partial<Record<(typeof SIDES)[number], string>>> & {
  readonly width: number;
};

interface ThemeFill {
  readonly gradient: readonly string[];
  readonly angle?: number;
}

type ThemeTexture = (
  | { readonly image: string; readonly pattern?: never }
  | { readonly pattern: "scanlines"; readonly image?: never }
) & {
  readonly opacity: number;
  readonly blend: (typeof TEXTURE_BLEND_MODES)[number];
};

export interface ThemeSurface {
  readonly color?: string;
  readonly opacity?: number;
  readonly blur?: number;
  readonly elevation?: readonly ThemeShadow[];
  readonly border?: ThemeBorder;
  readonly fill?: ThemeFill;
  readonly texture?: ThemeTexture;
}

export type ThemeSurfaces = Readonly<
  Partial<Record<SurfaceRole, ThemeSurface>>
>;
export type ThemeStates = Readonly<Partial<Record<SurfaceState, number>>>;

export interface ThemeShape {
  readonly radius?: number;
  readonly ink?: ThemeFill;
  readonly wallpaper?: Partial<ThemeFill> & { readonly image?: string };
  readonly text?: { readonly color: string; readonly blur: number };
}

export interface ThemeWindow {
  readonly material: "none" | "glass";
  readonly tint: number;
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function inRange(
  value: unknown,
  limit: { readonly min: number; readonly max: number },
): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= limit.min &&
    value <= limit.max
  );
}

// These values become CSS in app guests as well as shell documents.
const FONT_NAME = /^[\p{L}\p{N} _-]{1,64}$/u;
const IMAGE_FILE =
  /^[A-Za-z0-9_][A-Za-z0-9_ .-]{0,63}\.(?:png|jpe?g|webp|gif)$/i;
const WALLPAPER_URL =
  /^lophn-shell:\/\/desktop\/themes\/[A-Za-z0-9_.%-]+\?v=[0-9]+-[0-9]+$/;

export function isFontName(value: unknown): value is string {
  return (
    typeof value === "string" && value.trim() !== "" && FONT_NAME.test(value)
  );
}

export function isImageFile(value: unknown): value is string {
  return typeof value === "string" && IMAGE_FILE.test(value);
}

export function isWallpaperUrl(value: unknown): value is string {
  return typeof value === "string" && WALLPAPER_URL.test(value);
}

function keysAllowed(
  value: Record<string, unknown>,
  allowed: readonly string[],
): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isGradient(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    inRange(value.length, SHAPE_LIMITS.gradient) &&
    [...value].every(isHexColor)
  );
}

function isFill(value: unknown): value is ThemeFill {
  return (
    isObject(value) &&
    isGradient(value.gradient) &&
    (value.angle === undefined || inRange(value.angle, SHAPE_LIMITS.angle)) &&
    keysAllowed(value, ["gradient", "angle"])
  );
}

function isWallpaper(
  value: unknown,
): value is NonNullable<ThemeShape["wallpaper"]> {
  return (
    isObject(value) &&
    (value.image !== undefined || value.gradient !== undefined) &&
    (value.image === undefined || isImageFile(value.image)) &&
    (value.gradient === undefined || isGradient(value.gradient)) &&
    (value.angle === undefined || inRange(value.angle, SHAPE_LIMITS.angle)) &&
    keysAllowed(value, ["image", "gradient", "angle"])
  );
}

function isShadow(value: unknown): value is ThemeShadow {
  return (
    isObject(value) &&
    inRange(value.x, SHAPE_LIMITS.offset) &&
    inRange(value.y, SHAPE_LIMITS.offset) &&
    inRange(value.blur, SHAPE_LIMITS.shadowBlur) &&
    inRange(value.spread, SHAPE_LIMITS.spread) &&
    isHexColor(value.color) &&
    (value.inset === undefined || typeof value.inset === "boolean") &&
    keysAllowed(value, ["x", "y", "blur", "spread", "color", "inset"])
  );
}

function isElevation(value: unknown): value is readonly ThemeShadow[] {
  return (
    Array.isArray(value) &&
    inRange(value.length, SHAPE_LIMITS.shadowLayers) &&
    [...value].every(isShadow)
  );
}

function isBorder(value: unknown): value is ThemeBorder {
  return (
    isObject(value) &&
    inRange(value.width, SHAPE_LIMITS.borderWidth) &&
    SIDES.every(
      (side) => value[side] === undefined || isHexColor(value[side]),
    ) &&
    keysAllowed(value, ["width", ...SIDES])
  );
}

function isTexture(value: unknown): value is ThemeTexture {
  return (
    isObject(value) &&
    inRange(value.opacity, SHAPE_LIMITS.textureOpacity) &&
    TEXTURE_BLEND_MODES.some((mode) => mode === value.blend) &&
    ((value.pattern === "scanlines" && value.image === undefined) ||
      (value.pattern === undefined && isImageFile(value.image))) &&
    keysAllowed(value, ["image", "pattern", "opacity", "blend"])
  );
}

function isText(value: unknown): value is NonNullable<ThemeShape["text"]> {
  return (
    isObject(value) &&
    isHexColor(value.color) &&
    inRange(value.blur, SHAPE_LIMITS.textBlur) &&
    keysAllowed(value, ["color", "blur"])
  );
}

export function isThemeWindow(value: unknown): value is ThemeWindow {
  return (
    isObject(value) &&
    (value.material === "none" || value.material === "glass") &&
    inRange(value.tint, SHAPE_LIMITS.tint) &&
    keysAllowed(value, ["material", "tint"])
  );
}

function parseRoles<K extends string, V>(
  value: Record<string, unknown>,
  roles: readonly K[],
  valid: (entry: unknown) => entry is V,
  bad: (role: string) => void,
): Partial<Record<K, V>> {
  const parsed: Partial<Record<K, V>> = {};
  for (const [key, entry] of Object.entries(value)) {
    const role = roles.find((role) => role === key);
    if (role !== undefined && valid(entry)) parsed[role] = entry;
    else bad(key);
  }
  return parsed;
}

export function parseThemeFonts(
  value: unknown,
  bad: (field: string) => void,
): ThemeFonts {
  if (!isObject(value)) return {};
  return parseRoles(value, FONT_ROLES, isFontName, bad);
}

export function parseThemeShape(
  raw: unknown,
  bad: (field: string) => void = () => {},
): ThemeShape {
  if (!isObject(raw)) return {};
  const shape: { -readonly [K in keyof ThemeShape]: ThemeShape[K] } = {};
  for (const [field, value] of Object.entries(raw)) {
    switch (field) {
      case "radius":
        if (inRange(value, SHAPE_LIMITS.radius)) shape.radius = value;
        else bad(field);
        break;
      case "ink":
        if (isFill(value)) shape.ink = value;
        else bad(field);
        break;
      case "wallpaper":
        if (isWallpaper(value)) shape.wallpaper = value;
        else bad(field);
        break;
      case "text":
        if (isText(value)) shape.text = value;
        else bad(field);
        break;
      default:
        bad(field);
    }
  }
  return shape;
}

export function parseThemeSurfaces(
  raw: unknown,
  bad: (field: string) => void = () => {},
): ThemeSurfaces {
  if (!isObject(raw)) return {};
  const surfaces: Partial<Record<SurfaceRole, ThemeSurface>> = {};
  for (const [key, entry] of Object.entries(raw)) {
    const role = ROLES.find((candidate) => candidate === key);
    if (role === undefined || !isObject(entry)) {
      bad(key);
      continue;
    }
    const surface: { -readonly [K in keyof ThemeSurface]: ThemeSurface[K] } =
      {};
    for (const [field, value] of Object.entries(entry)) {
      switch (field) {
        case "color":
          if (isHexColor(value)) surface.color = value;
          else bad(`${role}.${field}`);
          break;
        case "opacity":
        case "blur":
          if (inRange(value, SHAPE_LIMITS[field])) surface[field] = value;
          else bad(`${role}.${field}`);
          break;
        case "elevation":
          if (isElevation(value)) surface.elevation = value;
          else bad(`${role}.${field}`);
          break;
        case "border":
          if (isBorder(value)) surface.border = value;
          else bad(`${role}.${field}`);
          break;
        case "fill":
          if (isFill(value)) surface.fill = value;
          else bad(`${role}.${field}`);
          break;
        case "texture":
          if (isTexture(value)) surface.texture = value;
          else bad(`${role}.${field}`);
          break;
        default:
          bad(`${role}.${field}`);
      }
    }
    surfaces[role] = surface;
  }
  return surfaces;
}

export function parseThemeStates(
  raw: unknown,
  bad: (field: string) => void = () => {},
): ThemeStates {
  if (!isObject(raw)) return {};
  return parseRoles(
    raw,
    STATES,
    (value): value is number => inRange(value, { min: 0, max: 1 }),
    bad,
  );
}

export function inheritThemeSurfaces(
  parent: ThemeSurfaces,
  own: ThemeSurfaces,
): ThemeSurfaces {
  const inherited = { ...parent };
  for (const role of ROLES) {
    if (own[role] !== undefined)
      inherited[role] = { ...parent[role], ...own[role] };
  }
  return inherited;
}

export type WallpaperImages = (file: string) => string | undefined;

function imageValue(
  file: string | undefined,
  images: WallpaperImages | undefined,
): string | undefined {
  if (file === undefined) return undefined;
  const address = images?.(file);
  return isWallpaperUrl(address) &&
    address.startsWith(
      `lophn-shell://desktop/themes/${encodeURIComponent(file)}?v=`,
    )
    ? `url("${address}")`
    : undefined;
}

function gradientValue(
  fill: Partial<ThemeFill> | undefined,
): string | undefined {
  if (fill?.gradient === undefined) return undefined;
  return `linear-gradient(${fill.angle ?? 180}deg, ${fill.gradient.join(", ")})`;
}

function fadeImage(image: string, transparency: number): string {
  return `-webkit-cross-fade(${image}, linear-gradient(transparent, transparent), ${transparency}%)`;
}

function shadowValue(shadow: ThemeShadow): string {
  const { x, y, blur, spread, color, inset } = shadow;
  return `${inset ? "inset " : ""}${x}px ${y}px ${blur}px ${spread}px ${color}`;
}

function borderShadows(border: ThemeBorder | undefined): string[] {
  if (border === undefined || border.width === 0) return [];
  const { width, top, right, bottom, left } = border;
  const colors = [top, right, bottom, left].map(
    (color) => color ?? "var(--color-border-base)",
  );
  if (colors.every((color) => color === colors[0])) {
    return [`inset 0 0 0 ${width}px ${colors[0]}`];
  }
  const offsets = [
    [0, width],
    [-width, 0],
    [0, -width],
    [width, 0],
  ];
  return offsets.map(([x, y], i) => `inset ${x}px ${y}px 0 ${colors[i]}`);
}

const RADIUS_STEPS = ["xs", "sm", "md", "lg", "xl"] as const;
function textureValue(
  texture: ThemeTexture | undefined,
  images: WallpaperImages | undefined,
): string | undefined {
  if (texture === undefined || texture.opacity === 0) return undefined;
  if (texture.pattern === "scanlines") {
    return `repeating-linear-gradient(0deg, rgb(0 0 0 / ${texture.opacity}) 0 1px, transparent 1px 4px)`;
  }
  const image = imageValue(texture.image, images);
  if (image === undefined || texture.opacity === 1) return image;
  return fadeImage(image, (1 - texture.opacity) * 100);
}

export function themeShapeVars(
  raw: ThemeShape,
  images: WallpaperImages | undefined,
  themeAccent: boolean,
): Record<string, string> {
  const shape = parseThemeShape(raw);
  const vars: Record<string, string> = {};
  for (const step of RADIUS_STEPS) {
    const base = tokens.radius[step];
    vars[`--radius-${step}`] =
      shape.radius === undefined
        ? base
        : `${Math.round(Number.parseFloat(base) * shape.radius)}px`;
  }
  const ink = themeAccent ? gradientValue(shape.ink) : undefined;
  vars["--theme-ink-fill"] = ink ?? "none";
  vars["--theme-ink-fill-hover"] =
    ink === undefined ? "none" : fadeImage(ink, 30);
  vars["--window-wallpaper"] =
    [imageValue(shape.wallpaper?.image, images), gradientValue(shape.wallpaper)]
      .filter(Boolean)
      .join(", ") || tokens.window.wallpaper;
  vars["--theme-text-glow"] =
    shape.text === undefined
      ? "none"
      : `0 0 ${shape.text.blur}px ${shape.text.color}`;
  return vars;
}

export function themeSurfaceVars(
  rawSurfaces: ThemeSurfaces,
  rawStates: ThemeStates,
  mode: "light" | "dark",
  paletteCardColor: string,
  images: WallpaperImages | undefined,
): Record<string, string> {
  const surfaces = parseThemeSurfaces(rawSurfaces);
  const states = parseThemeStates(rawStates);
  const cardColor = surfaces.card?.color ?? paletteCardColor;
  const glassCard =
    (surfaces.card?.opacity ?? 1) < 1 ||
    (cardColor.length === 9 && cardColor.slice(-2).toLowerCase() !== "ff");
  const vars: Record<string, string> = {};

  for (const key of surfaceRoleKeys) {
    const role = roleName(key);
    const prefix = `--role-${role}`;
    const surface = surfaces[role];
    const defaults = roleTokens[key];
    // The host already paints a translucent card underneath its sticky header.
    const glassHeader = role === "card-header" && glassCard;
    const defaultOpacity =
      surface?.color !== undefined ? "1" : glassHeader ? "0" : defaults.opacity;
    const drop =
      role === "floating"
        ? tokens.shadow.popover[mode]
        : role === "panel"
          ? tokens.shadow.dialog[mode]
          : undefined;
    const layers =
      surface?.elevation?.map(shadowValue) ??
      (drop === undefined
        ? []
        : [
            surface?.border === undefined
              ? drop
              : drop.split(", 0 0 0 1px ")[0]!,
          ]);
    layers.unshift(...borderShadows(surface?.border));
    const texture = textureValue(surface?.texture, images);
    vars[`${prefix}-color`] = surface?.color ?? defaults.color;
    vars[`${prefix}-opacity`] = surface?.opacity?.toString() ?? defaultOpacity;
    vars[`${prefix}-backdrop`] =
      surface?.blur === undefined
        ? defaults.backdrop
        : surface.blur === 0
          ? "none"
          : `blur(${surface.blur}px)`;
    vars[`${prefix}-fill`] =
      gradientValue(surface?.fill) ?? (glassHeader ? "none" : defaults.fill);
    vars[`${prefix}-texture`] =
      surface?.texture === undefined && !glassHeader
        ? defaults.texture
        : (texture ?? "none");
    vars[`${prefix}-blend`] = surface?.texture?.blend ?? defaults.blend;
    vars[`${prefix}-border`] =
      surface?.border === undefined ? defaults.border : "transparent";
    const elevation =
      layers.length > 0
        ? layers.join(", ")
        : surface?.elevation !== undefined || surface?.border !== undefined
          ? "none"
          : defaults.elevation;
    vars[`${prefix}-elevation`] = elevation;
    if (role === "floating") vars["--shadow-popover"] = elevation;
    if (role === "panel") vars["--shadow-dialog"] = elevation;
  }
  vars["--role-segment-thumb-color"] =
    surfaces.segment?.color === undefined
      ? roleTokens.segmentThumbColor
      : "color-mix(in srgb, var(--role-segment-color) calc((1 - var(--state-selected-strength)) * 100%), var(--color-text-primary))";
  for (const state of STATES) {
    vars[`--state-${state}-strength`] = String(
      states[state] ?? STATE_STRENGTHS[state],
    );
  }

  return vars;
}
