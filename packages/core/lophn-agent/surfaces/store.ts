import type { Sql } from "../../../protocol/server/mod.ts";
import { hiddenRanges, inHiddenRange } from "../session/rewind/mod.ts";

type Query = Pick<Sql, "get" | "all">;

export type LatestSurface = {
  revision: number;
  /** 마지막 판을 올린 agent 메시지. */
  message: string;
  /** 마지막 판의 정규 surface(JSON 글). */
  messages: string;
  /** 마지막 판에 답한 사람 메시지. 줄에서 빠졌거나 rewind가 숨겼으면 답이 아니라 null이다(화면의 `surfaceStates`와 같다). */
  answer: string | null;
  /** 그 surface의 어느 판이든 rewind가 숨겼다. 그 뒤 update와 action은 받지 않는다. */
  invalid: boolean;
};

export function latestSurface(
  sql: Query,
  session: string,
  surfaceId: string,
): LatestSurface | null {
  const rows = sql.all(
    `select u.revision, u.message, u.messages, u.answered_by,
            m.created_seq as at_seq, a.created_seq as answer_seq
     from ui_surfaces u
       join messages m on m.id = u.message
       left join messages a on a.id = u.answered_by
     where u.session = ? and u.surface_id = ?
     order by u.revision`,
    [session, surfaceId],
  );
  const last = rows.at(-1);
  if (last === undefined) return null;
  const hidden = hiddenRanges({ sql }, session);
  return {
    revision: Number(last["revision"]),
    message: String(last["message"]),
    messages: String(last["messages"]),
    answer:
      last["answer_seq"] === null ||
      last["answer_seq"] === undefined ||
      inHiddenRange(hidden, String(last["answer_seq"]))
        ? null
        : String(last["answered_by"]),
    invalid: rows.some((row) => inHiddenRange(hidden, String(row["at_seq"]))),
  };
}

export function insertRevision(
  sql: Pick<Sql, "run">,
  row: {
    session: string;
    surface_id: string;
    revision: number;
    message: string;
    messages: string;
  },
): void {
  sql.run(
    `insert into ui_surfaces (session, surface_id, revision, message, messages)
     values (?, ?, ?, ?, ?)`,
    [row.session, row.surface_id, row.revision, row.message, row.messages],
  );
}

export function markAnswered(
  sql: Pick<Sql, "run">,
  session: string,
  surfaceId: string,
  revision: number,
  message: string,
): void {
  sql.run(
    `update ui_surfaces set answered_by = ?
     where session = ? and surface_id = ? and revision = ?`,
    [message, session, surfaceId, revision],
  );
}

/** 이 메시지에 답으로 표시된 판이 있는가(queued-edit이 고치기를 막는다). */
export function answeredBy(sql: Pick<Sql, "get">, message: string): boolean {
  return (
    sql.get("select 1 as found from ui_surfaces where answered_by = ?", [
      message,
    ]) !== undefined
  );
}

/** Fork가 복사한 메시지(원본 id -> 복사 id)의 판만 새 session에 옮긴다. 숨겨 복사하지 않은 판은 옮기지 않는다. */
export function copySurfacesForFork(
  sql: Pick<Sql, "all" | "run">,
  from: string,
  to: string,
  messageMap: ReadonlyMap<string, string>,
): void {
  const rows = sql.all(
    `select surface_id, revision, message, messages, answered_by
     from ui_surfaces where session = ?`,
    [from],
  );
  for (const row of rows) {
    const copy = messageMap.get(String(row["message"]));
    if (copy === undefined) continue;
    const answered =
      row["answered_by"] === null || row["answered_by"] === undefined
        ? null
        : (messageMap.get(String(row["answered_by"])) ?? null);
    sql.run(
      `insert into ui_surfaces (session, surface_id, revision, message, messages, answered_by)
       values (?, ?, ?, ?, ?, ?)`,
      [
        to,
        String(row["surface_id"]),
        Number(row["revision"]),
        copy,
        String(row["messages"]),
        answered,
      ],
    );
  }
}
