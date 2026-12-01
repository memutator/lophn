# @lophn/app-ui-native 2.0.1

Previous: 2.0.0
Breaking: no

Updates the exact dependency to @lophn/declaration 7.1.0. Update both pins together. Existing phone UI code needs no changes.

## Instruction diff

Use the updated SDK pins in the guide.

```diff
diff --git a/packages/sdk/app-ui-native/guide.md b/packages/sdk/app-ui-native/guide.md
index 5daf56a2a..f27b8f31f 100644
--- a/packages/sdk/app-ui-native/guide.md
+++ b/packages/sdk/app-ui-native/guide.md
@@ -87,3 +87,3 @@ root의 오류 경계는 폰 앱의 base가 둔다. 폰 화면의 머리 줄은
 | `react`              | 19.3.0  |
-| `@lophn/declaration` | 7.0.0 (이 package가 의존으로 가져온다) |
+| `@lophn/declaration` | 7.1.0 (이 package가 의존으로 가져온다) |
 | `@lophn/i18n`        | 1.0.0 (이 package가 의존으로 가져온다) |
@@ -94,3 +94,3 @@ root의 오류 경계는 폰 앱의 base가 둔다. 폰 화면의 머리 줄은
 "devDependencies": {
-  "@lophn/app-ui-native": "file:.lophn/sdk/app-ui-native/2.0.0"
+  "@lophn/app-ui-native": "file:.lophn/sdk/app-ui-native/2.0.1"
 }
@@ -100,3 +100,3 @@ root의 오류 경계는 폰 앱의 base가 둔다. 폰 화면의 머리 줄은
 sdk_dependencies: [
-  { name: "@lophn/app-ui-native", version: "2.0.0" },
+  { name: "@lophn/app-ui-native", version: "2.0.1" },
 ],
```
