import type { SchemaStep } from "../../../protocol/server/mod.ts";

// 보관한 session을 `resume`이 다시 연다(a2a verbs). 보관을 되돌릴 수 없게 막던 trigger를 지운다. 보관이 한 일 가운데 받은 call을
// receiver_ended로 닫은 것, 돌던 turn을 interrupted로 닫은 것, 되돌려 준 탭은 그대로 두고 다시 열어도 되살리지 않는다.
export const SESSION_REOPEN_SCHEMA_STEP: SchemaStep = {
  id: "lophn-agent.sessions.reopen",
  sql: "drop trigger sessions_archived_terminal;",
};
