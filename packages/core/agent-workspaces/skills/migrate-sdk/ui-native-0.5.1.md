# @lophn/ui-native 0.5.1

Previous: 0.5.0
Breaking: no. Move together with `@lophn/app-ui-native` 1.12.4 if the app uses it.

Fixes `Table` (and so every Markdown table): the head line and the rows now share one width per column, the widest cell of that column between 96 and 240, instead of each row sizing its own cells. Columns fill the width when they are narrower and the table scrolls sideways, with a scroll bar, when they are wider. The props did not change.

```json
// package.json, before
"@lophn/ui-native": "file:.lophn/sdk/ui-native/0.5.0",
// package.json, after
"@lophn/ui-native": "file:.lophn/sdk/ui-native/0.5.1",
```

Change the same version in `lophn.ts` (`sdk_dependencies`). Nothing is required of an existing app.
