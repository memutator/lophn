// 고른 appearance를 모든 문서에 닿게 한다. 값(`shell.*` 설정)과 theme(`shell.themes`의 항목)은 core 설정의 사본
// (ctx.settings)에서 읽는다. 사본이 바뀌면 다시 검사해서 nativeTheme.themeSource를 맞추고(overlay·보호 입력 창·앱 view의
// prefers-color-scheme), token을 덮어쓰는 CSS를 lophn 문서(shell 화면, overlay, 보호 입력 창, 앱 view)의 webContents에
// insertCSS한다. 값이 바뀌면 옛 CSS를 지우고 새로 넣고, 문서를 새로 읽으면(dom-ready) 지금 CSS를 다시 넣는다.
// theme의 창 바탕 그림 주소는 shell protocol 주소라 다른 문서는 읽지 못하므로 창 바탕을 그리는 shell 문서의 CSS에만 싣는다.
// 그래서 Settings 화면이 바꾸든 `lophn settings set`이나 agent가 바꾸든 같은 길로 적용된다.
// 앱 view 문서에는 lophn 화면의 언어도 `<html data-lophn-locale>`로 적는다. `@lophn/app-ui`가 그 언어로 자기 문구를 고른다.

import { release } from "node:os";
import { join } from "node:path";
import {
  webContents as allContents,
  app,
  type BrowserWindow,
  nativeTheme,
  shell,
  type WebContents,
} from "electron";
import {
  APPEARANCE_DEFAULTS,
  type Appearance,
  appearanceCss,
  parseAppearance,
} from "../../../../design/appearance.ts";
import { LOPHN_LOCALE, parseLocale } from "../../../../design/i18n/format.ts";
import { type ColorTheme, loadThemes } from "../../../../design/themes.ts";
import {
  LINUX_GLASS_SETTING_KEY,
  THEMES_FOLDER_CHANNEL,
  THEMES_SETTING_KEY,
  WINDOW_MATERIAL_CHANGED_CHANNEL,
  WINDOW_MATERIAL_CHANNEL,
  type WindowMaterialStatus,
} from "../../../ipc/appearance.ts";
import { APP_SCHEME } from "../../app-frame/network-policy.ts";
import { ARTIFACT_SCHEME } from "../../artifact/session.ts";
import { artifactDocumentCss } from "../../artifact/theme-css.ts";
import { readInitialAppearance } from "../core/initial-appearance.ts";
import {
  wallpaperImages,
  watchWallpaperImages,
} from "../core/wallpaper-images.ts";
import { checkCaller, type IpcResult } from "../ipc-guard.ts";
import { createKWinBlur } from "../kwin-blur.ts";
import { DESKTOP_URL } from "../shell-protocol.ts";
import { desktopWindowAppearance } from "../window.ts";
import type { Registered, ShellContext } from "./context.ts";

// devtools 같은 lophn 것이 아닌 문서에는 넣지 않는다.
const LOPHN_DOCUMENT = /^lophn-(?:shell|app|artifact):\/\//;
const SHELL_DOCUMENT = /^lophn-shell:\/\//;
// Guest pages paint over the themed host card. The same app CSS can still
// use its normal opaque canvas when opened outside that card.
const APP_SURFACE_CSS = "\nhtml:root { --surface-app-canvas: transparent; }";
// `@lophn/app-ui`의 locale.ts가 읽는 속성.
const stampLocaleScript = (locale: string) =>
  `document.documentElement.setAttribute("data-lophn-locale", ${JSON.stringify(locale)})`;

export function register(ctx: ShellContext): Registered {
  const { ipc, overlays, settings } = ctx;
  // core가 아직 뜨는 동안("lophn is getting ready.")에도 마지막 저장 theme·모드를 바로 쓴다.
  // core가 붙어 `settings/list`를 받으면 refresh()가 같은 경로로 이어받는다.
  const initial = readInitialAppearance(ctx.dataRoot);
  let currentAppearance: Appearance = initial.appearance;
  let currentThemes: readonly ColorTheme[] = initial.themes;
  let currentLocale =
    parseLocale(settings.get("shell.language")) ?? LOPHN_LOCALE;
  let linuxGlass = initial.linuxGlass;
  let css = initial.css;
  let shellCss = initial.shellCss;
  let nativeRejected = false;
  let stopped = false;
  const themeFolder = join(ctx.dataRoot, "themes");
  const images = wallpaperImages(themeFolder);
  const osRelease = release();
  const ozonePlatform = app.commandLine.getSwitchValue("ozone-platform");
  const headless = ctx.headless.headless || ozonePlatform === "headless";
  const setKWinBlur =
    process.platform === "linux" && initial.linuxGlass && !headless
      ? createKWinBlur({
          ozonePlatform,
          display: process.env.DISPLAY,
          sessionType: process.env.XDG_SESSION_TYPE,
          waylandDisplay: process.env.WAYLAND_DISPLAY,
          waylandSocket: process.env.WAYLAND_SOCKET,
          pid: process.pid,
        })
      : undefined;
  nativeTheme.themeSource = currentAppearance.mode;
  const resolveWindow = () =>
    desktopWindowAppearance(currentAppearance, currentThemes, {
      platform: process.platform,
      osRelease,
      headless,
      osDark: nativeTheme.shouldUseDarkColors,
      preferOpaque:
        nativeRejected ||
        nativeTheme.prefersReducedTransparency ||
        nativeTheme.inForcedColorsMode ||
        nativeTheme.shouldUseHighContrastColors,
      linuxGlassAtLaunch: initial.linuxGlass,
      linuxGlass,
    });
  let currentWindow = resolveWindow();
  ctx.windowVisual = () => currentWindow.options;
  // contents마다 지금 문서에 넣은 CSS의 key. 넣고 지우는 일은 contents마다 차례로 한다.
  const inserted = new WeakMap<WebContents, string>();
  const queue = new WeakMap<WebContents, Promise<void>>();
  const blurRequested = new WeakSet<WebContents>();
  function updateWindowBlur(window: BrowserWindow): void {
    if (!setKWinBlur) return;
    const requested = currentWindow.status.glass === "compositor";
    void setKWinBlur(window, requested).then((applied) => {
      if (stopped || window.isDestroyed()) return;
      const contents = window.webContents;
      if (applied === blurRequested.has(contents)) return;
      if (applied) blurRequested.add(contents);
      else blurRequested.delete(contents);
      if (
        currentWindow.css !== currentWindow.blurredCss &&
        queue.has(contents)
      ) {
        apply(contents, false);
      }
    });
  }
  if (setKWinBlur) ctx.windowHooks.created.push(updateWindowBlur);

  function apply(contents: WebContents, fresh: boolean): void {
    if (contents.isDestroyed() || !LOPHN_DOCUMENT.test(contents.getURL())) {
      return;
    }
    const run = async () => {
      const old = inserted.get(contents);
      inserted.delete(contents);
      // 새 문서에는 옛 key가 없다. 같은 문서에서 값이 바뀐 때만 지운다.
      if (old !== undefined && !fresh && !contents.isDestroyed()) {
        await contents.removeInsertedCSS(old).catch(() => {});
      }
      // artifact 문서에는 base token이 없어 css가 빈 글이어도 넣는다.
      const url = contents.getURL();
      let text = css;
      if (url.startsWith(`${ARTIFACT_SCHEME}://`)) {
        text = artifactDocumentCss(css);
      } else if (url.startsWith(`${APP_SCHEME}://`)) {
        text += APP_SURFACE_CSS;
      } else if (SHELL_DOCUMENT.test(url)) {
        text = shellCss;
        if (url.split(/[?#]/, 1)[0] === DESKTOP_URL) {
          text += `\n${blurRequested.has(contents) ? currentWindow.blurredCss : currentWindow.css}`;
        }
      }
      if (text === "" || contents.isDestroyed()) return;
      const key = await contents.insertCSS(text).catch(() => undefined);
      if (key !== undefined) inserted.set(contents, key);
    };
    queue.set(contents, (queue.get(contents) ?? Promise.resolve()).then(run));
  }

  // 문서를 새로 읽을 때마다 지금 CSS를 넣는다. 창·view가 나중에 생겨도 같다.
  const onCreated = (_event: unknown, contents: WebContents) => {
    contents.on("dom-ready", () => {
      apply(contents, true);
      if (contents.getURL().startsWith(`${APP_SCHEME}://`)) {
        void contents
          .executeJavaScript(stampLocaleScript(currentLocale))
          .catch(() => {});
      }
    });
  };
  app.on("web-contents-created", onCreated);

  // 설정이나 theme이 바뀌면 CSS를 다시 만들어 열린 문서에 넣는다. core가 받은 값이라도 CSS에 넣기 전에 다시
  // 검사한다(앱 화면에 들어가는 CSS의 경계다). 목록 밖 값이 있으면 지금 모양을 둔다.
  function refresh(): void {
    const appearance: Appearance | undefined = parseAppearance(
      Object.fromEntries(
        Object.keys(APPEARANCE_DEFAULTS).map((field) => [
          field,
          settings.get(`shell.${field}`),
        ]),
      ),
    );
    if (appearance === undefined) return;
    const themes = loadThemes(
      (settings.folder(THEMES_SETTING_KEY)?.entries ?? []).map((entry) => ({
        id: entry.id,
        text: JSON.stringify(entry.value),
      })),
    );
    currentAppearance = appearance;
    currentThemes = themes.list;
    const nextLocale =
      parseLocale(settings.get("shell.language")) ?? LOPHN_LOCALE;
    if (nextLocale !== currentLocale) {
      currentLocale = nextLocale;
      const script = stampLocaleScript(currentLocale);
      for (const contents of allContents.getAllWebContents()) {
        if (
          !contents.isDestroyed() &&
          contents.getURL().startsWith(`${APP_SCHEME}://`)
        ) {
          void contents.executeJavaScript(script).catch(() => {});
        }
      }
    }
    linuxGlass = settings.get(LINUX_GLASS_SETTING_KEY) === true;
    if (nativeTheme.themeSource !== appearance.mode) {
      nativeTheme.themeSource = appearance.mode;
    }
    repaint();
  }

  function repaint(): void {
    if (stopped) return;
    const previous = currentWindow;
    let nextWindow = resolveWindow();
    const before = previous.options;
    const vibrancyChanged = before.vibrancy !== nextWindow.options.vibrancy;
    const materialChanged =
      before.backgroundMaterial !== nextWindow.options.backgroundMaterial;
    if (vibrancyChanged || materialChanged) {
      try {
        for (const window of ctx.windows) {
          if (window.isDestroyed()) continue;
          if (vibrancyChanged)
            window.setVibrancy(nextWindow.options.vibrancy ?? null);
          if (materialChanged)
            window.setBackgroundMaterial(
              nextWindow.options.backgroundMaterial ?? "none",
            );
        }
      } catch (error) {
        ctx.log(`desktop window material failed: ${String(error)}`);
        nativeRejected = true;
        nextWindow = resolveWindow();
      }
    }
    currentWindow = nextWindow;
    const after = nextWindow.options;
    const glassChanged = previous.status.glass !== currentWindow.status.glass;
    const statusChanged =
      previous.status.mode !== currentWindow.status.mode ||
      glassChanged ||
      previous.status.restartRequired !== currentWindow.status.restartRequired;
    for (const window of ctx.windows) {
      if (window.isDestroyed()) continue;
      if (glassChanged) updateWindowBlur(window);
      // Electron changes its paint color when changing DWM material.
      if (
        after.backgroundColor !== undefined &&
        (materialChanged || before.backgroundColor !== after.backgroundColor)
      ) {
        window.setBackgroundColor(after.backgroundColor);
      }
      if (statusChanged) {
        window.webContents.send(
          WINDOW_MATERIAL_CHANGED_CHANNEL,
          currentWindow.status,
        );
      }
    }
    const next = appearanceCss(currentAppearance, currentThemes);
    const nextShell = appearanceCss(currentAppearance, currentThemes, images);
    if (
      next === css &&
      nextShell === shellCss &&
      previous.css === currentWindow.css &&
      previous.blurredCss === currentWindow.blurredCss
    )
      return;
    css = next;
    shellCss = nextShell;
    for (const contents of allContents.getAllWebContents()) {
      apply(contents, false);
    }
  }
  const unwatch = settings.watch(refresh);
  const unwatchImages = watchWallpaperImages(themeFolder, repaint);
  nativeTheme.on("updated", repaint);
  void app.whenReady().then(repaint);

  const fromDesktop = (event: Parameters<typeof checkCaller>[1]) => {
    const caller = checkCaller(overlays.overlayRegistry(), event);
    return caller.ok && caller.value.origin.host === "desktop";
  };

  // folder는 core가 만들고 지켜본다. 이름은 core가 알려 준 것을 쓴다.
  ipc.handle(THEMES_FOLDER_CHANNEL, (event) => {
    const folder = settings.folder(THEMES_SETTING_KEY)?.folder;
    if (fromDesktop(event) && folder !== undefined) {
      void shell.openPath(join(ctx.dataRoot, folder));
    }
  });
  ipc.handle(
    WINDOW_MATERIAL_CHANNEL,
    (event): IpcResult<WindowMaterialStatus> =>
      fromDesktop(event)
        ? { ok: true, value: currentWindow.status }
        : {
            ok: false,
            error: {
              code: "forbidden",
              message: "desktop main frame required",
            },
          },
  );

  return {
    stop() {
      stopped = true;
      ipc.removeHandler(THEMES_FOLDER_CHANNEL);
      ipc.removeHandler(WINDOW_MATERIAL_CHANNEL);
      unwatch();
      unwatchImages();
      nativeTheme.off("updated", repaint);
      app.off("web-contents-created", onCreated);
      const index = ctx.windowHooks.created.indexOf(updateWindowBlur);
      if (index !== -1) ctx.windowHooks.created.splice(index, 1);
    },
  };
}
