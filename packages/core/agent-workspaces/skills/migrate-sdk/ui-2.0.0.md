# @lophn/ui 2.0.0

Previous: 1.3.0
Breaking: yes. Code that reads the old `ColorTheme.shape.shadow` or `ColorTheme.shape.glow` fields must use `shape.elevation`. Move together with `@lophn/app-ui` 3.1.0 if the app uses it.

The kit reads theme elevation and painted borders by surface role. Card and primary button fills, floating surfaces, and text glow follow the theme. If an app reads a resolved theme, use `shape.elevation?.card`, `shape.elevation?.raised`, `shape.elevation?.floating`, or `shape.elevation?.inset` for the corresponding shadow layers. lophn migrates saved theme files during startup.

```json
"@lophn/ui": "file:.lophn/sdk/ui/2.0.0"
```

Use the same version in `lophn.ts` (`sdk_dependencies`). Existing app releases can keep their current pins.
