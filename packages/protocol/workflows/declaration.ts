import { z } from "zod";
import { agentHandleSchema } from "../lophn-agent/agent-values.ts";
import { workflowInputsSchema } from "./inputs.ts";

// workflow.yaml에서 lophn이 읽는 칸이다. 모르는 칸은 틀렸다고 하지 않고 읽지도 않는다.
// `coordinator`는 지침(workflow.md)과 입력을 받아 조율할 agent의 handle이다.
export const workflowDeclarationSchema = z.looseObject({
  coordinator: z.string().min(1).optional(),
  agents: z.array(agentHandleSchema).optional(),
  inputs: workflowInputsSchema.optional(),
});
export type WorkflowDeclaration = z.infer<typeof workflowDeclarationSchema>;
