# plugin contract 5.2.0

Previous: 5.1.0
Breaking: no. Existing plugins load with their current declarations and props.

Read the session metadata from the desktop slot's React scope. The hook takes no arguments and follows current title and session changes. A received-message profile reads the sender session that the host resolved for that profile. Its read-only fields are `title`, `kind`, and `harness`.

```tsx
import { useSlotSessionMetadata } from "@lophn/agent/plugin-ui";

export function SessionCaption() {
  const metadata = useSlotSessionMetadata();
  return metadata?.title ? <span>{metadata.title}</span> : null;
}
```

Declare `"contract": "5.2.0"` in `plugin.json` when you use this hook. The desktop UI bundler supplies the import. The hook returns null for an app contribution or a slot without a session. Nothing is required of an existing plugin.

## Instruction diff

Use the new contract number for plugins that subscribe to metadata from a session slot.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index ced82e5d9..e00585a10 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "5.1.0",
+  "contract": "5.2.0",
@@ -96 +96 @@ such as `conversation.message`. When migrating from contract 1.x, read the
-Plain ESM code that runs in the window, next to lophn's own screens. It gets props and returns React nodes; it has no lophn API, so it cannot call core or the backend. Use a `value` with a button for "ui talks to backend".
+Plain ESM code that runs in the window and returns React nodes. A machine plugin component in a session slot can read its current session with `@lophn/agent/plugin-ui` (contract 5.2.0, see `slots.md`). Use a `value` with a button to send an action to your backend.
@@ -98,0 +99 @@ Plain ESM code that runs in the window, next to lophn's own screens. It gets pro
+import { useSlotSessionMetadata } from "@lophn/agent/plugin-ui";
@@ -106,2 +107,3 @@ export function NotesPanel({ workspace, settings }) {
-export function HeaderBadge({ session, settings }) {
-  return <span>{session.harness ?? "lophn"}</span>;
+export function HeaderBadge() {
+  const metadata = useSlotSessionMetadata();
+  return metadata?.title ? <span>{metadata.title}</span> : null;
diff --git a/packages/core/agent-workspaces/skills/write-plugin/slots.md b/packages/core/agent-workspaces/skills/write-plugin/slots.md
index 20999236b..76b60356d 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/slots.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/slots.md
@@ -81,0 +82,6 @@ export function Prompt({ textareaProps }) {
+### Session metadata
+
+Use `useSlotSessionMetadata()` from `@lophn/agent/plugin-ui` in a machine plugin React component. Declare plugin contract `5.2.0` in `plugin.json`; the desktop UI bundler supplies the import. The hook returns a read-only `{ title, kind, harness }` for the current slot's `session`. An untitled session has `title: null`. Slots with no current session and app contributions get `null`.
+
+The hook follows title changes and session switches, including conversations on another machine. A received-message profile gets the resolved sender session's metadata. Call it during render and use the returned value directly. It accepts zero arguments and has no session lookup methods. It is available in the message, message body, tool row, surface row, background, agent profile, gutter card, header button, dock card, composer, composer input, composer pill and status item component slots when they receive a session.
+
```
