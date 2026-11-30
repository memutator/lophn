# @lophn/cap-notify 1.4.0

Previous: 1.3.0
Breaking: no.

Publish values to declared plugin value contributions. Use the ID from your declaration and keep your existing `notify.send` permission.

```ts
import { clearValue, setValue } from "@lophn/cap-notify";

await setValue({ contribution: "build", surface });
await clearValue({ contribution: "build" });
```

Nothing is required of an existing app. Update both pins when you want to use these functions.

## Instruction diff

When documenting values published by your app, use the contribution ID and the same target to publish and clear.

````diff
--- a/packages/sdk/cap-notify/guide.md
+++ b/packages/sdk/cap-notify/guide.md
@@ -128,0 +129,17 @@ setInterval(() => void refresh().catch(() => {}), 15 * 60_000);
+
+### Plugin value contributions
+
+Declare a `value` contribution under `plugin.contributes` in the app declaration. Give it
+an `id`, `title`, and `place` such as `session_badge`. With the `notify.send` grant, the
+app can publish an A2UI surface of up to 16 KiB to that contribution.
+
+```ts
+import { clearValue, setValue } from "@lophn/cap-notify";
+
+await setValue({ contribution: "budget-badge", target: { session }, surface });
+await clearValue({ contribution: "budget-badge", target: { session } });
+```
+
+Omit `target` for a value without a session. Use the same target to replace or clear a
+value. Preview and test mode skip publishing. To handle a surface button, declare
+`on_action: { app_command: "open-budget" }`. The command receives `{ target, action }`.
````
