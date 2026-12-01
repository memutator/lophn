import type { SchemaStep } from "../../../protocol/server/mod.ts";

// 실패한 turn의 원인(`turns.failure`)과 session 기록의 마지막 종료 결과(`sessions.last_turn`)다(roadmap `session-activity.md` "실패 결과").
// 옛 원인 한 줄(`result_facts`의 `failure_detail`, 시작하지 못한 turn만 가졌다)은 원인으로 옮기고, 끝난 turn이 있는 session은 가장 늦게 끝난
// turn을 마지막 결과로 채운다. 끝난 turn은 trigger가 막으므로 잠시 내렸다 같은 모양으로 다시 둔다(`drop-active-limit`이 본보기). 낸 step
// 목록의 끝에 붙어야 해서(schema-steps.lock.json) WIRINGS 맨 뒤 wiring의 schemaStepsAfterTeams 끝에서 잇는다.
export const TURN_FAILURE_SCHEMA_STEP: SchemaStep = {
  id: "lophn-agent.turns.failure",
  sql: `
alter table turns add column failure text check (failure is null or json_valid(failure));
alter table sessions add column last_turn text check (last_turn is null or json_valid(last_turn));
drop trigger turns_finished_terminal;
update turns set
  failure = json_object(
    'source', 'lophn',
    'class', 'configuration',
    'code', null,
    'http_status', null,
    'message', substr('The turn could not start with the current settings: ' || json_extract(result_facts, '$.failure_detail'), 1, 500)
  ),
  result_facts = null
where state = 'finished'
  and result_facts is not null
  and json_valid(result_facts)
  and json_type(result_facts, '$.failure_detail') = 'text';
create trigger turns_finished_terminal
before update on turns
when old.state = 'finished'
begin
  select raise(abort, 'a finished turn is never reopened');
end;
update sessions set last_turn = (
  select json_object(
    'turn', t.id,
    'outcome', t.outcome_kind,
    'at', t.finished_at,
    'failure', json(t.failure)
  )
  from turns t
  where t.session = sessions.id and t.state = 'finished'
  order by t.finished_at desc, t.id desc
  limit 1
);`,
};
