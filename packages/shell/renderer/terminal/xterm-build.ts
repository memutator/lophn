// xterm has no background-only render hook. Build the pinned renderer sources with
// a switch that lets the shell card paint SGR backgrounds while xterm keeps its
// original color model for glyph contrast, selection and the cursor.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin } from "esbuild";

const require = createRequire(import.meta.url);
const source = (name: string) =>
  join(dirname(require.resolve(name)), "..", "src");

export function xtermRenderer(): Plugin {
  const core = source("@xterm/xterm");
  const webgl = source("@xterm/addon-webgl");
  const patches = new Map<string, [string, string][]>([
    [
      join(core, "common/services/OptionsService.ts"),
      [
        [
          "allowTransparency: false,",
          "allowTransparency: false,\n  lophnCardBackground: false,",
        ],
      ],
    ],
    [
      join(core, "browser/renderer/dom/DomRendererRowFactory.ts"),
      [
        [
          "// If there is no background override by now",
          `if (this._optionsService.rawOptions.lophnCardBackground &&
            !isInverse && !bgOverride &&
            bgColorMode !== Attributes.CM_DEFAULT) {
          // A blinking block cursor restores the cell background on its off frame.
          classes.push('lophn-card-cell');
        }
        // If there is no background override by now`,
        ],
      ],
    ],
    [
      join(core, "browser/renderer/dom/DomRenderer.ts"),
      [
        [
          "this._themeStyleElement.textContent = styles;",
          `styles += \`\${this._terminalSelector} .\${ROW_CONTAINER_CLASS} .lophn-card-cell { --lophn-card-cell: transparent; }\`;
        styles += \`\${this._terminalSelector} .\${ROW_CONTAINER_CLASS} .lophn-card-cell:not(.\${RowCss.CURSOR_STYLE_BLOCK_CLASS}) { background-color: transparent !important; }\`;
        this._themeStyleElement.textContent = styles;`,
        ],
        [
          "background-color: inherit;",
          "background-color: var(--lophn-card-cell, inherit);",
        ],
      ],
    ],
    [
      join(webgl, "CellColorResolver.ts"),
      [
        [
          "this.result.bg = $hasBg ? $bg : this.result.bg;",
          `this.result.bg = $hasBg ? $bg : this.result.bg;
        if ($hasBg && this._terminal.options.lophnCardBackground) {
          this.result.bg = (this.result.bg | 0x80000000) >>> 0;
        }`,
        ],
      ],
    ],
    [
      join(webgl, "WebglRenderer.ts"),
      [
        [
          "this._register(_optionsService.onOptionChange(() => this._handleOptionsChanged()));",
          `this._register(_optionsService.onOptionChange(key => {
            if (key === 'lophnCardBackground') this._clearModel(false);
            this._handleOptionsChanged();
          }));`,
        ],
        [
          "Attributes.CM_RGB | (this._themeService.colors.cursor.rgba >> 8 & Attributes.RGB_MASK);",
          `(Attributes.CM_RGB | (this._themeService.colors.cursor.rgba >> 8 & Attributes.RGB_MASK) |
          (terminal.options.lophnCardBackground ? 0x80000000 : 0)) >>> 0;`,
        ],
      ],
    ],
    [
      join(webgl, "RectangleRenderer.ts"),
      [
        [
          "$a = 1;",
          `$a = 1;
        // The top background bit marks xterm's selection, decoration and block cursor.
        if (this._terminal.options.lophnCardBackground && !(fg & FgFlags.INVERSE) && !(bg & 0x80000000)) {
          $r = $g = $b = $a = 0;
        }`,
        ],
      ],
    ],
  ]);
  return {
    name: "xterm-card-background",
    setup(build) {
      build.onResolve(
        { filter: /^@xterm\/(xterm|addon-webgl)$/ },
        ({ path }) => ({
          path:
            path === "@xterm/xterm"
              ? join(core, "browser/public/Terminal.ts")
              : join(webgl, "WebglAddon.ts"),
        }),
      );
      build.onResolve(
        { filter: /^(browser|common|vs)\// },
        ({ path, importer }) =>
          importer.startsWith(core) || importer.startsWith(webgl)
            ? { path: join(core, path.replace(/\.js$/, "") + ".ts") }
            : undefined,
      );
      build.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
        const patch = patches.get(path);
        if (patch === undefined) return;
        let contents = await readFile(path, "utf8");
        for (const [from, to] of patch) {
          const start = contents.indexOf(from);
          if (start < 0 || start !== contents.lastIndexOf(from)) {
            throw new Error(
              `Update the xterm card background patch for ${path}`,
            );
          }
          contents = contents.replace(from, () => to);
        }
        return { contents, loader: "ts" };
      });
    },
  };
}
