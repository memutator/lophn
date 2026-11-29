// 사람이 본 사고를 새 모양으로 다시 돈 run: design(사람과 planner) 동안 planner가 조사를 다시 돌리고, 화면 밖 구현은 늘 하던
// builder에게, 화면 구현은 다른 agent(Claude Code Opus)에게 따로 맡겼다. 두 구현 갈래가 각자 review로 되돌아오고, 화면 갈래의
// land는 그 갈래를 맡은 agent가 한다. 마지막에 planner가 두 land와 docs 뒤에 release를 더했다(아직 기다린다).
// 16개 task로 Run 화면의 긴 목록, 같은 step의 여러 번, 같이 시작한 갈래, 기다리는 task, 취소한 task를 본다.
import type {
  WorkflowInstanceDetailView,
  WorkflowInstanceView,
  WorkflowLineView,
  WorkflowSessionNodeView,
  WorkflowTaskState,
  WorkflowTaskView,
} from "./source.ts";

const PROJECT = "prj_01h455vb4pex5v6nkc6gd5fd00";
const INSTANCE = "wfi_01h455vb4pex5v6nkc6gd5fd16";
const NOW = new Date("2026-10-22T09:30:00.000Z");
const at = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60_000).toISOString();
const ses = (n: number) => `ses_01h455vb4pex5v6nkc6gd5f${String(40 + n)}`;

const PARTICIPANTS = {
  me: { kind: "human" },
  planner: { agent: "lophn" },
  researcher: { agent: "antigravity", workspace: { project: "harness-lab" } },
  builder: { agent: "builder-neon" },
  // reviewer의 session은 이름 붙인 provider 계정으로 고정해 돈다(Run 화면의 계정 표시).
  reviewer: { agent: "reviewer", credential: "Work" },
} as const;

const step = (
  name: string,
  by: string,
  next: string[],
  extra: { with?: string } = {},
) => ({
  name,
  by,
  with: extra.with ?? null,
  prompt: "",
  in: "",
  out: "",
  next,
});

const instance: WorkflowInstanceView = {
  id: INSTANCE,
  project: PROJECT,
  workflow: "feature-build",
  title: "git worktree support",
  input:
    "Add git worktree support: research the screens, design with me, then build, review and land.",
  state: "running",
  participants: PARTICIPANTS,
  steps: [
    step("research", "researcher", ["design"]),
    step("design", "me", ["implement", "research", "end"], {
      with: "planner",
    }),
    step("implement", "builder", ["review", "design"]),
    step("review", "reviewer", ["land", "implement"]),
    step("land", "builder", ["end"]),
    step("docs", "planner", ["end"]),
    step("release", "planner", ["end"]),
  ],
  overridden: true,
  started_by: { kind: "user" },
  created_at: at(300),
  finished_at: null,
};

type Spec = {
  readonly key: string;
  readonly step: string;
  readonly role: string;
  readonly agent: string;
  readonly human?: boolean;
  readonly after?: readonly string[];
  readonly state: WorkflowTaskState;
  readonly start: number | null;
  readonly end?: number;
  readonly session: number | null;
  readonly result?: string;
  readonly next?: readonly string[];
  /** `--by`로 고른 agent이거나 그 갈래에서 이어받았다. */
  readonly override?: boolean;
  /** planner가 run 중에 `lophn workflow add`로 더했다. */
  readonly added?: { readonly at: number; readonly text?: string };
};

const SPECS: readonly Spec[] = [
  {
    key: "research#1",
    step: "research",
    role: "researcher",
    agent: "antigravity",
    state: "completed",
    start: 300,
    end: 280,
    session: 1,
    result:
      "Six tools compared. Worktrees per task are the norm; two keep one per branch. Report in _report/git-worktree/README.md.",
    next: ["design"],
  },
  {
    key: "design#1",
    step: "design",
    role: "planner",
    agent: "lophn",
    human: true,
    after: ["research#1"],
    state: "started",
    start: 279,
    session: 2,
  },
  {
    key: "research#2",
    step: "research",
    role: "researcher",
    agent: "antigravity",
    state: "completed",
    start: 250,
    end: 231,
    session: 3,
    added: { at: 250, text: "Screens only: how each tool shows a worktree." },
    result: "Screens compared: four show the worktree in the tab title.",
    next: ["design"],
  },
  {
    key: "implement#1",
    step: "implement",
    role: "builder",
    agent: "builder-neon",
    state: "completed",
    start: 245,
    end: 200,
    session: 4,
    added: { at: 245, text: "The non-UI part: core, CLI and the ledger." },
    result: "Core and CLI done; tests for the worktree registry pass.",
    next: ["review"],
  },
  {
    key: "implement#2",
    override: true,
    step: "implement",
    role: "builder",
    agent: "claude-opus",
    state: "completed",
    start: 244,
    end: 190,
    session: 5,
    added: { at: 244, text: "The UI part: tab title, sidebar and the picker." },
    result: "Tab title, sidebar badge and the worktree picker are in.",
    next: ["review"],
  },
  {
    key: "design#2",
    step: "design",
    role: "planner",
    agent: "lophn",
    human: true,
    after: ["research#2"],
    state: "completed",
    start: 231,
    end: 226,
    session: 2,
    result: "Folded the screen research into the design notes.",
    next: ["end"],
  },
  {
    key: "research#3",
    step: "research",
    role: "researcher",
    agent: "antigravity",
    state: "cancelled",
    start: 228,
    end: 227,
    session: 6,
    added: { at: 228, text: "Licensing of the bundled git." },
  },
  {
    key: "review#1",
    step: "review",
    role: "reviewer",
    agent: "reviewer",
    after: ["implement#1"],
    state: "completed",
    start: 200,
    end: 186,
    session: 7,
    result:
      "Two bugs: the registry leaks a lock on error, and remove ignores dirty trees.",
    next: ["implement"],
  },
  {
    key: "review#2",
    step: "review",
    role: "reviewer",
    agent: "reviewer",
    after: ["implement#2"],
    state: "completed",
    start: 190,
    end: 181,
    session: 8,
    result: "The picker loses focus after create. Otherwise fine.",
    next: ["implement"],
  },
  {
    key: "implement#3",
    step: "implement",
    role: "builder",
    agent: "builder-neon",
    after: ["review#1"],
    state: "completed",
    start: 186,
    end: 170,
    session: 9,
    result: "Fixed the lock leak and the dirty-tree check.",
    next: ["review"],
  },
  {
    key: "implement#4",
    override: true,
    step: "implement",
    role: "builder",
    agent: "claude-opus",
    after: ["review#2"],
    state: "completed",
    start: 181,
    end: 168,
    session: 10,
    result: "Focus returns to the list after create.",
    next: ["review"],
  },
  {
    key: "review#3",
    step: "review",
    role: "reviewer",
    agent: "reviewer",
    after: ["implement#3"],
    state: "completed",
    start: 170,
    end: 160,
    session: 11,
    result: "Approved.",
    next: ["land"],
  },
  {
    key: "review#4",
    step: "review",
    role: "reviewer",
    agent: "reviewer",
    after: ["implement#4"],
    state: "completed",
    start: 168,
    end: 150,
    session: 12,
    result: "Approved. Docs need the new picker.",
    next: ["land", "docs"],
  },
  {
    key: "land#1",
    step: "land",
    role: "builder",
    agent: "builder-neon",
    after: ["review#3"],
    state: "completed",
    start: 160,
    end: 140,
    session: 13,
    result: "Landed core and CLI as 0.23.190.",
    next: ["end"],
  },
  {
    key: "land#2",
    override: true,
    step: "land",
    role: "builder",
    agent: "claude-opus",
    after: ["review#4"],
    state: "started",
    start: 150,
    session: 14,
  },
  {
    key: "docs#1",
    step: "docs",
    role: "planner",
    agent: "lophn",
    after: ["review#4"],
    state: "completed",
    start: 150,
    end: 120,
    session: 15,
    result: "Updated the worktree guide with the picker.",
    next: ["end"],
  },
  {
    key: "release#1",
    step: "release",
    role: "planner",
    agent: "lophn",
    after: ["land#1", "land#2", "docs#1"],
    state: "pending",
    start: null,
    session: null,
    added: { at: 118, text: "Write the release note once both lands are in." },
  },
];

const tasks: WorkflowTaskView[] = SPECS.map((spec, index) => ({
  instance: INSTANCE,
  key: spec.key,
  seq: index + 1,
  kind: spec.human === true ? "human" : "agent",
  step: spec.step,
  assignee: {
    role: spec.role,
    participant: { agent: spec.agent },
    human: spec.human === true,
    override: spec.override === true,
  },
  after: spec.after ?? [],
  wait: "all",
  state: spec.state,
  handle_ref: spec.session === null ? null : ses(spec.session),
  input: spec.added?.text ?? null,
  output: spec.result === undefined ? null : { summary: spec.result },
  error:
    spec.state === "cancelled"
      ? { reason: "cancelled", message: "cancelled by an edit" }
      : null,
  added_at: at(spec.added?.at ?? spec.start ?? 0),
  started_at: spec.start === null ? null : at(spec.start),
  finished_at: spec.end === undefined ? null : at(spec.end),
}));

// 줄은 시각 순이다: 더한 edit, 넘김, report, 취소.
const events: {
  minutes: number;
  order: number;
  line: Omit<WorkflowLineView, "seq">;
}[] = [];
const push = (
  minutes: number,
  order: number,
  line: Omit<WorkflowLineView, "seq">,
) => events.push({ minutes, order, line });
const base = { instance: INSTANCE } as const;
push(300, 0, {
  ...base,
  at: at(300),
  by: { kind: "user" },
  kind: "started",
  step: "research",
  text: instance.input,
} as Omit<WorkflowLineView, "seq">);
SPECS.forEach((spec, index) => {
  if (spec.added !== undefined) {
    push(spec.added.at, index * 4, {
      ...base,
      at: at(spec.added.at),
      by: { kind: "agent", session: ses(2) },
      kind: "edit",
      op: "add_task",
      step: spec.step,
      task: spec.key,
      detail: { op: "add_task", step: spec.step },
    } as Omit<WorkflowLineView, "seq">);
  }
  if (spec.start !== null && spec.session !== null) {
    push(spec.start, index * 4 + 1, {
      ...base,
      at: at(spec.start),
      by: { kind: "lophn" },
      kind: "handed",
      step: spec.step,
      task: spec.key,
      participant: spec.role,
      receiver: ses(spec.session),
      human_turn: spec.human === true,
      cause:
        spec.added !== undefined
          ? "edit"
          : spec.after === undefined
            ? "start"
            : "report",
      session: spec.key === "design#2" ? "same" : "new",
    } as Omit<WorkflowLineView, "seq">);
  }
  if (
    spec.end !== undefined &&
    spec.result !== undefined &&
    spec.session !== null
  ) {
    push(spec.end, index * 4 + 2, {
      ...base,
      at: at(spec.end),
      by: { kind: "agent", session: ses(spec.session) },
      kind: "report",
      step: spec.step,
      task: spec.key,
      text: spec.result,
      next: spec.next ?? ["end"],
      session: "new",
    } as Omit<WorkflowLineView, "seq">);
  }
  if (spec.state === "cancelled" && spec.end !== undefined) {
    push(spec.end, index * 4 + 3, {
      ...base,
      at: at(spec.end),
      by: { kind: "agent", session: ses(2) },
      kind: "edit",
      op: "cancel_task",
      step: null,
      task: spec.key,
      detail: { op: "cancel_task", task: spec.key },
    } as Omit<WorkflowLineView, "seq">);
  }
});
const lines: WorkflowLineView[] = events
  .sort((a, b) => b.minutes - a.minutes || a.order - b.order)
  .map(
    (event, index) =>
      ({ ...event.line, seq: String(index + 1) }) as WorkflowLineView,
  );

const sessions: WorkflowSessionNodeView[] = SPECS.flatMap((spec) =>
  spec.session === null || spec.key === "design#2"
    ? []
    : [
        {
          session: ses(spec.session),
          parent: null,
          agent: spec.agent,
          workspace: { kind: "project" as const, id: PROJECT },
          step: spec.step,
          state:
            spec.state === "started"
              ? spec.human === true
                ? ("idle" as const)
                : ("running" as const)
              : ("idle" as const),
          waiting_for: null,
          last_assistant_preview: spec.result ?? null,
          last_error: null,
        },
      ],
);

const last_reports: Record<string, WorkflowLineView> = {};
for (const line of lines) {
  if (line.kind === "report") last_reports[line.step] = line;
}

/** 16개 task의 run. 사람 차례(design)가 오래 열려 있고 화면 갈래의 land가 돌며 release가 기다린다. */
export const FAKE_INCIDENT_RUN: WorkflowInstanceDetailView = {
  instance,
  derived_status: "needs_you",
  last_reports,
  lines,
  tasks,
  remote_steps: [],
  sessions,
};
