import type { SchemaStep } from "../../../protocol/server/mod.ts";

export const WORKFLOW_ID_SCHEMA_STEP: SchemaStep = {
  id: "workflows.instances-workflow-id",
  sql: `ALTER TABLE workflow_instances ADD COLUMN workflow_id TEXT;
CREATE INDEX workflow_instances_workflow_id ON workflow_instances(workflow_id, id);`,
};
