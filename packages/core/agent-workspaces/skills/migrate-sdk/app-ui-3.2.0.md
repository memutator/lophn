# @lophn/app-ui 3.2.0

Previous: 3.1.0
Breaking: no changes to the app-ui APIs. Upgrade @lophn/ui to 3.0.0 with this version and follow its migration when the app reads ColorTheme or draws custom surfaces.

Existing apps can keep their pinned kit. To apply the new roles when you upgrade, keep `src/surface.css` imported by each screen and change its standalone fallback to `var(--role-card-paint)`.

## Instruction diff

Update the lophn-managed section of the app's AGENTS.md. Use these instructions when adding or editing desktop screen CSS.

```diff
--- a/packages/core/agent-workspaces/skills/design-app/SKILL.md
+++ b/packages/core/agent-workspaces/skills/design-app/SKILL.md
@@ -128,2 +128,4 @@ kit does the job, and style it with the token variables.
-- Spacing, type size and color come from the token variables. Do not invent
-  values.
+- Get spacing, type size and color from the token variables. Import the app
+  template's `src/surface.css` so the host paints the screen canvas. For
+  surfaces you draw, use the kit or pick a matching `--role-*-background`.
+  Use `--state-*-layer` for interaction states.
--- a/packages/core/apps/packages/template/app/AGENTS.md.tmpl
+++ b/packages/core/apps/packages/template/app/AGENTS.md.tmpl
@@ -68 +68,2 @@ Package를 쓴다.
-  `--color-surface-base`를 쓴다. 앱이 자기 바탕을 칠하는 곳은 그 표면에만 지정한다.
+  `--role-card-paint`를 쓴다. 직접 그리는 바탕에는 용도에 맞는 `--role-*-background`를
+  쓰고, hover·pressed·selected·disabled는 `--state-*-layer`를 얹는다.
--- a/packages/sdk/app-ui/guide.md
+++ b/packages/sdk/app-ui/guide.md
@@ -177,2 +177,4 @@ lophn이 그리는 tab·panel의 바탕을 쓰려면 앱 template의 `src/surfac
-card와 같은 gradient, 질감, glass가 보인다. 앱이 직접 그리는 표면은 그 표면에
-필요한 배경 token을 쓴다.
+card의 gradient, 질감, glass가 보인다. 직접 칠하는 표면에는
+`--role-field-background`, `--role-inset-background`, `--role-chip-background`처럼
+용도에 맞는 role을 쓴다. hover·pressed·selected·disabled는 `--state-*-layer`를
+바탕 위에 얹는다.
```
