# @lophn/app-ui-native 1.12.5

Previous: 1.12.4
Breaking: no. Move together with `@lophn/declaration` 6.3.0.

The exact dependency is now `@lophn/declaration` 6.3.0. Nothing else changed in this package.

```json
// package.json, before
"@lophn/app-ui-native": "file:.lophn/sdk/app-ui-native/1.12.4",
"@lophn/declaration": "file:.lophn/sdk/declaration/6.2.0",
// package.json, after
"@lophn/app-ui-native": "file:.lophn/sdk/app-ui-native/1.12.5",
"@lophn/declaration": "file:.lophn/sdk/declaration/6.3.0",
```

Change the same versions in `lophn.ts` (`sdk_dependencies`). Nothing is required of an existing app.

- In the app's `AGENTS.md`, change the guide path example to `6.3.0`. If the app edited that part, keep the app's own additions.
- The `@lophn/declaration` guide now lists every event lophn publishes for `subscriptions`: read its 6.3.0 note.
