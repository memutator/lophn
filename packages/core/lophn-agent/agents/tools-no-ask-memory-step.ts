import { err, ok, type Result } from "../../../base/mod.ts";
import type { DataStep } from "../../storage/migration/mod.ts";
import { rewriteDefinitions } from "./retired-tools.ts";

// lophn agent도 coding agent와 같이 `lophn` tool로 묻고(`lophn ask question`) memory를 쓴다(`lophn agent memory`). native `ask`·`agent.memory`는
// 없어졌으므로 저장된 정의의 `tools`에서 이름을 뺀다. 이름이 남으면 정의 검사가 `unknown`으로 거절한다.
// custom은 `agent.memory`를 골라야 memory를 썼으므로 그것을 고르지 않은 custom 정의는 `memory_write: false`를 받는다(`lophn` tool은 custom이
// 늘 받아서 칸이 없으면 쓰게 된다). 고른 정의는 `memory_write: true`를 받는다: 이름을 뺀 뒤 다시 돌아도 고른 적 없는 정의로 읽지 않게 하는 표시다.
// 칸을 이미 가진 정의는 칸을 건드리지 않는다.
export const AGENT_TOOLS_NO_ASK_MEMORY_STEP_ID = "agents.tools-no-ask-memory";

const RETIRED = ["ask", "agent.memory"];

export const agentToolsNoAskMemoryStep: DataStep = {
  id: AGENT_TOOLS_NO_ASK_MEMORY_STEP_ID,
  async run(root): Promise<Result<void>> {
    try {
      await rewriteDefinitions(root, (found) => {
        const tools = Array.isArray(found.tools) ? found.tools : [];
        const mark =
          found.runtime === "custom" && found.memory_write === undefined
            ? tools.includes("agent.memory")
            : undefined;
        const kept = tools.filter((name) => !RETIRED.includes(name));
        if (mark === undefined && kept.length === tools.length) return null;
        const { tools: _old, ...rest } = found;
        return {
          ...(kept.length === 0 ? rest : { ...found, tools: kept }),
          ...(mark === undefined ? {} : { memory_write: mark }),
        };
      });
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "agent tools could not be cleaned of ask and agent.memory",
      });
    }
  },
};
