# Slots

A slot is a place in lophn's screen. lophn's own screens and plugins stand in the same slots. `lophn plugin slots` is the truth for the installed lophn: read it before writing a ui and take prop names from its `props` (JSON Schema, what the component receives after lophn checked it; a field that cannot be written as JSON Schema, such as a function, shows as `{}`).

```
lophn plugin slots
{ slots: [{ name, form, place, owners, props, live: [{ plugin, contribution, state }] }] }
```

- `owners`: `machine` plugins (the ones you write) may stand in the slot only if `machine` is listed. `app` is for plugins an app carries.
- `live`: what stands in the slot now, merged over windows. `state` is `on`, `fallback` (a window skipped it after a throw) or `off`. It is empty when no window is attached; the slot itself is still listed.

## Forms and place

| form | How it stands |
|---|---|
| `list` | every registration stands; order by `priority`, then plugin id, then declaration order |
| `keyed` | registrations are picked by a `key`; one `key` can have several, and the first stands (a built-in key cannot be taken in a slot that adds) |
| `chain` | the first matching registration stands and gets `next`, the component that would have stood after it. Assign `const Next = next` and render `<Next />` to continue the chain. |
| `wrap` | every registration wraps the one inside it from the outside; you get `children` |
| `single` | the first registration stands |

- `place: add`: you add something new; your `priority` is ignored and you stand after lophn's own entries.
- `place: change`: you change part of the conversation; `priority` (1 to 1000, default 100) puts you before lophn's own row, and a throw lets the next one, finally lophn's own, stand.
- Use `key` with keyed slots and `when.role` (`["user"]`, `["agent"]`) with `conversation.message`.

## Which contribution fills which slot

| Contribution | Slot | What you export / return | Props |
|---|---|---|---|
| `sidebar_panel` | `shell.sidebar_panel` | component | `{ workspace: {kind, id, machine}, settings }` |
| `tab_kind` | `shell.tab_kind` | component | `{ tab: {key, args}, workspace, settings }` |
| `command` | `shell.command` | function `(props) => void` (sync; a returned Promise is only watched for rejection) | `{ session?: {kind, ref, machine} }` |
| `file_viewer` | `shell.file_viewer` | component | `{ path, readOnly, file: {read(), write?(text), watch(listener)}, settings }` |
| `sidebar_view` | `shell.sidebar_view` | pure sync function | input `{ workspaces: [{ref, kind, title, machine, sessions: [{key, kind, ref, title, state, recent, agent, harness, at}]}] }`, result `{ sections: [{ title: string or null, items: [{workspace: ref} or {session: key}] }] }` |
| `value` (`session_badge`) | `shell.session_badge` | backend `setValue` | |
| `component` | one of the conversation slots below | component | per slot |
| `value` (`header_button`, `dock_card`, `composer_pill`, `status_item`) | `conversation.<place>` | backend `setValue` | |
| `attachment_source` | `conversation.attachment_source` | backend `attachment_search` / `attachment_resolve` | |

- `file.read()` resolves to `{ ok: true, value: { text, hash, modified_at } }` or `{ ok: false, code }`; `write` is missing for a read-only file and answers `conflict` when the file changed on disk since your last read.
- `sidebar_view` is chosen by the person from a dropdown. Every ref and key in the result must be in the input, else `result_invalid` and lophn's own view returns. Throwing or returning a Promise is a failure too.
- `shell.command` handlers see only `session` (the row's session when run from `session_row`).

### Conversation slots (`component` kind)

| Slot | Form | Props |
|---|---|---|
| `conversation.message` | chain | `{ item, session, next, settings }`; `when.role`; replaces a whole message row |
| `conversation.message_body` | wrap | `{ item, session, children, settings }`; wraps a message's body |
| `conversation.tool_row` | keyed | `{ item, session, next, settings }`; `key` is the tool's name (`*` for all) |
| `conversation.surface_row` | keyed | `{ item, session, next, settings }`; `key` is `ui_surface` or `harness_widget` |
| `conversation.surface_component` | keyed | `{ catalog, component, id, props, locked, children, onAction, next, settings }`; e.g. `lophn:kit:1/Metric` or `lophn:app:<app-id>/Photo`. Props are the component's declared wire values. `next` renders the next registration or original component. Use `onAction(name, context, label)` for an explicit press when unlocked. |
| `conversation.background` | keyed | `{ session, harness, agent: { id, name }, workspace, machine, settings }`; keys `agent:<id>`, `harness:<id>` or `*` (optional); draws a non-interactive background layer behind the conversation (also on a new conversation where `session` is null) |
| `conversation.agent_profile` | keyed | `{ agent: { id, name }, session, settings }`; keys `agent:<id>`, `harness:<id>` or `*`; draws the profile above an assistant reply or a received agent message |
| `conversation.gutter_card` | list | `{ session, settings }`; use `title` on the contribution to label the card picker |
| `conversation.mention_chip` | keyed | `{ item, surface, next, settings }`; key is the attachment source ID, and surface is `composer` or `transcript` |
| `conversation.header_button` | list | `{ session, settings }` |
| `conversation.dock_card` | list | `{ session, settings }` |
| `conversation.composer` | chain | `{ session, canSend, canStop, working, locked, offline, delivery, sendLabel, send, stop, parts, next, settings }` |
| `conversation.composer_input` | chain | `{ session, textareaProps, next, settings }` |
| `conversation.composer_pill` | list | `{ session, settings }` |
| `conversation.status_item` | list | `{ session, settings }` |

- `session` is `{ id, kind: "lophn" | "coding", harness, workspace: {kind, id} | null, machine }`; `machine` is null for this computer.
- Above a received agent message, `conversation.agent_profile` gets the sender’s `agent` and `session` when the host can resolve them. The host displays the session title alongside the profile.
- `item` is the message or tool row as the screen holds it. A received message from an agent on the same computer can include `item.sender.session` with the sending session ID.
- A `component` redraws on this computer's window only (not on the phone).

### Composer

Use `conversation.composer` to replace the composer body. Render the host's parts once wherever you want them. The parts are `input`, `attachments`, `feedback`, `attach`, `options`, `send`, and `stop`. `parts.input` renders the input slot. `options` includes the existing model, mode, and plugin controls. Use `canSend`, `canStop`, and `sendLabel` on your own buttons, and call `send()` or `stop()` from your handlers. `send()` uses the indicated `delivery` and the host handles slash and shell commands. The host owns the draft, attachment state, and send checks.

Use `conversation.composer_input` to replace just the editor. Spread `textareaProps` onto a single native textarea, including its focus ref and event handlers. The host connects it to the same draft, selection, keyboard commands, and attachments. The textarea shows attachment mentions as plain text. For rich chips and caret-anchored menus, render the supplied `next` component. Both slots also run in a new conversation with `session: null`.

```tsx
export function Prompt({ textareaProps }) {
  return <textarea rows={3} {...textareaProps} />;
}
```

### Session metadata

Use `useSlotSessionMetadata()` from `@lophn/agent/plugin-ui` in a machine plugin React component. Declare plugin contract `5.2.0` in `plugin.json`; the desktop UI bundler supplies the import. The hook returns a read-only `{ title, kind, harness }` for the current slot's `session`. An untitled session has `title: null`. Slots with no current session and app contributions get `null`.

The hook follows title changes and session switches, including conversations on another machine. A received-message profile gets the resolved sender session's metadata. Call it during render and use the returned value directly. It accepts zero arguments and has no session lookup methods. It is available in the message, message body, tool row, surface row, background, agent profile, gutter card, header button, dock card, composer, composer input, composer pill and status item component slots when they receive a session.

## Attachment chips and sidebar drag

Use an attachment source ID such as `plugin.notes.saved-notes` as the key of a `conversation.mention_chip` component. Render the chip contents from `item.name` and the other mention fields. The composer provides the button, removal and preview behavior.

To make an item in a machine plugin sidebar panel draggable, set `draggable` and write the registered source ID, item ID and display title in the drag-start handler:

```tsx
<div draggable onDragStart={(event) => {
  event.dataTransfer.effectAllowed = "copy";
  event.dataTransfer.setData("application/x-lophn-attachment", JSON.stringify({
    source: "plugin.notes.saved-notes",
    id: note.id,
    title: note.title,
  }));
}}>
  {note.title}
</div>
```

The composer resolves the item through the source when it is dropped.

## Icons

`icon` of `sidebar_panel`, `tab_kind` and `attachment_source` is one of: activity, archive, bell, book-open, bookmark, bot, box, calendar, chart-bar, check, circle-alert, clipboard-list, clock, cloud, code, cpu, database, file-text, flag, folder, gauge, git-branch, globe, heart, inbox, info, layers, layout-dashboard, link, list, mail, map, message-square, music, notebook, package, puzzle, search, settings, shield, sparkles, star, terminal, timer, wrench, zap. No SVG or file path.

## When a slot misbehaves

- `props_invalid` with kind `host`: the props lophn gave did not match its own schema; not your bug.
- `unknown_slot` / `declaration_invalid`: a slot name or key that does not exist or is a built-in's.
- `render_threw`, `handler_threw`: your code threw; the contribution is `fallback` until the plugin is reloaded.
- `result_invalid`: a function returned something the slot cannot use.
