import { err, ok, type Result } from "../../base/mod.ts";
import { harnessOfRuntime } from "../../protocol/coding-agent/harness-adapter.ts";
import type { Sql } from "../../protocol/server/mod.ts";

// session 기록(ledger `sessions` 행)의 harness 쪽 절반의 주인이다: harness가 붙인 session id의 사슬(`session_harness_ids`)과 Recent 줄이던
// 카드 칸(name, name_pinned, cwd, folder_ref, last_at, 계정). 이 module 밖은 이 표와 칸을 SQL로 읽거나 쓰지 않는다. 함수는 tx의 sql이든
// 읽기 snapshot이든 받는다.

type Get = Pick<Sql, "get">;
type Read = Pick<Sql, "get" | "all">;
type Write = Pick<Sql, "get" | "all" | "run">;

export type HarnessIdOrigin = "created" | "adopted" | "resumed" | "forked";

/** 기록의 카드. `harness`는 runtime 이름(`claude-code`)이고 `harness_id`는 사슬의 마지막 고리다. */
export type SessionCard = {
  session: string;
  harness: string;
  harness_id: string | null;
  /** project id, Home이면 `home`. */
  project: string;
  folder_ref: string;
  cwd: string;
  title: string | null;
  name: string | null;
  pinned: boolean;
  last_at: number;
  /** 시작한 계정(`hac_`, null은 기본 로그인). */
  account: string | null;
};

export const HOME_PROJECT = "home";

// 마지막 고리(seq가 가장 큰 것)가 지금 harness id다.
const CURRENT = `(select harness_id from session_harness_ids h where h.session = s.id order by h.seq desc limit 1)`;

const CARD_SELECT = `select s.id, s.harness, s.project, s.folder_ref, s.cwd, s.title, s.name, s.name_pinned,
  s.last_at, s.harness_account, ${CURRENT} as harness_id from sessions s`;

function cardOfRow(row: Record<string, unknown>): SessionCard {
  const text = (value: unknown) =>
    value === null || value === undefined ? null : String(value);
  return {
    session: String(row["id"]),
    harness: String(row["harness"]),
    harness_id: text(row["harness_id"]),
    project: text(row["project"]) ?? HOME_PROJECT,
    folder_ref: text(row["folder_ref"]) ?? "",
    cwd: text(row["cwd"]) ?? "",
    title: text(row["title"]),
    name: text(row["name"]),
    pinned: Number(row["name_pinned"]) === 1,
    last_at: Number(row["last_at"]),
    account: text(row["harness_account"]),
  };
}

/** 그 harness id를 가진 기록. 한 harness id는 기록 하나다. */
export function resolveHarnessId(
  sql: Get,
  harness: string,
  harnessId: string,
): string | null {
  const row = sql.get(
    "select session from session_harness_ids where harness = ? and harness_id = ?",
    [harness, harnessId],
  );
  return row === undefined ? null : String(row["session"]);
}

/** 기록의 지금 harness id(사슬의 마지막 고리). 아직 없으면 null. */
export function currentHarnessId(sql: Get, session: string): string | null {
  const row = sql.get(
    "select harness_id from session_harness_ids where session = ? order by seq desc limit 1",
    [session],
  );
  return row === undefined ? null : String(row["harness_id"]);
}

/** 여러 기록의 지금 harness id. id가 없는 기록은 빠진다. */
export function currentHarnessIds(
  sql: Get,
  sessions: readonly string[],
): Map<string, string> {
  const found = new Map<string, string>();
  for (const session of sessions) {
    const id = currentHarnessId(sql, session);
    if (id !== null) found.set(session, id);
  }
  return found;
}

/** 기록이 놓인 곳: project(Home은 `home`)와 worktree. 탭이 다른 checkout의 기록을 쥐지 않게 가르는 데 쓴다. 기록이 없으면 null. */
export function placeOf(
  sql: Get,
  session: string,
): { project: string; worktree_id: string | null } | null {
  const row = sql.get(
    "select project, worktree_id from sessions where id = ?",
    [session],
  );
  if (row === undefined) return null;
  return {
    project: row["project"] === null ? HOME_PROJECT : String(row["project"]),
    worktree_id:
      row["worktree_id"] === null ? null : String(row["worktree_id"]),
  };
}

export function cardOf(sql: Get, session: string): SessionCard | null {
  const row = sql.get(
    `${CARD_SELECT} where s.id = ? and s.last_at is not null`,
    [session],
  );
  return row === undefined ? null : cardOfRow(row);
}

export function openCardsOf(
  sql: Read,
  sessions: readonly string[],
): SessionCard[] {
  if (sessions.length === 0) return [];
  return sql
    .all(
      `${CARD_SELECT} where s.lifecycle = 'open' and s.harness is not null
         and s.id in (${sessions.map(() => "?").join(", ")})`,
      [...sessions],
    )
    .map(cardOfRow);
}

// project의 Recent: 보관하지 않았고 카드가 찬(hook이나 GUI가 알린 적 있는) 기록 가운데 harness id가 있는 것. 새것부터다.
export function recentOf(sql: Read, project: string): SessionCard[] {
  const where =
    project === HOME_PROJECT ? "s.workspace_kind is null" : "s.project = ?";
  return sql
    .all(
      `${CARD_SELECT} where ${where} and s.in_tab = 1 and s.lifecycle = 'open' and s.last_at is not null
         and ${CURRENT} is not null order by s.last_at desc`,
      project === HOME_PROJECT ? [] : [project],
    )
    .map(cardOfRow);
}

/** 그 harness id의 기록이 시작한 계정. 기록이 없으면 undefined, null은 기본 로그인이다. */
export function accountOfHarnessId(
  sql: Get,
  harness: string,
  harnessId: string,
): string | null | undefined {
  const session = resolveHarnessId(sql, harness, harnessId);
  if (session === null) return undefined;
  const row = sql.get("select harness_account from sessions where id = ?", [
    session,
  ]);
  if (row === undefined) return undefined;
  return row["harness_account"] === null
    ? null
    : String(row["harness_account"]);
}

/** 사슬 끝에 잇는다. 이미 마지막 고리면 그대로고, 다른 기록이 그 harness id를 가졌으면 conflict다. */
export function appendHarnessId(
  sql: Write,
  input: {
    session: string;
    harness_id: string;
    origin: HarnessIdOrigin;
    at: number;
  },
): Result<{ changed: boolean }> {
  const row = sql.get("select harness from sessions where id = ?", [
    input.session,
  ]);
  if (row === undefined) {
    return err({ code: "not_found", message: "session not found" });
  }
  if (row["harness"] === null) {
    return err({ code: "forbidden", message: "not a harness session" });
  }
  const harness = String(row["harness"]);
  const owner = resolveHarnessId(sql, harness, input.harness_id);
  if (owner !== null && owner !== input.session) {
    return err({
      code: "conflict",
      message: "another session already has that harness session id",
    });
  }
  if (
    owner !== null &&
    currentHarnessId(sql, input.session) === input.harness_id
  ) {
    return ok({ changed: false });
  }
  const next = sql.get(
    "select coalesce(max(seq), 0) + 1 as next from session_harness_ids where session = ?",
    [input.session],
  );
  if (owner !== null) {
    // 사슬 가운데에 있던 옛 id로 돌아왔다. 한 harness id의 고리는 하나뿐이라 새로 달지 않고 그 고리를 마지막으로 옮긴다.
    sql.run(
      "update session_harness_ids set seq = ? where session = ? and harness_id = ?",
      [Number(next?.["next"] ?? 1), input.session, input.harness_id],
    );
    return ok({ changed: true });
  }
  sql.run(
    `insert into session_harness_ids (session, seq, harness, harness_id, origin, at)
     values (?, ?, ?, ?, ?, ?)`,
    [
      input.session,
      Number(next?.["next"] ?? 1),
      harness,
      input.harness_id,
      input.origin,
      input.at,
    ],
  );
  return ok({ changed: true });
}

export type CardInput = {
  at: number;
  title: string | null;
  name: string | null;
  cwd: string;
  folder_ref: string;
};

// 카드를 채운다(hook이나 GUI가 알린 때마다). 제목은 처음 알린 것이 남고, 이름은 사람이 고정하지 않았을 때만 바뀌며 비어 있는 값은
// 아는 이름을 지우지 않는다. 폴더는 처음 채운 것이 남는다. 제목이 바뀌면 state_seq를 올려 낡은 compare가 conflict가 되게 한다.
// 바뀐 것이 있으면 true다.
export function applyCard(
  sql: Write,
  session: string,
  card: CardInput,
): boolean {
  const row = sql.get(
    "select title, name, name_pinned, cwd, folder_ref, last_at from sessions where id = ?",
    [session],
  );
  if (row === undefined) return false;
  const incoming = {
    title: blankToNull(card.title),
    name: blankToNull(card.name),
  };
  const title = row["title"] === null ? incoming.title : String(row["title"]);
  const pinned = Number(row["name_pinned"]) === 1;
  const name = pinned
    ? String(row["name"])
    : (incoming.name ?? (row["name"] === null ? null : String(row["name"])));
  const lastAt = Math.max(
    card.at,
    row["last_at"] === null ? 0 : Number(row["last_at"]),
  );
  const cwd = row["cwd"] === null ? card.cwd : String(row["cwd"]);
  const folder =
    row["folder_ref"] === null ? card.folder_ref : String(row["folder_ref"]);
  const titleChanged =
    title !== (row["title"] === null ? null : String(row["title"]));
  sql.run(
    "update sessions set title = ?, name = ?, cwd = ?, folder_ref = ?, last_at = ? where id = ?",
    [title, name, cwd, folder, lastAt, session],
  );
  if (titleChanged) bumpState(sql, session);
  return true;
}

/** 시각만 올린다. 카드가 아직 비어 있으면 아무것도 하지 않는다. */
export function touchCard(sql: Write, session: string, at: number): void {
  sql.run(
    "update sessions set last_at = max(last_at, ?) where id = ? and last_at is not null",
    [at, session],
  );
}

/** 사람이 정한 이름을 쓰고 고정한다. null이면 이름을 비우고 고정을 푼다(다음 hook 이름이 다시 들어온다). */
export function pinCardName(
  sql: Write,
  session: string,
  name: string | null,
): void {
  sql.run("update sessions set name = ?, name_pinned = ? where id = ?", [
    name,
    name === null ? 0 : 1,
    session,
  ]);
}

const blankToNull = (value: string | null) =>
  value === null || value.trim() === "" ? null : value;

function bumpState(sql: Write, session: string): void {
  const next = sql.get(
    "select coalesce(max(state_seq), 0) + 1 as next from sessions",
    [],
  );
  sql.run("update sessions set state_seq = ? where id = ?", [
    Number(next?.["next"] ?? 1),
    session,
  ]);
}

export type NewRecord = {
  id: string;
  harness: string;
  harness_id: string;
  /** project id, Home이면 `home`. */
  project: string;
  worktree_id: string | null;
  account: string | null;
  origin: HarnessIdOrigin;
  at: number;
};

/** 그 harness id의 기록을 내장 coding agent(`coding_<harness>`)의 팀원 꼴 행으로 연다. 카드는 `applyCard`가 채운다. */
export function insertRecord(sql: Write, input: NewRecord): void {
  const next = sql.get(
    "select coalesce(max(state_seq), 0) + 1 as next from sessions",
    [],
  );
  const seq = Number(next?.["next"] ?? 1);
  const home = input.project === HOME_PROJECT;
  sql.run(
    `insert into sessions (id, agent, project, workspace_kind, workspace_id, lifecycle, harness, in_tab,
       worktree_id, harness_account, created_seq, state_seq)
     values (?, ?, ?, ?, ?, 'open', ?, 1, ?, ?, ?, ?)`,
    [
      input.id,
      `coding_${harnessOfRuntime(input.harness)}`,
      home ? null : input.project,
      home ? null : "project",
      home ? null : input.project,
      input.harness,
      input.worktree_id,
      input.account,
      seq,
      seq,
    ],
  );
  sql.run(
    `insert into session_harness_ids (session, seq, harness, harness_id, origin, at)
     values (?, 1, ?, ?, ?, ?)`,
    [input.id, input.harness, input.harness_id, input.origin, input.at],
  );
}

/** 보관한 기록을 다시 연다(사람이 Recent에서 지운 대화를 다시 이어 썼다). */
export function isArchived(sql: Get, session: string): boolean {
  const row = sql.get("select lifecycle from sessions where id = ?", [session]);
  return row !== undefined && String(row["lifecycle"]) === "archived";
}

export const RECENT_LIMIT = 50;

// Recent가 project마다 넘치는 기록. 팀(spawn한 쪽과 받은 쪽, workflow)이나 call에 걸린 기록은 세지도 자르지도 않는다.
export function overflowOf(sql: Read, project: string): string[] {
  const where =
    project === HOME_PROJECT ? "s.workspace_kind is null" : "s.project = ?";
  return sql
    .all(
      `select s.id from sessions s
        where ${where} and s.in_tab = 1 and s.lifecycle = 'open' and s.last_at is not null
          and s.spawned_by is null and s.workflow_origin is null
          and not exists (select 1 from sessions c where c.spawned_by = s.id)
          and not exists (select 1 from agent_calls a where a.from_session = s.id or a.receiver_session = s.id)
        order by s.last_at desc, s.created_seq desc limit -1 offset ?`,
      project === HOME_PROJECT ? [RECENT_LIMIT] : [project, RECENT_LIMIT],
    )
    .map((row) => String(row["id"]));
}

/** harness id로 기록을 찾고 없으면 연다. 카드는 알린 값으로 채운다. 보관한 기록을 다시 여는 일과 Recent 상한은 부르는 쪽이 한다. */
export function adoptRecord(
  sql: Write,
  input: Omit<NewRecord, "id" | "origin"> & CardInput,
  newId: () => string,
): { id: string; created: boolean } {
  const existing = resolveHarnessId(sql, input.harness, input.harness_id);
  const id = existing ?? newId();
  if (existing === null) {
    insertRecord(sql, { ...input, id, origin: "adopted" });
  }
  applyCard(sql, id, input);
  return { id, created: existing === null };
}
