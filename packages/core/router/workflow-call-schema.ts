import type { SchemaStep } from "../../protocol/server/mod.ts";

// workflow step이 보통 call이 된다. 낸 step의 SQL은 고치지 않고 새 step으로 더한다(WIRINGS 맨 뒤 wiring의 schemaStepsAfterTeams).
// - `workflow_instance`·`workflow_task`: workflow가 보낸 call의 instance와 task 키. 둘이 함께 있거나 함께 없다. 보낸 쪽 칸이 셋 다 비면(program)
//   workflow call이거나 workflow가 다른 컴퓨터로 넘긴 call이다. 다른 컴퓨터에서 받은 workflow call은 보낸 쪽이 그 기계다(`from_machine`).
// - `result_meta`: 받은 session이 `lophn result`로 적은 산출물 경로·구조화 값·다음 step(JSON). 끝난 행은 바뀌지 않는다.
// - `result`: 앱이 받은 답 말고도 workflow call의 결과 글을 싣는다.
// 표를 다시 짜면 index와 trigger가 같이 사라져 지금 모양 그대로 다시 만든다. 행은 칸 이름으로 옮긴다.
const AGENT_CALLS_COLUMNS = `call, from_session, "to", receiver_session, reply, state, fail_reason, dedup,
  consumed, unattended, created_at, state_at, ask, from_app, result, from_machine, delivery, remote_session`;

export const workflowCallSchemaSteps: readonly SchemaStep[] = [
  {
    id: "router.workflow-call.agent-calls",
    sql: `
create table agent_calls_new (
  call text primary key,
  from_session text,
  "to" text not null,
  receiver_session text,
  reply text not null check (reply in ('none', 'result', 'conversation')),
  state text not null check (state in ('accepted', 'done', 'failed', 'cancelled')),
  fail_reason text check (fail_reason is null or fail_reason in ('not_found', 'closed', 'receiver_ended', 'lophn_restarted', 'expired', 'skipped', 'old_version')),
  dedup text,
  consumed integer not null default 0 check (consumed in (0, 1)),
  unattended integer not null default 0 check (unattended in (0, 1)),
  created_at text not null,
  state_at text not null,
  ask text check (ask is null or ask in ('question', 'approval')),
  from_app text,
  result text,
  from_machine text,
  delivery text check (delivery is null or delivery in ('pending', 'unknown', 'held', 'running')),
  remote_session text,
  workflow_instance text,
  workflow_task text,
  result_meta text check (result_meta is null or json_valid(result_meta)),
  check ((state = 'failed') = (fail_reason is not null)),
  check (((from_session is not null) + (from_app is not null) + (from_machine is not null)) = 1
    or (from_session is null and from_app is null and from_machine is null
      and (workflow_instance is not null or json_extract("to", '$.kind') = 'remote'))),
  check ((workflow_instance is null) = (workflow_task is null)),
  check (workflow_instance is null or (from_session is null and from_app is null)),
  check (result is null or from_app is not null or workflow_instance is not null)
);
insert into agent_calls_new (${AGENT_CALLS_COLUMNS})
select ${AGENT_CALLS_COLUMNS} from agent_calls;
drop table agent_calls;
alter table agent_calls_new rename to agent_calls;
create unique index agent_calls_dedup on agent_calls (from_session, dedup)
  where dedup is not null;
create unique index agent_calls_app_dedup on agent_calls (from_app, dedup)
  where dedup is not null;
create index agent_calls_receiver on agent_calls (receiver_session)
  where state = 'accepted';
create index agent_calls_unconsumed on agent_calls (consumed)
  where state = 'accepted';
create trigger agent_calls_finished_stays before update on agent_calls
  when old.state <> 'accepted'
begin
  select raise(abort, 'a finished call does not change');
end;`,
  },
];
