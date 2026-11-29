// session 안에서 일어난 일(Bus의 agent event)을 밖에 내는 `lophn` event의 이름과 payload로 옮긴다.
// payload는 id와 종류만 싣는다: 메시지 본문, tool 입력과 display, 요청의 패턴과 까닭, turn의 오류는 허락된 read로 읽는다.
import type { AgentEvent } from "../../../protocol/events/agent.ts";
import type {
  LophnEventName,
  LophnEventPayload,
} from "../../../protocol/events/lophn.ts";
import type { Workspace } from "../../../protocol/lophn-agent/workspaces.ts";

export const CONVERSATION_AGENT_EVENTS = [
  "TurnStarted",
  "TurnEnded",
  "MessageReceived",
  "ToolCallStarted",
  "ToolCallEnded",
  "TurnRequestOpened",
  "TurnRequestClosed",
  "QuestionAsked",
  "QuestionResolved",
  "CompactStarted",
  "CompactEnded",
] as const;

type Conversation = {
  [E in LophnEventName]: { event: E; payload: LophnEventPayload<E> };
}[LophnEventName];

// tool은 ToolCallEnded에 붙일 이름이다. 모르면 null이고 그 event는 내지 않는다(계약이 tool을 요구한다).
export function conversationEventOf(
  event: AgentEvent,
  workspace: Workspace | null,
  tool: string | null,
): Conversation | null {
  const session = event.session;
  switch (event.type) {
    case "TurnStarted":
      return {
        event: "turn.started",
        payload: { session, turn: event.payload.turn, workspace },
      };
    case "TurnEnded":
      return {
        event: "turn.ended",
        payload: {
          session,
          turn: event.payload.turn,
          outcome: event.payload.outcome.kind,
          workspace,
        },
      };
    case "MessageReceived":
      return {
        event: "message.received",
        payload: {
          session,
          message: event.payload.message,
          from: event.payload.from.kind,
          call: event.payload.call,
          steer: event.payload.steer,
          workspace,
        },
      };
    case "ToolCallStarted":
      return {
        event: "tool_call.started",
        payload: {
          session,
          turn: event.payload.turn,
          tool_call: event.payload.tool_call,
          tool: event.payload.tool,
          workspace,
        },
      };
    case "ToolCallEnded":
      return tool === null
        ? null
        : {
            event: "tool_call.ended",
            payload: {
              session,
              turn: event.payload.turn,
              tool_call: event.payload.tool_call,
              outcome: event.payload.outcome,
              tool,
              workspace,
            },
          };
    case "TurnRequestOpened": {
      const request = event.payload.request;
      return {
        event: "permission.requested",
        payload: {
          session,
          turn: request.turn,
          request: request.id,
          tool_call: request.tool_call,
          subject: request.subject.kind,
          to_parent: request.to_parent,
          workspace,
        },
      };
    }
    case "TurnRequestClosed":
      return {
        event: "permission.resolved",
        payload: {
          session,
          request: event.payload.request,
          outcome: event.payload.outcome,
          workspace,
        },
      };
    case "QuestionAsked":
      return {
        event: "question.asked",
        payload: {
          session,
          turn: event.payload.turn,
          question: event.payload.group,
          tool_call: event.payload.tool_call,
          to_parent: event.payload.to_parent,
          workspace,
        },
      };
    case "QuestionResolved":
      return {
        event: "question.resolved",
        payload: {
          session,
          question: event.payload.group,
          outcome: event.payload.outcome,
          workspace,
        },
      };
    case "CompactStarted":
      return {
        event: "compact.started",
        payload: { session, turn: event.payload.turn, workspace },
      };
    case "CompactEnded":
      return {
        event: "compact.ended",
        payload: { session, ok: event.payload.ok, workspace },
      };
    default:
      return null;
  }
}
