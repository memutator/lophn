import {
  harnessOfRuntime,
  runtimeOfHarness,
} from "../../protocol/coding-agent/harness-adapter.ts";
import type { TerminalAgentSession } from "../../protocol/coding-agent/terminals.ts";
import type { AgentSessions, SessionCard } from "../agent-sessions/mod.ts";
import { cleanAgentTitle } from "./agent-state.ts";

// Recent(사이드바의 저장한 coding agent session)는 session 기록의 카드다(`agent-sessions` module이 주인). 이 어댑터는 service가 쓰던
// 모양(harness id `claude`와 hook이 알린 session id)을 기록 port에 옮긴다.

export type SavedNote = {
  project: string;
  folder_ref: string;
  cwd: string;
  worktree_id: string | null;
  harness: string;
  external_session: string;
  title: string | null;
  /** hook이나 ACP가 알려 준 harness의 session 이름. 없으면 null이다. */
  name: string | null;
  /** 그 터미널이 띄운 계정. 기록을 처음 열 때만 쓴다. */
  harness_account: string | null;
};

export interface SavedSessions {
  /** 그 project의 Recent. 새것부터다. 읽지 못하면 비어 있다. */
  list(project: string): Promise<TerminalAgentSession[]>;
  /** 저장한 session을 시작한 계정(null은 기본 로그인). 기록이 없으면 undefined다. */
  accountOf(input: {
    project: string;
    harness: string;
    external_session: string;
  }): Promise<string | null | undefined>;
  /** (harness, external_session)의 기록을 들여오거나 카드를 채운다. */
  note(note: SavedNote): Promise<void>;
  /**
   * 사람이 정한 이름을 쓰고 고정한다. null이면 이름을 비우고 고정을 푼다(다음 hook 이름이 다시 들어온다).
   * 기록이 없으면 바꿀 것이 없다. 바뀐 목록을 돌려준다.
   */
  rename(input: {
    project: string;
    harness: string;
    external_session: string;
    name: string | null;
  }): Promise<TerminalAgentSession[]>;
}

export function createSavedSessions(options: {
  sessions: AgentSessions;
  /** harness에 resume 규칙이 있는지. */
  resumable(harness: string): boolean;
}): SavedSessions {
  const { sessions } = options;
  const view = (card: SessionCard): TerminalAgentSession => {
    const harness = harnessOfRuntime(card.harness);
    return {
      harness,
      external_session: card.harness_id ?? "",
      project: card.project,
      folder_ref: card.folder_ref,
      cwd: card.cwd,
      title: card.title,
      name: card.name,
      pinned: card.pinned,
      last_at: card.last_at,
      resumable: options.resumable(harness),
    };
  };
  const list = async (project: string) => {
    const recent = sessions.recent(project);
    return recent.ok ? recent.value.map(view) : [];
  };
  return {
    list,
    async accountOf(input) {
      const account = sessions.accountOf(
        runtimeOfHarness(input.harness),
        input.external_session,
      );
      return account.ok ? account.value : undefined;
    },
    async note(note) {
      const adopted = await sessions.adopt({
        harness: runtimeOfHarness(note.harness),
        harness_id: note.external_session,
        project: note.project,
        worktree_id: note.worktree_id,
        cwd: note.cwd,
        folder_ref: note.folder_ref,
        account: note.harness_account,
        // null·빈 문자열·harness 기본 라벨은 아는 제목·이름을 지우지 못한다.
        title: cleanAgentTitle(note.title, note.harness),
        name: cleanAgentTitle(note.name, note.harness),
      });
      if (!adopted.ok) throw new Error(adopted.error.message);
    },
    async rename(input) {
      const found = sessions.resolve(
        runtimeOfHarness(input.harness),
        input.external_session,
      );
      if (found.ok && found.value !== null) {
        const done = await sessions.rename(found.value, input.name);
        if (!done.ok) throw new Error(done.error.message);
      }
      return await list(input.project);
    },
  };
}
