// 터미널 탭 ↔ session 기록(`ses_`). 탭에서 도는 대화(TUI hook이든 GUI handle이든)의 harness id를 알면 이 길 하나로 기록을 얻어(adopt) 탭에
// 묶는다. 대화의 주인은 `agent-sessions`(기록과 id 사슬)이고, 여기는 탭이 지금 어느 기록을 쥐는지(메모리, 터미널이 끝나면 푼다)만 든다.
//
// 탭에서 harness id가 바뀌면 까닭으로 가른다:
// - 그 harness id의 기록이 이미 있다(이미 있는 대화를 열었다): 탭을 그 기록에 다시 묶는다.
// - 까닭이 fork·rewind·resume이고 앞 id의 기록이 있다: 그 기록의 사슬에 잇는다(origin `forked`·`resumed`).
// - 그 밖(`/clear`·`/new`, 까닭을 모름): 새 기록이다. 옛 기록과 거기 딸린 팀 자리·call은 그대로 남는다.
// core가 어느 기록을 위해 연 탭(`expect`)이 처음 보는 id는 그 기록의 사슬에 잇는다.
import type { Result } from "../../base/mod.ts";
import type { AgentSessions } from "../agent-sessions/mod.ts";

/** harness가 알려 준 까닭. `forked`·`resumed`는 같은 대화가 이어진 것이고 `new`는 새 대화다. null은 까닭을 모르는 것이라 새 대화로 본다. */
export type SeenWhy = "new" | "forked" | "resumed";

export type TabSeen = {
  terminal: string;
  /** runtime 이름(`claude-code`). */
  harness: string;
  harness_id: string;
  /** 같은 CLI process나 GUI handle이 앞서 쓰던 harness id. 처음이면 null. */
  previous: string | null;
  why: SeenWhy | null;
  /** TUI argv로 받은 id는 기존 기록만 쥔다. 새 기록은 CLI가 실제로 알린 id로 만든다. */
  fromLaunch?: true;
  /** 탭의 project id나 `home`. */
  project: string;
  worktree_id: string | null;
  cwd: string;
  folder_ref: string;
  account: string | null;
  title: string | null;
  name: string | null;
};

export type TabRecords = {
  /** 탭의 대화를 알렸다. 기록을 얻어 탭에 묶고(`onBound`로 알린다) 그 기록의 `ses_`를 돌려준다. 못 묶으면 null이다. */
  seen(input: TabSeen): Promise<string | null>;
  /** 탭이 쥔(또는 core가 그 탭을 위해 예약한) 기록. 없으면 null. */
  recordOf(terminal: string): string | null;
  /** 그 기록을 쥔(또는 예약한) 탭. 없으면 null. */
  tabOf(session: string): string | null;
  /** core가 연 탭이 서면 이 기록에 묶는다. 다른 탭이 그 기록을 쥐고 있으면 `seen`이 묶지 않는다. */
  expect(terminal: string, session: string): void;
  /** 탭이 끝났다. */
  release(terminal: string): void;
  /** 탭이 기록에 묶이거나 다른 기록으로 바뀌었다. 끊는 함수를 돌려준다. */
  onBound(
    listener: (event: { terminal: string; session: string }) => void,
  ): () => void;
  /** 탭이 묶여 있던 기록을 놓았다(자리가 풀렸다). 끊는 함수를 돌려준다. */
  onReleased(
    listener: (event: { terminal: string; session: string }) => void,
  ): () => void;
};

export function createTabRecords(deps: {
  sessions: AgentSessions;
  log(message: string): void;
}): TabRecords {
  const { sessions } = deps;
  const bound = new Map<string, { session: string; id: string }>();
  const expected = new Map<string, string>();
  const listeners = new Set<
    (event: { terminal: string; session: string }) => void
  >();
  const releasedListeners = new Set<
    (event: { terminal: string; session: string }) => void
  >();
  // 탭마다 따로 가지 않고 한 줄로 한다: 두 탭이 같은 harness id를 같은 때 보아도 기록 둘이 생기지 않는다.
  let chain: Promise<unknown> = Promise.resolve();

  const recordOf = (terminal: string) =>
    bound.get(terminal)?.session ?? expected.get(terminal) ?? null;
  const tabOf = (session: string) =>
    [...bound].find(([, one]) => one.session === session)?.[0] ??
    [...expected].find(([, one]) => one === session)?.[0] ??
    null;

  const failed = (what: string, result: Result<unknown>) => {
    if (!result.ok) deps.log(`tab record: ${what}: ${result.error.message}`);
    return !result.ok;
  };

  // 이 탭이 쥘 수 있는 기록인가. 다른 탭이 쥔 기록이나 다른 폴더(worktree)의 기록은 쥐지 못한다: 권한 범위와 활성 turn 가드가 그 checkout을
  // 본다. 쥘 수 없으면 까닭을 남기고 false다.
  function holdable(input: TabSeen, session: string): boolean {
    const other = tabOf(session);
    if (other !== null && other !== input.terminal) {
      deps.log("tab record: that conversation is open in another tab");
      return false;
    }
    const place = sessions.place(session);
    if (
      place.ok &&
      place.value !== null &&
      (place.value.project !== input.project ||
        place.value.worktree_id !== input.worktree_id)
    ) {
      deps.log(
        "tab record: that conversation belongs to another folder or worktree",
      );
      return false;
    }
    return true;
  }

  async function run(input: TabSeen): Promise<string | null> {
    const fields = {
      harness: input.harness,
      harness_id: input.harness_id,
      project: input.project,
      worktree_id: input.worktree_id,
      account: input.account,
      cwd: input.cwd,
      folder_ref: input.folder_ref,
      title: input.title,
      name: input.name,
    };
    const owner = sessions.resolve(input.harness, input.harness_id);
    if (failed("resolve", owner)) return null;
    if (input.fromLaunch === true && owner.value === null) return null;
    let session: string;
    if (owner.value !== null) {
      // 이미 있는 대화다. 카드만 채우고(보관한 기록이면 다시 연다) 탭을 그 기록에 묶는다.
      if (!holdable(input, owner.value)) return null;
      const adopted = await sessions.adopt(fields);
      if (failed("adopt", adopted)) return null;
      session = owner.value;
    } else {
      // 이 탭을 위해 core가 연 기록이거나, 같은 대화가 이어진 것(fork·rewind·resume)이면 그 기록의 사슬에 잇는다.
      const reserved = bound.has(input.terminal)
        ? null
        : (expected.get(input.terminal) ?? null);
      let target = reserved;
      if (target === null && input.previous !== null && input.why !== "new") {
        const before =
          input.why === null
            ? null
            : sessions.resolve(input.harness, input.previous);
        if (before !== null && failed("resolve", before)) return null;
        target = before?.value ?? null;
      }
      if (target === null) {
        const adopted = await sessions.adopt(fields);
        if (failed("adopt", adopted)) return null;
        session = adopted.value;
      } else {
        if (!holdable(input, target)) return null;
        const current = sessions.current(target);
        const origin =
          reserved !== null
            ? current.ok && current.value === null
              ? "created"
              : "resumed"
            : input.why === "forked"
              ? "forked"
              : "resumed";
        const linked = await sessions.link(target, input.harness_id, origin);
        if (failed("link", linked)) return null;
        failed("note", await sessions.note(target, fields));
        session = target;
      }
    }
    expected.delete(input.terminal);
    const held = bound.get(input.terminal);
    bound.set(input.terminal, { session, id: input.harness_id });
    if (held?.session !== session) {
      for (const listener of [...listeners]) {
        listener({ terminal: input.terminal, session });
      }
    }
    return session;
  }

  return {
    seen(input) {
      const done = chain.then(() => run(input));
      chain = done.catch(() => {});
      return done.catch((cause) => {
        deps.log(`tab record: ${String(cause)}`);
        return null;
      });
    },
    recordOf,
    tabOf,
    expect(terminal, session) {
      expected.set(terminal, session);
    },
    release(terminal) {
      const held = bound.get(terminal);
      bound.delete(terminal);
      expected.delete(terminal);
      if (held !== undefined) {
        for (const listener of [...releasedListeners]) {
          listener({ terminal, session: held.session });
        }
      }
    },
    onBound(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onReleased(listener) {
      releasedListeners.add(listener);
      return () => void releasedListeners.delete(listener);
    },
  };
}
