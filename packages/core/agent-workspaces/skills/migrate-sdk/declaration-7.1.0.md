# @lophn/declaration 7.1.0

Previous: 7.0.0
Breaking: no

App tray contributions accept an optional `position` of `"left"` or `"right"`.

```ts
{ kind: "tray", id: "status", title: "Status", position: "left", app_screen: {} }
```

Existing contributions keep their right-side position. Update exact dependencies together with @lophn/app-ui 3.0.1 or @lophn/app-ui-native 2.0.1 if used.

## Instruction diff

Choose a tray position when adding an app contribution. Use the left side for launchers and the right side for status items.

```diff
diff --git a/packages/sdk/declaration/guide.md b/packages/sdk/declaration/guide.md
index 9d1ea21cc..529f5ac17 100644
--- a/packages/sdk/declaration/guide.md
+++ b/packages/sdk/declaration/guide.md
@@ -41,3 +41,3 @@ import { defineApp, validateDeclaration } from "@lophn/declaration";
     오른쪽 sidebar에서 앱 화면을 연다.
-  - `tray`는 `app_screen: { args?, size? }`로 tray popup에서 앱 화면을 연다.
+  - `tray`는 `app_screen: { args?, size? }`로 tray popup에서 앱 화면을 연다. 작업 표시줄 왼쪽에 두려면 `position: "left"`를 쓴다. 기본 위치는 오른쪽이다.
     `size: { width?, height? }`는 popup 전체의 px 크기다. 너비 120~720, 높이 80~720 안에서
@@ -288,3 +288,3 @@ const declaration = defineApp({
   app_connections: [],
-  sdk_dependencies: [{ name: "@lophn/declaration", version: "7.0.0" }],
+  sdk_dependencies: [{ name: "@lophn/declaration", version: "7.1.0" }],
 });
```
