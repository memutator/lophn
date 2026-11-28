import type { SchemaStep } from "../../../protocol/server/mod.ts";

// session이 걸어 둔 기다림(`lophn wake`, `lophn monitor`). 걸린 동안만 state가 active이고, 끝나면 끝난 까닭과 시각이 남는다.
// spec은 그 종류의 대상(event의 앱·이름·컴퓨터, job, 터미널 탭)이다. due_at은 timer면 깨울 시각, 그 밖은 저절로 풀리는 시각이다.
export const SESSION_WAITS_SCHEMA_STEP: SchemaStep = {
  id: "lophn-agent.session-waits",
  sql: `
create table session_waits (
  id text primary key,
  session text not null,
  kind text not null check (kind in ('timer', 'event', 'job', 'terminal')),
  spec text not null check (json_valid(spec)),
  label text not null,
  note text,
  created_at text not null,
  due_at text not null,
  state text not null default 'active'
    check (state in ('active', 'fired', 'expired', 'cancelled', 'stopped')),
  ended_at text,
  check ((state = 'active') = (ended_at is null))
) strict;
create index session_waits_active on session_waits (session) where state = 'active';
create trigger session_waits_ended_stays
before update on session_waits
when old.state <> 'active'
begin
  select raise(abort, 'an ended wait does not change');
end;`,
};
