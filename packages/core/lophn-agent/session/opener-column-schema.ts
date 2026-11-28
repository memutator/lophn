import type { SchemaStep } from "../../../protocol/server/mod.ts";

// session을 누가 열었는가(a2a verbs). 열 때 정해 바뀌지 않는다. 도달 규칙이 root의 보이지 않는 부모를 이 칸 하나로 읽는다:
// person은 사람이 연 root(서로 형제), workflow는 workflow engine이 연 root(같은 instance끼리 형제), 나머지(app, machine, job, run, agent)는 부모가
// 없어 형제도 없다. agent는 `spawn`이나 옛 `call send`가 연 것이다.
export const SESSION_OPENERS = [
  "person",
  "workflow",
  "app",
  "machine",
  "job",
  "run",
  "agent",
] as const;
export type SessionOpener = (typeof SESSION_OPENERS)[number];

const ADD_COLUMN = `
alter table sessions add column opener text not null default 'person'
  check (opener in ('person', 'workflow', 'app', 'machine', 'job', 'run', 'agent'));`;

const IMMUTABLE = `
create trigger sessions_opener_immutable
before update of opener on sessions
begin
  select raise(abort, 'the opener of a session is fixed');
end;`;

// 있는 session은 지금 남은 표시로 채운다. 순서는 가장 확실한 표시부터이고, 표시가 없으면 첫 메시지를 보낸 쪽을 본다(옛 `call send`가 연 root는 agent가 보낸
// 첫 call로, step을 싣고 간 program 메시지는 workflow로 알아본다). 그래도 없으면 사람이 연 root다.
export const SESSION_OPENER_SCHEMA_STEP: SchemaStep = {
  id: "lophn-agent.sessions.opener",
  sql: `${ADD_COLUMN}
update sessions set opener = case
  when spawned_by is not null then 'agent'
  when workflow_origin is not null then 'workflow'
  when opened_by_app is not null then 'app'
  when opened_by_machine is not null then 'machine'
  when exists (select 1 from job_runs j where j.session = sessions.id) then 'job'
  when exists (select 1 from runs r where r.session = sessions.id) then 'run'
  when called_from_kind is not null then 'agent'
  else coalesce((
    select case
      when m.from_kind = 'agent' then 'agent'
      when m.from_kind = 'program' and m.step_instance is not null then 'workflow'
      when m.from_kind = 'remote' then 'machine'
      when m.from_kind = 'app' then 'app'
    end
    from messages m where m.session = sessions.id order by m.created_seq limit 1
  ), 'person')
end;${IMMUTABLE}`,
};

// job과 run 표 없이 session 표만 만드는 test가 쓴다.
export const SESSION_OPENER_TEST_STEP: SchemaStep = {
  id: "lophn-agent.sessions.opener.test-sessions",
  sql: `${ADD_COLUMN}${IMMUTABLE}`,
};
