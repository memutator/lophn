import { z } from "zod";
import { idSchema } from "../../../../protocol/base/ids.ts";
import {
  memoryAdd,
  memoryRemove,
  memoryUpdate,
} from "../../../../protocol/lophn-agent/memory.ts";
import { editMemory } from "../memory/edit.ts";
import { defineTool, type ToolDefinition } from "../spi.ts";

// memory 항목(lophn이면 자기 workspace의 memory, 사람이 만든 agent면 자기 agent memory)을 더하고 고치고 지우는 tool 하나다.
export const createMemoryTools = (): readonly ToolDefinition[] => [
  defineTool({
    name: "agent.memory",
    input: z.strictObject({
      action: z.enum(["add", "update", "remove"]),
      entry: idSchema("mem").optional(),
      text: z.string().optional(),
    }),
    routes: [memoryAdd, memoryUpdate, memoryRemove],
    description:
      "Edit your memory: short notes that are put in your system prompt at the start of each session, each shown as `[mem_…] text` under Memory. action add: text is a new note. action update: the note entry gets text instead. action remove: the note entry is deleted. To tie a note to an app, project or agent, write its id (app_…, prj_…, agt_…) in the text; the id must exist, and Memory shows its current name next to it. The notes of one memory together are limited to 8 KiB; a write over it is rejected with the current size. The change shows from the next session, not in this one.",
    effect: "write",
    handler: (input, ctx) => editMemory(input, ctx),
  }),
];
