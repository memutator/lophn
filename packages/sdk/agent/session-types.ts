// session lifecycle의 값 모양이다. protocol/lophn-agent/session-lifecycle.ts의 `SessionInfo`·`SessionFilter`와 ReadSessionStatus 출력의 사본이다
// (SDK는 zod를 import하지 않는다). 필드가 바뀌면 같이 바꾼다.

export type SessionKind = "lophn" | "coding";
export type SessionState = "running" | "waiting" | "idle" | "unknown";

export type SessionInfo = {
  /** 대화 하나의 기록 id(`ses_…`)다. lophn 대화도 coding agent 대화도 같다. */
  session: string;
  kind: SessionKind;
  /** 그 대화의 agent. coding 대화는 내장 coding agent나 custom harness agent다. */
  agent: { handle: string; name: string; runtime: string };
  /** coding 대화의 harness(`claude`, `codex`, …). lophn 대화는 null이다. */
  harness: string | null;
  /** coding 대화의 지금 harness session id. 아직 모르면 null이고 lophn 대화도 null이다. */
  harness_session: string | null;
  /** home이면 null이다. */
  workspace: { kind: "project" | "app"; id: string } | null;
  title: string | null;
  state: SessionState;
  /** waiting일 때 무엇을 기다리나. */
  waiting_for: "approval" | "question" | null;
  last_active_at: string | null;
  spawned_by: string | null;
  /** session이 일하는 기본 폴더와 workspace 폴더 목록. */
  cwd: string | null;
  folders: string[];
  /** 이 대화가 지금 묶인 터미널 탭. 묶인 탭이 없으면 null이다. tab의 process는 환경 표지 `LOPHN_TERMINAL=<tab>`이다. shell_pid는 PTY shell의 pid이고 CLI 자신의 pid가 아니다. */
  terminal: {
    tab: string;
    shell_pid: number | null;
  } | null;
  /** workflow step이 넘겼거나 그 세션이 spawn으로 연 자식 세션이면 소속 workflow와 step. 아니면 null이다. */
  workflow?: {
    project: string;
    workflow: string;
    instance: string;
    step: string;
  } | null;
};

export type SessionFilter = {
  workspace?: { kind: "home" } | { kind: "project" | "app"; id: string };
  state?: SessionState;
  harness?: string;
  kind?: SessionKind;
};

/** `sessions.status`가 주는 session 하나의 token·비용·context 점유. */
export type SessionStatus = {
  session: string;
  title: string | null;
  model: unknown;
  context: { tokens: number; limit: number } | null;
  calls: number;
  turns: number;
  tokens: unknown;
  costs: {
    kind: string;
    currency: string | null;
    amount: string | null;
    calls: number;
  }[];
  provider: unknown;
};

export type SessionError = { code: string; message: string };
export type SessionResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: SessionError };

/** session 목록 갱신 신호의 event 이름이다(`subscribe("lophn", name, …)`). */
export const SESSION_EVENTS = [
  "session.started",
  "session.running",
  "session.waiting",
  "session.idle",
  "session.ended",
] as const;
