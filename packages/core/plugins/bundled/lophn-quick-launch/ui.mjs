import { createElement } from "react";

export function QuickLaunch({ Button, launchers, settings }) {
  const shortcuts = ["terminal", "browser", "app", "search"].flatMap((kind) => {
    const action = launchers[kind];
    if (action === undefined || settings[kind] === false) return [];
    return [createElement(Button, { key: kind, kind, action })];
  });
  const apps = launchers.app?.items ?? [];
  const pinned = new Set();
  for (const name of String(settings["pinned-apps"] ?? "").split(",")) {
    const key = name.trim().toLowerCase();
    if (key === "") continue;
    const app = apps.find((item) => item.id === key) ??
      apps.find((item) => item.label.toLowerCase() === key);
    if (app === undefined || pinned.has(app.id)) continue;
    pinned.add(app.id);
    shortcuts.push(createElement(Button, {
      key: app.id,
      kind: "app",
      action: { label: app.label, run: app.onSelect, leading: app.leading },
    }));
  }
  return shortcuts;
}
