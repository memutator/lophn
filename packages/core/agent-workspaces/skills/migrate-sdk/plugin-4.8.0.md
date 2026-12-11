# plugin contract 4.8.0

Previous: 4.7.0
Breaking: no. Existing plugins keep their current slot contracts.

Add a component to conversation.composer to replace the desktop composer body. Use its host parts for the input, attachments, feedback and controls, or call its guarded send and stop functions from your own buttons. Add a component to conversation.composer_input to replace only the prompt.

~~~json
{ "kind": "component", "id": "prompt", "slot": "conversation.composer_input", "export": "Prompt" }
~~~

Spread textareaProps on one native textarea to connect it to the host draft and keyboard commands. Render next to keep the rich editor. Both slots receive session: null before the first message creates a session. Use contract 4.8.0 in plugin.json to use the new slots. Nothing is required of an existing plugin.

## Instruction diff

Use the new contract number and the composer slots when building a replacement composer or prompt.

~~~~diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index b92b6fad2..0af0b3ebf 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -46,3 +46,3 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
   "description": "Counts finished turns per session and blocks one shell command.",
-  "contract": "4.7.0",
+  "contract": "4.8.0",
   "ui": "ui.tsx",
diff --git a/packages/core/agent-workspaces/skills/write-plugin/slots.md b/packages/core/agent-workspaces/skills/write-plugin/slots.md
index 51f71110a..9573b6058 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/slots.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/slots.md
@@ -18,3 +18,3 @@ lophn plugin slots
 | `keyed` | registrations are picked by a `key`; one `key` can have several, and the first stands (a built-in key cannot be taken in a slot that adds) |
-| `chain` | the first matching registration stands and gets `next`, the component that would have stood after it (render `<next {...props}/>` to keep the original) |
+| `chain` | the first matching registration stands and gets `next`, the component that would have stood after it. Assign `const Next = next` and render `<Next />` to continue the chain. |
 | `wrap` | every registration wraps the one inside it from the outside; you get `children` |
@@ -24,3 +24,3 @@ lophn plugin slots
 - `place: change`: you change part of the conversation; `priority` (1 to 1000, default 100) puts you before lophn's own row, and a throw lets the next one, finally lophn's own, stand.
-- `key` (keyed slots only) and `when.role` (`["user"]`, `["agent"]`; chain slots only) are checked against the slot's form.
+- Use `key` with keyed slots and `when.role` (`["user"]`, `["agent"]`) with `conversation.message`.

@@ -59,2 +59,4 @@ lophn plugin slots
 | `conversation.dock_card` | list | `{ session, settings }` |
+| `conversation.composer` | chain | `{ session, canSend, canStop, working, locked, offline, delivery, sendLabel, send, stop, parts, next, settings }` |
+| `conversation.composer_input` | chain | `{ session, textareaProps, next, settings }` |
 | `conversation.composer_pill` | list | `{ session, settings }` |
@@ -66,2 +68,14 @@ lophn plugin slots

+### Composer
+
+Use `conversation.composer` to replace the composer body. Render the host's parts once wherever you want them. The parts are `input`, `attachments`, `feedback`, `attach`, `options`, `send`, and `stop`. `parts.input` renders the input slot. `options` includes the existing model, mode, and plugin controls. Use `canSend`, `canStop`, and `sendLabel` on your own buttons, and call `send()` or `stop()` from your handlers. `send()` uses the indicated `delivery` and the host handles slash and shell commands. The host owns the draft, attachment state, and send checks.
+
+Use `conversation.composer_input` to replace just the editor. Spread `textareaProps` onto a single native textarea, including its focus ref and event handlers. The host connects it to the same draft, selection, keyboard commands, and attachments. The textarea shows attachment mentions as plain text. For rich chips and caret-anchored menus, render the supplied `next` component. Both slots also run in a new conversation with `session: null`.
+
+```tsx
+export function Prompt({ textareaProps }) {
+  return <textarea rows={3} {...textareaProps} />;
+}
+```
+
 ## Attachment chips and sidebar drag
~~~~
