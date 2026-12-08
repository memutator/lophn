import { WORKFLOW_ROUTES } from "../../protocol/workflows/mod.ts";
import { workflowsSchemaSteps } from "./retired/mod.ts";

type LedgerRegistration = {
  schemaSteps?: readonly { id: string; sql: string }[];
  // handler는 core 조립이 붙인다. 여기 넣어야 agent credential·remote allowlist가 닿는 route 목록에 든다.
  memoryRoutes?: readonly unknown[];
};

export function createLedgerRegistration(
  _environment?: unknown,
): LedgerRegistration {
  return {
    schemaSteps: workflowsSchemaSteps,
    memoryRoutes: [...WORKFLOW_ROUTES],
  };
}
