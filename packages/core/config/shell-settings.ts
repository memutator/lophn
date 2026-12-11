// shell의 화면 설정 선언. 화면의 이름과 설명 문구는 settingWordingKey가 key에서 만들고, 여기 description은
// `lophn settings get`과 agent가 읽는 영어 설명이다.
// 고르는 값의 목록과 뜻 검사는 shell과 같은 규칙을 쓴다: 모양은 packages/design(appearance, themes),
// 단축키는 packages/protocol/shell/keybindings.ts다. 그래서 틀린 값은 바꾼 쪽이 그 자리에서 이유를 받는다.
// shell은 CSS를 만들 때 같은 규칙으로 한 번 더 검사한다(앱 화면에 들어가는 CSS의 경계다).
import { z } from "zod";
import {
  ACCENT_FROM_THEME,
  APPEARANCE_DEFAULTS,
  CODE_FONTS,
  DENSITIES,
  FONT_WEIGHTS,
  FONTS,
  isFontName,
  MODES,
  READING_FONTS,
  TEXT_SIZES,
} from "../../design/appearance.ts";
import {
  type BrokenReason,
  BUILT_IN_THEMES,
  isThemeId,
  loadThemes,
  type Mode,
  SHAPE_LIMITS,
  TEXTURE_BLEND_MODES,
  THEME_PATHS,
  type ThemeProblem,
  type Themes,
} from "../../design/themes.ts";
import { idSchema } from "../../protocol/base/ids.ts";
import {
  declareSetting,
  declareSettingFolder,
  type SettingIssue,
  type SettingsView,
  THEME_ENTRY_MAX_BYTES,
} from "../../protocol/config/mod.ts";
import {
  remoteAddressesSchema,
  remoteDeviceSchema,
} from "../../protocol/remote/frames.ts";
import { BROWSER_SHARE_SETTING } from "../../protocol/secrets/browser-vault.ts";
import {
  BROWSER_SEARCH_ENGINE_CUSTOM_SETTING,
  BROWSER_SEARCH_ENGINE_SETTING,
  CUSTOM_SEARCH_URL_MAX,
  DEFAULT_SEARCH_ENGINE,
  isValidCustomSearchUrl,
  SEARCH_ENGINE_IDS,
} from "../../protocol/shell/browser-search.ts";
import {
  bindingId,
  isChordText,
  KEYBINDINGS,
  parseBindingId,
} from "../../protocol/shell/keybindings.ts";

const reject = (message: string): SettingIssue => ({
  level: "reject",
  message,
});
const note = (message: string): SettingIssue => ({ level: "note", message });
const oneOf = <T extends string>(list: readonly T[]) =>
  z.enum(list as readonly [T, ...T[]]);

const modeSetting = declareSetting({
  key: "shell.mode",
  type: oneOf(MODES),
  default: "system",
  description:
    "Light or dark. `system` follows the OS. The mode picks which of shell.light_theme and shell.dark_theme is shown.",
});

const BROKEN_THEME: Readonly<Record<BrokenReason, string>> = {
  bad_id: "the id must be lowercase letters, digits and `-` (1 to 64)",
  too_large: `the theme is larger than ${THEME_ENTRY_MAX_BYTES / 1024} KB`,
  not_json: "the theme is not JSON",
  bad_shape:
    "the file is wrong: name is nonblank text up to 64, mode is light or dark, extends is a theme id, colors and shape are objects",
  no_mode: "give `mode` (light or dark) or `extends` (a theme id)",
  unknown_extends: "`extends` names a theme that does not exist",
  extends_cycle: "`extends` loops back to this theme",
  id_taken: "a built-in theme already has this id",
};

function problemText(problem: ThemeProblem): string {
  switch (problem.kind) {
    case "unknown_path":
      return `colors.${problem.path} is not a color token and was ignored`;
    case "bad_value":
      return `colors.${problem.path} is not a hex color and was ignored`;
    case "bad_shape":
      return `shape.${problem.field} is unknown or out of range and was ignored`;
    case "bad_style":
      return `${problem.path} is unknown or out of range and was ignored`;
    case "bad_font":
      return `fonts.${problem.field} is unknown or is not a font family name and was ignored`;
    case "contrast":
      return `low contrast: ${problem.foreground} on ${problem.background} is ${problem.ratio.toFixed(2)}:1, needs ${problem.minimum}:1`;
  }
}

// 색 theme. 항목 하나가 한 모드의 theme이고 `<data root>/themes/<id>.json`이다. 모양과 상속은 design의 loadThemes가 본다.
// 쓸 수 없는 theme은 거절하고, 버린 색과 모자란 대비는 쓰되 알린다(사람이 일부러 적은 색을 막지 않는다).
export const themesSetting = declareSettingFolder({
  key: "shell.themes",
  folder: "themes",
  maxBytes: THEME_ENTRY_MAX_BYTES,
  type: z.record(z.string(), z.json()),
  description:
    "Themes the person or an agent added. One entry is one theme for one mode: " +
    "Use name, mode, extends, colors, fonts, shape, surfaces, states and window. Give mode (light or dark) or extends (a theme id). Unspecified values inherit from the parent or the mode defaults. Theme font families (ui, code, reading) apply when the corresponding font setting is theme. Hex is #rgb, #rrggbb or #rrggbbaa. " +
    "The surface roles are window (wallpaper base), chrome (sidebar, tab strip, title bar), card (content host), card-header (headers above scrolling content), inset (code and tool output), field (text input and select trigger), raised (secondary buttons), chip (badges, tags, keyboard labels), segment (segmented controls), floating (menus, popovers, palette, tooltips, toasts) and panel (dialogs, Status and permissions). " +
    `Each surface accepts color (hex), opacity ${SHAPE_LIMITS.opacity.min}-${SHAPE_LIMITS.opacity.max}, blur ${SHAPE_LIMITS.blur.min}-${SHAPE_LIMITS.blur.max} px, fill, texture, border and elevation. Field, floating and panel enforce minimum opacity. A card-header sits above scrolling content and paints nothing by default, so the card shows through; a header color, opacity, fill, texture or blur in the theme paints the header. ` +
    `Fill is { gradient: [${SHAPE_LIMITS.gradient.min} to ${SHAPE_LIMITS.gradient.max} hex], angle?: ${SHAPE_LIMITS.angle.min} to ${SHAPE_LIMITS.angle.max} }. Texture is { image: <filename> or pattern: "scanlines", opacity: 0 to 1, blend: one of ${TEXTURE_BLEND_MODES.join(", ")} }. ` +
    `Border is { width: 0 to ${SHAPE_LIMITS.borderWidth.max} px, top?: <hex>, right?: <hex>, bottom?: <hex>, left?: <hex> }. Elevation is an array of up to ${SHAPE_LIMITS.shadowLayers.max} shadows { x, y, blur, spread, color, inset? }. x, y and spread are -32 to 32 px, blur is 0 to ${SHAPE_LIMITS.shadowBlur.max} px. An empty array removes the role's elevation. ` +
    "States sets the layer strengths for hover, pressed, selected and disabled from 0 to 1. " +
    `Shape accepts radius (corner scale 0 to ${SHAPE_LIMITS.radius.max}), ink (a fill for primary buttons), text ({ color: <hex>, blur: 0 to ${SHAPE_LIMITS.textBlur.max} px }) and wallpaper ({ image?: <filename>, gradient?: [2 to 4 hex], angle?: 0 to 360 }). ` +
    'Window is { material: "none" or "glass", tint: 0 to 1 }. Give glass themes a wallpaper for systems without glass. Images are PNG, JPEG, WebP or GIF files up to 8 MiB directly in the themes folder. ' +
    "Setting an entry answers with notes for ignored values and low contrast pairs. " +
    "After editing a theme, open the wireframes gallery at #/theme-surface-matrix, load the theme JSON and its custom parent files, then inspect and capture the conversation, terminal, sticky header, Status, menus and sidebar before sharing the theme. " +
    "To go back, set shell.light_theme or shell.dark_theme to a built-in theme; the file stays. " +
    "To use a theme set shell.light_theme or shell.dark_theme to its id. " +
    `Built-in theme ids (usable in extends, not as an entry id): ${BUILT_IN_THEMES.map((theme) => `${theme.id} (${theme.mode})`).join(", ")}. ` +
    `Color tokens: ${THEME_PATHS.join(", ")}.`,
  check(_value, view, id): readonly SettingIssue[] {
    const themes = themesOf(view);
    const broken = themes.broken.find((one) => one.id === id);
    if (broken !== undefined) return [reject(BROKEN_THEME[broken.reason])];
    const theme = themes.list.find((one) => one.id === id);
    return (theme?.problems ?? []).map((problem) => note(problemText(problem)));
  },
});

function themesOf(view: SettingsView): Themes {
  return loadThemes(
    Object.entries(view.entries(themesSetting)).map(([id, value]) => ({
      id,
      text: JSON.stringify(value),
    })),
  );
}

// 고른 theme이 있고 그 모드의 것인지 본다. file을 손으로 지워 없어진 id는 shell이 기본 theme으로 그린다.
const themeCheck =
  (mode: Mode) =>
  (id: string, view: SettingsView): readonly SettingIssue[] => {
    const list = themesOf(view).list.filter((theme) => theme.mode === mode);
    return list.some((theme) => theme.id === id)
      ? []
      : [
          reject(
            `no ${mode} theme has the id ${id}. ${mode} themes: ${list.map((theme) => theme.id).join(", ")}`,
          ),
        ];
  };
const themeId = z.string().refine(isThemeId);
const lightThemeSetting = declareSetting({
  key: "shell.light_theme",
  type: themeId,
  default: "warm-light",
  description:
    "The color theme used in light mode: the id of a built-in light theme or of a shell.themes entry whose mode is light.",
  check: themeCheck("light"),
});
const darkThemeSetting = declareSetting({
  key: "shell.dark_theme",
  type: themeId,
  default: "warm-dark",
  description:
    "The color theme used in dark mode: the id of a built-in dark theme or of a shell.themes entry whose mode is dark.",
  check: themeCheck("dark"),
});

// `theme`이면 고른 theme의 accent, 아니면 사람이 고른 색 하나다. 나머지 색은 shell이 대비에 맞춰 만든다.
const accentSetting = declareSetting({
  key: "shell.accent",
  type: z.union([
    z.literal(ACCENT_FROM_THEME),
    z.string().regex(/^#[0-9a-fA-F]{6}$/),
  ]),
  default: ACCENT_FROM_THEME,
  description:
    "The accent color (primary buttons, focus ring, selection). `theme` uses the accent of the chosen theme; a #rrggbb color overrides it, and lophn shifts its lightness to keep contrast.",
});

const linuxGlassSetting = declareSetting({
  key: "shell.linux_glass",
  type: z.boolean(),
  default: false,
  description:
    "Allow glass themes to use transparent desktop windows on Linux. Restart lophn to apply. Blur depends on the compositor.",
});

// Custom 글꼴 이름은 CSS 문자열에 들어간다. 빈 값은 "고르지 않음"이다.
const fontName = z.string().max(64);
const fontNameCheck = (name: string): readonly SettingIssue[] =>
  name === "" || isFontName(name)
    ? []
    : [
        reject(
          "a font family name is letters, digits, spaces, `-` and `_` (1 to 64)",
        ),
      ];
const CUSTOM_FONT =
  "An installed font family name. It is used when the matching font setting is `custom`; a name that is not installed falls back to the default font.";
const FONT_WEIGHT =
  "The body weight (CSS font-weight) of that font. Emphasis and headings stay bolder.";

const fontSetting = declareSetting({
  key: "shell.font",
  type: oneOf(FONTS),
  default: APPEARANCE_DEFAULTS.font,
  description:
    "The UI font. `theme` follows the selected theme, with Pretendard as the fallback. `custom` uses the family in shell.font_custom.",
});

const fontCustomSetting = declareSetting({
  key: "shell.font_custom",
  type: fontName,
  default: "",
  description: CUSTOM_FONT,
  check: fontNameCheck,
});

const fontWeightSetting = declareSetting({
  key: "shell.font_weight",
  type: oneOf(FONT_WEIGHTS),
  default: "400",
  description: FONT_WEIGHT,
});

const codeFontSetting = declareSetting({
  key: "shell.code_font",
  type: oneOf(CODE_FONTS),
  default: APPEARANCE_DEFAULTS.code_font,
  description:
    "The font of code, the editor and terminals. `theme` follows the selected theme, with JetBrains Mono as the fallback. `custom` uses the family in shell.code_font_custom. New terminals use the new font.",
});

const codeFontCustomSetting = declareSetting({
  key: "shell.code_font_custom",
  type: fontName,
  default: "",
  description: CUSTOM_FONT,
  check: fontNameCheck,
});

const codeFontWeightSetting = declareSetting({
  key: "shell.code_font_weight",
  type: oneOf(FONT_WEIGHTS),
  default: "400",
  description: FONT_WEIGHT,
});

const readingFontSetting = declareSetting({
  key: "shell.reading_font",
  type: oneOf(READING_FONTS),
  default: APPEARANCE_DEFAULTS.reading_font,
  description:
    "The font of documents and agent conversations. `theme` follows the selected theme, with the UI font as the fallback. `ui` follows shell.font, `serif` uses the OS serif, and `custom` uses the family in shell.reading_font_custom.",
});

const readingFontCustomSetting = declareSetting({
  key: "shell.reading_font_custom",
  type: fontName,
  default: "",
  description: CUSTOM_FONT,
  check: fontNameCheck,
});

const readingFontWeightSetting = declareSetting({
  key: "shell.reading_font_weight",
  type: oneOf(FONT_WEIGHTS),
  default: "400",
  description: FONT_WEIGHT,
});

const textSizeSetting = declareSetting({
  key: "shell.text_size",
  type: oneOf(TEXT_SIZES),
  default: "default",
  description: "The size of all text in lophn.",
});

const readingWidthSetting = declareSetting({
  key: "shell.reading_width",
  type: z.enum(["narrow", "default", "wide"]),
  default: "default",
  description: "The column width of documents and agent conversations.",
});

// git_diff 탭의 표시 모드. 탭의 토글이 바꾸고 모든 diff 탭이 같이 따른다.
const diffViewSetting = declareSetting({
  key: "shell.diff_view",
  type: z.enum(["inline", "side-by-side"]),
  default: "inline",
  description:
    "How Source Control diff tabs show changes: one column (`inline`) or old and new side by side (`side-by-side`).",
});

// 같은 file을 여는 viewer가 여럿일 때 사람이 고른 것. 고른 viewer가 지금 없으면(plugin을 껐다) 값은 두고 내장이 연다.
export const fileViewersSetting = declareSetting({
  key: "shell.file_viewers",
  type: z
    .record(z.string().min(1).max(200), z.string().min(1).max(200))
    .refine((value) => Object.keys(value).length <= 200),
  default: {},
  description:
    "Which viewer opens a file when more than one can. { <key>: <viewer id> }: the key is a whole file name (`package.json`, `Dockerfile`) or a lowercase extension without the dot (`md`); " +
    "the file name is looked up first. The viewer id is `builtin:markdown`, `builtin:text`, `builtin:image`, `builtin:pdf`, " +
    "`plugin.<plugin>.<id>` or `app.<app>.<id>`. A key left out opens in the built-in viewer, and so does one whose viewer is not installed or turned on. " +
    "A value replaces the whole setting, so read it first and send back every key.",
});

const densitySetting = declareSetting({
  key: "shell.density",
  type: oneOf(DENSITIES),
  default: "comfortable",
  description:
    "How tightly controls, rows and panes are spaced. `compact` fits more on screen.",
});

// key는 packages/core/terminal-agents/bridge/policy.ts와 packages/shell/main/desktop/terminal-link.ts의 LINK_SETTING_KEYS와
// 같은 글자여야 한다(shell은 core를 import하지 못해 사본을 둔다).
const LINKS =
  "`browser_tab` opens it in a lophn browser tab, `system_browser` in the OS browser.";
const webLinksSetting = declareSetting({
  key: "shell.browser.web_links",
  type: z.enum(["browser_tab", "system_browser"]),
  default: "browser_tab",
  description: `Where a web link clicked in a terminal opens. ${LINKS}`,
});

const localLinksSetting = declareSetting({
  key: "shell.browser.local_links",
  type: z.enum(["browser_tab", "system_browser"]),
  default: "browser_tab",
  description: `Where a localhost link clicked in a terminal opens. ${LINKS}`,
});

const searchEngineSetting = declareSetting({
  key: BROWSER_SEARCH_ENGINE_SETTING,
  type: oneOf(SEARCH_ENGINE_IDS),
  default: DEFAULT_SEARCH_ENGINE,
  description:
    "Search engine used when the person enters a search query in the browser tab address bar. `custom` uses shell.browser.search_engine_custom (falls back to google if empty or invalid).",
});

const searchEngineCustomSetting = declareSetting({
  key: BROWSER_SEARCH_ENGINE_CUSTOM_SETTING,
  type: z.string().max(CUSTOM_SEARCH_URL_MAX),
  default: "",
  description:
    "Custom search URL template used when shell.browser.search_engine is `custom`. Must be an http:// or https:// URL containing `%s` for the encoded query, or empty.",
  check: (value): readonly SettingIssue[] =>
    value === "" || isValidCustomSearchUrl(value)
      ? []
      : [
          reject(
            "a custom search URL must start with http:// or https:// and contain `%s`",
          ),
        ],
});

// 사람이 바꾼 작업대 단축키. OS마다 따로다(macOS는 Cmd, 다른 OS는 Ctrl). key 상한 160은
// 사람이 단 앱 단축키 id(`app.panel:<app>`)가 들어가는 길이, 항목 수 256은 표(약 90줄)에 앱 단축키가 더해지는 수다.
// binding id와 chord 글자는 shell과 같은 규칙(parseBindingId, isChordText)으로 본다. shell은 읽을 때 모르는 것을 버린다.
const overrides = z
  .record(z.string().max(160), z.array(z.string().max(64)).max(4))
  .refine((value) => Object.keys(value).length <= 256);
export const keybindingsSetting = declareSetting({
  key: "shell.keybindings",
  type: z.object({ mac: overrides, other: overrides }).partial(),
  default: {},
  description:
    "Keyboard shortcuts the person changed, per platform: `mac` is macOS, `other` is Linux and Windows. " +
    "Each is { <binding id>: [<chord>, up to 4] }; an empty list removes the default key and an id left out keeps it. " +
    "A value replaces the whole setting, so read it first and send back every changed id of both platforms. " +
    "A chord is modifiers (Ctrl, Cmd, Alt, Shift) and one key code joined by `+`, e.g. Ctrl+Shift+KeyT; two strokes separated by a space make a sequence (Ctrl+KeyK Ctrl+KeyS). " +
    "Key codes: KeyA..KeyZ, Digit0..Digit9, F1..F12, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, PageUp, PageDown, Home, End, Tab, Enter, Space, Escape, Backspace, Delete, Insert, " +
    "Backquote, Backslash, BracketLeft, BracketRight, Comma, Period, Slash, Semicolon, Quote, Minus, Equal. " +
    "Two bindings with the same key in the same place are not rejected here; the earlier one wins, so check the defaults below. " +
    `Binding ids and their default keys (other | mac): ${KEYBINDINGS.map((binding) => `${bindingId(binding)} (${binding.other.join(", ") || "none"} | ${binding.mac.join(", ") || "none"})`).join("; ")}.`,
  check(value) {
    const issues: SettingIssue[] = [];
    for (const [platform, table] of Object.entries(value)) {
      for (const [id, chords] of Object.entries(table ?? {})) {
        if (parseBindingId(id) === null) {
          issues.push(
            reject(`${platform}.${id}: there is no binding with this id`),
          );
        }
        const bad = chords.find((chord) => !isChordText(chord));
        if (bad !== undefined) {
          issues.push(reject(`${platform}.${id}: \`${bad}\` is not a chord`));
        }
      }
    }
    return issues;
  },
});

const floatRect = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
});
export const appPanelFloatRectsSetting = declareSetting({
  key: "shell.app_panel_float_rects",
  type: z
    .record(z.string().regex(/^[^:\s]{1,64}$/), floatRect)
    .refine((value) => Object.keys(value).length <= 200),
  default: {},
  description:
    "Last float position and size for each app panel. lophn writes this when the person moves or resizes a float.",
});

// coding agent 즐겨찾기(workspace +와 새 탭 메뉴에 나온다)와 사람이 바꾼 실행 명령어.
// harness id는 shell이 검사하고 모르는 것은 버린다. 실행 명령어는 사람의 터미널에서 도는 글이라 agent가 바꾸지 못한다.
export const codingAgentsSetting = declareSetting({
  key: "shell.coding_agents",
  type: z.object({
    favorites: z.array(z.string().min(1).max(64)).max(64),
    commands: z
      .record(z.string().min(1).max(64), z.string().min(1).max(500))
      .refine((value) => Object.keys(value).length <= 64),
  }),
  default: { favorites: [], commands: {} },
  description:
    "Coding agents in the terminal: `favorites` is the harness ids shown in the workspace and new tab menus, `commands` replaces the command line that starts a harness (harness id to command). Unknown harness ids are skipped. It holds command lines the person's terminal runs, so only the person changes it.",
  locked: true,
});

// workspace 창 맨 아래 작업 표시줄. 끄면 float chip이 tab 줄 끝에 있다.
const taskbarSetting = declareSetting({
  key: "shell.taskbar",
  type: z.boolean(),
  default: true,
  description:
    "Show the taskbar at the bottom of a workspace window. When off, float chips sit at the end of the tab strip.",
});

// 사람이 등록한 기기. preview 탭이 이 크기·DPR로 emulation하고 `tab open --preview --device <name>`이 이름으로 찾는다.
// remote pairing이 등록한 폰도 같은 항목으로 든다. 그래서 항목 모양은 remote의 기기 schema에 `device`(기기 id)를 더한 것이다.
// remote는 `device`가 그 기기인 항목만 고치고 지운다. 사람이 넣은 항목(`device`가 없다)은 건드리지 않는다.
// 크기 범위는 shell main의 emulation 입력 검사(packages/shell/ipc/surface.ts)와 같아야 한다(shell은 core를 import하지 못한다).
export const devicesSetting = declareSetting({
  key: "shell.devices",
  type: z
    .array(remoteDeviceSchema.extend({ device: idSchema("dev").optional() }))
    .max(32)
    .refine((list) => new Set(list.map((d) => d.name)).size === list.length),
  default: [],
  description:
    "Devices for app previews: each has a name, a viewport size in CSS px, a pixel ratio and an OS. `lophn tab open --preview <app> --device <name>` and the preview tab use them. Names are unique. Entries added by phone pairing also carry `device`, the paired device id; renaming or removing that device changes only its entry.",
});

// browser profile 정의와 저장 login(값 포함)을 명단의 다른 컴퓨터와 link로 맞출지. 끄면 이 컴퓨터는 내주지도 받지도 않는다.
// 사람의 login 값이 기계를 떠나는 일이라 사람만 바꾼다.
export const browserShareSetting = declareSetting({
  key: BROWSER_SHARE_SETTING,
  type: z.boolean(),
  default: true,
  description:
    "Keep browser profiles (name, color) and saved site logins, passwords and TOTP seeds included, the same on the person's other paired computers. They travel only over the encrypted link between paired computers, never through a shared folder. Cookies and site data stay on each computer. When off, this computer neither sends nor receives them.",
  locked: true,
});

// 폰이 붙는 remote listener. 켜면 core가 모든 interface의 이 port에서 듣고, 켜 있는 동안 idle-exit로 끝나지 않는다.
// 집 밖 network에 port를 여는 일이라 사람만 바꾼다.
export const remoteEnabledSetting = declareSetting({
  key: "remote.enabled",
  type: z.boolean(),
  default: false,
  description:
    "Lets paired phones connect to this computer. When on, lophn listens on `remote.port` on every network interface and does not exit when idle.",
  locked: true,
});

export const remotePortSetting = declareSetting({
  key: "remote.port",
  type: z.number().int().min(1024).max(65535),
  default: 7432,
  description:
    "The port the phone connection listens on when `remote.enabled` is on.",
  locked: true,
});

// 사람이 적는 이 컴퓨터의 주소(domain이나 IP). interface에 붙지 않는 공인 주소(VM)나 이름으로 닿는 곳을 폰에 알린다.
// QR과 hello의 주소 후보에서 interface 주소 앞에 선다. 폰이 거는 곳이라 agent의 바꾸기는 사람의 승인이다(승인 카드가 줄을 그대로 보인다).
function describeAddresses(
  before: string[] | undefined,
  after: string[] | undefined,
): string[] {
  const was = before ?? [];
  const now = after ?? [];
  const lines = [
    ...now
      .filter((one) => !was.includes(one))
      .map((one) => `Add address ${one}`),
    ...was
      .filter((one) => !now.includes(one))
      .map((one) => `Remove address ${one}`),
  ];
  return lines.length > 0 || was.join() === now.join()
    ? lines
    : [`Reorder addresses: ${now.join(", ")}`];
}

export const remoteAddressesSetting = declareSetting({
  key: "remote.addresses",
  type: remoteAddressesSchema,
  default: [],
  description:
    "Extra addresses (host names or IP addresses, no port) where paired phones and other computers can reach this computer, such as a VM's public address or a Tailscale name. They are offered before this computer's own network addresses when `remote.enabled` is on. When you change it, the person is asked to allow that exact change.",
  approval: "person",
  describe: describeAddresses,
});

// 폰이 다른 network에서 붙는 relay. 기본은 lophn이 Fly.io에 띄운 relay다. 비우면 relay를 쓰지 않는다.
// 밖의 server에 core를 거는 일이라 사람만 바꾼다.
export const remoteRelaySetting = declareSetting({
  key: "remote.relay",
  type: z.union([
    z.literal(""),
    z
      .string()
      .url()
      .regex(/^wss?:\/\/.*[^/]$/),
  ]),
  default: "wss://lophn-relay.fly.dev",
  description:
    "The relay (`wss://host`, no trailing slash) that lets paired phones reach this computer from another network when `remote.enabled` is on. Empty means no relay.",
  locked: true,
});

export const remoteHubSetting = declareSetting({
  key: "remote.hub",
  type: z.boolean(),
  default: false,
  description:
    "When true, this computer embeds a relay endpoint on its remote port and holds encrypted/signed carry and custody traffic for offline roster computers and phones.",
  locked: true,
});

export const terminalOsc52ClipboardSetting = declareSetting({
  key: "shell.terminal.osc52_clipboard",
  type: z.boolean(),
  default: true,
  description:
    "Allow programs running inside a terminal tab to write to the local OS clipboard via OSC 52 escape sequences.",
});

export const syncAppPoliciesSetting = declareSetting({
  key: "sync.app_policies",
  type: z.record(z.string(), z.enum(["default", "computers", "local"])),
  default: {},
  description:
    "Per-app data sync policy override on this computer (`default` follows the app declaration, `computers` syncs between computers, `local` stays on this computer).",
});

// 폰 알림(push)을 보내는 Expo Push 주소. 비우면 push를 끈다. Expo가 아닌 곳을 가리키면 글(제목과 상태 문장)이
// 그곳으로 가므로 사람만 바꾼다. 영수증 주소는 끝의 `/send`를 `/getReceipts`로 바꿔 만든다.
export const remotePushSetting = declareSetting({
  key: "remote.push",
  type: z.union([
    z.literal(""),
    z
      .string()
      .url()
      .regex(/^https?:\/\//),
  ]),
  default: "https://exp.host/--/api/v2/push/send",
  description:
    "The Expo Push send URL that phone notifications go through. Empty turns push off. If you point it anywhere other than Expo, the notification text (the title and the status sentence) is sent there.",
  locked: true,
});

// 설치된 앱의 `sidebar_panel` 기여는 선언하면 오른쪽 sidebar에 panel로 나온다. 사람이 끈 것만 여기에 쌓인다.
export const sidebarPanelsOffSetting = declareSetting({
  key: "shell.sidebar_panels_off",
  type: z
    .array(
      z.object({
        app: z.string().min(1).max(64),
        contribution: z.string().min(1).max(128),
      }),
    )
    .max(20),
  default: [],
  description:
    "App sidebar panel contributions the person turned off. Each entry is { app, contribution }.",
});

// 설치된 앱의 `tray` 기여는 선언하면 작업 표시줄 오른쪽 tray에 항목으로 나온다. 사람이 끈 것만 여기에 쌓인다.
export const trayOffSetting = declareSetting({
  key: "shell.tray_off",
  type: z
    .array(
      z.object({
        app: z.string().min(1).max(64),
        contribution: z.string().min(1).max(128),
      }),
    )
    .max(20),
  default: [],
  description:
    "App tray contributions the person turned off. Each entry is { app, contribution }.",
});

// tray 항목의 순서. 여기 든 기여가 이 순서로 먼저 서고, 없는 기여는 그 뒤에 선언 순서로 선다.
export const trayOrderSetting = declareSetting({
  key: "shell.tray_order",
  type: z
    .array(
      z.object({
        app: z.string().min(1).max(64),
        contribution: z.string().min(1).max(128),
      }),
    )
    .max(64),
  default: [],
  description:
    "The order of app tray contributions. Each entry is { app, contribution }. Listed items come first in this order.",
});

// tray 항목의 자리(`left` | `right`). 사람이 바꾼 것만 여기에 쌓이고, 없는 기여는 앱 선언의 `position`(없으면 `right`)을 따른다.
export const trayPositionsSetting = declareSetting({
  key: "shell.tray_positions",
  type: z
    .array(
      z.object({
        app: z.string().min(1).max(64),
        contribution: z.string().min(1).max(128),
        position: z.enum(["left", "right"]),
      }),
    )
    .max(64),
  default: [],
  description:
    "Per-item tray position overrides ({ app, contribution, position: 'left' | 'right' }). Entries override the app declaration's default tray position.",
});

// 대화 화면 기본 상세 단계(Messages·Compact·Everything)와 turn이 도는 중 Enter의 기본 동작(줄 서기·바로 steer).
export const chatDetailSetting = declareSetting({
  key: "shell.chat.detail",
  type: z.enum(["messages", "compact", "everything"]),
  default: "compact",
  description:
    "How much step detail agent conversations show by default: `messages` hides tool rows and reasoning-only turns, `compact` folds tool groups, `everything` expands tool groups.",
});

export const chatRunningSendSetting = declareSetting({
  key: "shell.chat.running_send",
  type: z.enum(["queue", "steer"]),
  default: "queue",
  description:
    "What sending a message while an agent turn is running does by default: `queue` queues it for the next turn, `steer` injects it into the running turn immediately (falls back to `queue` when the session does not support steer).",
});

export const languageSetting = declareSetting({
  key: "shell.language",
  type: z.enum(["en", "ko", "ja", "zh-CN", "zh-TW", "es", "fr", "de", "pt-BR"]),
  default: "en",
  description: "Display language for the desktop shell UI.",
});

export const shellSettings = [
  modeSetting,
  lightThemeSetting,
  darkThemeSetting,
  accentSetting,
  linuxGlassSetting,
  fontSetting,
  fontCustomSetting,
  fontWeightSetting,
  codeFontSetting,
  codeFontCustomSetting,
  codeFontWeightSetting,
  readingFontSetting,
  readingFontCustomSetting,
  readingFontWeightSetting,
  textSizeSetting,
  readingWidthSetting,
  diffViewSetting,
  fileViewersSetting,
  densitySetting,
  webLinksSetting,
  localLinksSetting,
  searchEngineSetting,
  searchEngineCustomSetting,
  keybindingsSetting,
  appPanelFloatRectsSetting,
  codingAgentsSetting,
  taskbarSetting,
  devicesSetting,
  browserShareSetting,
  remoteEnabledSetting,
  remotePortSetting,
  remoteAddressesSetting,
  remoteRelaySetting,
  remoteHubSetting,
  remotePushSetting,
  terminalOsc52ClipboardSetting,
  syncAppPoliciesSetting,
  sidebarPanelsOffSetting,
  trayOffSetting,
  trayOrderSetting,
  trayPositionsSetting,
  chatDetailSetting,
  chatRunningSendSetting,
  languageSetting,
] as const;

// 항목마다 file 하나인 설정 묶음.
export const shellSettingFolders = [themesSetting] as const;
