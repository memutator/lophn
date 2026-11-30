import { z } from "zod";
import { idSchema } from "../../../../protocol/base/mod.ts";
import { readMachineId } from "../../../machine/mod.ts";
import {
  chmod,
  readdir,
  readFile,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import { err, errorCode, ok } from "../../../../base/mod.ts";
import { appPanelBindingId } from "../../../../protocol/shell/keybindings.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import type { WiringFactory } from "./context.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Match the saved layout at the old versions before changing it. The current readers no longer accept surface.
const machine = idSchema("mch").optional();
const legacyPanel = z.strictObject({
  kind: z.literal("app_panel"),
  app: idSchema("app"),
  key: z.string().min(1).max(4096),
  title: z.string().min(1).max(200).optional(),
  surface: z.string().min(1).max(128),
  machine,
  owner: idSchema("ses").optional(),
  handed_tab: idSchema("tab").optional(),
});
const bounds = z.strictObject({
  x: z.number().int().min(-32768).max(32768),
  y: z.number().int().min(-32768).max(32768),
  width: z.number().int().min(1).max(32768),
  height: z.number().int().min(1).max(32768),
});
const floatedPanel = z.strictObject({
  tab: legacyPanel,
  rect: bounds,
  minimized: z.boolean(),
  pinned: z.literal(true).optional(),
});
const detachedPanel = z.strictObject({ tab: legacyPanel, bounds });
const globalPanel = floatedPanel.extend({
  workspace: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("home"), machine }),
    z.strictObject({
      kind: z.literal("project"),
      id: idSchema("prj"),
      machine,
    }),
    z.strictObject({ kind: z.literal("app"), id: idSchema("app"), machine }),
  ]),
});

function migrateTab(tab: unknown): boolean {
  if (!isRecord(tab) || !legacyPanel.safeParse(tab).success) return false;
  delete tab.surface;
  return true;
}

function migrateQuick(quick: unknown): boolean {
  if (!isRecord(quick)) return false;
  let changed = false;
  if (Array.isArray(quick.apps)) {
    const seen = new Set<string>();
    quick.apps = quick.apps.flatMap((pin: unknown) => {
      if (
        !isRecord(pin) ||
        typeof pin.app !== "string" ||
        pin.app.length === 0 ||
        (Object.hasOwn(pin, "surface") &&
          (typeof pin.surface !== "string" ||
            pin.surface.length === 0 ||
            pin.surface.length > 128))
      )
        return [pin];
      if (seen.has(pin.app)) {
        changed = true;
        return [];
      }
      seen.add(pin.app);
      if (!Object.hasOwn(pin, "surface")) return [pin];
      changed = true;
      return [{ app: pin.app }];
    });
  }
  for (const field of ["order", "hidden"] as const) {
    if (!Array.isArray(quick[field])) continue;
    const seen = new Set<string>();
    quick[field] = quick[field].flatMap((id: unknown) => {
      if (typeof id !== "string") return [id];
      const match = /^pin:([^:]+)(?::.+)?$/.exec(id);
      if (match === null) return [id];
      const next = `pin:${match[1]}`;
      if (seen.has(next)) {
        changed = true;
        return [];
      }
      seen.add(next);
      if (next !== id) changed = true;
      return [next];
    });
  }
  return changed;
}

function migrateLayout(layout: Record<string, unknown>): boolean {
  const version = layout.schema_version;
  if ((version !== 13 && version !== 14) || !isRecord(layout.desks))
    return false;
  let changed = migrateQuick(layout.quick);
  for (const desk of Object.values(layout.desks)) {
    if (!isRecord(desk)) continue;
    for (const tab of Array.isArray(desk.tabs) ? desk.tabs : []) {
      if (migrateTab(tab)) changed = true;
    }
    for (const [field, schema] of [
      ["floats", floatedPanel],
      ["detached", detachedPanel],
    ] as const) {
      for (const entry of Array.isArray(desk[field]) ? desk[field] : []) {
        if (
          isRecord(entry) &&
          schema.safeParse(entry).success &&
          migrateTab(entry.tab)
        )
          changed = true;
      }
    }
  }
  if (version === 13) return changed;
  layout.schema_version = 15;
  return true;
}

function migrateGlobal(
  layout: Record<string, unknown>,
  self: string | null,
): boolean {
  if (layout.schema_version !== 4 || !Array.isArray(layout.floats))
    return false;
  const seen = new Set<string>();
  layout.floats = layout.floats.flatMap((entry: unknown) => {
    const parsed = globalPanel.safeParse(entry);
    if (!parsed.success) return [entry];
    const { tab, workspace } = parsed.data;
    const effective = tab.machine ?? workspace.machine ?? null;
    const key =
      effective === null || effective === self
        ? `global:${tab.app}`
        : `global:${effective}:${tab.app}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const { surface: _surface, ...rest } = tab;
    return [{ ...parsed.data, tab: { ...rest, key } }];
  });
  layout.schema_version = 5;
  return true;
}

function migrateMap(
  source: unknown,
  keyOf: (key: string) => string,
): Record<string, unknown> | undefined {
  if (!isRecord(source)) return undefined;
  const entries = Object.keys(source)
    .sort()
    .map((key) => [keyOf(key), key] as const);
  if (entries.every(([next, key]) => next === key)) return undefined;
  const used = new Set<string>();
  return Object.fromEntries(
    entries.flatMap(([next, key]) => {
      if (used.has(next)) return [];
      used.add(next);
      return [[next, source[key]]];
    }),
  );
}

function migrateSettings(settings: Record<string, unknown>): boolean {
  let changed = migrateQuick(settings["shell.quick_launch"]);
  const launch = migrateMap(
    settings["shell.app_launch"],
    (key) => /^([^:\s]{1,64}):.+$/.exec(key)?.[1] ?? key,
  );
  if (launch !== undefined) {
    settings["shell.app_launch"] = launch;
    changed = true;
  }
  const bindings = settings["shell.keybindings"];
  if (!isRecord(bindings)) return changed;
  for (const platform of ["mac", "other"] as const) {
    const next = migrateMap(bindings[platform], (key) => {
      const legacy = /^app\.panel:([^:\s]{1,64}):[^:\s]{1,80}$/.exec(key);
      return legacy === null ? key : appPanelBindingId(legacy[1]!);
    });
    if (next === undefined) continue;
    bindings[platform] = next;
    changed = true;
  }
  return changed;
}

async function rewrite(
  path: string,
  convert: (value: Record<string, unknown>) => boolean,
): Promise<void> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (thrown) {
    if (errorCode(thrown) === "ENOENT") return;
    throw thrown;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return;
  }
  if (!isRecord(value) || !convert(value)) return;
  const mode = (await stat(path)).mode & 0o777;
  const temporary = `${path}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode });
  await chmod(temporary, mode);
  await rename(temporary, path);
}

export const appPanelOneScreenStep: DataStep = {
  id: "shell.app-panel-one-screen",
  async run(root) {
    try {
      const folder = `${root}/shell/workspaces`;
      const names = await readdir(folder, { withFileTypes: true }).catch(
        (thrown: unknown) => {
          if (errorCode(thrown) === "ENOENT") return [];
          throw thrown;
        },
      );
      for (const name of names) {
        if (name.isFile() && name.name.endsWith(".json")) {
          await rewrite(`${folder}/${name.name}`, migrateLayout);
        }
      }
      const self = await readMachineId(root);
      await rewrite(`${root}/shell/global-floats.json`, (layout) =>
        migrateGlobal(layout, self.ok ? self.value : null),
      );
      await rewrite(`${root}/settings.json`, migrateSettings);
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "could not migrate saved app panels",
      });
    }
  },
};

export const appScreenStepsWiring: WiringFactory = () => ({
  name: "app-screen-steps",
  dataSteps: [appPanelOneScreenStep],
});
