import { chmod, readFile, rename, stat, writeFile } from "node:fs/promises";
import { err, errorCode, ok } from "../../../../base/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import type { WiringFactory } from "./context.ts";

const KEYS = ["shell.sidebar_panels_off", "shell.tray_off", "shell.tray_order"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const appPlacesContributionStep: DataStep = {
  id: "shell.app-places-contribution",
  async run(root) {
    const path = `${root}/settings.json`;
    try {
      let text: string;
      try {
        text = await readFile(path, "utf8");
      } catch (error) {
        if (errorCode(error) === "ENOENT") return ok(undefined);
        throw error;
      }
      let settings: unknown;
      try {
        settings = JSON.parse(text);
      } catch {
        return ok(undefined);
      }
      if (!isRecord(settings)) return ok(undefined);
      let changed = false;
      for (const key of KEYS) {
        const items = settings[key];
        if (!Array.isArray(items)) continue;
        settings[key] = items.map((item: unknown) => {
          if (
            !isRecord(item) ||
            typeof item.app !== "string" ||
            typeof item.screen !== "string" ||
            Object.hasOwn(item, "contribution")
          ) {
            return item;
          }
          const { screen, ...rest } = item;
          changed = true;
          return { ...rest, contribution: screen };
        });
      }
      if (!changed) return ok(undefined);
      const mode = (await stat(path)).mode & 0o777;
      const temp = `${path}.tmp`;
      await writeFile(temp, `${JSON.stringify(settings, null, 2)}\n`, { mode });
      await chmod(temp, mode);
      await rename(temp, path);
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "Could not migrate app contribution settings",
      });
    }
  },
};

export const appPluginStepsWiring: WiringFactory = () => ({
  name: "app-plugin-steps",
  dataSteps: [appPlacesContributionStep],
});
