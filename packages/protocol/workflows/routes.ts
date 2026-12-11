import { z } from "zod";
import { cleanUpModeSchema, followUpItemSchema } from "../base/follow-ups.ts";
import { idSchema } from "../base/ids.ts";
import { defineMemory } from "../base/route.ts";
import { harnessLaunchSchema } from "../lophn-agent/agent-values.ts";
import { workflowDeclarationSchema } from "./declaration.ts";
import { workflowInputsSchema } from "./inputs.ts";
import { workflowNameSchema } from "./values.ts";

export const WORKFLOW_DOC_MAX_BYTES = 32 * 1024;

// workflow 정의 하나다: 폴더의 workflow.yaml(coordinator, inputs)과 workflow.md(지침). 시작은 `coordinator_runs/start`다.
export const workflowEntrySchema = z
  .object({
    // ledger가 그 폴더에 준 정의 id. workflow.yaml을 읽지 못한 폴더에는 없다.
    id: idSchema("wfl").optional(),
    key: z.string(), // 그 순간 project 이름으로 만든 보이는 글
    project: idSchema("prj"),
    name: workflowNameSchema,
    coordinator: z.string().nullable(),
    startable: z.boolean(),
    problem: z
      .object({
        reason: z.enum([
          "no_declaration",
          "invalid_yaml",
          "invalid_declaration",
          "invalid_inputs",
          "no_coordinator",
          "no_playbook",
        ]),
        message: z.string(),
      })
      .nullable(),
    inputs: workflowInputsSchema.optional(),
    agents: workflowDeclarationSchema.shape.agents,
    folder: z.string().optional(),
    doc: z.string().optional(),
  })
  .refine((v) => (v.problem !== null) === !v.startable, {
    message: "only unstartable workflows have a problem",
  });
export type WorkflowEntry = z.infer<typeof workflowEntrySchema>;

// 시작 폼의 agent 입력 칸 선택지다.
export const callableAgentOptionSchema = z.object({
  name: z.string().min(1),
  label: z.string().min(1).optional(),
  kind: z.string().min(1).optional(),
  harness_launches: z.array(harnessLaunchSchema).optional(),
  default_harness_choice: z.string().optional(),
});
export type CallableAgentOption = z.infer<typeof callableAgentOptionSchema>;

export const listWorkflowsResponseSchema = z.object({
  workflows: z.array(workflowEntrySchema),
  callable_agents: z.array(callableAgentOptionSchema).optional(),
});
export type ListWorkflowsResponse = z.infer<typeof listWorkflowsResponseSchema>;

const readErrors = [
  "invalid_input",
  "unauthorized",
  "forbidden",
  "not_found",
  "unavailable",
] as const;

export const workflowList = defineMemory({
  resource: "workflows",
  method: "list",
  name: "ListWorkflows",
  // prj id 또는 project 이름. agent가 project workspace에 있으면 생략한다.
  input: z.strictObject({ project: z.string().min(1).optional() }),
  output: listWorkflowsResponseSchema,
  actors: ["user", "agent"],
  errors: [...readErrors],
});

export const workflowRename = defineMemory({
  resource: "workflows",
  method: "rename",
  name: "RenameWorkflow",
  // 폴더 이름만 바뀐다. 가리키는 쪽은 정의 id를 쓴다.
  changes: ["projects"],
  input: z.strictObject({
    project: idSchema("prj").optional(),
    from: workflowNameSchema,
    to: workflowNameSchema,
  }),
  output: z.object({
    project: idSchema("prj"),
    from: workflowNameSchema,
    to: workflowNameSchema,
  }),
  actors: ["user", "agent"],
  errors: [...readErrors, "conflict"],
});

export const workflowSetCoordinator = defineMemory({
  resource: "workflows",
  method: "set_coordinator",
  name: "SetWorkflowCoordinator",
  changes: ["projects"],
  input: z.strictObject({
    project: idSchema("prj"),
    workflow: idSchema("wfl"),
    coordinator: workflowDeclarationSchema.shape.coordinator.unwrap(),
  }),
  output: z.object({ coordinator: z.string() }),
  actors: ["user"],
  errors: [...readErrors, "conflict"],
});

export const workflowDelete = defineMemory({
  resource: "workflows",
  method: "delete",
  name: "DeleteWorkflow",
  changes: ["projects", "coordinator_runs", "follow_ups"],
  input: z.strictObject({
    project: idSchema("prj").optional(),
    name: workflowNameSchema,
    clean_up: cleanUpModeSchema.optional(),
  }),
  output: z.object({
    project: idSchema("prj"),
    name: workflowNameSchema,
    follow_ups: z.array(followUpItemSchema),
    handoff_session: idSchema("ses").nullable(),
  }),
  actors: ["user", "agent"],
  errors: [...readErrors, "conflict"],
});

export const WORKFLOW_EXPORT_MAX_FILES = 200;
export const WORKFLOW_EXPORT_MAX_TOTAL_BYTES = 8 * 1024 * 1024;
// 8 MiB raw bytes를 base64로 싣고 최대 200개 file 경로와 JSON envelope를 담는다.
export const WORKFLOW_IMPORT_BODY_MAX_BYTES =
  Math.ceil(WORKFLOW_EXPORT_MAX_TOTAL_BYTES / 3) * 4 + 256 * 1024;

export const workflowExportFileSchema = z.strictObject({
  path: z.string().min(1).max(512),
  content_base64: z.string(),
});
export type WorkflowExportFile = z.infer<typeof workflowExportFileSchema>;

export const workflowExport = defineMemory({
  resource: "workflows",
  method: "export",
  name: "ExportWorkflow",
  input: z.strictObject({
    project: idSchema("prj"),
    name: workflowNameSchema,
  }),
  output: z.object({
    project: idSchema("prj"),
    name: workflowNameSchema,
    files: z.array(workflowExportFileSchema),
  }),
  actors: ["user"],
  errors: [...readErrors, "forbidden"],
});

export const workflowImport = defineMemory({
  body_max_bytes: WORKFLOW_IMPORT_BODY_MAX_BYTES,
  resource: "workflows",
  method: "import",
  name: "ImportWorkflow",
  changes: ["projects"],
  input: z.strictObject({
    project: idSchema("prj"),
    name: workflowNameSchema,
    files: z
      .array(workflowExportFileSchema)
      .min(1)
      .max(WORKFLOW_EXPORT_MAX_FILES),
    overwrite: z.boolean().optional(),
  }),
  output: z.object({
    project: idSchema("prj"),
    name: workflowNameSchema,
    files_written: z.number().int().nonnegative(),
  }),
  actors: ["user"],
  errors: [...readErrors, "forbidden", "conflict"],
});

export const WORKFLOW_ROUTES = [
  workflowList,
  workflowRename,
  workflowSetCoordinator,
  workflowDelete,
  workflowExport,
  workflowImport,
] as const;
