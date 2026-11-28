// fake workflow run을 task 모양으로 만든다. fixture는 옛 줄 모양(next 하나, task 없음)으로 적고 여기서 core의 task
// migration과 같은 규칙으로 옮긴다: handed 줄 하나가 task 하나(key는 `<step>#<n>`), report가 그 step의 가장 나중 task를 끝내고 다음 task의
// after가 된다. 그래서 fixture가 옛 run이 새 Run 화면에서 어떻게 보이는지도 그대로 보인다.
import type {
  WorkflowInstanceDetailView,
  WorkflowInstanceView,
  WorkflowLineView,
  WorkflowTaskKind,
  WorkflowTaskState,
  WorkflowTaskView,
} from "./source.ts";

type Old<L> = L extends unknown
  ? Omit<L, "task" | "next"> &
      ("next" extends keyof L
        ? {
            readonly next: string | null;
            readonly next_steps?: readonly string[];
          }
        : unknown)
  : never;

/** 옛 모양의 줄: report의 next가 하나이고 줄에 task가 없다. */
export type FakeLine = Old<WorkflowLineView>;

/** flow fixture가 적는 옛 checkpoint 한 줄. */
export interface FakeCheckpoint {
  readonly instance?: string;
  readonly key: string;
  readonly kind: WorkflowTaskKind;
  readonly state: "started" | "completed" | "failed" | "interrupted";
  readonly handle_ref: string | null;
  readonly output: unknown | null;
  readonly error: WorkflowTaskView["error"];
  readonly started_at: string;
  readonly finished_at: string | null;
}

export type FakeRun = Omit<
  WorkflowInstanceDetailView,
  "lines" | "last_reports" | "tasks"
> & {
  readonly lines: readonly FakeLine[];
  /** 옛 fixture가 적어 둔 step별 마지막 report. task 줄에서 다시 만든다. */
  readonly last_reports?: unknown;
  readonly checkpoints?: readonly FakeCheckpoint[];
};

type Mutable = { -readonly [K in keyof WorkflowTaskView]: WorkflowTaskView[K] };

export function fakeRun(run: FakeRun): WorkflowInstanceDetailView {
  const { checkpoints, lines: oldLines, last_reports: _old, ...rest } = run;
  const instance: WorkflowInstanceView = run.instance;
  const flow =
    (typeof instance.code_snapshot === "string" &&
      instance.code_snapshot !== "") ||
    oldLines.find((line) => line.kind === "started")?.step === null;
  const tasks: Mutable[] = (checkpoints ?? []).map((cp, index) => ({
    instance: instance.id,
    key: cp.key,
    seq: index + 1,
    kind: cp.kind,
    step: null,
    assignee: null,
    after: [],
    wait: "all",
    state: cp.state,
    handle_ref: cp.handle_ref,
    input: null,
    output: cp.output,
    error: cp.error,
    added_at: cp.started_at,
    started_at: cp.started_at,
    finished_at: cp.finished_at,
  }));
  const counts = new Map<string, number>();
  const latest = new Map<string, Mutable>();
  let reporter: string | null = null;
  const keyFor = (step: string) => {
    const n = (counts.get(step) ?? 0) + 1;
    counts.set(step, n);
    return `${step}#${n}`;
  };
  const set = (
    task: Mutable | undefined,
    state: WorkflowTaskState,
    at: string,
  ) => {
    if (task === undefined) return;
    task.state = state;
    if (state === "started") task.finished_at = null;
    else task.finished_at = at;
  };
  const lines = oldLines.map((line): WorkflowLineView => {
    switch (line.kind) {
      case "handed": {
        if (flow) {
          const owner = tasks.find((t) => t.handle_ref === line.receiver);
          return { ...line, task: owner?.key ?? line.step };
        }
        const key = keyFor(line.step);
        const participant = instance.participants[line.participant];
        const task: Mutable = {
          instance: instance.id,
          key,
          seq: tasks.length + 1,
          kind: line.human_turn ? "human" : "agent",
          step: line.step,
          assignee: {
            role: line.participant,
            participant:
              participant !== undefined && "agent" in participant
                ? participant
                : { agent: line.participant },
            human: line.human_turn,
            override: false,
          },
          after: line.cause === "report" && reporter !== null ? [reporter] : [],
          wait: "all",
          state: "started",
          handle_ref: line.receiver ?? line.remote?.call ?? null,
          input: null,
          output: null,
          error: null,
          added_at: line.at,
          started_at: line.at,
          finished_at: null,
        };
        tasks.push(task);
        latest.set(line.step, task);
        return { ...line, task: key };
      }
      case "report": {
        const { next_steps, next, ...fields } = line;
        const targets = next_steps ?? (next === null ? [] : [next]);
        const task = flow ? undefined : latest.get(line.step);
        if (task !== undefined && targets.length > 0) {
          set(task, "completed", line.at);
          task.output = {
            summary: line.text,
            ...(line.refs === undefined ? {} : { refs: line.refs }),
          };
          reporter = task.key;
        }
        return { ...fields, task: task?.key ?? null, next: targets };
      }
      case "not_handed": {
        const key = keyFor(line.step);
        tasks.push({
          instance: instance.id,
          key,
          seq: tasks.length + 1,
          kind: "agent",
          step: line.step,
          assignee: null,
          after: reporter === null ? [] : [reporter],
          wait: "all",
          state: "failed",
          handle_ref: null,
          input: null,
          output: null,
          error: { reason: "unavailable", message: line.message },
          added_at: line.at,
          started_at: null,
          finished_at: line.at,
        });
        latest.set(line.step, tasks.at(-1)!);
        return { ...line, task: key };
      }
      case "step_stalled":
      case "lophn_restarted":
      case "retried": {
        const task =
          line.step === null || flow ? undefined : latest.get(line.step);
        set(task, line.kind === "retried" ? "started" : "interrupted", line.at);
        if (task !== undefined && line.kind !== "retried") {
          task.error = {
            reason: line.kind === "step_stalled" ? "stalled" : "interrupted",
            message:
              line.kind === "step_stalled"
                ? "the turn ended without a report"
                : "lophn restarted while the task was running",
          };
        }
        return { ...line, task: task?.key ?? null };
      }
      case "edit":
        return { ...line, task: null };
      default:
        return line;
    }
  });
  if (instance.state !== "running") {
    for (const task of tasks) {
      if (
        task.state === "pending" ||
        task.state === "started" ||
        task.state === "failed" ||
        task.state === "interrupted"
      ) {
        set(task, "cancelled", instance.finished_at ?? task.added_at);
      }
    }
  }
  const last_reports: Record<string, WorkflowLineView> = {};
  for (const line of lines) {
    if (line.kind === "report") last_reports[line.step] = line;
  }
  return { ...rest, instance, lines, last_reports, tasks };
}
