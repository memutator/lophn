# plugin contract 5.3.0

Previous: 5.2.0
Breaking: no. Existing plugins load with their current declarations and props.

Adds the `native_window_action` variant to the ACP approval subject union (and `"native_window_action"` to `PermissionCategory`) for local Windows native window button invocation approval cards (`{ app, window_title, button }`).

```ts
switch (subject.kind) {
  case "native_window_action":
    // { app, window_title, button }
    break;
}
```

Declare `"contract": "5.3.0"` in `plugin.json` when handling the new approval subject variant. Nothing is required of an existing plugin unless it switches exhaustively over approval subject kinds.

## Instruction diff

Use the new contract number `5.3.0` in `plugin.json` when writing or updating plugins that handle the `native_window_action` approval subject.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index e00585a10..e11b15676 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "5.2.0",
+  "contract": "5.3.0",
```
