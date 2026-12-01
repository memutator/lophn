import type { SchemaStep } from "../../../protocol/server/mod.ts";

// session 하나 = 대화 하나. harness(CLI)가 붙인 session id는 기록(`sessions` 행) 안의 사슬 `session_harness_ids`가 갖고(한 harness id는
// 기록 하나, `(harness, harness_id)` 유일), Recent 줄이던 것(이름, 이름 고정, cwd, folder, 마지막 시각)은 `sessions`의 카드 칸이다.
// 옛 칸 `sessions.harness_session`은 사슬의 첫 고리(`created`)로 옮기고 지운다. 같은 harness id를 가진 행이 둘이면(보관한 팀원을 다시 열어
// 새 행이 생긴 경우) 열린 것, 그 가운데 새것이 id를 갖고 나머지 행은 id 없이 남는다: 행도 사람의 data라 지우지 않는다.
// 칸이 없어지는 표 다시 짓기라서 trigger와 index를 지금 모양 그대로 다시 만든다(`open-harness` step이 본보기). 낸 step 목록의 끝에
// 붙어야 해서(schema-steps.lock.json) WIRINGS 맨 뒤 wiring의 schemaStepsAfterTeams 끝에서 잇는다.
export const AGENT_SESSION_SCHEMA_STEP_ID = "lophn-agent.sessions.harness-ids";

// `harness_gui`는 GUI 화면(`gui`)이 아니라 "이 기록의 turn을 어디서 도나"를 말한다: 1이면 터미널 탭(TUI·GUI 화면)이고 0이면 터미널 없는 background
// 실행이다. 대화의 주소가 탭(`trm_`)과 기록(`ses_`)으로 갈린 뒤라 이름을 그 뜻으로 바꾼다. 표를 다시 짓지 않고 칸 이름만 바꾸며 SQLite가
// trigger·check의 이름도 따라 바꾼다.
export const SESSION_IN_TAB_SCHEMA_STEP_ID = "lophn-agent.sessions.in-tab";

export const agentSessionSchemaSteps: readonly SchemaStep[] = [
  {
    id: AGENT_SESSION_SCHEMA_STEP_ID,
    foreignKeys: "off",
    sql: `
create table session_harness_ids (
  session text not null references sessions (id) on delete cascade,
  seq integer not null check (seq >= 1),
  harness text not null check (length(harness) between 1 and 200),
  harness_id text not null check (length(harness_id) > 0),
  origin text not null check (origin in ('created', 'adopted', 'resumed', 'forked')),
  at integer not null,
  primary key (session, seq),
  unique (harness, harness_id)
) strict;
insert into session_harness_ids (session, seq, harness, harness_id, origin, at)
select id, 1, harness, harness_session, 'created', cast(strftime('%s', 'now') as integer) * 1000
from (
  select id, harness, harness_session,
    row_number() over (partition by harness, harness_session order by (lifecycle = 'open') desc, created_seq desc) as pick
  from sessions
  where harness_session is not null
)
where pick = 1;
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
  name text check (name is null or length(trim(name)) > 0),
  name_pinned integer not null default 0 check (name_pinned in (0, 1)),
  cwd text,
  folder_ref text,
  last_at integer,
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
  skip, created_seq, state_seq, harness, called_from_kind, called_from_id, spawned_by, opened_by_app,
  harness_gui, opened_by_machine, runs_on, workflow_origin, permission_mode, worktree_id, opener, credentials, harness_account)
select id, agent, project, app, workspace_kind, workspace_id, title, lifecycle,
  forked_from_session, forked_from_through_seq, model_selection, compaction_through_seq, compaction_summary_call,
  skip, created_seq, state_seq, harness, called_from_kind, called_from_id, spawned_by, opened_by_app,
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
end;
create index sessions_recent on sessions (project, last_at) where last_at is not null;`,
  },
  {
    id: SESSION_IN_TAB_SCHEMA_STEP_ID,
    sql: "alter table sessions rename column harness_gui to in_tab;",
  },
];
