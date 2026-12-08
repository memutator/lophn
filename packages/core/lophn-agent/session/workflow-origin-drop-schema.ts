import type { SchemaStep } from "../../../protocol/server/mod.ts";

// workflow engine이 없어져 session이 속한 instance·step(`workflow_origin`)을 적는 곳이 없다. 이 열을 읽는 것은 index
// `sessions_workflow_instance` 하나라 먼저 지운다(index가 남으면 DROP COLUMN이 거절된다).
export const WORKFLOW_ORIGIN_DROP_SCHEMA_STEP: SchemaStep = {
  id: "lophn-agent.sessions.workflow-origin.drop",
  sql: `
drop index if exists sessions_workflow_instance;
alter table sessions drop column workflow_origin;`,
};
