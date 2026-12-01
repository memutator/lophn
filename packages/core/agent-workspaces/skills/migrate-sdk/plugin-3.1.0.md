# plugin contract 3.1.0

Previous: 3.0.0
Breaking: no

Machine plugins can contribute React components to the left or right of the taskbar. Loaded 3.0 plugins require no changes.

```json
{
  "kind": "tray",
  "id": "launch",
  "title": "Launch",
  "position": "left",
  "body": { "component": "Launch" }
}
```

Export the named component from your UI entry. The component receives `workspace` and `settings`. It can also use the host's `Button` and `launchers` to display shortcuts in the current desk.

```jsx
export function Launch({ Button, launchers }) {
  const action = launchers.terminal;
  return action ? <Button kind="terminal" action={action} /> : null;
}
```

The launcher keys are `terminal`, `browser`, `app`, and `search`. A missing key means the action is unavailable in this workspace. An action includes its label, a `run()` function, and optional menu items.

## Instruction diff

Declare the tray position explicitly for machine plugins. Use contract 3.1.0 when adding a tray component.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
index 4067ae436..73fce64aa 100644
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -46,3 +46,3 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
   "description": "Counts finished turns per session and blocks one shell command.",
-  "contract": "3.0.0",
+  "contract": "3.1.0",
   "ui": "ui.tsx",
@@ -74,2 +74,3 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
 | `file_viewer` | viewer for files by `match.extensions` (no dot, lowercase) or `match.names` | ui | `body.component`; the person picks it |
+| `tray` | an item on the taskbar (`position`: `left\|right`, `title`) | ui | `body.component` |
 | `sidebar_view` | an alternative arrangement of the sidebar | ui | `view` is a pure function export |
@@ -84,2 +85,3 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
 - A command `key` must be a chord in this form: modifiers then a physical key code, e.g. `Ctrl+Alt+KeyH`, `Cmd+Shift+Digit1`. Other text is rejected.
+- A tray component receives `workspace` and `settings`. To render a workspace shortcut, use `<Button kind="terminal" action={launchers.terminal} />` when the action is present. The available launcher keys are `terminal`, `browser`, `app`, and `search`.
 - The command palette does not list plugin commands. The key and the session row menu (`where` has `session_row`) do.
```
