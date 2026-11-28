import type { SchemaStep } from "../../protocol/server/mod.ts";

// agent 사이의 답 방식 `conversation`이 없어졌다(a2a verbs). 저장된 행을 새 뜻으로 옮긴다.
// - 열려 있던(accepted) conversation call은 받는 turn이 이미 가져갔으면 done, 가져가지 않았으면(agent 보낸 것) 닫힌 call(`closed`)로 닫는다:
//   이어 갈 말이 없다. 닫힌 call의 아직 내지 않은 call mail은 지운다.
// - 남은 conversation은 `none`(결과가 돌아오지 않는 말)으로 바꾼다. 받은 메시지 기록의 답 방식 칸과 다른 컴퓨터로 갈 mail 안의 칸도 같다.
// CHECK 목록에는 conversation이 남는다(표를 다시 짜는 값이 크고 읽는 곳이 없다). 끝난 행과 확정된 메시지는 trigger가 막으므로 trigger를 잠시
// 내렸다 같은 정의로 다시 세운다.
export const NO_CONVERSATION_SCHEMA_STEP: SchemaStep = {
  id: "router.no-conversation",
  sql: `
drop trigger agent_calls_finished_stays;
update agent_calls
  set state = 'done', state_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  where reply = 'conversation' and state = 'accepted' and consumed = 1;
update agent_calls
  set state = 'failed', fail_reason = 'closed', state_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  where reply = 'conversation' and state = 'accepted' and from_session is not null;
update agent_calls set reply = 'none' where reply = 'conversation';
create trigger agent_calls_finished_stays before update on agent_calls
  when old.state <> 'accepted'
begin
  select raise(abort, 'a finished call does not change');
end;
drop trigger messages_content_immutable;
update messages set reply = 'none' where reply = 'conversation';
create trigger messages_content_immutable
before update of id, session, from_kind, from_ref, call, reply_to, refs,
  reply, event, fail_reason, delivery, unattended, step_instance, step_name, shell, origin_app, created_at on messages
begin
  select raise(abort, 'a confirmed message is never overwritten');
end;
update mail_outbox set mail = json_set(mail, '$.reply', 'none') where json_extract(mail, '$.reply') = 'conversation';
delete from mail_outbox where kind = 'call' and call in (select call from agent_calls where state <> 'accepted');
update mail_seen set mail = json_set(mail, '$.reply', 'none') where json_extract(mail, '$.reply') = 'conversation';`,
};
