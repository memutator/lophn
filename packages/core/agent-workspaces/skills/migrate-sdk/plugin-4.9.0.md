# plugin contract 4.9.0

Previous: 4.8.0
Breaking: no. Existing plugins load with their current declarations.

Read `session.title` in a desktop `conversation.agent_profile` component to get the current conversation title. The host passes `null` when the title is unavailable and updates the prop when the user changes sessions or the title changes.

```tsx
export function Profile({ session }: { session: { title: string | null } }) {
  return <span>{session.title ?? "Untitled"}</span>;
}
```

Nothing is required of an existing plugin. Declare `"contract": "4.9.0"` in `plugin.json` if your plugin relies on this prop.

## Instruction diff

Use the new contract number and read the title from the props on each render.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index 0af0b3ebf..36a4781b7 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "4.8.0",
+  "contract": "4.9.0",
diff --git a/packages/core/agent-workspaces/skills/write-plugin/slots.md b/packages/core/agent-workspaces/skills/write-plugin/slots.md
index 9573b6058..63449cdc4 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/slots.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/slots.md
@@ -65,0 +66 @@ lophn plugin slots
+- Starting with contract 4.9.0, `conversation.agent_profile` also receives `session.title`, the current conversation title as a string or null when unavailable. Read it directly from props so the component follows session switches and title updates.
```
