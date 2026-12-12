import type { SchemaStep } from "../../protocol/server/mod.ts";

// coordinator workflow의 run 한 행: 이 session은 어느 정의에서 어떤 입력으로 시작했나. 상태는 두지 않는다(그 session의 상태가 run의 상태다).
// 다른 module의 표(session, project, 정의)는 물리 FK 없이 id만 적는다. 한 번 적으면 바뀌지 않는다.
// 낸 step 목록의 끝에 붙어야 해서 WIRINGS 맨 뒤 wiring의 schemaStepsAfterTeams 끝에 둔다.
export const COORDINATOR_RUNS_SCHEMA_STEP: SchemaStep = {
  id: "coordinator.runs",
  sql: `
CREATE TABLE coordinator_runs (
  session TEXT PRIMARY KEY NOT NULL,
  project TEXT NOT NULL,
  workflow_id TEXT NOT NULL,
  workflow TEXT NOT NULL,
  inputs TEXT NOT NULL CHECK (json_valid(inputs)),
  started_at TEXT NOT NULL
) STRICT;
CREATE INDEX coordinator_runs_project ON coordinator_runs(project, started_at);`,
};

export const COORDINATOR_AGENT_RUNTIMES_SCHEMA_STEP: SchemaStep = {
  id: "coordinator.agent-runtimes",
  sql: `ALTER TABLE coordinator_runs ADD COLUMN agent_runtimes TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(agent_runtimes));`,
};
export const COORDINATOR_START_OPTIONS_STEP: SchemaStep = {
  id: "coordinator.start-options",
  sql: `ALTER TABLE coordinator_runs ADD COLUMN start_options TEXT CHECK (start_options IS NULL OR json_valid(start_options));`,
};
