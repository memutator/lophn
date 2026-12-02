import assert from "node:assert/strict";
import { test } from "node:test";

import {
  APPEARANCE_DEFAULTS,
  appearanceCss,
  isFontName,
  modeColors,
  parseAppearance,
} from "./appearance.ts";
import { contrast } from "./color.ts";
import {
  BUILT_IN_THEMES,
  type ColorTheme,
  contrastProblems,
  loadThemes,
  pickTheme,
} from "./themes.ts";

// Custom 글꼴 이름은 모든 문서(앱 view 포함)에 넣는 CSS 안으로 들어간다. 그 문자열이 따옴표나 규칙을 열 수 없어야 한다.
const DANGEROUS = [
  '"; } body { display: none } /*',
  'a"b',
  "a\\b",
  "a;b",
  "a}b",
  "a{b",
  "a(b)",
  "a/**/b",
  "a\nb",
  "a</style><script>",
  "url(https://evil.example/x)",
  "a:b",
  "'a'",
  "x".repeat(65),
  "",
];

test("Custom 글꼴 이름의 위험한 글자는 CSS에 들어가지 않는다", () => {
  for (const name of DANGEROUS) {
    assert.ok(!isFontName(name), JSON.stringify(name));
    const chosen = {
      ...APPEARANCE_DEFAULTS,
      font: "custom",
      code_font: "custom",
    };
    const parsed = parseAppearance({
      ...chosen,
      font_custom: name,
      code_font_custom: name,
    });
    assert.deepStrictEqual(parsed?.font_custom, "");
    assert.deepStrictEqual(parsed?.code_font_custom, "");
    // parse를 거치지 않고 바로 만들어도 이름은 CSS에 쓰이지 않는다.
    const css = appearanceCss({
      ...APPEARANCE_DEFAULTS,
      font: "custom",
      font_custom: name,
      code_font: "custom",
      code_font_custom: name,
    });
    assert.deepStrictEqual(css, "", JSON.stringify(name));
  }
  for (const name of ["Fira Sans", "나눔고딕", "JetBrains_Mono-2"]) {
    assert.ok(isFontName(name), name);
    const css = appearanceCss({
      ...APPEARANCE_DEFAULTS,
      font: "custom",
      font_custom: name,
    });
    assert.ok(css.includes(`--font-sans: "${name}", `), css);
  }
});

test("목록 밖 선택은 appearance 전체가 거절된다", () => {
  assert.deepStrictEqual(
    parseAppearance({ ...APPEARANCE_DEFAULTS, accent: "red" }),
    undefined,
  );
  assert.deepStrictEqual(
    parseAppearance({ ...APPEARANCE_DEFAULTS, density: "9" }),
    undefined,
  );
  // accent와 theme id도 모든 문서의 CSS를 만드는 데 쓰인다.
  for (const accent of ["#fff; }", "red", "#12345", "url(x)"]) {
    assert.deepStrictEqual(
      parseAppearance({ ...APPEARANCE_DEFAULTS, accent }),
      undefined,
    );
  }
  assert.deepStrictEqual(
    parseAppearance({ ...APPEARANCE_DEFAULTS, dark_theme: "a/../b" }),
    undefined,
  );
  // 굵기도 모든 문서의 CSS에 그대로 들어간다.
  assert.deepStrictEqual(
    parseAppearance({ ...APPEARANCE_DEFAULTS, code_font_weight: "400; }" }),
    undefined,
  );
  assert.deepStrictEqual(parseAppearance(null), undefined);
  assert.deepStrictEqual(
    parseAppearance(APPEARANCE_DEFAULTS),
    APPEARANCE_DEFAULTS,
  );
});

// theme file은 사람·agent가 쓴 file이고 그 값이 앱 view를 포함한 모든 문서의 CSS가 된다. hex 말고는 들어가지 않는다.
test("theme file의 값은 hex 색만 CSS에 들어간다", () => {
  const { list } = loadThemes([
    {
      id: "evil",
      text: JSON.stringify({
        name: '"} body { display: none } /*',
        mode: "dark",
        colors: {
          "color.surface.base": "red; } body { display: none",
          "color.text.primary": "#fff;}",
          "color.link": "url(https://evil.example/x)",
          "--color-link": "#ffffff",
          "color.surface.muted": "#123456",
        },
      }),
    },
  ]);
  const css = appearanceCss(
    { ...APPEARANCE_DEFAULTS, dark_theme: "evil", accent: "#1d5bbf" },
    list,
  );
  assert.ok(css.includes("--color-surface-muted: #123456;"), css);
  for (const line of css.split("\n")) {
    const declaration = line.trim();
    if (!declaration.startsWith("--")) continue;
    assert.match(declaration, /^--[a-z0-9-]+: #[0-9a-fA-F]{3,8};$/, line);
  }
});

// theme file의 shape와 font는 앱 guest에도 들어가므로 파서를 거치지 않은 값도 CSS를 쓰는 자리에서 다시 검사한다.
test("theme의 모양 값은 범위 안의 수, hex, 그림 주소만 CSS에 들어간다", () => {
  const evil = '"); } body { display: none } /*';
  const shadow = { x: 0, y: 0, blur: 4, spread: 0, color: "#ffffff80" };
  const { list } = loadThemes([
    {
      id: "evil-shape",
      text: JSON.stringify({
        mode: "dark",
        fonts: { ui: evil },
        shape: {
          radius: "0; } body { display: none",
          ink: { gradient: [evil, "#000000"] },
          text: { color: "#ffffff", blur: "4px; }" },
          wallpaper: { image: "../secret.png", gradient: ["#000000", evil] },
          css: "body { display: none }",
        },
        surfaces: {
          card: {
            opacity: 0.1,
            blur: 1e9,
            elevation: [{ ...shadow, x: "0; }" }],
            texture: { image: "../secret.png", opacity: 1, blend: "multiply" },
          },
          raised: { elevation: [{ ...shadow, color: evil }] },
          floating: { border: { width: 4, top: evil }, color: evil },
        },
        states: { hover: evil },
        window: { material: "glass", tint: 3 },
      }),
    },
    {
      id: "good-shape",
      text: JSON.stringify({
        mode: "light",
        shape: {
          radius: 0.5,
          wallpaper: { image: "bg.png", gradient: ["#112233", "#445566"] },
        },
        surfaces: {
          card: {
            elevation: [shadow],
            texture: { image: "grain.png", opacity: 0.5, blend: "soft-light" },
          },
        },
      }),
    },
  ]);
  const evilTheme = list.find((theme) => theme.id === "evil-shape")!;
  assert.deepStrictEqual(
    evilTheme.problems.flatMap((problem) =>
      problem.kind === "bad_style"
        ? [problem.path]
        : problem.kind === "bad_shape" || problem.kind === "bad_font"
          ? [problem.field]
          : [],
    ),
    [
      "window",
      "radius",
      "ink",
      "text",
      "wallpaper",
      "css",
      "surfaces.card.opacity",
      "surfaces.card.blur",
      "surfaces.card.elevation",
      "surfaces.card.texture",
      "surfaces.raised.elevation",
      "surfaces.floating.border",
      "surfaces.floating.color",
      "states.hover",
      "ui",
    ],
  );
  const raw = {
    ...BUILT_IN_THEMES.find((theme) => theme.id === "warm-light")!,
    id: "raw",
    builtIn: false,
    fonts: { ui: evil },
    // parser를 지나지 않은 값(main이 받은 사본이 낡았거나 손으로 만든 theme).
    shape: {
      radius: Number.NaN,
      wallpaper: { image: "x.png", gradient: [evil, "#000000"] },
    },
    surfaces: {
      card: {
        blur: 12,
        elevation: [{ ...shadow, color: evil }],
        border: { width: 2, left: evil },
        fill: { gradient: ["#ffffff", evil] },
        texture: { image: "grain.png", opacity: 0.5, blend: evil },
      },
    },
  } as unknown as ColorTheme;
  const images = (file: string) => {
    if (file === "bg.png" || file === "grain.png")
      return `lophn-shell://desktop/themes/${file}?v=1700000000000-68`;
    return evil;
  };
  for (const appearance of [
    {
      ...APPEARANCE_DEFAULTS,
      dark_theme: "evil-shape",
      light_theme: "good-shape",
    },
    { ...APPEARANCE_DEFAULTS, light_theme: "raw" },
  ]) {
    const css = appearanceCss(appearance, [...list, raw], images);
    assert.ok(!css.includes("display: none"), css);
    assert.ok(!css.includes("secret"), css);
    for (const line of css.split("\n")) {
      const declaration = line.trim();
      if (!declaration.startsWith("--")) continue;
      assert.match(
        declaration,
        /^--[a-z0-9-]+: (?:[^;{}"\\]|"lophn-shell:\/\/desktop\/themes\/[A-Za-z0-9_.%-]+\?v=[0-9]+-[0-9]+")+;$/,
        line,
      );
    }
  }
  const good = appearanceCss(
    { ...APPEARANCE_DEFAULTS, light_theme: "good-shape" },
    list,
    images,
  );
  assert.ok(good.includes("--radius-md: 5px;"), good);
  assert.match(
    good,
    /--role-card-texture: -webkit-cross-fade\(url\("lophn-shell:\/\/desktop\/themes\/grain\.png/,
  );
  const unrequested = appearanceCss(
    { ...APPEARANCE_DEFAULTS, light_theme: "good-shape" },
    list,
    () => "lophn-shell://desktop/themes/other.png?v=1700000000000-68",
  );
  assert.ok(!unrequested.includes("other.png"));
  assert.ok(
    good.includes(
      '--window-wallpaper: url("lophn-shell://desktop/themes/bg.png?v=1700000000000-68"), linear-gradient(180deg, #112233, #445566);',
    ),
    good,
  );
});

// override는 token 정의보다 선택자 우선순위가 높아 light 블록의 값이 dark 모드에서도 이긴다. 한 모드만 바꾼 theme의
// 값(색과 모양)이 다른 모드로 새면 dark 바탕에 light 글자가 선다.
test("한 모드에서만 바꾼 theme 값은 다른 모드로 새지 않는다", () => {
  const { list } = loadThemes([
    {
      id: "soft-light",
      text: JSON.stringify({
        mode: "light",
        fonts: { ui: "Fira Sans" },
        shape: {
          radius: 1.25,
          wallpaper: { gradient: ["#f6d5e9", "#d7defa"] },
        },
        surfaces: {
          card: {
            elevation: [{ x: 0, y: 0, blur: 0, spread: 1, color: "#ffffffb3" }],
          },
        },
      }),
    },
  ]);
  const darkOf = (light_theme: string) => {
    const css = appearanceCss({ ...APPEARANCE_DEFAULTS, light_theme }, list);
    return css.slice(css.indexOf('html[data-theme="dark"]'));
  };
  assert.ok(darkOf("cool-light").includes("--color-text-primary: #f3f3f0;"));
  assert.ok(darkOf("soft-light").includes("--radius-lg: 14px;"));
  assert.ok(darkOf("soft-light").includes("--role-card-elevation: initial;"));
  assert.ok(darkOf("soft-light").includes("--window-wallpaper: none;"));
  assert.ok(
    darkOf("soft-light").includes('--font-sans: "Pretendard Variable",'),
  );
  const neon = appearanceCss({ ...APPEARANCE_DEFAULTS, dark_theme: "neon" });
  assert.match(neon, /--role-card-elevation: 0px 0px 0px 1px #00e5ff66/);
  assert.equal(appearanceCss(APPEARANCE_DEFAULTS), "");
});

// accent를 아무 색이나 받는 대신 대비는 lophn이 지킨다고 약속했다. 내장 theme도 같은 기준을 지킨다.
test("내장 theme과 고른 accent로 만든 색은 대비 기준을 지킨다", () => {
  const seeds = [
    "#000000",
    "#ffffff",
    "#808080",
    "#ffff00",
    "#00ffff",
    "#ff0000",
    "#1d5bbf",
    "#e0af68",
  ];
  for (const theme of BUILT_IN_THEMES) {
    assert.deepStrictEqual(contrastProblems(theme.colors), [], theme.id);
    for (const color of theme.surfaces.card?.fill?.gradient ?? []) {
      for (const text of ["primary", "secondary", "muted"]) {
        assert.ok(
          contrast(color, theme.colors[`color.text.${text}`]!) >= 4.5,
          theme.id,
        );
      }
    }
    for (const color of theme.shape.ink?.gradient ?? []) {
      assert.ok(
        contrast(color, theme.colors["color.ink.text"]!) >= 4.5,
        theme.id,
      );
    }
    for (const accent of seeds) {
      const appearance = {
        ...APPEARANCE_DEFAULTS,
        [`${theme.mode}_theme`]: theme.id,
        accent,
      };
      const colors = modeColors(appearance, theme.mode);
      assert.deepStrictEqual(
        contrastProblems(colors),
        [],
        `${theme.id} ${accent}`,
      );
    }
  }
});

test("추가된 내장 theme이 기존 사용자 theme id를 가리지 않는다", () => {
  const { list, broken } = loadThemes([
    {
      id: "crt",
      text: '{"name":"My terminal","mode":"dark"}',
    },
    {
      id: "my-crt",
      text: '{"extends":"preset:crt"}',
    },
  ]);
  assert.deepEqual(broken, []);
  assert.equal(pickTheme(list, "crt", "dark").name, "My terminal");
  assert.equal(pickTheme(list, "preset:crt", "dark").name, "CRT");
  assert.equal(pickTheme(list, "my-crt", "dark").fonts?.ui, "JetBrains Mono");
  assert.equal(
    parseAppearance({ ...APPEARANCE_DEFAULTS, dark_theme: "preset:crt" })
      ?.dark_theme,
    "preset:crt",
  );
});
