import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { parse, stringify } from "yaml";
import { err, ok, type Result } from "../../../base/mod.ts";
import type { DataStep } from "../../storage/migration/mod.ts";
export const AGENT_TOOLS_NO_VISUAL_STEP_ID = "agents.tools-no-visual";

const FENCE = "---";
const YAML_OPTIONS = { schema: "core" } as const;
const STRINGIFY_OPTIONS = {
  schema: "core",
  lineWidth: 0,
  aliasDuplicateObjects: false,
} as const;
export const agentToolsNoVisualStep: DataStep = {
  id: AGENT_TOOLS_NO_VISUAL_STEP_ID,
  async run(root): Promise<Result<void>> {
    try {
      const files = await readdir(`${root}/agents`).catch(() => []);
      for (const file of files) {
        if (!/^agt_.+\.md$/.test(file)) continue;
        const path = `${root}/agents/${file}`;
        const lines = (await readFile(path, "utf8")).split("\n");
        const close = lines.findIndex(
          (line, i) => i > 0 && line.replace(/\r$/, "") === FENCE,
        );
        if (lines[0]?.replace(/\r$/, "") !== FENCE || close === -1) continue;
        let fields: unknown;
        try {
          fields = parse(
            lines
              .slice(1, close)
              .map((line) => line.replace(/\r$/, ""))
              .join("\n"),
            YAML_OPTIONS,
          );
        } catch {
          continue;
        }
        if (
          fields === null ||
          typeof fields !== "object" ||
          Array.isArray(fields)
        ) {
          continue;
        }
        const found = fields as Record<string, unknown>;
        if (!Array.isArray(found.tools) || !found.tools.includes("visual.show"))
          continue;
        const tools = found.tools.filter((name) => name !== "visual.show");
        const { tools: _old, ...rest } = found;
        const moved = tools.length === 0 ? rest : { ...found, tools };
        await writeFile(
          `${path}.tmp`,
          `${FENCE}\n${stringify(moved, STRINGIFY_OPTIONS)}${FENCE}\n${lines.slice(close + 1).join("\n")}`,
          "utf8",
        );
        await rename(`${path}.tmp`, path);
      }
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "agent tools could not be cleaned of the retired visual tool",
      });
    }
  },
};
