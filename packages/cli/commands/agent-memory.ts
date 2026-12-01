// `lophn agent memory`: 한 범위(global, workspace, agent)의 memory 항목을 읽고, `add`·`update`·`remove`로 쓴다. lophn agent도
// coding agent도 같은 명령이고 사람은 Agents 탭에서 쓴다. 어느 범위인지는 core가 부른 session의 agent로 정하므로 쓰기에 flag가 없고
// (Home lophn은 global, project·앱 lophn과 내장 coding agent는 session의 workspace, 사람이 만든 agent는 자기 agent),
// 읽는 `agent memory`도 agent가 부르면 그 범위의 목록이다.
import { z } from "zod";
import { err, ok, type Result } from "../../base/mod.ts";
import { idSchema } from "../../protocol/base/ids.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import {
  type MemoryScope,
  memoryAdd,
  memoryList,
  memoryRemove,
  memoryUpdate,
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

export const agentMemory = defineCommand({
  name: "agent.memory",
  summary: "List the memory notes of one scope",
  description:
    "List the memory notes (id, text, written_at, session) of one scope with their total bytes and the limit. Pass --agent <id> for one agent's memory, --project <id> or --app <id> for a workspace's memory, or --global for the global memory. Without a flag it lists the memory of the current workspace (Home is the global memory). An agent run by lophn gets the memory it writes to (its workspace's, or the memory of the agent it runs as) whatever the flags say.",
  input: z.strictObject({
    agent: idSchema("agt").optional().describe("Agent ID"),
    project: idSchema("prj").optional().describe("Project ID"),
    app: idSchema("app").optional().describe("App ID"),
    global: z.boolean().optional().describe("The global memory (Home's)"),
  }),
  effect: "read",
  routes: [memoryList],
  workspaces: WORKSPACE_KINDS,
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

const written = (what: string, value: { bytes: number; limit: number }) =>
  `memory note ${what} (${value.bytes} of ${value.limit} bytes in use)`;

const noteText = z.string().min(1).describe("The note text");

// lophn agent의 쓰기는 그 tool call(`ctx.caller`)로 되돌리기 기록이 남고, harness의 쓰기는 자격의 turn만으로 쓴다.
const traced = (ctx: CommandContext) =>
  ctx.caller === undefined ? {} : { tool_call: ctx.caller.tool_call };

const add = defineCommand({
  name: "agent.memory.add",
  summary: "Add a memory note",
  description:
    "Add one note to the memory that lophn keeps for you: the notes of the workspace you work in (or of the agent you run as) that every later session of it reads first. Write what a later session needs and cannot read from the files: what the person prefers, a decision and why, a term. Keep it short; the total is limited (see the bytes in the result). Notes show in the system prompt from the next session. Prints the new note's id; use `lophn agent memory` to see the notes.",
  input: z.strictObject({ text: noteText }),
  positional: ["text"],
  effect: "write",
  routes: [memoryAdd],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const done = await ctx.core.command(
      memoryAdd,
      { text: input.text, ...traced(ctx) },
      { key: ctx.key },
    );
    if (!done.ok) return done;
    return ok({
      summary: written("added", done.value),
      content: {
        entry: done.value.entry.id,
        bytes: done.value.bytes,
        limit: done.value.limit,
      },
    });
  },
});

const update = defineCommand({
  name: "agent.memory.update",
  summary: "Replace the text of a memory note",
  description:
    "Replace the whole text of one of your memory notes. Pass the note id from `lophn agent memory` and the new text.",
  input: z.strictObject({ entry: idSchema("mem"), text: noteText }),
  positional: ["entry", "text"],
  effect: "write",
  routes: [memoryUpdate],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const done = await ctx.core.command(
      memoryUpdate,
      { entry: input.entry, text: input.text, ...traced(ctx) },
      { key: ctx.key },
    );
    if (!done.ok) return done;
    return ok({
      summary: written("updated", done.value),
      content: {
        entry: done.value.entry.id,
        bytes: done.value.bytes,
        limit: done.value.limit,
      },
    });
  },
});

const remove = defineCommand({
  name: "agent.memory.remove",
  summary: "Remove a memory note",
  description:
    "Remove one of your memory notes. Pass the note id from `lophn agent memory`.",
  input: z.strictObject({ entry: idSchema("mem") }),
  positional: ["entry"],
  effect: "write",
  routes: [memoryRemove],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const done = await ctx.core.command(
      memoryRemove,
      { entry: input.entry, ...traced(ctx) },
      { key: ctx.key },
    );
    if (!done.ok) return done;
    return ok({
      summary: written("removed", done.value),
      content: {
        entry: done.value.entry,
        bytes: done.value.bytes,
        limit: done.value.limit,
      },
    });
  },
});

export const AGENT_MEMORY_WRITE_COMMANDS = [add, update, remove];

// 정의 `memory_write`가 false인 agent의 `lophn` tool은 이 명령들을 싣지 않는다.
export const MEMORY_WRITE_COMMAND_NAMES: readonly string[] =
  AGENT_MEMORY_WRITE_COMMANDS.map((command) => command.name);
