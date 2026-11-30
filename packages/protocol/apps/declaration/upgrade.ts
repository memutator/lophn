import type {
  AppDeclaration,
  AppKeyDeclaration,
  AppPluginContribution,
  ScreenDeclaration,
} from "./types.ts";

export function upgradeDeclaration(old: {
  screens: readonly ScreenDeclaration[];
  keys?: readonly AppKeyDeclaration[];
}): Pick<AppDeclaration, "screen" | "phone_screens" | "components" | "plugin"> {
  const desktop =
    old.screens.find(({ places }) => places.includes("tab")) ??
    old.screens.find(({ places }) =>
      places.some(
        (place) => place === "panel" || place === "sidebar" || place === "tray",
      ),
    );
  const phone_screens = old.screens
    .filter(({ places }) => places.includes("phone"))
    .map(({ key, label, path, params }) => ({
      key,
      label,
      path,
      ...(params ? { params } : {}),
    }));
  const components = old.screens
    .filter(({ places }) => places.includes("card"))
    .map(({ key, label, path, params }) => ({
      name: key,
      description: label,
      path,
      ...(params ? { props: params } : {}),
    }));
  const contributes: AppPluginContribution[] = [
    ...old.screens
      .filter(({ places }) => places.includes("sidebar"))
      .map(
        ({ key, label }) =>
          ({
            kind: "sidebar_panel",
            id: key,
            title: label,
            workspaces: ["project", "home", "app"],
            body: { app_screen: {} },
          }) satisfies AppPluginContribution,
      ),
    ...old.screens
      .filter(({ places }) => places.includes("tray"))
      .map(
        ({ key, label, tray }) =>
          ({
            kind: "tray",
            id: key,
            title: label,
            app_screen: tray ? { size: tray } : {},
          }) satisfies AppPluginContribution,
      ),
    ...(old.keys ?? []).map(
      (key) =>
        ({
          kind: "command",
          ...key,
          run: { app_page: true },
        }) satisfies AppPluginContribution,
    ),
  ];
  return {
    ...(desktop
      ? {
          screen: {
            path: desktop.path,
            ...(desktop.params ? { params: desktop.params } : {}),
          },
        }
      : {}),
    ...(phone_screens.length ? { phone_screens } : {}),
    ...(components.length ? { components } : {}),
    ...(contributes.length ? { plugin: { contributes } } : {}),
  };
}
