import { err, ok, type Result } from "../../base/mod.ts";
import type {
  AddTask,
  InstanceStep,
  NewTaskRow,
  NotHandedReason,
  RemoteStep,
  StepJoinMode,
  TaskAssignee,
  WorkflowInstance,
  WorkflowLine,
  WorkflowSoftOutput,
  WorkflowTask,
  WorkflowTaskState,
} from "../../protocol/workflows/mod.ts";

// YAML run의 task 규칙(순수 함수). 상태를 읽은 값으로 끝낼 task, 새 task, 취소할 task, 지금 시작할 task를 정한다.
// - task는 after의 task가 모두 끝나면(completed·cancelled) 시작한다. wait: any면 첫 완료로 시작하고 남은 열린 after를 취소한다.
// - 합류는 선언(step의 needs)이나 명시한 after로만 생긴다. 다른 task의 next를 보고 추론하지 않는다.
// - 맡은 쪽: 명시한 by(override) > after를 거슬러 같은 자리(role)의 가장 가까운 override task의 agent(이것도 override) >
//   만드는 때의 참가자. 그래서 by로 고른 agent는 그 갈래를 따라가고, 그 밖의 task는 set_participant를 곧바로 따른다.
// - YAML task key는 늘 `<step>#<n>`(n은 1부터)이라 step 이름과 겹치지 않는다.

// flow code로 도는 instance. 시작 줄의 step이 null이다(YAML 축약형은 시작 step이 있다).
export function isFlowInstance(
  instance: Pick<WorkflowInstance, "code_snapshot">,
  lines: readonly WorkflowLine[],
): boolean {
  if (instance.code_snapshot !== undefined && instance.code_snapshot !== null) {
    return true;
  }
  const started = lines.find((l) => l.kind === "started");
  return started?.kind === "started" && started.step === null;
}

const OPEN: ReadonlySet<WorkflowTaskState> = new Set([
  "pending",
  "started",
  "failed",
  "interrupted",
]);

export const isOpenTask = (task: Pick<WorkflowTask, "state">): boolean =>
  OPEN.has(task.state);

const isFinished = (state: WorkflowTaskState): boolean =>
  state === "completed" || state === "cancelled";

// 그 step의 다음 key `<step>#<n>`. 첫째가 `#1`이라 key가 step 이름과 같은 일이 없다.
export function nextTaskKey(
  tasks: readonly Pick<WorkflowTask, "key">[],
  step: string,
): string {
  let max = 0;
  for (const { key } of tasks) {
    if (!key.startsWith(`${step}#`)) continue;
    const n = Number(key.slice(step.length + 1));
    if (Number.isInteger(n)) max = Math.max(max, n);
  }
  return `${step}#${max + 1}`;
}

// key로만 task를 찾는다. 못 찾으면 not_found이고, 그 글이 step 이름이면 그 step의 열린 task key를 알려 준다.
export function taskByKey(
  tasks: readonly WorkflowTask[],
  key: string,
): Result<WorkflowTask> {
  const found = tasks.find((t) => t.key === key);
  if (found !== undefined) return ok(found);
  const open = tasks.filter((t) => t.step === key && isOpenTask(t));
  return err({
    code: "not_found",
    message:
      open.length > 0
        ? `no task '${key}'; give a task key, open '${key}' tasks: ${open.map((t) => t.key).join(", ")}`
        : `no task '${key}'`,
  });
}

// after를 거슬러 가까운 것부터(넓이 우선) 조상 task.
export function ancestorsOf(
  tasks: readonly WorkflowTask[],
  after: readonly string[],
): WorkflowTask[] {
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const seen = new Set<string>();
  const out: WorkflowTask[] = [];
  let frontier = [...after];
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const key of frontier) {
      if (seen.has(key)) continue;
      seen.add(key);
      const task = byKey.get(key);
      if (task === undefined) continue;
      out.push(task);
      next.push(...task.after);
    }
    frontier = next;
  }
  return out;
}

type Unresolved = { reason: NotHandedReason; message: string };
export type AssigneeChoice =
  | { assignee: TaskAssignee }
  | { assignee: null; unresolved: Unresolved };

// 정의가 채우는 자리. 사람 step은 with의 참가자 session에서 사람이 일한다.
function roleOf(
  def: InstanceStep,
  participants: WorkflowInstance["participants"],
): { role: string; human: boolean } | Unresolved {
  const by = participants[def.by];
  if (by === undefined) {
    return {
      reason: "unknown_participant",
      message: "the step's by is unknown",
    };
  }
  if ("kind" in by) {
    if (def.with === null) {
      return { reason: "no_with", message: "a human step needs a with" };
    }
    return { role: def.with, human: true };
  }
  return { role: def.by, human: false };
}

// step에 적은 계정이 참가자의 것보다 먼저다. task에 적는 participant가 그 계정을 갖는다.
function withStepAccount(
  participant: TaskAssignee["participant"],
  def: InstanceStep,
): TaskAssignee["participant"] {
  const credential = def.credential ?? participant.credential;
  const harnessAccount = def.harness_account ?? participant.harness_account;
  return {
    ...participant,
    ...(credential !== undefined ? { credential } : {}),
    ...(harnessAccount !== undefined ? { harness_account: harnessAccount } : {}),
  };
}

export function chooseAssignee(input: {
  instance: Pick<WorkflowInstance, "participants">;
  tasks: readonly WorkflowTask[];
  def: InstanceStep;
  by?: string;
  after: readonly string[];
}): Result<AssigneeChoice> {
  const { participants } = input.instance;
  const role = roleOf(input.def, participants);
  if ("reason" in role) return ok({ assignee: null, unresolved: role });
  if (input.by !== undefined) {
    const named = participants[input.by];
    if (named !== undefined && "kind" in named) {
      return err({
        code: "invalid_input",
        message: `${input.by} is a person; name an agent or an agent participant`,
      });
    }
    return ok({
      assignee: {
        role: role.role,
        participant: withStepAccount(named ?? { agent: input.by }, input.def),
        human: role.human,
        override: true,
      },
    });
  }
  const inherited = ancestorsOf(input.tasks, input.after).find(
    (t) => t.assignee?.override === true && t.assignee.role === role.role,
  );
  if (inherited?.assignee != null) {
    return ok({
      assignee: {
        role: role.role,
        participant: withStepAccount(
          inherited.assignee.participant,
          input.def,
        ),
        human: role.human,
        override: true,
      },
    });
  }
  const current = participants[role.role];
  if (current === undefined) {
    return ok({
      assignee: null,
      unresolved: {
        reason: "unknown_participant",
        message: role.human
          ? "the step's with is unknown"
          : "the step's by is unknown",
      },
    });
  }
  if ("kind" in current) {
    return ok({
      assignee: null,
      unresolved: { reason: "no_with", message: "a human step needs a with" },
    });
  }
  return ok({
    assignee: {
      role: role.role,
      participant: withStepAccount(current, input.def),
      human: role.human,
      override: false,
    },
  });
}

// task의 session: 이 컴퓨터의 session이거나, 다른 컴퓨터로 보낸 call이면 거기서 받은 session(알면)이다.
function sessionOf(
  task: WorkflowTask,
  remoteSteps: readonly RemoteStep[],
): string | null {
  const ref = task.handle_ref;
  if (ref === null) return null;
  if (ref.startsWith("ses_")) return ref;
  return remoteSteps.find((r) => r.call === ref)?.session ?? null;
}

// `session: same`의 session: 그 갈래(after의 조상)에서 같은 agent가 마지막으로 쓴 session, 없으면 이 instance에서 그 agent의 마지막 session.
export function sameSessionFor(input: {
  tasks: readonly WorkflowTask[];
  after: readonly string[];
  agent: string;
  remoteSteps: readonly RemoteStep[];
}): string | null {
  const mine = (t: WorkflowTask) =>
    t.assignee?.participant.agent === input.agent;
  for (const t of ancestorsOf(input.tasks, input.after)) {
    if (!mine(t)) continue;
    const session = sessionOf(t, input.remoteSteps);
    if (session !== null) return session;
  }
  for (const t of [...input.tasks].reverse()) {
    if (!mine(t)) continue;
    const session = sessionOf(t, input.remoteSteps);
    if (session !== null) return session;
  }
  return null;
}

function summaryOf(output: unknown): string | null {
  if (
    output !== null &&
    typeof output === "object" &&
    "summary" in output &&
    typeof (output as WorkflowSoftOutput).summary === "string"
  ) {
    return (output as WorkflowSoftOutput).summary;
  }
  return null;
}

// 시작하는 task가 받는 글: 더할 때 준 글, 그 뒤에 after task의 결과. 둘 다 없으면 instance의 시작 입력이다.
export function receivedFor(
  task: Pick<WorkflowTask, "input" | "after">,
  tasks: readonly WorkflowTask[],
  fallback: string,
): string {
  const results = task.after.flatMap((key) => {
    const t = tasks.find((x) => x.key === key);
    const summary = t?.state === "completed" ? summaryOf(t.output) : null;
    return summary === null ? [] : [{ key, summary }];
  });
  if (task.input === null && results.length === 1) return results[0]!.summary;
  const parts = [
    ...(task.input === null ? [] : [task.input]),
    ...results.map((r) => `### ${r.key}\n${r.summary}`),
  ];
  return parts.length === 0 ? fallback : parts.join("\n\n");
}

export type TargetOutcome = {
  task: string;
  step: string;
  outcome: "started" | "waiting" | "attached";
};

// 한 번의 변화로 쓸 task 일. start의 task는 command가 넘긴다(handoff).
export type TaskPlan = {
  create: NewTaskRow[];
  cancel: string[];
  start: string[];
  targets: TargetOutcome[];
  // 시작할 때 쓸 task 모양(create와 이미 있던 pending·failed의 지금 모양).
  tasks: WorkflowTask[];
};

type Sim = {
  instance: Pick<WorkflowInstance, "id" | "participants" | "steps">;
  tasks: WorkflowTask[];
  create: NewTaskRow[];
  cancel: Set<string>;
  start: Set<string>;
};

function simOf(instance: Sim["instance"], tasks: readonly WorkflowTask[]): Sim {
  return {
    instance,
    tasks: tasks.map((t) => ({ ...t })),
    create: [],
    cancel: new Set(),
    start: new Set(),
  };
}

function addTo(sim: Sim, row: NewTaskRow): WorkflowTask {
  sim.create.push(row);
  const task: WorkflowTask = {
    instance: sim.instance.id,
    key: row.key,
    seq: Number.MAX_SAFE_INTEGER,
    kind: row.kind,
    step: row.step,
    assignee: row.assignee,
    after: row.after,
    wait: row.wait,
    state: "pending",
    handle_ref: null,
    input: row.input,
    output: null,
    error: null,
    // 시각은 command가 적는다. 여기는 규칙만 본다.
    added_at: "",
    started_at: null,
    finished_at: null,
  };
  sim.tasks.push(task);
  return task;
}

function newRow(
  sim: Sim,
  def: InstanceStep,
  spec: {
    by?: string;
    after: string[];
    wait: StepJoinMode;
    input: string | null;
  },
): Result<NewTaskRow> {
  const choice = chooseAssignee({
    instance: sim.instance,
    tasks: sim.tasks,
    def,
    ...(spec.by !== undefined ? { by: spec.by } : {}),
    after: spec.after,
  });
  if (!choice.ok) return choice;
  return ok({
    key: nextTaskKey(sim.tasks, def.name),
    step: def.name,
    kind: choice.value.assignee?.human === true ? "human" : "agent",
    assignee: choice.value.assignee,
    after: spec.after,
    wait: spec.wait,
    input: spec.input,
  });
}

function cancelIn(sim: Sim, key: string): void {
  const task = sim.tasks.find((t) => t.key === key);
  if (task === undefined || !isOpenTask(task)) return;
  task.state = "cancelled";
  sim.cancel.add(key);
  sim.start.delete(key);
}

// pending task가 시작할 수 있으면 시작하고, any가 남긴 열린 after를 취소한다. 취소가 다른 task를 풀 수 있어 멈출 때까지 돈다.
function settle(sim: Sim): void {
  for (let changed = true; changed; ) {
    changed = false;
    for (const task of sim.tasks) {
      if (task.state !== "pending") continue;
      const deps = task.after.flatMap((key) => {
        const dep = sim.tasks.find((t) => t.key === key);
        return dep === undefined ? [] : [dep];
      });
      const allDone = deps.every((d) => isFinished(d.state));
      const anyCompleted = deps.some((d) => d.state === "completed");
      const ready = task.wait === "any" ? anyCompleted || allDone : allDone;
      if (!ready) continue;
      task.state = "started";
      sim.start.add(task.key);
      changed = true;
      if (task.wait === "any") {
        for (const dep of deps) {
          if (isOpenTask(dep)) cancelIn(sim, dep.key);
        }
      }
    }
  }
}

function planOf(sim: Sim, targets: TargetOutcome[]): TaskPlan {
  return {
    create: sim.create,
    cancel: [...sim.cancel],
    start: [...sim.start],
    targets: targets.map((t) => ({
      ...t,
      outcome: sim.start.has(t.task) ? "started" : t.outcome,
    })),
    tasks: sim.tasks,
  };
}

function stepDef(
  instance: Pick<WorkflowInstance, "steps">,
  name: string,
): InstanceStep | undefined {
  return instance.steps.find((s) => s.name === name);
}

// report: reporter task를 끝내고 next의 step마다 task를 더한다.
// 선언한 needs가 있으면 reporter를 after에 둔 pending task에 붙거나, reporter와 needs step의 열린 task를 기다리는 task 하나를 만든다.
export function planReport(input: {
  instance: Sim["instance"];
  tasks: readonly WorkflowTask[];
  reporter: string;
  output: WorkflowSoftOutput;
  next: readonly string[];
}): Result<TaskPlan> {
  const sim = simOf(input.instance, input.tasks);
  const reporter = sim.tasks.find((t) => t.key === input.reporter);
  if (reporter === undefined) {
    return err({ code: "not_found", message: "task not found" });
  }
  reporter.state = "completed";
  reporter.output = input.output;
  const targets: TargetOutcome[] = [];
  for (const name of input.next) {
    if (name === "end") continue;
    const def = stepDef(input.instance, name);
    if (def === undefined) {
      return err({
        code: "invalid_input",
        message: `no step '${name}'; steps: ${input.instance.steps.map((s) => s.name).join(", ")}`,
      });
    }
    if (def.needs !== undefined && def.needs.length > 0) {
      const pendingOfStep = sim.tasks.filter(
        (t) => t.step === name && t.state === "pending",
      );
      const joined = pendingOfStep.find((t) => t.after.includes(reporter.key));
      if (joined !== undefined) {
        targets.push({ task: joined.key, step: name, outcome: "attached" });
        continue;
      }
      const taken = new Set(pendingOfStep.flatMap((t) => t.after));
      const after = [reporter.key];
      for (const need of def.needs) {
        if (need === reporter.step) continue;
        const open = sim.tasks
          .filter((t) => t.step === need && isOpenTask(t) && !taken.has(t.key))
          .at(-1);
        if (open !== undefined && !after.includes(open.key)) {
          after.push(open.key);
        }
      }
      const row = newRow(sim, def, {
        after,
        wait: def.join ?? "all",
        input: null,
      });
      if (!row.ok) return row;
      addTo(sim, row.value);
      targets.push({ task: row.value.key, step: name, outcome: "waiting" });
      continue;
    }
    const row = newRow(sim, def, {
      after: [reporter.key],
      wait: "all",
      input: null,
    });
    if (!row.ok) return row;
    addTo(sim, row.value);
    targets.push({ task: row.value.key, step: name, outcome: "waiting" });
  }
  settle(sim);
  return ok(planOf(sim, targets));
}

// add_task: task 하나를 더한다. 정의가 없는 step이면 그 정의(def)를 받아 쓴다. after가 비면 바로 시작한다.
export function planAdd(input: {
  instance: Sim["instance"];
  tasks: readonly WorkflowTask[];
  add: Pick<AddTask, "step" | "by" | "after" | "wait" | "text">;
  def: InstanceStep;
}): Result<TaskPlan> {
  const sim = simOf(input.instance, input.tasks);
  const after = [...new Set(input.add.after ?? [])];
  for (const key of after) {
    const found = taskByKey(sim.tasks, key);
    if (!found.ok) return found;
  }
  const row = newRow(sim, input.def, {
    ...(input.add.by !== undefined ? { by: input.add.by } : {}),
    after,
    wait: input.add.wait ?? "all",
    input: input.add.text ?? null,
  });
  if (!row.ok) return row;
  addTo(sim, row.value);
  settle(sim);
  return ok(
    planOf(sim, [
      { task: row.value.key, step: input.def.name, outcome: "waiting" },
    ]),
  );
}

// cancel_task: 열린 task 하나를 취소한다. 그것을 기다리던 task가 풀리면 시작한다.
export function planCancel(input: {
  instance: Sim["instance"];
  tasks: readonly WorkflowTask[];
  task: string;
}): Result<TaskPlan> {
  const sim = simOf(input.instance, input.tasks);
  const found = taskByKey(sim.tasks, input.task);
  if (!found.ok) return found;
  const task = found.value;
  if (!isOpenTask(task)) {
    return err({
      code: "conflict",
      message: `task '${input.task}' is already ${task.state}`,
    });
  }
  cancelIn(sim, task.key);
  settle(sim);
  return ok(planOf(sim, []));
}

// report의 task 글: task key가 먼저다. 아니면 step 이름으로 보고 그 step의 열린 task 가운데 고른다(부른 session이 맡은 것을 먼저 본다).
export function reporterOf(
  tasks: readonly WorkflowTask[],
  ref: string,
  session: string | null,
): Result<WorkflowTask> {
  const exact = tasks.find((t) => t.key === ref);
  if (exact !== undefined) return ok(exact);
  const open = tasks.filter(
    (t) =>
      t.step === ref &&
      (t.state === "started" ||
        t.state === "interrupted" ||
        t.state === "failed"),
  );
  const mine =
    session === null ? [] : open.filter((t) => t.handle_ref === session);
  const pick = mine.length > 0 ? mine : open;
  if (pick.length === 1) return ok(pick[0]!);
  if (pick.length === 0) {
    const openKeys = tasks.filter(isOpenTask).map((t) => t.key);
    return err({
      code: "conflict",
      message: `no open task '${ref}'; open tasks: ${openKeys.length === 0 ? "none" : openKeys.join(", ")}`,
    });
  }
  return err({
    code: "invalid_input",
    message: `more than one open '${ref}' task; give the task key: ${pick.map((t) => t.key).join(", ")}`,
  });
}
