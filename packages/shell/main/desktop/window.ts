// 창 하나의 모양. 시스템 제목 표시줄 없이 상단 바를 쓰고, 제목은 main이
// 검증한 공간 이름에만 붙인다. Windows·Linux 창 단추는 OS가 아니라 상단 바가 그린다.
import type { Appearance } from "../../../design/appearance.ts";
import { isHexColor, parseHex, toHex } from "../../../design/color.ts";
import {
  type ColorTheme,
  DEFAULT_COLORS,
  inRange,
  pickTheme,
} from "../../../design/themes.ts";
import type { WindowMaterialStatus } from "../../ipc/appearance.ts";
import type { WindowBounds } from "../workspace/schema.ts";
import { type WebPreferences, webPreferences } from "./security.ts";

export const MIN_WINDOW_WIDTH = 960;
export const MIN_WINDOW_HEIGHT = 600;
/** detached 창의 최소 크기. 크기 준 popup(OAuth 로그인 등)이 features의 작은 크기로 열려야 한다. */
export const MIN_DETACHED_WIDTH = 320;
export const MIN_DETACHED_HEIGHT = 240;

/** 상단 바 높이. */
export const TOP_BAR_HEIGHT = 36;

const TITLE_SUFFIX = " — lophn";

/**
 * renderer가 보낸 문자열이 아니라 main이 아는 이름만 받는다: 공간 이름이나 앱 이름이다. 런처는 공간이 아니라서 제품 이름만 쓴다.
 */
export function windowTitle(spaceName?: string): string {
  return spaceName ? `${spaceName}${TITLE_SUFFIX}` : "lophn";
}

interface WindowOptions {
  platform: NodeJS.Platform;
  packaged: boolean;
  /** main이 검증한 공간 이름. 런처는 없다. */
  spaceName?: string;
  /** 시스템 제목. 없으면 spaceName(또는 제품 이름)으로 만든다. 앱 전용 창이 앱 이름을 쓴다. */
  title?: string;
  preload: string;
  /** false면 숨긴 채 만든다. 부르는 쪽이 크기를 맞춘 뒤 보인다. */
  show?: boolean;
  /** 이 자리와 크기로 연다(detached 창). 너비·높이는 최소 아래로 내려가지 않는다. */
  bounds?: WindowBounds;
  /** detached 창이면 작은 최소 크기를 쓴다. bounds가 없으면 기본 크기로 연다. */
  detached?: boolean;
  visual?: WindowVisualOptions;
}

export interface WindowVisualOptions {
  /** 첫 페인트 전에 보일 shell surface 색이나 OS 재질을 드러낼 투명색. */
  readonly backgroundColor?: string;
  readonly transparent?: true;
  readonly vibrancy?: "under-window";
  readonly backgroundMaterial?: "acrylic";
}

interface WindowEnvironment {
  readonly platform: NodeJS.Platform;
  readonly osRelease: string;
  readonly headless: boolean;
  readonly osDark: boolean;
  readonly preferOpaque: boolean;
  readonly linuxGlassAtLaunch: boolean;
  readonly linuxGlass: boolean;
}

interface DesktopWindowAppearance {
  readonly options: WindowVisualOptions;
  readonly status: WindowMaterialStatus;
  readonly css: string;
  readonly blurredCss: string;
}

export function desktopWindowAppearance(
  appearance: Appearance,
  themes: readonly ColorTheme[],
  env: WindowEnvironment,
): DesktopWindowAppearance {
  const mode =
    appearance.mode === "system"
      ? env.osDark
        ? "dark"
        : "light"
      : appearance.mode;
  const id = mode === "light" ? appearance.light_theme : appearance.dark_theme;
  const theme = pickTheme(themes, id, mode);
  const shade =
    theme.surfaces.window?.color ?? theme.colors["color.surface.shell"];
  // Electron reads alpha-first hex. A theme color's CSS alpha cannot make
  // the native fallback transparent or lower the compositor tint floor.
  const opaqueColor = toHex(
    parseHex(
      isHexColor(shade) ? shade : DEFAULT_COLORS[mode]["color.surface.shell"]!,
    ),
  );
  const platform =
    env.platform === "darwin"
      ? "mac"
      : env.platform === "win32"
        ? "windows"
        : env.platform === "linux"
          ? "linux"
          : "other";
  const requested = theme.window?.material === "glass";
  const transparent =
    platform === "linux" && env.linuxGlassAtLaunch && !env.headless;
  let glass: WindowMaterialStatus["glass"] = requested ? "wallpaper" : "off";
  if (requested && !env.headless && !env.preferOpaque) {
    // Electron's frameless DWM backdrop configures translucency itself.
    const windows22H2 =
      platform === "windows" && Number(env.osRelease.split(".")[2]) >= 22621;
    if (platform === "mac" || windows22H2) glass = "native";
    else if (transparent) glass = "compositor";
  }
  const reveal = glass === "native" || glass === "compositor";
  const configuredTint = theme.window?.tint;
  const tint = inRange(configuredTint, { min: 0, max: 1 }) ? configuredTint : 1;
  const paint = (opacity: number) =>
    reveal
      ? `html:root {
  --window-canvas: transparent;
  --window-surface: color-mix(in srgb, ${opaqueColor} ${opacity * 100}%, transparent);
  --window-wallpaper: none !important;
}`
      : "";
  // Until blur is requested successfully for this window, keep the desktop legible.
  const css = paint(glass === "compositor" ? Math.max(tint, 0.88) : tint);
  return {
    options: {
      backgroundColor: reveal ? "#00000000" : opaqueColor,
      ...(transparent ? { transparent: true } : {}),
      ...(glass === "native" && platform === "mac"
        ? { vibrancy: "under-window" }
        : {}),
      ...(glass === "native" && platform === "windows"
        ? { backgroundMaterial: "acrylic" }
        : {}),
    },
    status: {
      platform,
      mode,
      glass,
      restartRequired:
        platform === "linux" && env.linuxGlass !== env.linuxGlassAtLaunch,
    },
    css,
    blurredCss: glass === "compositor" ? paint(tint) : css,
  };
}

export interface WindowConfig extends WindowVisualOptions {
  x?: number;
  show?: boolean;
  y?: number;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  frame: false;
  title: string;
  autoHideMenuBar: true;
  trafficLightPosition?: { x: number; y: number };
  webPreferences: WebPreferences & { preload: string };
}

function windowConfig(options: WindowOptions): WindowConfig {
  const mac = options.platform === "darwin";
  const minWidth = options.detached ? MIN_DETACHED_WIDTH : MIN_WINDOW_WIDTH;
  const minHeight = options.detached ? MIN_DETACHED_HEIGHT : MIN_WINDOW_HEIGHT;
  return {
    ...(options.bounds ? { x: options.bounds.x, y: options.bounds.y } : {}),
    ...(options.show === false ? { show: false } : {}),
    ...options.visual,
    width: Math.max(options.bounds?.width ?? MIN_WINDOW_WIDTH, minWidth),
    height: Math.max(options.bounds?.height ?? MIN_WINDOW_HEIGHT, minHeight),
    minWidth,
    minHeight,
    frame: false,
    title: options.title ?? windowTitle(options.spaceName),
    autoHideMenuBar: true,
    ...(mac ? { trafficLightPosition: { x: 16, y: 16 } } : {}),
    webPreferences: {
      ...webPreferences(options.packaged),
      // browser 탭·앱 화면·artifact 화면의 <webview>. 붙일 때 설정은 browser/webview-guest.ts가 강제한다.
      webviewTag: true,
      preload: options.preload,
    },
  };
}

export interface CreatedWindow {
  setTitle(title: string): void;
  loadURL(url: string): Promise<void>;
  /** 페이지가 document.title로 OS 제목을 바꾸지 못하게 막는다. */
  onPageTitleUpdated(handler: (prevent: () => void) => void): void;
}

interface WindowFactory {
  create(config: WindowConfig): CreatedWindow;
}

interface OpenWindowOptions extends WindowOptions {
  url: string;
  windows: WindowFactory;
}

/** 창을 만들고 제목을 고정한 뒤 url을 연다. */
export function openWindow(options: OpenWindowOptions): CreatedWindow {
  const config = windowConfig(options);
  const window = options.windows.create(config);
  window.onPageTitleUpdated((prevent) => prevent());
  window.setTitle(config.title);
  void window.loadURL(options.url);
  return window;
}
