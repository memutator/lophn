# ap-same-base

lophn agent와 coding agent가 같은 바닥을 쓴다. lophn agent도 `lophn` tool로 `ask question`과 `agent memory add|update|remove|list`를 부르고, 내장 skill 11개를 같게 받는다. native `ask`·`agent.memory` tool, harness 전용 명령 목록, skill 숨김을 지운다.

- 단위: ap (wave 4)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/lophn-agent/tools/{bundles/ask.ts,bundles/memory.ts,memory/**,questions/**,registry.ts,registry_test.ts,work.ts,work_test.ts,lophn/**,tool-context.ts}`
  - `packages/core/agent-workspaces/{credentials.ts,tool-lists.ts,tool-lists_test.ts,prompts/**}`
  - `packages/protocol/lophn-agent/{ask-tool.ts,memory.ts,commands.ts,tool-lists.ts}`, `packages/protocol/lophn-agent/skill-settings.ts`의 `BUILTIN_SKILLS` 줄
  - `packages/cli/commands/{ask.ts,agent-memory.ts}`
  - `packages/core/main/daemon/wiring/{approvals.ts,approvals_test.ts}`
  - `packages/core/lophn-agent/memory/commands.ts`(trace 길)
  - `packages/core/agent-workspaces/skills/{lophn-*,migrate-sdk}/**`
  - `project-docs/flows/areas/{agent-tools.yaml,cli.yaml}`, 해당 `project-docs/flows/tests/*.yaml` 줄
  - `project-docs/architecture/{agent-definition.md,approval.md}`
- 읽을 것:
  - 계획: `README.md`의 "session 원천" 절의 정한 것(앞 정한 것 5를 거둠), 정한 것 4
  - roadmap: `agent-protocol-skills.md` 정한 것 (사람) 4·5
  - 지금 코드: `ap-ask-memory`가 둔 `HARNESS_ONLY_COMMANDS`(`credentials.ts`), `askWait`의 선택 칸, `harnessTurnOf`, 내장 skill의 `workspaces: []`(screens, apps, memory)
- 계약:
  - 쓰는 것: route `askWait`·`memoryAdd|Update|Remove|List`(그대로), `lophn` tool이 CLI 명령을 부르는 길.

## 할 일

1. `ask question`과 memory 명령의 `workspaces`를 다른 `lophn` 명령과 같게 열어 lophn agent의 `lophn` tool에도 싣는다. `HARNESS_ONLY_COMMANDS` 특례를 지운다.
2. native tool `ask`(`tools/bundles/ask.ts`)와 `agent.memory`(`tools/bundles/memory.ts`, `tools/memory/*`)를 지우고, tool 목록·기본 tool 묶음·agent 정의의 `tools` 이름에서 뺀다. agent 정의 file에 `ask`·`agent.memory`가 적혀 있으면 data step으로 뺀다(본보기: `agents.tools-no-commands`).
3. lophn agent가 `lophn` tool로 memory를 쓰면 그 tool call id로 되돌리기 기록이 남게 한다(`lophn` tool이 route에 `tool_call`을 싣는지 보고, 안 싣으면 싣게 한다). harness 쓰기는 지금처럼 turn만으로.
4. `ask question`을 lophn agent가 부를 때 지금 native `ask`와 같은 결과(사람 카드, 부모에게 call, unattended)가 나오게 한다. 질문 카드가 그 turn의 tool call에 묶이는 화면 동작이 달라지면 보고에 적는다.
5. `BUILTIN_SKILLS`의 `lophn-screens`, `lophn-apps`, `lophn-memory`를 다른 skill처럼 보이게 한다. prompt(`prompts.ts`, `prompts/*.md`)와 skill 글에서 native `ask`·`agent.memory`를 가리키던 말을 `lophn ask question`·`lophn agent memory`로 바꾼다.
6. 메모: 내장 skill과 prompt 지침이 바뀌었으니 `sdk-note` skill대로 메모 하나.
7. flows와 `agent-definition.md`·`approval.md`.

## 끝남

- `npm run check:full`이 통과한다. `boot.sh`로 core가 두 번 뜬다.
- 위험 test:
  - "lophn agent가 `lophn` tool로 memory를 쓰면 그 tool call로 되돌리기 기록이 남고, rewind가 되돌린다"(지금 native tool test를 이 길로)
  - "lophn agent의 `ask question`: 팀 자식이면 부모에게, 사람 없는 turn이면 unattended"
- 남지 않음: `grep -rn "HARNESS_ONLY_COMMANDS\|ASK_TOOLS\|\"agent.memory\"\|name: \"ask\"" packages tools tests`가 0줄이다(지운 이름을 문서·메모가 인용하는 줄은 보고에 적는다).

## 보고

brief-template "보고" 꼴. 특히: 지운 tool과 data step id, 화면 동작이 달라진 곳, 메모 판.
