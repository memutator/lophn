// xterm.js 표시. 출력은 제목·색·커서 같은 표시로만 해석한다. 자동 링크(OSC 8)·파일·앱·플랫폼 동작 handler는
// 등록하지 않고, 그 escape는 parser에서 먹어 xterm 기본 동작(링크 열기 확인 창)도 생기지 않게 한다. 화면에 보이는
// http/https 글자와 파일 경로만 Ctrl/Cmd-click 하면 `onLink`·`onPathLink`로 알리고, 여는 것은 듣는 쪽이 한다.
// clipboard는 사람이 부른 command(`terminal.copy`·`terminal.paste`)와, 설정(`shell.terminal.osc52_clipboard`)이 켜진 동안
// 프로그램이 보낸 OSC 52 쓰기(최대 1 MiB)로 쓴다. OSC 52 읽기는 답하지 않는다.

import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { isHexColor, parseHex, toHex } from "../../../design/color.ts";
import type { TerminalTraceEvent } from "../../ipc/terminal.ts";
import { hasStyleNonce } from "../style-nonce.ts";
import { attachCardCellPaint } from "./card-cell-paint.ts";
import { pathMatches } from "./path-links.ts";

/** 탭 화면이 쓰는 터미널 표시. 테스트는 가짜를 끼운다. */
export interface TerminalView {
  write(text: string): void;
  /**
   * 이미 한 번 나온 출력을 다시 쓴다(탭을 다시 붙일 때). 그 출력에 들어 있던 질의(DA1 등)에 xterm이 만든
   * 응답은 onData로 나가지 않는다. program은 그 질의의 응답을 이미 받았거나 기다리지 않는다.
   */
  replay(text: string): void;
  /** 새 generation이면 화면을 비운다. 옛 출력·입력을 다시 쓰지 않는다. */
  reset(): void;
  /** 화면을 비우고 새 사본을 한 frame(DEC 2026)에 갈아 끼운다. 동기 reset 뒤 비동기 write 사이의 빈 화면 깜빡임을 막는다. */
  replace?(text: string): void;
  /** 탭 DOM에 다시 붙은 뒤 xterm 표시를 강제로 다시 그린다(WebGL atlas stale 방지). */
  refresh?(): void;
  /** 다른 tab에 card를 넘길 때 cell paint를 뗀다. */
  detach?(): void;
  /** PTY 치수로 맞춘다. 다시 붙을 때 snapshot은 PTY 치수로 직렬화돼 있어 그 치수로 써야 줄이 맞는다. */
  resize(columns: number, rows: number): void;
  /** 앞서 넣은 write/replay가 xterm에서 모두 파싱된 뒤에 부른다. */
  flush?(onDone: () => void): void;
  focus(): void;
  /** 지금 표시 영역에 맞춘 PTY 치수. 아직 잴 수 없으면 null이다. */
  fit(): { columns: number; rows: number } | null;
  /** viewport가 맨 아래(최신 줄)에 있는가. 위로 scroll해 읽는 중이면 false다. */
  atBottom?(): boolean;
  /** scroll 위치가 바뀔 때 맨 아래 여부를 알린다. */
  onScroll?(listener: (atBottom: boolean) => void): () => void;
  onData(listener: (text: string) => void): () => void;
  /** 보이는 http/https 링크를 Ctrl/Cmd-click했다. 그냥 click은 알리지 않는다. */
  onLink(listener: (url: string) => void): () => void;
  /**
   * 보이는 파일 경로에 link를 단다. `resolve`가 그 글자를 디스크에 있는 절대 경로로 바꾸면(없으면 null) 밑줄이
   * 생기고, Ctrl/Cmd-click하면 `open`을 부른다.
   */
  onPathLink(handlers: {
    resolve(path: string): Promise<string | null>;
    open(path: string, line: number | undefined): void;
  }): () => void;
  /**
   * 진단 기록에 남길 일. mode 바뀜, mouse 누름·뗌과 그때 xterm이 mouse를 받는 중이었는지, 누른 자리 맨 위 요소,
   * PTY로 보낸 입력의 종류. 친 글과 출력 내용은 싣지 않는다.
   */
  onTrace(listener: (event: TerminalTraceEvent) => void): () => void;
  /**
   * 고른 글을 OS clipboard에 쓴다. 고른 글이 없으면 아무것도 하지 않는다(그래도 key는 먹는다).
   * shell 창 session은 web clipboard permission을 거절하므로 main이 쓴다.
   */
  copySelection(): void;
  /** OS clipboard 글을 terminal에 붙여 넣는다. xterm이 bracketed paste로 감싸 줄마다 실행되지 않는다. */
  paste(): void;
  /** 준비된 글(붙여 넣거나 drop한 이미지 경로 등)을 terminal에 붙여 넣는다. */
  pasteText?(text: string): void;
  /** 프로그램이 OSC 52로 OS clipboard에 썼다(byte 수). 탭이 짧은 toast를 띄운다. */
  onOsc52Copy?(listener: (bytes: number) => void): () => void;
  dispose(): void;
}

/** OSC 52 clipboard 쓰기 최대 크기(디코드 후 1 MiB). */
export const OSC52_MAX_BYTES = 1024 * 1024;
const OSC52_BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/** OSC 52 데이터(`Pc;Pd`)를 디코드한다. 읽기(`?`)·빈 값·잘못된 base64·1 MiB 초과는 null이다. */
export function decodeOsc52Write(
  data: string,
): { text: string; bytes: number } | null {
  const semi = data.indexOf(";");
  if (semi < 0) return null;
  const payload = data.slice(semi + 1).replace(/\s+/g, "");
  if (payload === "" || payload === "?") return null;
  if (payload.length % 4 !== 0 || !OSC52_BASE64_PATTERN.test(payload)) {
    return null;
  }
  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  const expected = (payload.length / 4) * 3 - padding;
  if (expected <= 0 || expected > OSC52_MAX_BYTES) return null;
  try {
    const raw = atob(payload);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    if (bytes.byteLength === 0 || bytes.byteLength > OSC52_MAX_BYTES) {
      return null;
    }
    return { text: new TextDecoder().decode(bytes), bytes: bytes.byteLength };
  } catch {
    return null;
  }
}

/** OS clipboard. main이 쓰고 읽는다. 실패하면 copy는 조용히 끝나고 paste는 빈 글이다. */
export interface TerminalClipboard {
  copy(text: string): Promise<void>;
  paste(): Promise<string>;
}

/** 출력이 바꿔도 동작이 생기지 않게 먹는 OSC 번호. 8은 링크다. */
const SWALLOWED_OSC = [8] as const;

/** 진단 기록에 남기는 DEC mode: mouse tracking·인코딩, focus 알림, alternate screen, bracketed paste, 동기 출력. */
const TRACED_MODES = [
  9, 1000, 1002, 1003, 1004, 1005, 1006, 1015, 1016, 1047, 1049, 2004, 2026,
];

/** PTY로 보낸 입력의 종류. 글 자체는 남기지 않는다. */
function sentKind(text: string): string {
  if (!text.startsWith("\u001b[")) return "keys";
  const body = text.slice(2);
  if (body.startsWith("<")) {
    const button = Number.parseInt(body.slice(1), 10);
    if (button & 64) return "mouse_wheel";
    return button & 32 ? "mouse_motion" : "mouse";
  }
  if (body === "I" || body === "O") return "focus";
  // DA·CPR·DECRQM 같은 질의 답.
  if (/^[?>]?[\d;]*\$?[cnRy]$/.test(body)) return "reply";
  return "keys";
}

/** 요소 이름: tag와 첫 class. */
function describe(element: Element): string {
  const first = element.classList[0];
  const name = element.tagName.toLowerCase();
  return (first === undefined ? name : `${name}.${first}`).slice(0, 80);
}

interface CellLike {
  isInverse(): number;
  isFgRGB(): boolean;
  isFgPalette(): boolean;
  getFgColor(): number;
  isBgRGB(): boolean;
  isBgPalette(): boolean;
  getBgColor(): number;
  getChars(): string;
  getWidth(): number;
}

interface LineLike {
  readonly length: number;
  getCell(x: number, cell?: CellLike): CellLike | undefined;
}

interface BufferLike {
  readonly type: "normal" | "alternate";
  readonly baseY: number;
  readonly viewportY: number;
  getLine(y: number): LineLike | undefined;
  getNullCell(): CellLike;
}

interface LinkLike {
  range: {
    start: { x: number; y: number };
    end: { x: number; y: number };
  };
  text: string;
  activate(event: MouseEvent, text: string): void;
}

interface XtermLike {
  readonly cols: number;
  options: {
    theme?: Record<string, string | undefined>;
    lophnCardBackground?: boolean;
  };
  // xterm has no public palette getter. The theme service includes live OSC 4 changes.
  readonly _core?: {
    _themeService?: {
      readonly colors: { readonly ansi: readonly { css: string }[] };
      onChangeColors(listener: () => void): { dispose(): void };
    };
  };
  readonly rows: number;
  readonly element: HTMLElement | undefined;
  readonly buffer: { readonly active: BufferLike };
  readonly unicode: { activeVersion: string };
  onRender(listener: () => void): { dispose(): void };
  readonly parser: {
    registerOscHandler(
      ident: number,
      callback: (data: string) => boolean,
    ): { dispose(): void };
    registerCsiHandler(
      id: { prefix?: string; final: string },
      callback: (params: (number | number[])[]) => boolean,
    ): { dispose(): void };
    registerEscHandler(
      id: { final: string },
      callback: () => boolean,
    ): { dispose(): void };
  };
  hasSelection(): boolean;
  getSelection(): string;
  paste(data: string): void;
  registerLinkProvider(provider: {
    provideLinks(
      y: number,
      callback: (links: LinkLike[] | undefined) => void,
    ): void;
  }): { dispose(): void };
  open(element: HTMLElement): void;
  loadAddon(addon: unknown): void;
  write(data: string, callback?: () => void): void;
  reset(): void;
  resize(columns: number, rows: number): void;
  refresh?(start: number, end: number): void;
  focus(): void;
  onData(listener: (data: string) => void): { dispose(): void };
  onBinary(listener: (data: string) => void): { dispose(): void };
  onScroll(listener: (ydisp: number) => void): { dispose(): void };
  dispose(): void;
}

interface FitLike {
  fit(): void;
  proposeDimensions?(): { cols: number; rows: number } | undefined;
}

interface WebglLike {
  onContextLoss(listener: () => void): unknown;
  dispose(): void;
}

interface XtermParts {
  Terminal: new (options: Record<string, unknown>) => XtermLike;
  FitAddon: new () => FitLike;
  Unicode11Addon: new () => unknown;
  WebglAddon: new () => WebglLike;
  WebLinksAddon: new (
    handler: (
      event: { ctrlKey: boolean; metaKey: boolean },
      uri: string,
    ) => void,
  ) => unknown;
}

const REAL: XtermParts = {
  Terminal: Terminal as unknown as XtermParts["Terminal"],
  FitAddon: FitAddon as unknown as XtermParts["FitAddon"],
  Unicode11Addon: Unicode11Addon as unknown as XtermParts["Unicode11Addon"],
  WebLinksAddon: WebLinksAddon as unknown as XtermParts["WebLinksAddon"],
  WebglAddon: WebglAddon as unknown as XtermParts["WebglAddon"],
};

function token(element: HTMLElement, name: string): string | undefined {
  const value = getComputedStyle(element).getPropertyValue(name).trim();
  return value.length > 0 ? value : undefined;
}

/** 사람이 고른 코드 글꼴 굵기. xterm은 CSS를 따르지 않아 token을 숫자로 넘긴다. */
function monoWeight(element: HTMLElement): number | undefined {
  const weight = Number.parseInt(
    token(element, "--font-weight-mono") ?? "",
    10,
  );
  return Number.isFinite(weight) ? weight : undefined;
}

const ANSI = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
] as const;
const ANSI_TOKENS = ANSI.flatMap((name) => [
  { option: name, token: `--terminal-${name}` },
  {
    option: `bright${name[0].toUpperCase()}${name.slice(1)}`,
    token: `--terminal-bright-${name}`,
  },
]);

function themeOf(
  element: HTMLElement,
  base: string | undefined,
): Record<string, string | undefined> {
  const background = isHexColor(base) ? toHex(parseHex(base)) : "#000000";
  const theme: Record<string, string | undefined> = {
    // RGB는 xterm의 대비 계산·반전 글자·OSC 11 응답에 쓰고, 표시는 host의 바탕이 비치게 한다.
    background: `${background}00`,
    foreground: token(element, "--color-text-primary"),
    cursor: token(element, "--color-text-primary"),
    cursorAccent: background,
    selectionBackground: token(element, "--color-selection"),
    // xterm overview ruler가 그리는 왼쪽 1px 줄을 비워 host 바탕을 잇는다.
    overviewRulerBorder: `${background}00`,
  };
  for (const color of ANSI_TOKENS) {
    theme[color.option] = token(element, color.token);
  }
  return theme;
}

/**
 * token 값이 바뀌면(theme, Appearance의 insertCSS) 부른다. xterm은 색을 CSS가 아니라 option으로 받으므로,
 * 그 token을 쓰는 보이지 않는 요소의 transition으로 바뀜을 안다. 숨은 탭에서는 transition이 돌지 않으니
 * fit 때도 다시 읽는다.
 */
function watchTokens(host: HTMLElement, onChange: () => void): () => void {
  const probe = host.ownerDocument.createElement("span");
  probe.setAttribute("aria-hidden", "true");
  Object.assign(probe.style, {
    position: "absolute",
    width: "0",
    height: "0",
    visibility: "hidden",
    pointerEvents: "none",
    backgroundColor: "var(--role-card-color)",
    outlineColor: "var(--role-card-paint)",
    color: "var(--color-text-primary)",
    borderTopColor: "var(--color-selection)",
    boxShadow: [
      ...ANSI_TOKENS.map(({ token }) => `0 0 var(${token})`),
      "0 0 var(--role-floating-paint)",
      "0 0 var(--role-floating-color)",
    ].join(", "),
    transition:
      "background-color 1ms, color 1ms, border-top-color 1ms, box-shadow 1ms, outline-color 1ms",
  });
  probe.addEventListener("transitionend", onChange);
  host.appendChild(probe);
  return () => {
    probe.removeEventListener("transitionend", onChange);
    probe.remove();
  };
}

// 256색 palette에서 16 위는 xterm 표준 6×6×6 cube와 회색 24단이다. 아래 16은 theme의 ANSI 색이다.
const CUBE = [0, 95, 135, 175, 215, 255];

function paletteColor(
  index: number,
  theme: Record<string, string | undefined>,
  term: XtermLike,
): string | undefined {
  const live = term._core?._themeService?.colors.ansi[index];
  if (live !== undefined) return live.css;
  if (index < 16) {
    const name = ANSI[index % 8];
    return theme[
      index < 8 ? name : `bright${name[0].toUpperCase()}${name.slice(1)}`
    ];
  }
  if (index < 232) {
    const i = index - 16;
    return rgb(
      (CUBE[Math.floor(i / 36)] << 16) |
        (CUBE[Math.floor(i / 6) % 6] << 8) |
        CUBE[i % 6],
    );
  }
  const gray = 8 + (index - 232) * 10;
  return rgb((gray << 16) | (gray << 8) | gray);
}

function rgb(value: number): string {
  return `#${value.toString(16).padStart(6, "0")}`;
}

/** cell이 화면에 칠하는 바탕색. 뒤집힌 cell은 글자색이 바탕이다. */
function cellBackground(
  cell: CellLike,
  theme: Record<string, string | undefined>,
  term: XtermLike,
): string | undefined {
  if (cell.isInverse() !== 0) {
    if (cell.isFgRGB()) return rgb(cell.getFgColor());
    if (cell.isFgPalette()) return paletteColor(cell.getFgColor(), theme, term);
    return theme.foreground;
  }
  if (cell.isBgRGB()) return rgb(cell.getBgColor());
  if (cell.isBgPalette()) return paletteColor(cell.getBgColor(), theme, term);
  return undefined;
}

type CardCellPaint = NonNullable<ReturnType<typeof attachCardCellPaint>>;

function terminalSurface(host: HTMLElement) {
  const reduce = host.ownerDocument.defaultView?.matchMedia?.(
    "(prefers-reduced-transparency: reduce)",
  ).matches;
  const role =
    !reduce &&
    host.closest("[data-float-panel]") !== null &&
    token(host, "--float-surface-role") === "floating"
      ? "floating"
      : "card";
  const color = token(host, `--role-${role}-color`);
  const translucent =
    !reduce &&
    ((color?.length === 9 && color.slice(-2).toLowerCase() !== "ff") ||
      Number(token(host, `--role-${role}-opacity`) ?? "1") < 1);
  return { color, translucent };
}

/**
 * 일반 SGR 배경은 card paint의 alpha를 그대로 두고 색을 바꾼다. Alternate
 * buffer에서는 가장자리 cell 색을 여백과 scrollbar 자리까지 잇는다.
 */
function paintBackgrounds(
  term: XtermLike,
  edge: HTMLCanvasElement,
  theme: Record<string, string | undefined>,
  card: CardCellPaint | null,
): void {
  const context = edge.getContext("2d");
  const buffer = term.buffer.active;
  const alternate = buffer.type === "alternate";
  if ((!alternate && card === null) || term.cols === 0 || term.rows === 0) {
    context?.clearRect(0, 0, edge.width, edge.height);
    return;
  }
  const box = edge.getBoundingClientRect();
  const grid = term.element
    ?.querySelector(".xterm-screen")
    ?.getBoundingClientRect();
  if (grid === undefined || grid.width === 0 || box.width === 0) return;
  const ratio = globalThis.devicePixelRatio || 1;
  const px = (value: number) => Math.round(value * ratio);
  const width = px(box.width);
  const height = px(box.height);
  if (edge.width !== width) edge.width = width;
  if (edge.height !== height) edge.height = height;
  context?.clearRect(0, 0, width, height);
  const left = px(grid.left - box.left);
  const top = px(grid.top - box.top);
  const right = px(grid.right - box.left);
  const bottom = px(grid.bottom - box.top);
  const rowAt = (y: number) =>
    top + Math.round(((bottom - top) * y) / term.rows);
  const colAt = (x: number) =>
    left + Math.round(((right - left) * x) / term.cols);

  const paths = new Map<string, string>();
  const frame = card?.surface.getBoundingClientRect();
  const xOffset =
    frame === undefined ? 0 : box.left - frame.left - card!.surface.clientLeft;
  const yOffset =
    frame === undefined ? 0 : box.top - frame.top - card!.surface.clientTop;
  const add = (
    color: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) => {
    const w = (x1 - x0) / ratio;
    const h = (y1 - y0) / ratio;
    const rect = `M${xOffset + x0 / ratio},${yOffset + y0 / ratio}h${w}v${h}h-${w}z`;
    paths.set(color, (paths.get(color) ?? "") + rect);
  };

  const cell = buffer.getNullCell();
  if (card !== null) {
    for (let y = 0; y < term.rows; y += 1) {
      const line = buffer.getLine(buffer.viewportY + y);
      let start = 0;
      let previous: string | undefined;
      for (let x = 0; x <= term.cols; x += 1) {
        const found = x < term.cols ? line?.getCell(x, cell) : undefined;
        const color =
          found && !found.isInverse()
            ? cellBackground(found, theme, term)
            : undefined;
        if (color === previous) continue;
        if (previous !== undefined)
          add(previous, colAt(start), rowAt(y), colAt(x), rowAt(y + 1));
        start = x;
        previous = color;
      }
    }
  }
  if (alternate) {
    const fill = (
      x: number,
      y: number,
      x0: number,
      y0: number,
      x1: number,
      y1: number,
    ) => {
      if (x1 <= x0 || y1 <= y0) return;
      const found = buffer.getLine(buffer.viewportY + y)?.getCell(x, cell);
      if (found === undefined) return;
      const color = cellBackground(found, theme, term);
      if (color === undefined) return;
      if (card !== null && !found.isInverse()) add(color, x0, y0, x1, y1);
      else if (context !== null) {
        context.fillStyle = color;
        context.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
    };
    const last = { x: term.cols - 1, y: term.rows - 1 };
    for (let y = 0; y < term.rows; y += 1) {
      fill(0, y, 0, rowAt(y), left, rowAt(y + 1));
      fill(last.x, y, right, rowAt(y), width, rowAt(y + 1));
    }
    for (let x = 0; x < term.cols; x += 1) {
      const x0 = x === 0 ? 0 : colAt(x);
      const x1 = x === last.x ? width : colAt(x + 1);
      fill(x, 0, x0, 0, x1, top);
      fill(x, last.y, x0, bottom, x1, height);
    }
  }
  if (frame !== undefined) card?.paint(frame, paths);
}

/** shell CSP는 inline <style>을 막는다. xterm이 넣는 <style>의 글을 constructable stylesheet로 옮긴다. */
function adoptInlineStyles(root: HTMLElement): () => void {
  const document = root.ownerDocument;
  const sheets = new Map<HTMLStyleElement, CSSStyleSheet>();
  const adopt = (element: HTMLStyleElement) => {
    let sheet = sheets.get(element);
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheets.set(element, sheet);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }
    sheet.replaceSync(element.textContent ?? "");
  };
  const visit = (node: Node) => {
    if (node instanceof HTMLStyleElement) adopt(node);
    else if (node instanceof Element) {
      for (const style of node.querySelectorAll("style")) adopt(style);
    }
  };
  visit(root);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const parent = record.target;
      if (parent instanceof HTMLStyleElement) adopt(parent);
      for (const node of record.addedNodes) visit(node);
    }
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  return () => {
    observer.disconnect();
    const removed = new Set(sheets.values());
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (sheet) => !removed.has(sheet),
    );
  };
}

/**
 * xterm.js를 host 요소에 연다. edge는 host를 둘러싼 여백 전체를 덮는 canvas이고 `paintBackgrounds`가 칠한다.
 * clipboard가 없으면 `copySelection`·`paste`는 아무것도 하지 않는다. parts는 테스트가 바꾼다.
 */
export function createXtermView(
  host: HTMLElement,
  edge: HTMLCanvasElement,
  parts: XtermParts = REAL,
  clipboard: TerminalClipboard | null = null,
  options: { windowsConpty?: boolean; osc52Enabled?: () => boolean } = {},
): TerminalView {
  const surface = terminalSurface(host);
  let theme = themeOf(host, surface.color);
  let card = surface.translucent ? attachCardCellPaint(host) : null;
  const detachCard = () => {
    card?.detach();
    card = null;
  };
  const term = new parts.Terminal({
    // 색·글꼴은 design token을 읽는다. clipboard 관련 option은 주지 않는다.
    fontFamily: token(host, "--font-mono"),
    fontWeight: monoWeight(host),
    fontSize: Number.parseFloat(token(host, "--type-small-size") ?? "") || 13,
    cursorBlink: true,
    allowTransparency: true,
    lophnCardBackground: card !== null,
    scrollback: 10_000,
    // xterm 6.0은 scrollbar 폭을 overviewRuler.width로만 정하고, addon-fit도 그 폭(없으면 14px)만큼 오른쪽을
    // 비워 둔다. 기본 14px 자리는 alternate buffer(scrollback 없음)에서 영영 비어 TUI 배경이 오른쪽에서 크게
    // 끊겨 보인다. 탭 왼쪽 여백(--space-2)과 같은 폭으로 줄이고 .screen은 오른쪽 여백을 비워, scrollbar 자리가
    // 오른쪽 여백을 겸해 양쪽 간격이 같게 한다.
    overviewRuler: { width: Number.parseFloat(token(host, "--space-2") ?? "") },
    theme,
    // 로컬 Windows ConPTY 터미널은 ConPTY 줄 증가·scrollback 호환 옵션을 켠다. 원격 사본에는 켜지 않는다.
    ...(options.windowsConpty === true
      ? { windowsPty: { backend: "conpty", buildNumber: 22621 } }
      : {}),
    // unicode(글자 폭) API가 proposed다.
    allowProposedApi: true,
  });
  // 기본 Unicode 6 폭표는 이모지(🔥✅🚀)를 1칸으로 센다. TUI(OpenCode, Claude Code)는 2칸으로 그리므로 그 줄의 뒤가
  // 한 칸씩 밀리고, 바뀐 칸만 다시 그리는 TUI 화면이 크게 깨진다. core PTY host의 화면(`packages/core/terminals/host/screen.ts`)도 같은 폭표다.
  term.loadAddon(new parts.Unicode11Addon());
  term.unicode.activeVersion = "11";
  let shown = JSON.stringify(theme);
  const retheme = () => {
    const surface = terminalSurface(host);
    if (surface.translucent) card ??= attachCardCellPaint(host);
    else detachCard();
    const compositing = card !== null;
    if (term.options.lophnCardBackground !== compositing) {
      term.options.lophnCardBackground = compositing;
      term.refresh?.(0, term.rows - 1);
    }
    const next = themeOf(host, surface.color);
    const key = JSON.stringify(next);
    if (key === shown) return;
    shown = key;
    theme = next;
    term.options.theme = next;
  };
  const traceListeners = new Set<(event: TerminalTraceEvent) => void>();
  const trace = (event: TerminalTraceEvent) => {
    for (const listener of traceListeners) listener(event);
  };
  const swallowed = SWALLOWED_OSC.map((ident) =>
    term.parser.registerOscHandler(ident, () => true),
  );
  // 진단 기록: TUI가 켜고 끈 mode. mouse가 죽는 일은 mode와 인코딩이 어긋나서 생겼다.
  const traceModes = (set: boolean) => (params: (number | number[])[]) => {
    const modes = params.filter(
      (param): param is number =>
        typeof param === "number" && TRACED_MODES.includes(param),
    );
    if (modes.length > 0) trace({ e: "mode", set, modes: modes.join(",") });
    return false;
  };
  const parsing = [
    term.parser.registerCsiHandler(
      { prefix: "?", final: "h" },
      traceModes(true),
    ),
    term.parser.registerCsiHandler(
      { prefix: "?", final: "l" },
      traceModes(false),
    ),
    term.parser.registerEscHandler({ final: "c" }, () => {
      trace({ e: "ris" });
      return false;
    }),
  ];
  const osc52Listeners = new Set<(bytes: number) => void>();
  // 진단 기록: 누른 자리 맨 위 요소(덮은 것이 있는지), 그때 xterm이 mouse를 TUI에 넘기는 중이었는지, 뗀 곳이 터미널
  // 밖인지, 뗀 뒤 xterm 선택이 생겼는지.
  const tuiMouse = () =>
    term.element?.classList.contains("enable-mouse-events") ?? false;
  const pointerFacts = (event: PointerEvent): TerminalTraceEvent => {
    const top = host.ownerDocument.elementFromPoint(
      event.clientX,
      event.clientY,
    );
    return {
      button: event.button,
      shift: event.shiftKey,
      tui_mouse: tuiMouse(),
      top: top === null ? null : describe(top),
      inside: top !== null && host.contains(top),
    };
  };
  const releasedOutside = (event: PointerEvent) => {
    host.ownerDocument.removeEventListener("pointerup", releasedOutside, true);
    if (!host.contains(event.target as Node | null))
      trace({ e: "pointerup_outside", ...pointerFacts(event) });
  };
  const pressed = (event: PointerEvent) => {
    trace({ e: "pointerdown", ...pointerFacts(event) });
    host.ownerDocument.addEventListener("pointerup", releasedOutside, true);
  };
  const released = (event: PointerEvent) => {
    trace({ e: "pointerup", ...pointerFacts(event) });
    // xterm은 같은 pointerup에서 선택을 정한다. 그 뒤에 읽는다.
    setTimeout(() => {
      trace({
        e: "selection",
        has: term.hasSelection(),
        length: term.getSelection().length,
      });
    }, 0);
  };
  const wheeled = () => trace({ e: "wheel", tui_mouse: tuiMouse() });
  const focused = () => trace({ e: "focus" });
  const blurred = () => trace({ e: "blur" });
  host.addEventListener("pointerdown", pressed, true);
  host.addEventListener("pointerup", released, true);
  host.addEventListener("wheel", wheeled, { capture: true, passive: true });
  host.addEventListener("focusin", focused, true);
  host.addEventListener("focusout", blurred, true);
  swallowed.push(
    term.parser.registerOscHandler(52, (data) => {
      const semi = data.indexOf(";");
      const payload = semi < 0 ? "" : data.slice(semi + 1).trim();
      const read = payload === "?";
      const enabled = options.osc52Enabled?.() ?? true;
      trace({ e: "osc52", enabled, read });
      if (!enabled || clipboard === null || read) return true;
      const decoded = decodeOsc52Write(data);
      if (decoded === null) return true;
      void clipboard.copy(decoded.text);
      for (const listener of osc52Listeners) listener(decoded.bytes);
      return true;
    }),
  );
  const fitAddon = new parts.FitAddon();
  term.loadAddon(fitAddon);
  const linkListeners = new Set<(url: string) => void>();
  // window.open이나 기본 동작은 쓰지 않는다. 그냥 click은 글을 고르는 데 쓰이므로 무시한다.
  term.loadAddon(
    new parts.WebLinksAddon((event, uri) => {
      if (!event.ctrlKey && !event.metaKey) return;
      for (const listener of linkListeners) listener(uri);
    }),
  );
  let pathLinks: Parameters<TerminalView["onPathLink"]>[0] | null = null;
  const pathProvider = term.registerLinkProvider({
    provideLinks(y, callback) {
      const handlers = pathLinks;
      const line = term.buffer.active.getLine(y - 1);
      if (handlers === null || line === undefined) return callback(undefined);
      // 넓은 글자(한글)는 cell 둘을 쓰므로 글자 index마다 column(1부터)을 적는다.
      let text = "";
      const columns: number[] = [];
      const cell = term.buffer.active.getNullCell();
      for (let x = 0; x < line.length; x += 1) {
        const found = line.getCell(x, cell);
        if (found === undefined || found.getWidth() === 0) continue;
        const chars = found.getChars() || " ";
        for (let i = 0; i < chars.length; i += 1) columns.push(x + 1);
        text += chars;
      }
      const matches = pathMatches(text);
      if (matches.length === 0) return callback(undefined);
      void Promise.all(
        matches.map(async (match) => {
          const absolute = await handlers.resolve(match.path).catch(() => null);
          if (absolute === null) return null;
          const link: LinkLike = {
            range: {
              start: { x: columns[match.start]!, y },
              end: { x: columns[match.end - 1]!, y },
            },
            text: text.slice(match.start, match.end),
            activate(event) {
              if (event.ctrlKey || event.metaKey)
                handlers.open(absolute, match.line);
            },
          };
          return link;
        }),
      ).then((links) => {
        const kept = links.filter((link) => link !== null);
        callback(kept.length === 0 ? undefined : kept);
      });
    },
  });
  const release =
    !hasStyleNonce(host.ownerDocument) &&
    typeof MutationObserver === "function" &&
    typeof CSSStyleSheet === "function" &&
    "adoptedStyleSheets" in host.ownerDocument
      ? adoptInlineStyles(host)
      : () => {};
  term.open(host);
  // 셀은 WebGL renderer가 그린다(빠르다). 숨은(0x0) 컨테이너에 먼저 붙이면 Windows ANGLE에서 atlas가 깨질 수 있어
  // 보이는 크기일 때만 붙인다. context를 반복해서 잃으면 DOM renderer에 머물러 깜빡임 loop를 막는다.
  // DOM renderer도 truecolor를 칠한다(shell CSP의 `style-src-attr`).
  const MAX_WEBGL_LOSSES = 2;
  let webgl: WebglLike | null = null;
  let webglLosses = 0;
  const hostVisible = () =>
    host.isConnected &&
    (typeof host.clientWidth !== "number" ||
      (host.clientWidth > 0 && host.clientHeight > 0));
  const attachWebgl = () => {
    if (webgl !== null || webglLosses >= MAX_WEBGL_LOSSES || !hostVisible()) {
      return;
    }
    const addon = new parts.WebglAddon();
    try {
      term.loadAddon(addon);
    } catch {
      addon.dispose();
      return;
    }
    webgl = addon;
    addon.onContextLoss(() => {
      webglLosses += 1;
      trace({ e: "webgl_lost", count: webglLosses });
      addon.dispose();
      if (webgl === addon) webgl = null;
    });
  };
  attachWebgl();
  const unwatch =
    typeof getComputedStyle === "function"
      ? watchTokens(host, retheme)
      : () => {};
  // 화면을 다시 그릴 때마다(출력, buffer 바꿈, resize, theme) 여백도 다시 칠한다.
  const paint = () => paintBackgrounds(term, edge, theme, card);
  const rendered = term.onRender(paint);
  const palette = term._core?._themeService?.onChangeColors(paint);
  // 다시 쓰는 출력이 끝나기 전에 나온 응답을 거른다. write 큐는 순서대로 처리되므로 callback이 불릴 때까지가
  // 그 출력의 구문 분석 구간이고, 그 뒤에 쓴 새 출력의 응답은 그대로 나간다.
  // resize·fit·reset도 진행 중인 write 뒤에 세워(core의 screen.ts와 같은 순서), 재연결 snapshot이 PTY 치수로
  // 모두 파싱된 뒤에 탭 치수로 reflow되게 한다.
  let disposed = false;
  let pendingWrites = 0;
  let targetCols = term.cols;
  let targetRows = term.rows;
  let replaying = 0;
  let fitted = { cols: 0, rows: 0 };
  const writeQueued = (text: string, onDone?: () => void) => {
    pendingWrites += 1;
    term.write(text, () => {
      pendingWrites -= 1;
      onDone?.();
    });
  };
  const applyResize = (columns: number, rows: number, after?: () => void) => {
    if (columns === targetCols && rows === targetRows) {
      after?.();
      return;
    }
    targetCols = columns;
    targetRows = rows;
    if (pendingWrites === 0) {
      if (columns !== term.cols || rows !== term.rows) {
        term.resize(columns, rows);
      }
      after?.();
      return;
    }
    writeQueued("", () => {
      if (disposed) return;
      if (columns !== term.cols || rows !== term.rows) {
        term.resize(columns, rows);
      }
      after?.();
    });
  };
  return {
    write: (text) => writeQueued(text),
    replay(text) {
      replaying += 1;
      writeQueued(text, () => {
        replaying -= 1;
      });
    },
    reset() {
      trace({ e: "view_reset" });
      if (pendingWrites === 0) {
        term.reset();
        return;
      }
      writeQueued("", () => {
        if (!disposed) term.reset();
      });
    },
    replace(text) {
      trace({ e: "view_replace" });
      replaying += 1;
      // RIS와 새 화면을 한 write 안에서 DEC 2026으로 감싸 비운 frame이 먼저 그려지지 않게 한다.
      writeQueued(`\x1bc\x1b[?2026h${text}\x1b[?2026l`, () => {
        replaying -= 1;
      });
    },
    refresh() {
      retheme();
      if (term.rows > 0) term.refresh?.(0, term.rows - 1);
    },
    detach: detachCard,
    resize(columns, rows) {
      if (columns === targetCols && rows === targetRows) return;
      trace({ e: "view_resize", cols: columns, rows });
      applyResize(columns, rows);
    },
    flush(onDone) {
      if (pendingWrites === 0) {
        onDone();
        return;
      }
      writeQueued("", () => {
        if (!disposed) onDone();
      });
    },
    focus() {
      attachWebgl();
      term.focus();
    },
    fit() {
      retheme();
      attachWebgl();
      let cols: number;
      let rows: number;
      if (fitAddon.proposeDimensions !== undefined) {
        let proposed: { cols: number; rows: number } | undefined;
        try {
          proposed = fitAddon.proposeDimensions();
        } catch {
          return null;
        }
        if (
          proposed === undefined ||
          !Number.isFinite(proposed.cols) ||
          !Number.isFinite(proposed.rows) ||
          proposed.cols <= 0 ||
          proposed.rows <= 0
        ) {
          return null;
        }
        cols = proposed.cols;
        rows = proposed.rows;
        if (pendingWrites === 0) {
          try {
            fitAddon.fit();
          } catch {
            return null;
          }
          targetCols = term.cols;
          targetRows = term.rows;
          cols = term.cols;
          rows = term.rows;
          // cols·rows가 그대로인 크기 바뀜은 다시 그리지 않으므로 여백 폭은 여기서 맞춘다.
          paint();
        } else {
          applyResize(cols, rows, paint);
        }
      } else {
        try {
          fitAddon.fit();
        } catch {
          return null;
        }
        targetCols = term.cols;
        targetRows = term.rows;
        cols = term.cols;
        rows = term.rows;
        // cols·rows가 그대로인 크기 바뀜은 다시 그리지 않으므로 여백 폭은 여기서 맞춘다.
        paint();
      }
      if (cols !== fitted.cols || rows !== fitted.rows) {
        fitted = { cols, rows };
        trace({ e: "fit", ...fitted });
      }
      return cols > 0 && rows > 0 ? { columns: cols, rows } : null;
    },
    atBottom() {
      const active = term.buffer.active;
      return active.viewportY >= active.baseY;
    },
    onScroll(listener) {
      const subscription = term.onScroll(() => {
        const active = term.buffer.active;
        listener(active.viewportY >= active.baseY);
      });
      return () => subscription.dispose();
    },
    onData(listener) {
      const subscription = term.onData((text) => {
        trace({
          e: "sent",
          kind: replaying === 0 ? sentKind(text) : "suppressed",
        });
        if (replaying === 0) listener(text);
      });
      // mouse report 인코딩을 고르지 않은 TUI(?1000h만)에는 xterm이 X10 report를 onBinary로 낸다. 입력은 UTF-8 글로
      // 가므로 0x80 아래(칸 95 안)만 그대로 보낸다. 그 밖은 X10으로 나타낼 수 없는 자리다.
      const binary = term.onBinary((text) => {
        const ascii = [...text].every((c) => c.charCodeAt(0) < 0x80);
        trace({ e: "sent", kind: ascii ? "mouse_x10" : "x10_dropped" });
        if (replaying === 0 && ascii) listener(text);
      });
      return () => {
        subscription.dispose();
        binary.dispose();
      };
    },
    onLink(listener) {
      linkListeners.add(listener);
      return () => linkListeners.delete(listener);
    },
    onPathLink(handlers) {
      pathLinks = handlers;
      return () => {
        if (pathLinks === handlers) pathLinks = null;
      };
    },
    onTrace(listener) {
      traceListeners.add(listener);
      return () => traceListeners.delete(listener);
    },
    copySelection() {
      if (clipboard !== null && term.hasSelection()) {
        void clipboard.copy(term.getSelection());
      }
    },
    paste() {
      if (clipboard === null) return;
      void clipboard.paste().then((text) => {
        if (text !== "") term.paste(text);
      });
    },
    pasteText(text) {
      if (text !== "") term.paste(text);
    },
    onOsc52Copy(listener) {
      osc52Listeners.add(listener);
      return () => osc52Listeners.delete(listener);
    },
    dispose() {
      disposed = true;
      host.removeEventListener("pointerdown", pressed, true);
      host.removeEventListener("pointerup", released, true);
      host.removeEventListener("wheel", wheeled, true);
      host.removeEventListener("focusin", focused, true);
      host.removeEventListener("focusout", blurred, true);
      host.ownerDocument.removeEventListener(
        "pointerup",
        releasedOutside,
        true,
      );
      for (const handler of parsing) handler.dispose();
      traceListeners.clear();
      osc52Listeners.clear();
      for (const handler of swallowed) handler.dispose();
      rendered.dispose();
      palette?.dispose();
      detachCard();
      pathProvider.dispose();
      unwatch();
      release();
      webgl?.dispose();
      webgl = null;
      term.dispose();
    },
  };
}
