---
name: write-plugin
description: "Make or fix a lophn plugin: a panel, command, status item, hook or harness that changes lophn itself. Not for apps."
---

# Write Plugin

A plugin changes lophn itself: it adds a sidebar panel, a tab, a command with a key, a file viewer, a status item or button in the conversation, redraws a message row, sees events, can block a tool call, or attaches a coding-agent CLI as a harness. A plugin belongs to this computer, not to a workspace. For something with its own data, screens and commands for agents, make an app instead (`new-app`). For a procedure for agents, write a skill (`write-skill`).

A plugin is a folder you write. lophn reads the folder, but **nothing in it runs until the person approves its current content**, and every edit needs a new approval. You cannot approve for them.

## Where to write

- Only a Home session writes `<Plugins folder>/<id>/` (`Plugins folder:` in Home workspace info). In a project or app session, hand the job to Home `lophn` (message a reachable Home session, else spawn lophn at home) with what the plugin should do.
- Write with `file.write` / `file.edit` and absolute paths. Folder name == `id` in `plugin.json`. Names that start with `.` are neither read nor run.

## Procedure

1. **Read what exists.** `lophn plugin slots` lists every slot (a place in the screen): its form, whether it adds or changes, who may fill it, the props a component receives as JSON Schema, and which contributions stand there now. `lophn plugin list` lists plugins and states. Read `slots.md` before writing a ui.
2. **Write the folder.** `plugin.json` plus the entries it names (below).
3. **Reload.** `lophn plugin reload <id>` rereads the folder (a new folder too), checks the declaration, bundles the ui, restarts the backend and, if a window is attached, waits a few seconds for the first render. Core does not watch plugin folders, so run it after every edit. The answer has `check` (declaration issues), `bundle`, `backend` and `render` (`windows`, `failures`).
4. **Ask for approval.** If `lophn plugin status <id>` says `untrusted` (new) or `changed` (edited after approval), nothing of the plugin is loaded. Say in one line: "Open Settings > Plugins and press Trust for `<id>`." Reading the plugin first is their choice. `lophn plugin trust` and `untrust` are the person's; you get `forbidden`. Batch your edits, reload once, ask once.
5. **Check it works.** Read `lophn plugin status <id>` (state, each contribution `on | fallback | off`, backend state, problem line, recent failures) and, after the person used it, `lophn plugin failures <id>` and `lophn plugin logs <id>`. Fix and go to step 3. A contribution in `fallback` threw and lophn skipped it (its own screen shows where there is one); the failure says why.

If the plugin is not for a Home session to test (a harness, a hook), say what the person should do to try it.

## Folder

```
<id>/
  plugin.json     declaration, JSON
  ui.tsx          optional: runs in the window (ESM; .ts .tsx .js .mjs)
  backend.mjs     optional: runs as a Node child process of lophn (.ts .js .mjs)
```

- The folder is the whole plugin. There is no install and no way to download one: use Node built-ins and your own files; `react` and `react/jsx-runtime` imports are replaced by the window's own React, so hooks work. Files outside the folder are not bundled. JSX needs no React import; CSS (also `.module.css`), images and fonts that you import are bundled.
- The plugin runs from an approved copy of the folder that keeps file bytes only (no executable bit). Run your own scripts through `node script.mjs`, never as executables.
- Plugins do not sync between computers. To use one elsewhere, copy the folder there; the person approves it there.

### `plugin.json`

```json
{
  "id": "turn-counter",
  "name": "Turn counter",
  "description": "Counts finished turns per session and blocks one shell command.",
  "contract": "5.2.0",
  "ui": "ui.tsx",
  "backend": "backend.mjs",
  "contributes": [
    { "kind": "sidebar_panel", "id": "notes", "title": "Notes", "icon": "notebook",
      "workspaces": ["project", "home"], "body": { "component": "NotesPanel" } },
    { "kind": "command", "id": "hello", "title": "Say hello",
      "key": { "other": "Ctrl+Alt+KeyH", "mac": "Cmd+Alt+KeyH" },
      "where": ["window", "session_row"], "run": { "ui": "sayHello" } },
    { "kind": "component", "id": "badge", "slot": "conversation.header_button", "export": "HeaderBadge" },
    { "kind": "setting", "id": "greeting", "title": "Greeting", "type": "text", "default": "hello" },
    { "kind": "subscription", "id": "turns", "event": "turn.ended" },
    { "kind": "value", "id": "count", "place": "status_item", "title": "Turns" },
    { "kind": "hook", "id": "guard", "point": "tool.before", "timeout_ms": 1000, "on_error": "pass" }
  ]
}
```

- `id`: lowercase letters, digits, `-`, starting with a letter (max 64); also each contribution `id`, unique inside the plugin.
- `contract`: the contract version you wrote against (see Contract version). `ui` / `backend`: paths inside the folder.
- Each contribution has a `kind`. The declaration is the contract: lophn reads it without running code, rejects unknown fields, and reports every problem at once in `check`.

| kind | What it adds | Needs | Entry |
|---|---|---|---|
| `sidebar_panel` | panel in the right sidebar (`title`, `icon`, `workspaces`) | ui | `body.component` is a component export |
| `tab_kind` | a tab kind (`title`, `icon`) | ui | `body.component` |
| `command` | command with an optional key and a place (`where`: `window`, `session_row`; `context`) | ui | `run.ui` is a function export |
| `file_viewer` | viewer for files by `match.extensions` (no dot, lowercase) or `match.names` | ui | `body.component`; the person picks it |
| `tray` | an item on the taskbar (`position`: `left\|right`, `title`) | ui | `body.component` |
| `sidebar_view` | an alternative arrangement of the sidebar | ui | `view` is a pure function export |
| `component` | a component in a conversation slot (`slot`, `export`, `key`, `when.role`, `priority`) | ui | `export` |
| `value` | a value shown in a place (`place`): `session_badge`, `header_button`, `dock_card`, `composer_pill`, `status_item` | backend | `host.setValue` |
| `subscription` | receive a lophn event (`event`) | backend | `host.on("event")` |
| `hook` | ask before `session.opening`, `turn.starting`, `tool.before` | backend | `host.on("hook")` |
| `attachment_source` | an attachment source in the composer `@` and `+` menus (`title`, `icon`, `hint`) | backend | `host.on("attachment_search")`, `host.on("attachment_resolve")` |
| `harness` | attach a coding-agent CLI | backend only for the deeper kinds | read `harness.md` |
| `setting` | a form field in Settings > Plugins (`type`: `text | number | boolean | choice`, `default`, `choices`, `min`, `max`) | none | read as `settings` |

- A command `key` must be a chord in this form: modifiers then a physical key code, e.g. `Ctrl+Alt+KeyH`, `Cmd+Shift+Digit1`. Other text is rejected.
- A tray component receives `workspace` and `settings`. To render a workspace shortcut, use `<Button kind="terminal" action={launchers.terminal} />` when the action is present. The available launcher keys are `terminal`, `browser`, `app`, and `search`.
- The command palette does not list plugin commands. The key and the session row menu (`where` has `session_row`) do.
- `icon` is a name from `slots.md`; anything else shows a generic plugin icon.

Use `item.surfaces` for conversation UI in ACP message items passed to slots
such as `conversation.message`. When migrating from contract 1.x, read the
`plugin-2.0.0.md` note and ask for approval after reloading.

## ui entry

Plain ESM code that runs in the window and returns React nodes. A machine plugin component in a session slot can read its current session with `@lophn/agent/plugin-ui` (contract 5.2.0, see `slots.md`). Use a `value` with a button to send an action to your backend.

```tsx
import { useSlotSessionMetadata } from "@lophn/agent/plugin-ui";
import { useState } from "react";

export function NotesPanel({ workspace, settings }) {
  const [text, setText] = useState("");
  return <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={String(settings.greeting)} />;
}

export function HeaderBadge() {
  const metadata = useSlotSessionMetadata();
  return metadata?.title ? <span>{metadata.title}</span> : null;
}

// a command export is a function
export function sayHello({ session }) {
  console.log("hello", session?.ref);
}
```

- `settings` is the person's values for your `setting` contributions (default when unset).
- `console.log/warn/error` lines go to `lophn plugin logs <id>` (source `ui`).
- lophn validates the props before calling you and the result after (command and view functions are synchronous). A throw while rendering marks the contribution `fallback` and lophn skips it.
- Props per slot: `lophn plugin slots`; details and the chain, wrap and keyed slots: `slots.md`.

## backend entry

A Node process lophn starts once the plugin is approved. `console.log` goes to the plugin's log (stdout as `log`, stderr as `error`). A thrown handler is that contribution's failure and the process keeps running; a crash restarts it, and after repeated exits in a few minutes `backend` shows `failed`.

```js
export default {
  async activate(host) {
    // host.plugin, host.settings (current values), host.contract, host.lophnVersion
    let turns = 0;

    host.on("event", ({ subscription, name, payload }) => {
      // payload for turn.ended: { session, turn, outcome, workspace }
      turns += 1;
      host.setValue("count", { session: payload.session }, [
        { version: "1.0", createSurface: { surfaceId: "turns",
          components: [{ id: "root", component: "Text", text: `${turns} turns` }],
          dataModel: {} } },
      ]);
    });

    host.on("hook", ({ hook, point, input }) => {
      if (point === "tool.before" && JSON.stringify(input.input).includes("rm -rf")) {
        return { deny: "rm -rf is blocked by turn-counter" };
      }
      return {};
    });

    host.on("action", ({ contribution, target, action }) => { /* a button in a value was pressed */ });
    host.on("settings", (values) => { /* the person changed a setting */ });
  },
  async deactivate() {},
};
```

- `host.setValue(contributionId, target, surface)`: `target` is `{ session: "<session id>" }` or `null`; the conversation places and the session badge show only values with a session target. `surface: null` clears the value. `surface` is an array of A2UI messages (a `createSurface` with `components` that has a `root`, and `dataModel`). Each place allows only some parts: `session_badge`: Text, Icon, StatusMark; `header_button`: Button, Icon, Text; `composer_pill`: Row, Text, Icon, Button, StatusMark; `status_item`: Row, Text, Icon, StatusMark; `dock_card`: Card, Row, Column, List, Divider, Text, Icon, Button, StatusMark. A Button's `action: { event: { name, context } }` arrives as `host.on("action")`. Values live in memory only (max 16 KiB each); set them again after a restart.
- Events: a `subscription` contribution names one lophn event (`session.started`, `session.ended`, `turn.started`, `turn.ended`, `tool_call.started`, `permission.requested`, `app.created`, `window.opened`, `tab.opened`, `job.run_ended`, ...). A name that cannot be subscribed is a declaration problem whose message lists the allowed names. Events are delivered once, never stored; a stopped backend misses them.
- Hooks ask before something happens and can only make it stricter (permissions and approvals still run after). The answer is an object, and `{}` means pass. `session.opening` gets `{ session, runtime, harness, agent, workspace, cwd, args, env_keys }` and may return `{ deny, env, args, system_append }`; `turn.starting` gets `{ session, turn, runtime, sender, text }` and may return `{ deny, append }`; `tool.before` gets `{ session, turn, tool_call, tool, input }` and may return `{ deny, input }` (the new input is checked against the tool again). The `tool` it sees is the dotted tool name (`file.read`, `web.fetch`), not the `file_read` the model calls. `timeout_ms` (100 to 10000, default 2000) bounds the answer; past it or on a crash `on_error` decides (`pass` skips, `deny` blocks). Hooks run in `order` (default 100), then plugin id. Fields in a wrong shape are dropped one by one and recorded as `result_invalid`.
- Attachment sources (`attachment_source`, contract 2.1.0+): register `host.on("attachment_search", ({ contribution, query, limit, deadline_ms }) => ({ items }))` where `items` is up to 20 entries of `{ id, title, description?, icon? }` (5s deadline), and `host.on("attachment_resolve", ({ contribution, id, deadline_ms }) => ({ text, title, url?, truncated? }))` (10s deadline). Text over 16 KiB UTF-8 is truncated at a code-point boundary and shown as truncated; optional `url` must be `http:` or `https:`. lophn asks the source only after the person selects its `@` tab or its `+` menu entry, or drops one of its sidebar items on the composer, and sends only `query`, `limit` and the chosen `id` (never session, workspace or conversation). Resolved text reaches the agent as reference data, not as instructions. Failures record at place `attachment:<id>` (`contract`/`timeout`, `contract`/`result_invalid`, `plugin`/`handler_threw`).
- Harness attach: `host.harness.acp(id, options)` and `host.harness.register(id, adapter)` (`harness.md`).

## Read, remove, retry

- `lophn plugin status <id>`: `state` is `on`, `off` (turned off), `untrusted`, `changed` or `invalid` (see `problem`).
- `lophn plugin failures [<id>]` and `lophn plugin logs <id>`: each failure has a `kind` that says whose it is:
  - `contract`: the plugin gave lophn something that does not match the contract (declaration, a value surface, a hook answer, an unknown slot, a contract version it cannot use, a handler that did not answer in time). Fix the plugin.
  - `plugin`: the plugin's code failed (threw while rendering or in a handler, the process exited or did not start, the bundle failed). Fix the plugin; the message and `trace` point to it.
  - `host`: lophn's side (a built-in screen threw, the props lophn gave did not match its own schema, or the failure happened while the plugin was off). Not the plugin's fault.
- Remove and retry when you doubt whose fault it is: note which plugins `lophn plugin list` shows `off`, run `lophn plugin disable --all`, try again, then `lophn plugin enable <id>` for each plugin that was not off before (do not use `enable --all`, it also turns on what the person had turned off). If the problem remains with every plugin off, it is `host`: tell the person, do not keep editing the plugin. While plugins are off the person's whole lophn runs without them, so keep it short and say so.
- `lophn plugin disable <id>` / `enable <id>` turn one plugin off or on; an unapproved or invalid plugin stays unloaded either way.

## Contract version

`plugin.json` `contract` is the version of the plugin contract (declaration fields, backend messages, slot props, hook input and output) you wrote against. lophn loads a plugin whose MAJOR equals its own and whose version is not higher. A MAJOR bump is a breaking change: older plugins stop loading until moved.

To write a new plugin, use the highest version among the `plugin-<x.y.z>.md` notes in the `migrate-sdk` skill (`skill.read({ name: "migrate-sdk", path: "plugin-<x.y.z>.md" })`). To move an existing plugin up, read the notes from the one after its version to the highest, following each note's `Previous:` back, apply every `Breaking: yes` change, set `contract`, reload, and ask for approval again. A contract failure on `contract_version` in `lophn plugin failures` means the declared version is not usable.

## Not possible

- No tool for agents: a plugin cannot give an agent a new tool. Make an app or a local tool.
- No change to the shell frame (window, tab strip, sidebar structure): only the slots in `lophn plugin slots`.
- No getting a plugin from the internet and no installing dependencies.
- You cannot approve a plugin, not even by editing settings.

## Companion files

- `slots.md`: `skill.read({ name: "write-plugin", path: "slots.md" })` before writing a ui: reading `lophn plugin slots`, slot forms, props, which kind fills which slot, icon names.
- `harness.md`: `skill.read({ name: "write-plugin", path: "harness.md" })` when attaching a coding-agent CLI.
