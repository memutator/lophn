# plugin contract 4.3.0

Previous: 4.2.0
Breaking: no. Existing plugins load with their current declarations.

Use `conversation.agent_profile` to render a custom avatar and name, `conversation.gutter_card` for a card the user can select, and `conversation.mention_chip` to draw the contents of an attachment chip. Attachment sources appear as tabs in the `@` menu. A sidebar component can start a drag for one of its registered attachment items.

```json
{ "kind": "component", "id": "profile", "slot": "conversation.agent_profile", "key": "harness:codex", "export": "Profile" }
```

The optional `side_chat` field on `harness.start` describes a side conversation. Built-in adapters use it when starting a separate session.

## Instruction diff

Use contract 4.3.0 when adding one of these slots or integrating sidebar drag. Follow the provided slot props and keep the source ID identical in drag data and chip keys.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index 9d6c86ef3..22adcd719 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "4.2.0",
+  "contract": "4.3.0",
@@ -71 +71 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-| `sidebar_panel` | panel in the left sidebar (`title`, `icon`, `workspaces`) | ui | `body.component` is a component export |
+| `sidebar_panel` | panel in the right sidebar (`title`, `icon`, `workspaces`) | ui | `body.component` is a component export |
@@ -158 +158 @@ export default {
-- Attachment sources (`attachment_source`, contract 2.1.0+): register `host.on("attachment_search", ({ contribution, query, limit, deadline_ms }) => ({ items }))` where `items` is up to 20 entries of `{ id, title, description?, icon? }` (5s deadline), and `host.on("attachment_resolve", ({ contribution, id, deadline_ms }) => ({ text, title, url?, truncated? }))` (10s deadline). Text over 16 KiB UTF-8 is truncated at a code-point boundary and shown as truncated; optional `url` must be `http:` or `https:`. lophn asks the source only after the person picks its row in `@` or `+`, and sends only `query`, `limit` and the chosen `id` (never session, workspace or conversation). Resolved text reaches the agent as reference data, not as instructions. Failures record at place `attachment:<id>` (`contract`/`timeout`, `contract`/`result_invalid`, `plugin`/`handler_threw`).
+- Attachment sources (`attachment_source`, contract 2.1.0+): register `host.on("attachment_search", ({ contribution, query, limit, deadline_ms }) => ({ items }))` where `items` is up to 20 entries of `{ id, title, description?, icon? }` (5s deadline), and `host.on("attachment_resolve", ({ contribution, id, deadline_ms }) => ({ text, title, url?, truncated? }))` (10s deadline). Text over 16 KiB UTF-8 is truncated at a code-point boundary and shown as truncated; optional `url` must be `http:` or `https:`. lophn asks the source only after the person selects its `@` tab or its `+` menu entry, or drops one of its sidebar items on the composer, and sends only `query`, `limit` and the chosen `id` (never session, workspace or conversation). Resolved text reaches the agent as reference data, not as instructions. Failures record at place `attachment:<id>` (`contract`/`timeout`, `contract`/`result_invalid`, `plugin`/`handler_threw`).
diff --git a/packages/core/agent-workspaces/skills/write-plugin/slots.md b/packages/core/agent-workspaces/skills/write-plugin/slots.md
index f908b90eb..9a1d92d74 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/slots.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/slots.md
@@ -37 +37 @@ lophn plugin slots
-| `component` | one of the eight conversation slots below | component | per slot |
+| `component` | one of the conversation slots below | component | per slot |
@@ -52,0 +53,3 @@ lophn plugin slots
+| `conversation.agent_profile` | keyed | `{ agent: { id, name }, session, settings }`; keys `agent:<id>`, `harness:<id>` or `*`; replaces the avatar and name above an assistant reply |
+| `conversation.gutter_card` | list | `{ session, settings }`; use `title` on the contribution to label the card picker |
+| `conversation.mention_chip` | keyed | `{ item, surface, next, settings }`; key is the attachment source ID, and surface is `composer` or `transcript` |
@@ -61,0 +65,21 @@ lophn plugin slots
+## Attachment chips and sidebar drag
+
+Use an attachment source ID such as `plugin.notes.saved-notes` as the key of a `conversation.mention_chip` component. Render the chip contents from `item.name` and the other mention fields. The composer provides the button, removal and preview behavior.
+
+To make an item in a machine plugin sidebar panel draggable, set `draggable` and write the registered source ID, item ID and display title in the drag-start handler:
+
+```tsx
+<div draggable onDragStart={(event) => {
+  event.dataTransfer.effectAllowed = "copy";
+  event.dataTransfer.setData("application/x-lophn-attachment", JSON.stringify({
+    source: "plugin.notes.saved-notes",
+    id: note.id,
+    title: note.title,
+  }));
+}}>
+  {note.title}
+</div>
+```
+
+The composer resolves the item through the source when it is dropped.
+
```
