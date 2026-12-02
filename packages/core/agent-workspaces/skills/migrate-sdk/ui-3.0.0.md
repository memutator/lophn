# @lophn/ui 3.0.0

Previous: 2.0.0
Breaking: yes. The resolved ColorTheme surface fields move from shape to surfaces and window. Move together with @lophn/app-ui 3.2.0 when the app uses both packages.

Existing sealed apps can keep running on their pinned kit. When you upgrade an app that reads a resolved ColorTheme, move its surface reads:

```ts
// Before
const cardOpacity = theme.shape.opacity;
const menuShadows = theme.shape.elevation?.floating;
const material = theme.shape.window?.material;

// After
const cardOpacity = theme.surfaces.card?.opacity;
const menuShadows = theme.surfaces.floating?.elevation;
const material = theme.window?.material;
```

The kit paints its components by role. When updating custom app CSS, use a role for a surface and a state layer for its interactive state:

```css
/* Before */
.badge { background: var(--color-surface-muted); }

/* After */
.badge { background: var(--role-chip-background); }
```

Keep importing `src/surface.css` on desktop screens. Use `var(--surface-app-canvas, var(--role-card-paint))` for its background. The host paints the canvas in lophn and the card role supplies the standalone fill.
