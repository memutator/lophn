// lophn-shell:// 은 renderer build 출력 폴더의 설치 파일만 내준다. 예외는 core가 준 plugin 글과 theme 그림이다.
// path traversal과 폴더 밖 symlink는 거절하고, 모든 응답에 CSP를 붙인다.
import { randomBytes } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { extname, isAbsolute, join, resolve, sep } from "node:path";

import { isImageFile } from "../../../design/themes.ts";
import { pluginIdSchema } from "../../../protocol/plugins/ids.ts";
import { MAX_WALLPAPER_BYTES, wallpaperMime } from "./core/wallpaper-images.ts";
import { SHELL_SCHEME } from "./security.ts";

function shellCsp(styleNonce?: string): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    styleNonce === undefined
      ? "style-src 'self'"
      : `style-src 'self' 'nonce-${styleNonce}'`,
    // 글자마다 붙는 style 속성(색·크기)은 허용한다. GPU를 못 쓸 때 터미널(xterm DOM renderer)이 truecolor를 이것으로
    // 칠한다. 막으면 Claude Code 글자가 모두 흰색이 된다. inline <style> 요소는 HTML 응답의 per-request nonce만 허용한다
    // (xterm·Radix scroll lock·CodeMirror가 createElement("style")에 달아 붙이고, HTML 삽입 <style>은 계속 막힌다).
    "style-src-attr 'unsafe-inline'",
    "font-src 'self'",
    // 편집기가 이미지와 pdf(`<embed>`)를 blob URL로 그린다.
    "img-src 'self' data: blob:",
    "object-src blob:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

const SHELL_CSP = shellCsp();
const HTML_MIME = "text/html; charset=utf-8";
const HEAD_CLOSE = /<\/head>/i;

function injectStyleNonce(body: Uint8Array, nonce: string): Uint8Array {
  const html = new TextDecoder().decode(body);
  const tag = `<meta name="lophn-style-nonce" content="${nonce}" />`;
  const updated = HEAD_CLOSE.test(html)
    ? html.replace(HEAD_CLOSE, (match) => `${tag}${match}`)
    : `${tag}${html}`;
  return new TextEncoder().encode(updated);
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function mimeFor(file: string): string {
  return MIME[extname(file).toLowerCase()] ?? "application/octet-stream";
}

/**
 * pathname을 root 안의 파일로만 푼다. `..`, NUL, 역슬래시, 절대 경로,
 * 디코드에 실패하는 값은 null이다.
 */
function safeJoin(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const segments = decoded
    .split("/")
    .filter((part) => part !== "" && part !== ".");
  // 디코드 뒤에야 보이는 절대 경로(`/etc/passwd`의 `etc`가 아니라 `/etc`)와 `..`.
  // 세그먼트 안에 남은 "/"는 %2F처럼 인코딩됐던 구분자다.
  if (
    segments.some(
      (part) => part === ".." || part.includes("/") || isAbsolute(part),
    )
  )
    return null;
  const full = resolve(root, ...segments);
  const rootResolved = resolve(root);
  if (full !== rootResolved && !full.startsWith(rootResolved + sep)) {
    return null;
  }
  return full;
}

interface ShellResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array | null;
}

interface FileSystem {
  lstat(
    path: string,
  ): Promise<{ isSymbolicLink(): boolean; isFile(): boolean; size: number }>;
  realpath(path: string): Promise<string>;
  readFile(path: string): Promise<Uint8Array>;
}

const nodeFs: FileSystem = {
  lstat: (path) => lstat(path),
  realpath: (path) => realpath(path),
  readFile: (path) => readFile(path),
};

function headers(
  contentType: string,
  styleNonce?: string,
): Record<string, string> {
  return {
    "content-type": contentType,
    "content-security-policy":
      styleNonce === undefined ? SHELL_CSP : shellCsp(styleNonce),
    "x-content-type-options": "nosniff",
  };
}

function empty(status: number): ShellResponse {
  return {
    status,
    headers: headers("text/plain; charset=utf-8"),
    body: null,
  };
}

const SHA256_HEX = /^[0-9a-f]{64}$/;
const PLUGIN_FILE_TYPE: Record<string, string> = {
  "ui.js": "text/javascript; charset=utf-8",
  "ui.css": "text/css; charset=utf-8",
};

interface PluginBundleInput {
  plugin: string;
  sha256: string;
  file: "ui.js" | "ui.css";
}

interface ShellHandlerOptions {
  /** renderer build 출력 폴더. 이 폴더 밖은 어떤 경로로도 내주지 않는다. */
  distDir: string;
  fs?: FileSystem;
  /** 켜진 plugin의 묶은 ui 글. core가 hash를 본 뒤 내준다. 없거나 null이면 404다. */
  pluginBundle?(input: PluginBundleInput): Promise<string | null>;
  /** theme의 그림 폴더(`<data root>/themes`). 없으면 그림 주소는 404다. */
  themesDir?: string;
  /** HTML 응답의 style CSP nonce 생성기. 테스트가 고정한다. */
  nonce?: () => string;
}

// `/themes/<file>`. 이름은 그림 file 규칙(경로 구분자와 앞의 `.`가 없다)이라 폴더 밖이나 하위 폴더를 가리킬 수 없다.
// symlink는 폴더 밖으로 샐 수 있어 내주지 않는다.
async function wallpaperFile(
  fs: FileSystem,
  folder: string,
  encoded: string,
  head: boolean,
): Promise<ShellResponse> {
  let name: string;
  try {
    name = decodeURIComponent(encoded);
  } catch {
    return empty(404);
  }
  const type = isImageFile(name) ? wallpaperMime(name) : undefined;
  if (type === undefined) return empty(404);
  const file = join(folder, name);
  try {
    if ((await fs.lstat(folder)).isSymbolicLink()) return empty(404);
    const stat = await fs.lstat(file);
    if (
      stat.isSymbolicLink() ||
      !stat.isFile() ||
      stat.size > MAX_WALLPAPER_BYTES
    ) {
      return empty(404);
    }
    const body = head ? null : await fs.readFile(file);
    return { status: 200, headers: headers(type), body };
  } catch {
    return empty(404);
  }
}

// `/plugins/<id>/<sha256>/<file>` 꼴만 받는다. 디코드하지 않으므로 `..`·`%2e`·`\`는 꼴에서 걸린다.
function pluginBundleInput(pathname: string): PluginBundleInput | null {
  const parts = pathname.split("/");
  if (parts.length !== 5) return null;
  const [, , plugin, sha256, file] = parts;
  if (
    plugin === undefined ||
    sha256 === undefined ||
    file === undefined ||
    !pluginIdSchema.safeParse(plugin).success ||
    !SHA256_HEX.test(sha256) ||
    PLUGIN_FILE_TYPE[file] === undefined
  ) {
    return null;
  }
  return { plugin, sha256, file: file as PluginBundleInput["file"] };
}

export function createShellHandler(
  options: ShellHandlerOptions,
): (request: Request) => Promise<ShellResponse> {
  const fs = options.fs ?? nodeFs;
  const distDir = resolve(options.distDir);
  const makeNonce =
    options.nonce ?? (() => randomBytes(16).toString("base64url"));
  return async (request) => {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return empty(404);
    }
    if (url.protocol !== `${SHELL_SCHEME}:`) return empty(404);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return empty(405);
    }
    // host는 화면 이름이다. lophn-shell://desktop/index.html → desktop/index.html.
    if (url.host === "") return empty(404);
    // plugin 주소는 dist를 보지 않는다. 글은 core가 주고 이 주소를 세우는 일만 한다.
    if (url.host === "desktop" && url.pathname.startsWith("/plugins/")) {
      const input = pluginBundleInput(url.pathname);
      if (input === null || options.pluginBundle === undefined) {
        return empty(404);
      }
      const text = await options.pluginBundle(input).catch(() => null);
      if (text === null) return empty(404);
      return {
        status: 200,
        headers: headers(PLUGIN_FILE_TYPE[input.file] as string),
        body: request.method === "HEAD" ? null : new TextEncoder().encode(text),
      };
    }
    // 그림 주소도 dist를 보지 않는다.
    if (url.host === "desktop" && url.pathname.startsWith("/themes/")) {
      if (options.themesDir === undefined) return empty(404);
      return wallpaperFile(
        fs,
        resolve(options.themesDir),
        url.pathname.slice("/themes/".length),
        request.method === "HEAD",
      );
    }
    const file = safeJoin(distDir, `/${url.host}${url.pathname}`);
    if (file === null || file === distDir) return empty(404);
    try {
      // 조상 디렉터리의 symlink도 폴더 밖으로 새므로 실제 자리로 다시 비교한다.
      const stat = await fs.lstat(file);
      if (stat.isSymbolicLink()) return empty(404);
      const real = await fs.realpath(file);
      const realRoot = await fs.realpath(distDir);
      if (real !== realRoot && !real.startsWith(realRoot + sep)) {
        return empty(404);
      }
      const mime = mimeFor(real);
      const styleNonce = mime === HTML_MIME ? makeNonce() : undefined;
      const raw = request.method === "HEAD" ? null : await fs.readFile(real);
      const body =
        raw !== null && styleNonce !== undefined
          ? injectStyleNonce(raw, styleNonce)
          : raw;
      return { status: 200, headers: headers(mime, styleNonce), body };
    } catch {
      return empty(404);
    }
  };
}

/** renderer dist의 desktop entry를 담는 첫 창 주소. */
export const DESKTOP_URL = `${SHELL_SCHEME}://desktop/index.html`;
