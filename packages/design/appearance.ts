// The same CSS generator is used by main, the gallery, and tests so every document shares pane and theme styles.
import { isHex6, isHexColor } from "./color.ts";
import { flatten, tokenVar } from "./flatten.ts";
import {
  appearancePresets,
  fontStacks,
  type TokenOverride,
} from "./presets.ts";
import {
  isFontName,
  type ThemeFonts,
  themeShapeVars,
  themeSurfaceVars,
  type WallpaperImages,
} from "./theme-style.ts";
import {
  accentColors,
  BUILT_IN_THEMES,
  type ColorTheme,
  DEFAULT_COLORS,
  DEFAULT_THEMES,
  isThemeId,
  type Mode,
  pickTheme,
  THEME_PATHS,
} from "./themes.ts";
import { tokens } from "./tokens.ts";

export type { WallpaperImages } from "./theme-style.ts";
export { isFontName, isWallpaperUrl } from "./theme-style.ts";

export const MODES = ["light", "dark", "system"] as const;
/** accent 값이 이것이면 theme에 적힌 accent를 쓴다. 아니면 `#rrggbb`다. */
export const ACCENT_FROM_THEME = "theme";
export const FONTS = ["theme", "pretendard", "system", "custom"] as const;
export const CODE_FONTS = [
  "theme",
  "jetbrains-mono",
  "system",
  "custom",
] as const;
/** ui는 UI 글꼴(`font`)을 따른다. */
export const READING_FONTS = ["theme", "ui", "serif", "custom"] as const;
/** 글꼴마다 고르는 본문 굵기(CSS font-weight). 강조·제목 굵기는 바뀌지 않는다. */
export const FONT_WEIGHTS = [
  "100",
  "200",
  "300",
  "400",
  "500",
  "600",
  "700",
  "800",
  "900",
] as const;

export type AppearanceMode = (typeof MODES)[number];
export type Font = (typeof FONTS)[number];
export type CodeFont = (typeof CODE_FONTS)[number];
export type ReadingFont = (typeof READING_FONTS)[number];
export type FontWeight = (typeof FONT_WEIGHTS)[number];
export type TextSize = keyof typeof appearancePresets.textSize;
export type Density = keyof typeof appearancePresets.density;

export const TEXT_SIZES = Object.keys(appearancePresets.textSize) as TextSize[];
export const DENSITIES = Object.keys(appearancePresets.density) as Density[];

/** 화면 모양 열다섯 값. 문서 읽기 폭은 문서가 따로 읽어서 여기 없다. */
export interface Appearance {
  readonly mode: AppearanceMode;
  /** light 모드에서 쓰는 theme id. 목록에 없으면 기본 theme이다. */
  readonly light_theme: string;
  readonly dark_theme: string;
  /** `theme`이거나 `#rrggbb`. */
  readonly accent: string;
  readonly font: Font;
  /** font가 custom일 때 설치된 글꼴 이름. */
  readonly font_custom: string;
  readonly font_weight: FontWeight;
  readonly code_font: CodeFont;
  readonly code_font_custom: string;
  readonly code_font_weight: FontWeight;
  /** 문서와 대화 본문의 글꼴. */
  readonly reading_font: ReadingFont;
  readonly reading_font_custom: string;
  /** reading_font가 ui면 쓰지 않고 font_weight를 따른다. */
  readonly reading_font_weight: FontWeight;
  readonly text_size: TextSize;
  readonly density: Density;
}

export const APPEARANCE_DEFAULTS: Appearance = {
  mode: "system",
  light_theme: DEFAULT_THEMES.light,
  dark_theme: DEFAULT_THEMES.dark,
  accent: ACCENT_FROM_THEME,
  font: "theme",
  font_custom: "",
  font_weight: "400",
  code_font: "theme",
  code_font_custom: "",
  code_font_weight: "400",
  reading_font: "theme",
  reading_font_custom: "",
  reading_font_weight: "400",
  text_size: "default",
  density: "comfortable",
};

function oneOf<T extends string>(
  list: readonly T[],
  value: unknown,
): T | undefined {
  return list.find((item) => item === value);
}

/**
 * 밖에서 온 값을 검사한다. 고르는 값이 목록 밖이면 전체를 거절한다(undefined). Custom 이름이 글꼴 이름
 * 규칙을 어기면 그 이름만 버려 기본 글꼴로 둔다.
 */
export function parseAppearance(input: unknown): Appearance | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const raw = input as Record<string, unknown>;
  const mode = oneOf(MODES, raw.mode);
  const light_theme = isThemeId(raw.light_theme) ? raw.light_theme : undefined;
  const dark_theme = isThemeId(raw.dark_theme) ? raw.dark_theme : undefined;
  const accent =
    raw.accent === ACCENT_FROM_THEME || isHex6(raw.accent)
      ? raw.accent
      : undefined;
  const font = oneOf(FONTS, raw.font);
  const code_font = oneOf(CODE_FONTS, raw.code_font);
  const reading_font = oneOf(READING_FONTS, raw.reading_font);
  const font_weight = oneOf(FONT_WEIGHTS, raw.font_weight);
  const code_font_weight = oneOf(FONT_WEIGHTS, raw.code_font_weight);
  const reading_font_weight = oneOf(FONT_WEIGHTS, raw.reading_font_weight);
  const text_size = oneOf(TEXT_SIZES, raw.text_size);
  const density = oneOf(DENSITIES, raw.density);
  if (
    !mode ||
    !light_theme ||
    !dark_theme ||
    !accent ||
    !font ||
    !code_font ||
    !reading_font ||
    !font_weight ||
    !code_font_weight ||
    !reading_font_weight ||
    !text_size ||
    !density
  )
    return undefined;
  const name = (value: unknown) =>
    typeof value === "string" && isFontName(value) ? value : "";
  return {
    mode,
    light_theme,
    dark_theme,
    accent,
    font,
    font_custom: name(raw.font_custom),
    font_weight,
    code_font,
    code_font_custom: name(raw.code_font_custom),
    code_font_weight,
    reading_font,
    reading_font_custom: name(raw.reading_font_custom),
    reading_font_weight,
    text_size,
    density,
  };
}

function fontVars(
  a: Appearance,
  selected: ThemeFonts | undefined,
): Record<string, string> {
  const uiName =
    a.font === "theme"
      ? selected?.ui
      : a.font === "custom"
        ? a.font_custom
        : undefined;
  const codeName =
    a.code_font === "theme"
      ? selected?.code
      : a.code_font === "custom"
        ? a.code_font_custom
        : undefined;
  const readingName =
    a.reading_font === "theme"
      ? selected?.reading
      : a.reading_font === "custom"
        ? a.reading_font_custom
        : undefined;
  const sans =
    a.font === "system"
      ? fontStacks.sans.system
      : isFontName(uiName)
        ? fontStacks.sans.custom(uiName)
        : tokens.font.sans;
  const mono =
    a.code_font === "system"
      ? fontStacks.mono.system
      : isFontName(codeName)
        ? fontStacks.mono.custom(codeName)
        : tokens.font.mono;
  const reading =
    a.reading_font === "serif"
      ? fontStacks.reading.serif
      : isFontName(readingName)
        ? fontStacks.reading.custom(readingName)
        : sans;
  const followsUi =
    a.reading_font === "ui" ||
    (a.reading_font === "theme" && !isFontName(readingName));
  return {
    "--font-sans": sans,
    "--font-mono": mono,
    "--font-reading": reading,
    "--font-weight-regular":
      oneOf(FONT_WEIGHTS, a.font_weight) ?? APPEARANCE_DEFAULTS.font_weight,
    "--font-weight-mono":
      oneOf(FONT_WEIGHTS, a.code_font_weight) ??
      APPEARANCE_DEFAULTS.code_font_weight,
    "--font-weight-reading":
      oneOf(FONT_WEIGHTS, followsUi ? a.font_weight : a.reading_font_weight) ??
      APPEARANCE_DEFAULTS.reading_font_weight,
  };
}

function modeTheme(
  a: Appearance,
  mode: Mode,
  themes: readonly ColorTheme[],
): ColorTheme {
  return pickTheme(
    themes,
    mode === "light" ? a.light_theme : a.dark_theme,
    mode,
  );
}

/** 한 모드의 색: 고른 theme에 accent를 덮은 것. */
export function modeColors(
  a: Appearance,
  mode: Mode,
  themes: readonly ColorTheme[] = BUILT_IN_THEMES,
): Record<string, string> {
  const theme = modeTheme(a, mode, themes);
  return colorsWithAccent(theme, a.accent);
}

function colorsWithAccent(
  theme: ColorTheme,
  accent: string,
): Record<string, string> {
  return {
    ...theme.colors,
    ...(isHex6(accent) ? accentColors(accent, theme.colors, theme.mode) : {}),
  };
}

function modeVars(
  a: Appearance,
  theme: ColorTheme,
  images: WallpaperImages | undefined,
): Record<string, string> {
  const { mode, shape, surfaces, states, fonts } = theme;
  const withAccent = colorsWithAccent(theme, a.accent);
  const vars: Record<string, string> = {};
  for (const path of THEME_PATHS) {
    const color = withAccent[path];
    vars[tokenVar(path.split("."))] = isHexColor(color)
      ? color
      : DEFAULT_COLORS[mode][path]!;
  }
  const surfaceVars = themeSurfaceVars(surfaces, states, mode, images);
  const cardColor = surfaces.card?.color ?? vars["--color-surface-base"];
  const translucentCard =
    (cardColor?.length === 9 && cardColor.slice(-2).toLowerCase() !== "ff") ||
    Number(surfaceVars["--role-card-opacity"]) < 1;
  // An overlay can sit over text even when the underlying card is clear.
  if (translucentCard && surfaces.floating?.blur === undefined) {
    surfaceVars["--role-floating-backdrop"] = "blur(16px)";
  }
  return {
    ...vars,
    ...themeShapeVars(shape, images, a.accent === ACCENT_FROM_THEME),
    ...surfaceVars,
    "--float-surface-role": translucentCard ? "floating" : "card",
    ...fontVars(a, fonts),
  };
}

/**
 * 기본이 아닌 선택만 token을 덮어쓰는 CSS. 모두 기본이면 빈 문자열이다. light 블록은 light theme의 색·모양과
 * 글꼴·크기·밀도, dark 블록은 dark theme의 색·모양이다. `themes`는 고를 수 있는 theme(내장과 theme file)이고,
 * `images`는 창 바탕 그림의 주소를 준다(없으면 그림 없이 gradient만).
 * tokens.css와 같은 구조(기본 → data-theme=dark → OS가 dark이고 data-theme≠light)이고, 그 규칙보다
 * 선택자 우선순위가 한 칸 높아 문서 안 stylesheet 순서와 상관없이 이긴다. 그래서 light 블록의 값은 dark에서도
 * 이긴다: 한 모드에서라도 바뀐 변수는 두 블록에 다 쓴다.
 */
export function appearanceCss(
  a: Appearance,
  themes: readonly ColorTheme[] = BUILT_IN_THEMES,
  images?: WallpaperImages,
): string {
  const parts: TokenOverride[] = [
    appearancePresets.textSize[a.text_size],
    appearancePresets.density[a.density],
  ];
  const merged = new Map<string, string>();
  for (const part of parts) {
    for (const token of flatten(part)) merged.set(token.name, token.light);
  }
  const light = modeVars(a, modeTheme(a, "light", themes), images);
  const dark = modeVars(a, modeTheme(a, "dark", themes), images);
  const lightDefault = modeVars(
    APPEARANCE_DEFAULTS,
    modeTheme(APPEARANCE_DEFAULTS, "light", BUILT_IN_THEMES),
    undefined,
  );
  const darkDefault = modeVars(
    APPEARANCE_DEFAULTS,
    modeTheme(APPEARANCE_DEFAULTS, "dark", BUILT_IN_THEMES),
    undefined,
  );
  const changed = Object.keys(light).filter(
    (name) =>
      light[name] !== lightDefault[name] || dark[name] !== darkDefault[name],
  );
  const base = [
    ...changed.map((name) => `  ${name}: ${light[name]};`),
    ...[...merged].map(([name, value]) => `  ${name}: ${value};`),
  ];
  const darkLines = changed.map((name) => `  ${name}: ${dark[name]};`);
  return [
    ...(base.length ? ["html:root {", ...base, "}"] : []),
    ...(darkLines.length
      ? [
          'html[data-theme="dark"] {',
          ...darkLines,
          "}",
          "@media (prefers-color-scheme: dark) {",
          '  html:root:not([data-theme="light"]) {',
          ...darkLines.map((line) => `  ${line}`),
          "  }",
          "}",
        ]
      : []),
  ].join("\n");
}
