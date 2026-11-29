import type { SchemaStep } from "../../../protocol/server/mod.ts";

// 대화 안 surface의 판 표다. update와 사람 action 검사가 이 표만 읽는다(session의 message 본문을 훑지 않는다).
// `messages`는 그 판의 정규 surface(`normalizeSurface`의 JSON)다: writer transaction은 blob bytes를 읽지 못해
// update를 마지막 판에 접으려면 그 판이 SQL에 있어야 한다. `answered_by`는 그 판에 답한 사람 메시지이고
// 메시지를 줄에서 빼면(FK) 비워져 다시 답할 수 있다.
// 낸 step 목록의 맨 끝에 붙어야 해서(schema-steps.lock.json) WIRINGS 맨 뒤 wiring(ui-surfaces)의 schemaStepsAfterTeams에서 잇는다.
export const UI_SURFACES_SCHEMA_STEP: SchemaStep = {
  id: "lophn-agent.ui-surfaces.tables",
  sql: `
create table ui_surfaces (
  session text not null references sessions (id) on delete cascade,
  surface_id text not null,
  revision integer not null check (revision >= 1),
  message text not null unique references messages (id) on delete cascade,
  messages text not null check (json_valid(messages)),
  answered_by text references messages (id) on delete set null,
  primary key (session, surface_id, revision)
) strict;`,
};
