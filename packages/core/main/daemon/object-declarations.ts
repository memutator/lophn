import { APPROVALS_OBJECTS } from "../../approvals/objects.ts";
import { ANNOTATION_OBJECTS } from "../../apps/annotations/objects.ts";
import { APP_OBJECTS } from "../../apps/objects.ts";
import { CONFIG_OBJECT_REFERENCES } from "../../config/object-references.ts";
import { CONTACT_OBJECTS } from "../../contacts/objects.ts";
import { FLOW_SDK_REVIEW_OBJECTS } from "../../follow-ups/objects.ts";
import {
  HARNESS_ACCOUNT_DECLARATIONS,
  harnessAccountNamesOf,
} from "../../harness-accounts/objects.ts";
import { JOB_OBJECTS } from "../../jobs/objects.ts";
import { agentObjects } from "../../lophn-agent/agents/objects.ts";
import { SKILL_DEPLOYMENT_SETTINGS } from "../../lophn-agent/extensions/objects.ts";
import { MEMORY_DECLARATIONS } from "../../lophn-agent/memory/objects.ts";
import {
  credentialNamesOf,
  PROVIDER_ACCOUNT_DECLARATIONS,
} from "../../lophn-agent/providers/objects.ts";
import { SESSION_ACCOUNT_REFERENCES } from "../../lophn-agent/session/credential-pin.ts";
import { SESSION_OBJECTS } from "../../lophn-agent/session/objects.ts";
import type { ObjectDeclarations } from "../../object-graph/declare.ts";
import { ARTIFACT_OBJECTS } from "../../projects/artifacts/objects.ts";
import { PROJECT_OBJECTS } from "../../projects/objects.ts";
import { ROUTER_OBJECTS } from "../../router/objects.ts";
import { COORDINATOR_OBJECTS } from "../../coordinator/objects.ts";
import { RUNS_OBJECTS } from "../../runs/objects.ts";
import { workflowObjects } from "../../workflows/objects.ts";
import { agentDirectory } from "./wiring/lophn-agent-team.ts";
import { workflowDirectoryOf } from "./wiring/workflows-files.ts";

// object 사이의 참조와 수명 선언을 모으는 목록이다. 선언은 module마다의 `objects.ts`가 값으로 내고, object graph가 feature
// module을 import하지 않도록 조립이 여기서 모아 넘긴다. writer Worker의 팀 등록 bundle과 main thread가 같은 목록을 읽는다.
// 항목은 값이거나, module이 혼자 만들 수 없는 것(core main이 꽂는 조회)을 받는 factory의 부름이다
// (예: `agentObjects({ directory: agentDirectory })`). file에 사는 kind는 늘 그 file을 읽는 것을 닫아 쥔 factory로 선언한다.
//
// 순서가 뜻을 가진다: 한 object를 지울 때 남의 참조(그 kind를 선언하지 않은 항목의 것)는 이 순서로 돈다. 앱 지우기는 지금처럼
// session → 앱이 보낸 call → 앱 범위 agent → 앱에 묶인 job 순서이고, 그 다음 앱 자신의 참조(`APP_OBJECTS`)와 마지막에 앱 행이다.
// 새 항목은 이 앞뒤를 지킨다.
export const OBJECT_DECLARATIONS: readonly ObjectDeclarations[] = [
  SESSION_OBJECTS,
  ROUTER_OBJECTS,
  agentObjects({ directory: agentDirectory }),
  JOB_OBJECTS,
  workflowObjects({
    directory: workflowDirectoryOf,
    accounts: {
      provider: credentialNamesOf,
      harness: harnessAccountNamesOf,
    },
  }),
  FLOW_SDK_REVIEW_OBJECTS,
  APP_OBJECTS,
  ANNOTATION_OBJECTS,
  PROJECT_OBJECTS,
  ARTIFACT_OBJECTS,
  PROVIDER_ACCOUNT_DECLARATIONS,
  HARNESS_ACCOUNT_DECLARATIONS,
  SESSION_ACCOUNT_REFERENCES,
  MEMORY_DECLARATIONS,
  CONFIG_OBJECT_REFERENCES,
  CONTACT_OBJECTS,
  SKILL_DEPLOYMENT_SETTINGS,
  APPROVALS_OBJECTS,
  RUNS_OBJECTS,
  COORDINATOR_OBJECTS,
];
