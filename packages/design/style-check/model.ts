import postcss, { type Node } from "postcss";
import valueParser from "postcss-value-parser";
import { tokenNames } from "../generated/vars.ts";
import { tokens } from "../tokens.ts";

export interface StyleIssue {
  readonly file: string;
  readonly line: number;
  readonly reason: string;
}

const KNOWN_TOKENS = new Set<string>(tokenNames);
const SURFACE_PALETTE =
  /^(?:--color-surface-|--floating-(?:surface|hover)$|--tab-strip-(?:bar|hover)$)/;
const LENGTH_UNITS = new Set([
  "px",
  "rem",
  "em",
  "pt",
  "pc",
  "cm",
  "mm",
  "in",
  "q",
  "ex",
  "ch",
  "cap",
  "ic",
  "lh",
  "rlh",
  "rex",
  "rch",
  "rcap",
  "ric",
  "vw",
  "vh",
  "vi",
  "vb",
  "vmin",
  "vmax",
  "svw",
  "svh",
  "svi",
  "svb",
  "svmin",
  "svmax",
  "lvw",
  "lvh",
  "lvi",
  "lvb",
  "lvmin",
  "lvmax",
  "dvw",
  "dvh",
  "dvi",
  "dvb",
  "dvmin",
  "dvmax",
  "cqw",
  "cqh",
  "cqi",
  "cqb",
  "cqmin",
  "cqmax",
]);
const COLOR_FUNCTIONS = new Set([
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color",
  "color-mix",
  "light-dark",
  "device-cmyk",
]);
const NAMED_COLORS = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(
    " ",
  ),
);
const SYSTEM_COLORS = new Set([
  "accentcolor",
  "accentcolortext",
  "activetext",
  "buttonborder",
  "buttonface",
  "buttontext",
  "canvas",
  "canvastext",
  "field",
  "fieldtext",
  "graytext",
  "highlight",
  "highlighttext",
  "linktext",
  "mark",
  "marktext",
  "selecteditem",
  "selecteditemtext",
  "visitedtext",
]);
const BREAKPOINTS = new Set<number>(Object.values(tokens.breakpoint));

function isKnownToken(name: string): boolean {
  return KNOWN_TOKENS.has(name) || name.startsWith("--radix-");
}

export function checkInlineTokens(source: string, file: string): StyleIssue[] {
  return [...source.matchAll(/\bvar\(\s*(--[\w-]+)(?=[\s,)])/g)]
    .filter((match) => !isKnownToken(match[1]!))
    .map((match) => ({
      file,
      line: source.slice(0, match.index).split("\n").length,
      reason: `invalid_input: unknown token ${match[1]}`,
    }));
}

export function checkStyles(css: string, file: string): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const path = file.replaceAll("\\", "/").replace(/^\.\//, "");
  const definition = path === "packages/design/generated/tokens.css";
  const base = path === "packages/design/base.css";
  const gallery = path.startsWith("tools/wireframes/");
  const phoneDraft = path.startsWith("tools/wireframes/drafts/phone/");
  const report = (node: Node, reason: string) => {
    issues.push({ file, line: node.source?.start?.line ?? 1, reason });
  };
  let root;
  try {
    root = postcss.parse(css, { from: file });
  } catch (error) {
    const line =
      typeof error === "object" && error !== null && "line" in error
        ? Number(error.line)
        : 1;
    return [{ file, line, reason: "invalid_input: CSS parse failed" }];
  }
  const inspect = (value: string, node: Node, prop?: string, media = false) => {
    const parsed = valueParser(value);
    parsed.walk((item) => {
      if (item.type === "function") {
        const fn = item.value.toLowerCase();
        if (fn === "url") return false;
        if (fn === "var") {
          const first = item.nodes.find(
            (child) => child.type !== "space" && child.type !== "comment",
          );
          if (!first || first.type !== "word" || !isKnownToken(first.value)) {
            report(node, `invalid_input: unknown token ${first?.value ?? ""}`);
          }
          if (
            !definition &&
            !phoneDraft &&
            first?.type === "word" &&
            (prop?.startsWith("background") || prop?.startsWith("--")) &&
            SURFACE_PALETTE.test(first.value)
          ) {
            report(
              node,
              `invalid_input: paint surfaces with a role or state layer instead of ${first.value}`,
            );
          }
        } else if (
          !definition &&
          !gallery &&
          COLOR_FUNCTIONS.has(fn) &&
          // A surface can make a token opaque while preserving its RGB channels.
          !(
            fn === "rgb" &&
            /^from var\(--[\w-]+\) r g b \/ 1$/.test(
              valueParser.stringify(item.nodes),
            )
          )
        ) {
          report(node, `invalid_input: raw color function ${item.value}()`);
        }
      }
      // Gallery CSS positions screenshots and drafts at their reference sizes.
      if (item.type !== "word" || definition || gallery) return;
      const word = item.value.toLowerCase();
      if (
        /^#[\da-f]+$/i.test(word) ||
        NAMED_COLORS.has(word) ||
        SYSTEM_COLORS.has(word)
      ) {
        report(node, `invalid_input: raw color ${item.value}`);
      }
      const unit = valueParser.unit(word);
      if (unit) {
        if (unit.unit === "ms" || unit.unit === "s") {
          report(node, `invalid_input: raw time ${item.value}`);
        } else if (
          LENGTH_UNITS.has(unit.unit) &&
          (media || Number(unit.number) !== 0)
        ) {
          if (
            media &&
            unit.unit === "px" &&
            BREAKPOINTS.has(Number(unit.number))
          )
            return;
          if (prop === "min-height" && word === "100vh") return;
          // 1px도 border.width token을 써야 테두리 override와 스타일 검사가 같은 규칙을 따른다.
          report(
            node,
            `invalid_input: ${
              media ? "unknown breakpoint" : "raw length"
            } ${item.value}`,
          );
        } else if (
          (prop === "font-weight" || prop === "z-index") &&
          unit.unit === ""
        ) {
          report(node, `invalid_input: raw ${prop} ${item.value}`);
        }
      }
    });
  };
  root.walkDecls((decl) => {
    const prop = decl.prop.toLowerCase();
    const parent = decl.parent;
    if (
      base &&
      parent?.type === "atrule" &&
      "name" in parent &&
      parent.name.toLowerCase() === "font-face" &&
      ["src", "font-display", "font-weight"].includes(prop)
    )
      return;
    inspect(decl.value, decl, prop);
  });
  root.walkAtRules((rule) => {
    if (rule.name.toLowerCase() === "media") {
      inspect(rule.params, rule, undefined, true);
    }
  });
  return issues;
}
