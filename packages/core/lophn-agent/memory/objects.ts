import type {
  LedgerReference,
  ObjectDeclarations,
  Query,
} from "../../object-graph/declare.ts";
import { eraseEntry, eraseSessionChanges } from "./store.ts";

const firstLine = (text: unknown) => String(text).split("\n")[0]!.slice(0, 80);

const found = (rows: readonly Record<string, unknown>[]) =>
  rows.map((row) => ({
    id: String(row["id"]),
    label: firstLine(row["text"]),
  }));

const ownedBy = (where: string) => (q: Query, target: string) =>
  found(
    q.all(`select id, text from memory_entries where ${where} = ?`, [target]),
  );

// 대상 하나만 가리키는 항목(ref 행이 그 대상 하나뿐)과 다른 것도 가리키는 항목은 정책이 갈려 참조가 둘이다.
// "그 대상만 가리키나"는 ref 행으로 센다(이미 지운 대상의 행도 센다): find는 ledger 질의만 받아 다른 module의 object가 있는지 묻지 못한다.
const referring =
  (kind: string, count: "= 1" | "> 1") => (q: Query, target: string) =>
    found(
      q.all(
        `select id, text from memory_entries
          where id in (select entry from memory_entry_refs where kind = ? and object = ?)
            and (select count(*) from memory_entry_refs x where x.entry = memory_entries.id) ${count}`,
        [kind, target],
      ),
    );

const REF_KINDS = ["app", "project", "agent"] as const;

// 범위의 주인: 앱 workspace의 항목은 앱과, agent의 항목은 agent와 같이 지워진다(지금 file째 지우는 것과 같다).
const owners: LedgerReference[] = REF_KINDS.map((kind) => ({
  name: `lophn-agent.memory_entries.owner.${kind}`,
  from: "memory_entry",
  to: kind,
  by: "id",
  table: "memory_entries",
  column: "owner",
  on_delete: "cascade",
  on_archive: "keep",
  find: ownedBy(
    kind === "agent"
      ? "scope = 'agent' and owner"
      : "scope = 'workspace' and owner",
  ),
}));

// 가리키는 object: 그 대상만 가리키는 항목은 같이 지우고(보관이면 싣지 않고 쉰다), 다른 것도 가리키는 항목은 남겨 deleted로 싣는다.
const referred: LedgerReference[] = REF_KINDS.flatMap((kind) => [
  {
    name: `lophn-agent.memory_entry_refs.object.${kind}.only`,
    from: "memory_entry",
    to: kind,
    by: "id",
    table: "memory_entry_refs",
    column: "object",
    on_delete: "cascade",
    on_archive: "pause",
    find: referring(kind, "= 1"),
  },
  {
    name: `lophn-agent.memory_entry_refs.object.${kind}.shared`,
    from: "memory_entry",
    to: kind,
    by: "id",
    table: "memory_entry_refs",
    column: "object",
    on_delete: "keep",
    on_archive: "keep",
    find: referring(kind, "> 1"),
  },
]);

export const MEMORY_DECLARATIONS: ObjectDeclarations = {
  kinds: [
    {
      kind: "memory_entry",
      lives: "ledger",
      lifecycle: ["delete"],
      label(q, id) {
        const row = q.get("select text from memory_entries where id = ?", [id]);
        return row === undefined ? null : firstLine(row["text"]);
      },
      // 이력 줄은 남긴다: 그 session이 지운 항목을 rewind가 되살린다. 이력은 session과 같이 지워진다.
      erase: (tx, id) => eraseEntry(tx.sql, id),
    },
  ],
  references: [
    ...owners,
    ...referred,
    // session을 지워도 항목은 남는다(지금과 같다).
    {
      name: "lophn-agent.memory_entries.session",
      from: "memory_entry",
      to: "session",
      by: "id",
      table: "memory_entries",
      column: "session",
      on_delete: "keep",
      on_archive: "keep",
      find: ownedBy("session"),
    },
    {
      name: "lophn-agent.memory_entry_changes.session",
      from: null,
      to: "session",
      by: "id",
      table: "memory_entry_changes",
      column: "session",
      on_delete: "cascade",
      on_archive: "keep",
      find: (q, target) =>
        q
          .all(
            "select rowid as id, entry as text from memory_entry_changes where session = ?",
            [target],
          )
          .map((row) => ({
            id: String(row["id"]),
            label: String(row["text"]),
          })),
      erase: (tx, target) => eraseSessionChanges(tx.sql, target),
    },
  ],
};
