// 자리 → agent. harness가 부른 `lophn`은 자격 file이 아니라 자리로 누구인지 안다: CLI가 탭 표지(`trm_`)나 기록(`ses_`, background 실행)을
// control connect에 실어 오면 core는 그 자리의 session이 harness session인지 보고 그 session의 agent 자격을 준다. 자리가 harness가 아니면 사람이다.
// 자리는 turn을 보지 않는다. 같은 탭 shell에서 사람이 친 `lophn`도 그 탭 session의 agent로 센다. 받아들인 결과다: 자리를 가르는 것은 표지이고
// 표지를 쥔 사람이 harness뿐인 자리(background, GUI 탭)와 사람 shell과 같은 자리(TUI 탭)를 구분하지 않는다. GUI의 `!` 명령은 표지를 싣지 않아 사람이다.
// TUI turn의 시작·끝(TurnStarted·TurnEnded)은 자리를 가르지 않고 활동(`sessionActivity`)에 그 session이 지금 도는 turn을 적는다. turn이 필요한
// 명령과 승인 gate가 그 turn을 읽는다. TUI turn은 GUI의 사람 turn처럼 ledger turn 없이 turn id만 둔다.
import { err, ok, type Result } from "../../base/mod.ts";
import type { HarnessMembers } from "./member.ts";
import type { TabRecords } from "./tab-records.ts";

// turn은 TUI turn이 열린 기록의 turn id다. 기록이 아직 묶이지 않은 turn은 기록이 묶이면 연다.
type Turn = { session: string | null; turn: string | null };

export function createPlaces(deps: {
  members(): Pick<
    HarnessMembers,
    "personTurn" | "agent" | "end" | "endSession"
  > | null;
  records: Pick<TabRecords, "recordOf" | "onBound" | "onReleased">;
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

  // 자리가 풀리면 그 session의 agent 자격을 끝낸다. 다음 connect가 다시 낸다.
  deps.records.onReleased(({ session }) => deps.members()?.endSession(session));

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
    /**
     * 그 자리가 harness session의 자리면 그 session의 agent 자격이다. turn과 무관하다. 자리가 harness가 아니면 null(사람).
     * 자격을 만들지 못하면 오류다: 사람 자격으로 내려가지 않는다.
     */
    async token(place: string): Promise<Result<string | null>> {
      const session = place.startsWith("trm_")
        ? deps.records.recordOf(place)
        : place.startsWith("ses_")
          ? place
          : null;
      if (session === null) return ok(null);
      const members = deps.members();
      if (members === null) {
        return err({
          code: "unavailable",
          message: `the harness agent for place ${place} is not ready yet`,
        });
      }
      const agent = await members.agent(session);
      if (!agent.ok) {
        return err({
          code: agent.error.code,
          message: `could not issue the agent credential for place ${place} (session ${session}): ${agent.error.message}`,
        });
      }
      return ok(agent.value);
    },
  };
}
