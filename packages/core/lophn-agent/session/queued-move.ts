import { publishAfterCommit } from "../run-loop/turn-events.ts";
import { err, ok } from "../../../base/mod.ts";
import { moveQueuedMessage } from "../../../protocol/lophn-agent/mod.ts";
import { parseActor } from "../../../protocol/base/mod.ts";
import type { CommandDefinition, Tx } from "../../../protocol/server/mod.ts";

// 아직 turn이 가져가지 않은 사람 메시지를 큐에서 위아래로 옮긴다. queue는 메모리라 부르는 쪽이
// 이 command를 먼저 부르고 성공하면 queue의 순서도 바꾼다. 이월한 steer는 접수 순서보다
// 뒤에서 기다릴 수 있으므로 큐 순서로 이웃을 찾아 두 순번을 함께 맞바꾼다.
export function moveQueuedCommand(): CommandDefinition<
  typeof moveQueuedMessage
> {
  return {
    route: moveQueuedMessage,
    handle(tx, ctx, input) {
      if (parseActor(ctx.actor)?.kind !== "machine") {
        return err({ code: "forbidden", message: "only core moves input" });
      }
      const row = tx.sql.get(
        `select m.created_seq, m.from_kind, q.queue_seq
         from messages m left join queued_messages q on q.id = m.id
         where m.id = ? and m.session = ?`,
        [input.message, input.session],
      );
      if (row === undefined) {
        return err({ code: "not_found", message: "message not found" });
      }
      if (row["from_kind"] !== "human" || row["queue_seq"] == null) {
        return err({
          code: "conflict",
          message: "the message is not queued",
        });
      }
      if (input.direction === "steer") {
        const running = tx.sql.get(
          "select id from turns where session = ? and state = 'running'",
          [input.session],
        );
        if (running?.id !== input.turn) {
          return err({ code: "conflict", message: "the active turn changed" });
        }
        // 승격한 시점에 직접 접수한 steer와 같은 줄에 선다. 원래 checkpoint는
        // 실제 model 요청에 반영되면 takeSteering이 제거한다.
        tx.sql.run(
          `update messages set steer_turn = ?, queue_seq =
            (select coalesce(max(queue_seq), 0) + 1 from messages where queue_seq is not null)
           where id = ?`,
          [input.turn, input.message],
        );
        publishAfterCommit(tx, {
          session: input.session,
          type: "MessageSteered",
          at: tx.now(),
          payload: { message: input.message },
        });
        return ok({ message: input.message });
      }
      const created = Number(row["created_seq"]);
      const neighbor = tx.sql.get(
        `select id, created_seq, queue_seq from queued_messages
         where session = ? and from_kind = 'human' and delivery = 'next_turn'
           and queue_seq ${input.direction === "up" ? "<" : ">"} ?
         order by queue_seq ${input.direction === "up" ? "desc" : "asc"}
         limit 1`,
        [input.session, Number(row["queue_seq"])],
      );
      if (neighbor === undefined) return ok({ message: input.message });
      const other = Number(neighbor["created_seq"]);
      // created_seq는 unique라 두 행을 바로 맞바꿀 수 없다. 비어 있는 다음 번호를 잠시 쓴다.
      const head = tx.sql.get(
        "select coalesce(max(created_seq), 0) + 1 as next from messages",
        [],
      );
      setSeq(tx, input.message, Number(head?.["next"] ?? 1), null);
      setSeq(tx, String(neighbor["id"]), created, Number(row["queue_seq"]));
      setSeq(tx, input.message, other, Number(neighbor["queue_seq"]));
      return ok({ message: input.message });
    },
  };
}

// state_seq는 만든 때 created_seq와 같다. 둘을 함께 옮겨 state_seq >= created_seq를 지킨다.
function setSeq(
  tx: Tx,
  message: string,
  seq: number,
  queueSeq: number | null,
): void {
  tx.sql.run(
    "update messages set created_seq = ?, state_seq = ?, queue_seq = ? where id = ?",
    [seq, seq, queueSeq, message],
  );
}
