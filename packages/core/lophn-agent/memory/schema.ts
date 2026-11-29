import type { SchemaStep } from "../../../protocol/server/mod.ts";

// agent memory의 항목이다. owner는 global이면 null, workspace면 prj_·app_ id, agent면 agt_ id다. 다른 module 표로 가는 foreign key는
// 두지 않는다: 참조는 object graph 선언이 지키고, session을 지워도 항목은 남는다. seq는 싣는 순서다.
// memory_entry_changes는 agent의 쓰기마다 한 줄이다(rewind가 쓴다). before_text가 null이면 없던 항목, after_text가 null이면
// 지운 항목이다. memory_entries로 가는 foreign key를 두지 않는 것은 지운 항목의 이력이 rewind에 남아야 해서다.
export const MEMORY_SCHEMA_STEP: SchemaStep = {
  id: "lophn-agent.memory.entries",
  sql: `
create table memory_entries (
  id text primary key,
  scope text not null check (scope in ('global', 'workspace', 'agent')),
  owner text,
  text text not null check (length(trim(text)) > 0),
  written_at text not null,
  session text,
  version integer not null check (version >= 1),
  seq integer not null,
  check ((scope = 'global') = (owner is null))
) strict;
create index memory_entries_scope on memory_entries (scope, owner, seq);
create table memory_entry_refs (
  entry text not null references memory_entries (id) on delete cascade,
  kind text not null check (kind in ('app', 'project', 'agent')),
  object text not null,
  primary key (entry, kind, object)
) strict;
create index memory_entry_refs_object on memory_entry_refs (kind, object);
create table memory_entry_changes (
  entry text not null,
  version integer not null,
  session text not null,
  turn text not null,
  tool_call text not null,
  checkpoint text not null,
  scope text not null,
  owner text,
  seq integer not null,
  before_text text,
  after_text text,
  reverted integer not null default 0 check (reverted in (0, 1))
) strict;
create index memory_entry_changes_session on memory_entry_changes (session, reverted);`,
};
