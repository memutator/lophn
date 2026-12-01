# ap-ask-memory

harness agent가 lophn agent처럼 부모나 사람에게 묻고(`lophn ask question`), memory를 쓴다(`lophn agent memory add|update|remove`). lophn agent는 native tool을 그대로 쓴다.

- 단위: ap (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/cli/commands/{ask.ts,agent-memory.ts}`와 그 test
  - `packages/protocol/lophn-agent/{ask-tool.ts,memory.ts,commands.ts,tool-lists.ts}`
  - `packages/core/main/daemon/wiring/{approvals.ts,approvals_test.ts,input-request.ts,input-request_test.ts}`
  - `packages/core/lophn-agent/memory/**`
  - `packages/core/lophn-agent/tools/{questions/**,work.ts,work_test.ts,lophn/**}`
  - `packages/core/agent-workspaces/{credentials.ts,tool-lists.ts,tool-lists_test.ts}`
  - `project-docs/flows/areas/agent-tools.yaml`, `project-docs/flows/areas/cli.yaml`(lead가 `ap-workflow-calls`와 합친다), 해당 `project-docs/flows/tests/*.yaml` 줄
  - `project-docs/architecture/{approval.md,agent-definition.md}`
- 읽을 것:
  - 계획: `project-docs/plan/agent-protocol/README.md`(정한 것 5), `code-facts.md`의 "B."
  - roadmap: `agent-protocol-skills.md`(왜 5, 기술 2)
  - architecture: `agent-call.md`("팀"의 ask, 33), `approval.md`, `agent-definition.md`(memory)
- 계약:
  - 쓰는 것: 질문 기다림(`createQuestionWaits`, `askWaitHandler` approvals.ts ~244-290), memory route(`memoryAdd|Update|Remove`), harness 자격(`harness-credential.ts`, `harnessOperations`는 명령의 `routes`에서 나온다).
  - 내놓는 것: CLI `lophn ask question`과 `lophn agent memory add|update|remove`의 입력·출력. `ap-skill-split`이 skill에 쓴다. 보고에 정확한 모양을 적는다.

## 할 일

1. **`lophn ask question`.** 입력은 native `ask`의 `askInputSchema`(질문마다 header, options와 한 줄 설명, 자유 답)와 같다. 지금 `ask.secret` handler(`input-request.ts:244-275`)를 본보기로 자격의 `session`·`turn`을 쓴다: 사람 없는 turn이면 `{outcome: "unattended"}`, 팀 자식이면 부모에게 가고(부모는 지금처럼 `lophn ask answer`로 답한다), 사람이 연 root면 사람에게 간다. 기다림은 native `ask`와 같은 wait다(tool_call 없이). 답이 올 때까지 명령이 기다리고 결과(submitted, cancelled, human_message, parent_reply)를 낸다. CLI parser가 `ask answer`·`ask secret`과 부딪히지 않게 `ask question`으로 둔다.
2. **memory 쓰기.** `lophn agent memory add|update|remove`(지금 `agent.memory`는 사람만 쓰는 목록 읽기, `workspaces: []`). agent가 쓰면 `memory/commands.ts`의 `callerOf`가 tool_call을 요구한다(`traceOf` 82). harness turn에는 tool_call 행이 없으므로 harness session은 turn만으로 기록한다(rewind 기록은 lophn agent의 tool_call에만 묶이고, harness turn에는 rewind가 없다). scope: `agt_` agent는 agent memory, 내장 coding agent(`coding_<harness>`)와 lophn은 workspace memory다(`agentScopeOf`가 지금 null을 내는 경우를 고친다).
3. **어디에 여나(계획 정한 것 5).** 새 명령은 harness 자격(`harnessOperations`)에 열리고, lophn agent의 `lophn` tool 목록에는 싣지 않는다(`tool-lists.ts`, `tools/lophn/**`). lophn agent는 native `ask`·`agent.memory`를 그대로 쓴다. 지금 runtime으로 거르는 장치가 없으면 가장 단순한 장치를 하나 두고 보고에 적는다.
4. flows: 새 CLI entry와 outcome, 그것을 덮는 test 줄. 문서: `approval.md`(harness의 질문), `agent-definition.md`(memory 쓰기 길). `agent-call.md`의 ask 절 고칠 글은 `ap-workflow-calls`가 그 file을 가지므로 보고의 "넘길 줄"에 적는다.

## 끝남

- `npm run check:full`이 통과한다.
- 위험 test:
  - "부모가 있는 harness session의 `lophn ask question`은 부모에게 call로 가고, 부모의 `ask answer`가 그 명령의 결과로 돌아온다"
  - "사람 없는 turn의 `lophn ask question`은 기다리지 않고 unattended다"
  - "harness 자격으로 memory를 쓰면 그 scope에 남고, 다른 session의 자격으로는 그 turn의 것이 아니면 거절된다"
- 남지 않음: 없음(새것을 더하는 task).

## 보고

brief-template "보고" 꼴. 특히: 두 명령의 입력·출력 모양, 등록할 것(`packages/cli/commands/mod.ts`에 새 배열을 만들었으면), 넘길 줄(`agent-call.md` 글).
