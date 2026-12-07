# coordinator

coordinator workflow는 agent 하나가 조율하는 workflow다. 정의는 지침(`workflow.md`), 입력 폼(`workflow.yaml`의 `inputs`), coordinator agent(`coordinator: <handle>`)뿐이다. run은 그 agent의 보통 session 하나이고, 일을 나누고 실패를 판단하는 것은 그 session이 팀 기능(`architecture/agent-call.md`)으로 한다. lophn은 run을 시작하고 "어느 session이 어느 정의의 run인가" 한 줄만 안다.

엔진이 돌리는 workflow(`architecture/workflow.md`)를 대신할 길이다. 옮기는 순서는 `products/roadmap/coordinator.md`.

## 문제

workflow 엔진은 step, task, 넘기기, 재시도, stall, session 열기 방식을 program으로 안다. 아는 것 하나가 어긋나면 run이 막히고, 막힌 것을 보고 판단할 주체가 없어 같은 실패를 되풀이한다(2026-12-07 번역 run: 권한 거절, 빈 실행 460번, 탭 수백 개, read 한도).

## 목표와 비목표

- 목표: 사람이 정의를 고르고 입력을 채우면 coordinator와의 대화가 열리고, 그 뒤는 그 대화에서 진행된다.
- 목표: run을 한곳에서 본다(정의의 run 목록, 줄마다 coordinator의 상태와 그 아래 일하는 자식).
- 비목표: step, task 장부, 넘기기 계획, 재시도, stall 판정, 완료 판정. coordinator가 한다.
- 비목표: run의 상태 칸. run의 상태는 그 session의 상태다.
- 비목표: 공용 board, 형제끼리의 협업 장치. 부모-자식 메시지로 한다.

## 모델

```
 정의 폴더  <data>/projects/<project>/workflows/<name>/
   workflow.yaml   coordinator: <agent handle>, inputs: {...}
   workflow.md     지침(playbook). coordinator가 받는 본문
   그 밖           coordinator가 돌리는 스크립트와 file

 사람: Workflows 탭 ─ 입력 폼 ─ [Start]
   │  coordinator_runs/start {workflow, inputs, text}
   ▼
 coordinator 규칙: 정의 읽기 → 입력 검사 → agent 풀기 → session 열기 → run 행 → 첫 메시지(사람 메시지) → 탭 요청
   ▼
 coordinator session (root, attended) ── lophn spawn | message | session end | spawn --wait ──▶ 자식 session
   사람은 이 대화에서 coordinator와 말한다. coordinator의 ask는 root라 사람에게 온다.
```

- **정의.** `workflow.yaml`에 `coordinator`가 있으면 coordinator workflow다. `steps`, `participants`, flow code는 읽지 않는다. `workflow.md`가 없으면 시작할 수 없다(목록에 problem으로 보인다). 정의의 id는 workflow 정의와 같은 표(`workflow_definitions`)가 준다.
- **첫 메시지.** 고정 한 문단(너는 이 workflow의 coordinator다, 지침대로 하고 `lophn spawn`으로 맡기고, 계속 실패하면 되풀이하지 말고 멈춰 말하라), 지침 본문, 입력 값(JSON), 정의 폴더의 경로, 사람이 덧붙인 말이다. 사람 메시지로 들어가 turn이 attended다.
- **run.** `coordinator_runs` 한 행: root session, project, 정의 id와 그때의 이름, 입력 값, 시작 시각. 한 번 적으면 바뀌지 않는다.
- **화면.** Workflows 탭이 coordinator 정의에는 입력 폼과 run 목록을 보인다. 줄의 상태는 session store에서 읽은 root session의 상태다(도는 중, 사람 차례, 끝남). 줄을 펴면 [Open conversation]과 그 아래 열린 자식 session이 선다. 자식은 `spawned_by`를 따라 찾는다.
- **결정적 반복.** 정의 폴더에 스크립트를 두고 coordinator가 돌린다. 스크립트는 `lophn spawn --wait`로 agent를 부른다(`architecture/agent-call.md` 29b). coordinator가 harness agent일 때만 스크립트에 agent 자격이 있다.

## 지키는 것

1. coordinator module은 run이 어떻게 진행되는지 모른다. 시작한 뒤에는 session에 손대지 않는다. 엔진이 알던 것이 다시 들어오면 그 하나가 어긋날 때 run이 막힌다.
2. 시작이 거절되면 session이 열리지 않는다: coordinator가 없는 정의, 지침이 없는 정의, 틀린 입력, 없는 agent는 session을 열기 전에 막는다. 잘못 열린 run은 사람의 대화와 token을 쓴다.
3. run 행은 메시지보다 먼저 적는다. 메시지가 turn을 열 때 화면이 그 session을 이미 run으로 읽는다. 메시지 넣기가 실패하면 빈 session과 run 행이 남고 오류가 돌아간다(사람이 그 대화에 직접 말하면 된다).
4. 엔진의 시작 길(`workflows/start`, job의 `workflow_start`)은 coordinator 정의를 `conflict`로 거절한다. 두 방식이 같은 정의를 돌리지 않는다.
5. session을 지우거나 보관해도 run 행은 남는다. 목록은 session store가 모르는 session을 끝난 것으로 보인다.

## 경계와 계약

- boundary-catalog: `coordinator`.
- route(resource `coordinator_runs`): memory `start`(`StartCoordinatorRun`, user: `workflow`(`<project>/<name>`), `inputs?`, `text`. 결과 `{run}`. 정의가 없으면 `not_found`, coordinator 정의가 아니거나 지침이 없으면 `conflict`, 입력이 틀리면 `invalid_input`), command `record`(`RecordCoordinatorRun`, machine), read `list`(`ListCoordinatorRuns`, user: `project`, `workflow_id?`. 최근 200개).
- `workflows/list`의 항목은 coordinator 정의에 `kind: "coordinator"`와 `coordinator`(handle)를 싣는다.
- 저장: ledger 표 `coordinator_runs`(schema step `coordinator.runs`). change 이름 `coordinator_runs`.
- core 안 자격: `machine:coordinator`(user로 session 열기와 메시지 넣기), `machine:coordinator-record`.

## 결정

- **workflow 엔진을 버리고 coordinator agent로 간다(사람, 2026-12-08).** Paseo, Orca, agy swarm이 모두 조율과 실패 판단을 agent에게 맡긴다(`products/roadmap/coordinator.md`의 조사).
- **시작 폼과 전용 run 화면을 둔다(사람, 2026-12-08).** 버린 안: run을 따로 보지 않고 대화만 두기, workflow를 skill로만 두기.
- **run은 session 하나이고 상태를 적지 않는다(agent).** 상태 칸을 두면 그것을 맞추는 정산(끝남, 재시작, 보관)이 다시 엔진이 된다.
- **run 표를 sessions의 칸이 아니라 따로 둔다(agent).** `workflow_origin`은 instance와 step에 묶여 있고 엔진과 같이 지울 것이다.
- **run 화면은 대화를 품지 않고 탭으로 연다(agent).** 대화 view를 다른 page에 끼우는 것은 지금 탭 전용 조립이라 따로 일이다. 줄에서 상태와 자식을 보고 대화는 탭에서 한다.

## 열린 것

- 끝난 자식(`spawn --wait`가 끝낸 것 포함)은 run 화면에 보이지 않는다. session store가 열린 session과 창이 본 끝만 갖고, 자식을 부모로 읽는 route가 없다.
- 폰과 원격 화면은 coordinator 정의를 구분하지 않는다. 거기서 시작하면 엔진의 `conflict`가 보인다.
- job이 coordinator run을 시작하는 길이 없다(`agent_run`으로 같은 지침을 줄 수는 있다).
- 진짜 창에서 시작 폼과 run 목록은 사람이 아직 보지 않았다.
