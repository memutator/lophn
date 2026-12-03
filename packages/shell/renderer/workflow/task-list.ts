// Run 화면의 task 목록: task마다 맡은 쪽(그때 적은 agent), 상태, 결과, session, 기다리는 것. 같이 시작한 갈래는 한 묶음이고,
// 마지막 task 뒤에는 선언의 기본 길(step마다 첫 next)이 아직 오지 않은 자리로 선다.
import type {
  WorkflowInstanceDetailView,
  WorkflowLineView,
  WorkflowSessionNodeView,
  WorkflowTaskState,
  WorkflowTaskView,
} from "../workspace/source.ts";
import type { TaskAccount } from "./account-text.ts";
import {
  hasFlowExecution,
  type Now,
  type StepCell,
  stepCell,
  type Who,
  whoOf,
} from "./model.ts";
import { type FlowTaskShown, type TaskRow, taskRows } from "./rules.ts";

type Detail = WorkflowInstanceDetailView;
type Line<K extends WorkflowLineView["kind"]> = Extract<
  WorkflowLineView,
  { kind: K }
>;

export interface TaskEntry
  extends TaskRow<WorkflowTaskView, WorkflowLineView, FlowTaskShown> {
  /** 그때 맡은 쪽(사람 task면 사람과 같이 일한 agent). 아직 맡은 쪽이 없으면 정의의 참가자다. */
  readonly cell: StepCell;
  /** 이 task의 session이 쓰도록 지정한 계정. 지정하지 않았으면(그때 쓰는 계정을 따른다) null이다. */
  readonly account: TaskAccount | null;
  /** 이 task를 받은 이 컴퓨터의 session. */
  readonly session: string | null;
  /** 이 task의 session과 그 session이 띄운 팀원. */
  readonly sessions: readonly WorkflowSessionNodeView[];
  readonly refs: readonly string[];
  /** 결과 요약(끝낸 report가 없을 때 flow task의 output). */
  readonly summary: string | undefined;
  readonly error: string | undefined;
  /** 기다리는 task 가운데 아직 끝나지 않은 것. */
  readonly waitingFor: readonly {
    readonly task: string;
    readonly state: WorkflowTaskState;
  }[];
  /** 끝낸 report가 가리켰는데 task가 생기지 않은 step(옛 run이 기다리다 버린 것). */
  readonly notStarted: readonly string[];
  /** 다른 컴퓨터로 넘긴 task의 그 컴퓨터와 전달 상태. */
  readonly remote: {
    readonly computer: string;
    readonly delivery: "pending" | "unknown" | "held" | "running" | null;
    readonly turnEnded: boolean;
  } | null;
}

function summaryOf(output: unknown): string | undefined {
  if (
    output !== null &&
    typeof output === "object" &&
    "summary" in output &&
    typeof (output as { summary?: unknown }).summary === "string" &&
    (output as { summary: string }).summary.trim() !== ""
  ) {
    return (output as { summary: string }).summary;
  }
  return undefined;
}

// 그때 적은 맡은 쪽으로 Who를 만든다. 지금 참가자 표가 아니라 task 기록이 정본이다.
function cellOf(
  detail: Detail,
  task: WorkflowTaskView,
  agent: string | null,
): StepCell {
  const { participants, steps } = detail.instance;
  const def = steps.find((step) => step.name === task.step);
  const recorded: Who | null =
    task.assignee !== null
      ? {
          kind: "agent",
          handle: task.assignee.participant.agent,
          participant: task.assignee.participant,
        }
      : agent !== null
        ? { kind: "agent", handle: agent, participant: { agent } }
        : null;
  if (task.assignee?.human === true || task.kind === "human") {
    return {
      name: task.key,
      who: { kind: "human" },
      with:
        recorded ?? (def?.with == null ? null : whoOf(participants, def.with)),
    };
  }
  if (recorded !== null) return { name: task.key, who: recorded, with: null };
  if (def !== undefined)
    return { ...stepCell(participants, def), name: task.key };
  return { name: task.key, who: { kind: "program" }, with: null };
}

// 시작한 task는 그때 적은 맡은 쪽의 계정이 정본이다. flow step은 자기 대신 하위 primitive(`review/agent#1`)에 맡은 쪽을 적으므로
// 그것을 본다. 아직 시작하지 않은 task는 선언의 step(flow는 key가 step 이름), 그다음 참가자의 것이다.
function accountOf(detail: Detail, task: WorkflowTaskView): TaskAccount | null {
  const { participants, steps } = detail.instance;
  const def = steps.find((step) => step.name === (task.step ?? task.key));
  const by = def === undefined ? undefined : participants[def.by];
  const children =
    task.assignee === null
      ? detail.tasks
          .filter((t) => t.key.startsWith(`${task.key}/`))
          .map((t) => t.assignee?.participant)
      : [];
  const sources = [
    task.assignee?.participant,
    ...children,
    ...(task.assignee === null
      ? [def, by !== undefined && "agent" in by ? by : undefined]
      : []),
  ];
  for (const source of sources) {
    if (source?.harness_account !== undefined) {
      return { kind: "harness", ref: source.harness_account };
    }
    if (source?.credential !== undefined) {
      return { kind: "provider", ref: source.credential };
    }
  }
  return null;
}

// session은 그 session을 맡은 가장 나중 task에 붙는다. 팀원(spawned_by)은 부모를 따른다. 편집용 lophn session은 빼고 어디에도 붙지 않으면 rest다.
function sessionsOf(
  detail: Detail,
  tasks: readonly WorkflowTaskView[],
): {
  readonly byTask: ReadonlyMap<string, WorkflowSessionNodeView[]>;
  readonly rest: WorkflowSessionNodeView[];
} {
  const editor = detail.instance.editor_session ?? null;
  const nodes = (detail.sessions ?? []).filter((n) => n.session !== editor);
  const byId = new Map(nodes.map((node) => [node.session, node]));
  const owner = new Map<string, string>();
  for (const task of tasks) {
    if (task.handle_ref !== null) owner.set(task.handle_ref, topKey(task.key));
  }
  const ownerOf = (node: WorkflowSessionNodeView): string | undefined => {
    const seen = new Set<string>();
    let at: WorkflowSessionNodeView | undefined = node;
    while (at !== undefined && !seen.has(at.session)) {
      seen.add(at.session);
      const found = owner.get(at.session);
      if (found !== undefined) return found;
      at = at.parent === null ? undefined : byId.get(at.parent);
    }
    return undefined;
  };
  const byTask = new Map<string, WorkflowSessionNodeView[]>();
  const rest: WorkflowSessionNodeView[] = [];
  for (const node of nodes) {
    const key = ownerOf(node);
    if (key === undefined) rest.push(node);
    else byTask.set(key, [...(byTask.get(key) ?? []), node]);
  }
  return { byTask, rest };
}

// flow의 primitive 하위 key(`review/agent#1`)는 그 step task에 붙는다.
const topKey = (key: string) => key.split("/")[0]!;

export function taskEntries(detail: Detail): {
  readonly entries: TaskEntry[];
  readonly rest: WorkflowSessionNodeView[];
} {
  const { byTask, rest } = sessionsOf(detail, detail.tasks);
  const sessionAgent = new Map(
    (detail.sessions ?? []).map((node) => [node.session, node.agent]),
  );
  const rows = taskRows(detail, {
    flow: hasFlowExecution(detail),
    derivedStatus: detail.derived_status,
  });
  const entries = rows.map((row): TaskEntry => {
    const { task } = row;
    // flow task는 맡은 쪽 기록이 없다. 자기나 하위 primitive가 연 session의 agent가 맡은 쪽이다.
    const handles = [
      task.handle_ref,
      ...detail.tasks
        .filter((t) => t.key.startsWith(`${task.key}/`))
        .map((t) => t.handle_ref),
    ].filter((ref): ref is string => ref !== null);
    const session = handles.find((ref) => ref.startsWith("ses_")) ?? null;
    const agent = session === null ? null : (sessionAgent.get(session) ?? null);
    const refs = new Set<string>();
    const output = task.output as { refs?: unknown } | null;
    if (Array.isArray(output?.refs)) {
      for (const ref of output.refs) if (typeof ref === "string") refs.add(ref);
    }
    for (const line of detail.lines) {
      if (line.kind === "report" && line.task === task.key) {
        for (const ref of line.refs ?? []) refs.add(ref);
      }
    }
    const handed = detail.lines.findLast(
      (line): line is Line<"handed"> =>
        line.kind === "handed" && line.task === task.key,
    );
    const call = handed?.remote ?? null;
    const remote =
      call === null
        ? null
        : {
            computer: call.computer,
            delivery:
              detail.remote_steps.find((item) => item.call === call.call)
                ?.delivery ?? null,
            turnEnded:
              detail.lines.findLast(
                (line) => line.kind === "report" && line.task === task.key,
              )?.by.kind === "remote_lophn",
          };
    const waitingFor = task.after.flatMap((key) => {
      const dep = detail.tasks.find((t) => t.key === key);
      return dep === undefined ||
        dep.state === "completed" ||
        dep.state === "cancelled"
        ? []
        : [{ task: key, state: dep.state }];
    });
    const notStarted =
      row.report?.kind === "report"
        ? row.report.next.filter(
            (step) =>
              step !== "end" &&
              !detail.tasks.some(
                (t) => t.step === step && t.after.includes(task.key),
              ),
          )
        : [];
    return {
      ...row,
      cell: cellOf(detail, task, agent),
      account: accountOf(detail, task),
      session,
      sessions: byTask.get(task.key) ?? [],
      refs: [...refs],
      summary: row.report === undefined ? summaryOf(task.output) : undefined,
      error:
        task.error === null ||
        (row.shown !== "blocked" && row.shown !== "handled")
          ? undefined
          : task.error.message.trim() === ""
            ? task.error.reason
            : task.error.message,
      waitingFor,
      notStarted,
      remote,
    };
  });
  return { entries, rest };
}

const sameAfter = (a: TaskEntry, b: TaskEntry) =>
  a.task.after.length === b.task.after.length &&
  a.task.after.every((key) => b.task.after.includes(key));

const overlaps = (a: TaskEntry, b: TaskEntry) => {
  if (a.task.started_at === null || b.task.started_at === null) return false;
  const aEnd = a.task.finished_at ?? "￿";
  const bEnd = b.task.finished_at ?? "￿";
  return a.task.started_at < bEnd && b.task.started_at < aEnd;
};

/**
 * 같이 시작한 갈래를 묶는다(길이가 2 이상인 묶음이 병렬이다). YAML task는 기다린 것(after)이 같은 이웃끼리다: 한 report가 낸
 * 갈래나 같은 task 뒤에 더한 task들. 시간이 겹쳤다고 묶지 않는다(오래 도는 사람 task 하나가 run 전체를 묶는다).
 * flow task는 after가 없어 실행 시간이 겹친 이웃끼리 묶는다.
 */
export function taskGroups(
  detail: Detail,
  entries: readonly TaskEntry[],
): TaskEntry[][] {
  const flow = hasFlowExecution(detail);
  const groups: TaskEntry[][] = [];
  for (const entry of entries) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    const together =
      group !== undefined &&
      last !== undefined &&
      entry.task.started_at !== null &&
      last.task.started_at !== null &&
      (flow
        ? group.some((member) => overlaps(member, entry))
        : sameAfter(last, entry) &&
          (entry.task.after.length > 0 ||
            last.task.started_at === entry.task.started_at));
    if (together) group.push(entry);
    else groups.push([entry]);
  }
  return groups;
}

/**
 * 아직 오지 않은 기본 길: 가장 나중에 시작한 열린 task(없으면 가장 나중 task)의 step에서 첫 next를 따라 end나 이미 지난
 * step까지. 도는 YAML run에만 있다. 정해진 일이 아니라 선언이 가리키는 방향이다.
 */
export function upcomingOf(
  detail: Detail,
  entries: readonly TaskEntry[],
): StepCell[] {
  if (detail.instance.state !== "running" || hasFlowExecution(detail)) {
    return [];
  }
  const { steps, participants } = detail.instance;
  const open = entries.filter(
    (entry) =>
      entry.shown === "current" ||
      entry.shown === "human" ||
      entry.shown === "blocked" ||
      entry.shown === "waiting",
  );
  const base = open.at(-1) ?? entries.at(-1);
  if (base === undefined || base.task.step === null) return [];
  const seen = new Set([base.task.step]);
  const out: StepCell[] = [];
  let at = steps.find((step) => step.name === base.task.step);
  for (;;) {
    const next = at?.next[0];
    if (next === undefined || next === "end" || seen.has(next)) break;
    seen.add(next);
    at = steps.find((step) => step.name === next);
    if (at === undefined) break;
    out.push(stepCell(participants, at));
  }
  return out;
}

/** task 하나의 한 장. 기다리거나 끝난 task는 없다. */
export function nowOfTask(entry: TaskEntry, label: string): Now | null {
  const { task } = entry;
  if (entry.shown === "blocked") {
    const line = entry.notice;
    return {
      kind: "blocked",
      line:
        line?.kind === "not_handed" ||
        line?.kind === "step_stalled" ||
        line?.kind === "lophn_restarted"
          ? line
          : null,
      task: task.key,
      session: entry.session,
    };
  }
  if (entry.shown === "human") {
    if (task.step === null) {
      return {
        kind: "human_checkpoint",
        key: task.key,
        session: entry.session,
      };
    }
    return {
      kind: "human",
      step: label,
      who: entry.cell.with ?? entry.cell.who,
      session: entry.session,
    };
  }
  if (entry.shown !== "current") return null;
  if (entry.remote !== null) {
    return {
      kind: "remote",
      step: label,
      who: entry.cell.who,
      ...entry.remote,
    };
  }
  if (entry.cell.who.kind === "program")
    return { kind: "program", step: label };
  return {
    kind: "working",
    step: label,
    who: entry.cell.who,
    session: entry.session,
  };
}
