import { sortBy } from "./json.ts";
import { SCREEN_FOLDER, screenPath } from "./scope.ts";
import { objectSchema } from "./tools.ts";
import {
  type AppDeclaration,
  type AppScreenDeclaration,
  type ComponentDeclaration,
  exactKeys,
  invalid,
  isObject,
  type PhoneScreenDeclaration,
  singleLine,
  type ValidationResult,
} from "./types.ts";

const COMPONENT_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

export function validateSurfaces(
  value: Record<string, unknown>,
): ValidationResult<
  Pick<AppDeclaration, "screen" | "phone_screens" | "components">
> {
  const folders = new Set<string>();
  function addPath(path: unknown, label: string): ValidationResult<string> {
    const bad = screenPath(path);
    if (bad) return invalid(`${label}: ${bad}`);
    const [, root, dir, entry, extra] = (path as string).split("/");
    if (
      root !== "screens" ||
      dir === undefined ||
      dir.length > 64 ||
      !SCREEN_FOLDER.test(dir) ||
      entry !== "index.html" ||
      extra !== undefined
    ) {
      return invalid(
        `${label} must be /screens/<dir>/index.html with a lowercase screen folder`,
      );
    }
    if (folders.has(dir))
      return invalid(`${label}: screen folder ${dir} is already declared`);
    folders.add(dir);
    return { ok: true, value: path as string };
  }

  let screen: AppScreenDeclaration | undefined;
  if (value.screen !== undefined) {
    if (!isObject(value.screen)) return invalid("screen must be an object");
    const bad = exactKeys(value.screen, ["path", "params"], ["path"]);
    if (bad) return invalid(`screen ${bad}`);
    const path = addPath(value.screen.path, "screen.path");
    if (!path.ok) return path;
    screen = { path: path.value };
    if (Object.hasOwn(value.screen, "params")) {
      const params = objectSchema(value.screen.params, "screen.params");
      if (!params.ok) return params;
      screen.params = params.value;
    }
  }

  const phoneScreens: PhoneScreenDeclaration[] = [];
  if (value.phone_screens !== undefined) {
    if (!Array.isArray(value.phone_screens))
      return invalid("phone_screens must be an array");
    for (const item of value.phone_screens) {
      if (!isObject(item))
        return invalid("phone_screens entry must be an object");
      const bad = exactKeys(
        item,
        ["key", "label", "path", "params"],
        ["key", "label", "path"],
      );
      if (bad) return invalid(`phone_screens entry ${bad}`);
      if (typeof item.key !== "string") {
        return invalid("phone_screens key must be a screen folder name");
      }
      const label = `phone_screens.${item.key}`;
      if (!singleLine(item.label))
        return invalid(`${label}.label must be one line`);
      if (item.path !== `/screens/${item.key}/index.html`) {
        return invalid(`${label}.path must be /screens/${item.key}/index.html`);
      }
      const path = addPath(item.path, `${label}.path`);
      if (!path.ok) return path;
      const phone: PhoneScreenDeclaration = {
        key: item.key,
        label: item.label,
        path: path.value,
      };
      if (Object.hasOwn(item, "params")) {
        const params = objectSchema(item.params, `${label}.params`);
        if (!params.ok) return params;
        phone.params = params.value;
      }
      phoneScreens.push(phone);
    }
  }

  const components: ComponentDeclaration[] = [];
  if (value.components !== undefined) {
    if (!Array.isArray(value.components) || value.components.length > 32) {
      return invalid("components must be an array of at most 32 entries");
    }
    const names = new Set<string>();
    for (const item of value.components) {
      if (!isObject(item)) return invalid("components entry must be an object");
      const bad = exactKeys(
        item,
        ["name", "description", "path", "props"],
        ["name", "description", "path"],
      );
      if (bad) return invalid(`components entry ${bad}`);
      if (typeof item.name !== "string" || !COMPONENT_NAME.test(item.name)) {
        return invalid(
          "component name must start with a letter and have at most 64 letters, digits, _ or -",
        );
      }
      const label = `components.${item.name}`;
      if (names.has(item.name))
        return invalid(`duplicate component name ${item.name}`);
      names.add(item.name);
      if (!singleLine(item.description))
        return invalid(`${label}.description must be one line`);
      const path = addPath(item.path, `${label}.path`);
      if (!path.ok) return path;
      const component: ComponentDeclaration = {
        name: item.name,
        description: item.description,
        path: path.value,
      };
      if (Object.hasOwn(item, "props")) {
        const props = objectSchema(item.props, `${label}.props`);
        if (!props.ok) return props;
        component.props = props.value;
      }
      components.push(component);
    }
  }

  return {
    ok: true,
    value: {
      ...(screen ? { screen } : {}),
      ...(phoneScreens.length
        ? { phone_screens: sortBy(phoneScreens, ({ key }) => key) }
        : {}),
      ...(components.length
        ? { components: sortBy(components, ({ name }) => name) }
        : {}),
    },
  };
}
