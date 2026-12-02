import type { SchemaStep } from "../../../protocol/server/mod.ts";

// 다른 컴퓨터의 mail이 연 session이 이 컴퓨터에서 spawn하거나 새로 연 session은 이 칸에 그 기계를 이어받는다.
// `opened_by_machine`은 직접 mail이 연 session에만 남겨 `opened_by_machine !== null && spawned_by !== null`
// (다른 컴퓨터가 연 팀원) 판정과 겹치지 않게 한다. 열 때 정해 바뀌지 않는다.
export const REMOTE_ORIGIN_SCHEMA_STEP: SchemaStep = {
  id: "lophn-agent.sessions.remote-origin",
  sql: `
alter table sessions add column remote_origin text;
create trigger sessions_remote_origin_immutable
before update of remote_origin on sessions
begin
  select raise(abort, 'session remote origin is immutable');
end;`,
};
