# a2a verbs: agent 사이 통신을 spawn, resume, message 셋으로

상태: 로드맵. 2026-11-28 사람이 방향을 냈고 planner가 썼다. `(agent)`로 적은 것은 planner가 근거를 적어 정한 것이라 검수에서 뒤집을 수 있다.
배경 문서: `project-docs/architecture/{agent-call,machine-a2a,coordinator,harness-gui,app-call}.md`, `project-docs/products/roadmap/{a2a-access,agent-surface,coordinator}.md`.
앞선 일: workflow를 task list로 바꾼 `workflow-task-list`(0.23.195, main). 이 roadmap은 그 위의 층(통신)을 다룬다. 겹치는 곳은 "workflow-task-list와의 경계".

## 사람의 말 (원문)

2026-11-28:

> 아니 애들이 세션 만드는 걸 남발하는 거 같은데 한 번 분석 좀 해줘

> 일단 이건 그냥 간단한 버그 픽스가 아니라 설계 자체가 틀렸고 다시 제품의 모양을 정해야하는 문제 같아

> 아주 단순하고 직관적으로 가야해. 그냥 사람이 agent를 쓰는 모습, 일반적으로 바이브코딩 할 때 agent가 agent를 부릴 때를 생각하면돼. spawn: 새로운 세션을 여는 것. resume: 재개하는 거 (죽은 세션). message: 메세지 보내는 거 (살아 있는 세션)

> workflow 별로 profile list가 정의되어 있어야함. profile은 class 느낌이고 session은 instance 느낌이야. 형제끼리는 소통 가능함, 사촌끼리는 소통 안 됨. 살리거나 새로 스폰하지 않고 메세지 보내는 건(일이 끝났지만 살아있는 세션) 컨텍스트를 재사용할 것인가 부모 agent 판단에 기댐

> 나무는 둘 이상 일 수 있을 거 같아. lophn workflow에서는 cordinator를 강제하지 않고 프로그램적, 사람에 의해 스폰되는 애들이 root가 되는거지

> 일회성 workflow에서는 cordinator가 없는 경우는 없잖아. 그 workflow를 작성한 lophn agent가 있을텐데

> 간단하게 알릴 것도 workflow를 만들어야하면 좀 무겁지 않을까? 통신이나 그런 방식은 workflow 없이도 가능해야할 거 같고. 그리고 기존의 mail은 어떻게 해야하지

## 왜: 기준 시나리오 (2026-11-28, 구현 뒤 같은 시나리오로 비교한다)

### 사람이 한 말

Home lophn 새 대화(`ses_01m8h5rd2a6fh53k740fd9gfnn`) 13:33:18:

> mahas랑 masup 추가하고 싶은 게 있는데 둘이 연계되어서 고쳐야되가지고 너가 조율 좀 해줘
> 1. vmi에서 구독 usage 측정 job 등록
> 2. reset 시에 event 발행,
> 3. mahas에서는 구독 주기별, 토큰 사용량 per 퍼센테이지 재기 (reset 이벤트면 구독 주기 다시 재기)
> 그리고 app update도 같이해주고

Masup = `app_01m68zc050efye67mjbehas1ed`(구독 한도 앱), Mahas = `app_01m68fnwzw5meqaej7txs4aev2`(harness token 사용량 앱). vmi3768829 = 늘 켜진 서버.

### 일어난 일 (시각은 UTC)

| 시각 | 누가 | 한 일 | 결과 |
|---|---|---|---|
| 13:33–13:39 | Home | 두 앱의 source·declaration 읽기, `ask`로 사람에게 측정 기준을 물음(사람이 답함) | |
| 13:45:46 | Home | `update.decide` 한 번으로 두 앱에 SDK 업데이트 + 기능 일을 넘김. follow-up 4개(Masup 2, Mahas 2), call 2개(둘 다 `reply: none`) | Masup `…c98v6z`, Mahas `…1t8zkk` 새 session |
| 13:45:57 | Home | 사람에게 "두 앱이 끝나면 저에게 알려 오기로 했고, 결과가 오면 정리해서 말씀드리겠습니다" | turn 끝. 이 session에는 그 뒤 아무것도 오지 않았다 |
| 13:53:09 | 사람(inbox) | Masup follow-up `fup_…3t`를 inbox에서 누름 | Masup 새 session `…hg1sat`. `…c98v6z`가 이미 같은 일을 하고 있었다 |
| 13:54:32 | Mahas `…1t8zkk` | Masup에 계약을 물음: `call send to {agent: lophn, workspace: {app: masup}}`, `reply: result` | Masup 새 session `…bpzaa3`. 그 계약을 만들던 `…c98v6z`에 가지 않았다 |
| 13:55:18 | Mahas `…1t8zkk` | "Home에 중간 보고"라며 `call send to {agent: lophn}`(workspace 없음), `reply: none` | workspace를 빼면 부른 쪽 workspace의 lophn이라 **Mahas 자신의 새 session** `…qyyajq`가 열렸다. 그 session은 보낸 이를 몰라 보고 안의 질문을 `ask`로 사람에게 올렸다(inbox에 뜸) |
| 13:58:34 | Masup `…c98v6z` | vmi의 Masup lophn에 call(`--on vmi3768829`) | `not_found`(vmi에 Masup 없음) |
| 13:58:57 | Masup `…c98v6z` | vmi의 Home lophn에 call | vmi에 새 session |
| 14:02:17 | Masup `…c98v6z` | Home에 결과 보고 call(`reply: none`) | **Home의 새 session** `…2p3zjt`("Masup SDK 업데이트 결과 보고"). 사람이 말한 원래 Home session이 아니다. 새 Home session은 "Mahas는 소식이 없다"고 썼다(Mahas의 보고는 Mahas 자신에게 갔으므로) |
| 14:53 기준 | | `…hg1sat`, `…bpzaa3`는 첫 `shell.run`이 `requested`로 1시간째 멈춤(원인 미확인, 덕분에 같은 source를 겹쳐 고치지 않았다). `…qyyajq`는 사람의 `ask` 답을 기다림 | |

### session tree (한 요청에서 이 컴퓨터에 8개, vmi에 1개)

```
사람 → Home ses_…d9gfnn "mahas·masup 구독 사용량 측정 연계"          끝남
       ├─ Masup ses_…c98v6z  SDK + quota.reset 구현                 끝남 (turn 3)
       │    ├─ (vmi) Masup lophn                                     not_found
       │    ├─ (vmi) Home lophn 새 session
       │    └─ Home ses_…2p3zjt "Masup SDK 업데이트 결과 보고"        ← 보고가 새 Home session으로
       └─ Mahas ses_…1t8zkk  SDK + 주기 측정                         끝남
            ├─ Masup ses_…bpzaa3 "초기화 이벤트 계약 문의"          ← 기존 Masup session을 두고 새로
            └─ Mahas ses_…qyyajq "진행 보고"                         ← 자기 자신에게
사람(inbox 클릭) → Masup ses_…hg1sat "Quota reset event 발행"        ← 같은 follow-up 중복
(같은 시각 사람이 연 coding_claude ses_…bpp33은 이 일과 무관)
```

### 무엇이 틀렸나

1. **돌아올 길이 없다.** `update.decide`의 handoff는 일부러 `reply: none`이고(`agent-call.md` 지키는 것 시야, 2026-11-07 결정) app·project lophn은 Home lophn에 닿을 수 없다("Home lophn은 Home에서 보낸 call이나 사람·program의 call로만 닿는다"). 그런데 Home은 사람에게 결과를 모아 오겠다고 했고 넘긴 글에 "끝나면 Home에 알려 줄 것"이라고 썼다.
2. **"Home에 보고"가 새 session이 된다.** 주소가 agent(`{agent, workspace}`)라 보고 하나마다 받는 쪽 새 session이 열린다. Masup의 보고는 Home의 새 session으로, Mahas의 보고는(workspace를 빼서) 자기 자신의 새 session으로 갔다.
3. **이미 일하는 session을 두고 새 session을 연다.** 새로 열지 열린 session에 보낼지는 보내는 agent 판단이다(`agent-call.md` 지키는 것 5). Mahas는 같은 일을 맡은 Masup session의 id를 알 길이 없었다(형제가 아니라 각자 Home의 팀 밖 session).
4. **inbox의 follow-up 클릭이 맡은 session을 모른다.** `openFollowUpSession`은 늘 새 session을 연다.
5. 같은 꼴의 앞 사례: 2026-11-27 Home lophn이 exe 빌드 일을 project lophn의 새 session 일곱에 나눠 보내 뒤 session이 앞 session이 만든 file을 찾지 못했다(`agent-call.md` 지키는 것 5의 이유). 그때는 지침으로 막았고 다시 났다.

### 비교할 숫자 (구현 뒤 같은 말로 다시 돌려 센다)

| | 2026-11-28 | 목표 |
|---|---|---|
| 이 컴퓨터에 생긴 session(사람이 연 것 포함) | 8 (Home 2, Masup 3, Mahas 2, + inbox 1은 Masup 3에 포함) | Home 1, Masup 1, Mahas 1 |
| 같은 일을 하는 session이 둘 이상인 경우 | 2 (Masup quota.reset ×3) | 0 |
| 자기 자신에게 간 통신 | 1 | 0 |
| 사람이 말한 Home session에 돌아온 보고 | 0 | 두 앱 모두 |
| 보고 때문에 생긴 새 session | 3 (`…qyyajq`, `…2p3zjt`, `…bpzaa3`) | 0 |
| 길을 잃은 질문이 inbox에 뜬 것 | 1 (`…qyyajq`의 `ask`) | 0 (질문은 부모인 Home으로) |

다시 돌리기: 같은 사람 말을 Home 새 대화에 보낸다(실제 model 호출이라 사람이 돌린다). 숫자는 `sessions`·`agent_calls`(또는 바뀐 표)를 `readOnly`로 열어 센다. 분석 명령은 이 문서 끝 "다시 세기".

## 지금 코드 (2026-11-28 조사)

- **입구는 Router 하나다.** `packages/core/router/router.ts`(2557줄)가 route, reply, cancel, mail 송수신, workflow step, session 끝을 모두 가진다. 받는 곳은 셋(`{session}` → `open_session`, `{agent, workspace?}` → `new_session`, `{agent, workspace?, session, fallback: "new"}` → `open_session_or_new`)이고 풀이는 `resolve`(router.ts:349)다. 다른 컴퓨터는 CallTarget `remote`다.
- **workspace를 빼면** spawn과 `lophn`은 부른 쪽 workspace, 다른 agent는 home, 앱이 보낸 call은 그 앱 workspace다(router.ts:389). 기준 시나리오의 "자기 자신에게"가 여기서 났다.
- **답 방식 셋**(`CALL_REPLIES`, `packages/protocol/lophn-agent/calls.ts:22`). `none`은 가져가면 done, `result`는 받은 agent의 `call reply`가 done, `conversation`은 양쪽이 같은 call에 말을 잇는다. lophn runtime은 `call reply`를 직접 불러야 하고, custom과 harness는 turn 끝 마지막 글이 자동 답이다(`packages/core/main/daemon/wiring/custom-reply.ts`).
- **팀 규칙**(`teamMayReach`, `packages/core/router/model.ts:98`): `spawned_by`가 있으면 부모, 형제, 자기 밑만 닿는다. **`spawned_by`가 없는 session(root)은 제한이 없다.** `call send to {agent}`로 연 session은 `spawned_by`가 없어 팀 밖이다. 기준 시나리오의 Masup·Mahas가 그랬다.
- **노출 면**: CLI `call send|reply|cancel`, `team spawn|read|end`, `session list`(`packages/cli/commands/{call,team,session}.ts`), agent의 `lophn` tool, protocol `AGENT_CALL_ROUTES`·`TEAM_ROUTES`·`MAIL_ROUTES`(`packages/protocol/lophn-agent/{calls,team,mail}.ts`), 앱 SDK `calls`(`packages/sdk/agent/use-calls.ts`, 답 방식 `none|result`만).
- **답 방식에 기대는 곳**: 앱이 보낸 call(`agent_calls.result`, `call.settled` event), workflow `agent()`(열린 outgoing call 수로 turn 끝이 끝인지 본다, `packages/core/main/daemon/wiring/workflows.ts:575`), harness 팀원(`result` call에 답이 없으면 `receiver_ended`, `packages/core/terminal-agents/{member,background}.ts`), 팀의 ask·승인(`agent_calls.ask`, 늘 `result`, 답은 `ASK_ANSWERED_TOPIC`).
- **mail**(`packages/protocol/lophn-agent/mail.ts`): kind `call | reply | cancel | state`. `call`이 `reply`, `spawn`, `ask`, `step`을 싣는다. 보내는 입구 `calls/send_remote`, `team/spawn_remote`, 받는 입구 `a2a/mail`.
- **죽음과 삶**: lophn session은 `lifecycle open | archived`이고 archive는 되돌릴 수 없다(trigger `sessions_archived_terminal`). `accepting`은 "새 입력을 받는가"이고 turn이 도는지와 무관하다(`packages/core/lophn-agent/workspaces/directory.ts:68`). harness session은 탭 없이 `open`인 것이 정상이다. 탭 없는 harness session은 다음 입력에 CLI resume으로 다시 뜬다(`packages/core/terminal-agents/background.ts:723`). GUI 탭 팀원은 터미널이 끝나면 입력이 탭을 기다린다. CLI resume으로 탭을 여는 길이 이미 있다(`tabs/open`의 `tui`, `coding_sessions/open`).
- **/update handoff**: `routeHandoff`(`packages/core/apps/sdk-status/decide.ts:228`)가 `reply: none` call로 넘긴다. Home → private lophn 고정 예외는 `mayCall`(`packages/protocol/lophn-agent/call-policy.ts:79`)이다. 받은 session id는 `app_sdk_reviews`에만 남고 follow-up 항목에는 없다.
- **follow-up 클릭**: `openFollowUpSession`(`packages/shell/renderer/desktop/connection/waiting/notice-action.ts:83`)이 늘 그 workspace lophn의 새 session을 연다. `follow_up_items`에 session 칸이 없다(`packages/core/follow-ups/store.ts:32`).
- **지침**: skill `lophn-agent`(`packages/coding-agent/skills/lophn-agent.ts`), CLI help, core가 붙이는 고정 글(`TEAM_MEMBER_PREAMBLE`, `RESULT_NOTE`, `FAILURE_TEXTS`, ask 본문), workspace prompt(`packages/core/agent-workspaces/prompts/{home,project,app}.md`), 내장 skill 8개가 `call send`·`team spawn`을 직접 가르친다.
- **test**: call·team·mail 관련 36 file, 약 275 test(router 79, terminal-agents 26, host-queue 26, workflows 46, e2e 6 file). flows: `areas/agents.yaml`의 call·team entry 20개, journey `call-*`·`team-*` 16개.

## 모델

### 층 셋

```
층 2  workflow (선택)   일의 계획: 순서, profile list, Run 화면, 다시 하기
층 1  통신 (늘 있음)    spawn / resume / message. 관계는 spawn tree
층 0  전달              같은 컴퓨터는 local queue, 다른 컴퓨터는 mail
```

- **층 1은 workflow 없이 쓴다.** 간단히 알리기는 아는 session에 message 하나다. 기준 시나리오는 층 1만으로 풀린다: Home이 Masup과 Mahas를 spawn하면 둘은 형제이고, 보고는 부모(Home)에게 가는 message다.
- **층 2는 계획이 필요한 일만 쓴다**(순서, 같은 단계 다시 하기, Run 화면). 그 안의 session도 층 1로 말한다. `feat/workflow-task-list`가 이 층을 고친다.
- **층 0의 mail은 개념이 아니라 다른 컴퓨터로 가는 전선이다.** 싣는 것이 call에서 세 동사로 바뀐다. agent가 보는 흔적은 `--on <컴퓨터>`뿐이다.

### 동사 셋

| 동사 | 대상 | 뜻 |
|---|---|---|
| spawn | profile(agent) | 내 자식 session을 새로 연다 |
| resume | 죽은 session | 그 session을 다시 살려 이어서 일하게 한다 |
| message | 살아 있는 session | 그 session에 말을 넣는다 |

- 끝났지만 살아 있는 session에 message로 다시 맡길지, 새로 spawn할지는 부모가 판단한다.
- 질문, 일 맡기기, 진행 보고, 되묻기는 모두 message다. 답 방식(`none | result | conversation`)과 `fallback`은 없다.

### 누구와 말하나

- 나무는 spawn tree다. 부모, 자식, 형제(부모가 같다)와는 세 동사를 쓴다. 사촌은 공통 조상을 거친다.
- root는 사람이나 program(engine, job)이 연 session이다. 나무는 여럿일 수 있다. 사람이 연 root끼리는 사람을 부모로 둔 형제다.
- workflow 안에서는 instance가 root들의 보이지 않는 부모다. 저장된 workflow는 사람·engine이 부모라 coordinator가 없다. 일회성 workflow는 작성한 lophn session(`editor_session`)이 coordinator다.

### profile과 session

- profile은 class, session은 instance다. profile은 이미 있는 agent를 가리키고 명함(`agent card`)을 그대로 보인다.
- workflow에는 profile list(`participants`)가 있다. workflow 밖에서는 그 workspace에서 부를 수 있는 agent 목록이 profile list다.

## 정한 것

사람(2026-11-28, 위 원문): 동사 셋, 형제는 되고 사촌은 안 됨, 다시 쓸지 부모 판단, profile = class·session = instance, workflow는 선택, 일회성 workflow의 coordinator는 작성자, mail은 전달 층.

agent가 근거를 적어 정한 것:

1. **명령은 `lophn spawn | message | resume`이다.** `call send|reply|cancel`과 `team spawn|read`는 지운다. 자식 끝내기는 통신이 아니라 lifecycle이라 `lophn session end`로 옮긴다(지금 `team end`, 자기 엄격한 자손만). 팀 보기는 `session list` 하나로 합친다. 옛 이름은 남기지 않는다(AGENTS.md 호환성).
2. **spawn은 늘 내 자식이다.** `spawned_by`가 늘 찬다. 받는 workspace를 빼면 내 workspace다(지금 spawn 규칙). 팀 상한(8, 깊이 2)은 그대로다. agent 이름으로 새 session을 여는 다른 길은 없다.
3. **message는 살아 있는 session에만 간다.** 도는 turn이 있으면 다음 turn에 들어간다(지금 `next_turn`). 죽은 session이면 `conflict`이고 글은 "resume it or spawn a new one"이다. 비용이 드는 되살리기는 부모가 고르게 둔다(사람: "부모 agent 판단에 기댐").
4. **살아 있음 = 열려 있고(`accepting`) 입력을 바로 받을 수 있음.** lophn session과 탭 없는 harness session(다음 입력에 스스로 CLI resume으로 뜬다)은 열려 있으면 살아 있다. 보관된 session과 터미널이 끝난 GUI 탭 팀원은 죽었다.
5. **resume은 죽은 session을 그 자리에서 되살린다.** GUI 탭 팀원은 CLI resume으로 탭을 연다(이미 있는 `tabs/open`의 `tui` 길). 보관된 lophn session은 다시 연다. `sessions_archived_terminal` trigger는 schema step으로 지운다. 끝난 session의 call이 닫히는 일(`receiver_ended`)은 보관할 때 이미 끝나 되살려도 바뀌지 않는다.
6. **닿는 범위 = 부모, 자식, 형제.** 지금 root(`spawned_by` 없음)는 아무 데나 닿는데 이 예외를 없앤다. 다른 컴퓨터(`--on`)도 같은 규칙이다.
7. **`session list`는 닿는 session만 보인다.** 한 줄에 profile(agent), 제목, 상태(일하는 중 / 쉬는 중 / 죽음), 마지막 답 앞 160자(workflow가 이미 쓰는 길이)를 싣는다. 보이는데 못 부르는 session이 없게 한다.
8. **`/update` handoff는 spawn이다.** Home이 app·project lophn을 자식으로 연다. 받은 session id를 그 일의 follow-up 항목에 적는다.
9. **inbox의 follow-up 클릭은 맡은 session으로 간다.** 항목에 session이 있고 살아 있으면 그 session을 연다. 죽었거나 없을 때만 지금처럼 새로 연다.
10. **앱이 보낸 call은 이번에 바꾸지 않는다.** 앱 → agent는 a2a가 아니고, 앱이 결과를 기다릴지(`none | result`)는 앱 경계에서 아직 맞는 뜻이다. agent는 답 방식을 보지 않는다. 앱 SDK 판도 오르지 않는다.
11. **팀의 ask·승인은 그대로 둔다.** 자식의 `ask`가 부모에게 가고 부모가 답하는 길은 통신 동사가 아니라 막힌 turn을 푸는 장치다. 부모가 답하는 명령은 `call reply` 대신 `lophn ask answer <id>`(question은 `--body`, approval은 `--allow | --reject`)로 옮긴다.
12. **mail은 싣는 것만 바꾼다.** kind `call`이 동사(`spawn | message | resume`)를 싣는다. 두 컴퓨터의 판이 같아야 하는 것은 지금과 같다(받는 쪽이 모르면 `old_version`).

사람이 2026-11-29 정한 것(추천대로):

13. **자식의 결과는 저절로 부모에게 돌아온다.** 부모가 spawn·resume·message로 자식에게 준 turn이 끝나면 그 마지막 글이 부모에게 간다(Claude Code의 Agent tool). 그 밖의 message(형제끼리, 자식 → 부모 중간 보고)에는 저절로 가는 답이 없다. 답하려면 받은 쪽이 message를 보낸다(SendMessage). `call reply`는 지운다. 돌아온 결과에는 다시 결과가 돌아가지 않는다.
14. **사람이 연 root끼리는 형제다.** 사람이 보이지 않는 부모다. workflow instance가 engine이 연 root들의 부모인 것과 같은 규칙이다. 사촌은 여전히 안 된다.
15. **private은 없다**(2026-11-28 `access-simplify.md`). 이 일은 Router가 agent call에 call 정책을 보지 않게 한다(agent 쌍, workspace 쌍 규칙, Home → private handoff 예외). Router는 명함 검사와 팀 규칙만 본다. 설정의 `private`과 router 밖 `isPrivate` 쓰임(약 40 file: 다른 컴퓨터 목록, handoff note, project identity, job event, 앱 source)은 `access-simplify`가 지운다. (agent: 범위를 a2a로 묶으려고)
16. **agent는 자기 자식만 resume한다**(2026-11-29). 사람이 보관한 형제 대화를 agent가 되살리지 않는다.

## workflow-task-list와의 경계

- 그 branch가 고치는 것: task 순서, 담당 정하기, `workflow report|add|cancel`, Run 화면. 이 roadmap은 그 위에 올리지 않고 층 1만 바꾼다.
- 그 branch는 2026-11-28 0.23.195로 main에 올랐다(`project-docs/products/change-log/0.23/workflow-task-list.yaml`). 이 roadmap의 일은 그 위에서 갈라진다.
- **engine이 연 root들을 형제로 보는 것(instance가 보이지 않는 부모)은 단계 1에 넣는다.** 같은 `workflow_origin.instance`이고 `spawned_by`가 없는 session끼리 형제다.
- workflow `agent()`는 열린 outgoing call 수로 turn 끝을 본다. 이 계약은 "답을 기다리는 내가 보낸 message 수"로 같은 뜻을 지킨다.
- 겹치는 file: `packages/core/lophn-agent/run-loop/input-text.ts`, `packages/core/main/daemon/assembly.ts`, `schema-steps.lock.json`. 나중에 land하는 쪽이 rebase한다.

## 범위 밖

- 앱 → agent call의 모양(정한 것 10).
- reply마다 부모가 깨는 것을 묶는 장치(`agent-surface.md`에서 미뤘다).
- 사람 화면의 call card 재설계. 동사 셋에 맞게 글만 바꾼다.

## 단계 (한 줄. 서로 기대고 같은 file을 고친다)

1. **동사와 범위**: Router의 받는 곳을 동사 셋으로, 팀 규칙을 root까지, 답 돌려주기, CLI·tool·protocol, 지침 글, flows, test.
2. **resume**: 보관된 lophn session 다시 열기(schema step), GUI 탭 팀원 resume.
3. **/update와 inbox**: handoff를 spawn으로, follow-up에 session 적기, 클릭이 맡은 session으로.
4. **기준 시나리오 다시 돌리기**: 사람이 같은 말로 돌리고 "다시 세기"로 센다.

## 다시 세기

이 컴퓨터 data root를 `readOnly`로 열어 사람의 첫 메시지 뒤에 생긴 session과 그 사이 통신을 센다.

```sh
sqlite3 -header "file:$HOME/.lophn/lophn.db?mode=ro" "
select id, agent, title, spawned_by, created_seq from sessions
where created_seq >= (select created_seq from sessions where id = '<Home session>')
order by created_seq;"
```

세는 것: 위 "비교할 숫자" 표의 여섯 줄. 같은 일을 하는 session은 제목과 첫 메시지로 가른다.
