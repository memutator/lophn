# plugin contract 2.0.0

Previous: 1.0.0
Breaking: yes. A plugin on contract 1.x stays off until it migrates and receives approval again.

ACP message items no longer have `cards`. This applies to `conversation.message` and other slots that receive ACP message items. Remove the field from message fixtures and update slot code to read `item.surfaces` where it needs conversation UI.

Before:

```json
{ "contract": "1.0.0" }
```

After:

```json
{ "contract": "2.0.0" }
```

Reload the plugin and ask the person to approve the updated folder in Settings › Plugins.

## Instruction diff

Apply the updated plugin instructions before reloading and requesting approval.

````diff
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "1.0.0",
+  "contract": "2.0.0",
@@ -86,0 +87,4 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
+Use `item.surfaces` for conversation UI in ACP message items passed to slots
+such as `conversation.message`. When migrating from contract 1.x, read the
+`plugin-2.0.0.md` note and ask for approval after reloading.
+
````
