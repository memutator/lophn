import type { TurnFailure } from "../../../protocol/lophn-agent/turn-failure.ts";
import type { AgentEvent } from "../../../protocol/events/mod.ts";
import type { TurnOutcome } from "../../../protocol/lophn-agent/mod.ts";
import type { Tx } from "../../../protocol/server/mod.ts";
import { afterCommit } from "../../storage/ledger/after-commit.ts";
import { AGENT_EVENT_TOPIC, QUEUE_CARRY_TOPIC } from "./topics.ts";

// core가 turn을 시작하고 끝낼 때 Bus로 내는 agent event. turn 행을 바꾸는 쪽(command, 켤 때·session 끝날 때
// 닫기)이 같은 자리에서 낸다. Bus는 메모리라 놓칠 수 있고 정본은 turn 행이다.

// handler는 writer Worker에서 돌아 Bus에 닿지 못한다. 보낼 event는 tx가 commit된 뒤 main thread가 낸다
// (`publishAfterCommit`). tx가 되돌아가면 내지 않는다.
export type PublishAgentEvent = (tx: Tx, event: AgentEvent) => void;

export const publishAfterCommit: PublishAgentEvent = (tx, event) => {
  const actions = tx.port(afterCommit);
  if (event.type === "TurnEnded") {
    // driver의 ended를 기다리면 종료 commit 뒤 들어온 요청이 이월 입력을 앞지른다.
    const messages = tx.sql
      .all(
        "select id from queued_messages where session = ? order by queue_seq",
        [event.session],
      )
      .map((row) => String(row.id));
    actions.push(QUEUE_CARRY_TOPIC, {
      session: event.session,
      turn: event.payload.turn,
      messages,
    });
  }
  actions.push(AGENT_EVENT_TOPIC, event);
};

// 끝난 turn의 session 기록에서 이 turn이 가진 message다.
function messagesOf(tx: Tx, turn: string): string[] {
  return tx.sql
    .all("select id from messages where turn = ? order by created_seq", [turn])
    .map((row) => String(row["id"]));
}

// 끝내는 handler가 같은 tx에서 active를 마감한 뒤의 값을 싣는다.
function activeMsOf(tx: Tx, turn: string): number | null {
  const row = tx.sql.get("select elapsed_active_ms from turns where id = ?", [
    turn,
  ]);
  return row === undefined ? null : Number(row["elapsed_active_ms"]);
}

export function publishTurnEnded(
  tx: Tx,
  publish: PublishAgentEvent | undefined,
  turn: { id: string; session: string },
  outcome: TurnOutcome,
  failure: TurnFailure | null = null,
): void {
  if (publish === undefined) return;
  publish(tx, {
    session: turn.session,
    type: "TurnEnded",
    at: tx.now(),
    payload: {
      turn: turn.id,
      outcome,
      messages: messagesOf(tx, turn.id),
      active_ms: activeMsOf(tx, turn.id),
      error:
        outcome.kind === "failed"
          ? {
              code: outcome.reason,
              message: failure?.message ?? outcome.reason.replaceAll("_", " "),
              failure,
            }
          : null,
    },
  } as AgentEvent);
}
