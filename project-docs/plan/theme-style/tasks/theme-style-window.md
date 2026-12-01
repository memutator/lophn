# theme-style-window

- 단위: feat (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/shell/main/desktop/window.ts`
  - `packages/shell/main/desktop/wiring/{appearance,context,desktop-window,windows}.ts`
  - `packages/shell/main/desktop/core/initial-appearance.ts`
  - `packages/shell/main/desktop/core/initial-appearance_test.ts`
  - `packages/shell/ipc/appearance.ts`
  - `packages/shell/preload/`

Implement real glass where supported, wallpaper fallback, Linux opt-in restart and compositor fallback, live native theme updates, capability display contract. Investigate direct Linux compositor API feasibility against official sources. Coordinate renderer with surfaces worker and wallpaper watching with data worker. CSS contract in README.
