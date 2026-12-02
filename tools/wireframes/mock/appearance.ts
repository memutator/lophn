// gallery의 창에는 main이 없어 appearance를 모든 문서에 넣는 일(wiring/appearance.ts)이 없다. Settings › Appearance는
// 가짜 통로가 고른 모양을 이 문서에 바로 넣는다(renderer의 testdata/paint.ts). 여기는 다른 화면을 preset으로 보는 길이다:
// 주소에 `?appearance=mode:dark,dark_theme:tokyo-night,text_size:large`처럼 쓴다
// (쉼표로 나누고 첫 `:`가 키와 값의 경계다. accent hex는 `accent:%231d5bbf`). 값을 안 쓴 항목은 기본이다.
// theme file은 Appearance 화면의 견본 file과 같다.
import {
  APPEARANCE_DEFAULTS,
  loadThemes,
  parseAppearance,
  type ThemeFile,
} from "@lophn/ui";
import { FAKE_THEME_FILES } from "../../../packages/shell/renderer/desktop/settings/appearance/testdata/fake-source.ts";
import { paintAppearance } from "../../../packages/shell/renderer/desktop/settings/appearance/testdata/paint.ts";

import glassDark from "./themes/mac-glass-dark.json" with { type: "json" };
import glassLight from "./themes/mac-glass-light.json" with { type: "json" };

const PREVIEW_KEY = "lophn.wireframes.theme-preview";
const exampleFiles: readonly ThemeFile[] = [
  { id: "example-mac-glass-light", text: JSON.stringify(glassLight) },
  { id: "example-mac-glass-dark", text: JSON.stringify(glassDark) },
];

export function previewThemes(files: readonly ThemeFile[]) {
  const ids = new Set(files.map((file) => file.id));
  const fixtures = [...exampleFiles, ...FAKE_THEME_FILES].filter(
    (file) => !ids.has(file.id),
  );
  return loadThemes([...fixtures, ...files]);
}

export function readPreviewFiles(): readonly ThemeFile[] {
  try {
    return JSON.parse(sessionStorage.getItem(PREVIEW_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function savePreviewFiles(files: readonly ThemeFile[]): void {
  sessionStorage.setItem(PREVIEW_KEY, JSON.stringify(files));
}

export function paintAppearancePreset(query: string | null): void {
  if (query === null) return;
  const entries = Object.fromEntries(
    query.split(",").map((pair) => {
      const at = pair.indexOf(":");
      return [pair.slice(0, at), pair.slice(at + 1)];
    }),
  );
  const appearance = parseAppearance({ ...APPEARANCE_DEFAULTS, ...entries });
  if (appearance === undefined) return;
  const root = document.documentElement;
  const mode = appearance.mode;
  const theme = mode === "system" ? root.dataset.theme : mode;
  paintAppearance(appearance, previewThemes(readPreviewFiles()).list);
  root.dataset.galleryAppearance = "";
  const restore = () => {
    if (root.dataset.theme === theme) return;
    if (theme === undefined) delete root.dataset.theme;
    else root.dataset.theme = theme;
  };
  restore();
  new MutationObserver(restore).observe(root, {
    attributeFilter: ["data-theme"],
  });
}
