import { ok, type Result } from "../../base/mod.ts";
import type { HarnessIdOrigin, SessionCard } from "./store.ts";
import {
  accountOfHarnessId,
  cardOf,
  currentHarnessId,
  placeOf,
  recentOf,
  resolveHarnessId,
} from "./store.ts";
import type { Sql } from "../../protocol/server/mod.ts";
import type { AuthenticatedContext } from "../../protocol/server/mod.ts";

// session 기록의 주인 port다. 쓰기는 ledger command(machine 자격)로 가고(`harness/adopt_session` 같은 route, 처리기는
// `lophn-agent/session/harness.ts`), 읽기는 읽기 snapshot이다. 다른 module은 이 port로만 사슬과 카드에 닿는다.

export type AgentSessionsDeps = {
  /** ledger를 한 번 읽는다(읽기 snapshot). */
  read<T>(fn: (sql: Pick<Sql, "get" | "all">) => T): Result<T>;
  /** machine 자격으로 command 하나를 쓴다. */
  command<T>(name: string, input: unknown): Promise<Result<T>>;
  /** 사람 자격으로 기록을 보관한다(`ArchiveSession`). 이미 보관했거나 없으면 false다. */
  archive(who: AuthenticatedContext, session: string): Promise<Result<boolean>>;
  nowMs(): number;
};

export type CardFields = {
  title: string | null;
  name: string | null;
  cwd: string;
  folder_ref: string;
};

export type AgentSessions = {
  /**
   * harness id로 기록을 찾고 없으면 내장 coding agent의 기록을 열어 사슬에 `adopted`를 단다. 이미 있으면 그 `ses_`다(한 harness id는
   * 기록 하나). 카드는 알린 값으로 채운다. `project`는 project id나 `home`, `harness`는 runtime 이름이다.
   */
  adopt(
    input: {
      harness: string;
      harness_id: string;
      project: string;
      worktree_id: string | null;
      cwd: string;
      folder_ref: string;
      account: string | null;
    } & Partial<Pick<CardFields, "title" | "name">>,
  ): Promise<Result<string>>;
  /** 사슬에 잇는다. 다른 기록이 이미 그 harness id를 가지면 `conflict`다. */
  link(
    session: string,
    harness_id: string,
    origin: HarnessIdOrigin,
  ): Promise<Result<void>>;
  resolve(harness: string, harness_id: string): Result<string | null>;
  /** 사슬의 마지막 harness id. */
  current(session: string): Result<string | null>;
  card(session: string): Result<SessionCard | null>;
  /** 기록이 놓인 project(Home은 `home`)와 worktree. */
  place(
    session: string,
  ): Result<{ project: string; worktree_id: string | null } | null>;
  /** project(Home은 `home`)의 Recent. 새것부터다. */
  recent(project: string): Result<SessionCard[]>;
  /** 그 harness id의 기록이 시작한 계정. 기록이 없으면 undefined, null은 기본 로그인이다. */
  accountOf(
    harness: string,
    harness_id: string,
  ): Result<string | null | undefined>;
  /** 카드를 채운다(제목·이름·폴더는 `applyCard`의 규칙). */
  note(session: string, card: CardFields): Promise<Result<void>>;
  touch(session: string, at: number): Promise<Result<void>>;
  /** 사람이 정한 이름을 쓰고 고정한다. null이면 비우고 고정을 푼다. */
  rename(session: string, name: string | null): Promise<Result<void>>;
  /** Recent X: 기록을 보관한다. 보관했으면 true, 이미 보관했거나 없으면 false다. */
  forget(who: AuthenticatedContext, session: string): Promise<Result<boolean>>;
};

export function createAgentSessions(deps: AgentSessionsDeps): AgentSessions {
  const void_ = async <T>(run: Promise<Result<T>>): Promise<Result<void>> => {
    const done = await run;
    return done.ok ? ok(undefined) : done;
  };
  return {
    async adopt(input) {
      const adopted = await deps.command<{ id: string }>(
        "AdoptHarnessSession",
        {
          harness: input.harness,
          harness_id: input.harness_id,
          project: input.project,
          worktree_id: input.worktree_id,
          account: input.account,
          at: deps.nowMs(),
          title: input.title ?? null,
          name: input.name ?? null,
          cwd: input.cwd,
          folder_ref: input.folder_ref,
        },
      );
      return adopted.ok ? ok(adopted.value.id) : adopted;
    },
    link: (session, harness_id, origin) =>
      void_(
        deps.command("LinkHarnessSession", { session, harness_id, origin }),
      ),
    resolve: (harness, harness_id) =>
      deps.read((sql) => resolveHarnessId(sql, harness, harness_id)),
    current: (session) => deps.read((sql) => currentHarnessId(sql, session)),
    card: (session) => deps.read((sql) => cardOf(sql, session)),
    place: (session) => deps.read((sql) => placeOf(sql, session)),
    recent: (project) => deps.read((sql) => recentOf(sql, project)),
    accountOf: (harness, harness_id) =>
      deps.read((sql) => accountOfHarnessId(sql, harness, harness_id)),
    note: (session, card) =>
      void_(
        deps.command("NoteHarnessSession", {
          session,
          at: deps.nowMs(),
          card,
        }),
      ),
    touch: (session, at) =>
      void_(deps.command("NoteHarnessSession", { session, at })),
    rename: (session, name) =>
      void_(deps.command("RenameHarnessSession", { session, name })),
    forget: (who, session) => deps.archive(who, session),
  };
}
