import type { SchemaStep } from "../../../protocol/server/mod.ts";

// `sessions.harness`가 runtime 이름을 받는다: 내장 다섯 목록 check를 "비어 있지 않은 글(200자까지)"로 넓힌다. 켜진 plugin의
// harness runtime(`plugin.<plugin>.<id>`)으로 연 agent의 session 행이 들어가야 한다. 어느 runtime을 지금 열 수 있는지는 session을
// 열 때 core의 `HarnessRegistry`가 정한다. check를 넓히는 것이라 표를 다시 짠다: 낸 step(`gui-member`)은 고치지 않고 새 step으로 더한다.
// 모든 칸, index, trigger는 지금 모양 그대로 옮긴다(앞 step들이 더한 칸까지). 낸 때 step 목록의 끝에 붙어야 해서(schema-steps.lock.json)
// WIRINGS 맨 뒤 wiring의 schemaStepsAfterTeams 끝에서 잇는다.
export const openHarnessSchemaSteps: readonly SchemaStep[] = [
  {
    id: "lophn-agent.sessions.open-harness",
    foreignKeys: "off",
    sql: `
create table sessions_new (
  id text primary key,
  agent text not null,
  project text,
  app text,
  workspace_kind text check (workspace_kind is null or workspace_kind in ('project', 'app')),
  workspace_id text,
  title text check (title is null or length(trim(title)) > 0),
  lifecycle text not null default 'open' check (lifecycle in ('open', 'archived')),
  forked_from_session text,
  forked_from_through_seq integer,
  model_selection text check (model_selection is null or json_valid(model_selection)),
  compaction_through_seq integer,
  compaction_summary_call text,
  skip integer not null default 0 check (skip in (0, 1)),
  created_seq integer not null check (created_seq >= 1),
  state_seq integer not null check (state_seq >= created_seq),
  harness text check (harness is null or length(harness) between 1 and 200),
  harness_session text check (harness_session is null or (harness is not null and length(harness_session) > 0)),
  called_from_kind text check (called_from_kind is null or called_from_kind in ('project', 'app')),
  called_from_id text check ((called_from_kind is null) = (called_from_id is null)),
  spawned_by text,
  opened_by_app text,
  harness_gui integer not null default 0 check (harness_gui in (0, 1)),
  opened_by_machine text,
  runs_on text,
  workflow_origin text check (workflow_origin is null or json_valid(workflow_origin)),
  permission_mode text not null default 'workspace' check (permission_mode in ('read_only', 'ask', 'workspace', 'full')),
  worktree_id text,
  opener text not null default 'person' check (opener in ('person', 'workflow', 'app', 'machine', 'job', 'run', 'agent')),
  credentials text check (credentials is null or json_valid(credentials)),
  harness_account text,
  check ((workspace_kind is null) = (workspace_id is null)),
  check (project is (case when workspace_kind = 'project' then workspace_id end)),
  check (app is (case when workspace_kind = 'app' then workspace_id end)),
  check ((forked_from_session is null) = (forked_from_through_seq is null)),
  check (forked_from_session is null or forked_from_session != id),
  check ((compaction_through_seq is null) = (compaction_summary_call is null)),
  check (harness_gui = 0 or harness is not null)
) strict;
insert into sessions_new (id, agent, project, app, workspace_kind, workspace_id, title, lifecycle,
  forked_from_session, forked_from_through_seq, model_selection, compaction_through_seq, compaction_summary_call,
  skip, created_seq, state_seq, harness, harness_session, called_from_kind, called_from_id, spawned_by, opened_by_app,
  harness_gui, opened_by_machine, runs_on, workflow_origin, permission_mode, worktree_id, opener, credentials, harness_account)
select id, agent, project, app, workspace_kind, workspace_id, title, lifecycle,
  forked_from_session, forked_from_through_seq, model_selection, compaction_through_seq, compaction_summary_call,
  skip, created_seq, state_seq, harness, harness_session, called_from_kind, called_from_id, spawned_by, opened_by_app,
  harness_gui, opened_by_machine, runs_on, workflow_origin, permission_mode, worktree_id, opener, credentials, harness_account
from sessions;
drop table sessions;
alter table sessions_new rename to sessions;
create index sessions_agent on sessions (agent, workspace_kind, workspace_id, lifecycle);
create index sessions_workflow_instance on sessions ((workflow_origin ->> '$.instance')) where workflow_origin is not null;
create trigger sessions_harness_immutable
before update of harness, harness_gui on sessions
begin
  select raise(abort, 'session harness is immutable');
end;
create trigger sessions_called_from_immutable
before update of called_from_kind, called_from_id on sessions
begin
  select raise(abort, 'session call origin is immutable');
end;
create trigger sessions_spawned_by_immutable
before update of spawned_by on sessions
begin
  select raise(abort, 'session spawn origin is immutable');
end;
create trigger sessions_identity_immutable
before update of id, agent, project, app, workspace_kind, workspace_id,
  forked_from_session, forked_from_through_seq,
  created_seq on sessions
begin
  select raise(abort, 'session identity is immutable');
end;
create trigger sessions_opened_by_app_immutable
before update of opened_by_app on sessions
begin
  select raise(abort, 'session opener is immutable');
end;
create trigger sessions_opened_by_machine_immutable
before update of opened_by_machine on sessions
begin
  select raise(abort, 'session opener is immutable');
end;
create trigger sessions_runs_on_immutable
before update of runs_on on sessions
begin
  select raise(abort, 'where a member runs is immutable');
end;
create trigger sessions_opener_immutable
before update of opener on sessions
begin
  select raise(abort, 'the opener of a session is fixed');
end;
create trigger sessions_worktree_id_immutable
before update of worktree_id on sessions
begin
  select raise(abort, 'session worktree_id is immutable');
end;`,
  },
];
