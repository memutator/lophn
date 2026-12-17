# coordinator

workflow는 agent 하나(coordinator)가 조율하는 일이다. 정의는 지침(`workflow.md`)과 coordinator handle, 입력 폼, 고정 참여 agent를 선언하는 `workflow.yaml`이다. run은 그 agent의 보통 session 하나이고, 일을 나누고 실패를 판단하는 것은 그 session이 팀 기능(`architecture/agent-call.md`)으로 한다. lophn은 정의를 목록으로 보이고, run을 시작하며, 시작 입력과 runtime 선택을 기록한다. 진행 화면은 실제 session의 상태와 답변을 보여 준다.

lophn이 step을 돌리던 workflow 엔진은 지웠다(2026-12-08). 지운 순서와 남은 것은 `products/roadmap/coordinator.md`.

## 문제

지운 workflow 엔진은 step, task, 넘기기, 재시도, stall, session 열기 방식을 program으로 알았다. 아는 것 하나가 어긋나면 run이 막히고, 막힌 것을 보고 판단할 주체가 없어 같은 실패를 되풀이한다(2026-12-07 번역 run: 권한 거절, 빈 실행 460번, 탭 수백 개, read 한도).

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

- **정의.** project의 workflows 폴더 아래 폴더 하나다. `<name>`은 slug이고 `<project 이름>/<name>`은 보이는 글일 뿐이다. `workflow.yaml`에서 `coordinator`, `agents`, `inputs`를 읽고 나머지 칸은 건드리지 않는다. 시작할 수 없는 정의는 목록에 `problem`으로 보인다: 선언이 없다, YAML이 깨졌다, 선언이나 `inputs`가 틀렸다, `coordinator`가 없다(`no_coordinator`), `workflow.md`가 없다(`no_playbook`).
- **정의의 id.** ledger 표 `workflow_definitions`가 `(project, name)`마다 id(`wfl_`) 하나를 쥔다. lophn이 그 폴더를 처음 볼 때 만들고 바뀌지 않는다. `workflow.yaml`에는 쓰지 않는다: 폴더는 agent와 사람이 file로 만들고 복사하고 다시 쓰므로 file 안의 id는 따라가지 못한다. 복사한 폴더는 새 정의다.
- **이름 바꾸기, 지우기.** 이름 바꾸기는 폴더를 옮기고 id 행의 이름을 고친다. 가리키는 쪽(run 행, desk)은 id를 쓰므로 따라갈 것이 없다. 지우기는 object graph로 id 행을 지운 뒤 폴더를 지운다(`architecture/object-graph.md`). run 행과 그 session은 남는다.
- **내보내기, 들여오기.** 정의 폴더의 file을 묶어 다른 computer로 옮긴다(사람만). id는 싣지 않고 받는 쪽이 새로 준다.
- **옛 정의.** 엔진을 위해 쓴 폴더(`steps`, `participants`, flow code)는 자동으로 옮기지 않는다. `coordinator`가 없으므로 `no_coordinator`로 보이고, 사람이 project의 lophn에게 지침으로 다시 쓰게 한다(내장 skill `write-workflow`, platform 메모 `workflow-engine-removed`).
- **첫 메시지.** 고정 한 문단(너는 이 workflow의 coordinator다, 지침대로 하고 `lophn spawn`으로 맡기고, 계속 실패하면 되풀이하지 말고 멈춰 말하라), 지침 본문, 입력 값(JSON), 정의 폴더의 경로, 사람이 덧붙인 말이다. 사람 메시지로 들어가 turn이 attended다.
- **run.** `coordinator_runs` 한 행: root session, project, 정의 id와 그때의 이름, 입력 값, coordinator handle, 시작 메모, 참여 agent의 runtime 선택과 위임 여부, 시작 시각. 한 번 적으면 바뀌지 않는다.
- **화면.** Workflows 탭(정의 페이지)은 현재 desk에 일반 탭으로 열려 입력 폼과 run 목록을 보인다. run을 시작하면 run마다 별도 workflow desk(key `<정의 id>:<run session id>`, `desk.workflow = <정의 id>`)가 생긴다. lophn coordinator는 Agent 탭에 열리고, coding coordinator는 첫 입력을 받을 때 foreground Coding GUI 탭에 열린다. 두 탭과 그 run의 자식 탭 모두 해당 run의 workflow desk에 놓인다. Coding GUI 탭은 turn이 쉬어도 열린 채라 사람이 대화를 이어 간다. 최근 run을 펼쳐 시작 옵션, coordinator와 자식의 작업 제목, 실제 runtime, 마지막 답변의 redaction된 앞 160자를 보인다. 진행 단계는 coordinator가 업데이트 첫 줄에 적고, 막혔으면 사유와 다음 행동을 알린다. 목록은 lophn session store와 coding session 상태를 읽고, 자식은 `spawned_by`를 따라 찾는다. 대기 중인 coordinator의 자식이 작업 중이면 run도 작업 중으로 보인다. turn이 끝났다는 사실만으로 성공을 판정하지 않는다. 사람이 run 목록에서 coordinator나 자식의 대화를 열면 그 run의 workflow desk에 놓인다(닫혀 있던 desk는 다시 만든다). 같은 기계의 다른 workspace에서 도는 자식도 실행 workspace를 유지한 채 이 desk에서 본다. 끝난 run의 workflow desk는 desk selector에서 이름을 바꾸거나 닫아 삭제할 수 있다.
- **Coordinator 선택.** 사람이 시작 폼에서 project가 부를 수 있는 agent를 고르면 그 handle을 `workflow.yaml`의 `coordinator`에 저장한다. 다음 run은 새 handle을 쓰고 이미 시작한 run은 원래 session에서 이어진다. 다른 컴퓨터의 화면에서는 받는 컴퓨터의 터미널 입력 허락을 확인한다.
- **참여 agent의 runtime 선택.** `workflow.yaml`의 `agents`에 playbook이 직접 부르는 handle을 적는다. Start 폼은 이 목록과 현재 보이는 `type: agent` 입력에서 선택한 agent 중 runtime 설정이 여럿인 agent마다 선택을 받는다. 기본값은 agent에 설정된 runtime이다. 위임을 고르면 null을 보낸다. 선택지가 여럿인데 값이 빠지면 session을 열기 전에 거절한다. 사람이 직접 고르면 core는 시작할 때 참여 agent와 선택이 유효한지 확인해 agent id와 runtime key를 run에 적는다. workflow 팀이 같은 project에서 `lophn spawn`으로 새 session을 열 때 저장된 key가 우선한다. 저장된 key가 없으면 `agent card`의 선택지에서 `spawn --harness-choice`로 고를 수 있고, 이 옵션도 비워 두면 agent의 기본 설정을 쓴다. 적용할 runtime key가 preset에서 지워졌으면 spawn을 거절한다.
- **결정적 반복.** 정의 폴더에 스크립트를 두고 coordinator가 돌린다. 스크립트는 `lophn spawn --wait`로 agent를 부른다(`architecture/agent-call.md` 29b). coordinator가 harness agent일 때만 스크립트에 agent 자격이 있다.

## 지키는 것

1. coordinator module은 run이 어떻게 진행되는지 모른다. 팀이 새 session을 열 때는 Router가 시작할 때 기록한 runtime 선택을 적용한다.
2. 시작이 거절되면 session이 열리지 않는다: coordinator가 없는 정의, 지침이 없는 정의, 틀린 입력, 없는 agent는 session을 열기 전에 막는다. 잘못 열린 run은 사람의 대화와 token을 쓴다.
3. run 행은 메시지보다 먼저 적는다. 메시지가 turn을 열 때 화면이 그 session을 이미 run으로 읽는다. 메시지 넣기가 실패하면 빈 session과 run 행이 남고 오류가 돌아간다(사람이 그 대화에 직접 말하면 된다).
4. run을 시작하는 길은 `coordinator_runs/start` 하나다. CLI 명령도 job action도 없다. 길이 여럿이면 길마다 시작 검사가 갈린다.
5. Coordinator 선택은 `workflow.yaml`의 `coordinator`만 고친다. 나머지 정의는 file로 편집한다.
6. session을 지우거나 보관해도 run 행은 남는다. 목록은 지워지거나 보관된 session을 끝난 것으로 보인다.

## 경계와 계약

- boundary-catalog: `coordinator`(run), `workflows`(정의).
- route(resource `coordinator_runs`): memory `start`(`StartCoordinatorRun`, user: `workflow`(`<project>/<name>`), `inputs?`, `agent_runtimes?`(handle → runtime key 또는 명시적 위임인 null), `text`. 결과 `{run}`. 정의가 없으면 `not_found`, coordinator 정의가 아니거나 지침이 없으면 `conflict`, 입력이 틀리면 `invalid_input`), command `record`(`RecordCoordinatorRun`, machine), read `list`(`ListCoordinatorRuns`, user: `project`, `workflow_id?`, `session?`. 최근 200개).
- `ListCoordinatorRuns`는 foreground coding session의 harness와 열림 상태를 `coding_tab`에 싣는다. session을 지정하면 그 run만 읽고 종료된 자식을 포함한 `activity`도 싣는다.
- route(resource `workflows`, 모두 memory): `list`(`ListWorkflows`, user·agent. 항목은 `id?`, `key`, `project`, `name`, `coordinator`, `startable`, `problem`, `inputs?`, `folder?`, `doc?`), `set_coordinator`(`SetWorkflowCoordinator`, user만. project id와 workflow id, coordinator handle을 받고 저장한 handle을 돌려준다), `rename`(`RenameWorkflow`), `delete`(`DeleteWorkflow`, 영향 확인과 follow-up은 object graph의 지우기와 같다), `export`·`import`(`ExportWorkflow`·`ImportWorkflow`, user만).
- 저장: ledger 표 `coordinator_runs`(schema step `coordinator.runs`, 참여 runtime 선택은 `coordinator.agent-runtimes`, 시작 당시 옵션은 `coordinator.start-options`), `workflow_definitions`. change 이름 `coordinator_runs`. 정의는 data root의 project 폴더 아래 file이다.
- 엔진을 걷은 migration: schema step `workflows.drop-engine`(instance, task, 줄, checkpoint 표. code snapshot의 blob 참조 행은 남는다), `jobs.drop-workflow-start`(`workflow_start` job과 그 run, 그 job만 쓰던 칸), `lophn-agent.sessions.workflow-origin.drop`. data step `workflows.drop-engine-settings`(`approvals.workflow_modes` 설정, 설치된 flow SDK 사본). 정의 폴더는 건드리지 않는다.
- core 안 자격: `machine:coordinator`(user로 session 열기와 메시지 넣기), `machine:coordinator-record`.

## 결정

- **workflow 엔진을 버리고 coordinator agent로 간다(사람, 2026-12-08).** Paseo, Orca, agy swarm이 모두 조율과 실패 판단을 agent에게 맡긴다(`products/roadmap/coordinator.md`의 조사).
- **엔진을 한 번에 지우고, 지난 run 기록(instance, task, 줄)도 지운다(사람, 2026-12-08).** 버린 안: 읽기 전용으로 남기기. 남기면 그 표를 읽는 화면과 route가 엔진의 일부로 계속 남는다. 잃는 것은 지난 run의 step별 기록이고, 그 run이 연 session의 대화는 남는다.
- **옛 정의는 자동으로 옮기지 않는다(사람, 2026-12-08).** step 선언과 flow code를 지침으로 바꾸는 것은 판단이라 program이 하지 못한다. 폴더는 그대로 두고 `no_coordinator`로 보인다.
- **정의의 id는 ledger가 쥐고 `workflow.yaml`에 쓰지 않는다(agent).** file에 적었을 때 복사한 폴더가 원본의 id를 가져갔고, agent가 id 줄 없이 file을 다시 쓰면 id가 조용히 바뀌었다.
- **시작 폼과 전용 run 화면을 둔다(사람, 2026-12-08).** 버린 안: run을 따로 보지 않고 대화만 두기, workflow를 skill로만 두기.
- **run은 session 하나이고 상태를 적지 않는다(agent).** 상태 칸을 두면 그것을 맞추는 정산(끝남, 재시작, 보관)이 다시 엔진이 된다.
- **run 표를 sessions의 칸이 아니라 따로 둔다(agent).** session은 자기가 run인지 모른다. 엔진 때 session에 두던 소속 칸(`workflow_origin`)은 엔진과 같이 지웠다.
- **CLI는 읽기 전용 `lophn workflow list` 하나만 둔다(사람, 2026-12-08).** 정의를 쓴 agent가 폴더가 읽혔는지와 `problem`을 스스로 확인한다. 시작은 사람이 폼으로 하고, 정의는 file로 쓴다.
- **run마다 별도 workflow desk를 둔다(사람, 2026-12-18).** 같은 workflow를 여러 번 돌릴 때 각 run의 coordinator·자식 탭이 자기 desk(`<정의 id>:<run session id>`)에 격리되고, 끝난 run의 desk는 desk selector에서 바로 닫아 지울 수 있다. 정의 페이지(`WorkflowPage`)는 sidebar Workflows 패널에서 현재 desk의 일반 탭으로 열고, `[Start]`로 run을 시작하면 새 run desk가 열려 전환된다. 자식의 `SessionStarted`와 session snapshot에 `workflow_id`와 `workflow_run`을 함께 싣는다. background harness 자식은 run에서만 보인다. 사람이 직접 대화를 열면 탭과 sidebar 줄이 생기고 닫으면 Recent에도 남지 않는다. 다른 project에서 실행된 자식도 run에 속하지만 그 project에 workflow desk를 만들지는 않는다. 해당 workflow가 있고 run desk가 없으면 만든다. 버린 안: 정의당 workflow desk 하나에 모든 run 탭을 섞고 desk selector에서 닫지 못하게 두기.
- **run 화면은 대화를 품지 않고 탭으로 연다(agent).** 대화 view를 다른 page에 끼우는 것은 지금 탭 전용 조립이라 따로 일이다. 줄에서 상태와 자식을 보고 대화는 탭에서 한다.

## 열린 것

- job이 run을 시작하는 길이 없다(`agent_run`으로 같은 지침을 줄 수는 있다).
- 폰에는 시작 폼이 없다. 폰은 정의와 run을 목록으로만 보인다(`coordinator_runs/start`는 기기에 열려 있다).
- 진짜 창에서 시작 폼과 run 목록은 사람이 아직 보지 않았다.
- 엔진의 말이 다른 module에 남아 있다(router의 workflow call, 앱 호출의 `flow` caller, 승인의 `workflow_run`, `flow_sdk` 등). 내는 곳은 없다. 목록은 `products/roadmap/coordinator.md`의 "남은 것".
