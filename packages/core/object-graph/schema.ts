import type { SchemaStep } from "../../protocol/server/mod.ts";

// 지운 object의 일지다. 지우기 tx가 object마다 한 줄을 같이 쓰고(`remove.ts`), commit 뒤 정리(file, secret)와 설정 줄 정리가 다 끝나면
// main thread가 그 줄을 지운다. 기동 뒤에는 남은 줄만 다시 정리한다(기동 사이에 끊기거나 세 번 다시 해도 실패한 정리).
// "없어 보이는 것"으로 지운 것을 짐작하지 않기 위한 표다: 새 ledger나 되돌린 ledger는 지운 일이 없는 것과 같다.
// 낸 step 목록의 끝에 붙어야 해서(schema-steps.lock.json) WIRINGS 맨 뒤 wiring(agent-memory)의 schemaStepsAfterTeams 끝에서 잇는다.
export const OBJECT_REMOVALS_SCHEMA_STEP: SchemaStep = {
  id: "object-graph.removals",
  sql: `CREATE TABLE object_removals (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  removed_at TEXT NOT NULL,
  PRIMARY KEY (kind, id)
) STRICT;`,
};
