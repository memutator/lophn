# @lophn/app-ui 3.3.0

Previous: 3.2.0
Breaking: no changes to the app-ui APIs. Upgrade @lophn/ui to 3.1.0 with this version.

The host now owns the screen canvas. Apps no longer need `src/surface.css`.

When you upgrade, delete `src/surface.css` and its `import "../../surface.css";` line in each screen's `main.tsx`, unless the app changed that file to paint a background on purpose. If it paints `--color-surface-base`, `--role-card-paint` or another fixed canvas, delete it: that canvas hides the person's theme and stays the same when they switch themes. If you skip this, the screen keeps its own flat background inside lophn.

## Instruction diff

Update the lophn-managed section of the app's AGENTS.md to the new lines below. Do not paint `html`, `body` or `AppShell` in new screens, and keep fixed headers outside the scrolling area.

```diff
--- a/packages/core/agent-workspaces/skills/design-app/SKILL.md
+++ b/packages/core/agent-workspaces/skills/design-app/SKILL.md
-- Get spacing, type size and color from the token variables. Import the app
-  template's `src/surface.css` so the host paints the screen canvas. For
-  surfaces you draw, use the kit or pick a matching `--role-*-background`.
-  Use `--state-*-layer` for interaction states.
+- Get spacing, type size and color from the token variables. Do not paint the
+  screen canvas (`html`, `body`, `AppShell`): the host paints it, and a painted
+  canvas stays the same when the person changes theme. For surfaces you draw,
+  use the kit or pick a matching `--role-*-background`. Use `--state-*-layer`
+  for interaction states.
+- Keep a fixed header outside the scrolling area and scroll only the body
+  below it. A sticky header that paints over scrolled content shows as a
+  darker band on translucent themes.
--- a/packages/core/apps/packages/template/app/AGENTS.md.tmpl
+++ b/packages/core/apps/packages/template/app/AGENTS.md.tmpl
-- `src/surface.css`는 lophn 안에서 화면 바탕을 투명하게 두어 host card의 바탕을
-  이어 쓴다. 새 화면의 `main.tsx`도 이 파일을 import한다. standalone 화면은
-  `--role-card-paint`를 쓴다. 직접 그리는 바탕에는 용도에 맞는 `--role-*-background`를
-  쓰고, hover·pressed·selected·disabled는 `--state-*-layer`를 얹는다.
+- 화면 바탕(`html`, `body`, `AppShell`)은 칠하지 않는다. lophn 안에서는 host가 tab·tray·panel의
+  바탕을 칠하고 `base.css`·`AppShell`이 그 바탕을 비춘다. 화면 전체에 바탕을 칠하면 사람이
+  theme을 바꿔도 그 화면만 그대로 남는다. 직접 그리는 표면에는 용도에 맞는
+  `--role-*-background`를 쓰고, hover·pressed·selected·disabled는 `--state-*-layer`를 얹는다.
+- 스크롤하는 목록·본문 위에 고정 머리를 두려면 머리를 scroll 칸 밖(위)에 두고 본문만
+  scroll한다. sticky 머리가 글 위를 덮으려고 바탕을 칠하면 반투명 theme에서 띠로 보인다.
--- a/packages/sdk/app-ui/guide.md
+++ b/packages/sdk/app-ui/guide.md
-lophn이 그리는 tab·panel의 바탕을 쓰려면 앱 template의 `src/surface.css`를
-화면마다 import한다. host가 있는 화면에서 투명한 canvas를 두면 선택한 theme의
-card의 gradient, 질감, glass가 보인다. 직접 칠하는 표면에는
+화면 바탕은 칠하지 않는다. lophn 안에서는 host가 tab·tray·panel의 바탕을 칠하고
+`@lophn/ui`의 `base.css`·`AppShell`이 그 바탕을 비추므로 선택한 theme의 card
+gradient, 질감, glass가 보인다. 고정 머리는 scroll 칸 밖에 둔다. 직접 칠하는 표면에는
```
