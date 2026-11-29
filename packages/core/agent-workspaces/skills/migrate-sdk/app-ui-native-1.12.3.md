# @lophn/app-ui-native 1.12.3

Previous: 1.12.2
Breaking: no. Move together with `@lophn/ui-native` 0.5.0.

The exact peer dependency is now `@lophn/ui-native` 0.5.0. Nothing else changed in this package.

```json
// package.json, before
"@lophn/app-ui-native": "file:.lophn/sdk/app-ui-native/1.12.2",
"@lophn/ui-native": "file:.lophn/sdk/ui-native/0.4.0",
// package.json, after
"@lophn/app-ui-native": "file:.lophn/sdk/app-ui-native/1.12.3",
"@lophn/ui-native": "file:.lophn/sdk/ui-native/0.5.0",
```

Change the same versions in `lophn.ts` (`sdk_dependencies`). Nothing is required of an existing app.
