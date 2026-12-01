import { ok, type Result } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import type {
  MemoryEntry,
  MemoryScope,
} from "../../../protocol/lophn-agent/memory.ts";
import {
  isCodingBuiltin,
  isLophn,
  workspaceOfLophn,
} from "../../../protocol/lophn-agent/workspaces.ts";
import type { Sql } from "../../../protocol/server/mod.ts";
import { type MemoryRef, refsOf } from "./refs.ts";

type Db = Pick<Sql, "get" | "all" | "run">;
type Query = Pick<Sql, "get" | "all">;

export type ScopeColumns = {
  scope: "global" | "workspace" | "agent";
  owner: string | null;
};

export function columnsOf(scope: MemoryScope): ScopeColumns {
  if (scope.kind === "global") return { scope: "global", owner: null };
  if (scope.kind === "agent") return { scope: "agent", owner: scope.agent };
  return { scope: "workspace", owner: scope.workspace.id };
}

export function scopeOf(columns: ScopeColumns): MemoryScope {
  if (columns.scope === "global") return { kind: "global" };
  if (columns.scope === "agent") {
    return { kind: "agent", agent: columns.owner as Id<"agt"> };
  }
  const owner = columns.owner!;
  return {
    kind: "workspace",
    workspace: owner.startsWith("app_")
      ? { kind: "app", id: owner as Id<"app"> }
      : { kind: "project", id: owner as Id<"prj"> },
  };
}

// 부른 session의 agent가 정하는 범위다. session을 모르면 undefined, 범위가 없는 agent면 null이다.
// Home lophn은 global, project·앱 lophn은 그 workspace, 내장 coding agent는 session이 있는 workspace(없으면 global),
// 사람이 만든 agent는 자기 agent다.
export function scopeOfSession(
  q: Query,
  session: string,
): MemoryScope | null | undefined {
  const row = q.get(
    "select agent, workspace_kind, workspace_id from sessions where id = ?",
    [session],
  );
  if (row === undefined) return undefined;
  const agent = String(row["agent"]);
  if (isLophn(agent)) {
    const workspace = workspaceOfLophn(agent);
    return workspace === null
      ? { kind: "global" }
      : { kind: "workspace", workspace: workspace as never };
  }
  if (isCodingBuiltin(agent)) {
    return row["workspace_kind"] === null
      ? { kind: "global" }
      : {
          kind: "workspace",
          workspace: {
            kind: row["workspace_kind"],
            id: row["workspace_id"],
          } as never,
        };
  }
  return agent.startsWith("agt_")
    ? { kind: "agent", agent: agent as Id<"agt"> }
    : null;
}

export const sameScope = (a: ScopeColumns, b: ScopeColumns): boolean =>
  a.scope === b.scope && a.owner === b.owner;

const COLUMNS = "id, scope, owner, text, written_at, session, version, seq";

export type EntryRow = ScopeColumns & {
  id: string;
  text: string;
  written_at: string;
  session: string | null;
  version: number;
  seq: number;
};

function rowOf(row: Record<string, unknown>): EntryRow {
  return {
    id: String(row["id"]),
    scope: row["scope"] as ScopeColumns["scope"],
    owner: row["owner"] === null ? null : String(row["owner"]),
    text: String(row["text"]),
    written_at: String(row["written_at"]),
    session: row["session"] === null ? null : String(row["session"]),
    version: Number(row["version"]),
    seq: Number(row["seq"]),
  };
}

export function loadRow(q: Query, id: string): EntryRow | undefined {
  const row = q.get(`select ${COLUMNS} from memory_entries where id = ?`, [id]);
  return row === undefined ? undefined : rowOf(row);
}

function entryOf(row: EntryRow, refs: MemoryRef[]): MemoryEntry {
  return {
    id: row.id as Id<"mem">,
    scope: scopeOf(row),
    text: row.text,
    written_at: row.written_at,
    session: row.session as Id<"ses"> | null,
    refs,
  };
}

function refsByEntry(rows: readonly Record<string, unknown>[]) {
  const refs = new Map<string, MemoryRef[]>();
  for (const row of rows) {
    const list = refs.get(String(row["entry"])) ?? [];
    list.push({
      kind: row["kind"] as MemoryRef["kind"],
      id: String(row["object"]),
    });
    refs.set(String(row["entry"]), list);
  }
  return refs;
}

// 범위의 항목을 싣는 순서(seq)로 읽는다.
export function entriesOf(q: Query, scope: MemoryScope): MemoryEntry[] {
  const { scope: kind, owner } = columnsOf(scope);
  const refs = refsByEntry(
    q.all(
      `select r.entry, r.kind, r.object from memory_entry_refs r
         join memory_entries e on e.id = r.entry
        where e.scope = ? and e.owner is ?
        order by r.rowid`,
      [kind, owner],
    ),
  );
  return q
    .all(
      `select ${COLUMNS} from memory_entries where scope = ? and owner is ? order by seq`,
      [kind, owner],
    )
    .map(rowOf)
    .map((row) => entryOf(row, refs.get(row.id) ?? []));
}

export function loadEntry(q: Query, id: string): MemoryEntry | undefined {
  const row = loadRow(q, id);
  if (row === undefined) return undefined;
  return entryOf(
    row,
    refsByEntry(
      q.all(
        "select entry, kind, object from memory_entry_refs where entry = ? order by rowid",
        [id],
      ),
    ).get(id) ?? [],
  );
}

// 한도는 범위 하나의 항목 글 byte 합으로 센다.
export function scopeBytes(q: Query, scope: ScopeColumns): number {
  const row = q.get(
    `select coalesce(sum(length(cast(text as blob))), 0) as bytes
       from memory_entries where scope = ? and owner is ?`,
    [scope.scope, scope.owner],
  );
  return Number(row?.["bytes"] ?? 0);
}

export function nextSeq(q: Query): number {
  const row = q.get(
    "select coalesce(max(seq), 0) + 1 as next from memory_entries",
    [],
  );
  return Number(row!["next"]);
}

// ref 행은 늘 글에서 다시 만든다.
function writeRefs(db: Db, entry: string, text: string): void {
  db.run("delete from memory_entry_refs where entry = ?", [entry]);
  for (const ref of refsOf(text)) {
    db.run(
      "insert into memory_entry_refs (entry, kind, object) values (?, ?, ?)",
      [entry, ref.kind, ref.id],
    );
  }
}

export function insertEntry(db: Db, row: EntryRow): void {
  db.run(
    `insert into memory_entries (${COLUMNS}) values (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.scope,
      row.owner,
      row.text,
      row.written_at,
      row.session,
      row.version,
      row.seq,
    ],
  );
  writeRefs(db, row.id, row.text);
}

export function updateEntry(
  db: Db,
  id: string,
  change: {
    text: string;
    written_at: string;
    session: string | null;
    version: number;
  },
): void {
  db.run(
    `update memory_entries set text = ?, written_at = ?, session = ?, version = ? where id = ?`,
    [change.text, change.written_at, change.session, change.version, id],
  );
  writeRefs(db, id, change.text);
}

// 지우기의 한 길이다: object graph의 memory_entry `erase`, agent를 지울 때, rewind가 쓴다. 이력 줄은 남긴다.
export function eraseEntry(db: Db, id: string): Result<void> {
  db.run("delete from memory_entry_refs where entry = ?", [id]);
  db.run("delete from memory_entries where id = ?", [id]);
  return ok(undefined);
}

// session을 지우면 그 session의 이력 줄도 간다.
export function eraseSessionChanges(db: Db, session: string): Result<void> {
  db.run("delete from memory_entry_changes where session = ?", [session]);
  return ok(undefined);
}

export type ChangeLine = {
  entry: string;
  version: number;
  session: string;
  turn: string;
  tool_call: string;
  checkpoint: string;
  scope: ScopeColumns["scope"];
  owner: string | null;
  seq: number;
  before_text: string | null;
  after_text: string | null;
};

export function recordChange(db: Db, line: ChangeLine): void {
  db.run(
    `insert into memory_entry_changes
       (entry, version, session, turn, tool_call, checkpoint, scope, owner, seq, before_text, after_text, reverted)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [
      line.entry,
      line.version,
      line.session,
      line.turn,
      line.tool_call,
      line.checkpoint,
      line.scope,
      line.owner,
      line.seq,
      line.before_text,
      line.after_text,
    ],
  );
}
