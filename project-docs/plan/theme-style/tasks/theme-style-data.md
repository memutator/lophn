# theme-style-data

- 단위: feat (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/config/shell-settings.ts`
  - `packages/core/config/shell-settings_test.ts`
  - `packages/core/main/daemon/wiring/appearance-themes.ts`
  - `packages/core/main/daemon/wiring/setting-declarations.ts`
  - `packages/shell/main/desktop/core/wallpaper-images.ts`
  - `packages/shell/main/desktop/shell-protocol.ts`
  - `packages/shell/main/desktop/shell-protocol_test.ts`

Migrate saved shadow/glow to elevation via data step, document new file shape in settings declarations, add Linux opt-in setting shell.linux_glass (default false); implement image-only refresh helper with production wiring delegated to native worker. Check migration retry safety, symlinks and image cache invalidation.
