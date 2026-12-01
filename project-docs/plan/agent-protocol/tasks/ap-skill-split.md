# ap-skill-split

lophn이 agent에게 여는 기능을 `lophn-agent-protocol`(바닥)·정책 skill(team, workflow)·주제 skill로 나눠 내장 skill로 쓴다. lophn agent와 coding agent가 같은 원본을 쓴다. 한 덩어리 `lophn-agent`와 system prompt의 겹치는 글을 지운다.

- 단위: ap (wave 3)
- 선행: ap-workflow-calls, ap-ask-memory, ap-skill-deploy. skill이 가르칠 명령(`lophn result`, `lophn ask question`, memory 쓰기)과 배포 길이 먼저 서야 한다.
- 소유(이 task만 고친다):
  - `packages/core/agent-workspaces/skills/**` (새 skill 폴더, 기존 내장 skill의 겹치는 글, `migrate-sdk/agent-*.md` 등 내장 skill 메모)
  - `packages/protocol/lophn-agent/skill-settings.ts`의 `BUILTIN_SKILLS`
  - `packages/coding-agent/skills/**` (지운다), 그것을 import하던 곳
  - `packages/core/agent-workspaces/prompts/prompts.ts`
  - `packages/core/main/daemon/wiring/export-closure.ts` (내장 skill 이름 모음)
  - `tools/check-skills.ts`
  - `project-docs/flows/areas/agents.yaml`의 `skill:*`, 해당 `project-docs/flows/tests/*.yaml` 줄
  - `project-docs/architecture/coding-agent.md`(지침 절), `agent-call.md`의 skill을 가리키는 줄
- 읽을 것:
  - 계획: `README.md`(정한 것 1·4·5·8·9·10), `code-facts.md`의 "C."
  - roadmap: `agent-protocol-skills.md`(정한 것 (사람) 1·4·5·6, 기술 3)
  - 앞 task 보고: `ap-workflow-calls`(`lophn result`, call tag 속성), `ap-ask-memory`(두 명령), `ap-contacts`(연락처 파일 꼴), `ap-skill-deploy`(배포 명령, 처음 상태 상수)
  - 지금 글: `packages/coding-agent/skills/lophn-agent.ts`, `prompts.ts`(팀·workflow·ask 절), CLI help(`packages/cli/commands/{a2a,wait,session,agent,handoff,ui,tab,browser,terminal,send,machine}.ts`)
- 계약:
  - 쓰는 것: 앞 task들이 내놓은 명령·tag·파일 꼴. 내장 skill read route(`ap-skill-deploy`)는 폴더를 더하면 그대로 읽는다.

## 할 일

1. **skill 폴더.** `packages/core/agent-workspaces/skills/` 아래:
   - `lophn-agent-protocol`: 받은 메시지 tag(`<lophn-call>`, `<lophn-reply>`, workflow 속성), 보내기(`spawn`·`message`·`resume`), 결과가 돌아오는 법(turn 끝 마지막 글, `lophn result`의 refs·data), 묻기(`lophn ask question`)와 답하기(`ask answer`), 기다리기(`wake`·`monitor`, 기다리는 동안 결과도 기다린다), 닿는 session(`session list`), 연락처 파일(`.lophn/contacts.md`)을 찾고 읽는 법, 자격이 없을 때의 동작.
   - 정책: `lophn-team`(닿는 범위, 팀 크기·깊이, `peer`/`stage`, `session end`, 진행 보고는 `message`), `lophn-workflow`(step call을 받았을 때: 결과에 `--next`를 싣는 법, `workflow add`, stall). 바닥을 다시 설명하지 않는다.
   - 주제: 다른 컴퓨터(`--on`, `send`, `handoff`), 브라우저(tab, browser, login, `ask secret`), 터미널, 화면(`ui show|update`, A2UI catalog는 지금처럼 `catalogInstructions`로), 앱(앱 명령, preview), 자동화(workflow·job 만들기, 사람 일은 `write-workflow`가 맡는 것은 그대로), project(worktree, project 명령), memory.
   이름은 `lophn-` 접두로 맞추고 보고에 목록을 적는다. 글은 지금 `lophn-agent.ts`와 CLI help의 말을 옮긴다(새로 지어내지 않는다). 각 SKILL.md의 description은 "언제 읽나"를 한 문장으로.
2. **등록.** `BUILTIN_SKILLS`에 더한다(어느 workspace에서 보이나, `can_disable`). lophn agent는 `skill.read`로, coding agent는 `ap-skill-deploy`의 배포로 같은 폴더를 받는다. 처음 상태 상수(`ap-skill-deploy`)가 가리키는 두 skill이 이 폴더를 가리키게 하고, 그 task가 둔 `lophn-agent` 대신 내용을 지운다.
3. **지우기.** `packages/coding-agent/skills/lophn-agent.ts`와 import, `prompts.ts`에서 skill로 옮긴 팀·workflow·ask 글(prompt에는 "lophn 기능은 skill로 읽는다"는 한 줄과 꼭 prompt에 있어야 하는 것만 남긴다), 다른 내장 skill(`write-workflow`, `write-skill`, `connect-computers` 등)에서 같은 바닥을 다시 설명하는 글.
4. **메모.** 내장 skill 지침이 바뀌었으므로 `sdk-note` skill대로 메모 하나(앞 task들이 넘긴 Instruction diff 줄을 같이 묶는다).
5. flows(`skill:*`), `coding-agent.md`(지침은 내장 skill 원본 한 벌, 배포로 간다), `agent-call.md`의 skill 언급.

## 끝남

- `npm run check:full`이 통과한다(skill 크기 check 포함).
- 위험 test: 없음(글).
- 남지 않음: `grep -rn "lophn-agent\b\|LOPHN_AGENT_SKILL" packages tools tests`가 `lophn-agent-protocol`과 다른 skill 이름 밖에 0줄이다.

## 보고

brief-template "보고" 꼴. 특히: skill 목록과 description, 지운 prompt 글, 메모 판.

## (lead가 더함)

- 메모에 묶을 Instruction diff: `ap-harness-skills`가 `deploy-skill/SKILL.md`에 "Coding agents" 절을 더했다(harness별 `harness-<id>.md`를 `skill.read`로 읽기, 여러 harness에서 통하는 skill 규칙). `ap-ask-memory`: `lophn ask question`과 `lophn agent memory add|update|remove|list`는 harness 전용이고 lophn agent는 native `ask`·`agent.memory`를 쓴다.
- skill 부속 file은 SKILL.md 옆에 평평하게 둔다(`skill.read`가 하위 폴더를 읽지 않는다). `update/SKILL.md`가 `notes/<id>.md`를 읽으라고 하는 것도 같은 문제다. 이 task에서 그 skill을 고칠 때 같이 고친다.
- `ap-skill-deploy` 결과: 처음 상태 상수는 `INITIAL_HARNESS_SKILLS = ["lophn-agent-protocol", "lophn-team"]`(`packages/protocol/lophn-agent/skill-settings.ts`)이다. 두 skill 폴더의 이름을 이것과 같게 만든다. 그 task는 폴더가 생기기 전까지 옛 `lophn-agent` 글을 이 두 이름으로 내고 있다(`packages/coding-agent/` 안의 임시 길): 폴더를 만든 뒤 그 임시 길을 지운다(그 file은 이 task가 고쳐도 된다. 고친 file을 보고에 적는다).
- 내장 skill read route(`coding_agents/builtin_skills`)는 `BUILTIN_SKILLS`에 적힌 이름만 내고 SKILL.md 옆의 평평한 `.md`를 같이 낸다. 새 skill은 `BUILTIN_SKILLS`에 더하면 배포할 수 있다.
- 메모에 묶을 Instruction diff(`ap-skill-deploy`): `--to harness`는 `--to harness:<id>[@user|@project:<name>][#all|#default|#<account>]`가 되었고, 앱 slug 자리에 `lophn`을 쓰면 내장 skill을 배포한다. `deploy-skill/SKILL.md` 88줄의 `--to harness` 예를 이 꼴로 고친다.
- `ap-workflow-calls` 결과: 받은 call tag는 `<lophn-call from=… call=… reply=… instance=… task=…>`, 결과 메타데이터는 `lophn result [--refs …] [--data <json>] [--next <steps>] [--session new|same] [--call <id>]`. 사람이 끼는 step은 `lophn result`를 부를 때까지 결과가 붙잡힌다. 다음 step 없는 결과는 마지막 step에서만 끝나고 그 밖은 멈춤이다. Instruction diff 줄은 `flow-2.6.0.md`가 write-workflow 일부를 이미 담았다(겹치지 않게).
