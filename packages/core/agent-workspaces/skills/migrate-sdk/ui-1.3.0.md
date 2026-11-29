# @lophn/ui 1.3.0

Previous: 1.2.0
Breaking: no. Move together with `@lophn/app-ui` 2.28.2 if the app uses it.

`onRetry` and `empty` are now optional on every chart in `@lophn/ui/data` (`BarChart`, `LineChart`, `DistributionChart`, `ScatterChart`, `GraphDiagram`). Leave `onRetry` out when there is nothing to reload: the "couldn't be drawn" state then shows no "Try again" button. Leave `empty` out when there is no next action to offer: a chart with no data then shows the same "couldn't be drawn" state. Pass `onRetry` together with `failed`.

```tsx
// before: a chart over fixed data had to pass a retry that did nothing
<BarChart {...rest} onRetry={() => {}} empty={{ message: "No data", action: { label: "Retry", onSelect: () => {} } }} />
// after
<BarChart {...rest} />
```

```json
// package.json, before
"@lophn/ui": "file:.lophn/sdk/ui/1.2.0",
// package.json, after
"@lophn/ui": "file:.lophn/sdk/ui/1.3.0",
```

Change the same version in `lophn.ts` (`sdk_dependencies`). Nothing is required of an existing app: charts that pass both props look and behave as before.
