# @lophn/agent 4.2.0

Previous: 4.1.0
Breaking: no. Existing apps keep their current bridge and session APIs.

Adds the `native_window_action` variant to `GateCall` / `AskedCall` (and `"native_window_action"` to `PermissionCategory`) in the ACP approval subject union so custom approval UIs can display local Windows native window button invocation requests (`{ app, window_title, button }`).

```ts
switch (subject.kind) {
  case "native_window_action":
    // { app, window_title, button } — local desktop once-only approval
    break;
}
```

Nothing is required of an existing app unless it switches exhaustively over `AskedCall["kind"]` or `PermissionCategory`.

## Instruction diff

Update the app's `@lophn/agent` guidance awareness for the new `native_window_action` approval subject variant when rendering custom ACP approval UIs.

```diff
diff --git a/packages/sdk/agent/guide.md b/packages/sdk/agent/guide.md
index 72c8acbfb..2e0b6f6b8 100644
--- a/packages/sdk/agent/guide.md
+++ b/packages/sdk/agent/guide.md
@@ -62 +62,3 @@ import { contextBlock, useAgentSession } from "@lophn/agent";
-    `forbidden`으로 막는다).
+    `forbidden`으로 막는다). `4.2.0`부터 `AskedCall`에 로컬 Windows 네이티브 창
+    버튼 실행 승인 대상(`native_window_action`: `{app, window_title, button}`)이
+    더해진다.
```
