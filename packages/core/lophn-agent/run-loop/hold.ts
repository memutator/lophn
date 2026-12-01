// session의 자동 전달 보류(`sessions.dispatch_held`). 사람이 Esc로 멈춘 session은 이미 받은 입력과 뒤에 오는 자동 입력(agent 메시지, 자식
// 결과, 알림)을 줄에 세워 두고 다음 turn을 열지 않는다. ledger의 한 writer가 Stop·turn 시작·보류 풀기를 session 순서로 쓰므로, Stop 전에
// 입력을 집은 전달도 turn을 열 때(StartTurn) 보류에 걸린다. main thread의 queue는 `SessionHoldChanged`로 사본을 맞춘다.
import type { Tx } from "../../../protocol/server/mod.ts";
import type { AgentEvent } from "../../../protocol/events/mod.ts";

export function isDispatchHeld(tx: Pick<Tx, "sql">, session: string): boolean {
  return (
    tx.sql.get(
      "select 1 as held from sessions where id = ? and dispatch_held = 1",
      [session],
    ) !== undefined
  );
}

// 바뀌었으면 쓰고 알린다. 바뀌었는지를 돌려준다.
export function setDispatchHold(
  tx: Tx,
  publish: ((tx: Tx, event: AgentEvent) => void) | undefined,
  session: string,
  held: boolean,
): boolean {
  if (isDispatchHeld(tx, session) === held) return false;
  tx.sql.run("update sessions set dispatch_held = ? where id = ?", [
    held ? 1 : 0,
    session,
  ]);
  publish?.(tx, {
    session,
    type: "SessionHoldChanged",
    at: tx.now(),
    payload: { held },
  } as AgentEvent);
  return true;
}

// core를 켤 때 queue에 되살릴 보류다.
export function heldSessions(sql: {
  all(
    query: string,
    params: readonly unknown[],
  ): readonly Record<string, unknown>[];
}): string[] {
  return sql
    .all("select id from sessions where dispatch_held = 1", [])
    .map((row) => String(row["id"]));
}
