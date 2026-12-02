import type { SchemaStep } from "../../../protocol/server/mod.ts";

export const HARNESS_LAUNCH_SCHEMA_STEP: SchemaStep = {
  id: "lophn-agent.sessions.harness-launch",
  sql: "alter table sessions add column harness_launch text check (harness_launch is null or json_valid(harness_launch));",
};
