# @lophn/app-ui 2.28.2

Previous: 2.28.1
Breaking: no. Move together with `@lophn/ui` 1.3.0.

The exact dependency is now `@lophn/ui` 1.3.0. Nothing else changed in this package.

```json
// package.json, before
"@lophn/app-ui": "file:.lophn/sdk/app-ui/2.28.1",
"@lophn/ui": "file:.lophn/sdk/ui/1.2.0",
// package.json, after
"@lophn/app-ui": "file:.lophn/sdk/app-ui/2.28.2",
"@lophn/ui": "file:.lophn/sdk/ui/1.3.0",
```

Change the same versions in `lophn.ts` (`sdk_dependencies`). Nothing is required of an existing app.
