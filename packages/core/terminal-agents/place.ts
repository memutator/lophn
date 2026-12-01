// 자리 → agent. harness가 부른 `lophn`은 자격 file이 아니라 자리로 누구인지 안다: CLI가 탭 표지(`trm_`)나 기록(`ses_`, background 실행)을 control
// connect에 실어 오면 core는 그 자리의 기록이 지금 turn 중인지 보고, turn 중이면 그 기록의 agent 자격을 주고 아니면 사람으로 둔다(`token`).
// turn 상태는 GUI handle이 알리는 것(`member.ts`, `background.ts`)과 TUI hook의 TurnStarted·TurnEnded(여기 `started`·`ended`)다. TUI turn은 GUI의
// 사람 turn처럼 ledger turn 없이 turn id만 둔다. turn hook이 없거나 session id를 알리지 않는 harness는 turn 상태를 알릴 수 없어 늘 사람이다.
import { ok, type Result } from "../../base/mod.ts";
import type { HarnessMembers } from "./member.ts";
import type { TabRecords } from "./tab-records.ts";

// turn은 TUI turn이 열린 기록의 turn id다. 기록이 아직 묶이지 않은 turn은 기록이 묶이면 연다.
type Turn = { session: string | null; turn: string | null };

export function createPlaces(deps: {
  members(): Pick<HarnessMembers, "personTurn" | "agent" | "end"> | null;
  records: Pick<TabRecords, "recordOf" | "onBound">;
  /** 그 탭의 GUI handle이 turn을 알린다(GUI가 띄운 CLI의 hook도 같은 탭으로 오므로 둘이 겹치지 않게 한다). */
  guiOwns(terminal: string): boolean;
}) {
  const turns = new Map<string, Turn>();

  function open(turn: Turn, session: string) {
    const members = deps.members();
    if (members === null) return;
    turn.session = session;
    turn.turn = members.personTurn(session);
  }

  function close(turn: Turn) {
    if (turn.turn !== null) deps.members()?.end(turn.turn);
    turn.turn = null;
  }

  // 아직 기록이 없던 turn은 기록이 묶이면 열고, 다른 기록에 묶였으면 앞 turn을 닫고 새로 연다.
  deps.records.onBound(({ terminal, session }) => {
    const turn = turns.get(terminal);
    if (turn === undefined || turn.session === session) return;
    if (deps.guiOwns(terminal)) return;
    close(turn);
    open(turn, session);
  });

  return {
    started(terminal: string): void {
      if (deps.guiOwns(terminal) || turns.has(terminal)) return;
      const turn: Turn = { session: null, turn: null };
      turns.set(terminal, turn);
      const session = deps.records.recordOf(terminal);
      if (session !== null) open(turn, session);
    },
    ended(terminal: string): void {
      const turn = turns.get(terminal);
      if (turn === undefined) return;
      turns.delete(terminal);
      close(turn);
    },
    /** 그 자리가 turn 중인 harness면 그 turn의 agent 자격이고, 아니면 null(사람). */
    async token(place: string): Promise<Result<string | null>> {
      const session = place.startsWith("trm_")
        ? deps.records.recordOf(place)
        : place.startsWith("ses_")
          ? place
          : null;
      const members = deps.members();
      if (session === null || members === null) return ok(null);
      return members.agent(session);
    },
  };
}
