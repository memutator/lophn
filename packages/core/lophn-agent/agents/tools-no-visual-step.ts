import { err, ok, type Result } from "../../../base/mod.ts";
import type { DataStep } from "../../storage/migration/mod.ts";
import { dropRetiredTools } from "./retired-tools.ts";

export const AGENT_TOOLS_NO_VISUAL_STEP_ID = "agents.tools-no-visual";

export const agentToolsNoVisualStep: DataStep = {
  id: AGENT_TOOLS_NO_VISUAL_STEP_ID,
  async run(root): Promise<Result<void>> {
    try {
      await dropRetiredTools(root, ["visual.show"]);
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "agent tools could not be cleaned of the retired visual tool",
      });
    }
  },
};
