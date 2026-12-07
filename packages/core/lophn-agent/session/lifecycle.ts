// session lifecycle: 앱이 보는 session의 목록, 상태 event, 멈추기. session의 상태는 `state.ts` 한 곳이 정한다.
// 목록은 대화 기록(ledger의 sessions 표) 하나가 한 줄이다. 터미널 탭이 그 기록을 쥐고 있으면(메모리의 tracker와 GUI handle이 아는 것)
// 그 탭의 상태와 `terminal`이 얹힌다(`SessionInfo`). event는 agent event(turn·요청·질문·session 시작과 끝)가 올 때 상태를 다시 파생해
// 바뀌었으면 낸다. 탭에서 도는 대화의 상태 event는 탭 report가 낸다(탭의 turn은 ledger의 turn이 아니다).
// 같은 agent event에서 대화 event(turn·받은 메시지·tool call·권한 물음·질문·compact, `conversation-events.ts`)도 낸다.
import { err, ok, type Result } from "../../../base/mod.ts";
import type { AgentEvent } from "../../../protocol/events/agent.ts";
import type { LophnEventName } from "../../../protocol/events/lophn.ts";
import { activityState } from "../../../protocol/lophn-agent/session-activity.ts";
import {
  type SessionEventName,
  type SessionInfo,
  sessionWorkflowOriginSchema,
  type TerminalSessionReport,
} from "../../../protocol/lophn-agent/session-lifecycle.ts";
import type { Workspace } from "../../../protocol/lophn-agent/workspaces.ts";
import type { Sql } from "../../../protocol/server/mod.ts";
import {
  readActivity,
  type SessionActivities,
} from "../../agent-sessions/activity.ts";
import {
  CONVERSATION_AGENT_EVENTS,
  conversationEventOf,
} from "./conversation-events.ts";
import { SESSION_COLUMNS, sessionRowOf } from "./model.ts";
import { sessionStateOf } from "./state.ts";

// 상태를 다시 파생할 agent event. turn·요청·질문이 상태를 움직이고 시작·끝이 session의 있음을 움직인다.
export const LIFECYCLE_AGENT_EVENTS = [
  "SessionStarted",
  "SessionEnded",
  "TurnStarted",
  "TurnEnded",
  "TurnResumed",
  "TurnRequestOpened",
  "TurnRequestClosed",
  "QuestionAsked",
  "QuestionResolved",
] as const;

export type SessionFilter = {
  workspace?: Workspace | { kind: "home" };
  state?: SessionInfo["state"];
  harness?: string;
  kind?: SessionInfo["kind"];
};

export type LifecycleDeps = {
  sql: Pick<Sql, "get" | "all">;
  agent(agent: string): { handle: string; name: string; runtime: string };
  // harness runtime 이름(`claude-code`)을 터미널 coding agent와 같은 harness id(`claude`)로 바꾼다.
  harnessId(runtime: string): string;
  // coding 대화의 지금 harness session id(사슬의 마지막 고리). 없으면 null.
  harnessSession(session: string): string | null;
  waits(session: string): { approval: boolean; question: boolean };
  // session 기록마다 접은 활동. 탭(GUI·TUI)이 쥔 대화는 여기서 상태를 읽는다.
  activities: Pick<SessionActivities, "get">;
  // lophn·harness session의 기본 폴더와 workspace 폴더 목록.
  folders(session: string): { cwd: string | null; folders: string[] };
  emit(name: SessionEventName, info: SessionInfo): void;
  // lophn의 event를 구독하겠다고 선언한 앱이 있나. 없으면 session 한 줄을 만들지도 않는다.
  anySubscriber(): boolean;
  // 대화 event(turn, 받은 메시지, tool call, 권한 물음, 질문, compact)를 낸다. 보이는 범위와 schema 검사는 port가 한다.
  publishLophn(event: LophnEventName, payload: unknown): void;
  // 터미널 탭의 끊기 key를 보낸다. key가 없는 harness는 unavailable이다.
  interruptTerminal(tab: string): Promise<Result<void>>;
  // 도는 turn을 멈춘다(StopTurn).
  stopTurn(turn: string, stateSeq: string): Promise<Result<void>>;
  // 앱이 멈췄음을 사람이 볼 수 있게 남긴다.
  recordAppStop(
    app: string,
    session: string,
    title: string | null,
  ): Promise<void>;
};

const LAST_ACTIVE = `(select max(coalesce(t.finished_at, t.started_at)) from turns t
  where t.session = sessions.id) as last_active_at`;

function workspaceOfRow(row: Record<string, unknown>): Workspace | null {
  const kind = row["workspace_kind"];
  const id = row["workspace_id"];
  return typeof kind === "string" && typeof id === "string"
    ? ({ kind, id } as Workspace)
    : null;
}

function workflowOfRow(raw: string | null): SessionInfo["workflow"] {
  if (raw === null) return null;
  try {
    // `open`(desk에 탭으로 모을지)은 화면만 쓴다. 앱에는 소속(instance·step)만 준다.
    const { open: _open, ...origin } = JSON.parse(raw) as Record<
      string,
      unknown
    >;
    const parsed = sessionWorkflowOriginSchema.safeParse(origin);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function createSessionLifecycle(deps: LifecycleDeps) {
  // 기록(`ses_`)이 있는 탭의 coding agent. 기록마다 지금 쥔 탭 하나다.
  const terminals = new Map<string, TerminalSessionReport>();
  // 마지막으로 낸 상태. event를 상태가 바뀔 때만 내려고 쥔다. 처음 보는 session의 앞 상태는 idle이다.
  const known = new Map<string, SessionInfo>();
  // ToolCallEnded에는 tool 이름이 없어 ToolCallStarted에서 쥔다. TurnEnded·SessionEnded에서 남은 것을 지운다.
  const toolCalls = new Map<
    string,
    { tool: string; session: string; turn: string }
  >();

  function infoOfRow(raw: Record<string, unknown>): SessionInfo {
    const row = sessionRowOf(raw as never);
    const described = deps.agent(row.agent);
    const active = raw["last_active_at"];
    const where = deps.folders(row.id);
    // 탭이 쥔 대화는 탭이 보고한 활동이 상태다(TUI의 turn은 ledger의 turn이 아니다). 없으면 ledger다.
    const tab = terminals.get(row.id);
    const activity = readActivity(deps.activities, row.id, () =>
      sessionStateOf(deps.sql, row.id, deps.waits(row.id)),
    );
    const state = activityState(activity);
    const derived = {
      state,
      waiting_for:
        state !== "waiting"
          ? null
          : (activity.waiting_for ?? ("approval" as const)),
    };
    return {
      session: row.id as SessionInfo["session"],
      kind: row.harness === null ? "lophn" : "coding",
      agent: described,
      // 터미널 coding agent와 같은 harness id(`claude`)로 쓴다(runtime 이름 `claude-code`가 아니다).
      harness: row.harness === null ? null : deps.harnessId(row.harness),
      harness_session:
        row.harness === null ? null : deps.harnessSession(row.id),
      workspace: workspaceOfRow(raw),
      title: tab?.title ?? row.title,
      state: derived.state,
      waiting_for: derived.waiting_for,
      last_active_at:
        active === null || active === undefined ? null : String(active),
      spawned_by: row.spawned_by as SessionInfo["spawned_by"],
      cwd: tab?.cwd ?? where.cwd,
      folders: where.folders,
      terminal:
        tab === undefined
          ? null
          : { tab: tab.terminal_ref, shell_pid: tab.shell_pid },
      workflow: workflowOfRow(row.workflow_origin),
      worktree_id: row.worktree_id as SessionInfo["worktree_id"],
    };
  }

  function rowInfo(session: string, openOnly: boolean): SessionInfo | null {
    const raw = deps.sql.get(
      `select ${SESSION_COLUMNS}, ${LAST_ACTIVE} from sessions where id = ? and runs_on is null${
        openOnly ? " and lifecycle = 'open'" : ""
      }`,
      [session],
    );
    return raw === undefined ? null : infoOfRow(raw);
  }

  function emit(name: SessionEventName, info: SessionInfo): void {
    if (!deps.anySubscriber()) return;
    deps.emit(name, info);
  }

  function allOpen(): SessionInfo[] {
    // 다른 컴퓨터에서 도는 팀원의 자리는 이 컴퓨터의 session이 아니다. 한 session 읽기(`rowInfo`)도 같다.
    return deps.sql
      .all(
        `select ${SESSION_COLUMNS}, ${LAST_ACTIVE} from sessions where lifecycle = 'open' and runs_on is null order by created_seq`,
        [],
      )
      .map(infoOfRow);
  }

  function matches(info: SessionInfo, filter: SessionFilter): boolean {
    if (filter.state !== undefined && info.state !== filter.state) return false;
    if (filter.kind !== undefined && info.kind !== filter.kind) return false;
    if (filter.harness !== undefined && info.harness !== filter.harness) {
      return false;
    }
    if (filter.workspace !== undefined) {
      const want = filter.workspace;
      const have = info.workspace;
      if (want.kind === "home") return have === null;
      if (have === null || have.kind !== want.kind || have.id !== want.id) {
        return false;
      }
    }
    return true;
  }

  // 열린 session 하나. 없으면 null이다.
  function find(session: string): SessionInfo | null {
    const info = rowInfo(session, true);
    return info;
  }

  function inTab(session: string): boolean {
    return (
      deps.sql.get(
        "select 1 as found from sessions where id = ? and in_tab = 1",
        [session],
      ) !== undefined
    );
  }

  function publishConversation(event: AgentEvent): void {
    // 다른 컴퓨터의 자리와 탭에서 도는 대화(탭의 turn은 ledger의 turn이 아니고, 탭이 알림의 자리다)는 대화 event가 없다.
    const raw = deps.sql.get(
      "select workspace_kind, workspace_id from sessions where id = ? and in_tab = 0 and runs_on is null",
      [event.session],
    );
    if (raw === undefined) return;
    let tool: string | null = null;
    if (event.type === "ToolCallStarted") {
      toolCalls.set(event.payload.tool_call, {
        tool: event.payload.tool,
        session: event.session,
        turn: event.payload.turn,
      });
    } else if (event.type === "ToolCallEnded") {
      tool = toolCalls.get(event.payload.tool_call)?.tool ?? null;
      toolCalls.delete(event.payload.tool_call);
      if (tool === null) {
        const stored = deps.sql.get(
          "select tool from tool_calls where id = ?",
          [event.payload.tool_call],
        );
        tool = stored === undefined ? null : String(stored["tool"]);
      }
    }
    const conversation = conversationEventOf(event, workspaceOfRow(raw), tool);
    if (conversation !== null) {
      deps.publishLophn(conversation.event, conversation.payload);
    }
  }

  return {
    list(filter: SessionFilter): SessionInfo[] {
      return allOpen().filter((info) => matches(info, filter));
    },
    find,

    // agent event 하나. 대화 event를 내고, 상태가 바뀌었으면 session.<state>를 낸다.
    onAgentEvent(event: AgentEvent): void {
      const session = event.session;
      if (event.type === "TurnEnded") {
        for (const [call, held] of toolCalls) {
          if (held.turn === event.payload.turn) toolCalls.delete(call);
        }
      } else if (event.type === "SessionEnded") {
        for (const [call, held] of toolCalls) {
          if (held.session === session) toolCalls.delete(call);
        }
      }
      if (!deps.anySubscriber()) {
        known.delete(session);
        return;
      }
      if (
        (CONVERSATION_AGENT_EVENTS as readonly string[]).includes(event.type)
      ) {
        publishConversation(event);
      }
      if (!(LIFECYCLE_AGENT_EVENTS as readonly string[]).includes(event.type)) {
        return;
      }
      // 탭에서 도는 대화의 상태 event는 탭 report가 낸다(`reportTerminals`).
      if (inTab(session)) return;
      if (event.type === "SessionStarted") {
        const info = rowInfo(session, true);
        if (info === null) return;
        known.set(session, info);
        emit("session.started", info);
        return;
      }
      if (event.type === "SessionEnded") {
        const last = known.get(session) ?? rowInfo(session, false);
        known.delete(session);
        if (last !== null) emit("session.ended", last);
        return;
      }
      const info = rowInfo(session, true);
      if (info === null) return;
      const before = known.get(session)?.state ?? "idle";
      known.set(session, info);
      if (info.state !== before && info.state !== "unknown") {
        emit(`session.${info.state}`, info);
      }
    },

    // core의 tracker와 GUI handle이 아는 터미널 coding agent 집합으로 통째로 바꾼다. 기록이 없는 탭(harness가 session id를 알리기 전)은
    // 대화로 세지 않는다. 탭이 대화를 놓으면(터미널·CLI가 끝났다) 그 기록의 이 컴퓨터 쪽 일은 끝난 것이다.
    reportTerminals(reports: readonly TerminalSessionReport[]): void {
      const next = new Map(
        reports.flatMap((one) =>
          one.session === null ? [] : [[one.session, one] as const],
        ),
      );
      for (const session of [...terminals.keys()]) {
        if (!next.has(session)) {
          const last = rowInfo(session, false);
          terminals.delete(session);
          if (last !== null) emit("session.ended", last);
        }
      }
      for (const [session, report] of next) {
        const before = terminals.get(session);
        terminals.set(session, report);
        const info = rowInfo(session, true);
        if (info === null) continue;
        if (before === undefined) {
          emit("session.started", info);
          if (report.state === "running" || report.state === "waiting") {
            emit(`session.${report.state}`, info);
          }
        } else if (
          before.state !== report.state &&
          report.state !== "unknown"
        ) {
          emit(`session.${report.state}`, info);
        }
      }
    },

    async stop(
      app: string,
      session: string,
    ): Promise<Result<{ stopped: boolean }>> {
      const info = find(session);
      if (info === null) {
        return err({ code: "not_found", message: "session not found" });
      }
      if (info.terminal !== null) {
        // 끊기 key는 사람이 쳐 둔 입력도 지운다. 도는 중이거나 물음을 기다리는 터미널에만 보낸다.
        if (info.state !== "running" && info.state !== "waiting") {
          return ok({ stopped: false });
        }
        const sent = await deps.interruptTerminal(info.terminal.tab);
        if (!sent.ok) return sent;
        await deps.recordAppStop(app, session, info.title);
        return ok({ stopped: true });
      }
      const turn = deps.sql.get(
        "select id, state_seq from turns where session = ? and state = 'running'",
        [session],
      );
      if (turn === undefined) return ok({ stopped: false });
      const stopped = await deps.stopTurn(
        String(turn["id"]),
        String(turn["state_seq"]),
      );
      if (!stopped.ok) return stopped;
      await deps.recordAppStop(app, session, info.title);
      return ok({ stopped: true });
    },
  };
}

export type SessionLifecycle = ReturnType<typeof createSessionLifecycle>;
