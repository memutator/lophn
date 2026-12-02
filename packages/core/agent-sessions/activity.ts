// session 기록(`ses_`)마다 활동을 하나로 접는 곳이다(roadmap `session-activity.md` 모델). GUI handle, TUI tracker, lophn ledger는 주인이
// 아니라 출처다: 자기가 확인한 사실을 `report`로 보고하고, 화면·attention·자리 식별은 `get`·`turnOf`만 읽는다. 메모리이고 core가 끝나면
// 사라진다(확정된 종료 결과는 기록이 저장한다).
import type { AcpState, AcpUpdate } from "../../protocol/acp/mod.ts";
import {
  type ActivityWork,
  IDLE_ACTIVITY,
  type SessionActivity,
} from "../../protocol/lophn-agent/session-activity.ts";

// 한 session을 여럿이 볼 때 앞의 것이 주 출처다: ACP handle(GUI 탭, 탭 없는 background 실행), 그다음 TUI tracker다. 둘 다 없으면 읽는 쪽이 lophn ledger
// (`activityOfLedger`)로 채운다. ledger는 이미 저장된 사실이라 따로 보고하지 않는다.
export const ACTIVITY_SOURCES = ["acp", "tui"] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];

export type SessionActivities = {
  // 그 출처가 지금 확인한 활동. null이면 그 출처는 이 session을 더 보지 않는다(handle이 닫혔다, 탭이 기록을 놓았다).
  report(
    session: string,
    source: ActivitySource,
    activity: SessionActivity | null,
  ): void;
  // 이 session이 지금 답하는 lophn turn. turn이 필요한 명령과 승인 gate가 자격에 turn이 없을 때 읽는다(자리 식별은 읽지 않는다).
  // 사람이 친 turn처럼 ledger turn 행이 없는 turn도 든다.
  turn(session: string, turn: string | null): void;
  // 그 turn이 끝났다. 어느 session의 것이든 지운다.
  endTurn(turn: string): void;
  get(session: string): SessionActivity | null;
  turnOf(session: string): string | null;
  onChange(listener: (session: string) => void): () => void;
};

export function createSessionActivities(): SessionActivities {
  const bySession = new Map<string, Map<ActivitySource, SessionActivity>>();
  const turns = new Map<string, string>();
  const listeners = new Set<(session: string) => void>();
  const changed = (session: string) => {
    for (const listener of listeners) listener(session);
  };
  const same = (a: SessionActivity | undefined, b: SessionActivity | null) =>
    JSON.stringify(a ?? null) === JSON.stringify(b);
  return {
    report(session, source, activity) {
      const sources = bySession.get(session) ?? new Map();
      if (same(sources.get(source), activity)) return;
      if (activity === null) sources.delete(source);
      else sources.set(source, activity);
      if (sources.size === 0) bySession.delete(session);
      else bySession.set(session, sources);
      changed(session);
    },
    turn(session, turn) {
      if ((turns.get(session) ?? null) === turn) return;
      if (turn === null) turns.delete(session);
      else turns.set(session, turn);
      changed(session);
    },
    endTurn(turn) {
      for (const [session, one] of turns) {
        if (one === turn) {
          turns.delete(session);
          changed(session);
        }
      }
    },
    get(session) {
      const sources = bySession.get(session);
      if (sources === undefined) return null;
      for (const source of ACTIVITY_SOURCES) {
        const found = sources.get(source);
        if (found !== undefined) return found;
      }
      return null;
    },
    turnOf: (session) => turns.get(session) ?? null,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// 활동을 바꿀 수 있는 ACP 갱신. 글 조각 같은 잦은 갱신마다 다시 접지 않는다.
const ACTIVITY_UPDATES: ReadonlySet<string> = new Set([
  "turn_started",
  "turn_resumed",
  "turn_ended",
  "approval_opened",
  "approval_closed",
  "question_asked",
  "question_resolved",
  "session_changed",
  "session_reset",
  "tasks_changed",
]);
export const acpChangesActivity = (update: AcpUpdate) =>
  ACTIVITY_UPDATES.has(update.type) ||
  (update.type === "tool_started" && update.item.detail?.kind === "subagent") ||
  (update.type === "tool_ended" && update.detail?.kind === "subagent") ||
  (update.type === "tool_detail_changed" && update.detail.kind === "subagent");

// GUI handle(ACP)이 아는 사실. 기다린다는 근거(`awaited`)를 주는 adapter가 아직 없어 모든 작업이 false다(harness별 근거는
// `project-docs/architecture/workspace-session.md` 22의 표).
export function activityOfAcp(state: AcpState): SessionActivity {
  const phase = state.turn?.phase;
  const waiting_for =
    state.pending.approval !== null
      ? "approval"
      : state.pending.question !== null
        ? "question"
        : null;
  // subagent tool 줄은 adapter의 작업 id(`child`, 없으면 줄 id)로 세고, 같은 id의 `tasks` 항목은 그 줄과 같은 작업이다.
  const work = new Map<string, ActivityWork>();
  const seen = new Set<string>();
  for (const item of state.items) {
    if (item.kind !== "tool" || item.detail?.kind !== "subagent") continue;
    seen.add(item.id);
    if (item.detail.child !== null) seen.add(item.detail.child);
    if (item.detail.state !== "running") continue;
    const id = item.detail.child ?? item.id;
    work.set(id, { id, kind: "subagent", awaited: false });
  }
  for (const task of state.tasks) {
    if (task.state !== "running" || seen.has(task.id)) continue;
    work.set(task.id, {
      id: task.id,
      kind:
        task.kind === "agent"
          ? "subagent"
          : task.kind === "shell"
            ? "shell"
            : "monitor",
      awaited: false,
    });
  }
  return {
    // handle이 session도 turn도 아직 모르면 상태를 확인하지 못한 것이다.
    known: state.session !== null || state.turn !== null,
    turn:
      phase === "working"
        ? { phase: "running" }
        : phase === "waiting"
          ? { phase: "waiting" }
          : null,
    waiting_for,
    work: [...work.values()],
  };
}

// TUI tracker가 hook으로 아는 사실. child는 확인한 subagent다.
export function activityOfTracker(entry: {
  heard: boolean;
  running: boolean;
  waiting: boolean;
  children: readonly string[];
}): SessionActivity {
  return {
    known: entry.heard || entry.waiting,
    turn: entry.waiting
      ? { phase: "waiting" }
      : entry.running
        ? { phase: "running" }
        : null,
    waiting_for: entry.waiting ? "approval" : null,
    work: entry.children.map((id) => ({ id, kind: "subagent", awaited: true })),
  };
}

// 읽는 쪽의 한 길: 탭이 보고한 활동이 있으면 그것, 없으면 lophn ledger의 사실이다.
export function readActivity(
  activities: Pick<SessionActivities, "get">,
  session: string,
  ledger: () => Parameters<typeof activityOfLedger>[0],
): SessionActivity {
  return activities.get(session) ?? activityOfLedger(ledger());
}

// lophn ledger가 아는 사실(`sessionStateOf`의 결과).
export function activityOfLedger(derived: {
  state: "running" | "waiting" | "idle";
  waiting_for: "approval" | "question" | null;
}): SessionActivity {
  if (derived.state === "idle") return IDLE_ACTIVITY;
  return {
    known: true,
    turn: { phase: derived.state === "waiting" ? "waiting" : "running" },
    waiting_for: derived.waiting_for,
    work: [],
  };
}
