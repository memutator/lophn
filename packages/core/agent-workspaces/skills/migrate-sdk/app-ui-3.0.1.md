# @lophn/app-ui 3.0.1

Previous: 3.0.0
Breaking: no

Updates the exact dependency to @lophn/declaration 7.1.0. Update both pins together. Existing app UI code needs no changes.

## Instruction diff

Use the updated SDK pins in the guide.

```diff
diff --git a/packages/sdk/app-ui/guide.md b/packages/sdk/app-ui/guide.md
index 603255d50..27735debe 100644
--- a/packages/sdk/app-ui/guide.md
+++ b/packages/sdk/app-ui/guide.md
@@ -168,3 +168,3 @@ import {
 | `lucide-react`       | 1.51.0  |
-| `@lophn/declaration` | 7.0.0   |
+| `@lophn/declaration` | 7.1.0   |
 | `@lophn/ui`          | 1.3.0   |
```
