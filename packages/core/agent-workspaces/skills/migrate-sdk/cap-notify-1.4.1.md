# @lophn/cap-notify 1.4.1

Previous: 1.4.0
Breaking: no

Tray visibility and order are under Settings › Appearance › Tray. Existing apps require no changes.

## Instruction diff

Point users to Settings › Appearance › Tray when explaining how to show or hide a tray contribution.

```diff
diff --git a/packages/sdk/cap-notify/guide.md b/packages/sdk/cap-notify/guide.md
index d76879717..5e1ef0878 100644
--- a/packages/sdk/cap-notify/guide.md
+++ b/packages/sdk/cap-notify/guide.md
@@ -37,3 +37,3 @@ import {
     `"bad"`이고 글 색이 된다.
-  - 값은 앱마다 하나이고 마지막 값만 남는다. 사람이 Settings › Quick launch › Tray에서 이 앱의 `tray`
+  - 값은 앱마다 하나이고 마지막 값만 남는다. 사람이 Settings › Appearance › Tray에서 이 앱의 `tray`
     자리 화면을 켜 두었을 때만 보인다. 누르면 그 화면이 popup으로 뜬다. 앱 UI view에서는 부르지 못한다.
```
