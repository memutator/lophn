import {
  harnessOfRuntime,
  runtimeOfHarness,
} from "../../protocol/coding-agent/harness-adapter.ts";
import type { TerminalAgentSession } from "../../protocol/coding-agent/terminals.ts";
import type { AgentSessions, SessionCard } from "../agent-sessions/mod.ts";

import type { ReadCodexTitles } from "./codex-title.ts";

// Recent(사이드바의 저장한 coding agent session)는 session 기록의 카드다(`agent-sessions` module이 주인). 이 어댑터는 service가 쓰던
// 모양(harness id `claude`와 hook이 알린 session id)을 기록 port에 옮긴다. 기록을 들이는 것은 `tab-records.ts`다.

export interface SavedSessions {
  /** 그 project의 Recent. 새것부터다. 읽지 못하면 비어 있다. */
  list(
    project: string,
    nativeTitles?: boolean,
  ): Promise<TerminalAgentSession[]>;
  /** 저장한 session을 시작한 계정(null은 기본 로그인). 기록이 없으면 undefined다. */
  accountOf(input: {
    project: string;
    harness: string;
    external_session: string;
  }): Promise<string | null | undefined>;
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
  readCodexTitles?: ReadCodexTitles;
}): SavedSessions {
  const { sessions } = options;
  const view = (card: SessionCard): TerminalAgentSession => {
    const harness = harnessOfRuntime(card.harness);
    return {
      session: card.session,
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
  const list = async (project: string, nativeTitles = false) => {
    const recent = sessions.recent(project);
    if (!recent.ok) return [];
    const readTitles = options.readCodexTitles;
    if (!nativeTitles || readTitles === undefined) {
      return recent.value.map(view);
    }
    const accounts = new Map<string | null, Set<string>>();
    for (const card of recent.value) {
      if (card.pinned || card.harness_id === null || card.harness !== "codex") {
        continue;
      }
      let ids = accounts.get(card.account);
      if (ids === undefined) {
        ids = new Set();
        accounts.set(card.account, ids);
      }
      ids.add(card.harness_id);
    }
    const titles = new Map(
      await Promise.all(
        [...accounts].map(
          async ([account, ids]) =>
            [account, await readTitles(account, ids)] as const,
        ),
      ),
    );
    return recent.value.map((card) => {
      const row = view(card);
      if (card.pinned || row.harness !== "codex") return row;
      const native = titles.get(card.account)?.get(row.external_session);
      return {
        ...row,
        name: native?.name ?? row.name,
        title: row.title ?? native?.prompt ?? null,
      };
    });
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
    async rename(input) {
      const found = sessions.resolve(
        runtimeOfHarness(input.harness),
        input.external_session,
      );
      if (found.ok && found.value !== null) {
        const done = await sessions.rename(found.value, input.name);
        if (!done.ok) throw new Error(done.error.message);
      }
      return await list(input.project, true);
    },
  };
}
