# theme-style-surfaces

- 단위: feat (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/design/base.css`
  - `packages/design/components/`
  - `packages/shell/renderer/`
  - `packages/shell/main/artifact/theme-css.ts`
  - `packages/shell/main/desktop/wiring/app-webview.ts`
  - `packages/shell/main/browser/webview-guest.ts`
  - `packages/core/apps/packages/template/app/` (surface.css.tmpl only)

Wire style variables into UI kit/shell surfaces, selected tab joins, overlay and app/artifact surfaces. Preserve focus, layout, opaque default and split document compositor behavior. Coordinate renderer Settings font default and glass status UI with native worker. CSS contract in README.
