# plugin contract 4.6.0

Previous: 4.5.0
Breaking: no. Existing plugins load with their current declarations.

Use the new `conversation.background` slot to draw a non-interactive background layer behind the conversation view. Keys match in order: `agent:<id>`, `harness:<id>`, then `*` (or omitted). The component receives `{ session, harness, agent: { id, name }, workspace, machine, settings }`, including on a new conversation before a session exists (`session` is `null`).

```json
{ "kind": "component", "id": "claude-bg", "slot": "conversation.background", "key": "harness:claude", "export": "ClaudeBackground" }
```

Nothing is required of an existing plugin. To use `conversation.background`, declare `"contract": "4.6.0"` in `plugin.json`.

## Instruction diff

Declare contract 4.6.0 in a new plugin and use `conversation.background` with `agent:<id>`, `harness:<id>`, or `*` keys when adding a conversation background layer.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index a976ae94c..883b04a0f 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "4.5.0",
+  "contract": "4.6.0",
diff --git a/packages/core/agent-workspaces/skills/write-plugin/slots.md b/packages/core/agent-workspaces/skills/write-plugin/slots.md
index 9a1d92d74..38f850a6a 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/slots.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/slots.md
@@ -52,0 +53 @@ lophn plugin slots
+| `conversation.background` | keyed | `{ session, harness, agent: { id, name }, workspace, machine, settings }`; keys `agent:<id>`, `harness:<id>` or `*` (optional); draws a non-interactive background layer behind the conversation (also on a new conversation where `session` is null) |
```
