# @lophn/app-ui 3.1.0

Previous: 3.0.3
Breaking: no. Move together with `@lophn/ui` 2.0.0.

The exact dependency on `@lophn/ui` is now 2.0.0. The desktop app template lets lophn paint the screen canvas, so the surrounding card's theme is visible through the guest.

```json
"@lophn/app-ui": "file:.lophn/sdk/app-ui/3.1.0",
"@lophn/ui": "file:.lophn/sdk/ui/2.0.0"
```

Update both pins in `lophn.ts` as well. To make an existing screen use the host card, update `src/surface.css` to match a newly generated app and keep importing it from each screen's `main.tsx`. An app that paints its own background can keep that background.

## Instruction diff

In the lophn-managed part of the app's `AGENTS.md`, update the rule about the screen background.

```diff
-- 화면 바탕은 `src/surface.css`가 lophn 탭 본문과 같은 `--color-surface-base`로
-  둔다. 새 화면의 `main.tsx`도 이 파일을 import한다. 앱이 다른 바탕을 원하면 고친다.
+- `src/surface.css`는 lophn 안에서 화면 바탕을 투명하게 두어 host card의 바탕을
+  이어 쓴다. 새 화면의 `main.tsx`도 이 파일을 import한다. standalone 화면은
+  `--color-surface-base`를 쓴다. 앱이 자기 바탕을 칠하는 곳은 그 표면에만 지정한다.
```
