import type { SchemaStep } from "../../protocol/server/mod.ts";

// lophn이 띄우는 Claude Code·Codex의 추가 계정 레지스트리다. secret은 lophn이 갖지 않는다: 로그인 정보는 그 CLI가 계정 폴더
// (`<data>/harness-accounts/<claude|codex>/<id>/`)에 쓴다. active 행이 없으면 그 harness의 active는 사람의 기본 로그인
// (System default, `~/.claude`·`~/.codex`)이다. 같은 계정 판정은 (이메일 소문자, 조직·워크스페이스 id)다.
export const HARNESS_ACCOUNTS_SCHEMA_STEP: SchemaStep = {
  id: "harness-accounts.tables",
  sql: `
create table harness_accounts (
  id text primary key,
  harness text not null check (harness in ('claude-code', 'codex')),
  label text check (label is null or length(trim(label)) > 0),
  email text not null check (length(trim(email)) > 0),
  organization_id text,
  organization_name text,
  active integer not null check (active in (0, 1)),
  created_at text not null,
  revision integer not null check (revision >= 1)
) strict;
create unique index harness_accounts_one_active
  on harness_accounts (harness) where active = 1;
create index harness_accounts_harness on harness_accounts (harness, created_at, id);
create trigger harness_accounts_identity_immutable
before update of id, harness, created_at on harness_accounts
begin
  select raise(abort, 'harness account identity is immutable');
end;`,
};

// 사람의 기본 로그인(System default)에 붙인 사용자 지정 이름. 비어 있으면 기본 문구(System default)를 쓴다.
export const HARNESS_ACCOUNT_DEFAULTS_SCHEMA_STEP: SchemaStep = {
  id: "harness-accounts.default-labels",
  sql: `
create table harness_account_defaults (
  harness text primary key check (harness in ('claude-code', 'codex')),
  label text not null check (length(trim(label)) > 0)
) strict;`,
};
