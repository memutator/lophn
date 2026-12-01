# session 활동과 turn 종료: 메인 turn, 살아 있는 작업, 종료 결과, 다음 입력을 core 한 곳에서

상태: 로드맵. 2026-12-01 사람이 쓴 설계안("Session 활동과 turn 종료")을 planner가 리뷰하고 session 기록 하나(계획 `agent-protocol`) 위로 옮겨 정리했다. 구현 계획은 아직 열지 않았다. 사람이 정할 것이 둘 남았다("정할 것").
배경 문서: `project-docs/architecture/{workspace-session,acp,harness-gui,terminal-agent,attention,agent-call}.md`, roadmap `agent-protocol-skills.md`(session 기록 하나, 자리 식별).

## 사람의 말

2026-12-01:

> 내가 다른 곳에서 문제 수정하다가 결국엔 세션 주제로 또 닿게되었거든? … 이거 한 번 리뷰 좀 해줘 너가 세션 작업 하고 있어서 너가 핸드 오프 받는 게 나을 것 같아서

리뷰 뒤 순서(계획 `agent-protocol`을 먼저 land하고 이 roadmap을 쓴다)에 "ㄱㄱ".

## 왜

지금 `running / waiting / idle` 하나가 네 질문을 섞어 답한다: **메인 turn이 도는가, 어떤 작업이 살아 있는가, 마지막 turn이 왜 끝났는가, 다음 turn을 자동으로 열어도 되는가.** 소비처마다 다시 계산해 같은 session의 표시와 동작이 갈라진다.

| 소비 경로 | 지금 보는 근거 | 차이가 드러나는 사례 |
| --- | --- | --- |
| Harness GUI 탭·sidebar | 메인 ACP turn, 승인·질문, 도는 subagent | subagent만 남아도 `running`이다. shell task나 독립 `!` 명령은 목록에 보여도 탭의 상태를 바꾸지 않는다 |
| GUI 팀원 session의 상태 조회 | 메인 ACP turn 단계 | 같은 탭에서 subagent가 돌아도 팀원 조회는 `idle`일 수 있다 |
| 일반 TUI tracker | 메인 turn의 hook, 확인된 child | child가 남으면 `running`이다. 완료 알림은 child가 끝나고 안정된 뒤 |
| Harness GUI의 attention | 메인 ACP `turn_ended` | 탭이 subagent로 `running`이어도 메인 turn 알림이 먼저 나간다 |
| 자리 식별(계획 `agent-protocol`) | `wiring/harness.ts`의 `running: Map<session, turn>` | 같은 "메인 turn" 사실의 또 다른 사본이다 |

실제 사건(2026-12-01 17:42 KST):
- 자식 세 session이 각각 `HTTP 429 / usage_limit_reached`를 받았는데 부모에게 간 세 알림에는 `receiver_ended`만 남았다.
- 첫 알림이 연 turn을 Esc로 끊자 기다리던 두 알림이 57ms, 62ms 뒤 각자 새 turn을 열었다.
- 17:55·17:56 실패는 `HTTP 200`으로 시작해 Lophn SSE parser의 `stream_line_limit`로 잘렸다. 사용량 한도와 로컬 응답 처리는 다음 조치가 다른데, 공통 종료 결과와 알림이 둘을 구분하지 못한다.

다른 제품:
- Orca는 메인 상태와 child 작업을 따로 둔다(child agent면 `working`, shell·monitor만이면 `monitoring`).
- T3 Code는 run 종료와 "완료를 보류하는 작업"을 따로 둔다(subagent는 보류, shell·monitor는 기다리는 대상일 때 보류).
- Paseo는 부모가 자기 turn이 끝나면 `idle`이어도 child 활동을 workspace에 남기고, Stop은 대기 입력을 보관해 다음 사람 입력 전까지 깨우지 않는다.
- 근거 판: [Orca](https://github.com/stablyai/orca/tree/0b23e7a9d6098beb9d9fc11e97a71f3bf1dfe8d2), [T3 Code](https://github.com/pingdotgg/t3code/tree/65cd6446233a8001c8c4f8e06cb4eee987cac0e9), [Paseo session lifecycle](https://github.com/getpaseo/paseo/blob/eedb6ff67599a98c6d1e5669742bc2b72463c6d4/docs/agent-lifecycle.md)

## 모델

**활동은 session 기록(`ses_`) 하나를 열쇠로 core가 접는다.** 계획 `agent-protocol`으로 모든 대화(lophn agent와 coding agent, TUI와 GUI)가 기록 하나와 주인 module(`packages/core/agent-sessions/`)을 갖는다. 활동은 그 기록의 runtime 투영이고, 접는 곳은 그 주인 옆 한 곳이다. tracker(TUI), GUI handle, background run, run-loop는 주인이 아니라 보고하는 출처다. desktop·mobile·원격 화면·앱 SDK·자리 식별이 같은 snapshot과 갱신을 읽는다. workspace 표시는 소속 session의 활동을 합칠 뿐 다시 추론하지 않는다.

| 사실 | 뜻과 소유 |
| --- | --- |
| lifecycle | 기록이 열려 있나. 기록(ledger) 소유. runtime 연결이 끊겨도 열림은 유지할 수 있다 |
| 메인 turn | 현재 turn id와 `starting · running · waiting · stopping`. 비었음을 확인하면 `idle`, 확인 못 하면 `unknown`. 승인·질문은 그 turn이나 child의 id를 같이 가진다. **자리 식별(탭 → 기록 → turn 중인가)도 이 값을 읽는다.** `running: Map<session, turn>` 사본은 없앤다 |
| 살아 있는 작업 | 그 기록에 귀속된 subagent, shell, monitor. id, 종류, 상태, 그리고 근거가 있으면 "메인 turn이 이 결과를 기다린다" |
| 마지막 종료 결과 | 어느 turn이 `completed · failed · interrupted`로 끝났나, 실패면 원인 하나. 못 본 표시(attention)와 같은 값으로 다루지 않는다 |
| 입력 대기열 | 들어온 입력과 순서, Stop 보류, TUI로 보이는 restart harness의 전달 대기. 실행기는 이 값으로 다음 turn을 열지 정한다 |

활동의 단위는 session 기록이다. Lophn이 spawn한 별도 session은 자기 활동을 가진다(부모가 결과를 기다리면 그 의존성만 부모 작업에 보인다). harness가 스스로 띄운 subagent와 그 shell은 adapter가 관측한 소유 관계대로 그 harness session에 귀속한다. 하위 subagent의 shell을 부모와 자식에 두 번 세지 않는다.

### 출처

| 실행 경로 | core에 주는 사실 |
| --- | --- |
| Lophn agent | run-loop가 turn 시작·종료, 승인·질문 대기, tool 시작·종료를 보고한다. provider adapter는 HTTP·응답·stream parser 결과를 run-loop에 주고, run-loop가 최종 종료를 일으킨 호출의 근거를 붙인다 |
| Harness GUI와 background harness | adapter가 확인한 turn, 작업, 승인·질문을 ACP(`turn`, `pending`, `children`, `tasks`, tool 상태)로 보고한다. `!` 명령은 agent turn 없이 돌아도 shell 작업의 시작·끝을 보고한다 |
| Harness TUI | tracker가 hook의 turn·child·tool 신호와 확인된 PTY 수명을 보고한다. 탭 shell이나 그 아래 모든 process를 agent 작업으로 세지 않는다 |

GUI가 붙은 탭은 GUI가, TUI는 tracker가 주 출처다. 같은 native session을 GUI와 TUI가 같이 보면 같은 작업의 종료를 두 번 내지 않는다. 전환 뒤에는 새 snapshot으로 맞추고 이전 handle의 늦은 갱신을 버린다.

### 화면과 완료

| 관측한 상태 | 표시 | 완료와 새 입력 |
| --- | --- | --- |
| 메인 turn 실행 중 | Working | 새 입력은 지금 steer·queue 규칙 |
| 승인·질문이 막음 | Waiting(그 turn·child로 이동) | 다른 turn의 요청과 합치지 않는다 |
| 메인 turn은 끝났고 그 작업의 subagent가 돎 | Subagent 실행 중 | 메인 turn 종료는 기록한다. 그 결과를 기다리는 완료 알림은 child 종료까지 보류 |
| `!` 또는 session이 기다리는 shell이 돎 | 명령 실행 중 | 독립 명령은 자기 종료 결과를 가진다. turn 완료는 그 turn이 기다리는 명령에만 기댄다 |
| dev server·watch처럼 기다리지 않는 작업만 남음 | Monitoring과 작업 목록 | 메인 turn 완료 알림과 새 입력 수락을 허용 |
| 메인 turn 실패와 background work가 같이 있음 | 실패와 남은 작업을 함께 | 실패를 즉시 기록한다. 완료 보류가 실패 알림을 막지 않는다 |
| 근거가 끊김 | 상태 확인 중 | 확인되지 않은 종료로 완료 알림을 만들거나 다음 turn을 자동으로 열지 않는다 |

"이 작업을 기다린다"는 Lophn의 호출 관계 또는 harness가 준 대기·실행 근거로 정한다. 근거가 없으면 보류하지 않고, 목록에는 실제로 관측한 실행을 보인다. harness마다 무엇이 근거인지(예: Claude Stop payload의 `background_tasks`, Codex turn에 붙은 명령)는 적용 1단계의 표로 정한다. 개별 중단 가능 여부는 adapter capability를 따른다. `unseen`과 알림은 attention이 presence·설정과 함께 정한다: 완료가 보류된 turn의 종료 id를 기억하고, 마지막 대상 작업이 끝났을 때 한 번만 완료를 검토한다. 그 사이 후속 turn이 시작되면 대상을 새 turn으로 옮긴다.

### 실패 결과

실패한 turn에는 안전화한 원인 하나를 둔다: 출처(provider, harness, transport, Lophn), 공통 분류, 관측된 원본 code, 표시 메시지. HTTP 상태·리셋 시각은 근거가 있을 때만. code를 못 받으면 비운다. raw payload, stderr 전체, credential은 계약 밖이다.

| 사례 | 결과 |
| --- | --- |
| ChatGPT 사용량 한도 | provider, 사용량 한도, `usage_limit_reached`, HTTP 429 |
| Lophn SSE 줄 제한 | Lophn, 응답 처리, `stream_line_limit`(HTTP 200이었어도 parser 실패) |
| 외부 harness process가 실행 중 종료 | harness, runtime 종료, 받은 code·exit가 있으면 |

Lophn이 관리하는 turn은 ledger 종료 기록에 원인을 같이 확정하고 `TurnEnded`, snapshot, 대화, A2A 실패 결과가 그 기록을 읽는다(자식의 429가 부모에게 `receiver_ended`만으로 가지 않는다). 외부 GUI·TUI에서 사람이 시작한 turn은 ledger turn 행이 없다: 그 실패는 live로 전하고, 마지막 종료 결과 하나는 정할 것 2대로 둔다. `last_turn_failed`와 소비처별 실패 복원은 이 결과로 옮긴다.

### Stop과 대기열

Esc는 그때 진행 중이거나 시작을 승인받은 메인 turn을 대상으로 한다. core는 먼저 그 session의 자동 dispatch를 보류하고, turn id를 지정해 runtime 중단을 요청하며, 확인 전까지 `stopping`을 보인다. Stop과 새 turn 실행 요청은 같은 session 순서로 처리하고, Stop 전에 잡아 둔 dispatch는 입력을 가져갈 때 보류를 다시 확인한다(57ms 사건). 이미 접수된 입력과 자식 알림은 순서대로 보관하고, Stop 뒤 도착한 자동 알림도 session을 깨우지 않는다. 사람이 새 메시지를 보내거나 명시적으로 재개하면 보류를 푼다. 보류된 call의 시간 제한은 정할 것 1대로 둔다. 재시작 뒤 복원하는 입력과 함께 보류도 복원한다. 입력 수락에는 "TUI로 보이는 restart harness면 GUI로 바꿀 때까지 전달하지 않는다"(계획 `agent-protocol`)도 같은 대기열의 조건으로 든다.

## 지키는 것

- `TurnEnded`는 그 turn만 마감한다. 살아 있는 작업은 자기 종료나 권위 있는 전체 snapshot, 그 runtime 종료로 마감한다.
- snapshot에서 사라졌다는 사실은 같은 출처·범위의 완전한 snapshot에서만 종료 판단에 쓴다. 조회 실패·hook 끊김은 확인할 수 없게 된 범위만 `unknown`으로 내린다. 단편 목록은 확인한 항목만 갱신한다.
- turn과 작업은 id와 관측 세대로 묶는다. 중복 event와 종료 뒤 늦은 시작 신호로 끝난 작업을 되살리지 않는다.
- 이력 재생은 snapshot만 채운다. 새 알림, 새 A2A 결과, 새 turn 시작은 live 갱신에서만 난다.
- runtime을 정리하거나 GUI↔TUI로 넘기기 전에 그 process가 쥔 작업과 대기 입력을 확인한다. 상태 확인 실패는 강제 종료의 근거가 아니다.
- 메인 turn 상태는 하나다. 표시, attention, dispatch, 자리 식별이 같은 값을 읽는다.

## 결정 (사람 설계안에서)

- ACP를 작업 보고 경계로 쓴다. `tasks`와 subagent tool 줄이 같은 작업이면 adapter 작업 id로 한 항목에 합친다.
- 활동은 현재 연결에서 확인하고, 확정된 종료 결과는 저장한다. live 작업은 관측 중인 runtime과 운명을 같이한다.
- 화면 상태는 dispatch 입력과 따로 계산한다. dev server를 관측하는 동안에도 다음 prompt를 받을 수 있고, 실패 알림은 background 표시와 함께 남을 수 있다.

## 정할 것 (사람)

1. **Esc 뒤 보류된 call의 시간 제한.** 지금 계약은 "30초 안에 turn이 열리지 않으면 보낸 쪽에 `receiver_ended`"(`agent-call.md` 35)라, Esc 한 번에 부모에게 온 자식 결과들이 30초 뒤 실패로 닫힌다.
   - **(추천)** Stop으로 보류된 동안은 그 시간 제한을 멈추고, 보낸 쪽에는 "보류됨"을 보인다. 사람이 새 메시지를 보내거나 재개하면 이어서 전달한다. 사람이 그 session을 끝내면 그때 닫는다.
   - 보류된 call을 바로 `stopped`(새 실패 이유)로 닫는다. 보낸 쪽은 곧장 알지만 결과를 잃는다.
2. **사람이 탭에서 직접 시작한 turn의 마지막 실패 결과를 남길까.** 이 turn은 ledger turn 행이 없다.
   - **(추천)** session 기록 카드에 "마지막 종료 결과" 하나만 둔다. 빨간 점과 사이드바가 다시 붙은 뒤에도 같은 값을 본다. 대화 이력은 계속 CLI가 소유한다.
   - live로만 전한다. 다시 붙거나 재시작하면 실패 표시가 사라진다.

## 적용 순서

1. **활동부터 하나로.** core에서 ACP·hook·ledger의 활동을 session 기록 하나로 접고, 탭·GUI 팀원 목록·mobile·앱 SDK·자리 식별이 그 결과를 읽게 한다(`running: Map` 사본 제거). harness별 "기다림 근거" 표를 만든다. Claude·Codex의 `!` 시작·종료, 메인 turn 뒤 남는 subagent·shell을 기존 fixture로 확인한 뒤 나머지 내장·plugin harness의 보고 범위를 본다.
2. **실패 계약.** run-loop와 harness 종료를 같은 결과로 확정하고 snapshot·event·채팅·부모 알림이 같이 읽게 한다. `last_turn_failed`를 공통 종료 결과로 옮긴다. ledger 저장 모양이 바뀌면 새 migration step. app·remote·plugin 계약이 바뀌면 같은 변경에서 소비처와 계약 기록.
3. **완료와 Stop.** 메인 turn 종료와 작업 완료의 알림 조건을 잇고, Stop을 다음 입력 claim과 같은 session 순서로 처리한다. 자식 실패 알림 여럿이 연달아 와도 Esc 한 번 뒤 자동 turn이 다시 열리지 않는 경우를 확인한다.
