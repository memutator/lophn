// session 하나의 활동이다(roadmap `session-activity.md`). 출처(GUI handle, TUI tracker, lophn ledger)가 확인한 사실을 이 모양으로 core에
// 보고하고, core가 session 기록(`ses_`)마다 하나로 접는다. 화면 상태(`running · waiting · idle · unknown`)는 이 값에서만 나온다.

// 메인 turn의 확인한 단계. 비었음을 확인하면 turn이 null이다.
export type ActivityTurnPhase = "running" | "waiting" | "stopping";

// 그 session에 귀속된 살아 있는 작업. `awaited`는 메인 turn이나 완료가 이 결과를 기다린다는 근거가 있을 때만 true다.
export type ActivityWork = {
  id: string;
  kind: "subagent" | "shell" | "monitor";
  awaited: boolean;
};

export type SessionActivity = {
  // 출처가 지금 상태를 알고 있나. false면 화면은 "상태 확인 중"(unknown)이다.
  known: boolean;
  turn: { phase: ActivityTurnPhase } | null;
  waiting_for: "approval" | "question" | null;
  work: readonly ActivityWork[];
};

export const UNKNOWN_ACTIVITY: SessionActivity = {
  known: false,
  turn: null,
  waiting_for: null,
  work: [],
};

export const IDLE_ACTIVITY: SessionActivity = {
  known: true,
  turn: null,
  waiting_for: null,
  work: [],
};

// 화면 한 칸에 쓰는 요약이다. 메인 turn이 끝났어도 subagent나 기다리는 작업이 돌면 running이다. 기다리지 않는 shell·monitor(dev server)만
// 남으면 idle이다(새 입력을 받는다). 무엇이 도는지는 `activityKind`와 작업 목록이 말한다.
export function activityState(
  activity: SessionActivity,
): "running" | "waiting" | "idle" | "unknown" {
  if (!activity.known) return "unknown";
  if (activity.waiting_for !== null || activity.turn?.phase === "waiting") {
    return "waiting";
  }
  if (activity.turn !== null) return "running";
  return activity.work.some((work) => work.kind === "subagent" || work.awaited)
    ? "running"
    : "idle";
}

// 표시 문구를 고르는 갈래다(`session-activity.md` "화면과 완료").
export function activityKind(
  activity: SessionActivity,
):
  | "working"
  | "waiting"
  | "stopping"
  | "subagent"
  | "command"
  | "monitoring"
  | "idle"
  | "unknown" {
  const state = activityState(activity);
  if (state === "unknown") return "unknown";
  if (state === "waiting") return "waiting";
  if (activity.turn?.phase === "stopping") return "stopping";
  if (activity.turn !== null) return "working";
  if (activity.work.some((work) => work.kind === "subagent")) return "subagent";
  if (activity.work.some((work) => work.awaited)) return "command";
  return activity.work.length > 0 ? "monitoring" : "idle";
}
