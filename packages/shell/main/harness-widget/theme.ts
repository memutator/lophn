// agy의 generative UI skill이 widget에 넣어 준다고 약속한 CSS 변수(skill 글에서 읽은 이름 전부)를 lophn token에 짝짓는다.
// 값이 var()라서 lophn의 appearance가 바뀌면 같이 바뀌고, 짝 자체는 문서마다 한 번만 넣는다. `--code-foreground`는 lophn token과
// 이름이 같아 짝지을 것이 없다(자기 자신을 가리키면 순환이다).
import { artifactDocumentCss } from "../artifact/theme-css.ts";

export const AGY_THEME_VARS = {
  "--background": "var(--color-surface-floor)",
  "--content": "var(--color-surface-base)",
  "--card": "var(--color-surface-subtle)",
  "--sidebar": "var(--color-surface-shell)",
  "--card-border": "var(--color-border-subtle)",
  "--border": "var(--color-border-base)",
  "--foreground": "var(--color-text-primary)",
  "--muted-foreground": "var(--color-text-muted)",
  "--placeholder": "var(--color-text-disabled)",
  "--primary": "var(--color-ink-background)",
  "--primary-foreground": "var(--color-ink-text)",
  "--secondary": "var(--color-surface-muted)",
  "--secondary-foreground": "var(--color-text-primary)",
  "--accent": "var(--color-selection)",
  "--link": "var(--color-link)",
  "--success": "var(--status-good-marker)",
  "--warning": "var(--status-warning-marker)",
  "--error": "var(--status-critical-marker)",
  "--chart-1": "var(--chart-series-0)",
  "--chart-2": "var(--chart-series-1)",
  "--chart-3": "var(--chart-series-2)",
  "--chart-4": "var(--chart-series-3)",
  "--chart-5": "var(--chart-series-4)",
  "--chart-6": "var(--chart-series-5)",
} as const;

/** `:root`에 짝을 놓는 CSS. 변수 이름과 값은 위 상수뿐이라 문서에 그대로 넣어도 된다. */
export const agyThemePairsCss = (): string =>
  `:root {\n${Object.entries(AGY_THEME_VARS)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join("\n")}\n}\n`;

// skill이 약속한 container 기본값: margin 0, padding 0, 투명한 바탕, `--foreground` 글자, 14px 본문. Tailwind의 rem이 lophn의
// 글자 크기 설정을 따라 줄지 않게 root는 16px로 고정한다(widget은 agy의 화면 기준으로 쓰였다).
const CONTAINER_CSS = `
html {
  font-size: 16px;
}
html, body {
  margin: 0;
  padding: 0;
  background: transparent;
  color: var(--foreground);
  font-family: var(--font-sans);
}
body {
  font-size: 14px;
}
`;

/** widget 문서에 넣을 CSS. token 정의와 지금 appearance, agy 변수 짝, container 기본값이다. */
export function widgetDocumentCss(appearance: string): string {
  return artifactDocumentCss(appearance) + agyThemePairsCss() + CONTAINER_CSS;
}

/**
 * 문서 안에서 도는 글이다. agy는 밝은 테마에 `<html class="light">`를 달고 canvas 같은 widget이 `themechange`로 다시 그린다.
 * 값은 이 문서의 `prefers-color-scheme`(main이 nativeTheme를 appearance 모드에 맞춘다)다.
 */
export const THEMECHANGE_SCRIPT = `{
  const light = !matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("light", light);
  window.dispatchEvent(new Event("themechange"));
}`;
