import { err, ok, type Result } from "../../../base/mod.ts";
import type { DataStep } from "../../storage/migration/mod.ts";
import { dropRetiredTools } from "./retired-tools.ts";

// lophn agent도 coding agent와 같이 `lophn` tool로 묻고(`lophn ask question`) memory를 쓴다(`lophn agent memory`). native `ask`·`agent.memory`는
// 없어졌으므로 저장된 정의의 `tools`에서 이름을 뺀다. 이름이 남으면 정의 검사가 `unknown`으로 거절한다.
export const AGENT_TOOLS_NO_ASK_MEMORY_STEP_ID = "agents.tools-no-ask-memory";

export const agentToolsNoAskMemoryStep: DataStep = {
  id: AGENT_TOOLS_NO_ASK_MEMORY_STEP_ID,
  async run(root): Promise<Result<void>> {
    try {
      await dropRetiredTools(root, ["ask", "agent.memory"]);
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "agent tools could not be cleaned of ask and agent.memory",
      });
    }
  },
};
