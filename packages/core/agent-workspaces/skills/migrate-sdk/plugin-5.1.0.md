# plugin contract 5.1.0

Previous: 5.0.0
Breaking: no. Existing plugins keep their declarations.

Use the supplied `agent` and `session` to render a profile. When `conversation.agent_profile` runs above a received agent message, they describe the sender. The host renders the sending conversation title alongside the profile.

Message slots expose an optional `item.sender.session` ID for agents on the same computer. Declare contract 5.1.0 in `plugin.json` if you rely on that field.

## Instruction diff

Read the profile from the supplied props on each render.

````diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index 59d832954..ced82e5d9 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -46,3 +46,3 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
   "description": "Counts finished turns per session and blocks one shell command.",
-  "contract": "5.0.0",
+  "contract": "5.1.0",
   "ui": "ui.tsx",
diff --git a/packages/core/agent-workspaces/skills/write-plugin/slots.md b/packages/core/agent-workspaces/skills/write-plugin/slots.md
index 9573b6058..20999236b 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/slots.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/slots.md
@@ -54,3 +54,3 @@ lophn plugin slots
 | `conversation.background` | keyed | `{ session, harness, agent: { id, name }, workspace, machine, settings }`; keys `agent:<id>`, `harness:<id>` or `*` (optional); draws a non-interactive background layer behind the conversation (also on a new conversation where `session` is null) |
-| `conversation.agent_profile` | keyed | `{ agent: { id, name }, session, settings }`; keys `agent:<id>`, `harness:<id>` or `*`; replaces the avatar and name above an assistant reply |
+| `conversation.agent_profile` | keyed | `{ agent: { id, name }, session, settings }`; keys `agent:<id>`, `harness:<id>` or `*`; draws the profile above an assistant reply or a received agent message |
 | `conversation.gutter_card` | list | `{ session, settings }`; use `title` on the contribution to label the card picker |
@@ -65,3 +65,4 @@ lophn plugin slots
 - `session` is `{ id, kind: "lophn" | "coding", harness, workspace: {kind, id} | null, machine }`; `machine` is null for this computer.
-- `item` is the message or tool row as the screen holds it; read its fields from `lophn plugin slots`.
+- Above a received agent message, `conversation.agent_profile` gets the sender’s `agent` and `session` when the host can resolve them. The host displays the session title alongside the profile.
+- `item` is the message or tool row as the screen holds it. A received message from an agent on the same computer can include `item.sender.session` with the sending session ID.
 - A `component` redraws on this computer's window only (not on the phone).
````
