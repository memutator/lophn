import { ok, type Result } from "../../../base/mod.ts";
import type { Sql, Tx } from "../../../protocol/server/mod.ts";
import { eraseEntry, insertEntry, loadRow, updateEntry } from "./store.ts";

type Query = Pick<Sql, "get" | "all">;

type Line = {
  rowid: number;
  entry: string;
  version: number;
  scope: "global" | "workspace" | "agent";
  owner: string | null;
  seq: number;
  before_text: string | null;
  after_text: string | null;
};

type RestorableEntry = {
  entry: string;
  own: Line[];
  first: Line;
  last: Line;
  now: ReturnType<typeof loadRow>;
};

function hasMemoryChangesTable(sql: Query): boolean {
  return (
    sql.get(
      "select 1 as found from sqlite_master where type = 'table' and name = 'memory_entry_changes'",
      [],
    ) !== undefined
  );
}

// `restoreMemory`와 미리 보기가 같은 기준으로 되돌릴 항목을 모은다.
function collectRestorableMemory(
  sql: Query,
  input: { session: string; checkpoint: string },
): RestorableEntry[] {
  if (!hasMemoryChangesTable(sql)) return [];
  const boundary = sql.get("select created_seq from messages where id = ?", [
    input.checkpoint,
  ]);
  if (boundary === undefined) return [];
  const lines = sql
    .all(
      `select c.rowid as rowid, c.entry, c.version, c.scope, c.owner, c.seq, c.before_text, c.after_text
         from memory_entry_changes c
         join messages m on m.id = c.checkpoint
        where c.session = ? and c.reverted = 0 and m.created_seq >= ?
        order by c.rowid`,
      [input.session, Number(boundary["created_seq"])],
    )
    .map(
      (row): Line => ({
        rowid: Number(row["rowid"]),
        entry: String(row["entry"]),
        version: Number(row["version"]),
        scope: row["scope"] as Line["scope"],
        owner: row["owner"] === null ? null : String(row["owner"]),
        seq: Number(row["seq"]),
        before_text:
          row["before_text"] === null ? null : String(row["before_text"]),
        after_text:
          row["after_text"] === null ? null : String(row["after_text"]),
      }),
    );
  const byEntry = new Map<string, Line[]>();
  for (const line of lines) {
    byEntry.set(line.entry, [...(byEntry.get(line.entry) ?? []), line]);
  }
  const restorable: RestorableEntry[] = [];
  for (const [entry, own] of byEntry) {
    const first = own[0]!;
    const last = own[own.length - 1]!;
    const now = loadRow(sql, entry);
    // 이 session의 마지막 쓰기가 남긴 상태(그 판, 또는 지운 상태) 그대로여야 되돌린다.
    const unchanged =
      last.after_text === null
        ? now === undefined
        : now?.version === last.version;
    if (!unchanged) continue;
    restorable.push({ entry, own, first, last, now });
  }
  return restorable;
}

// `restore_all` rewind로 실제로 사라지거나 옛 글로 돌아가거나 복원될 memory 항목 수.
export function countRestorableMemory(
  sql: Query,
  input: { session: string; checkpoint: string },
): number {
  let count = 0;
  for (const { first, now } of collectRestorableMemory(sql, input)) {
    const changes =
      first.before_text === null
        ? now !== undefined
        : now === undefined || now.text !== first.before_text;
    if (changes) count++;
  }
  return count;
}

// 그 session이 고른 checkpoint 뒤에 쓴 항목을, 항목마다 가장 이른 쓰기 전 글로 되돌린다(rewind_files를 고르는 범위와 같다).
// 그 뒤 사람이나 다른 session이 고쳤거나 가리키던 대상과 같이 지워진 항목은 건너뛴다(file의 edited_outside와 같다).
// 되돌린 줄은 reverted로 두어 다시 쓰지 않는다. 되돌린 글은 전에 있던 글이라 크기 한도는 보지 않는다.
export function restoreMemory(
  tx: Tx,
  input: { session: string; checkpoint: string },
): Result<void> {
  for (const { entry, own, first, last, now } of collectRestorableMemory(
    tx.sql,
    input,
  )) {
    if (first.before_text === null) {
      if (now !== undefined) eraseEntry(tx.sql, entry);
    } else if (now === undefined) {
      insertEntry(tx.sql, {
        id: entry,
        scope: last.scope,
        owner: last.owner,
        text: first.before_text,
        written_at: tx.now(),
        session: input.session,
        version: last.version,
        seq: last.seq,
      });
    } else {
      updateEntry(tx.sql, entry, {
        text: first.before_text,
        written_at: tx.now(),
        session: input.session,
        version: now.version + 1,
      });
    }
    for (const line of own) {
      tx.sql.run(
        "update memory_entry_changes set reverted = 1 where rowid = ?",
        [line.rowid],
      );
    }
  }
  return ok(undefined);
}
