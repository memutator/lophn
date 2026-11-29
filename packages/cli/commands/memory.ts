// `lophn memory list`: 한 범위(global, workspace, agent)의 memory 항목을 읽는다. 사람의 명령이다: agent는 자기 memory를 첫 turn의
// Memory 칸에서 이미 보고, `memoryList`의 actors가 사람(`user`)과 machine이라 agent가 부르면 forbidden이다.
// 항목을 더하고 고치는 명령은 없다: 사람은 Agents 탭에서, agent는 `agent.memory`로 쓴다.
import { z } from "zod";
import { err, ok, type Result } from "../../base/mod.ts";
import { idSchema } from "../../protocol/base/ids.ts";
import {
  type MemoryScope,
  memoryList,
} from "../../protocol/lophn-agent/memory.ts";
import { type CommandContext, defineCommand } from "./types.ts";

// 범위는 flag 하나로 정한다. 아무것도 없으면 부른 자리(`LOPHN_WORKSPACE`)이고 Home이면 global이다.
function scopeOf(
  input: { agent?: string; project?: string; app?: string; global?: boolean },
  ctx: CommandContext,
): Result<MemoryScope> {
  const given = [
    input.agent,
    input.project,
    input.app,
    input.global === true ? true : undefined,
  ].filter((one) => one !== undefined);
  if (given.length > 1) {
    return err({
      code: "invalid_input",
      message: "pass only one of --agent, --project, --app and --global",
    });
  }
  if (input.agent !== undefined) {
    return ok({ kind: "agent", agent: input.agent as `agt_${string}` });
  }
  if (input.project !== undefined) {
    return ok({
      kind: "workspace",
      workspace: { kind: "project", id: input.project as `prj_${string}` },
    });
  }
  if (input.app !== undefined) {
    return ok({
      kind: "workspace",
      workspace: { kind: "app", id: input.app as `app_${string}` },
    });
  }
  if (input.global !== true && ctx.workspace != null) {
    return ok({
      kind: "workspace",
      workspace:
        ctx.workspace.kind === "project"
          ? { kind: "project", id: ctx.workspace.id as `prj_${string}` }
          : { kind: "app", id: ctx.workspace.id as `app_${string}` },
    });
  }
  return ok({ kind: "global" });
}

const list = defineCommand({
  name: "memory.list",
  summary: "List the memory notes of one scope",
  description:
    "List the memory notes (id, text, written_at, session) of one scope with their total bytes and the limit. Pass --agent <id> for one agent's memory, --project <id> or --app <id> for a workspace's memory, or --global for the global memory. Without a flag it lists the memory of the current workspace (Home is the global memory).",
  input: z.strictObject({
    agent: idSchema("agt").optional().describe("Agent ID"),
    project: idSchema("prj").optional().describe("Project ID"),
    app: idSchema("app").optional().describe("App ID"),
    global: z.boolean().optional().describe("The global memory (Home's)"),
  }),
  effect: "read",
  routes: [memoryList],
  workspaces: [],
  run: async (input, ctx) => {
    const scope = scopeOf(input, ctx);
    if (!scope.ok) return scope;
    const read = await ctx.core.read(memoryList, { scope: scope.value });
    if (!read.ok) return read;
    const { entries, bytes, limit } = read.value;
    return ok({
      summary: `${entries.length} notes, ${bytes} of ${limit} bytes`,
      content: read.value,
      arrayKeys: ["entries"],
      text: [
        ...entries.map(
          (entry) => `[${entry.id}] ${entry.text.split("\n")[0] ?? ""}`,
        ),
        `${bytes} of ${limit} bytes`,
      ].join("\n"),
    });
  },
});

export const MEMORY_COMMANDS = [list];
