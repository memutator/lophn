# agent-call

agent가 다른 session과 말하는 길이다. 사람이 agent를 쓰는 모습 그대로 동사 둘이다: `spawn`(내 자식 session을 새로 연다)과 `message`(살아 있는 session에 말을 넣는다). 자식에게 준 일의 결과는 자식의 turn이 끝날 때 저절로 부모의 새 입력으로 돌아온다(agent가 답 명령을 부르지 않는다). 보낸 쪽은 기다리며 막히지 않는다. 사람에게 올리는 것은 이 길이 아니라 session 안에서 묻는 것이다(escalate는 이 뜻으로만 쓴다). 안쪽에는 앱, workflow, program도 쓰는 call 봉투와 `agent_calls` 행이 하나 있고, 받는 곳과 결과를 돌려줄지(`reply`)만 봉투의 칸으로 다르다.

## 문제

- agent마다 일을 맡기고 답을 받는 길이 따로 있으면 실패 처리, 권한 검사, 화면이 길마다 한 벌씩 생긴다. 조용히 사라지는 일이 하나라도 있으면 보낸 agent는 진행 중인 줄 알고 영영 기다린다.
- turn이 분 단위이고 입력 하나가 turn 하나, turn이 곧 token이다. 보낸 turn이 결과를 기다리거나 재시도로 같은 일을 두 번 하면 비용이 곧바로 든다.
- 받은 글은 다른 agent(AI가 만든 글)가 쓴 것이다. 사람의 글과 구별되지 않거나, 받은 것이 곧 허락으로 읽히면 막아야 할 지시가 따라진다.
- 통신이 "새 session 열기, 열린 session에 보내기, 답하기, 대화 잇기"로 나뉘고 그 선택이 매번 보내는 agent에게 있으면 일이 갈라진다. 2026-11-28에 한 요청에서 session 8개가 생겼다: 돌아올 길이 없어 보고가 새 session으로 갔고, 이미 일하는 session을 두고 새 session을 열었고, 한 agent가 자기 자신에게 보고했다.
- 누가 누구에게 말할 수 있는지, 자식의 질문이 누구에게 가는지, 얼마나 늘릴 수 있는지가 정해져 있어야 한다.

## 목표와 비목표

- 목표: 층이 셋이다. 통신(spawn, message)은 workflow 없이 쓴다. workflow는 계획이 필요한 일에만 얹는 선택 층이고 그 안의 session도 같은 통신으로 말한다(`architecture/workflow.md`). 전달은 같은 컴퓨터면 입력함, 다른 컴퓨터면 mail이다(`architecture/machine-a2a.md`).
- 목표: 사람 메시지, program 알림, agent의 말이 하나의 입구(Router)로 받는 session에 들어간다.
- 목표: 부모가 준 일의 결과가 부모에게 저절로 돌아온다. 새 session도, 보내야 할 메시지도 필요 없다.
- 목표: 모든 실패가 이유와 함께 보낸 쪽에 한 번 돌아온다. 꺼졌다 켜져도 조용히 사라진 일이 없다.
- 목표: 받은 입력이 받은 turn에서도 뒤 turn의 이력에서도 같은 bytes로 사람의 글과 구별된다(prompt cache가 깨지지 않는다).
- 목표: 닿는 범위가 spawn tree 하나로 정해진다(부모, 자식, 형제). 보이는 session은 모두 부를 수 있다.
- 비목표: agent의 turn이 결과를 기다리는 동기 호출, 자동 재시도, durable queue. 입력함은 메모리이고 잃은 것은 켤 때 정산한다. 기다리는 길은 스크립트가 쓰는 `spawn --wait` 하나다(29b).
- 비목표: 말을 판정하거나 사람에게 묻기. 받은 agent가 자기 배포와 권한으로만 일하는 것이 이미 일을 거른다.
- 비목표: 도는 turn에 다른 agent의 입력을 끼우기, 보낸 쪽 대화 원문 넘기기, 이름 짐작, read grant, A2A식 polling·SSE·webhook.
- 비목표: 사람에게 올리는 길. 그것은 session 안의 질문과 승인이다(`architecture/approval.md`).

## 모델

```
 보낸 쪽                                  Router                                  받는 쪽
 ───────                                  ──────                                  ───────
 person (메시지)             ─┐           받는 곳 풀기                        ┌─ lophn session
 lophn spawn | message        ─┤       ├ spawn   : 새 session(보낸 session의 자식) │   입력함(메모리)
 program (알림, workflow call) ─┤─ route ─▶ ├ message : 살아 있는 session(session ID)  │
 앱 화면 (call)              ─┘          └ call    : agent 주소(앱·workflow·program) ├─ harness session
                                          닿는 범위(부모, 자식, 형제) 검사             harness queue
                                          agent_calls 행: agent·앱·다른 컴퓨터가 보낸 것만
                                          unattended 표시: 봉투, 입력, 행에 싣는다

 agent의 말이 닿는 범위 밖이면          ─▶ forbidden
 message 대상이 죽었으면                ─▶ conflict ("resume it if it is your child, or spawn a new one")
 resume 대상이 살았으면                 ─▶ conflict ("session <id> is alive; message it")
 받는 agent가 못 받으면(명함 검사)      ─▶ invalid_input
   (셋 다 call 행도 새 session도 남지 않는다)
```

- **보낸 쪽**은 사람, program, agent session, 앱, 다른 컴퓨터의 agent 다섯이다. 앱은 앱 화면이 보낸다("앱이 보낸 call"). 다른 컴퓨터의 agent는 mail로 보낸다: 받는 기계의 Router가 mail을 같은 call id의 call로 돌리고, 답·실패·취소는 mail로 돌아간다(`architecture/machine-a2a.md`). program은 늦은 실패와 취소의 알림, `tools_changed` 알림, workflow가 보내는 call이다(종류만 있고 근거 칸이 없다). workflow의 step은 보통 call이다: 보낸 쪽 program, `reply: result`, 행에 workflow 칸(instance와 task 키)이 달린다. 받는 session은 `<lophn-call from="program" instance= task=>`로 받고 turn 끝 마지막 글이 그 call의 결과이며, 다음 step은 `lophn result --next`로 정한다(`architecture/workflow.md`).
- **동사 셋**(agent의 명령 `lophn spawn`, `lophn message`, `lophn resume`).
  - `spawn`은 새 session을 연다. 열린 session은 늘 보낸 session의 자식이다(`spawned_by`, 바뀌지 않는다). agent 이름으로 새 session을 여는 다른 길은 없다. 받는 workspace를 빼면 보낸 session의 workspace다. `--as peer|stage`가 이 자식이 부모에게 무엇인지다(없으면 peer). `--worktree`로 git worktree를 정한다(29). `--credential`·`--account`는 자식이 쓸 provider 계정과 Claude Code·Codex 계정이다(없으면 그때의 active. 자식은 그 계정으로 고정된다, `architecture/workspace-session.md`의 "session의 계정"). `--on <컴퓨터>`는 그 컴퓨터에 팀원의 자리를 연다(29a). 계정은 컴퓨터마다 따로라 `--on`과 같이 쓰지 못한다.
  - `message`는 session ID로 살아 있는 session에 말을 넣는다. 살아 있음 = 열려 있고 입력을 받는다(`accepting`). lophn session과, 탭 없이 열려 있는 harness session(다음 입력에 스스로 CLI resume으로 뜬다)은 열려 있으면 산 것이다. 보관된 session과 터미널이 끝난 GUI 탭 팀원은 죽은 것이다. 닿지 못하면 `forbidden`(남의 session이 살았는지 죽었는지는 알리지 않는다), 죽었으면 `conflict`이고 글은 "session <id> is not alive; resume it or spawn a new one"이다. 도는 turn이 있는 session에는 다음 turn 입력으로 들어간다.
  - `resume`은 자기가 연 죽은(보관된) 자식을 그 자리에서 다시 열고 말을 넣는다. 부모, 형제, 사람이 연 root와 workflow root는 닿아도 `forbidden`("you can resume only your own children; spawn a new one instead")이다: 사람이 보관한 대화를 agent가 되살리지 못한다. 닿지 못해도 `forbidden`이다(자기 자신은 닿지 않는다). 입력을 받는 산 session이면 `conflict`("session <id> is alive; message it"), 다른 컴퓨터에서 도는 자리면 `invalid_input`이다. 산 것인지는 `accepting`(열려 있고 workspace가 보관되지 않음)으로 가린다: 열린 채 workspace가 보관된 session은 산 것도 죽은 것도 아니라 message와 resume 둘 다 `conflict`("the workspace of session <id> is archived")고, 보관된 session의 workspace가 보관돼 있어도 같다. spawn으로 열린 자식은 다시 열 때도 팀 상한과 깊이를 본다(가득 차면 `conflict`). 자식을 끝내고 새로 열고 끝난 것을 되살리는 길로 상한을 넘지 못한다. 다시 열면 lifecycle이 open으로 돌아오고 `SessionStarted`(`revived`)가 간다. 보관이 한 일은 되돌리지 않는다: 받은 call은 `receiver_ended`로 닫힌 그대로, 돌던 turn은 interrupted 그대로, 되돌려 준 탭도 그대로다. 보낸 쪽이 그 session의 부모면 결과가 돌아오는 것은 message와 같다. 보관은 이제 되돌릴 수 있다(보관을 막던 trigger는 schema step으로 지웠다).
  - 질문, 일 맡기기, 진행 보고, 되묻기는 모두 `message`다. 끝났지만 살아 있는 자식에게 message로 다시 맡길지 새로 spawn할지는 부모가 판단한다.
  - 보조 명령: `session list`(닿는 session 보기), `session end`(자기 엄격한 자손 끝내기, 29), `ask answer`(자식의 `ask`에 부모가 답하기, 33). 통신 동사가 아니라 읽기, lifecycle, 막힌 turn 풀기다.
- **받는 곳**의 이름 풀기는 spawn의 `{agent, workspace?}`와 message의 `{session}`이다. `agent`는 handle이고 workspace가 없으면 spawn은 보낸 session의 workspace다. handle은 전역에 하나라(범위 있는 agent 포함) 하나로 풀린다. 단 handle `lophn`은 workspace마다 하나라 workspace와 짝으로 풀린다. 범위 있는 agent(`architecture/agent-definition.md`)는 그 workspace에 여는 spawn으로만 닿고 다른 곳에 열려 하면 `not_found`다. 앱, workflow, program이 쓰는 call 봉투에는 `{agent, workspace?}`(새 session)와 `{session}`(열린 session)이 있다.
- **결과**는 저절로 돌아온다. 봉투의 `reply` 칸은 `none`(결과 없음)과 `result`(받은 session의 turn 끝 마지막 글이 보낸 쪽 새 입력으로 돌아온다)이다. agent가 보낸 말은 Router가 칸을 정한다: 보낸 쪽이 받는 쪽의 부모일 때만 `result`(spawn은 늘, 부모가 자식에게 보낸 message도)이고 그 밖(자식 → 부모의 진행 보고, 형제끼리)은 `none`이다. 보낸 쪽의 말이 아니라 관계가 정하므로 agent는 칸을 고르지 않는다. 앱, workflow, program이 보내는 call만 스스로 `none`이나 `result`를 고른다. 결과 글에 더해 산출물 경로(`refs`), 구조화 값(`data`), workflow call이면 다음 step(`next`)을 결과에 싣는 길은 `lophn result`다(받은 turn이 이 session이 가져간 열린 result call에 적고 같은 turn에서 다시 부르면 준 칸만 덮는다. 둘 이상이면 `--call`). 상세는 26, 27.
- **상태**는 accepted, done, failed, cancelled 넷이다. 끝난 행은 다시 바뀌지 않는다. 배달 실패는 accepted를 거치지 않고 바로 failed로 생긴다. 실패 이유는 `not_found`, `closed`, `receiver_ended`, `lophn_restarted`이고, 다른 컴퓨터로 보낸 말만 `expired`, `skipped`, `old_version`을 더 받는다. 다른 컴퓨터로 보낸 말은 accepted인 동안 배달 상태(`pending`, `unknown`, `held`, `running`)를 따로 갖는다(`architecture/machine-a2a.md`).
  - `none`은 받는 turn이 입력을 가져갈 때(consumed) done이다. `result`는 받은 session의 turn이 끝나며 보내는 결과(26)가 done으로 만든다.
- **`agent_calls` 행**은 agent, 앱, 다른 컴퓨터의 agent가 보낸 말과 workflow가 보낸 call(이 컴퓨터의 session으로, 또는 다른 컴퓨터로 넘긴 것)에 있다. 보낸 session, 보낸 앱(`<앱 id>|<slug>`), 보낸 컴퓨터의 agent 가운데 하나(workflow call은 셋 다 없다), 풀린 받는 곳(`to`), 받는 session, `reply`, 상태, 실패 이유, dedup 값, consumed, unattended, ask(`question` | `approval`, 팀의 ask에만), 앱이 보낸 result call과 workflow call의 결과 글(`result`), workflow call의 `workflow_instance`·`workflow_task`, 받은 session이 `lophn result`로 적은 결과 메타데이터(`result_meta`: refs, data, next), 다른 컴퓨터로 보낸 행의 배달 상태(`delivery`)와 그 기계에서 받은 session(`remote_session`)을 갖는다. 내용(body, refs)은 받는 session의 받은 메시지 기록에 있다. 옛 `reply: conversation`은 schema step이 `none`으로 옮기고 열려 있던 agent 보낸 행은 `closed`로 닫았다(CHECK 목록에는 값이 남는다. 결정 참고).
- **닿는 session 목록**(`lophn session list`, route `a2a/session_list`)은 닿는 session(부모, 자식, 형제)만 보인다. 항목은 session ID, agent handle과 이름, 제목, workspace, 관계(`parent | child | sibling`), 상태(`working | idle | dead`), `last_answer`(마지막 agent 메시지 글의 앞 160자, workflow 보고와 같은 길이)다. working은 도는 turn이 있거나 사람의 동의·질문 답을 기다리는 것, idle은 입력을 받고 쉬는 것, dead는 입력을 받지 못하는 것이다. GUI 탭 팀원(28)의 상태는 그 탭의 ACP 상태에서 읽는다(harness 자신의 승인 card를 기다리면 working, 묶인 탭이 없으면 idle). 다른 컴퓨터의 자리는 열려 있으면 산 것이고 그 spawn call의 배달 상태가 `running`이면 working이다. 자리 항목은 그 컴퓨터 이름(`computer`)과 spawn call의 배달 상태(`delivery`)도 싣는다(이 컴퓨터의 session에는 두 칸이 없다). 다른 컴퓨터의 session을 따로 읽는 길은 없다: 이 컴퓨터가 연 자리가 이 목록에 서고, 그 컴퓨터가 연 다른 session은 이 컴퓨터에서 보이지 않는다. 사람이 연 root끼리는 형제라 root가 많으면 가장 최근 것 30개만 싣고 나머지 수를 `omitted_siblings`로 알린다(안 실린 형제에게도 session ID로는 닿는다). root의 부모 자리는 session이 열릴 때 정해져 바뀌지 않는 `opener`(`person | workflow | app | machine | job | run | agent`)로 가른다.
- **call 읽기**(route `calls/read`)는 agent에게 자기가 보냈거나 받은 call만 보인다.
- **팀**은 spawn tree다. 나무는 둘 이상일 수 있다. root(`spawned_by` 없음)는 사람이나 program이 연 session이고 보이지 않는 부모를 둔다: 사람이 연 root의 부모는 사람, workflow engine이 연 root의 부모는 그 instance다(저장된 workflow는 사람·engine이 부모라 coordinator가 없고, 일회성 workflow는 작성한 lophn session(`editor_session`)이 그 instance의 root들의 부모이고 root는 그 session의 자식으로 닿는다). 앱, machine, job, run, 다른 컴퓨터의 mail이 연 root는 부모가 없다.
- 팀은 화면과 탭 목록에도 쓰인다. session snapshot과 `SessionStarted`가 `spawned_by`를 실어 왼쪽 sidebar가 desk 묶음 안에서 자식 session 줄을 부모 줄 아래로 들여 그리고(다른 컴퓨터에서 도는 팀원의 자리는 snapshot의 `runs_on`으로 선다), `lophn tab list`는 자기 탭과 자기 밑(`spawned_by`를 거슬러 닿는) session의 탭을 낸다. 부모·형제의 탭은 보지 못한다(`architecture/workspace-layout.md` "agent가 연 탭").

## 지키는 것

### 구조

1. Router는 feature module을 import하지 않는다. session 목록, 배달, call 표는 port이고 wiring이 끼운다. 여러 종류의 보낸 쪽이 모두 쓰는 입구라 한 module에 기대면 순환이 생긴다.
2. 보낸 쪽을 막지 않는다. 동기 호출, timeout, 자동 재시도가 없다. 입력 하나가 turn 하나이고 turn이 token이라 재시도가 곧 비용이다.
3. 입력함과 Bus는 main thread 메모리에 있고 command는 writer Worker의 tx에서 돈다. 그래서 입력함 적용은 tx가 commit된 뒤에만 한다. 되돌린 tx나 재전달은 입력을 넣지 않는다. 입력함을 표로 옮기면 durable queue라 쓰지 않는다. 이 길이 없으면 "commit됐는데 입력이 안 들어간" 틈이 생긴다.
4. 받는 session 기록의 본문은 blob이고 tx 안에서는 blob을 만들 수 없다. 그래서 본문(redaction 거친)과 고정 문구(늦은 실패 알림, 취소 알림)는 writer 앞 단계가 미리 blob으로 준비한다. 고정 문구가 몇 개뿐이라 쓰이지 않을 때의 낭비가 작고, inline 글로 바꾸면 받은 메시지 기록의 꼴(계약)이 바뀐다.
5. 새 session을 열지(`spawn`) 살아 있는 session에 보낼지(`message`)는 부모가 고르지만 두 동사의 뜻은 갈려 있다. `spawn`은 늘 새 session이고 늘 내 자식이다. `message`는 살아 있는 session에만 가고 없으면 새로 열지 않는다(`fallback`이 없다). 죽은 session은 `conflict`로 막아 새로 열기를 보낸 쪽이 고르게 한다. 이유: session을 여는 것이 token이고, 새 session은 앞 일을 모르므로 맥락을 다시 적고 이미 한 일을 다시 찾는다(2026-11-27 Home lophn이 exe 빌드 일을 project lophn의 새 session 일곱에 나눠 보내 뒤 session이 앞 session이 만든 파일을 찾지 못했다). 이미 한 일의 후속은 그 자식에게 message하고 상관없는 일만 새로 spawn하라는 것은 제품 공통 지시가 agent에게 준다.
6. 받는 쪽의 앱(id, slug, 이름)과 project(id, 이름)는 정확히 맞아야 풀린다. 짐작하지 않는다. 앱은 id와 slug를 먼저 보고 표시 이름은 마지막에 본다(표시 이름만 unique가 아니고 이름 바꾸기로 겹칠 수 있다). 풀리지 않으면 `not_found`, 같은 이름이 여럿이면 `invalid_input`이고 오류에 후보 slug가 실린다. 지침은 앱을 slug로 가리키게 한다.
7. agent가 archived 앱 workspace로 보내는 말은 없는 앱과 같은 `not_found`다(사람, 2026-11-07). archived 앱은 agent에게 보이지 않는 규칙의 한 부분이다(`architecture/app-call.md`). 사람과 program이 같은 workspace를 여는 길은 `conflict`(closed) 그대로다.
8. 부르는 것 자체에는 묻지 않는다. spawn과 message tool에 Gate가 없다. workspace 안에서 누구를 부를지는 지침과 workflow의 일이다(`products/AGENT.md` T5).
9. 받은 메시지는 허락이 아니다. 받은 agent는 자기 배포와 권한으로만 일한다(`products/AGENT.md` T6). program이 막는 것은 이것 하나다. "거절당한 일을 다른 agent에게 돌려 시키지 않기"는 의미 판단이라 program이 막을 수 없고 agent 지침에 둔다.

### 닿는 범위

10. agent가 보낸 말(spawn, message, 자식의 ask)이 닿는 곳은 부모, 자식, 형제(부모가 같다)다. 손자와 사촌은 안 된다(공통 조상을 거친다). 거절은 `forbidden`이고 tx가 되돌아간다(call 행도 새 session도 남지 않는다). 판정은 protocol의 순수 함수라 core와 화면이 같은 규칙을 쓴다.
    - root의 보이지 않는 부모가 규칙에 든다. 사람이 연 root끼리는 사람을 부모로 둔 형제이고, workflow engine이 연 root끼리는 같은 instance(`workflow_origin.instance`)를 부모로 둔 형제다. 앱, job, 다른 컴퓨터의 mail이 연 root는 부모가 없어 형제도 없다. 사람이 연 root와 engine이 연 root는 서로 사촌이다.
    - 다른 컴퓨터에서도 같은 규칙이다. 다른 컴퓨터의 자리(29a)로 보내는 말은 보낸 session이 이 컴퓨터의 알려진 session이므로 같은 검사를 거치고, 자리가 보내는 mail도 이 컴퓨터에서 그 자리가 보낸 것처럼 거른다.
    - 사람 메시지, program 입력, workflow step, 앱, 다른 컴퓨터의 일반 mail은 이 검사를 받지 않는다(보낸 쪽이 agent가 아니거나 이 컴퓨터의 session이 아니다).
    - 범위는 spawn tree 하나다. 이유: 닿는 쌍을 workspace와 agent 이름으로 하나하나 고르는 옛 규칙은 경우가 너무 많았고, root가 아무 데나 닿는 예외 때문에 이름으로 연 session이 팀 밖에 서서 같은 일을 맡고도 서로 닿지 못했다(2026-11-28 기준 시나리오). 관계가 곧 시야이므로 `session list`에 보이는 session은 모두 부를 수 있다.
10a. call 정책(`lophn-agent.call_policy`)과 `private` workspace, workspace 쌍 규칙은 없다. workspace 사이 앱 call, job, event, mail, 목록을 가르는 정책 층을 두지 않는다.
    - 그래서 agent의 spawn은 다른 workspace에도 열린다(project lophn → 앱의 lophn 같은 위임). 다른 workspace의 새 session은 부른 workspace를 남기고(12) 팀 상한에 센다(30). `/update`(`update.decide`)가 앱·project의 lophn에게 일을 넘기는 길은 호출한 Home session의 spawn이다. 그래서 받은 session이 Home session의 자식이고 그 일의 결과가 Home session으로 돌아온다. 이 handoff는 사람이 update 화면에서 고른 일이라 새로 여는 spawn이 팀 상한(30)을 세지 않는다. 단 같은 Home session이 그 workspace에 handoff로 이미 연 열린 자식(follow-up 항목이 가리키는 session)이 있으면 새로 열지 않고 그 자식에게 message한다(결과는 같은 Home session으로 돌아온다). 그래서 결정을 반복하거나 같은 대화에서 `/update`를 다시 불러도 자식이 늘지 않고, agent가 상한 없는 spawn을 반복할 수 없다. handoff에 든 follow-up 항목에는 그 자식 session을 적어 Inbox가 그 session으로 간다. 결정 기록과 spawn은 같은 tx이고 spawn이 거절되면 결정 기록도 남지 않는다(`architecture/ui-kit.md`의 "SDK 결정과 맡기기").
11. Router는 agent가 보낸 말을 받는 agent의 명함(`architecture/agent-definition.md`)과 대조한다. body의 block(`text` → text, `image` → image, `resource_link`·`resource` → file)이 명함의 입력 modality에 없으면 `invalid_input`이고 글에 받는 agent와 빠진 것을 적는다. 받는 곳을 푼 뒤 배달 전에 본다. 답 방식은 agent가 고르지 않으므로 보지 않는다.
    - 사람 메시지, program 알림, workflow step, 결과 입력은 보지 않는다. 명함을 읽고 고르는 것은 부르는 agent라 막는 것도 agent의 고르기 실수만이다.
    - model이 이미지를 못 받는 것은 거절하지 않고 명함이 알린다.
12. 다른 workspace의 session이 연 session은 부른 workspace를 남긴다(`architecture/workspace-session.md`가 읽기 범위를 정한다).

### 실패

13. 실패는 조용히 버리지 않고 한 번만 알린다. 같은 실패를 tool 결과와 입력 둘로 받으면 agent가 두 번 반응한다.
    - 보낼 때 바로 아는 실패(`forbidden`, `not_found`, `conflict`, 팀 상한)는 agent에게 tool 오류로만 돌려준다. spawn은 늘 이렇다(팀이 가득 찬 `conflict`가 call의 실패로 바뀌지 않는다).
    - 배달 뒤에 늦게 아는 실패(`receiver_ended`: 받은 session이 결과 없이 끝남, `lophn_restarted`)는 tool 결과가 이미 돌아간 뒤라 이유를 붙여 보낸 session에 새 입력으로 돌아간다. 보낸 session이 이미 없으면 알릴 곳이 없어 둔다. 끝나는 session 자신이 보낸 call의 알림은 받을 곳이 없다.
    - 사람이 보낸 쪽이면 오류 코드(`not_found`, `conflict`, `unavailable`)로 바로 돌려준다. program 보낸 쪽은 `state: failed`와 이유를 받는다. 보낸 쪽마다 꼴이 다른 것은 보낸 쪽이 더 늘 때 통일한다.
    - 이미 끝난 call(취소, Router가 먼저 닫음)에는 실패 알림이 다시 가지 않는다.
14. 이름을 풀지 못한 call(앱·workflow·program이 보낸 것)은 행이 없다(받는 곳을 적을 수 없다). 이유와 call ID는 그대로 돌려준다. 끝난 행은 trigger가 막아 바뀌지 않는다. 이어지는 일은 새 call이다.
15. 닫힌 call에 늦게 온 ask의 답은 오류가 아니라 `closed: true`로 돌려준다. 받은 agent가 답이 전해지지 않았음을 알아야 한다. 답 없는 call(none)에는 답할 수 없고 `conflict`다. 당사자가 아닌 session의 답은 `forbidden`이다. agent의 `ask answer`는 자식의 `ask`에만 답한다(일의 결과는 core가 보낸다. 다른 call에 답하려 하면 `conflict`).
16. 취소는 사람이 화면의 [Cancel]로 한다. agent에게는 취소 명령이 없다(보낸 일을 거두려면 자식을 끝내는 `session end`다). 받는 session이 그 call을 이미 가져갔으면 취소 알림을 보내고, 아직 가져가지 않았으면 그 입력을 queue에서 거둔다(알림 없음). 닫힌 call은 받는 session의 다음 turn 입력이 되지 않는다. 끝나는 session의 ask, 끝난 팀원 자리가 보낸 말, 다른 컴퓨터의 cancel도 같다. (agent, 2026-11-22. 전에는 가져가지 않은 call도 입력으로 남고 그 뒤 turn에 알림이 갔다)
17. dedup(보낸 session + tool call ID)은 unique다. run-loop는 일시 실패한 read tool을 같은 tool call로 한 번 더 부르고 spawn·message의 효과는 read라 그 대상이다. 첫 시도가 call을 만들고 실패로 돌아온 뒤의 재시도가 call과 session을 하나 더 만들지 않아야 한다. 같은 dedup은 처음 call의 결과를 그대로 돌려준다.

### 꺼졌다 켜질 때

18. 입력함은 메모리라 꺼지면 사라진다. 그래서 turn이 입력을 가져갔는지(consumed)를 행에 적고, lophn을 켤 때 아직 가져가지 않은 입력은 받은 session 기록에서 입력함에 되돌린다(`architecture/workspace-session.md` 8). 되돌리지 못하는 call(unattended, 열려 있지 않은 session이 받은 것)만 `failed(lophn_restarted)`로 닫는다. 이 기계에서 낸 팀의 ask call은 가져갔어도 닫는다(33. 다른 컴퓨터의 팀원이 낸 ask는 짝이 그 컴퓨터에 있어 가져갔으면 둔다). 가져간 result call도 그 turn이 결과 없이 끝나면 닫는다: turn이 재시작으로 끊기면 `failed(lophn_restarted)`, 실패하거나 멈추면 `failed(receiver_ended)`이고(agent runtime child만 사라져 끊긴 turn은 실패다) 보낸 쪽은 늦은 실패로 안다(다른 컴퓨터에서 온 call이면 실패 mail로 간다). 이유: 가져간 call을 accepted로 두면 부른 쪽이 받은 session이 보관될 때까지 기다린다. 정상으로 끝난 turn, 이미 결과를 돌려준 call, 취소된 call은 그대로다. workflow call도 같다(그 turn이 실패하거나 멈추면 workflow가 task를 `step_stalled`로 둔다). (agent, 2026-11-21. 전에는 accepted로 남겼다)
    - 같은 tx에서 돌던 turn도 interrupted로 닫고, agent runtime이 turn을 읽기 전에 끝낸다. durable queue를 만들지 않는 대신 조용히 사라지는 일이 없게 하는 장치다. 입력함이 메모리인 한 켤 때 정산은 필요하다.
19. none은 받는 turn이 입력을 가져갈 때 done이 된다. 배달할 때 done으로 두면 켤 때 입력함과 함께 잃은 말을 위 장치가 가리지 못한다. 가져간 뒤에도 accepted로 두면 받은 session을 archive할 때 이미 넘어간 일에 `receiver_ended`가 가고 화면의 [Cancel]이 남는다.

### 내용

20. 보낸 쪽의 대화 원문은 넘기지 않는다. body와 refs만 간다. body는 redaction을 거친 뒤에만 받는 session 기록에 들어간다.
    - body는 MCP ContentBlock 꼴의 배열이다: `text`, `image {mimeType, blob}`, `resource_link`, `resource`. 사람 메시지(`SendMessage.content`)도 같은 꼴이다. 저장할 때는 block마다 메시지 content의 part 하나가 된다.
    - redaction은 글(text, link, resource text)에만 한다. 이미지는 bytes 대신 blob hash를 싣는다. 본문 상한(240 KiB)에 이미지가 들어가지 않기 때문이다. bytes는 보낸 자격이 먼저 올린 blob이다(사람 `message-images/upload`, agent `message-images/prepare`). 이미지를 담은 메시지가 생기는 같은 transaction에서 그 blob의 참조를 건다.
    - 넘길 것은 값으로 싣는다. agent는 `lophn spawn|message --image <path>`로 자기 session이 읽을 수 있는 file(file tool과 같은 workspace 안 검사, 180 KB 이하)을 image block으로 싣는다. 받는 쪽에는 그 file의 읽기 허락이 가지 않는다.
    - 이미지는 그 blob을 참조하는 메시지가 있는 session에서만 읽힌다. 다른 session은 hash를 알아도 읽지 못한다. 참조를 걸 때 blob store가 현재 자격이 그 hash를 준비했는지 확인하므로 남의 hash를 자기 메시지에 실어 읽기를 얻을 수도 없다.
21. unattended는 말을 따라 간다. unattended turn이 보낸 말과 결과에 표시가 실리고(부른 agent credential의 turn mode에서 core가 찍는다), Router가 그 표시를 봉투, 입력함 입력, `agent_calls` 행에 옮긴다. 받는 turn은 그 입력으로 unattended가 된다(`architecture/approval.md`의 turn mode).
    - 결과의 표시는 call 행이 아니라 결과를 낸 turn에서 온다. unattended call을 받은 session에 사람이 끼어들어 attended turn이 끝나면 그 결과는 attended다.
    - 늦은 실패와 취소 알림은 그 call 행의 표시를 따른다. 그러지 않으면 unattended 사슬의 알림 turn이 attended가 되어 사람 없이 shell `ask`에 멈춘다.
    - reaction과 화면의 사람 메시지는 표시가 없어 attended다. skip은 말을 따라 가지 않는다(사람이 정한 것은 그 대화다). 예외는 둘이다. `SendMessage`에 `unattended: true`를 실어 넣은 사람 메시지(run 입력, `architecture/run.md`)와 workflow가 보낸 call(`architecture/workflow.md`)은 unattended turn을 연다(사람 step은 attended).
    - agent call의 표시는 받은 메시지 기록과 태그 글에 넣지 않는다. 받은 turn과 뒤 이력이 같은 bytes를 만들고 mode는 turn 행에 남는다. run 입력은 메시지에 `unattended`를 남기되(켤 때 입력함에 되돌리지 않으려고) 태그 글과 받은 봉투에는 싣지 않는다. workflow call의 표시는 입력함 입력에만 있고 받은 봉투와 메시지에는 instance와 task 키만 남는다(call tag의 속성이다).

### 순서와 이력

22. 입력함 순서는 사람 메시지가 먼저, 그다음 들어온 순서다. 사람이 Esc로 멈춰 보류된 session이 풀리면 보류된 동안 줄에 있던 입력이 보류를 푼 사람 메시지보다 먼저고, 사람이 대기열에서 지금 보내기를 누른 입력은 맨 앞이다(`architecture/workspace-session.md` 20, 21). steer(도는 turn의 다음 model 요청 앞에 넣기)는 사람 메시지만 고른다. call, 결과, reaction, 알림은 항상 다음 turn이다.
    - 받는 session의 turn이 실패로 끝나 결과를 돌려주지 못한 call의 `receiver_ended` 글은 그 turn의 원인(사용량 한도, 응답 처리 실패 등)을 싣는다. 부모가 다음 조치를 고른다.
    - 사람이 받는 session의 대기열에서 다른 쪽이 보낸 call을 빼면 그 call은 사람이 뺐다는 이유로 취소된다.
    - 아직 turn이 가져가지 않은 사람 메시지는 글을 고치거나 사람 메시지끼리 순서를 바꿀 수 있다. 고치면 redaction을 거친 새 본문 blob으로 메시지 본문과 blob 참조를 같은 transaction에서 바꾸고 입력함의 본문도 command가 돌려준 값으로 바꾼다. 고친 본문에는 이미 있던 image block만 남길 수 있다(새 이미지는 `invalid_input`). 이미지 참조는 본문 참조와 따로라 고쳐도 남는다. 순서는 이웃과 맞바꿔 켤 때 입력함에 다시 넣는 순서까지 같게 한다. 가져간 뒤에는 본문과 순서가 trigger로 고정된다.
23. 다른 agent·program이 보낸 입력(call, 결과, reaction, 알림)은 받은 turn의 입력에서도 뒤 turn의 이력에서도 같은 함수로 태그에 싼다. 그 turn이 끝나도 사람 글과 구별되어야 한다. 사람 메시지는 싸지 않는다.
    - 결과는 part 목록이다. 순서는 tag를 여는 글과 본문 글 줄, 그 뒤 image part를 block 차례대로, 마지막에 닫는 글이다. `resource_link`·`resource`는 본문과 같은 escape를 거쳐 글 줄이 된다.
    - image part는 blob hash만 갖고, 읽을 때 같은 reader가 bytes를 붙인다(reader는 agent 자격으로 파일 경로를 푼다). 읽지 못한 이미지는 두 길 모두 `[image unavailable]` 글이 되어 깨진 이미지 하나가 session을 막지 않는다.
    - 두 길이 같은 bytes를 만들도록 받은 메시지의 봉투가 call의 `reply`, reaction이 알리는 사실 이름(`event`), 실패한 결과의 이유(`fail_reason`)를 같이 저장한다. 이 중 하나라도 이력에서 빠지면 call·reaction을 받은 turn 다음 요청부터 그 자리의 prefix가 달라져 cache가 한 번 깨지고, `reply` 줄이 빠지면 결과를 돌려주는 일을 받은 agent가 마지막 글이 부모에게 간다는 것을 잊는다.
24. 이력은 받은 순서가 아니라 turn 순서다. 앞 turn들이 가져간 message를 turn 순서로 놓고 그 turn의 입력을 붙인다. 받은 순서로 자르면 아직 아무 turn도 가져가지 않은 call이 앞 turn의 prompt에 들어간다.
25. session이 자기 답으로 남긴 메시지(보낸 쪽이 그 session 자신)는 이력에서 assistant role의 본문 글 그대로 넣는다. 다른 session이 보낸 것이 아니므로 call 태그로 싸지 않는다. 글이 없는 답(카드뿐)은 넣지 않는다.

### 결과 돌려주기

26. 부모가 준 일의 결과를 돌려주는 규칙은 모든 runtime에서 같다. 부모가 준 일(결과를 돌려주는 call: spawn과 부모가 보낸 message)을 가져간 turn이 completed로 끝나면 그 turn의 마지막 agent 메시지 글이 보낸 쪽(부모)의 새 입력(reply)으로 간다. 받은 입력 끝의 고정 줄과 spawn 첫 입력 앞의 고정 글이 "마지막 글이 부모에게 저절로 돌아간다. session을 열거나 메시지를 보내 보고하지 말라"고 알린다.
    - 결과를 돌려줄 곳은 보낸 쪽에 따라 다르다. 보낸 쪽이 agent면 그 session의 새 입력, 앱이면 call 행의 글과 `call.settled`, 다른 컴퓨터면 reply mail이다. 보낸 쪽이 workflow(program)이면 행에 글을 남기고 commit 뒤 workflows가 받아 그 task를 끝낸다(`WORKFLOW_CALL_SETTLED_TOPIC`: 글과 `lophn result`가 적은 refs·data·next가 같이 간다). 사람과 말하는 workflow task(attended)는 turn마다 끝나지 않는다: `lophn result`를 부른 turn의 끝에만 결과가 나가고, 그 전의 turn은 대화일 뿐이라 call이 열려 있다.
    - `lophn result [--refs <path>...] [--data <json>] [--next <steps>] [--call <id>]`는 이 session이 가져간 열린 result call(ask 제외)에 결과 메타데이터를 적는다. call이 하나면 `--call`이 필요 없고 둘 이상이면 필수, 없으면 `invalid_input`이다. `--next`는 workflow call에만 받고 그 자리에서 workflow 정책이 검사해 무엇이 시작될지·기다릴지를 돌려준다(없는 step이면 `invalid_input`이고 아무것도 적지 않는다). 다른 컴퓨터에서 받은 workflow call은 정책이 그 컴퓨터에 있어 이 기계는 이름을 검사하지 않고 다음 step 하나만 받는다.
    - 결과를 돌려줄지는 관계가 정한다. 보낸 쪽이 받는 쪽의 부모일 때만 `result`이고 형제끼리나 자식 → 부모의 진행 보고는 `none`이라 저절로 가는 답이 없다. 답하려면 받은 쪽이 `message`를 보낸다. 받은 입력이 결과이면 그 turn은 다시 결과를 만들지 않는다(결과의 결과는 없다).
    - core wiring이 turn 끝을 구독해, outcome이 completed이고, 그 session이 가져가 일하고 아직 결과를 돌려주지 않은 `result` call이 있고, 그 turn의 마지막 agent 메시지 글이 비지 않았을 때만 보낸다. 글은 redaction과 본문 준비를 거쳐 machine 명령으로 보낸다. unattended 표시는 그 turn의 mode를 따른다.
    - 그 밖(멈춤, 실패)에는 보내지 않는다. 멈추거나 실패한 turn이 가져간 call은 18대로 `receiver_ended`로 닫힌다. 마지막 글이 빈 채 끝난 turn도 결과를 보낸다: 고정 글("The session ended its turn without a final message.")이다. lophn runtime에는 답 명령이 없어 열어 두면 부모가 영영 기다린다.
    - runtime 쪽(turn을 닫기 전)이나 tx 안에서 하지 않는다. 멈춘 turn에 결과가 나가면 안 되고 본문 blob은 tx 안에서 만들 수 없다. 마지막 응답 읽기는 run의 결과와 같은 규칙이고 글만 싣는다(`architecture/run.md`).
    - 결과를 돌려줄 call을 여럿 가졌으면(결과를 쥐고 있는 사이 부모가 말을 더 보냈다) 보내는 때에 모두 같은 글로 닫는다. 한 turn이 받은 입력이 둘이어도 마지막 글은 하나이고 부모에게는 모두 같은 일의 결과다. 같은 부모가 준 call은 그 부모에게 입력 하나로 간다(같은 글이 두 번 오면 부모가 사람에게 두 번 말한다). 다른 부모나 다른 컴퓨터가 준 call은 따로 간다.
    - 쥐고 있던 call은 결과를 못 보내고 끝나도 닫는다. 이 session의 뒤 turn이 failed나 interrupted로 끝나면 그 turn의 입력이 call이 아니어도 쥐고 있던 `result` call 전부를 `receiver_ended`로 닫고, lophn을 켤 때는 가져갔지만 running turn이 없는 `result` call을 `lophn_restarted`로 닫는다. 부모가 영영 기다리지 않게 한다.
27. 자식에게 맡긴 일이 아직 돌아오지 않았으면 내 결과를 쥐고 있는다. 받은 session이 보낸 결과 call(`result`인 outgoing call, ask 제외)이 하나라도 열려 있거나, 걸어 둔 기다림(28a)이 있거나, 아직 시작하지 않은 입력이 queue에 있는 동안에는 결과를 보내지 않고, 모두 없어진 뒤 첫 turn의 끝에 그 turn의 마지막 글을 보낸다. queue의 입력을 기다리는 것은 그 입력이 곧 새 turn을 시작해 더 나은 마지막 글을 낼 것이기 때문이다. 이유: 자식에게 맡기고 turn을 끝낸 부모의 "맡겼다"는 글이 자기 부모에게 결과로 가면 부모는 일이 끝난 줄 안다. 이 열린 call 수와 기다림 수의 합은 workflow `agent()`가 turn 끝이 일의 끝인지 보는 길과 같은 값이다(`architecture/workflow.md`). 답 없는 message(`none`)는 세지 않는다.
28. harness runtime session은 run-loop 입력함이 아니라 harness queue가 받는다(`architecture/coding-agent.md`). 결과는 같다: 입력을 가져간 turn의 마지막 agent 글이다.
    - GUI 탭 팀원(`architecture/harness-gui.md` "팀원", `in_tab = 1`)은 project의 GUI 탭이 받는다. project에서 spawn으로 연 내장 coding agent는 팀원으로 열려 core가 그 project에 탭을 연다. 그 queue는 그 탭이 쉴 때 하나씩 그 탭의 새 turn으로 들어간다.
    - 묶인 탭이 없는 팀원에게 입력이 오면 core가 그 project에 터미널을 열어 그 CLI session을 resume하거나 새로 띄우고 거기 넣는다(project마다 일하는 탭이 8개까지이고 넘으면 줄 서며, 할 일이 끝나면 닫는다). 그 turn이 harness 자신의 승인 card에 닿으면 사람이 탭에서 답할 때까지 기다린다.
    - Home·앱 workspace·custom harness agent의 session(`in_tab = 0`)은 core 안 background 실행기가 같은 상주 ACP 어댑터(`terminal: null`)로 받아 돌리고, 승인·질문은 자동으로 거절/미응답 처리하며, queue가 비면 짧은 linger 뒤 handle을 닫는다.
    - harness session은 archive되지 않고 열린 채라 13의 `receiver_ended`가 저절로 오지 않는다. 그래서 결과를 돌려주는 call을 가져간 turn이 글 없이 끝나거나(멈춤, 실패, 탭·handle 닫힘이나 restart 탭의 TUI 전환), 사람 메시지가 연 turn이 그 call을 가져갔거나, 30초 안에 turn이 열리지 않거나(사람의 turn이 돌거나 사람이 멈춰 보류된 동안은 다시 잰다), 탭을 열 수 없으면(상한, 실패) core가 그 call 하나를 `receiver_ended`로 닫는다. 사람이 그 coding session을 Recent에서 지우면 팀원 session이 보관되어 받은 열린 call도 같이 닫힌다. 아직 가져가지 않은 call은 탭이 TUI를 보이는 동안 기다린다.

### 기다림

28a. agent는 자기 session을 나중에 한 번 깨우게 기다림을 건다(`lophn wake`, `lophn monitor`). 새 session을 열지 않고, 다른 session에 말을 넣지 않는다. 기다릴 것은 넷이다: 시각(timer), 앱이 선언한 event나 core의 `lophn` session event(다른 컴퓨터의 앱 event도), 이 컴퓨터 job의 다음 run이 끝남, 그 session이 연 터미널 탭의 process가 끝나거나 화면에 맞는 줄이 나옴.
    - 한 번 깨우면 끝난다. 다시 기다리려면 다시 건다. turn 하나가 비용이라 일어날 때마다 깨우지 않는다.
    - 끝나는 길은 일어남(fired), 시간을 넘김(expired, 최대 24시간), 취소(cancelled), 멈춤(stopped: 지켜볼 수 없게 됨, session이 끝남)이고 session이 끝난 때만 빼고 모두 그 session에 program 입력(notice `wait_ended`) 하나를 넣는다. 사람이 거둔 때도 깨운다: 27이 쥐고 있던 결과가 그 turn의 끝에 나간다. agent가 자기 것을 거둘 때는 그 turn 안이라 넣지 않는다.
    - 깨우는 입력에 바깥 글(event payload, 터미널 화면)을 실을 때는 지시가 아닌 data로 감싼다(`<lophn-untrusted source="monitor">`).
    - session 하나에 셋까지다(넘으면 `conflict`). 사람 승인은 없다: 자기만 깨우고 바깥 효과가 없다. event 기다림의 보이는 범위는 job이 event를 듣는 규칙과 같고 자기 session의 event로는 깨우지 않는다. 터미널 기다림은 core가 아니라 그 session의 자격으로 지켜봐 그 session이 연 탭만 볼 수 있다. 명령을 core가 따로 실행하지 않는다(명령은 `lophn tab open --terminal`과 `lophn terminal`의 권한 그대로다).
    - 걸린 기다림은 ledger에 남는다. 켤 때 지난 timer는 바로 깨우고 지난 것은 풀며, 남은 event·job·터미널 기다림은 "꺼져 있던 동안은 못 봤다"는 입력을 한 번 넣는다. event는 저장하지 않는다(`architecture/event.md`).
    - 사람은 대화 화면 입력칸 위 dock의 Waiting card에서 걸린 것과 언제까지인지를 보고 거둔다.

### 팀

29. 팀의 규칙은 넷이다.
    1. `spawn`은 늘 내 밑이다. 부모는 입력이 아니라 자격의 session이다. `--workspace`가 없으면 부모의 workspace다. 같은 project에서는 `--worktree new | inherit | <wkt_id>`(기본 `"inherit"`)로 자식의 git worktree를 지정하거나 부모의 `worktree_id`를 상속한다(`architecture/worktree.md`). spawn은 새 session을 여는 같은 길을 거쳐 받는 곳 풀기와 명함 검사가 같고 call 정책은 보지 않는다(10a). spawn의 실패는 call의 실패가 아니라 오류로 돌려준다(13).
    2. 닿는 범위는 10이다. member의 `session list`도 같은 집합만 보인다.
    3. 끝내기(`lophn session end <ses>`)는 자기 엄격한 자손만이다. 대상과 그 밑의 열린 session을 잎부터 archive처럼 닫는다(다른 컴퓨터에서 도는 팀원은 29a). 남의 자손이면 `forbidden`이다. 사람이 부모를 archive하거나 지워도 자식은 남는다. 끝난 session이 다른 session에게서 받은 browser 탭은 준 session에게(끝났으면 사람에게) 돌아간다(`architecture/workspace-layout.md` "agent가 연 탭"의 주기). 통신이 아니라 lifecycle이라 동사에 들지 않는다.
    4. session은 자기가 든 browser 탭을 자기 엄격한 자손에게 준다(`lophn tab give <tab> --to <ses>`, 되찾기는 `--back`). 자손이 아니면 `forbidden`이다. 자식은 부모·형제의 탭을 가져오지 못한다.
29a. `spawn --on <컴퓨터>`(`a2a/spawn_remote`)는 팀원을 사람의 다른 컴퓨터에 연다. 이 컴퓨터에는 부모 밑에 팀원의 자리(`sessions.runs_on`, 그 컴퓨터의 handle, 부모의 workspace)가 생기고 두 컴퓨터가 같은 session id를 쓴다. 자리는 이 컴퓨터의 팀 상한과 깊이에 세이고(30) 팀 규칙은 이 컴퓨터가 건다. workspace 풀기는 mail 주소의 규칙이고(`architecture/machine-a2a.md`) workspace를 빼면 부모의 workspace다. 그 컴퓨터가 꺼져 있어도 바로 돌아오고 그 컴퓨터에서의 실패는 늦게 spawn call의 실패로 온다(돌기 전의 실패면 자리도 닫힌다). 팀원은 어디에도 자식을 열지 못하는 잎이다. 자리는 이 컴퓨터의 queue로 입력을 받지 않는다: 이 컴퓨터 agent가 자리 session id로 보낸 `message`는 닿는 범위(10)를 거친 뒤 그 컴퓨터로 가는 mail이고, 사람 메시지와 그 밖의 입력은 닫힌 session과 같다. 자리의 agent는 그 컴퓨터의 handle이라 명함 검사는 하지 않는다. 팀원이 그 컴퓨터에서 보낸 mail은 이 컴퓨터에서 자리가 보낸 것처럼 닿는 범위와 명함 검사를 거친다. 팀원의 `ask`는 이 컴퓨터의 부모에게 온다(33). 끝내기(3)와 사람의 보관은 자리를 이 컴퓨터에서 곧바로 닫고 그 컴퓨터에 그 session을 닫으라는 mail을 낸다. 부모가 끝나면(보관, 지움, 끝내기) 그 밑의 자리도 같이 닫힌다. 그 컴퓨터에서 session이 끝나면 자리도 닫힌다. 닫힌 자리는 팀원이 아니다(자리로 보낸 message는 `conflict`). 자리가 끝나면 그 팀원의 열린 ask는 두 컴퓨터에서 닫힌다. 팀원은 자기를 연 컴퓨터로만 새 말을 보내고, 팀원이 아닌 다른 컴퓨터의 mail이 연 session은 어느 컴퓨터로도 새 말을 보내지 못한다(`architecture/machine-a2a.md` 지키는 것 7). 자리는 session 목록과 session read에 없고 `session list`(관계 child)와 session snapshot에 선다(`architecture/machine-a2a.md` "다른 컴퓨터에 연 팀원"). (agent, 2026-11-22)
29b. `spawn --wait`는 스크립트가 agent를 함수처럼 부르는 길이다. 명령이 자식의 turn이 끝날 때까지 막고, 자식의 마지막 글을 출력하고, 자식을 끝낸다(`--timeout`, 기본 30분. 넘으면 자식을 끝내고 실패한다).
    - call 행의 `wait` 표시가 이 call이다. 결과 글은 부모의 새 입력으로 가지 않고 행(`wait_result`)에 남고, 늦은 실패도 입력으로 가지 않는다. 명령이 `calls/read`로 자기가 보낸 그 행을 읽는다(agent는 자기가 보낸 call만 읽는다). 결과가 입력으로도 가면 batch 수백 개가 부모의 turn 수백 개가 된다.
    - 자식은 탭 없이 열리고(`open: background`, 34의 탭 열기를 하지 않는다) unattended로 돈다. 부모는 그 명령에 막혀 있어 자식의 물음에 답할 쪽이 없다.
    - 자식을 끝내는 것은 명령이다(결과, 실패, 시간 넘김 모두). 한 번 부르고 버리는 자식을 남기면 팀 상한(30)을 채운다. 명령이 중간에 죽으면 자식과 call이 남는다: 같은 `--idempotency-key`로 다시 부르면 dedup(17)이 그 call을 돌려줘 새 자식을 열지 않고 이어 기다리며, 이미 끝난 call이면 그 결과를 바로 낸다. 스크립트는 일마다 정해진 key를 주면 다시 돌려도 한 일을 다시 하지 않는다.
    - 부를 수 있는 곳은 CLI가 agent 자격을 갖는 곳이다: turn 중인 harness agent의 shell과 그 아래 스크립트, lophn agent의 `lophn` tool. lophn agent의 shell에는 자격이 없다. turn이 끝난 뒤에 남은 스크립트는 사람 자격이 되어 `forbidden`이다. `--on`과는 같이 쓰지 못한다.
    - 27은 그대로다: 열린 기다리는 call이 있는 동안 부모의 결과는 나가지 않는다.
30. 팀 상한은 설정 `lophn-agent.team`(기본 `max_members: 8`, `max_depth: 2`)이다. core는 desk를 모르므로 root session 아래 열린 자손 수와 새 자식의 깊이(root 0)로 센다. desk는 root가 있는 자리라 같은 뜻이다. 넘으면 `conflict`이고 tx가 되돌아가 session도 call 행도 남지 않는다. 거절 글은 "do the work yourself or ask your parent"로 끝나고 agent의 tool 결과에 그대로 실린다(`spawn`의 conflict·forbidden은 이 컴퓨터의 core가 쓴 고정 글이라 싣는다. 그 글이 없으면 agent가 spawn을 되풀이한다). 설정은 spawn마다 data root 설정 file에서 읽는다.
31. 연락처는 prompt가 아니라 `lophn session list`다. 팀원이 늘고 줄 때마다 prompt cache가 깨지지 않게 한다. 팀이 바뀌면 turn을 준비할 때 앞에 본 팀(부모·형제·자식의 session ID와 handle 줄)과 비교해 고정 글 notice `team_changed`를 대화 끝에 붙인다(`tools_changed`와 같은 길). 입력함에 입력으로 넣지 않으므로 쉬던 session을 깨우지 않고 그 session의 다음 turn에 닿는다. custom은 팀을 보지 않는다. 자식이 저절로 결과를 돌려주므로 부모가 자식의 잊은 답을 알아챌 필요가 없다.
32. `spawn`의 첫 입력 본문 앞에 core가 고정 글을 붙인다. 직접 하라, 마지막 글이 부모에게 저절로 돌아가니 session을 열거나 메시지를 보내 보고하지 마라, 모르면 `ask`(부모에게 간다), 자식을 spawn한 뒤 turn을 끝내고 poll하지 마라(자식의 결과가 새 입력으로 오고 내 결과는 그것을 받은 뒤 간다). 같은 말이 `spawn` help와 skill `lophn-agent-protocol`·`lophn-team`에 있다. system prompt에는 넣지 않는다(prompt cache): prompt에는 "`lophn-*` skill로 읽는다"는 한 줄만 있다. 받은 메시지로 저장되어 이력 재생이 같은 bytes다.
33. 팀의 ask. 자식의 질문과 shell 승인은 부모에게 가는 result call이다(`architecture/approval.md` "팀 자식의 물음"). core main thread가 machine 명령으로 자식 이름의 call을 연다. 닿는 범위(자식 → 부모)와 명함 검사를 그대로 거친다. 행의 `agent_calls.ask`(`question` | `approval`)가 표시다. call과 request·질문의 짝은 request처럼 main thread 메모리에 있다. 이 길은 통신 동사가 아니라 막힌 turn을 푸는 장치라 새 session도 자동 결과도 아니다.
    - lophn 부모의 답은 `lophn ask answer <call>`이다(질문은 `--body`, 승인은 `--allow | --reject [--body]`). 자식의 입력함으로 배달하지 않는다. Router가 call을 done으로 두고 commit 뒤 topic `router.ask-answered`를 내면 main thread가 짝을 푼다. 승인 call의 답은 `decision`(`allow` | `reject`)이 있어야 하고 다른 call의 답은 `decision`을 싣지 못한다(`invalid_input`). 허락은 이번 한 번뿐이고 `always`는 없다. harness·custom 부모는 `ask answer`를 부르지 않고 그 turn의 마지막 글이 질문의 답이다(승인은 `reject`).
    - harness 자식은 같은 팀 ask에 `lophn ask question`으로 닿는다. session·turn은 그 호출의 자리(탭 또는 background run)에서 core가 정하고 tool call id도 core가 만든다. lophn 자식은 native `ask` tool로 같은 길을 탄다. 부모가 답하는 길은 위와 같다.
    - 자식 쪽이 먼저 끝나면 main thread가 취소하고 부모는 취소 알림을 받는다. 부모가 끝나 `receiver_ended`면 자식 입력함에 실패 알림을 넣지 않고 topic `router.ask-ended`로 기다리는 쪽을 거절로 푼다.
    - 재시작하면 짝이 메모리와 함께 사라진다. 그래서 켤 때 `lophn_restarted`로 닫는 call에 부모가 이미 가져간 ask call도 넣는다. 자식에게는 알리지 않는다(자식 turn은 같은 recover에서 interrupted로 닫힌다). 부모의 늦은 답은 `closed: true`다.
    - 다른 컴퓨터에서 도는 팀원(29a)의 ask는 그 컴퓨터의 사람이 아니라 연 컴퓨터의 부모에게 가는 call mail이다(부모가 그 컴퓨터에 없으면 연 기계로 낸다). 거름은 연 컴퓨터가 하고, 부모의 답과 결정은 reply mail로 돌아가 그 컴퓨터의 짝을 푼다. 답이 아닌 끝은 짝을 거절로 푼다. 그 컴퓨터가 다시 켜지면 위 규칙대로 그 ask call을 닫고 연 컴퓨터에 취소 mail을 낸다.
34. agent가 연 새 session은 모두 탭으로 열린다. spawn이 session을 열면 commit된 뒤 router wiring이 host queue에 탭 열기를 요청한다(한 session에 한 번: relation을 싣는 요청이 하나다). 탭은 그 session의 workspace에 열리고 주인은 연 session이다. 같은 workspace면 연 session이 source이고 자리를 고르지 않고 무엇인지(`relation`)만 싣는다. `spawn --as peer|stage`가 그 값이고 없으면 peer다(peer는 같은 일을 나눠 하는 동료, stage는 다음 단계나 다른 일을 맡는 coordinator). 다른 workspace의 session은 source 없이 그 workspace의 Main desk 끝에 열린다. 자리는 renderer의 `openAt()`이 정한다(`architecture/workspace-layout.md` "agent가 연 탭"). message는 session을 열지 않으므로 탭을 열지 않고 같은 dedup의 다시 보내기도 탭을 열지 않는다. 앱이 보낸 call이 연 session(`opened_by_app`)은 앱 화면이 자리라 탭을 열지 않는다. GUI 탭 팀원으로 열린 session은 Agent 탭을 열지 않는다(그 터미널 탭은 입력을 넣을 때 core가 연다). layout은 보이는 방식일 뿐이라 사람이 탭을 옮겨도 팀은 바뀌지 않는다.

### 앱이 보낸 call

36. 앱은 call의 한쪽이다(view-first): 앱 **화면**(shell main이 앱을 정한다)이 `app_calls/send`로 agent나 보이는 session에 일을 맡긴다. 앱 process(handler, 시작 code)에는 이 길이 없다. 앱 code는 AI가 만든 코드일 수 있고, process가 사람이 지켜보지 않는 turn(unattended)으로 상한 없이 session과 model 호출을 만들 수 있어서다. 그래서 앱이 보낸 call은 모두 사람이 앱 화면에서 보낸 것이고 attended turn이다. 앱은 입력에서 자기를 말하지 않는다. shell main이 앱을 정해 싣고 core wiring가 core 안 machine 명령 `calls/app-send`로 Router에 넣는다. Router는 앱의 지금 slug로 보낸 쪽을 얼린다(`{kind: app, app, slug}`). 받은 message의 `from_ref`는 `<앱 id>|<slug>`이고 입력 tag는 `from="app:<slug>"`다. slug를 message에 얼려 이력 재생의 tag가 늘 같은 bytes다(앱 이름이 바뀌어도). 입력 끝의 고정 줄은 앱이 보냈다고 말하고("This was sent by an app …") agent가 보낸 call의 줄은 그대로다(prompt cache). 앱이 보낸 call은 이 개편에서 바뀌지 않았다.
37. 앱이 닿는 곳은 그 앱 workspace에서 call 정책(10a)이 허락하는 workspace의 agent와 session이다. 닿는 범위(10)는 앱에 없다(앱은 agent가 아니다). 명함 검사(11)는 그대로다. workspace를 뺀 call은 그 앱 workspace에 열린다(앱 화면이 여는 session과 같다). 받는 곳의 workspace 이름은 `{home: true}`로 Home을 밝혀 적을 수 있다(전역 agent를 Home에서 부른다. 같은 정책을 받는다). 앱이 불러 새로 열린 session에는 `sessions.opened_by_app`이 달리고, 그 앱은 그 session을 끝낼 수 있다. 그 표시는 앱 wiring이 machine 명령으로만 단다(사람 자격의 `OpenSession`은 표시를 받지 않는다). 앱이 연 session은 부모가 없는 root라 형제도 없다. coding agent 대화(터미널 탭에서 사람이 쓰는 것 포함)도 기록 하나(`ses_`)라 앱은 `useAgentSession({session})`과 `app_calls/send {to: {session}}`로 같은 정책 아래 붙고 보낸다. 그 기록이 TUI로 보이는 탭에 묶여 있으면 메시지는 그 기록의 queue에 서서 기다리고(탭에 "기다리는 메시지 N"), 탭이 GUI로 바뀌면 전달된다(`terminal-agent.md`).
38. 앱이 보내는 `reply`는 none과 result뿐이다(앱에는 대화를 이을 queue가 없다). 앱 call은 선택 `key`로 dedup한다: 같은 앱의 같은 key는 첫 call을 돌려준다(`agent_calls`의 `(from_app, dedup)` unique index, Router의 dedup 경로). SDK가 `send`마다 key를 만든다.
39. 앱에는 보낸 session 같은 입력함이 없어 결과는 call 행에 글로 남는다(`result`, 글 block만, 이미지 등은 담기지 않는다). 받은 session의 turn이 끝나며 돌려주는 결과(26)가 그 글이다. 끝남(결과, 실패, 취소, 답 없는 call의 소비)은 commit 뒤 발행자 `lophn`의 `call.settled`(call, state, fail_reason) event로 그 앱에만 간다(`architecture/event.md`). 보낸 앱의 열린 화면이 듣는다. event는 저장되지 않고, 켤 때 닫힌 call(`lophn_restarted`)의 event는 가지 않으며 놓친 앱은 `app_calls/read`로 읽는다. 늦은 실패·취소를 보낸 쪽 입력으로 돌려주는 길(agent 보낸 쪽)은 앱에 없다.
40. 결과 글은 받은 session의 기록과 같은 수명이다. 받은 session을 지우면 그 session이 받은 앱 call 행이 같이 지워지고, 앱을 지우면 그 앱이 보낸 call 행이 지워진다. 둘 다 router가 object graph에 낸 참조 선언이 지우는 일이다(`architecture/object-graph.md`). agent가 보낸 행은 글이 없어 그대로다.

### 화면

35. 화면의 call 블록은 펼치지 않는다. 머리 줄이 `reply`에 맞는 말(none은 "Messaged", result는 "Delegated to")과 받는 곳이고 오른쪽 끝 [Open conversation]이 받은 session을 연다. 끝나지 않은 call은 사람이 [Cancel]로 취소한다. 실패만 그 자리에 이유 한 줄로 보이고, 결과와 늦게 안 실패는 이어지는 새 메시지다. 다른 컴퓨터로 보낸 call은 받는 곳 뒤에 컴퓨터 이름을 붙이고, 끝나지 않은 동안 배달 상태 한 줄(닿지 않음, 그 컴퓨터의 대기 목록에서 기다림, 그 컴퓨터에서 도는 중, 닿았는지 모름)을 보이며, [Open conversation]은 그 컴퓨터에서 받은 session을 알 때만 서서 그 컴퓨터의 session을 연다(`architecture/machine-a2a.md`).

## 경계와 계약

- boundary-catalog: `router`(사람 메시지, agent의 말, program의 반응을 받는 session에 넣는 단 하나의 입구).
- route(resource `a2a`, actor agent): command `a2a/spawn`(`SpawnSession`: `agent`, `workspace?`, `body`, `relation?`, `worktree?`, `wait?`, `dedup`. 결과 `{session, call}`), `a2a/message`(`MessageSession`: `session`, `body`, `dedup`. 결과 `{call, state, fail_reason}`), `a2a/session_end`(`EndSession`. 결과 `{ended}`), `a2a/ask_answer`(`AnswerChildAsk`: `call`, `body`, 선택 `decision`. 결과 `{delivered, closed}`), read `a2a/session_list`(`ListReachableSessions`), 다른 컴퓨터에 여는 `a2a/spawn_remote`(`architecture/machine-a2a.md`). 오류 코드는 공통 일곱 중 `invalid_input`, `forbidden`, `not_found`, `conflict`, `unavailable`, `unauthorized`다. 답 방식이나 `fallback` 칸은 없다.
- route(resource `calls`): command `calls/cancel`(사람), read `calls/read`(사람, machine, 그리고 자기가 보낸 call만 읽는 agent). machine 명령으로 `calls/recover`(켤 때 정산, core 자격만), `calls/auto-reply`(turn 끝 결과 돌려주기), `calls/ask-open`, `calls/ask-withdraw`(팀의 ask call), `calls/workflow-adopt`(workflow가 맡긴 task를 session이 아직 하는데 열린 call 행이 없을 때 행을 다시 만든다). agent의 command로 `a2a/result`(`lophn result`). 앱·workflow·program이 보내는 call은 같은 Router 길이고 agent에게는 열려 있지 않다.
- CLI·tool: `lophn spawn`, `lophn message`(둘 다 `--image <path>`, `spawn`은 `--on <컴퓨터>`·`--as`·`--worktree`·`--wait [--timeout]`), `lophn session list|end`, `lophn ask answer`, `lophn agent list`, `lophn agent card`. `spawn`, `session list`, `agent list`, `agent card`는 `--on <컴퓨터>`로 사람의 다른 컴퓨터에 닿는다. 같은 일을 하는 lophn tool이 있다. 옛 `call send|reply|cancel`, `team spawn|read|end`는 없다.
- 저장: ledger 표 `agent_calls`(위 "모델". 기다리는 call의 `wait`·`wait_result`는 schema step `router.agent-calls.wait`)와 `sessions.spawned_by`, `sessions.runs_on`(다른 컴퓨터에서 도는 팀원의 자리), `sessions.called_from_kind`·`called_from_id`. 설정 `lophn-agent.team`(`{max_members, max_depth}`). 옛 `lophn-agent.call_policy` 설정은 data step `settings.call-policy-drop`이 지운다. schema step `router.no-conversation`이 `reply: conversation`을 `none`으로 옮기고 열려 있던 agent 보낸 conversation call을 `closed`로 닫는다.
- 앱이 보낸 call route(core 안 machine): `calls/app-send`(`SendAppCall`), `calls/app-cancel`(`CancelAppCall`). 앱 화면이 부르는 route(resource `app_calls`, actor user. shell main이 앱을 정해 싣는다): `send`(`to`, `reply`, `text`, 선택 `key`), `read`(이 앱이 보낸 것만), `cancel`, `list`(보이는 session이 받았거나 보낸 call 최대 50), 그리고 `app_agents/list`(앱 workspace에서 부를 수 있는 agent 명함. reader의 `agents/cards`를 쓴다). 앱 process에는 broker 길이 없다.
- 기다림 route(resource `waits`): command `waits/create`(`wait.create`, actor agent: `spec`(`timer` | `event` `{source, event, machine?}` | `job` `{job}` | `terminal` `{tab, match?}`), `after_ms?`, `note?`. 결과 `{wait}`), `waits/cancel`(agent는 자기 것, 사람은 아무것이나), machine 명령 `waits/deliver`(끝내고 깨우기), read `waits/list`. CLI·tool `lophn wake --in`, `lophn monitor --event|--job|--terminal [--on] [--match] [--for]`, `lophn monitor list|cancel`. 저장: ledger 표 `session_waits`(걸린 동안 `active`, 끝나면 바뀌지 않는다). change 이름 `session_waits`.
- 입력 봉투(`RoutedInput`): 종류(message, call, reply, reaction, notice), from, call, reply_to, body, refs, delivery, `reply`, 결과(outcome), event, notice, workflow(instance와 task 키), unattended.
- 내부 topic: `router.team-spawned`(spawn commit 뒤 탭 열기), `router.ask-answered`, `router.ask-ended`, `router.app-call-settled`(앱이 보낸 call이 끝남), `router.agent-call-settled`(agent가 보낸 열린 call이 끝남. workflow `agent()`의 정산 대기를 깨운다).
- 고정 글: 늦은 실패 알림(이유마다 하나. `closed`는 "that session is not alive. Spawn a new one."), 취소 알림(글 없음, 알림 종류가 말한다), spawn 첫 입력 앞의 글, 결과를 돌려주는 입력 끝의 줄, `team_changed`.

## 결정

- **기다림은 자기 session만 깨운다(사람, 2026-11-29).** 바깥 일을 기다리는 길이 없어 agent가 확인하라고 다른 session에 말을 되풀이해 보냈다(Home이 vmi의 자식에게 job 첫 run 뒤 확인을 세 번 보냈다). Claude Code의 ScheduleWakeup·Monitor와 같은 모양이고 job과 달리 새 session을 열지 않아 승인을 받지 않는다. 명령 실행을 지켜보는 것은 core가 명령을 돌리지 않고 터미널 탭을 지켜보는 것으로 했다: harness agent의 명령이 자기 sandbox 밖에서 도는 권한 길을 하나 더 만들지 않는다(agent).

- **통신은 spawn, message 둘이고 결과는 저절로 돌아온다(사람, 2026-11-28·29).** 사람이 agent를 쓰는 모습과 같다(Claude Code의 Agent tool과 SendMessage). 옛 구조는 "새 session을 열지, 열린 session에 보낼지, 답할지, 대화를 이을지"를 보내는 agent가 골랐고 선택이 틀리면 session이 늘고 보고가 길을 잃었다. 동사가 뜻을 정하면 고르는 것이 부모의 판단(다시 쓸지 새로 열지) 하나로 줄어든다. 결과를 저절로 돌리는 것(2026-11-29, 추천대로)은 부모가 준 일의 끝이 자식의 turn 끝이라는 뜻이 이미 분명하기 때문이다. 그 밖의 message(형제끼리, 진행 보고)에는 저절로 가는 답이 없고 답하려면 message를 보낸다. 버린 안: 답 방식 칸(`none | result | conversation`)을 agent가 고르기, `call reply`, `fallback`("있으면 보내고 없으면 연다"는 Orleans식으로 token을 새게 한다).
- **`resume`은 보관된 session을 그 자리에서 다시 연다.** 죽은 session에 message하면 `conflict`이고 글이 "resume it if it is your child, or spawn a new one"이다. 되살리기는 비용이 들어 부모가 고르게 둔다(사람, 2026-11-28). 되살리는 것은 자기가 연 자식뿐이다(사람, 2026-11-29): agent가 사람이 보관한 대화를 되살리지 못하게 한다. GUI 탭 팀원은 터미널이 끝나도 입력이 오면 core가 탭을 다시 열어 주므로 보관됐을 때만 죽은 것이다(agent). 그래서 resume에 CLI resume 길을 따로 두지 않았다.
- **닿는 범위는 spawn tree의 부모, 자식, 형제다.** 사촌은 안 된다. root의 예외를 없애고 사람(또는 workflow instance)을 보이지 않는 부모로 둔다(사람, 2026-11-28·29). 이유: 관계가 곧 시야라 `session list`에 보이는 것은 모두 부를 수 있고, 같은 일을 맡은 session 사이를 길 잃지 않게 이어 준다. 버린 안: 쌍 규칙(agent 쌍, workspace 쌍)으로 닿는 곳을 고르기(경우가 너무 많았다), root는 제한 없음(이름으로 연 session이 팀 밖에 서서 서로 닿지 못했다).
- **call 정책(`lophn-agent.call_policy`)과 `private` workspace를 없앴다.** agent·앱·job·event·mail·목록 모두에서 workspace 쌍 규칙과 private 차단을 두지 않는다. `/update` handoff는 Home session의 spawn이다(사람, `access-simplify`). 이유: 한 사람의 workspace 사이에 중복 정책 층을 두는 것보다 관계와 배포·허락으로 단순하게 다룬다.
- **`reply`는 내부 칸으로 남는다.** 앱, workflow, program이 스스로 고르는 칸이고 agent는 고르지 않는다(Router가 관계로 정한다). 이유: 앱의 `none | result`와 workflow `agent()`의 열린 call 수가 이 칸에 기댄다. 앱이 보낸 call은 이번에 바꾸지 않는다(a2a가 아니다, 사람, 2026-11-29). conversation은 지웠다. CHECK 목록에는 값이 남는다: 표를 다시 짜는 값이 크고 읽는 곳이 없으며 schema step이 행의 값을 옮긴다.
- **call 하나의 모양.** handoff, escalate, program 알림, 앱의 일 맡기기를 따로 만들면 실패 처리와 화면이 여러 벌이 된다. 다른 것은 받는 곳과 `reply`뿐이다. 선례: A2A의 id 없음/taskId, Erlang의 cast/call.
- **스크립트가 기다리는 `spawn --wait`를 둔다(사람, 2026-12-08, coordinator roadmap).** workflow 엔진을 버리고 agent가 조율하게 하면서, 번역 batch 수백 개 같은 결정적 반복은 coordinator가 돌리는 스크립트가 맡는다. 스크립트에는 입력함이 없어 결과를 행에서 읽는다(앱·workflow call과 같은 자리). agent의 turn이 자식을 기다리지 않는다는 아래 결정은 그대로다: 막히는 것은 스크립트의 한 명령이다. 자식을 끝내는 일을 core가 아니라 명령에 둔 것(agent)은 turn 끝의 결과 돌려주기 tx 안에서 받은 session을 보관하면 보관이 그 session의 call을 닫는 길과 얽히기 때문이다. 대가는 죽은 명령이 남긴 자식이고 같은 key의 재실행이나 `session end`로 거둔다. `wait_result` 칸을 따로 둔 것(agent)은 `result`의 CHECK가 앱·workflow 행만 받아 표를 다시 짜야 해서다. workflow 칸을 지울 때 합친다.
- **동기 호출과 subagent는 버렸다.** turn이 분 단위라 보낸 turn이 결과를 기다리면 맞지 않는다(Erlang call 5초). 결과는 Akka ask의 pipeToSelf처럼 보낸 session의 새 입력으로 온다. A2A의 polling, SSE, webhook도 쓰지 않는다.
- **dead letter를 버렸다.** 조용히 버리면 보낸 agent는 일이 진행 중인 줄 안다. Erlang monitor의 DOWN처럼 이유를 돌려준다.
- **상태는 accepted, done, failed, cancelled 넷이다. `sent`와 `declined`가 없다.** Router가 행 만들기와 입력 넣기를 한 번에 해서 sent로 머무는 때가 없다. declined와 done을 나눠도 program이 다르게 하는 일이 없고 "맡지 않겠다"는 글은 보낸 agent가 읽을 의미다. 그래서 맡지 않을 때도 마지막 글로 이유를 말한다.
- **주소는 session ID다.** 사람이 읽는 label은 표시용이다. 보이는 이름은 겹칠 수 있어 주소가 아니다(agent의 주소는 handle이다). 열린 session 목록은 prompt가 아니라 tool result(`session list`)로만 주어 prompt cache를 깨지 않는다. workspace prompt의 "Agents you can call"은 session ID 없이 agent의 handle(이름이 다르면 함께)만 싣는다(그 workspace에서 보이는 agent: 전역과 그 workspace의 범위 agent, 그 workspace의 lophn).
- **말을 판정하지 않는다.** 예전에는 call tool이 turn 안에서 묻고 Router가 tx 안에서 한 번 더 판정했다. 부르는 것을 막아도 받은 agent의 배포와 권한이 이미 일을 거르고, 사람이 workflow에서 "call 금지 같은 딱딱한 규칙을 두지 않는다"고 정했다(`project-docs/products/roadmap/approval.md`). 0.6.0에서 판정을 없앴다.
- **도는 turn에 끼우지 않는다.** 조사한 harness 대부분은 도는 turn을 끊지 않고 다음 model 요청 앞에 붙인다. lophn은 사람의 "그만"만 급하다고 보고 사람 메시지에만 steer를 열었다. 다른 agent의 입력까지 끼우면 입력 하나가 turn 하나라는 셈이 흐려진다.
- **넘길 것은 값(content block)으로 싣고 읽기 grant를 만들지 않는다.** 값으로 실으면 부른 쪽이 봉투에 실은 것이 곧 불린 agent에게 여는 시야다. block 꼴을 MCP ContentBlock에서 빌린 것은 ACP와 MCP tool 결과가 같은 꼴이라 harness 쪽과 그대로 이어지기 때문이다.
- **원문 넘기기와 fuzzy 매칭을 버렸다.** OpenAI handoff의 history 전달은 맥락 비용과 오염이 크고, CrewAI식 비슷한 이름 짐작은 엉뚱한 agent에게 일을 맡긴다.
- **결과 돌려주기는 core wiring이 turn 끝을 보고 한다(agent).** 멈춘 turn에 결과가 나가지 않고 본문 blob은 tx 밖에서 만든다. 예전에는 lophn runtime만 답 명령을 직접 불렀지만(한 turn에 답 말고도 할 말이 많다는 이유) 지금은 모든 runtime이 turn 끝의 마지막 글을 결과로 삼고, 받은 입력 끝의 고정 줄이 그렇게 알린다.
- **바로 난 실패는 tool 결과에만 두고, 늦은 실패만 입력으로 돌린다(agent).** tool 계약("If it fails, the result says why")을 바꾸지 않으려는 것이다. 같은 실패를 둘로 받으면 agent가 두 번 반응한다. 버린 안: 입력 통지만 두기. 보낸 쪽마다 다른 꼴을 통일하는 것은 보낸 쪽이 늘 때로 미뤘다.
- **custom이 받은 call의 경계는 tag 이름과 메시지마다 붙는 고정 글이 알린다(agent).** 인터넷에서 온 것만 `<lophn-untrusted>` 한 줄로 알린다.
- **이력도 입력과 같은 함수로 싼다.** 처음에는 받은 turn의 입력만 싸고 이력은 원문이었다. 그러면 다른 agent(AI가 만든 글)의 지시가 다음 turn부터 사람의 글과 구별되지 않아 사람의 요청처럼 따라질 수 있다. 막는 것이 "AI가 만든 글"이라 남기는 쪽이다. `reply` 같은 속성을 이력에 두려고 받은 메시지 봉투에 저장하는 쪽을 골랐다. 자기 답을 call로 싸던 오류는 assistant role로 바로잡았다.
- **archived 앱으로 가는 agent의 말은 `not_found`다(사람, 2026-11-07).** archived 앱은 agent에게 없는 앱이다. 사람과 program은 `conflict`로 닫힘을 안다.
- **불려서 열린 home session은 부른 workspace를 남기고 실어 보낸 것만 본다(사람, 2026-11-04, 추천대로).** 이미 열린 home session에 닿은 말과 사람이 연 home session은 좁히지 않는다.
- **model이 이미지를 못 받아도 거절하지 않고 명함이 알린다(agent).** 차이는 system prompt에 싣지 않고(cache) 명함과 한 줄 목적으로만 알린다.
- **팀은 spawn tree이고 규칙은 연 관계 하나다(사람, 2026-11-08).** 일손을 늘리고 줄이는 것과 누가 누구에게 말할지를 연 관계 하나로 정한다. layout group을 팀으로 쓰면 사람이 탭을 옮길 때 팀이 바뀐다. 연락처를 prompt에 싣지 않는 것은 팀원이 늘고 줄 때마다 prompt cache가 깨지지 않게 하려는 것이다.
- **agent는 탭의 자리가 아니라 뜻을 말한다(사람, 2026-11-09).** agent는 `--as peer|stage`로 연 탭이 자기에게 무엇인지만 말하고, 자리는 renderer의 한 정책이 정한다. core는 자리를 고르지 않고 relation을 그대로 전한다.
- **팀 상한은 root session 아래 열린 자손 수로 센다(사람이 확인).** core는 desk를 모른다. 기본은 처음 `max_depth: 3`, `max_members: 16`이었다가 `max_depth: 2`, `max_members: 8`로 줄였다.
- **`team_changed`는 turn 준비 때 비교해 붙이고 입력함에 넣지 않는다(사람이 확인).** 쉬던 session을 깨우지 않는다.
- **`tabs_changed`도 같은 길이다(사람이 정함).** turn 준비 때 그 session이 든 탭(`tab list`의 자기 탭, `tab_id kind [handed]` 줄)을 앞 turn에 본 것과 비교해 더해지고 빠진 탭을 고정 글로 알린다. 제목·주소는 page가 정한 글이라 싣지 않고 `tab list`로 읽게 한다. 사람이 탭을 넘기거나 되찾아도 쉬던 session을 깨우지 않는다. turn 도중 그 agent의 터미널이 링크($BROWSER)를 그 agent의 browser 탭으로 열면 그 터미널의 다음 `terminal` 결과가 `opened_tabs`로 알린다.
- **host queue로 탭을 여는 요청은 harness queue를 일반화하지 않고 같은 꼴로 따로 둔다(사람이 확인).** harness queue는 session마다 turn 입력을 담아 요청 종류를 실을 자리가 없다.
- **팀 자식의 물음은 부모에게 가는 ask다(사람, 2026-11-08: "coordinator든 leader든 걔가 먼저 답하고 걔 판단으로 안 되겠음 걔가 사용자한테 올리고").** 자식의 물음이 모두 사람에게 오면 coordinator가 할 일을 사람이 한다. 올리는 장치를 따로 두지 않는다(agent): 부모가 자기 `ask`를 쓰면 같은 규칙이 사슬을 만들어 root에서 사람에게 닿는다. 부모의 답은 통신 동사가 아니라 `lophn ask answer`다(`call reply`를 지우며 옮겼다. 승인 결정은 글이 아니라 구조 칸 `decision`). call과 request의 짝은 main thread 메모리에 두고 행에는 `ask` 표시만 둔다(agent). skip session의 shell ask는 부모에게 가지 않는다(agent). 팀 자식의 물음 event는 그대로 내고 표시로 거른다(agent).
- **팀 지시문은 system prompt에 넣지 않는다(agent).** prompt cache가 깨지지 않게 첫 입력 본문 앞에 붙인다.
- **앱도 call의 보낸 쪽이다. 단 화면만 보낸다(app-sdk, 2026-11-10).** 앱을 agent와 같은 보낸 쪽으로 두면 시야·명함·실패·취소가 한 벌이다. 앱 process가 call을 보내고 답을 handler로 받는 길은 만들지 않았다(roadmap의 하지 않는 것): AI가 만든 앱 process가 상한 없이 unattended turn을 열 수 있다. 그래서 모든 앱 call은 attended이고 `unattended` 갈래가 앱에 없다. 버린 안: 앱 전용 입구(실패 처리와 화면이 둘). 앱의 답을 message로 두는 안은 앱에 session이 없어 버리고 call 행의 글(`result`)로 두었다: 가장 단순하고 읽는 길이 `app_calls/read` 하나다. 글이 아닌 block은 담지 않는다(알려진 한계). event는 `call.settled`만 내고 본문을 싣지 않는다(저장하지 않는 event에 본문을 두지 않으려고, 본문은 읽는다). 앱의 slug는 message에 얼린다(tag bytes 고정).
- **GUI 탭 팀원의 결과 못 낸 call은 받은 session을 끝내지 않고 그 call만 닫는다(agent, 2026-11-21).** 팀원은 사람이 쓰는 탭이라 session을 끝낼 수 없고, 닫지 않으면 보낸 쪽이 영영 기다린다. 이유는 `receiver_ended` 하나다(이유를 나누려면 `agent_calls`를 다시 짜야 한다).

## 열린 것

- 보낸 쪽마다 배달 실패의 꼴이 다르다(사람은 오류 코드, program은 `state: failed`, agent는 tool 오류 + 늦은 실패의 입력). 보낸 쪽이 늘 때 통일한다.
- 진짜 Electron 창에서 agent의 탭 열기와 `spawn` 탭은 사람이 아직 보지 않았다(TUI hold의 두 틈은 coding-agent 이슈).
