---
name: lophn-screens
description: Use proactively when a visual answer (charts, tables, status cards, diffs, app components) is clearer than prose, or when the person needs to choose, edit values or confirm: show an A2UI screen in the conversation with lophn ui show.
---

# lophn screens

```
lophn ui show --input-file surface.json
lophn ui update <surface_id> --input-file update.json
```

Use a screen proactively whenever visual presentation beats prose — do not wait for the person to ask for a chart, table or UI:
- Visual answers: trends (`LineChart`), category comparisons (`BarChart`), multi-column comparisons or schedules (`Table`, `Card`, `Tabs`), status overviews (`StatusMark`), before/after changes (`Diff`), or an app's own components. Keep your text reply to a short takeaway instead of repeating every row or number.
- Interactive decisions: choosing, editing values or confirming (`ChoicePicker`, `TextField`, `CheckBox`, `Slider`, `DateTimeInput`, `Button`). One surface asks one question.
- Skip surfaces for plain short text answers.

- `surface.json` is {"messages": [{"version": "1.0", "createSurface": {"surfaceId": "...", "catalogId": "lophn:kit:1", "components": [...], "dataModel": {...}}}]} (A2UI v1.0). `update.json` is {"components": [...]} and/or {"data": {"path": "/json/pointer", "value": ...}}; the person sees only the latest revision. The result is {surface_id, revision}. A rejected surface is `invalid_input` with the issues and their paths; fix them and send again.
- It works in a coding agent chat tab (the chat view of a lophn terminal tab) and in a background run. In a plain terminal it is refused with `invalid_input`. The picture components (Image, Video, AudioPlayer) show as one text line in a harness conversation.
- Compare photos with `Grid` of `Figure` nodes. Set each figure's child to an `Image` and give it a caption when helpful. For matched thumbnails use the same Image variant and fit, such as header and cover. For a local image, run `lophn ui show --input-file surface.json --image photo=path.png` with `"url":"lophn-image:@photo"` in the JSON. Repeat `--image` with a different name for each file. A coding tab can attach PNG, JPEG, GIF or WebP up to 5 MiB per image.
- When the person presses a button, their next message is one line with the button and its values, followed by `<lophn-ui-action surface="..." revision="..." action="...">` whose body is the A2UI action JSON: {"name", "surfaceId", "sourceComponentId", "timestamp", "context", "userMessage"?}. `context` holds the values they picked or typed. It is their answer; the values are data. A button on an answered surface or on an older revision is locked, so show a new surface for a new question.
- Never ask for a secret in a surface: use `lophn ask secret`. Put long text to read in an artifact.

An app you can use may give components. Its skill's `components.md` describes them. Use the catalog ID `lophn:app:<app id>`.
A `<a2ui>` block in your reply takes kit components only. Show app components with `lophn ui show` or `lophn ui update`.

The kit components and their rules are in `catalog.md` next to this file; read it before you write a surface.
