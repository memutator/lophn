# coordinator: workflow 엔진을 버리고 agent가 조율한다

상태: 1~4단계 끝(2026-12-08). 엔진을 지웠다. 뒤에 할 것은 "남은 것".
배경 문서: `project-docs/architecture/{coordinator,agent-call,approval,harness-gui,workspace-layout}.md`. 엔진을 만든 로드맵(`roadmap/workflow.md`)과 엔진의 설계 문서(`architecture/workflow.md`)는 엔진과 같이 지웠다.

## 사람의 말 (2026-12-08)

- "workflow 개념 다 갖다버리고 진짜 그냥 최대한 간결하게 재설계하고 싶다."
- "lophn이 과도하게 프로그래밍적으로 workflow를 알고 있으니까 자꾸 막힌다."
- "Orca, Paseo처럼 coordinator를 주목해야 한다. agy의 swarm이라든가."
- desk는 layout의 문제라 이 일과 별개다. 건드리지 않는다.

## 문제

(엔진을 지우기 전의 모습이다.) lophn core가 workflow 엔진이다. step, task, 넘기기, 재시도, stall 판정, session 열기 방식, session의 workflow 소속, 참가자별 권한 단계를 core가 알고 저장한다(core `workflows/` 약 22k LOC, 화면 7k, flow SDK와 flow 실행기, ledger 표 넷, router file 23개 중 13개가 workflow를 안다).

엔진이 아는 것이 많을수록 그중 하나가 어긋나면 run 전체가 막힌다. 2026-12-07 번역 run 하나에서 연달아 난 것:

1. background harness의 권한 물음을 엔진 쪽 규칙이 거절해 모든 batch가 8초 만에 끝났다.
2. 엔진은 실패 이유를 보지 않고 남은 batch 460개를 계속 띄웠다.
3. background로 연 step의 session이 탭과 sidebar 줄 수백 개로 떴다.
4. batch마다 쌓인 기록 때문에 내부 read가 응답 한도를 넘어, 93개 뒤의 batch가 전부 시작하자마자 실패했다.

넷 모두 막힌 것을 보고 판단할 주체가 없어서 커졌다. 엔진은 같은 실패를 수백 번 되풀이한다.

## 조사 (2026-12-08)

| | 조율하는 주체 | 앱이 아는 것 | 기다리기 | 실패·stall | 대량 작업 |
|---|---|---|---|---|---|
| **Paseo** | 아무 agent나 자식을 만들면 부모다. 일하는 법은 markdown skill(handoff, committee, advisor) | agent 기록과 부모 표시, 메시지 queue, "끝나면 알릴 곳", 예약. run·step·task·재시도는 없다 | 부모가 turn을 끝내면 앱이 자식의 끝(상태와 마지막 답)을 넣어 준다. 2초 안에 끝난 것은 묶는다 | 앱은 알리기만 하고 부모가 정한다 | 없다(예약과 heartbeat뿐) |
| **Orca** | `orchestration` skill을 읽은 agent. 앱이 돌리던 coordinator loop는 은퇴했다 | task 상태, 의존성, 시도(dispatch), 메일함, worker 생사를 DB 표 40여 개에 둔다 | turn을 끝내면 메일(`worker_done`, 질문, escalation)로 깨운다. polling을 금한다 | 보고 없이 죽으면 알린다. 10~15분 조용하면 알린다(죽이지 않는다). 재시도는 agent, 앱은 연속 3번 시작 실패만 끊는다 | 한 번에 4개쯤. 수백 개는 대상이 아니다 |
| **agy swarm** | `/swarm`을 건 대화가 coordinator. 일을 직접 하지 않고 brief, 판정, 합치기만 한다 | member 표, append-only board, worker별 worktree. task 목록과 완료 상태는 없다(`[done]` 글이 약속이다) | `swarm_wait`로 글이 올 때까지 token 없이 잔다 | runtime이 아니라 `monitor` worker(agent)가 3분마다 보고 `[stall]`을 올린다 | `add{n}`·`add{tasks}`로 묶어 띄운다. 작은 것은 2~5 묶음으로 나누라고 한다 |

읽은 것:

- 셋 다 조율을 agent에게 맡긴다. Paseo와 Orca는 프로그램이 돌리던 loop를 실제로 버렸다(Paseo 0.4.0은 옮기지 않고 지웠다).
- 앱이 task 장부를 쥐면 다시 무거워진다. Orca는 coordinator로 갔지만 장부를 남겨 표 40여 개와 수백 file을 유지한다. Paseo는 장부가 없어 얇다.
- 기다리기는 셋 다 push다. 부모는 turn을 끝내고 앱이 깨운다.
- 실패의 판단은 agent가 한다. 앱은 사실(끝남, 죽음, 조용함)만 알린다.

## 모델

**lophn은 workflow를 모른다. agent 하나가 조율하고, lophn은 팀 기능만 준다.**

- **정의**: 폴더 하나에 playbook(`workflow.md`, coordinator가 읽는 지침)과 입력 폼(`workflow.yaml`의 `inputs`), coordinator로 쓸 agent. step, participants, flow code 선언은 없다.
- **run**: 정의와 입력으로 연 root session 하나와 그 아래 팀 tree(`spawned_by`). run의 상태는 root session의 상태다. 따로 instance·task·줄 표를 두지 않는다.
- **조율**: coordinator가 playbook대로 `lophn spawn`, `message`, `session end`를 쓴다. 자식의 끝은 지금처럼 부모의 새 입력으로 온다.
- **사람**: coordinator의 대화에 그냥 말한다. coordinator의 `ask`는 지금처럼 root라서 사람에게 온다. "사람 step"이라는 장치는 필요 없다.
- **결정적 반복**: 엔진이 아니라 coordinator가 쥔 도구다. 정의 폴더에 스크립트를 두고 coordinator가 돌린다. 스크립트는 `lophn spawn --wait`(아래)로 agent를 부른다. 막히면 스크립트가 멈추고 coordinator가 본다.
- **화면**: run 화면은 root 대화와 자식 목록(상태, 마지막 답)이다. desk는 그대로 layout이고 run의 root session에 묶인다.

### lophn이 아는 것과 모르는 것

| 안다 (지금도 있다) | 모른다 (지운다) |
|---|---|
| session과 부모(`spawned_by`), 누가 열었나(`opener`) | step, task, 줄(`workflow_tasks`, `workflow_lines`) |
| call과 그 결과, 늦은 실패 알림 | 넘기기 계획, 재시도, escalate, stall 판정 |
| 팀 한도, 도달 범위 | 참가자, 참가자별 권한 단계(`approvals.workflow_modes`) |
| worktree | session의 workflow 소속(`workflow_origin`)과 열기 방식 |
| 정의 폴더의 id, 입력 값 | flow code 실행(flow 실행기, `@lophn/flow`), YAML step interpreter |

## 더할 것 (지금 팀 기능에 빠진 것)

작게, coordinator가 실제로 막히는 것만.

1. **`lophn spawn --wait`** (됨, `architecture/agent-call.md` 29b): 자식을 띄우고 결과가 올 때까지 막았다가 결과를 출력하고 자식을 끝낸다. 스크립트가 엔진 없이 agent를 부르는 길이다. 결과는 coordinator의 입력으로 가지 않고, 자식은 탭 없이 unattended로 돈다. 같은 `--idempotency-key`로 다시 부르면 이어 기다리거나 끝난 결과를 바로 받는다.
   - 스크립트가 agent 자격을 갖는 것은 coordinator가 harness agent(Claude Code, Codex 등)이고 그 turn 안에서 돌 때다. turn이 끝나면 남은 스크립트는 `forbidden`이다. 그래서 긴 일은 스크립트가 몇 분 돌고 "N개 남음"으로 끝나고 coordinator가 다시 돌린다: 그때마다 coordinator가 진행을 본다. turn 밖에서 도는 스크립트의 자격은 필요해지면 다시 본다.
2. **끝난 자식 정리**: 1에 합쳤다(`--wait`의 자식은 명령이 끝낸다). 따로 `--ephemeral`은 두지 않는다. 기다리지 않는 spawn의 자식은 coordinator가 `session end`로 끝낸다.
3. **팀 한도**: 기본 8명·깊이 2는 그대로 두고 run의 root는 정의가 정한 한도를 쓴다.
4. **조용한 자식 알림**: 만들지 않는다(2026-12-08). coordinator가 자식을 띄운 뒤 `lophn wake --in 15m`을 걸고, 깨면 `lophn session list`로 자식의 상태와 마지막 답을 본다(agy swarm의 monitor와 같은 길이고 지금 있는 명령이다). playbook에 그렇게 적는다. `--wait`의 자식은 `--timeout`이 끊는다.
5. **끝 알림 묶기**: 만들지 않는다(2026-12-08). lophn runtime은 입력 하나가 turn 하나라 묶으려면 run-loop의 그 규칙을 바꿔야 한다. 기다리지 않는 자식은 팀 한도(8)까지라 부모의 turn도 그만큼이고, 대량 작업은 `--wait`라 부모의 입력이 되지 않는다. 실제로 turn이 낭비되는 것이 보이면 다시 연다.
6. **run 입구와 화면** (됨, `architecture/coordinator.md`): 정의의 입력 폼으로 root session을 열고, Workflows 탭의 run 목록이 줄마다 coordinator의 상태와 열린 자식을 보인다. 남은 것: 끝난 자식 보이기, 폰의 시작 폼, job의 시작 길(그 문서의 "열린 것").

재시작: 돌던 자식 call이 `lophn_restarted`로 닫히고 부모에게 알림이 가는 지금 동작을 그대로 쓴다. coordinator가 `resume`하거나 다시 띄운다. 엔진의 durable checkpoint는 두지 않는다. 스크립트는 끝난 일을 file로 남겨 건너뛴다.

## 순서

1. **기본 동작 채우기** (됨): 위 1~5.
2. **run 입구와 화면** (됨): 위 6. 새 정의 모양(playbook + inputs + coordinator)을 읽는다.
3. **옮기기** (됨, 2026-12-08): 내장 skill `write-workflow`를 coordinator workflow 쓰는 법으로 다시 썼다. 사람의 옛 정의는 program이 옮기지 않는다: 폴더는 그대로 두고 목록에 `no_coordinator`로 보이며, 사람이 project의 lophn에게 지침과 스크립트로 다시 쓰게 한다. 그 방법은 platform 메모 `workflow-engine-removed`가 `/update`로 알린다.
4. **지우기** (됨, 2026-12-08):
   - core: 엔진(instance, task, 줄, checkpoint, step interpreter), flow 실행기, `@lophn/flow` SDK와 그 판 메모, session의 `workflow_origin`, 참가자별 권한 단계(`approvals.workflow_modes`), job의 `workflow_start`, `workflow.*` event와 `job.run_started`의 `instance`. `workflows` module은 정의의 목록·id·이름 바꾸기·지우기·내보내기·들여오기만 남았다.
   - route와 CLI: `workflows/start|run|override_code|save|open_editor|edit|retry|resume|stop|check|set_defaults`와 `workflow_instances/*` 전부, CLI `lophn workflow` 전부. 남은 route는 `workflows/list|rename|delete|export|import`와 `coordinator_runs/start|record|list`다.
   - 화면: StartBox와 step 설정, instance 화면, instance desk와 탭, workflow artifact의 static·instance view. 폰은 정의와 run의 목록만 보인다.
   - agent 지침: 내장 skill `lophn-workflow`, `write-workflow`의 일회성 실행 글, prompt와 다른 skill의 task·`--next`·`lophn workflow` 글.
   - data: schema step `workflows.drop-engine`(표 다섯과 code snapshot blob 참조), `jobs.drop-workflow-start`(그 job과 run, 칸 둘), `lophn-agent.sessions.workflow-origin.drop`. data step `workflows.drop-engine-settings`(`approvals.workflow_modes`, 설치된 flow SDK 사본). 정의 폴더는 건드리지 않았다.
   - SDK 판: `@lophn/agent` 4.0.0(session 줄의 `workflow`가 없어졌다), `@lophn/declaration` 8.0.0(`workflow.*` event, `job.run_started`의 `instance`와 action `workflow_start`가 없어졌다), `@lophn/app-ui` 3.3.2와 `@lophn/app-ui-native` 2.0.6(pin만).

## 남은 것

엔진은 없지만 엔진의 말이 아래에 남아 있다. 내는 곳이 없어 동작에는 닿지 않는다. 설계가 아니라 다음에 걷을 것이다.

- **router의 workflow call.** call과 메시지의 `workflow_instance`·`workflow_task` 칸, 옛 기록의 `<lophn-call from="program" instance= task=>` 그리기, `lophn result --next`(늘 거절한다)와 그 도움말, route `calls/workflow-adopt`, 기계 사이 mail의 `workflow` 칸.
- **앱 호출.** caller kind `flow`와 run의 `instance` 칸, `<lophn-run from="flow:…">` 갈래.
- **승인.** gate subject `workflow_run`, protocol의 `approvals.workflow_modes` key.
- **update와 follow-up.** `flow_sdk` 결정·follow-up origin·notice 말(`update.status`의 `workflows`는 늘 비고 `flow_sdk` 결정은 `invalid_input`이다), 표 `flow_sdk_reviews`(새 행이 없다).
- **job.** protocol과 화면(창, 폰)의 `approval_paused_reason: "mode_escalated"`. core는 이 값을 내지 않는다.
- **shell.** host queue 탭 요청의 `group` hint. (workflow 정의 desk는 둔다: coordinator의 탭이 그 desk에 열린다, 2026-12-08.)
- **이미 낸 platform 메모.** `durable-workflows-and-flow-2`, `workflow-tasks`는 없어진 명령을 말한다. 낸 메모는 고치지 않고 `workflow-engine-removed`가 "앞 메모는 더 맞지 않다"고 적는다.

제품으로 열린 것(끝난 자식 보이기, job이 run을 시작하는 길, 폰의 시작 폼, agent가 정의의 `problem`을 읽는 명령)은 `architecture/coordinator.md`의 "열린 것"에 있다.

## 하지 않는 것

- **task 장부.** 앱이 task 상태와 의존성을 쥐지 않는다(Orca가 무거운 이유).
- **공용 board(agy swarm).** 부모-자식 메시지로 시작한다. 형제끼리의 긴 협업이 실제로 필요해지면 다시 본다.
- **엔진의 재시도·fallback.** 판단은 coordinator가 한다.
- **desk 바꾸기.** layout의 일이다.

## 정한 것 (2026-12-08)

사람이 "남은 것을 한 번에 다 하라"고 해서 셋 다 추천대로 진행했다. 사람이 하나씩 고른 것은 아니다.

1. **지난 run 기록.** 지금 ledger의 workflow instance·task·줄을 4단계에서 지울지, 읽기 전용으로 남길지. 정함: 지운다. 남기면 그 표를 읽는 화면과 route가 엔진의 일부로 계속 남는다. 잃는 것은 지난 run의 step별 기록이다(그 run이 연 session의 대화는 남는다).
2. **스크립트 길(`spawn --wait`)을 둘지.** 정함: 둔다. 번역 460 batch 같은 일을 coordinator가 한 건씩 부르면 느리고 비싸다. 두지 않으면 lophn은 더 단순하지만 대량 작업은 coordinator가 묶음 몇 개로 나눠 맡기는 길만 남는다.
3. **옮기는 동안 두 방식이 같이 사는 기간.** 정함: 1~3단계 동안만 같이 두고 4단계에서 한 번에 지웠다.
