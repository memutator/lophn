import type { SchemaStep } from "../../protocol/server/mod.ts";

// workflow engine이 없어져 workflow_start job은 시작할 것이 없다. 그 job과 job run을 지우고(`deleteJob`과 같은 두 표),
// 그 job만 쓰던 칸(job_runs.instance, jobs.approved_modes_json)을 뗀다. 두 칸은 index·CHECK에 걸려 있지 않다.
export const JOBS_DROP_WORKFLOW_START_STEP: SchemaStep = {
  id: "jobs.drop-workflow-start",
  sql: `
    DELETE FROM job_runs WHERE job IN (
      SELECT id FROM jobs WHERE json_extract(action, '$.kind') = 'workflow_start'
    );
    DELETE FROM jobs WHERE json_extract(action, '$.kind') = 'workflow_start';
    ALTER TABLE job_runs DROP COLUMN instance;
    ALTER TABLE jobs DROP COLUMN approved_modes_json;
  `,
};
