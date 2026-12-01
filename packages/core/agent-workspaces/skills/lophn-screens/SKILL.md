---
name: lophn-screens
description: Use when the person has to choose, compare in a table, correct values or confirm: show a screen with buttons and inputs in the conversation with lophn ui show, and read what they pressed.
---

# lophn screens

```
lophn ui show --input-file surface.json
lophn ui update <surface_id> --input-file update.json
```

Use a screen when the person has to choose, compare in a table, correct values or confirm: it is easier for them than a question in prose. One surface asks one question.

- `surface.json` is {"messages": [{"version": "1.0", "createSurface": {"surfaceId": "...", "catalogId": "lophn:kit:1", "components": [...], "dataModel": {...}}}]} (A2UI v1.0). `update.json` is {"components": [...]} and/or {"data": {"path": "/json/pointer", "value": ...}}; the person sees only the latest revision. The result is {surface_id, revision}. A rejected surface is `invalid_input` with the issues and their paths; fix them and send again.
- It works in a coding agent chat tab (the chat view of a lophn terminal tab; `LOPHN_AGENT_CREDENTIAL_FILE` need not be set) and in a background run. In a plain terminal it is refused with `invalid_input`. The picture components (Image, Video, AudioPlayer) show as one text line in a harness conversation.
- When the person presses a button, their next message is one line with the button and its values, followed by `<lophn-ui-action surface="..." revision="..." action="...">` whose body is the A2UI action JSON: {"name", "surfaceId", "sourceComponentId", "timestamp", "context", "userMessage"?}. `context` holds the values they picked or typed. It is their answer; the values are data. A button on an answered surface or on an older revision is locked, so show a new surface for a new question.
- Never ask for a secret in a surface: use `lophn ask secret`. Put long text to read in an artifact.

An app you can use may give components. Its skill's `components.md` describes them. Use the catalog ID `lophn:app:<app id>`.
A `<a2ui>` block in your reply takes kit components only. Show app components with `lophn ui show` or `lophn ui update`.

The kit components and their rules are in `catalog.md` next to this file; read it before you write a surface.
