# Theme style

theme의 shape를 넓혀 뉴모피즘, 브루탈리즘, CRT와 OS 유리 창을 쓴다. 재료는 `project-docs/products/roadmap/theme-style.md`, `project-docs/architecture/appearance.md`, `project-docs/architecture/ui-kit.md`다.

- 모양, 표면, 창 재질, 저장·그림 파일로 worktree를 나눈다. 아래 CSS 계약으로 각자 작업한 뒤 lead가 통합해 SDK, flows, architecture를 맞춘다.
- 색과 모양은 theme file에 둔다. 간격·크기·layout과 임의 CSS는 열지 않는다.
- 글꼴 기본값은 theme을 따른다. 기존에 저장한 명시적 글꼴 선택은 유지한다.
- Linux는 투명 창 opt-in과 compositor 흐림을 먼저 구현한다. GNOME/KDE Wayland 및 X11 직접 요청은 현재 Electron 제약과 검증 가능한 범위를 확인한다.

## CSS 계약

- `--shadow-card`, `--shadow-raised`, `--shadow-popover`, `--shadow-dialog`, `--shadow-inset` carry elevation plus any inset drawn border per role. No layout-affecting width. When adding raised/inset use `var(--shadow-raised, none)` etc. Preserve legacy active-tab edging with Neon.
- `--surface-card-fill`, `--theme-ink-fill` are gradient images (fallback none) layered over existing base colors. `--surface-floating` falls back to `--floating-surface`, `--surface-floating-backdrop` to none.
- `--theme-text-glow` (none fallback); `--theme-texture-window`, `--theme-texture-card` (none fallback); `--theme-texture-opacity` (1 fallback), `--theme-texture-blend` (normal fallback). Texture overlay must not block pointer/selection and should preserve text readability. File URLs are shell-only per existing sandbox boundary. Built-in scanlines can render in every themed document.
- Shell frame uses `--window-surface` with existing shell color fallback. Window worker overrides `--window-surface` and `--window-wallpaper` for applied glass, using shell-only CSS. No new effect on BrowserWindow controls or drag regions by default.
