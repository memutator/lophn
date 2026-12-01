// TUI turn의 자격. 터미널 탭의 shell env에는 `LOPHN_AGENT_CREDENTIAL_FILE`(그 탭의 자격 file 경로)이 있고, hook이 turn의 시작을 알리면 그
// 탭에 묶인 기록(`TabRecords`)으로 turn 자격을 내어 file에 쓴다. turn이 끝나거나(끊김, 세션 끝, agent·탭의 끝 포함) 비운다. GUI turn의
// 사람 turn(`member.ts`의 `personTurn`)과 같은 모양이다(ledger turn 없이 자격만 낸다). turn hook이 없거나 session id를 알리지 않는 harness는
// 자격을 받지 못한다.
import type { CredentialFiles } from "./credential-file.ts";
import type { HarnessMembers } from "./member.ts";
import type { TabRecords } from "./tab-records.ts";

// issued는 낸 자격의 turn id, session은 그 자격이 속한 기록이다.
type Turn = { issued: string | null; session: string | null };

export function createTuiTurns(deps: {
  members(): Pick<HarnessMembers, "credential" | "end"> | null;
  files: CredentialFiles | null;
  records: Pick<TabRecords, "recordOf" | "onBound">;
  /** 그 탭의 GUI handle이 turn과 자격을 낸다(GUI가 띄운 CLI의 hook도 같은 탭으로 오므로 둘이 겹치지 않게 한다). */
  guiOwns(terminal: string): boolean;
  log(message: string): void;
}) {
  const turns = new Map<string, Turn>();

  async function issue(terminal: string, turn: Turn, session: string) {
    const members = deps.members();
    if (members === null || deps.files === null) return;
    turn.session = session;
    const issued = await members.credential(session);
    if (!issued.ok) {
      deps.log(`tui turn: no credential: ${issued.error.message}`);
      return;
    }
    // 발급을 기다리는 사이 turn이 끝났거나 다른 기록으로 바뀌었다.
    if (turns.get(terminal) !== turn || turn.session !== session) {
      members.end(issued.value.turn);
      return;
    }
    turn.issued = issued.value.turn;
    deps.files.write(terminal, issued.value.token);
  }

  // 아직 기록이 없던 turn은 기록이 묶이면 발급한다. 다른 기록에 묶였으면 앞 자격을 거두고 새로 낸다.
  deps.records.onBound(({ terminal, session }) => {
    const turn = turns.get(terminal);
    if (turn === undefined || turn.session === session) return;
    if (deps.guiOwns(terminal)) return;
    if (turn.issued !== null) {
      deps.files?.remove(terminal);
      deps.members()?.end(turn.issued);
      turn.issued = null;
    }
    void issue(terminal, turn, session);
  });

  return {
    started(terminal: string): void {
      if (deps.files === null || deps.guiOwns(terminal)) return;
      if (turns.has(terminal)) return;
      const turn: Turn = { issued: null, session: null };
      turns.set(terminal, turn);
      const session = deps.records.recordOf(terminal);
      if (session !== null) void issue(terminal, turn, session);
    },
    ended(terminal: string): void {
      const turn = turns.get(terminal);
      if (turn === undefined) return;
      turns.delete(terminal);
      if (turn.issued === null) return;
      deps.files?.remove(terminal);
      deps.members()?.end(turn.issued);
    },
  };
}
