# plugin contract 4.5.0

Previous: 4.4.0
Breaking: no. Existing harness adapters can continue to return session rows without actions.

A harness adapter may offer rename and archive for saved sessions in the picker. With `host.harness.register`, enable `capabilities.sessionActions` alongside `capabilities.sessions`. The corresponding wire capability is `harness.register.capabilities.session_actions`.

For each `sessions()` row, add `actions` with the operations that row supports. Implement `sessionAction({ type, session, title? })` on the run. The wire request is `harness.session_action` with the same fields inside `action`. Return a successful result with `value: null` after the CLI saves the change.

Nothing is required of an existing plugin. To enable the new actions, declare `"contract": "4.5.0"` in `plugin.json`.

## Instruction diff

Declare contract 4.5.0 in a new plugin and follow the picker action instructions when adding rename or archive to a harness adapter.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index 5fc2f474f..a976ae94c 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "4.4.0",
+  "contract": "4.5.0",
diff --git a/packages/core/agent-workspaces/skills/write-plugin/harness.md b/packages/core/agent-workspaces/skills/write-plugin/harness.md
index 5871529db..54d3039e0 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/harness.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/harness.md
@@ -106,0 +107 @@ host.harness.register("my-cli", {
+- For picker actions, use contract 4.5.0 or later. Set `capabilities: { sessions: true, sessionActions: true }`. In `sessions()`, include `actions: ["rename", "archive"]` with only the actions supported for each row. Return a `sessionAction(action)` method on the run. The request is `{ type: "rename", session, title }` or `{ type: "archive", session }`, where `session` is the row's CLI ID. Return `{ ok: true, value: null }` after the CLI saves the change. Use the CLI's archive operation and keep the transcript available for restoration. If a rename targets the currently open session, publish its updated title.
```
