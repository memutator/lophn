import { chmod, readFile, rename, stat, writeFile } from "node:fs/promises";
import { err, errorCode, ok } from "../../../../base/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import type { WiringFactory } from "./context.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const keybindingsNoExtStep: DataStep = {
  id: "shell.keybindings-no-ext",
  async run(root) {
    const path = `${root}/settings.json`;
    try {
      let text: string;
      try {
        text = await readFile(path, "utf8");
      } catch (thrown) {
        if (errorCode(thrown) === "ENOENT") return ok(undefined);
        throw thrown;
      }
      let settings: unknown;
      try {
        settings = JSON.parse(text);
      } catch {
        return ok(undefined);
      }
      if (!isRecord(settings)) return ok(undefined);
      const bindings = settings["shell.keybindings"];
      if (!isRecord(bindings)) return ok(undefined);

      let changed = false;
      for (const platform of ["mac", "other"]) {
        const overrides = bindings[platform];
        if (!isRecord(overrides)) continue;
        for (const id of Object.keys(overrides)) {
          if (!id.startsWith("ext.")) continue;
          if (
            id === "ext.harness-gui.rewind" &&
            !Object.hasOwn(overrides, "agent.rewind")
          ) {
            overrides["agent.rewind"] = overrides[id];
          }
          delete overrides[id];
          changed = true;
        }
      }
      if (!changed) return ok(undefined);

      const mode = (await stat(path)).mode & 0o777;
      const temporary = `${path}.tmp`;
      await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`, {
        mode,
      });
      await chmod(temporary, mode);
      await rename(temporary, path);
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "settings.json keybindings could not be migrated",
      });
    }
  },
};

export const keybindingsExtStepWiring: WiringFactory = () => ({
  name: "keybindings-ext-step",
  dataSteps: [keybindingsNoExtStep],
});
