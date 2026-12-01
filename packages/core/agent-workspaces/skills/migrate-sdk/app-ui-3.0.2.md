# @lophn/app-ui 3.0.2

Previous: 3.0.1
Breaking: no

`AppErrorBoundary` now centers its fallback state horizontally and vertically in the screen (horizontally only in `tray` popups so content-fit height still works).

```json
// package.json, before
"@lophn/app-ui": "file:.lophn/sdk/app-ui/3.0.1",
// package.json, after
"@lophn/app-ui": "file:.lophn/sdk/app-ui/3.0.2",
```

Update the matching version in `lophn.ts` (`sdk_dependencies`). Nothing is required of an existing app.
