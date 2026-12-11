# plugin contract 5.0.0

Previous: 4.9.0
Breaking: yes for components that read `session.title` from `conversation.agent_profile`. Existing declarations still load under the current compatibility policy.

Use `agent.name` to label the assistant profile. Remove any reads of `session.title` from this slot. Update `plugin.json` to declare `"contract": "5.0.0"` when migrating the component.

Before

```tsx
export function Profile({ agent, session }) {
  return <span>{session.title ?? agent.name}</span>;
}
```

After

```tsx
export function Profile({ agent }) {
  return <span>{agent.name}</span>;
}
```

## Instruction diff

Use the updated contract number for new plugins and render profiles with the current slot props.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index 36a4781b7..59d832954 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "4.9.0",
+  "contract": "5.0.0",
diff --git a/packages/core/agent-workspaces/skills/write-plugin/slots.md b/packages/core/agent-workspaces/skills/write-plugin/slots.md
index 63449cdc4..9573b6058 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/slots.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/slots.md
@@ -66 +65,0 @@ lophn plugin slots
-- Starting with contract 4.9.0, `conversation.agent_profile` also receives `session.title`, the current conversation title as a string or null when unavailable. Read it directly from props so the component follows session switches and title updates.
```
