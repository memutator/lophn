import { ok, type Result } from "../../../../base/mod.ts";
import {
  memoryAdd,
  memoryRemove,
  memoryUpdate,
} from "../../../../protocol/lophn-agent/memory.ts";
import type { ToolResult } from "../../../../protocol/lophn-agent/mod.ts";
import { commandOf } from "../../run-loop/core-call.ts";
import { fail } from "../file/scope.ts";
import type { ToolContext } from "../tool-context.ts";

export type MemoryInput = {
  action: "add" | "update" | "remove";
  entry?: string | undefined;
  text?: string | undefined;
};

// memory 항목 하나를 더하거나 고치거나 지운다. 어느 memory인지는 부른 session의 agent만이 정한다(core가 정한다): 입력에 자리가
// 없다. 쓰기의 되돌리기 이력은 core가 tool_call로 남긴다.
export async function editMemory(
  input: MemoryInput,
  ctx: ToolContext,
): Promise<Result<ToolResult>> {
  const { action, entry, text } = input;
  if (action === "add" && (entry !== undefined || text === undefined)) {
    return fail("invalid_input", "add takes text and no entry");
  }
  if (action === "update" && (entry === undefined || text === undefined)) {
    return fail("invalid_input", "update takes entry and text");
  }
  if (action === "remove" && (entry === undefined || text !== undefined)) {
    return fail("invalid_input", "remove takes entry and no text");
  }
  const call = ctx.tool_call;
  const done =
    action === "add"
      ? await commandOf(
          ctx.core,
          memoryAdd,
          { text, tool_call: call },
          {},
          call,
        )
      : action === "update"
        ? await commandOf(
            ctx.core,
            memoryUpdate,
            { entry, text, tool_call: call },
            {},
            call,
          )
        : await commandOf(
            ctx.core,
            memoryRemove,
            { entry, tool_call: call },
            {},
            call,
          );
  if (!done.ok) return done;
  const written = done.value;
  const id =
    typeof written.entry === "string" ? written.entry : written.entry.id;
  return ok({
    status: "success",
    summary: `memory entry ${action === "add" ? "added" : action === "update" ? "updated" : "removed"} (${written.bytes} bytes in use)`,
    content: {
      entry: id,
      bytes: written.bytes,
      limit: written.limit,
      note: "The change shows in the system prompt from the next session.",
    },
    complete: true,
    source: null,
    continuation: null,
    pending: [],
  });
}
