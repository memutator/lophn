// coordinator workflow의 run이다. 정의는 지침(workflow.md), 입력 폼(workflow.yaml의 inputs), coordinator agent뿐이고, run은 그 agent의 보통
// session 하나다(root). 조율은 그 session이 팀 기능(spawn, message, session end)으로 한다. lophn이 아는 것은 "이 session은 어느 정의에서
// 어떤 입력으로 시작했나" 한 줄이다. step, task, 재시도는 없다. run의 상태는 그 session의 상태다.
import { z } from "zod";
import { withReadCommon } from "../base/envelope.ts";
import { idSchema } from "../base/ids.ts";
import { defineCommand, defineMemory, defineRead } from "../base/route.ts";
import { atSchema } from "../base/values.ts";
import {
  agentHandleSchema,
  harnessChoiceKeySchema,
  harnessLaunchSchema,
  harnessRuntimeSchema,
} from "../lophn-agent/agent-values.ts";
import { agentIdSchema } from "../lophn-agent/workspaces.ts";
import { workflowInputValuesSchema } from "../workflows/inputs.ts";
import { workflowKeySchema, workflowNameSchema } from "../workflows/values.ts";

export const coordinatorRunSchema = z.object({
  // run의 root session. run의 id이기도 하다.
  session: idSchema("ses"),
  project: idSchema("prj"),
  // 정의의 id(`workflow_definitions`)와 시작할 때의 이름.
  workflow_id: idSchema("wfl"),
  workflow: workflowNameSchema,
  inputs: workflowInputValuesSchema,
  agent_runtimes: z.record(agentIdSchema, harnessChoiceKeySchema).optional(),
  start_options: z
    .object({
      coordinator: agentHandleSchema,
      text: z.string(),
      runtimes: z.record(agentHandleSchema, harnessChoiceKeySchema.nullable()),
    })
    .optional(),
  started_at: atSchema,
});
export type CoordinatorRun = z.infer<typeof coordinatorRunSchema>;

// run마다 별도 workflow desk를 둔다. key 안에 정의 id와 run root session id를 같이 담아,
// desk 문자열만 받는 경로(host queue, harness GUI)에서도 정의 id(`desk.workflow`)와 run 격리를 함께 푼다.
export function workflowRunDeskKey(
  workflowId: string,
  runSession: string,
): string {
  return `${workflowId}:${runSession}`;
}

export function parseWorkflowRunDesk(
  deskKey: string,
): { readonly workflow: string; readonly run: string } | null {
  const sep = deskKey.indexOf(":");
  if (sep <= 0 || deskKey.indexOf(":", sep + 1) !== -1) return null;
  const workflow = deskKey.slice(0, sep);
  const run = deskKey.slice(sep + 1);
  if (!workflow.startsWith("wfl_") || !run.startsWith("ses_")) return null;
  return { workflow, run };
}

const activitySchema = z.object({
  session: idSchema("ses"),
  agent: z.string(),
  title: z.string().nullable(),
  open: z.boolean(),
  harness: harnessRuntimeSchema.nullable(),
  launch: harnessLaunchSchema.nullable(),
  in_tab: z.boolean(),
  last_answer: z.string().nullable(),
  failed: z.boolean(),
});
export type CoordinatorActivity = z.infer<typeof activitySchema>;

const listedCoordinatorRunSchema = coordinatorRunSchema.extend({
  activity: z.array(activitySchema).optional(),
  coding_tab: z
    .object({ harness: harnessRuntimeSchema, open: z.boolean() })
    .optional(),
});
export type ListedCoordinatorRun = z.infer<typeof listedCoordinatorRunSchema>;

// 정의와 입력으로 coordinator의 session을 열고 첫 메시지(지침, 입력 값, 정의 폴더)를 사람 메시지로 넣는다. session은 그 project에 탭으로 열린다.
// 정의가 coordinator workflow가 아니거나 시작할 수 없으면 conflict, 입력이 틀리면 invalid_input이다.
export const coordinatorStart = defineMemory({
  resource: "coordinator_runs",
  method: "start",
  name: "StartCoordinatorRun",
  changes: [],
  input: z.strictObject({
    workflow: workflowKeySchema,
    inputs: workflowInputValuesSchema.optional(),
    agent_runtimes: z
      .record(agentHandleSchema, harnessChoiceKeySchema.nullable())
      .optional(),
    // 사람이 시작하며 덧붙인 말.
    text: z.string().max(20_000).default(""),
  }),
  output: z.object({ run: coordinatorRunSchema }),
  actors: ["user"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
  ],
});

export const coordinatorRecord = defineCommand({
  resource: "coordinator_runs",
  method: "record",
  name: "RecordCoordinatorRun",
  changes: [{ name: "coordinator_runs", id: (input) => input.session }],
  input: coordinatorRunSchema.omit({ started_at: true }).strict(),
  output: z.object({ run: coordinatorRunSchema }),
  actors: ["machine"],
  errors: ["invalid_input", "unauthorized", "forbidden", "conflict"],
});

// 그 project의 run을 최근 것부터. `workflow_id`를 주면 그 정의의 것만이다.
export const coordinatorRuns = defineRead({
  resource: "coordinator_runs",
  method: "list",
  name: "ListCoordinatorRuns",
  input: z.strictObject({
    project: idSchema("prj"),
    workflow_id: idSchema("wfl").optional(),
    session: idSchema("ses").optional(),
  }),
  output: withReadCommon(
    z.object({ runs: z.array(listedCoordinatorRunSchema) }),
  ),
  actors: ["user"],
  errors: ["invalid_input", "unauthorized", "forbidden", "unavailable"],
  reads: ["coordinator_runs", "sessions"],
});

export const ROUTES = [
  coordinatorStart,
  coordinatorRecord,
  coordinatorRuns,
] as const;
