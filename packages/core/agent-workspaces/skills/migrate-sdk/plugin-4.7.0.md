# plugin contract 4.7.0

Previous: 4.6.0
Breaking: no. Existing profiles continue drawing the avatar and name above each reply.

Set `profile_placement` on a `conversation.agent_profile` component to `"header"`, `"left"`, or an object pointing to a choice setting in the same plugin. When the selected placement is `left`, render only the avatar for `part: "avatar"`. Lophn places that avatar and renders the agent name. Narrow panes put the avatar beside the name.

```json
[
  {
    "kind": "component",
    "id": "profile",
    "slot": "conversation.agent_profile",
    "key": "harness:codex",
    "export": "Profile",
    "profile_placement": { "setting": "profile-placement" }
  },
  {
    "kind": "setting",
    "id": "profile-placement",
    "type": "choice",
    "title": "Reply profile placement",
    "default": "header",
    "choices": [
      { "value": "header", "title": "Reply header" },
      { "value": "left", "title": "Left of reply" }
    ]
  }
]
```

```tsx
export function Profile({ agent, part }: { agent: { name: string }; part?: "avatar" }) {
  const avatar = <img src={portrait} alt="" width={40} height={40} />;
  return part === "avatar" ? avatar : <span>{avatar}{agent.name}</span>;
}
```

Nothing is required of an existing plugin. To use `profile_placement`, declare `"contract": "4.7.0"` in `plugin.json`.

## Instruction diff

Declare contract 4.7.0 in new plugins. Return only the avatar when Lophn asks the profile component for `part: "avatar"`.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index 883b04a0f..b92b6fad2 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "4.6.0",
+  "contract": "4.7.0",
diff --git a/packages/core/agent-workspaces/skills/write-plugin/slots.md b/packages/core/agent-workspaces/skills/write-plugin/slots.md
index 38f850a6a..2f5e0c0e4 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/slots.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/slots.md
@@ -54 +54 @@ lophn plugin slots
-| `conversation.agent_profile` | keyed | `{ agent: { id, name }, session, settings }`; keys `agent:<id>`, `harness:<id>` or `*`; replaces the avatar and name above an assistant reply |
+| `conversation.agent_profile` | keyed | `{ agent: { id, name }, session, settings, part? }`; keys `agent:<id>`, `harness:<id>` or `*`; renders the reply profile in the header or its avatar to the left of the reply |
@@ -65,0 +66,2 @@ lophn plugin slots
+For `conversation.agent_profile`, omit `profile_placement` or use `"header"` to draw the avatar and name above each reply. Use `"left"` to put the avatar alongside the reply. Use `{ "setting": "profile-placement" }` to read a choice setting declared by the same plugin with `header` and `left` values. When `part === "avatar"`, render just the avatar. Lophn draws the name and moves the avatar back beside it in narrow panes.
+
```
