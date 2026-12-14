import type { SchemaStep } from "../../../protocol/server/mod.ts";

// `turns` 표. queue의 입력이 turn이 되는 순간 행이 생기므로 접수 상태가 없다. 같은 session에
// running인 turn은 하나뿐이다. 권한·질문 대기는 turn이 running인 채 session snapshot이 가진다.
// finished 행은 trigger가 다시 바꾸지 못하게 막아 결과를 한 번만 확정한다. session·message는 그 표를
// 소유한 concern에서 오므로 참조 검사 없이 ID만 둔다. turn은 끝난 session을 지울 때만 함께 지운다.
// mode는 시작 때 정한다. 도는 turn에 steer한 사람 메시지도 그 mode를 따른다.

export const turnSchemaSteps: readonly SchemaStep[] = [
  {
    id: "lophn-agent.turns.tables",
    sql: `
create table turns (
  id text primary key,
  session text not null,
  input_message text not null,
  state text not null check (state in ('running', 'finished')),
  basis text not null,
  started_at text not null,
  limits text not null,
  mode text not null check (mode in ('attended', 'unattended', 'skip')),
  elapsed_active_ms integer not null default 0 check (elapsed_active_ms >= 0),
  elapsed_stall_ms integer not null default 0 check (elapsed_stall_ms >= 0),
  elapsed_checkpoint_at text,
  finished_at text,
  outcome_kind text check (outcome_kind in ('completed', 'failed', 'interrupted')),
  outcome_reason text,
  result text,
  stop_request_key text,
  result_facts text,
  state_seq integer not null check (state_seq >= 1),
  check ((state = 'finished') = (finished_at is not null)),
  check ((state = 'finished') = (outcome_kind is not null)),
  check ((state = 'finished') = (result is not null)),
  check (outcome_kind is null or outcome_reason is not null)
) strict;
create unique index turns_running_session
  on turns (session) where state = 'running';
create unique index turns_input_message on turns (input_message);
create index turns_session on turns (session, started_at);
create trigger turns_identity_immutable
before update of id, session, input_message on turns
begin
  select raise(abort, 'turn identity is immutable');
end;
create trigger turns_started_immutable
before update of basis, started_at, limits, mode on turns
begin
  select raise(abort, 'turn basis, start, limits and mode are fixed once started');
end;
create trigger turns_finished_terminal
before update on turns
when old.state = 'finished'
begin
  select raise(abort, 'a finished turn is never reopened');
end;
create trigger turns_active_elapsed_monotonic
before update of elapsed_active_ms on turns
when new.elapsed_active_ms < old.elapsed_active_ms
begin
  select raise(abort, 'active time never decreases');
end;
create trigger turns_no_delete
before delete on turns
when old.state != 'finished'
begin
  select raise(abort, 'only finished turns of a deleted session are removed');
end;`,
  },
  {
    // 일한 시간 한도를 지웠다. 시작한 turn의 limits에서 active_ms를 뺀다. limits는 시작 뒤 고정이고
    // 끝난 turn은 다시 바뀌지 않으므로 두 trigger를 잠시 내렸다 같은 모양으로 다시 둔다.
    id: "lophn-agent.turns.drop-active-limit",
    sql: `
drop trigger turns_started_immutable;
drop trigger turns_finished_terminal;
update turns set limits = json_remove(limits, '$.active_ms')
  where json_type(limits, '$.active_ms') is not null;
create trigger turns_started_immutable
before update of basis, started_at, limits, mode on turns
begin
  select raise(abort, 'turn basis, start, limits and mode are fixed once started');
end;
create trigger turns_finished_terminal
before update on turns
when old.state = 'finished'
begin
  select raise(abort, 'a finished turn is never reopened');
end;`,
  },
];

// 직접 steer와 [지금 보내기]는 같은 순번을 쓴다. 종료할 때는 큐에 남은 입력 뒤에
// 승격 순서대로 붙인다. created_seq는 rewind와 fork가 참조하므로 이월로 바꾸지 않는다.
export const CARRY_STEERING_STEP: SchemaStep = {
  id: "lophn-agent.turns.carry-steering",
  sql: `
alter table messages add column queue_seq integer;
alter table messages add column steer_turn text;
create unique index messages_queue_seq on messages (queue_seq) where queue_seq is not null;
update messages set queue_seq = created_seq
  where turn is null and shell = 0;
create trigger messages_queue_append
after insert on messages
when new.turn is null and new.shell = 0
begin
  update messages set queue_seq = (select coalesce(max(queue_seq), 0) + 1 from messages where queue_seq is not null),
    steer_turn = case when new.delivery = 'steer' then
      (select id from turns where session = new.session and state = 'running') end
    where id = new.id;
end;
create trigger messages_queue_taken
after update of turn on messages
when new.turn is not null and old.queue_seq is not null
begin
  update messages set queue_seq = null, steer_turn = null where id = new.id;
end;
-- Fork copies have neither a checkpoint nor a non-shell turn of their own.
create view queued_messages as
  select m.* from messages m join sessions s on s.id = m.session
  where s.lifecycle = 'open' and m.turn is null and m.queue_seq is not null
    and m.delivery = 'next_turn' and m.steer_turn is null
    and (s.forked_from_session is null
      or exists (select 1 from checkpoints p where p.message = m.id and p.session = m.session)
      or exists (select 1 from messages c where c.session = m.session
        and c.shell = 0 and c.turn is not null and c.created_seq < m.created_seq));
drop trigger messages_content_immutable;
create trigger messages_content_immutable
before update of id, session, from_kind, from_ref, call, reply_to, refs,
  reply, event, fail_reason, unattended, workflow_instance, workflow_task, shell, origin_app, created_at on messages
begin
  select raise(abort, 'a confirmed message is never overwritten');
end;
create trigger messages_carried_checkpoint
after update of delivery on messages
begin
  insert into checkpoints (message, session) values (new.id, new.session);
end;
-- Old ledgers did not record promotion or carry time. Preserve their recovery order.
update messages set delivery = 'next_turn'
  where delivery = 'steer' and turn is null
    and (exists (select 1 from sessions where id = messages.session and forked_from_session is null)
      or exists (select 1 from turns t join messages r on r.id = t.input_message
        where t.session = messages.session and r.created_seq < messages.created_seq));
create trigger messages_delivery_fixed
before update of delivery on messages
when old.delivery != 'steer' or new.delivery != 'next_turn'
  or old.turn is not null or new.turn is not null
  or exists (select 1 from turns where session = old.session and state = 'running')
begin
  select raise(abort, 'only unconsumed steering can move to the next turn');
end;
create trigger turns_carry_steering
after update of state on turns
when old.state = 'running' and new.state = 'finished'
begin
  update messages set delivery = 'next_turn'
    where session = new.session and steer_turn = new.id and delivery = 'steer' and turn is null;
  update messages set steer_turn = null, queue_seq = tail.position
    from (
      select id as message, (select coalesce(max(queue_seq), 0) from messages where queue_seq is not null)
        + row_number() over (order by queue_seq) as position
      from messages where session = new.session and steer_turn = new.id and turn is null
    ) as tail
    where messages.id = tail.message;
end;`,
};
