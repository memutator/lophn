# @lophn/ui 3.1.0

Previous: 3.0.0
Breaking: no API change. Move together with @lophn/app-ui 3.3.0 when the app uses both packages.

Inside lophn, `base.css` (`body`) and `AppShell` no longer paint the window color. They show the host's tab, tray or panel surface, so the screen follows the person's theme, including translucent ones. Opened outside lophn they paint the window color as before.

`card-header` is now empty by default: `--role-card-header-background` shows the card underneath instead of painting the card color again. `Table` keeps its header row outside the scrolling rows.

If a screen puts `--role-card-header-background` on a sticky header over scrolling content, move that header out of the scroll container and scroll only the body:

```css
/* Before */
.page { overflow: auto; }
.head { position: sticky; top: 0; background: var(--role-card-header-background); }

/* After */
.page { display: flex; flex-direction: column; height: 100%; }
.head { flex: none; background: var(--role-card-header-background); }
.body { flex: 1; min-height: 0; overflow: auto; }
```

Otherwise nothing is required of an existing app. An app that does not move a sticky card-header shows scrolled content through it.
