import { z } from "zod";
import { withReadCommon } from "../base/envelope.ts";
import { idSchema } from "../base/ids.ts";
import { defineCommand, defineRead } from "../base/route.ts";
import { atSchema } from "../base/values.ts";
import { objectRefSchema } from "../objects/kinds.ts";

// agent memory는 항목(note) 여럿이다. 항목 하나는 글 하나이고 범위 셋 중 하나에 속한다: global(Home lophn이 쓴다), workspace(그
// workspace의 lophn이 쓰고 그 workspace의 모든 agent가 받는다), agent(사람이 만든 agent가 쓰고 그 agent만 받는다). 어느 범위인지는
// agent의 쓰기에서 부른 session의 agent가 정하므로 입력에 자리가 없다. 사람(Memory 화면)만 범위를 준다.
export const memoryScopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("global") }),
  z.strictObject({
    kind: z.literal("workspace"),
    workspace: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("project"), id: idSchema("prj") }),
      z.strictObject({ kind: z.literal("app"), id: idSchema("app") }),
    ]),
  }),
  z.strictObject({ kind: z.literal("agent"), agent: idSchema("agt") }),
]);
export type MemoryScope = z.infer<typeof memoryScopeSchema>;

// 글 안의 id(app_…, prj_…, agt_…)에서 뽑은, 이 항목이 가리키는 object다.
export const MEMORY_REF_KINDS = ["app", "project", "agent"] as const;
export const memoryRefSchema = objectRefSchema.refine((ref) =>
  (MEMORY_REF_KINDS as readonly string[]).includes(ref.kind),
);

export const memoryEntrySchema = z.object({
  id: idSchema("mem"),
  scope: memoryScopeSchema,
  text: z.string().min(1),
  written_at: atSchema,
  // 쓴 session. 사람이 쓰거나 옛 file에서 옮긴 항목은 null이다.
  session: idSchema("ses").nullable(),
  refs: z.array(memoryRefSchema),
});
export type MemoryEntry = z.infer<typeof memoryEntrySchema>;

const writeOutput = z.object({
  entry: memoryEntrySchema,
  // 쓴 뒤 그 범위의 글 byte 합과 한도.
  bytes: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
});

export const memoryList = defineRead({
  resource: "memory",
  method: "list",
  name: "ListMemory",
  input: z.strictObject({ scope: memoryScopeSchema }),
  output: withReadCommon(
    z.object({
      entries: z.array(memoryEntrySchema),
      bytes: z.number().int().nonnegative(),
      limit: z.number().int().positive(),
    }),
  ),
  reads: ["memory_entries"],
  // agent는 자기 범위(부른 session의 agent가 정한다)를 읽는다: 입력의 scope는 무시된다.
  actors: ["user", "machine", "agent"],
  errors: ["invalid_input", "forbidden", "unavailable", "internal"],
});

// `tool_call`은 lophn agent만 준다(rewind 이력의 근거). harness는 주지 않고 자격이 묶인 turn으로 쓴다(되돌릴 이력이 없다).
// `scope`는 사람만 준다.
export const memoryAdd = defineCommand({
  resource: "memory",
  method: "add",
  name: "AddMemory",
  changes: ["memory_entries"],
  input: z.strictObject({
    scope: memoryScopeSchema.optional(),
    text: z.string().min(1),
    tool_call: idSchema("tcl").optional(),
  }),
  output: writeOutput,
  actors: ["user", "agent"],
  errors: ["invalid_input", "forbidden", "not_found"],
});

export const memoryUpdate = defineCommand({
  resource: "memory",
  method: "update",
  name: "UpdateMemory",
  changes: ["memory_entries"],
  input: z.strictObject({
    entry: idSchema("mem"),
    text: z.string().min(1),
    tool_call: idSchema("tcl").optional(),
  }),
  output: writeOutput,
  actors: ["user", "agent"],
  errors: ["invalid_input", "forbidden", "not_found"],
});

export const memoryRemove = defineCommand({
  resource: "memory",
  method: "remove",
  name: "RemoveMemory",
  changes: ["memory_entries"],
  input: z.strictObject({
    entry: idSchema("mem"),
    tool_call: idSchema("tcl").optional(),
  }),
  output: z.object({
    // 지운 항목의 id.
    entry: idSchema("mem"),
    bytes: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
  }),
  actors: ["user", "agent"],
  errors: ["invalid_input", "forbidden", "not_found"],
});

export const MEMORY_ROUTES = [
  memoryList,
  memoryAdd,
  memoryUpdate,
  memoryRemove,
] as const;
