import { validateInput } from "./schema.ts";
import { keyChordOk, traySize } from "./tools.ts";
import {
  type AppPluginContribution,
  type AppPluginDeclaration,
  type AppScreenDeclaration,
  CONTRIBUTION_ID,
  type CommandDeclaration,
  exactKeys,
  invalid,
  isObject,
  PLUGIN_ICON_NAMES,
  TRAY_POSITIONS,
  VALUE_PLACES,
  type ValidationResult,
} from "./types.ts";

function isOneOf(value: unknown, choices: readonly string[]): boolean {
  return typeof value === "string" && choices.includes(value);
}

function screenProblem(
  value: unknown,
  screen: AppScreenDeclaration | undefined,
  kind: "sidebar_panel" | "file_viewer" | "tray",
): string | undefined {
  if (!isObject(value)) return "app_screen must be an object";
  const bad = exactKeys(
    value,
    kind === "tray" ? ["args", "size"] : ["args"],
    [],
  );
  if (bad) return `app_screen ${bad}`;
  if (!screen) return "app_screen requires screen";
  if (value.args !== undefined && !isObject(value.args)) {
    return "app_screen.args must be an object";
  }
  if (
    kind === "file_viewer" &&
    screen.params?.properties?.path?.type !== "string"
  ) {
    return "file_viewer requires screen.params.properties.path with type string";
  }
  if (screen.params) {
    const args =
      kind === "file_viewer"
        ? {
            ...(value.args as Record<string, unknown> | undefined),
            path: "/file",
          }
        : (value.args ?? {});
    const parsed = validateInput(screen.params, args);
    if (!parsed.ok) return `app_screen.args: ${parsed.error.message}`;
  } else if (value.args !== undefined) {
    return "app_screen.args requires screen.params";
  }
  if (value.size !== undefined) {
    const size = traySize(value.size, "app_screen.size");
    if (!size.ok) return size.error.message;
  }
}

function bodyProblem(
  value: unknown,
  screen: AppScreenDeclaration | undefined,
  kind: "sidebar_panel" | "file_viewer",
): string | undefined {
  if (!isObject(value)) return "body must be an object";
  const bad = exactKeys(value, ["app_screen"], ["app_screen"]);
  return bad ? `body ${bad}` : screenProblem(value.app_screen, screen, kind);
}

function matchProblem(value: unknown): string | undefined {
  if (!isObject(value)) return "match must be an object";
  const bad = exactKeys(value, ["extensions", "names"], []);
  if (bad) return `match ${bad}`;
  const { extensions, names } = value;
  if (
    extensions !== undefined &&
    (!Array.isArray(extensions) ||
      extensions.some(
        (ext) => typeof ext !== "string" || !/^[a-z0-9][a-z0-9_+-]*$/.test(ext),
      ))
  ) {
    return "match.extensions must be an array of lowercase extensions without dots";
  }
  if (
    names !== undefined &&
    (!Array.isArray(names) ||
      names.some((name) => typeof name !== "string" || name.length === 0))
  ) {
    return "match.names must be an array of nonempty file names";
  }
  if (
    !(Array.isArray(extensions) && extensions.length) &&
    !(Array.isArray(names) && names.length)
  ) {
    return "match needs an extension or a file name";
  }
}

function commandTargetProblem(
  value: unknown,
  commands: ReadonlyMap<string, CommandDeclaration>,
): string | undefined {
  if (!isObject(value)) return "app command target must be an object";
  const bad = exactKeys(value, ["app_command"], ["app_command"]);
  if (bad) return bad;
  if (
    typeof value.app_command !== "string" ||
    !commands.has(value.app_command)
  ) {
    return "app_command must name a declared command";
  }
}

function commandProblem(
  item: Record<string, unknown>,
  commands: ReadonlyMap<string, CommandDeclaration>,
): string | undefined {
  if (item.key !== undefined) {
    if (!isObject(item.key)) return "key must be an object";
    const bad = exactKeys(item.key, ["other", "mac"], ["other"]);
    if (bad) return `key ${bad}`;
    if (
      !keyChordOk(item.key.other) ||
      (item.key.mac !== undefined && !keyChordOk(item.key.mac))
    ) {
      return "key needs a single key with a modifier or an F key";
    }
  }
  if (
    item.context !== undefined &&
    (typeof item.context !== "string" || item.context.length === 0)
  ) {
    return "context must be a nonempty string";
  }
  if (
    item.where !== undefined &&
    (!Array.isArray(item.where) ||
      item.where.length === 0 ||
      item.where.some((place) => !isOneOf(place, ["window", "session_row"])))
  ) {
    return "where must be a nonempty array of window or session_row";
  }
  if (!isObject(item.run)) return "run must be an object";
  if (Object.hasOwn(item.run, "app_page")) {
    const bad = exactKeys(item.run, ["app_page"], ["app_page"]);
    if (bad) return `run ${bad}`;
    return item.run.app_page === true ? undefined : "run.app_page must be true";
  }
  return commandTargetProblem(item.run, commands);
}

const COMMON = ["kind", "id", "title"];

function contributionProblem(
  item: Record<string, unknown>,
  screen: AppScreenDeclaration | undefined,
  commands: ReadonlyMap<string, CommandDeclaration>,
): string | undefined {
  switch (item.kind) {
    case "sidebar_panel": {
      const bad = exactKeys(
        item,
        [...COMMON, "icon", "workspaces", "body"],
        [...COMMON, "workspaces", "body"],
      );
      if (bad) return bad;
      if (item.icon !== undefined && !isOneOf(item.icon, PLUGIN_ICON_NAMES)) {
        return "icon must be a plugin icon name";
      }
      if (
        !Array.isArray(item.workspaces) ||
        item.workspaces.length < 1 ||
        item.workspaces.length > 3 ||
        item.workspaces.some(
          (workspace) => !isOneOf(workspace, ["project", "home", "app"]),
        )
      ) {
        return "workspaces must name one to three project, home or app workspaces";
      }
      return bodyProblem(item.body, screen, item.kind);
    }
    case "command":
      return (
        exactKeys(
          item,
          [...COMMON, "key", "context", "where", "run"],
          [...COMMON, "run"],
        ) ?? commandProblem(item, commands)
      );
    case "file_viewer":
      return (
        exactKeys(
          item,
          [...COMMON, "match", "body"],
          [...COMMON, "match", "body"],
        ) ??
        matchProblem(item.match) ??
        bodyProblem(item.body, screen, item.kind)
      );
    case "value":
      return (
        exactKeys(
          item,
          [...COMMON, "place", "on_action"],
          [...COMMON, "place"],
        ) ??
        (!isOneOf(item.place, VALUE_PLACES)
          ? "place must be a plugin value place"
          : undefined) ??
        (item.on_action === undefined
          ? undefined
          : commandTargetProblem(item.on_action, commands))
      );
    case "attachment_source": {
      const bad = exactKeys(
        item,
        [...COMMON, "icon", "hint", "search", "resolve"],
        [...COMMON, "search", "resolve"],
      );
      if (bad) return bad;
      if (item.icon !== undefined && !isOneOf(item.icon, PLUGIN_ICON_NAMES)) {
        return "icon must be a plugin icon name";
      }
      if (
        item.hint !== undefined &&
        (typeof item.hint !== "string" ||
          item.hint.length < 1 ||
          item.hint.length > 80)
      ) {
        return "hint must be 1-80 characters";
      }
      for (const key of ["search", "resolve"] as const) {
        const target = item[key];
        const problem = commandTargetProblem(target, commands);
        if (problem !== undefined) return `${key}: ${problem}`;
        const name = (target as { app_command: string }).app_command;
        if (commands.get(name)?.effect !== "read") {
          return `${key}.app_command must name a read command`;
        }
      }
      return undefined;
    }
    case "tray":
      return (
        exactKeys(
          item,
          [...COMMON, "app_screen", "position"],
          [...COMMON, "app_screen"],
        ) ??
        (item.position !== undefined && !isOneOf(item.position, TRAY_POSITIONS)
          ? "position must be left or right"
          : undefined) ??
        screenProblem(item.app_screen, screen, item.kind)
      );
    default:
      return "unsupported contribution kind";
  }
}

export function validatePlugin(
  value: unknown,
  screen: AppScreenDeclaration | undefined,
  commands: readonly CommandDeclaration[],
): ValidationResult<AppPluginDeclaration | undefined> {
  if (value === undefined) return { ok: true, value: undefined };
  if (!isObject(value)) return invalid("plugin must be an object");
  const bad = exactKeys(value, ["contributes"], ["contributes"]);
  if (bad) return invalid(`plugin ${bad}`);
  if (
    !Array.isArray(value.contributes) ||
    value.contributes.length < 1 ||
    value.contributes.length > 200
  ) {
    return invalid("plugin.contributes must contain 1-200 entries");
  }
  const names = new Map(commands.map((command) => [command.name, command]));
  const ids = new Set<string>();
  for (const [index, item] of value.contributes.entries()) {
    const label = `plugin.contributes.${index}`;
    if (!isObject(item)) return invalid(`${label} must be an object`);
    if (typeof item.id !== "string" || !CONTRIBUTION_ID.test(item.id)) {
      return invalid(
        `${label}.id must start with a lowercase letter and have at most 64 lowercase letters, digits or -`,
      );
    }
    if (ids.has(item.id))
      return invalid(`${label}: duplicate contribution id ${item.id}`);
    ids.add(item.id);
    if (
      typeof item.title !== "string" ||
      item.title.length < 1 ||
      item.title.length > 80
    ) {
      return invalid(`${label}.title must be 1-80 characters`);
    }
    const problem = contributionProblem(item, screen, names);
    if (problem) return invalid(`${label}: ${problem}`);
  }
  return {
    ok: true,
    value: { contributes: value.contributes as AppPluginContribution[] },
  };
}
