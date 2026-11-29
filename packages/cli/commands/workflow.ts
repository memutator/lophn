// `lophn workflow list|get|report|add|cancel|edit|check|rename|delete|start|retry|resume|stop`: workflow를 읽고, task를 끝내고 더하고 취소하고, 고치고, 이름 바꾸고, 지우고, 시작하고, 재시도하고, 이어 가고, 멈춘다.
// lophn agent와 사람(binary)이 같은 명령을 쓰고, 부른 쪽은 core가 credential로 안다. start·retry·resume·stop은 route가 user 전용이라
// workspace 종류를 비워 binary만 부른다: agent의 시작은 job의 workflow_start가 맡고, 재시도·이어 가기·멈춤은 사람이 정한다.
import { z } from "zod";
import { ok } from "../../base/mod.ts";
import { cleanUpModeSchema } from "../../protocol/base/follow-ups.ts";
import { idSchema } from "../../protocol/base/ids.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import {
  addTaskSchema,
  type HandResult,
  participantKeySchema,
  participantSchema,
  sessionChoiceSchema,
  sessionOpenModeSchema,
  stepJoinModeSchema,
  stepNameSchema,
  stepNextSchema,
  type TaskOutcome,
  taskKeySchema,
  workflowCheck,
  workflowDataSchema,
  workflowDelete,
  workflowEdit,
  workflowEditInputSchema,
  workflowInputValuesSchema,
  workflowInstanceRead,
  workflowKeySchema,
  workflowList,
  workflowNameSchema,
  workflowOverrideCode,
  workflowRefsSchema,
  workflowRename,
  workflowReport,
  workflowResume,
  workflowRetry,
  workflowRun,
  workflowRunOverrideSchema,
  workflowSave,
  workflowStart,
  workflowStop,
  workflowTextSchema,
  workflowTitleSchema,
} from "../../protocol/workflows/mod.ts";
import { defineCommand } from "./types.ts";

const instance = idSchema("wfi");

const TEXT_NOTE =
  "text: at most 8 KiB UTF-8; put longer content in a file and pass its path.";
const STATE_NOTE =
  "A run ends by itself when no task is waiting, running or blocked. Adding a task to an ended run runs it again; a stopped run takes no changes (a late report is recorded and adds nothing).";

function handedText(handed: HandResult | null): string {
  if (handed === null) return "none";
  if (handed.outcome === "not_handed") {
    return `not handed ${handed.task}: ${handed.reason}`;
  }
  return `started ${handed.task} -> ${handed.receiver ?? "another computer"}${
    handed.human_turn ? " (human turn)" : ""
  }`;
}

// 대상마다 한 일을 한 줄로: 시작했는지, 무엇을 기다리는지.
function outcomeText(item: TaskOutcome): string {
  const waits =
    "waiting_for" in item && item.waiting_for.length > 0
      ? item.waiting_for.map((w) => `${w.task} (${w.state})`).join(", ")
      : "nothing";
  switch (item.outcome) {
    case "handed":
    case "not_handed":
      return handedText(item);
    case "waiting":
      return `${item.task} waits for ${waits}`;
    case "attached":
      return `joined ${item.task}, which waits for ${waits}`;
    case "cancelled":
      return `cancelled ${item.task}`;
  }
}

function tasksSummary(
  verb: string,
  value: {
    line: string | null;
    tasks: TaskOutcome[];
    instance_state: string | null;
  },
): { summary: string; text: string } {
  // 다른 컴퓨터에서 받은 step의 report는 그 컴퓨터로 간다. 이 컴퓨터에는 줄이 없다.
  if (value.line === null) {
    return {
      summary: `${verb} to the computer that started the workflow`,
      text: "sent to the computer that started the workflow",
    };
  }
  const lines = value.tasks.map(outcomeText);
  const state = `run ${value.instance_state ?? "running"}`;
  return {
    summary: [verb, ...lines, state].join("; "),
    text: [`line: ${value.line}`, ...lines, state].join("\n"),
  };
}

// `a,b` 꼴의 목록.
function listOf(raw: string | undefined): string[] | undefined {
  if (raw === undefined) return undefined;
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.length === 0 ? undefined : parts;
}

const invalid = (message: string) => ({
  ok: false as const,
  error: { code: "invalid_input" as const, message },
});

const list = defineCommand({
  name: "workflow.list",
  summary: "List the workflows of a project",
  description:
    "List the workflows of a project: key, state, steps and, for a broken declaration, the `problem`. Give the project by name or id; in a project workspace you may omit it.",
  input: z.strictObject({ project: z.string().min(1).optional() }),
  effect: "read",
  routes: [workflowList],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const read = await ctx.core.read(workflowList, input);
    if (!read.ok) return read;
    const { workflows, callable_agents } = read.value;
    return ok({
      summary: `${workflows.length} workflows`,
      content: {
        workflows,
        ...(callable_agents !== undefined ? { callable_agents } : {}),
      },
      arrayKeys: ["workflows"],
    });
  },
});

const get = defineCommand({
  name: "workflow.get",
  summary: "Read a workflow instance and its lines",
  description:
    "Read a workflow instance: its state, step definitions, tasks (each occurrence of work in the order it was added: key, step, assignee, after, state, result, session) and its lines, newest first. --lines keeps only the newest N lines. A pending task lists the tasks it waits for in after. program_exited ends a flow instance and records its exit code and last stderr line.",
  input: z.strictObject({
    instance,
    lines: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("newest lines to keep (default: all)"),
  }),
  positional: ["instance"],
  effect: "read",
  routes: [workflowInstanceRead],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    // `next_cursor`가 null일 때까지 줄을 모은다. instance와 last_reports는 마지막 page의 것이다.
    let lines: unknown[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await ctx.core.read(workflowInstanceRead, {
        instance: input.instance,
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (!page.ok) return page;
      lines.push(...page.value.lines);
      if (input.lines !== undefined) lines = lines.slice(-input.lines);
      if (page.value.next_cursor === null) {
        // 줄이 이미 step을 갖고 있어 map의 key는 버리고 배열로 둔다: 상한에 맞추는 일은 배열 key만 덜어 낸다.
        const last_reports = Object.values(page.value.last_reports).sort(
          (a, b) => (BigInt(a.seq) < BigInt(b.seq) ? 1 : -1),
        );
        return ok({
          summary: `workflow ${page.value.instance.workflow} ${page.value.instance.state}`,
          content: {
            instance: page.value.instance,
            tasks: page.value.tasks,
            last_reports,
            lines: lines.toReversed(),
          },
          arrayKeys: ["lines", "tasks", "last_reports"],
        });
      }
      cursor = page.value.next_cursor;
    }
  },
});

const report = defineCommand({
  name: "workflow.report",
  summary: "Finish a task with its result, or leave a progress note",
  description: `Finish a task. <task> is the task key from the <lophn-step> tag (like implement#2), or the step name when only one open task of that step is yours. --next adds the next task(s) with their defaults, each starting now after this one: a step name, comma-separated steps that run in parallel, or end (add nothing). A step that declares needs joins: the first report creates one waiting task, later reports join it. Without --next the text is a progress note and the task keeps running. The output says, for every task added, whether it started or what it waits for. To add a different task (another agent, other text, a new step), use lophn workflow add. --session same reuses the session of the same agent in this branch. --refs lists output file paths (repeat the flag) and --data attaches optional structured JSON. For a step that came from another computer, the same command sends the report back to that computer (only the session that got the step; at most one next step). ${TEXT_NOTE} ${STATE_NOTE}`,
  input: z.strictObject({
    instance,
    task: z.string().min(1),
    text: workflowTextSchema,
    next: z
      .string()
      .min(1)
      .optional()
      .describe("next step, comma-separated steps to run in parallel, or end"),
    session: sessionChoiceSchema.optional(),
    refs: workflowRefsSchema
      .optional()
      .describe("output file paths produced by this task"),
    data: workflowDataSchema
      .optional()
      .describe("optional structured JSON output"),
  }),
  positional: ["instance", "task", "text"],
  effect: "write",
  routes: [workflowReport],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const next = listOf(input.next);
    if (next !== undefined) {
      const parsed = z.array(stepNextSchema).min(1).safeParse(next);
      if (!parsed.success) return invalid(`invalid --next: ${input.next}`);
    }
    const { next: _raw, ...rest } = input;
    const reported = await ctx.core.read(workflowReport, {
      ...rest,
      ...(next !== undefined ? { next } : {}),
    });
    if (!reported.ok) return reported;
    const verb =
      reported.value.task === null
        ? "reported"
        : next === undefined
          ? `noted on ${reported.value.task}`
          : `finished ${reported.value.task}`;
    const shown = tasksSummary(verb, reported.value);
    return ok({ ...shown, content: reported.value });
  },
});

const add = defineCommand({
  name: "workflow.add",
  summary: "Add a task to a workflow run",
  description: `Add one task: run <step> again or for the first time. --by names who does it: a participant key or an agent name, and it stays with that branch (send-backs and later tasks of the same role in it go to that agent). Without --by the task goes to the agent picked with --by earlier in its branch for that role, else to the step's participant at that time. --after lists task keys it waits for (like review#2, comma-separated; empty means start now), --wait any starts on the first that completes and cancels the rest. --text is what it receives, before the results of --after. The step's saved prompt is reused. For a step that does not exist yet, give --prompt and a participant key in --by (and --with for a step done by a person) to define it. Add several tasks and then one --after all of them to join them. --session same reuses the session of the same agent in this branch. Helper sub-agents inside your own task stay lophn spawn. ${TEXT_NOTE} ${STATE_NOTE}`,
  input: z.strictObject({
    instance,
    step: stepNameSchema,
    by: addTaskSchema.shape.by.describe(
      "participant key or agent name that does the task",
    ),
    after: z
      .string()
      .min(1)
      .optional()
      .describe("comma-separated task keys to wait for"),
    wait: stepJoinModeSchema
      .optional()
      .describe("all (default) or any: start on the first that completes"),
    text: workflowTextSchema.optional(),
    session: sessionChoiceSchema.optional(),
    prompt: addTaskSchema.shape.prompt.describe(
      "prompt for a step that does not exist yet",
    ),
    with: participantKeySchema
      .optional()
      .describe("for a new step done by a person: the agent they work with"),
    in: addTaskSchema.shape.in,
    out: addTaskSchema.shape.out,
    next: z
      .string()
      .min(1)
      .optional()
      .describe("for a new step: comma-separated next candidates"),
    open: sessionOpenModeSchema.optional(),
  }),
  positional: ["instance", "step"],
  effect: "write",
  routes: [workflowEdit],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const after = listOf(input.after);
    if (after !== undefined) {
      const parsed = z.array(taskKeySchema).safeParse(after);
      if (!parsed.success) return invalid(`invalid --after: ${input.after}`);
    }
    const next = listOf(input.next);
    if (next !== undefined) {
      const parsed = z.array(stepNextSchema).safeParse(next);
      if (!parsed.success) return invalid(`invalid --next: ${input.next}`);
    }
    const { after: _a, next: _n, ...rest } = input;
    const done = await ctx.core.read(workflowEdit, {
      ...rest,
      op: "add_task",
      ...(after !== undefined ? { after } : {}),
      ...(next !== undefined ? { next } : {}),
    });
    if (!done.ok) return done;
    const shown = tasksSummary("added", done.value);
    return ok({ ...shown, content: done.value });
  },
});

const cancel = defineCommand({
  name: "workflow.cancel",
  summary: "Cancel an open task of a workflow run",
  description: `Cancel one waiting, running or blocked task by its key (like implement#2): its turn stops and tasks that waited only for it start. Cancelling the last open task ends the run. ${STATE_NOTE}`,
  input: z.strictObject({ instance, task: taskKeySchema }),
  positional: ["instance", "task"],
  effect: "write",
  routes: [workflowEdit],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const done = await ctx.core.read(workflowEdit, {
      instance: input.instance,
      op: "cancel_task",
      task: input.task,
    });
    if (!done.ok) return done;
    const shown = tasksSummary(`cancelled ${input.task}`, done.value);
    return ok({ ...shown, content: done.value });
  },
});

// EditWorkflow 입력은 op로 가르는 합이라 flag로 못 만든다. 칸이 평평한 입력을 받아 합의 variant로 옮긴다.
// 칸 모양은 합의 variant에서 가져와 복사본을 만들지 않는다. 칸이 op에 안 맞는 경우는 route의 검사가 돌려준다.
const updateStep = workflowEditInputSchema.options[2];
const edit = defineCommand({
  name: "workflow.edit",
  summary: "Change a run's step definitions or participants",
  description: `Change what future tasks use; tasks that already ran keep who did them. update_step: --name and --patch. remove_step: --name (not while it has open tasks). set_participant: --key and --participant (new tasks of that role use it from the next one on, except in branches where an agent was picked with workflow add --by). remove_participant: --key. To run work use lophn workflow add, to stop a task lophn workflow cancel. ${STATE_NOTE}`,
  input: z.strictObject({
    instance,
    op: z.enum([
      "update_step",
      "remove_step",
      "set_participant",
      "remove_participant",
    ]),
    name: stepNameSchema.optional(),
    patch: updateStep.shape.patch.optional(),
    key: participantKeySchema.optional(),
    participant: participantSchema.optional(),
  }),
  positional: ["instance"],
  effect: "write",
  routes: [workflowEdit],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const done = await ctx.core.read(
      workflowEdit,
      input as z.input<typeof workflowEdit.input>,
    );
    if (!done.ok) return done;
    return ok({
      summary: `edited (line ${done.value.line}); run ${done.value.instance_state}`,
      content: done.value,
    });
  },
});

const check = defineCommand({
  name: "workflow.check",
  summary: "Type-check a flow workflow",
  description:
    "Type-check the flow named <project>/<workflow> against the installed @lophn/flow SDK. Returns type errors; does not execute or start the flow.",
  input: z.strictObject({ workflow: workflowKeySchema }),
  positional: ["workflow"],
  effect: "read",
  routes: [workflowCheck],
  workspaces: ["project"],
  run: async (input, ctx) => {
    const checked = await ctx.core.read(workflowCheck, input);
    if (!checked.ok) return checked;
    const { errors } = checked.value;
    return ok({
      summary:
        errors.length === 0
          ? `flow.ts of ${input.workflow} has no type errors`
          : `flow.ts of ${input.workflow} has ${errors.length} errors`,
      content: { errors },
    });
  },
});

const start = defineCommand({
  name: "workflow.start",
  summary: "Start a workflow instance",
  description:
    "Starts an instance of <project name>/<name> with the given text and prints its id. Without --step it begins at the declaration's start step. Use --inputs '<json>' to pass declarative workflow inputs as a JSON object.",
  input: z.strictObject({
    workflow: workflowKeySchema,
    title: workflowTitleSchema
      .optional()
      .describe("optional run title (default: auto-generated from text)"),
    text: z.string().min(1),
    step: stepNameSchema
      .optional()
      .describe("first step name (default: the declaration's start step)"),
    inputs: workflowInputValuesSchema
      .optional()
      .describe("declarative workflow inputs as a JSON object"),
    open: sessionOpenModeSchema
      .optional()
      .describe("override session open mode for this run (tab | background)"),
  }),
  positional: ["workflow", "text"],
  effect: "write",
  routes: [workflowStart],
  workspaces: [],
  run: async (input, ctx) => {
    const started = await ctx.core.read(workflowStart, input);
    if (!started.ok) return started;
    const { instance, handed } = started.value;
    // 넘기지 못했어도 시작과 기록은 성공이다. 조용히 잃지 않게 이유를 알린다.
    return ok({
      summary: "workflow started",
      content: { instance, handed },
      text: instance.id,
      ...(handed?.outcome === "not_handed"
        ? { note: `not_handed: ${handed.reason}: ${handed.message}` }
        : {}),
    });
  },
});

const retry = defineCommand({
  name: "workflow.retry",
  summary: "Retry a blocked workflow task",
  description:
    "Retries a blocked task of a running workflow instance. Continues in the recorded session when one exists, or re-attempts handing off when the task was not handed. Give a task key (like implement#2); omit it to retry the latest blocked task.",
  input: z.strictObject({
    instance,
    task: z
      .string()
      .min(1)
      .optional()
      .describe("task key to retry (default: the latest blocked task)"),
  }),
  positional: ["instance", "task"],
  effect: "write",
  routes: [workflowRetry],
  workspaces: [],
  run: async (input, ctx) => {
    const retried = await ctx.core.read(workflowRetry, input);
    if (!retried.ok) return retried;
    const { instance: inst, line } = retried.value;
    return ok({
      summary: `retried (line ${line})`,
      content: { instance: inst, line },
      text: `line: ${line}`,
    });
  },
});

const resume = defineCommand({
  name: "workflow.resume",
  summary: "Resume a blocked flow workflow instance",
  description:
    "Resumes a blocked running flow workflow instance by restarting its flow process and replaying saved checkpoints. Pass --latest-code to update the instance code snapshot from the current workflow folder before replaying.",
  input: z.strictObject({
    instance,
    latest_code: z
      .boolean()
      .optional()
      .describe(
        "update the code snapshot to the latest flow code before replaying",
      ),
  }),
  positional: ["instance"],
  effect: "write",
  routes: [workflowResume],
  workspaces: [],
  run: async (input, ctx) => {
    const useLatest = Boolean(input.latest_code);
    const resumed = await ctx.core.read(workflowResume, {
      instance: input.instance,
      use_latest_code: useLatest,
    });
    if (!resumed.ok) return resumed;
    const { instance: inst } = resumed.value;
    return ok({
      summary: useLatest
        ? "workflow resumed with updated code"
        : "workflow resumed",
      content: { instance: inst },
      text: inst.id,
    });
  },
});

const stop = defineCommand({
  name: "workflow.stop",
  summary: "Stop a workflow instance",
  description: "Stops the instance and prints it.",
  input: z.strictObject({ instance }),
  positional: ["instance"],
  effect: "write",
  routes: [workflowStop],
  workspaces: [],
  run: async (input, ctx) => {
    const stopped = await ctx.core.read(workflowStop, input);
    return stopped.ok
      ? ok({
          summary: "workflow stopped",
          content: stopped.value.instance as unknown as Record<string, unknown>,
        })
      : stopped;
  },
});

const rename = defineCommand({
  name: "workflow.rename",
  summary: "Rename a workflow in a project",
  description:
    "Rename a workflow folder. Jobs, instances, flow SDK reviews and desks refer to the workflow by a stable id, so nothing else changes; past instances keep the name they were started under. Omit --project when running in that project workspace.",
  input: z.strictObject({
    from: workflowNameSchema,
    to: workflowNameSchema,
    project: idSchema("prj")
      .optional()
      .describe("Project ID (defaults to current project workspace)"),
  }),
  positional: ["from", "to"],
  effect: "write",
  routes: [workflowRename],
  workspaces: ["home", "project"],
  run: async (input, ctx) => {
    const project =
      input.project ??
      (ctx.workspace?.kind === "project" ? ctx.workspace.id : undefined);
    const done = await ctx.core.read(workflowRename, {
      from: input.from,
      to: input.to,
      ...(project === undefined ? {} : { project }),
    });
    if (!done.ok) return done;
    return ok({
      summary: `renamed workflow ${done.value.from} -> ${done.value.to}`,
      content: done.value,
    });
  },
});

const remove = defineCommand({
  name: "workflow.delete",
  summary: "Delete a workflow from a project",
  description:
    "Delete a workflow folder, stop running instances, erase its workflow_start jobs, and clean up its desk layout. Omit --project when running in that project workspace. Use --clean-up none|now|later to control semantic reference cleanup (defaults to later for agents when references exist).",
  input: z.strictObject({
    name: workflowNameSchema,
    project: idSchema("prj")
      .optional()
      .describe("Project ID (defaults to current project workspace)"),
    clean_up: cleanUpModeSchema
      .optional()
      .describe("Semantic cleanup mode: none, now, or later"),
  }),
  positional: ["name"],
  effect: "write",
  routes: [workflowDelete],
  workspaces: ["home", "project"],
  run: async (input, ctx) => {
    const project =
      input.project ??
      (ctx.workspace?.kind === "project" ? ctx.workspace.id : undefined);
    const done = await ctx.core.read(workflowDelete, {
      name: input.name,
      ...(project === undefined ? {} : { project }),
      ...(input.clean_up === undefined ? {} : { clean_up: input.clean_up }),
    });
    if (!done.ok) return done;
    const fupCount = done.value.follow_ups.length;
    return ok({
      summary: `deleted workflow ${done.value.name} (${done.value.erased_jobs} jobs erased${
        fupCount === 0
          ? ""
          : `, ${fupCount} follow-up${fupCount === 1 ? "" : "s"}`
      })`,
      content: done.value,
      arrayKeys: ["follow_ups"],
    });
  },
});

const run = defineCommand({
  name: "workflow.run",
  summary:
    "Start a one-off workflow or a per-instance override of an existing workflow",
  description:
    "Start a one-off workflow (omit --workflow; pass --participants and --steps for YAML shorthand, or --files containing flow.ts for a programmatic flow) or start an instance of an existing --workflow (<project>/<name>) with per-instance --override (participants, patch_steps, add_steps, remove_steps, steps, files, agent) without modifying the base workflow folder. When called by an agent, flow files are type-checked first and the person approves via an approval card before the instance starts.",
  input: z.strictObject({
    workflow: workflowKeySchema
      .optional()
      .describe("base <project>/<name> when overriding an existing workflow"),
    project: z
      .string()
      .min(1)
      .optional()
      .describe(
        "target project name or id for one-off workflows (omit in a project workspace)",
      ),
    name: workflowNameSchema
      .optional()
      .describe("slug label for a one-off workflow (default: one-off)"),
    title: workflowTitleSchema
      .optional()
      .describe("optional run title (default: auto-generated from text)"),
    text: z.string().min(1),
    step: stepNameSchema.optional(),
    inputs: workflowInputValuesSchema.optional(),
    open: sessionOpenModeSchema.optional(),
    step_open: z.record(stepNameSchema, sessionOpenModeSchema).optional(),
    participants: z.record(participantKeySchema, participantSchema).optional(),
    steps: workflowRun.input.shape.steps,
    files: workflowRun.input.shape.files,
    agent: z.string().min(1).optional(),
    override: workflowRunOverrideSchema.optional(),
  }),
  positional: ["text"],
  effect: "write",
  routes: [workflowRun],
  workspaces: ["home", "project"],
  run: async (input, ctx) => {
    const started = await ctx.core.read(workflowRun, {
      ...input,
      ...(ctx.caller === undefined ? {} : { tool_call: ctx.caller.tool_call }),
    });
    if (!started.ok) return started;
    const { instance: inst, handed } = started.value;
    const label = inst.one_off
      ? `one-off workflow ${inst.workflow} started`
      : inst.overridden
        ? `overridden workflow ${inst.workflow} started`
        : `workflow ${inst.workflow} started`;
    return ok({
      summary: label,
      content: { instance: inst, handed },
      text: inst.id,
      ...(handed?.outcome === "not_handed"
        ? { note: `not_handed: ${handed.reason}: ${handed.message}` }
        : {}),
    });
  },
});

const overrideCode = defineCommand({
  name: "workflow.override-code",
  summary:
    "Override flow code for a single workflow instance without touching the base workflow",
  description:
    "Patch files in a running or blocked flow workflow instance's own code snapshot (--files JSON map of relative path to content string, or null to delete) and resume it, leaving the base workflow folder on disk unchanged. Type-checked before asking the person for approval.",
  input: z.strictObject({
    instance,
    files: workflowOverrideCode.input.shape.files,
    agent: z.string().min(1).optional(),
    resume: z
      .boolean()
      .optional()
      .describe(
        "resume the flow process with the patched snapshot (default: true)",
      ),
  }),
  positional: ["instance"],
  effect: "write",
  routes: [workflowOverrideCode],
  workspaces: ["home", "project"],
  run: async (input, ctx) => {
    const done = await ctx.core.read(workflowOverrideCode, {
      ...input,
      ...(ctx.caller === undefined ? {} : { tool_call: ctx.caller.tool_call }),
    });
    if (!done.ok) return done;
    return ok({
      summary:
        input.resume === false
          ? `overrode flow code for ${done.value.instance.id}`
          : `overrode flow code and resumed ${done.value.instance.id}`,
      content: done.value,
      text: done.value.instance.id,
    });
  },
});

const save = defineCommand({
  name: "workflow.save",
  summary:
    "Save a one-off or overridden workflow instance as a permanent project workflow",
  description:
    "Promote a workflow instance (one-off YAML/flow or overridden instance) into a permanent workflow folder under the project's Workflows folder. Pass --overwrite to replace an existing workflow with the same name.",
  input: z.strictObject({
    instance,
    name: workflowNameSchema,
    overwrite: z.boolean().optional(),
  }),
  positional: ["instance", "name"],
  effect: "write",
  routes: [workflowSave],
  workspaces: ["home", "project"],
  run: async (input, ctx) => {
    const done = await ctx.core.read(workflowSave, input);
    if (!done.ok) return done;
    return ok({
      summary: `saved ${done.value.kind} workflow ${done.value.name} (${done.value.files_written} files)`,
      content: done.value,
      text: done.value.name,
    });
  },
});

export const WORKFLOW_COMMANDS = [
  list,
  get,
  report,
  add,
  cancel,
  edit,
  run,
  overrideCode,
  save,
  check,
  rename,
  remove,
  start,
  retry,
  resume,
  stop,
];
