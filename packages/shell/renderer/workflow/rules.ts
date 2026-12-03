// workflow run의 task와 줄을 화면에 그릴 꼴로 바꾸는 순수 규칙. desktop workflow 탭(model.ts·task-list.ts)과 폰 앱이 같이 쓴다.
// import는 i18n뿐이고 type은 쓰는 모양만 받는다. desktop의 view type(workspace/source.ts)을 import하면 폰의 typecheck가
// desktop tab 전체를 끌어오기 때문이다.
import { type MessageKey, t } from "@lophn/i18n";

export type Shown = "running" | "human" | "ended" | "stopped";

type RunState = "running" | "ended" | "stopped";

/** 목록과 머리가 보이는 상태. 도는 instance에 사람 차례인 task가 열려 있으면 human이다. */
export const shownOf = (
  state: RunState,
  open: readonly { readonly human_turn: boolean }[],
): Shown =>
  state !== "running"
    ? state
    : open.some((task) => task.human_turn)
      ? "human"
      : "running";

export const STATE_KEY: Record<Shown, MessageKey> = {
  running: "workflow.label.state-running",
  human: "workflow.label.state-human",
  ended: "workflow.label.state-ended",
  stopped: "workflow.label.state-stopped",
};

/** task 한 개가 보이는 상태. */
export type TaskShown =
  | "waiting"
  | "current"
  | "human"
  | "blocked"
  | "reported"
  | "cancelled";

export type FlowTaskShown = TaskShown | "handled";

export const TASK_KEY: Record<FlowTaskShown, MessageKey> = {
  waiting: "workflow.label.task-waiting",
  current: "workflow.label.step-current",
  human: "workflow.label.state-human",
  blocked: "workflow.label.state-blocked",
  handled: "workflow.label.task-handled",
  reported: "workflow.label.step-reported",
  cancelled: "workflow.label.task-cancelled",
};

/** 넘기지 못한 이유(protocol의 `NOT_HANDED_REASONS`) → 글. 모르는 값은 unresolved 글이다. */
const NOT_HANDED_KEY: Record<string, MessageKey> = {
  unknown_step: "workflow.note.not-handed-unknown-step",
  unknown_participant: "workflow.note.not-handed-unknown-participant",
  no_with: "workflow.note.not-handed-no-with",
  unresolved: "workflow.note.not-handed-unresolved",
  unknown_computer: "workflow.note.not-handed-unknown-computer",
  remote_failed: "workflow.note.not-handed-remote-failed",
};

export const notHandedKey = (reason: string): MessageKey =>
  NOT_HANDED_KEY[reason] ?? "workflow.note.not-handed-unresolved";

type Participant =
  | {
      readonly agent: string;
      readonly workspace?:
        | { readonly project: string }
        | { readonly app: string }
        | { readonly home: true };
      /** 그 agent가 도는 다른 컴퓨터. 없으면 이 컴퓨터다. */
      readonly on?: string;
    }
  | { readonly kind: "human" };

/** 참가자 글. agent는 workflow.yaml에 쓴 이름 그대로이고 workspace는 적힌 project나 앱만 붙인다. */
export function participantText(participant: Participant): string {
  if ("kind" in participant) {
    return t("workflow.label.participant-human");
  }
  const { agent, workspace, on } = participant;
  const placed =
    workspace === undefined || "home" in workspace
      ? agent
      : t("workflow.label.participant-placed", {
          agent,
          workspace: "project" in workspace ? workspace.project : workspace.app,
        });
  return on === undefined
    ? placed
    : t("workflow.label.participant-on", { who: placed, computer: on });
}

type Task = {
  readonly key: string;
  readonly step: string | null;
  readonly kind: string;
  readonly state:
    | "pending"
    | "started"
    | "completed"
    | "failed"
    | "interrupted"
    | "cancelled";
  readonly assignee: {
    readonly role: string;
    readonly human: boolean;
  } | null;
  readonly started_at: string | null;
  readonly seq: number;
};

type Line = {
  readonly kind: string;
  readonly task?: string | null;
  readonly next?: readonly string[];
};

interface Detail<T extends Task, L extends Line> {
  readonly instance: { readonly state: RunState };
  readonly tasks: readonly T[];
  readonly lines: readonly L[];
}

export interface TaskShownContext {
  readonly flow?: boolean;
  readonly derivedStatus?: string | null;
  readonly derived_status?: string | null;
}

export function taskShownOf(task: Task, state: RunState): TaskShown;
export function taskShownOf(
  task: Task,
  state: RunState,
  context: TaskShownContext,
): FlowTaskShown;
export function taskShownOf(
  task: Task,
  state: RunState,
  context?: TaskShownContext,
): FlowTaskShown {
  switch (task.state) {
    case "pending":
      return state === "running" ? "waiting" : "cancelled";
    case "started":
      return task.assignee?.human === true || task.kind === "human"
        ? "human"
        : "current";
    case "failed": {
      if (context !== undefined) {
        const isFlow = context.flow ?? task.step === null;
        const derived = context.derivedStatus ?? context.derived_status;
        if (
          isFlow &&
          ((derived != null && derived !== "blocked") ||
            (derived == null && state === "ended"))
        ) {
          return "handled";
        }
      }
      return "blocked";
    }
    case "interrupted":
      return "blocked";
    case "completed":
      return "reported";
    case "cancelled":
      return "cancelled";
  }
}

/** 내부 task key(`<step>#<n>` 또는 `<step>/agent#1`)를 화면 표시 글로 정리한다. `#1`은 생략하고 `#2`부터는 ` · #2`다. */
export function formatTaskKey(key: string): string {
  const slash = key.indexOf("/");
  const base = slash === -1 ? key : key.slice(0, slash);
  const hashTarget = base.includes("#") ? base : key;
  const at = hashTarget.lastIndexOf("#");
  if (at <= 0) return base;
  const step = base.includes("#") ? base.slice(0, at) : base;
  const n = Number(hashTarget.slice(at + 1));
  if (!Number.isInteger(n) || n < 1) return base;
  return n === 1 ? step : `${step} · #${n}`;
}

/** task key의 step 이름과 몇 번째인지. `implement#3`은 implement의 셋째다. 첫째와 flow key는 번호가 없다. */
export function taskName(task: Pick<Task, "step"> & { readonly key: string }): {
  readonly name: string;
  readonly ordinal: number | null;
} {
  if (task.step === null) {
    const base = task.key.split("/")[0] ?? task.key;
    const at = base.lastIndexOf("#");
    const n = at <= 0 ? Number.NaN : Number(base.slice(at + 1));
    if (Number.isInteger(n) && n >= 1) {
      return {
        name: base.slice(0, at),
        ordinal: n > 1 ? n : null,
      };
    }
    return { name: task.key, ordinal: null };
  }
  const at = task.key.lastIndexOf("#");
  const n = at < 0 ? Number.NaN : Number(task.key.slice(at + 1));
  return {
    name: task.step,
    ordinal: Number.isInteger(n) && n > 1 ? n : null,
  };
}

export interface TaskRow<T, L, S extends FlowTaskShown = TaskShown> {
  readonly task: T;
  readonly name: string;
  readonly ordinal: number | null;
  readonly shown: S;
  /** 이 task를 끝낸 report. 아직 없으면 undefined. */
  readonly report: L | undefined;
  /** 끝내지 않은 report(진행 메모). */
  readonly notes: readonly L[];
  /** 막힌 task의 이유 줄(넘기지 못함, stall, 재시작). */
  readonly notice: L | null;
}

/** 화면 순서: 시작한 순서, 아직 시작하지 않은 task는 그 뒤에 더한 순서다. flow의 primitive 하위 key(`step/agent#1`)는 뺀다. */
export function taskRows<T extends Task, L extends Line>(
  detail: Detail<T, L>,
): TaskRow<T, L, TaskShown>[];
export function taskRows<T extends Task, L extends Line>(
  detail: Detail<T, L>,
  context: TaskShownContext,
): TaskRow<T, L, FlowTaskShown>[];
export function taskRows<T extends Task, L extends Line>(
  detail: Detail<T, L>,
  context?: TaskShownContext,
): TaskRow<T, L, FlowTaskShown>[] {
  const top = detail.tasks.filter((task) => !task.key.includes("/"));
  const ordered = [...top].sort((a, b) => {
    if (a.started_at === null || b.started_at === null) {
      if (a.started_at !== b.started_at) return a.started_at === null ? 1 : -1;
      return a.seq - b.seq;
    }
    return a.started_at < b.started_at
      ? -1
      : a.started_at > b.started_at
        ? 1
        : a.seq - b.seq;
  });
  return ordered.map((task) => {
    const own = detail.lines.filter((line) => line.task === task.key);
    const reports = own.filter((line) => line.kind === "report");
    const report = reports.findLast(
      (line) => line.next !== undefined && line.next.length > 0,
    );
    const shown =
      context === undefined
        ? taskShownOf(task, detail.instance.state)
        : taskShownOf(task, detail.instance.state, context);
    const last = own.findLast(
      (line) =>
        line.kind === "not_handed" ||
        line.kind === "step_stalled" ||
        line.kind === "lophn_restarted",
    );
    return {
      task,
      ...taskName(task),
      shown,
      report,
      notes: reports.filter((line) => line.next?.length === 0),
      notice: shown === "blocked" ? (last ?? null) : null,
    };
  });
}

/** 사람 차례인 가장 나중 task. 없으면 null. */
export function turnOf<T extends Task, L extends Line>(
  detail: Detail<T, L>,
): T | null {
  if (detail.instance.state !== "running") return null;
  return (
    detail.tasks.findLast(
      (task) =>
        task.state === "started" &&
        (task.assignee?.human === true || task.kind === "human"),
    ) ?? null
  );
}
