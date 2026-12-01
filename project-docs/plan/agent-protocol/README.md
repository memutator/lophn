# agent-protocol

- 목표: coding agent(harness)에게 lophn을 연다. 소통의 바닥을 call 하나로 맞추고(workflow step도 call), 바닥에 빠진 명령(`lophn ask question`, memory 쓰기)을 더하고, lophn 기능을 `lophn-agent-protocol`·정책·주제 skill로 나눠 사람이 skill × harness × scope × account로 골라 배포하게 한다. project 위치마다 연락처 파일을 lophn이 결정적으로 쓴다.
- 재료: `project-docs/products/roadmap/agent-protocol-skills.md`(사람의 말, 정한 것), `code-facts.md`(코드 사실, 이 폴더), `harness-skills.md`(25개 harness의 skill 규격 조사, 이 폴더), `project-docs/architecture/{agent-call,workflow,machine-a2a,coding-agent,agent-definition,harness-gui}.md`.
- 범위 안으로 옮김(사람, 2026-12-01): roadmap 단계 2(session 원천과 자격). lead가 사람에게 묻지 않고 범위 밖으로 뺐던 것을 되돌렸다. 계약과 task는 아래 "session 원천" 절과 wave 4 이후에 둔다. 계획 끝 land는 이것까지 끝난 뒤 한다.
- 범위 밖: 저장소 정책(git에 넣을지)을 lophn이 정하는 것. 사람이 직접 `CODEX_HOME` 등을 바꿔 쓰는 계정.
- 단위: `ap`.

## 정한 것

사람이 정한 것은 roadmap "정한 것 (사람)" 1~8이다. 아래는 lead(planner)가 정한 것이다.

1. **결과는 turn 끝 마지막 글, 결과에 싣는 메타데이터는 바닥 명령 `lophn result`.** `lophn result [--refs <path>...] [--data <json>] [--next <steps>] [--call <id>]`는 이 turn이 답하는 result call의 결과에 메타데이터를 적어 둔다. 결과 글은 turn이 끝날 때 마지막 글로 붙는다. 이 명령은 team의 call에도 쓰인다(refs·data). `--next`는 workflow 메타데이터가 있는 call에서만 받고, workflow 정책이 그 자리에서 검사해 무엇이 시작될지(또는 무엇이 틀렸는지)를 바로 답한다. 이 turn이 답하는 result call이 둘 이상이면 `--call`이 있어야 한다. 근거: 사람 정한 것 4(바닥 하나 + 정책). workflow만의 `report` 명령을 두면 바닥이 다시 둘이 된다. `--next`를 결과 글에서 읽어 내면 검사 결과를 그 turn 안에 돌려줄 수 없다.
2. **workflow의 진행 메모(`--next` 없는 report)는 없앤다.** Run 화면은 이미 session의 마지막 글 미리보기(`last_assistant_preview`)를 보인다. 근거: 가장 단순한 구현(AGENTS.md "속도").
3. **step 칸을 지운다.** `messages.step_instance`·`step_name`과 `kind: step` 길을 ledger step(표 다시 짓기)으로 지운다. `agent_calls`에 workflow 메타데이터(`instance`, `task`)를 둔다. 근거: 호환 장치를 만들지 않는다(AGENTS.md "호환성").
4. **받은 call의 tag는 하나다.** step은 `<lophn-call ...>`에 workflow 속성(instance, task, step)을 붙여 보인다. `<lophn-step>`은 없앤다.
5. **lophn agent는 native tool(`ask`, `agent.memory`)을 그대로 쓴다.** 새 CLI 명령(`lophn ask question`, memory 쓰기)은 harness 자격에만 열고 lophn agent의 `lophn` tool 목록에는 싣지 않는다. 같은 일을 두 tool로 보이면 고르는 비용만 는다. 같은 바닥(questions wait, memory 명령)을 부르므로 동작은 같다.
6. **harness 등록의 `skill_dir`을 층·계정을 아는 칸으로 바꾼다.** 칸 이름과 모양은 `ap-harness-skills` brief가 정한다. plugin 계약의 큰 판을 올린다. 이미 있는 배포 기록의 "layer"(누가 받나: global·harness·workspace·agent)와 부딪히지 않게 harness 쪽 층은 code에서 `scope`(`user` | `project`)라 부른다.
7. **사본은 그 harness 고유 폴더에 쓴다.** 공용 폴더(`~/.agents/skills`, `.agents/skills`)와 남의 폴더(`.claude/skills`)는 여러 harness가 같이 읽어 harness별 선택이 깨진다(조사: Codex·pi·omp·OpenCode·Cursor·Kimi·Kiro 등). 고유 폴더가 없는 harness만 공용 폴더를 쓰고, 그 겹침을 harness별 md에 적는다.
8. **내장 skill 원문은 core가 내고 `sync-skills`가 읽는다.** core read route 하나가 내장 skill 폴더(`packages/core/agent-workspaces/skills/`)의 SKILL.md와 부속 file을 낸다. lophn agent(`skill.read`)와 harness 사본이 같은 원본을 쓴다. 근거: 사람 정한 것 1·roadmap 기술 3(한 벌).
9. **연락처 파일은 `<위치>/.lophn/contacts.md`이고 core가 쓴다.** 위치는 project의 폴더마다, lophn worktree마다, 앱 source 폴더다. lophn의 release 준비(dirty tree 검사, bundle)와 worktree 지우기 검사는 lophn이 만든 file(연락처 파일, `.lophn-shared` 표시가 있는 skill 사본 폴더)을 사람의 변경으로 보지 않는다. 근거: 사람 정한 것 7(lophn은 저장소 정책에 관여하지 않는다). lophn 자신의 검사가 lophn이 만든 file을 아는 것은 lophn의 일이다. `.git/info/exclude`를 쓰는 길은 버렸다(사람의 git 설정을 고친다).
10. **처음 상태(roadmap 정할 것 1, 사람 답 전까지 추천안).** hook을 놓을 때 `lophn-agent-protocol`과 team skill을 그 harness의 user scope·모든 계정에 배포 기록으로 넣는다. 사람이 끄면 끈다. 이미 hook을 놓은 harness는 이 계획의 data step이 같은 기록을 한 번 넣는다(지금 `lophn-agent`를 늘 받고 있으므로 받는 것이 끊기지 않게).
11. **계정 폴더의 skill 폴더.** Claude·Codex 계정 폴더의 skill 폴더를 통째 link에서 진짜 폴더로 바꾸고, 사람의 기본 skill은 항목마다 link로, lophn 사본은 계정마다 둔다. 이미 있는 계정 폴더는 data step으로 옮긴다.

## 순서

| wave | task | 선행 | 하는 일 |
|---|---|---|---|
| 1 | `ap-workflow-calls` | 없음 | workflow step을 call로, `lophn result`, step 칸·`kind: step`·`workflow report` 지우기, 다른 컴퓨터 step |
| 1 | `ap-ask-memory` | 없음 | `lophn ask question`, memory 쓰기 CLI와 harness turn의 memory 기록 |
| 1 | `ap-harness-skills` | 없음 | harness 등록의 skill 칸(scope·계정), plugin 계약 판, `deploy-skill`의 harness별 md |
| 1 | `ap-contacts` | 없음 | 연락처 파일 writer와 release·worktree 검사의 예외 |
| 2 | `ap-skill-deploy` | ap-harness-skills, ap-contacts | 배포 기록 `{source, harness, scope, account}`, 내장 skill read route, `sync-skills`, 계정 폴더, Settings 화면, 처음 상태 |
| 3 | `ap-skill-split` | ap-workflow-calls, ap-ask-memory, ap-skill-deploy | `lophn-agent-protocol`·정책·주제 skill을 쓰고 `lophn-agent`와 prompt의 중복 글을 지운다 |

wave 1의 넷은 file이 겹치지 않는다. 함께 고치는 file은 lead가 합친다: `project-docs/flows/areas/cli.yaml`(workflow-calls와 ask-memory), `packages/core/main/daemon/assembly.ts`(contacts의 wiring), `project-docs/module-catalog.yaml`, `schema-steps.lock.json`(workflow-calls만 ledger step을 더한다).

migrate-sdk 메모: `ap-workflow-calls`는 `@lophn/flow`·`@lophn/declaration` guide 메모를, `ap-harness-skills`는 plugin 계약 메모를 쓴다. 내장 skill만 바뀌는 지침(`deploy-skill`, `write-workflow`, `write-skill`, 새 skill)은 마지막 task `ap-skill-split`이 한 메모로 묶는다. 앞 task는 그 Instruction diff 줄을 보고의 "넘길 줄"로 남긴다.

중간 land: wave 1 뒤에 한 번(`LOPHN_LAND_SKIP_E2E=1`). `ap-workflow-calls`의 ledger step이 사람의 data root 모양을 바꾸기 때문이다.

## 사람이 정할 것

- roadmap 정할 것 1(처음 상태)은 위 정한 것 10의 추천안으로 진행한다. 다르면 `ap-skill-deploy` 전에 알려 준다.
- roadmap 정할 것 2(TUI로 보이는 대화의 메시지)는 범위 밖 계획의 것이다.
- roadmap 정할 것 3(skill을 받지 않는 harness)은 조사 결과 25개 모두 SKILL.md skill을 받아 없어졌다.

## lead가 할 일

- merge마다: 보고의 등록할 것, cli.yaml 합치기, status commit.
- 다 끝나면: architecture 문서(`agent-call.md`, `workflow.md`, `machine-a2a.md`, `coding-agent.md`, `agent-definition.md`)가 task들이 고친 대로 맞는지 보고, roadmap 상태 줄을 고치고, change-log 항목 `0.23/agent-protocol.yaml`을 쓴다.

## 넘겨받은 줄 (lead가 끝에 넣는다)

- `agent-definition.md`에 연락처 file 절(`ap-contacts` 보고): core가 위치(project의 등록 폴더, lophn worktree, 앱 source 폴더)마다 `.lophn/contacts.md`를 쓴다. 그 위치의 workspace에서 부를 수 있는 agent의 명함을 싣고, agent 정의·즐겨찾기 coding agent·plugin harness·project·worktree·앱이 바뀌면 다시 쓴다. 같은 입력이면 같은 bytes다. 표시 없는 같은 이름 file은 덮지 않는다. session은 싣지 않는다. lophn이 만든 이 file과 `.lophn-shared` 표시 폴더는 release 준비와 worktree 지우기 검사에서 사람의 변경으로 세지 않는다.
- `agent-call.md`의 ask 절(`ap-ask-memory` 보고): harness는 같은 팀 ask에 `lophn ask question`으로 닿는다. session·turn은 자격에서, tool call id는 core가 만든다. 부모는 지금처럼 `ask answer`로 답한다.

## session 원천 (wave 4 이후)

- 정한 것(사람): roadmap 정한 것 (사람) 8. 대화 하나 = 기록 하나 = 주인 하나, id는 `ses_` 하나, harness session id는 기록 안의 사슬과 찾기 열쇠. TUI 대화는 hook의 harness id로 들여온다.
- 정한 것(lead, 사람이 다르게 말하기 전까지 추천안): TUI로 보이는 대화에 온 메시지는 줄에 세워 두고 탭에 표시하고, GUI로 바꾸면 전달한다(roadmap 정할 것 2).
- 정한 것 5는 그대로다(lophn agent는 native `ask`·`agent.memory` tool, harness는 CLI 명령). lead가 사람에게 묻지 않고 거두고 `ap-same-base`로 바꿨다가, 사람이 "누가 옮기래"라고 해 되돌렸다(2026-12-01).
- 재료: `session-facts.md`(이 폴더. 조사는 결정 전이라 "harness id를 id로" 쪽 제안이다. 아래 계약이 이긴다).
- 계약(lead):
  - 기록은 지금 ledger `sessions` 행이다. id는 `ses_` 그대로라 id를 다시 쓰는 migration은 없다.
  - harness session id 사슬은 새 표 `session_harness_ids(session, seq, harness, harness_id, origin, at)`이다. `origin`은 `created | adopted | resumed | forked`, `(harness, harness_id)`는 유일하다(한 harness id는 기록 하나). 지금 칸 `sessions.harness_session`은 사슬로 옮기고 지운다.
  - 주인 module `packages/core/agent-sessions/`: 들여오기(`adopt`), 사슬 잇기(`link`), harness id로 찾기(`resolve`), 카드(`card`: 이름·제목·계정·자리·마지막 시각), 이름 바꾸기, Recent 목록, 잊기(`forget`)를 이 module만 한다. 다른 module은 이 port를 쓴다.
  - Recent 저장소(`terminal-agents/session-store.ts`, data root의 JSON)는 이 기록으로 합치고 data step으로 옮긴 뒤 지운다. 카드 칸(이름, 이름 고정, cwd, folder, 마지막 시각, 계정)은 `sessions`에 둔다.
  - 터미널에서 친 TUI 대화는 hook이 알린 harness id로 들여온다(`adopted`). agent는 내장 coding agent(`coding_<harness>`)다.
  - 화면(ACP)은 대화가 아니라 탭을 부른다: `trm_`. 가짜 `ses_<탭>`(`guiSessionId`)과 `term:`(`terminalSessionId`)은 지운다. 탭 shell의 env는 자리(`trm_`)만 싣고 대화는 자격의 session이다.
- 정한 것(사람, 2026-12-01 "가로 가자"): TUI 대화의 자격은 탭 shell 전체의 env(`LOPHN_AGENT_CREDENTIAL_FILE`)로 준다. 그 탭에서 띄운 harness는 무엇이든(25개, 모르는 harness, 전체 경로·`npx`·alias) 물려받는다. 증명은 hook이 turn 시작을 알릴 때 쓰고 끝날 때 비운다. 사람이 탭 shell에서 직접 친 `lophn`은 CLI가 부모 process로 가려(부른 process가 탭 shell 자신이면) 자격 file을 쓰지 않고 사람 자격으로 돈다. OS마다 가려내기가 되는지는 구현에서 확인한다(Windows 포함). turn hook이 없거나 session id를 알리지 않는 harness(prime-agent, command-code)는 팀 명령을 쓰지 못한다.
- 정한 것(사람, 2026-12-01 "추천대로 ㄱㄱ"): 탭에서 `/clear`·`/new`로 harness id가 새로 생기면 새 대화 = 새 기록이다. 팀 자리는 옛 기록에 남고, 그 기록으로 온 메시지는 resume으로 다시 연다. fork·rewind·resume은 같은 기록의 사슬에 잇는다(origin `forked`·`resumed`).
- 정한 것(사람, 2026-12-01 "그렇게 가자"): 앱 SDK(`@lophn/agent`의 session lifecycle)도 같은 기록 하나를 주인 module로 읽는다. session id는 늘 `ses_`, kind는 `lophn | coding`, `terminal` 칸은 지금 묶인 탭(`{tab, shell_pid}`, 없으면 null), harness id는 `harness_session`(지금 고리). `term:` id와 탭 shell의 `LOPHN_SESSION_ID=term:`는 없어지고 탭 표지만 남는다. 앱은 `useAgentSession({session})`으로 coding agent 대화에도 붙어 메시지를 보낸다(다른 agent와 같은 call 정책). `@lophn/agent` 큰 판과 메모.
- 정한 것(사람, 2026-12-01 "그렇게 하자", 앞의 TUI 자격 결정을 이것으로 바꾼다): harness agent의 식별은 자격 file이 아니라 자리다. 탭 shell env에는 자리 표지(`LOPHN_TERMINAL=<trm_>`)만 둔다(탭 shell 전체라는 "가"의 뼈대는 그대로). CLI는 사람의 local 연결(control connect의 user 자격)로 붙고 자리 표지를 같이 보낸다. core는 그 탭에 지금 묶인 기록과 그 기록의 turn 상태를 알므로, turn 중이면 그 기록(`agent:<ses_>`)과 그 turn으로 처리하고 허락 범위를 agent 범위(`harnessOperations`)로 좁힌다. turn 중이 아니면 사람의 호출이다. core가 띄우는 탭 없는 harness(background)는 `LOPHN_SESSION_ID=<ses_>`로 같은 길을 탄다. harness용 turn 자격 file·쓰고 비우기·부모 process 가림·Windows 막음은 없앤다. lophn 자체 agent(core 안 sandbox)는 지금처럼 turn 자격이다. 근거: 세 제품(Orca `ORCA_TERMINAL_HANDLE`, T3·Paseo 주입 id)이 모두 식별을 자리로 한다. harness agent는 사람의 shell을 가져 가둘 수 없다(`harness-gui.md` "가두는 것이 아니다").
- 정한 것(사람, 2026-12-01): 앱이 SDK로 coding agent 대화에 붙으면 lophn이 주고받은 것(lophn을 거친 입력과 그 답)만 보인다. 탭에서 사람과 나눈 대화 전체는 보이지 않는다. 필요하면 앱이 CLI의 transcript를 직접 읽는다("프로그램적으로 transcript 가져와서 읽는 건 일도 아니기 때문에").
- task:

| wave | task | 선행 | 하는 일 |
|---|---|---|---|
| 4 | `sid-store` | 없음 | 주인 module, 사슬 표·ledger step, 카드 칸, Recent를 기록으로 합치는 data step, `terminals/saved_sessions`·rename·forget을 기록 위로 |
| 5 | `sid-runtime` | sid-store | tracker·GUI 팀원·background가 주인 module을 쓴다. 새 대화·사슬 규칙, TUI turn 자격(탭 env, hook, 부모 process 가림), TUI로 보이는 대화의 메시지 줄과 탭 표시 |
| 6 | `sid-address` | sid-runtime | 화면 주소를 탭(`trm_`)으로, 가짜 `ses_<탭>`·`term:` 지우기, `coding_sessions`·`app_sessions`·ACP·attention·jobs·사이드바·폰·IPC를 한 번에 |
| 7 | `sid-identity` | sid-address | harness 식별을 자리 표지 + core turn 상태로. harness turn 자격 file·`tui-turns`·부모 process 가림·Windows 막음을 지운다 |
