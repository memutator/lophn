# lophn-events-work

job 차례의 시작과 끝과 놓친 차례, workflow instance의 시작·step 넘김·escalate·사람의 답·report·끝, project의 생성과 보관, project command의 바뀜·시작·끝을 `lophn` event로 낸다. `worktree.changed`를 내는 곳을 `ctx.lophnEvents`로 옮겨 보이는 범위가 scope 규칙을 따르게 한다.

- 단위: lophn-events (wave 2)
- 선행: lophn-events-names. route 칸 `emits`, `lophnEvent`, `ctx.lophnEvents`, 이름 목록을 쓴다.
- 소유(이 task만 고친다):
  - `packages/core/jobs/{ports,due}.ts`
  - `packages/protocol/workflows/commands.ts`
  - `packages/core/workflows/commands.ts`
  - `packages/protocol/projects/{project-api,project-commands}.ts`
  - `packages/core/projects/commands/runtime.ts`
  - `packages/core/main/daemon/wiring/{worktrees,project-commands}.ts`
- 읽을 것:
  - architecture: `project-docs/architecture/job.md`("event로 도는 job", 놓친 차례), `project-docs/architecture/workflow.md`(instance 상태와 줄, 32·33), `project-docs/architecture/project-command.md`, `project-docs/architecture/worktree.md`, `project-docs/architecture/event.md`(지키는 것 17·18·33)
  - 제품 결정: `project-docs/products/roadmap/plugin.md` 모양 3 "듣기"의 workflow 단락과 "없는 event를 더 낸다", 이 계획의 `README.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `jobs`, `workflows`, `projects`. `project-docs/module-catalog.yaml`의 `packages/core/jobs`, `packages/core/workflows`, `packages/core/projects`, `packages/core/main`
  - 본보기(code): `packages/core/jobs/ports.ts`의 `jobHeld`(commit 뒤 할 일), `packages/core/workflows/commands.ts`의 `handed`·`endDraft`·`finish`, `packages/core/main/daemon/wiring/worktrees.ts`의 `publishAppEvent`
- 계약:
  - 쓰는 것: `packages/protocol/events/lophn.ts`의 `job.run_started`, `job.run_ended`, `job.run_held`, `workflow.started`, `workflow.step_handed`, `workflow.escalated`, `workflow.human_answered`, `workflow.reported`, `workflow.ended`, `project.created`, `project.archived`, `project_command.changed`, `project_command.started`, `project_command.ended`, `worktree.changed`(payload와 내는 route는 `lophn-events-names` brief의 "event 목록"), route 칸 `emits`, `lophnEvent`, `ctx.lophnEvents`
  - 내놓는 것: 위 event가 commit 뒤 한 번씩 난다. workflow event는 `instance`와 `started_by`를, job event는 `job`을 실어 `lophn-events-listeners`가 고리를 끊을 수 있게 한다. `workflow.ended`의 `outcome`을 instance의 상태와 줄(`WORKFLOW_STATES`, `WORKFLOW_LINE_KINDS`)에서 어떻게 정했는지 보고의 "정한 것"에 적는다.
  - 건드리지 않는 것: `jobFireEvent`의 입력 모양(`lophn-events-listeners`가 payload의 scope로 본다).

## 할 일

workflow event의 `workspace`는 `{kind: "project", id: project}`, project·project command event는 `{kind: "project", id: <project>}`, job event는 job을 만든 workspace(`job.creator.workspace`, Home이면 null)이고, workflow event의 `started_by`는 instance `started_by`의 `kind`다(`lophn-events-names`의 "event 목록"). 아래 2·3·4의 event는 계약이 `from: "core"`다: route 입력·결과에 payload의 칸이 없거나(job의 action·workspace, workflow의 앞 상태·task 행), 한 route가 여럿을 내거나(handoff), route가 끝나는 때가 사실의 때가 아니다(`wait: true`인 실행).

1. 상태를 바꾸는 route 정의에 `emits`를 단다(`changes` 바로 아래). payload는 입력·결과에서만 읽고 내지 않을 때는 null이다. 근거: `lophn-events-names`의 "route 칸", `event.md` 지키는 것 17, boundary `workflows`, `projects`.
   - `packages/protocol/workflows/commands.ts`:
     - `workflowInstanceCreate` → `workflow.started {instance: output.instance.id, workflow: output.instance.workflow, project: output.instance.project, started_by: output.instance.started_by.kind}`. 같은 id는 `conflict`라 두 번 나지 않는다.
     - `workflowInstanceApply`에 둘: `workflow.reported {instance, workflow, project, step: input.change.step, started_by}`는 `input.change.kind === "report"`일 때(멈춘 instance에 늦게 온 report도 줄이 남으므로 낸다), `workflow.escalated {…, step: input.change.step}`는 `input.change.kind === "escalated"`일 때(멈춘 instance는 handler가 `conflict`). `workflow`·`project`·`started_by`는 `output.instance`에서 읽는다. compare의 `state_seq`가 같은 변화를 두 번 받지 않는다.
   - `packages/protocol/projects/project-api.ts`: `register`(`project.create`) → `project.created {project: output.id}`, `archive`(`project.archive`) → `project.archived {project: output.id}`. `add-api.ts`(`project.add`)와 `clone-api.ts`(`project.clone`)에는 달지 않는다: 둘 다 core 안에서 `project.create` command를 부른다(`packages/core/projects/add.ts`, `packages/core/main/daemon/wiring/project-clone.ts`). 달면 두 번 난다.
   - `packages/protocol/projects/project-commands.ts`(memory route, `dispatch.ts`가 handler 성공 뒤 낸다) → `project_command.changed {project: input.project, command, change}`. `command`는 명령 id(`ProjectCommand.id`)이고 실행 줄(`ProjectCommand.command`)이 아니다:
     - `projectCommandsAdd`: `command: output.command.id`, `"added"`.
     - `projectCommandsUpdate`: `command: input.id`, `"updated"`.
     - `projectCommandsRemove`: `output.removed`일 때 `command: input.id`, `"removed"`. 아니면 null.
     - `projectCommandsReorder`: `command: null`, `"reordered"`.
     - `projectCommandsImport`: `output.added`가 비지 않을 때 `command: null`, `"imported"`. 아니면 null.
     - `projectCommandsSetSettings`: `command: null`, `"settings"`.
   - 근거: `project-command.md` "정의와 정책", `workflow.md` 9·12(줄과 저장 상태).
2. job 차례: 근거 `job.md` "job run"·놓친 차례(21·22), 본보기 `jobHeld`.
   - `packages/core/jobs/ports.ts`의 `jobHeld(tx, held)`: `held`에 `workspace`(job을 만든 workspace)를 더하고, `JobHeld` push 옆에 `lophnEvent(tx, "job.run_held", {job: held.job, job_run: held.run, workspace: held.workspace})`. 새 held 줄일 때만 불리는 지금 자리 그대로다(이미 있는 held 줄에 접을 때는 부르지 않는다).
   - `packages/core/jobs/due.ts`: `jobHeld`를 부르는 곳에 `workspace: job.creator.workspace`를 넘긴다. `started`·`ended` handler는 `replaceJobRun` 뒤에 job 행(`loadJob`, 기계 id는 `decideHold`처럼 `jobMachinePort`)을 읽어 `lophnEvent`를 부른다: `job.run_started {job, job_run: input.job_run, action: job.action.kind, session: input.session, instance: input.instance, workspace: job.creator.workspace}`, `job.run_ended {job, job_run: input.job_run, state: input.state, workspace}`. queued가 아닌 줄의 시작과 열리지 않은 줄의 끝은 handler가 `conflict`로 거절하므로 두 번 나지 않는다.
   - 이유: `job_run.started`·`job_run.ended`의 결과(`{job_run}`)에 `action`과 job의 workspace가 없다.
3. workflow 진행: `packages/core/workflows/commands.ts`. 근거 `workflow.md`(저장 상태 셋, 12, 14h, `human()`, 줄 열세 종류), `plugin.md` 모양 3 "듣기"의 workflow 단락.
   - `Scope`에 `startedBy`(`StartedBy["kind"]`)를 더한다. `create`는 `input.started_by.kind`, `apply`는 `current.started_by.kind`로 채운다.
   - `workflow.step_handed`: `handed()`에서 `lophnEvent(tx, "workflow.step_handed", {instance: scope.instance, workflow: scope.workflow, project: scope.project, step: plan.step, to: plan.human_turn ? "human" : "agent", session: receiver, started_by: scope.startedBy, workspace})`. `handed()`는 첫 task(create), report·edit의 다음 task, retry의 다시 넘기기, flow의 `agent()`·`human()`(change `handoff`)가 다 지나는 한 곳이고, 한 command가 여럿을 넘기면 여럿 난다. 다른 컴퓨터로 넘긴 step은 `session`이 null이다. `not_handed`는 내지 않는다.
   - `workflow.ended`: `finish(tx, scope, before)`로 앞 상태를 받아(`create`는 `"running"`, `apply`는 `current.state`) `running → ended`면 `outcome: "completed"`, `stopped`가 아니던 것이 `stopped`가 되면 `outcome: "stopped"`로 낸다. 같은 상태에 머물면 내지 않는다. `StopWorkflow`가 자식 instance를 닫는 것은 instance마다 따로 `apply`라 instance마다 난다.
   - `workflow.human_answered {instance, workflow, project, step, started_by}`: (a) `apply`의 `report` 갈래가 YAML task를 `completed`로 바꿀 때 그 task 행의 `assignee.human`이 true면 `step: change.step`으로 낸다. (b) `upsertCheckpoint`가 `input.kind === "human"`이고 `input.state === "completed"`이며 그 key가 전에 `completed`가 아니었을 때 `step`은 그 task 행의 step(flow task는 null)으로 낸다. `workflow`·`project`·`started_by`는 `loadInstance`한 값이다.
   - 이유: 한 apply가 handoff를 여럿 넘기는데 route `emits`는 항목 하나에 payload 하나다. 끝은 앞 상태를 알아야 하는데 입력·결과에 없다(멈춘 instance의 늦은 report도 결과 상태가 `stopped`다). 사람 차례의 답은 task 행을 봐야 안다.
4. project command 실행: `packages/core/projects/commands/runtime.ts`와 wiring. 근거 `project-command.md` "명령 전용 PTY와 상태 기계", 지키는 것 5.
   - `ProjectCommandRuntimeDeps`에 선택 칸 `onRunStarted?(project, run)`와 `onRunEnded?(project, run)`를 더한다(선택이라 `commands_test.ts`의 runtime 준비를 고치지 않아도 된다).
   - `onRunStarted`: `deps.terminals.open`이 성공한 바로 뒤에 한 번 부른다(곧바로 끝난 `exited`·`unknown` 갈래는 `settle` 앞, 아니면 `running`으로 바꾼 뒤). 터미널을 열지 못한 갈래(`failed`, `ended_by: process`)는 시작도 끝도 내지 않는다.
   - `onRunEnded`: `settle`에서 `state.run`을 끝 상태(`succeeded`·`failed`·`stopped`·`timed_out`)로 바꾼 뒤 부른다. `dismiss`의 `idle`은 끝이 아니다.
   - `packages/core/main/daemon/wiring/project-commands.ts`: 두 칸을 `ctx.lophnEvents.publish`로 꽂는다. `project_command.started {project, command: run.command_id, run: run.run_id, worktree: run.worktree_id ?? null, workspace}`, `project_command.ended {project, command: run.command_id, run: run.run_id, status: run.status, exit_code: run.exit_code, ended_by: run.ended_by, workspace}`. `ctx.lophnEvents`는 부를 때 읽는다(늦게 생기는 칸).
   - 이유: `ProjectCommandsRun`·`ProjectCommandsRestart`는 `wait: true`면 실행이 끝난 뒤에 답해서 route `emits`면 `started`가 `ended`보다 늦게 나고, worktree 지우기(`packages/core/main/daemon/wiring/worktrees.ts`)처럼 route 밖에서 runtime을 부르는 곳도 있다. runtime이 실행의 시작과 끝을 아는 한 곳이다.
5. `worktree.changed`: `packages/core/main/daemon/wiring/worktrees.ts`의 `publishAppEvent`가 `ctx.eventDelivery.publish(…, audience: () => true)` 대신 `ctx.lophnEvents.publish(WORKTREE_CHANGED_EVENT, payload)`로 낸다. payload(`projectId`, `projectIdentity`, `worktreeId`, `reason`, `at`)와 내는 때(status는 150ms 묶음, 만들기·지우기·브랜치는 바로)는 그대로다. identity를 읽기 전에 `hasSubscribers("lophn")`로 끊는 것은 남긴다. 보이는 범위는 port가 계약의 scope(`{kind: "project", id: projectId}`)로 본다. 근거: `lophn-events-names` 정한 것(`worktree.changed`의 보이는 범위만 scope 규칙을 따른다), `worktree.md`.
6. `node tools/check-events.ts`를 돌려 실패 목록에 이 task의 `from: "route"` 이름이 없는지 본다.
7. `project-docs/flows/`에서는 이 task가 내기를 더한 route와 event의 줄만 고친다(그 밖의 줄은 lead의 것이다). 각 flow에 step 한 줄("commit 뒤 lophn event `<이름>`을 낸다. id와 종류만 싣고 듣는 쪽이 없으면 내지 않는다")과 성공 outcome의 `observe`에 `event:AppEventPublished`를 더한다. 근거: `flows` skill "동작 순서·조건이 바뀜".
   - `areas/automation.yaml`: `job-run-started`, `job-run-ended`, `job-claim-due`(새 held 줄일 때 `job.run_held`), `workflow-instance-create`(`workflow.started`, 첫 task를 넘기면 `workflow.step_handed`), `workflow-instance-apply`(`reported`·`escalated`·`step_handed`·`human_answered`·`ended`의 조건), `workflow-checkpoint-upsert`(사람 checkpoint의 완료).
   - `areas/projects.yaml`: `project-register`, `project-archive`, `project-commands-mutate`, `project-commands-set-settings`, `project-commands-run`·`project-commands-restart`(터미널을 연 뒤 `started`, 끝 상태가 되면 `ended`), `project-commands-stop`(`ended`).
   - `areas/app-surface.yaml`의 `app-projects-worktrees`: `worktree.changed` step의 "선언의 subscriptions에 적은 앱만"을 "그 가운데 그 project에 call 정책으로 닿는 앱만"으로 고친다.

### 정한 것

- `workflow.ended`의 `outcome`은 `running → ended`가 `completed`, `stopped`가 됨이 `stopped`다(계약에 `failed`가 없다): 저장 상태는 `running | ended | stopped` 셋뿐이고(`WORKFLOW_STATES`), flow의 비정상 종료(`program_exited` code ≠ 0)는 `running`(계산 상태 `blocked`)에 머물며, YAML의 막힌 task는 열린 task라 run을 끝내지 않는다(`workflow.md` 14h).
- YAML run은 끝난 뒤 task가 더해지면 다시 `running`이 되므로 `workflow.ended`가 한 instance에 여러 번 날 수 있다: `ended`는 완료 기록일 뿐이다(`workflow.md` 12).
- `workflow.human_answered`는 사람 task(YAML `assignee.human`, flow `human()` checkpoint)가 완료된 때다: escalate에는 답하는 동작이 따로 없고(뒤의 report·retry·resume이 대기를 푼다), 사람 차례의 시작은 `workflow.step_handed`의 `to: "human"`이 이미 알린다.
- `project_command.*`의 `command`는 명령 id다: 실행 줄은 "id와 종류만"이 아니고 허락된 read(`ProjectCommandsList`)로 읽는다.
- 터미널을 열지 못한 실행은 시작도 끝도 내지 않는다: 돈 process가 없다.
- `project_command.changed`의 `import`는 더한 것이 있을 때만, `remove`는 지웠을 때만 낸다: 바뀐 것이 없다.

## 끝남

- `npm run check`가 통과한다.
- `node tools/check-events.ts`의 실패 목록에 이 task의 route event가 없다.
- 위험 test: 없음. 보이는 범위는 `lophn-events-names`의 port 한 곳이 `lophnEventScope`로 보고 그 test가 따로 있고, 고리를 끊는 규칙은 `lophn-events-listeners`의 것이다. 여기서 싣는 `workspace`와 `started_by`는 행의 칸 그대로이고 상태를 바꾸는 규칙은 고치지 않는다.
- 남지 않음: `grep -rn "audience: () => true" packages tools tests`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고"를 따른다.

- 바꾼 file
- 통과한 check(`node tools/check-events.ts`의 남은 실패 이름 포함)
- 등록할 것: 없음으로 본다. 생겼으면 적는다.
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것. `workflow.ended`의 `outcome`을 실제로 어떻게 정했는지(계약의 "내놓는 것")
- 넘길 줄: 소유 밖에서 최소로 맞춘 곳(7의 flows 줄은 이 task의 일이라 적지 않는다)
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 없으면 "없음"
