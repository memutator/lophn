# ap-workflow-calls

workflow step을 보통 call로 보낸다. step의 결과는 call의 결과(turn 끝 마지막 글)이고, 다음 step·refs·data는 새 바닥 명령 `lophn result`로 그 결과에 싣는다. `kind: step` 메시지 길, `messages.step_*` 칸, `lophn workflow report`를 지운다.

- 단위: ap (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/router/**`
  - `packages/core/workflows/**`
  - `packages/core/main/flow-host/**`
  - `packages/core/main/daemon/wiring/{workflows.ts,turn-result.ts,turn-result_test.ts,jobs.ts,jobs-registration.ts,workflows-delete_test.ts,workflows-files_test.ts,agent-memory.ts}`
  - `packages/core/storage/migration/schema-steps.lock.json`
  - `packages/core/lophn-agent/session/{model.ts,fork.ts,opener-schema.ts,opener-column-schema.ts,remote-sender-schema.ts,commands_test.ts}`
  - `packages/core/lophn-agent/workspaces/{messages.ts,workspaces_test.ts}`
  - `packages/core/lophn-agent/run-loop/{commands.ts,input-text.ts,input-text_test.ts}`
  - `packages/core/remote/mail-entry.ts`
  - `packages/core/main/daemon/session-opener-migration_test.ts`
  - `packages/protocol/workflows/**`
  - `packages/protocol/lophn-agent/{input-tags.ts,inputs.ts,mail.ts}`
  - `packages/protocol/coding-agent/{prompt-title.ts,hook-signal_test.ts}`
  - `packages/core/harness-gui/claude_test.ts`
  - `packages/cli/commands/{workflow.ts,result.ts}` (`result.ts`는 새 file)
  - `packages/core/agent-workspaces/prompts/prompts.ts`
  - `packages/core/agent-workspaces/skills/{write-workflow,write-skill,update}/**`
  - `packages/coding-agent/skills/lophn-agent.ts` (report를 가르치는 줄만)
  - `packages/sdk/{flow,declaration,agent}/**`, `packages/core/agent-workspaces/skills/migrate-sdk/{flow-*,declaration-*,agent-*}.md`
  - `packages/shell/renderer/workspace/**` 가운데 workflow report 줄을 읽는 file(`workflow-desk-sync*`, `sidebar/panel-sessions_test.ts` 등. 고친 file을 보고에 적는다)
  - `project-docs/flows/{areas/automation.yaml,journeys/agent-automation.yaml,tests/core-rest.yaml,tests/libs-tooling.yaml}`, `project-docs/flows/areas/cli.yaml`(lead가 `ap-ask-memory`와 합친다)
  - `project-docs/architecture/{workflow.md,agent-call.md,machine-a2a.md}`
- 읽을 것:
  - 계획: `project-docs/plan/agent-protocol/README.md`(정한 것 1~4), `project-docs/plan/agent-protocol/code-facts.md`의 "A."
  - roadmap: `project-docs/products/roadmap/agent-protocol-skills.md`(정한 것 (사람) 4, 기술 1)
  - architecture: `project-docs/architecture/agent-call.md`(모델, 결과 돌려주기, 기다림), `workflow.md`(모델, 지키는 것 14b·21), `machine-a2a.md`
  - skill: `sdk-note`(SDK guide를 고치면), `flows`
- 계약:
  - 쓰는 것: Router의 call 봉투(`packages/core/router/model.ts`의 `RouteInput`), turn 끝 결과(`turn-result.ts`), wait(`countActiveWaits`).
  - 내놓는 것: CLI `lophn result [--refs <path>...] [--data <json>] [--next <steps>] [--call <id>]`와 그 route. 받은 call tag `<lophn-call ...>`의 workflow 속성 이름. `ap-skill-split`이 이 둘을 skill에 쓴다. 보고에 정확한 모양을 적는다.

## 할 일

1. **step을 call로.** `workflows/commands.ts`의 handoff(~269)와 retry(~927)가 `kind: "call"`, `reply: "result"`, sender `{kind: "program"}`, workflow 메타데이터 `{instance, task}`로 Router에 보낸다. `agent_calls`에 local program sender 행이 생기도록 `router/store.ts`(~137 `remoteStep` 조건, `senderOf`)를 고치고, 메타데이터 칸(`workflow_instance`, `workflow_task`)을 ledger step으로 더한다. `router.ts`의 `kind === "step"` 분기(462, 945, 966, 1631)를 call + 메타데이터 분기로 옮긴다. `workflowOrigin`·`open: "tab"` 알림은 그대로 낸다.
2. **결과.** `turn-result.ts`와 Router `reply`(~986-1127)에 local program sender 갈래를 더한다: 결과 글과 그 call에 적힌 결과 메타데이터(refs, data, next)를 call 행에 남기고 `AGENT_CALL_SETTLED_TOPIC`을 낸다(앱 sender 길이 본보기). `openResultCallsTakenBy`(store.ts:357)에서 step 제외를 없앤다. workflows wiring이 settle을 받아 지금의 `report` change(task 끝내기 + next로 task 더하기, 합류)를 적용한다. 결과 메타데이터가 없으면 `next` 없음 = 그 task만 끝낸다.
3. **`lophn result`.** 새 route(`packages/protocol/workflows/`가 아니라 call의 것이므로 router 쪽 protocol에 둔다. 자리는 정해 보고)와 CLI `packages/cli/commands/result.ts`. 자격의 session·turn으로 이 turn이 가져간 열린 result call을 찾는다(둘 이상이면 `--call` 필수, 없으면 `invalid_input`). refs·data는 어떤 call에도 받는다. `--next`는 workflow 메타데이터가 있는 call만 받고, workflow 정책이 바로 검사해 결과(무엇이 시작될지·무엇을 기다릴지 또는 오류)를 돌려준다. 같은 turn에서 다시 부르면 덮는다. `workspaces`는 지금 `workflow.report`와 같게 둔다.
4. **기다림.** 결과가 없고 열린 outgoing call·wait·대기 입력도 없이 turn이 끝나면 지금처럼 `step_stalled`를 남긴다. 이 판정은 turn-result의 "결과도 wait도 없다"를 workflow가 읽는 것으로 옮긴다(같은 계산을 두 번 하지 않는다).
5. **지우기.** `kind: "step"`, `messages.step_instance`·`step_name`(ledger step으로 표 다시 짓기, 마지막 wiring `agent-memory.ts`의 `schemaStepsAfterTeams` 끝과 lock file 끝), `<lophn-step>` tag(`input-tags.ts`, `input-text.ts`, `prompt-title.ts`), route `workflowReport`·CLI `workflow report`·`lophn workflow report`를 가르치는 글(prompts.ts 63·88, write-workflow·write-skill·update skill, `lophn-agent.ts`, SDK guide `flow/guide.md` 35·42, `declaration/guide.md:244`, `router/model.ts` `remoteStepBody`, `workflows/plan.ts:282`). 진행 메모(next 없는 report)는 없앤다(계획 정한 것 2).
6. **이미 도는 run.** ledger step이 `started` task마다 그 session에 열린 result call 행을 만들어, 올림 뒤에도 그 task가 turn 끝 결과로 끝날 수 있게 한다.
7. **다른 컴퓨터.** `Router.sendStep/acceptStepReport/reportStep`(router.ts 2191-2320)와 mail(`protocol/lophn-agent/mail.ts`의 `step`·`report`)을 같은 모델로 맞춘다: 받는 컴퓨터는 call로 넣고, 결과와 결과 메타데이터를 reply mail로 돌려준다. 다른 판 컴퓨터와의 호환 장치는 만들지 않는다(AGENTS.md "호환성").
8. **SDK·문서.** guide를 고친 SDK의 판과 메모(`sdk-note` skill). 내장 skill(write-workflow, write-skill, update)만 바뀐 지침은 메모를 쓰지 않고 Instruction diff 줄을 보고의 "넘길 줄"에 남긴다(계획 README). `workflow.md`·`agent-call.md`·`machine-a2a.md`를 새 모델로 고친다.

## 끝남

- `npm run check:full`이 통과한다.
- 위험 test:
  - "workflow step을 받은 session이 `lophn result --next <step>` 뒤 turn을 끝내면 그 task가 끝나고 다음 task가 시작한다"(router → turn-result → workflows를 한 번 이어 본다)
  - "`--next`에 없는 step 이름을 주면 그 자리에서 `invalid_input`이고 아무 task도 더하지 않는다"
  - "결과도 wait도 없이 turn이 끝나면 `step_stalled`가 남고, wait가 걸려 있으면 남지 않는다"
  - "올림 ledger step 뒤 `started`였던 task가 turn 끝 결과로 끝난다"
- 남지 않음: `grep -rn "workflow report\|workflowReport\|lophn-step\|step_instance\|kind: \"step\"\|kind === \"step\"" packages tools tests`가 0줄이다(checkpoint kind `step`은 다른 것이니 남는다: 보고에 남은 줄을 적는다).

## 보고

brief-template "보고" 꼴. 특히: `lophn result`의 route 이름·입력·출력 모양, 받은 call tag의 workflow 속성 이름, 등록할 것(`packages/cli/commands/mod.ts`, `packages/protocol/registry.ts`·`mod.ts`), 넘길 줄(내장 skill Instruction diff).
