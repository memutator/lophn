import type { SchemaStep } from "../../../protocol/server/mod.ts";

// workflow step이 보통 call이 된다(`router/workflow-call-schema.ts`). messages의 `step_instance`·`step_name`이 call의 workflow 칸
// `workflow_instance`·`workflow_task`로 바뀐다: 받는 session의 이력이 `<lophn-call instance= task=>`를 같은 bytes로 다시 만든다.
// 옛 행의 task는 그 step 이름이다. 다른 컴퓨터에서 받은 workflow call은 보낸 쪽이 `remote`다.
// messages는 FK 자식(checkpoints, reverts)이 `on delete restrict`로 걸려 있어 FK를 끄고 다시 짠다(`foreignKeys: "off"`). 표를 다시 짜면
// index 둘과 trigger 다섯이 같이 사라져 지금 모양 그대로 다시 만든다. 행은 칸 이름으로 옮긴다.
const OLD_COLUMNS = `id, session, from_kind, from_ref, call, reply_to, refs, reply, event, fail_reason, delivery,
  unattended, step_instance, step_name, turn, body, created_seq, created_at, state_seq, shell, origin_app`;
const NEW_COLUMNS = `id, session, from_kind, from_ref, call, reply_to, refs, reply, event, fail_reason, delivery,
  unattended, workflow_instance, workflow_task, turn, body, created_seq, created_at, state_seq, shell, origin_app`;

export const workflowCallMessagesSchemaSteps: readonly SchemaStep[] = [
  {
    id: "lophn-agent.workflow-call.messages",
    foreignKeys: "off",
    sql: `
create table messages_new (
  id text primary key,
  session text not null references sessions (id) on delete restrict,
  from_kind text not null check (from_kind in ('human', 'program', 'agent', 'app', 'remote')),
  from_ref text,
  call text,
  reply_to text,
  refs text not null default '[]' check (json_valid(refs)),
  reply text check (reply in ('none', 'result', 'conversation')),
  event text,
  fail_reason text check (fail_reason in ('not_found', 'closed', 'receiver_ended', 'lophn_restarted', 'expired', 'skipped', 'old_version')),
  delivery text not null default 'next_turn' check (delivery in ('next_turn', 'steer')),
  unattended integer not null default 0 check (unattended in (0, 1)),
  workflow_instance text,
  workflow_task text,
  turn text,
  body text not null check (length(body) = 64),
  created_seq integer not null unique check (created_seq >= 1),
  created_at text not null,
  state_seq integer not null check (state_seq >= created_seq),
  shell integer not null default 0 check (shell in (0, 1)),
  origin_app text,
  check (origin_app is null or from_kind = 'human'),
  check ((from_kind in ('human', 'program')) = (from_ref is null)),
  check (delivery = 'next_turn' or from_kind = 'human'),
  check (unattended = 0 or from_kind = 'human'),
  check ((workflow_instance is null) = (workflow_task is null)),
  check (workflow_instance is null or from_kind in ('program', 'remote'))
) strict;
insert into messages_new (${NEW_COLUMNS})
select ${OLD_COLUMNS} from messages;
drop table messages;
alter table messages_new rename to messages;
create index messages_session_created on messages (session, created_seq);
create index messages_turn on messages (turn);
create trigger messages_body_fixed
before update of body on messages
when old.turn is not null or old.from_kind != 'human' or old.delivery != 'next_turn' or old.shell = 1
begin
  select raise(abort, 'a consumed message body is fixed');
end;
create trigger messages_content_immutable
before update of id, session, from_kind, from_ref, call, reply_to, refs,
  reply, event, fail_reason, delivery, unattended, workflow_instance, workflow_task, shell, origin_app, created_at on messages
begin
  select raise(abort, 'a confirmed message is never overwritten');
end;
create trigger messages_created_seq_fixed
before update of created_seq on messages
when old.turn is not null or old.from_kind != 'human' or old.delivery != 'next_turn' or old.shell = 1
begin
  select raise(abort, 'the order of a consumed message is fixed');
end;
create trigger messages_shell_human_only
before insert on messages
when new.shell = 1 and (new.from_kind != 'human' or new.delivery != 'next_turn')
begin
  select raise(abort, 'only a human next-turn message can be a shell record');
end;
create trigger messages_turn_fixed
before update of turn on messages
when old.turn is not null
begin
  select raise(abort, 'the turn that took a message is fixed');
end;`,
  },
];
