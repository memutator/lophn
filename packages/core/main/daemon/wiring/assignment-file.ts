// 옛 앱 할당(`agent_assignments`) 표와 data step의 자리다. 이 컴퓨터 앱과 다른 컴퓨터 앱 모두 skill 배포(`deployed_skills`)로 바뀌어
// route·command·read는 걷어냈지만, 이미 적용한 ledger와 data root가 id를 기록하고 있어 step 목록에서 뺄 수 없다(빼면 기동을 거절한다).
import { ok } from "../../../../base/mod.ts";
import type { SchemaStep } from "../../../../protocol/server/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import type { WiringFactory } from "./context.ts";

const OLD_TABLE_STEPS: SchemaStep[] = [
  {
    id: "agent_assignments",
    sql: `
create table agent_assignments (
  agent text primary key,
  entries text not null,
  revision integer not null check (revision > 0),
  updated_at text not null
);`,
  },
];

export function createCoreRegistration() {
  return {
    schemaSteps: OLD_TABLE_STEPS,
  };
}

// 옛 판의 data step 둘(`agent_assignments` 표를 정의 파일의 `apps`로 옮기기, deny 규칙을 앱 slug로 바꾸기)이다. 이미 적용한 data root가
// id를 기록하고 있어 목록에서 뺄 수 없다. 할당(`apps`·`permissions`·`remote_apps`)은 `agents.drop-*` step이 지우므로 하는 일이 없다.
const retired = (id: string): DataStep => ({
  id,
  run: () => Promise.resolve(ok(undefined)),
});

export const assignmentFileWiring: WiringFactory = () => ({
  name: "assignment-file",
  dataSteps: [
    retired("approvals.assignment-file"),
    retired("approvals.deny-rule-slug"),
  ],
});
