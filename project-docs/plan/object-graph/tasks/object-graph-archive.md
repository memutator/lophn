# object-graph-archive

"보관되면 쉰다"를 읽는 쪽 열다섯 군데가 저마다 앱의 status를 묻던 것을 선언의 `on_archive` 정책과 `objectGraphRead.state`로 바꾸고, 보관과 되살림이 `objectGraph.archive`·`restore`를 지나게 한다. 각 자리가 내던 결과(job의 `target_unavailable`, agent의 앱 호출 `not_found`, session 열기 `conflict`, 화면 bind·tray·widget의 거절, skill 배포의 `archived` 표시 등)는 바꾸지 않는다.

- 단위: object-graph (wave 2)
- 선행: 없음
- 소유(이 task만 고친다. 조사로 좁혔다: 아래 "정한 것" 1):
  - `packages/core/apps/registration/commands.ts` (앱의 보관과 되살림 command)
  - `packages/core/projects/registry/commands.ts` (project의 보관과 되살림 command), `packages/core/projects/objects.ts` (project kind의 `lifecycle`에 보관·되살림이 없으면 더한다)
  - `packages/core/lophn-agent/workspaces/{directory.ts,lifecycle.ts}` (session 열기·되살리기의 workspace 검사, `reopen`의 되살림)
  - `packages/core/jobs/{ports.ts,store.ts,reads.ts,due.ts,events.ts,events_test.ts}` (`JobTargetAvailability` port를 `objectGraphRead`로)
  - `packages/core/main/daemon/wiring/jobs-registration.ts` (그 port의 구현과 event 선언 정책 `declares`)
  - `on_archive` 값을 맞추는 곳(값만 고친다): `packages/core/{apps,jobs,router,workflows}/objects.ts`, `packages/core/lophn-agent/{session,agents,memory}/objects.ts`
- 읽을 것:
  - architecture: `project-docs/architecture/app-call.md` "보관한 앱과 지우기"(157: 보관한 앱은 agent에게 없는 앱, 160: skill 배포 기록은 보관에 남는다), `job.md`, `workspace-session.md`(session의 되살림 `resume`, 결정 2026-11-29), `layers.md` 지키는 것 8
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "앱 지우기 하나의 걸음" 아래의 "보관되면 쉰다" 줄, 모양 1 참조 표의 "보관될 때", 정한 것 5
  - 조사: `project-docs/plan/object-graph/references.md` "앱이 대상 (보관·되살림)"의 a1~a15
  - boundary·module: `boundary-catalog.yaml`의 `apps`, `jobs`, `agent-sessions`, `projects`, `object-graph`
- 계약:
  - 쓰는 것: `object-graph-declare`의 `packages/core/object-graph/ports.ts`(`objectGraph`의 `archive(ref)`·`restore(ref)`, `objectGraphRead`의 `state(ref): "active" | "archived" | "missing"`. Tx와 ReadSnapshot 둘에 있다), `declare.ts`의 `on_archive`·`ObjectKindDeclaration.lifecycle`·`status`, `object-graph-run`의 구현(`archive`·`restore`는 tx 안에서 쓰지 않고 `OBJECTS_CHANGED_TOPIC`의 `archived`·`restored`를 싣는다. commit 뒤 `on: "archived" | "restored"` 정리가 돈다), wave 1이 마친 kind 선언(app은 wave 0, project는 `object-kinds-job-artifact`, session은 `object-kinds-session`의 `lifecycle: ["archive", "restore", "delete"]`).
  - 내놓는 것: 보관과 되살림이 그래프를 지나는 것(앱, project, session. 뒤에 `ctx.objects.cleanup({ on: "archived" })`를 등록하는 쪽이 그대로 돈다), 다른 kind의 기록이 앱·project의 보관에 쉬는 자리가 status 대신 `objectGraphRead.state`를 묻는 것, `JobTargetAvailability`가 없어진 jobs.
- 등록할 것(lead가 고친다): `project-docs/flows/`(앱·project 보관 flow와 `session-reopen`(agent `call`의 `resume`)의 step에 "그래프의 보관·되살림을 부른다" 한 줄).

## 할 일

조사(2026-11-29, `references.md` a1~a15를 지금 code에서 다시 본 것): 열다섯 가운데 다른 kind의 기록이 앱·project를 가리키고 그 기록이 보관 때 쉬는 자리는 job(a1, a2)과 session·agent의 workspace(a3)다. 나머지(a4 앱 tool 호출, a5 화면 bind, a6 tray, a7 widget, a8 phone 요청, a10 release, a11 run, a12 annotation 보내기, a13 notice, a14 SDK 상태)는 앱 module이 자기 행의 status로 자기에게 오는 입력을 거절하는 곳이고, a9 skill 배포는 `object-export-copies`가 배포 기록을 참조로 옮기며 다룬다. a15 앱 사용 조회는 보관을 빼고 세는 집계다. roadmap의 줄 번호와 다른 곳: a3의 실제 자리는 `wiring/router.ts`가 아니라 `lophn-agent/workspaces/lifecycle.ts:44-54`(`workspaceUsable`)와 `directory.ts:52-58`·`277-286`이다. 근거: roadmap 정한 것 5(옮기며 결과를 바꾸지 않는다), 모양 1 "보관될 때"(쉰다 / 그대로 둔다는 참조의 정책).

1. 앱의 보관과 되살림이 그래프를 지난다. `packages/core/apps/registration/commands.ts`의 `transition`(400-441)에서 `replaceApp` 뒤(보관이면 `clearAppNotices` 뒤)에 `tx.port(objectGraph).archive({ kind: "app", id })` 또는 `.restore(…)`를 부르고 실패면 그대로 돌려준다. `archive.handle`(232-244)·`unarchive.handle`(246-257)의 검사, event(`appArchived`·`appUnarchived`, `run_enabled: false`), `clearAppNotices`는 그대로다. 근거: 계약 "내놓는 것", `app-call.md` 157·160.
2. project의 보관과 되살림. `packages/core/projects/registry/commands.ts`의 `archive`(458-468)·`unarchive`(470-480)가 쓰는 `transition`(490-530 부근)에서 `replaceMetadata` 뒤에 `tx.port(objectGraph).archive({ kind: "project", id })`·`.restore(…)`. `object-kinds-job-artifact`가 만든 `packages/core/projects/objects.ts`의 project kind `lifecycle`에 `"archive"`·`"restore"`가 없으면 더하고 `status`가 `projectStatusOf`와 같은 값을 내는지 본다(`invalid_input`이 나면 보관이 막힌다). 근거: references.md "project가 대상"(p1: 보관에 쉬는 줄이 있다).
3. session의 되살림. `packages/core/lophn-agent/workspaces/directory.ts`의 `reopen`(187-224)에서 `lifecycle = 'open'` update(208-211) 뒤, `SessionStarted{revived: true}`를 내기 앞에 `tx.port(objectGraph).restore({ kind: "session", id: session })`. 이미 열린 session의 `ok` 갈래는 부르지 않는다. 근거: 이 task의 skeleton 줄("resume에 restore를 부르는 곳이 없다"), `object-kinds-session`의 "알려진 미완 동작", `workspace-session.md` 결정 2026-11-29(되살림은 `resume`).
4. session·agent의 workspace 검사(a3)를 그래프 상태로. `lophn-agent/workspaces/lifecycle.ts`의 `workspaceUsable`(44-54)과 `directory.ts`의 `workspaceArchived`(52-58), agent 범위가 보관된 앱인 agent를 열 때의 `not_found`(277-286)는 지금 `deps.apps.app(id)`·`deps.projects.project(id)`의 `archived`·`null`을 본다. 이 셋을 `tx.port(objectGraphRead).state({ kind: workspace.kind, id })`로 바꾼다: `missing`은 지금 `null` 갈래("does not exist", `not_found`), `archived`는 지금 `archived` 갈래다. 오류 code와 message는 그대로다. `tx`가 닿지 않는 함수면 부르는 곳에서 `tx`(또는 `ObjectGraphRead`)를 넘긴다. `deps.apps.app`이 이름 같은 다른 칸에도 쓰이면 그 쓰임은 그대로 둔다. 근거: 참조 `lophn-agent.sessions.app`·`lophn-agent.agents.workspace`의 `on_archive: "pause"`(wave 0 정한 것 3).
5. job의 대상 검사(a2)와 event 선언(a1)을 그래프 상태로. 근거: 참조 `jobs.jobs.*`(job → 앱 넷, job → project 둘)의 `on_archive: "pause"`, `job.md`(`target_unavailable`은 enabled를 그대로 두고 차례를 건너뛴다).
   - `packages/core/jobs/ports.ts`: `JobTargetAvailability`, `jobTargetAvailabilityPort`, `ALL_TARGETS_AVAILABLE`, 그것을 꺼내는 함수(58-72)를 지운다. `isJobTargetUnavailable(job, read: ObjectGraphRead)`는 지금 갈래(이 기계 앱의 trigger, `tool_run`의 앱, `agent_run`의 `agent_workspace`, workflow 시작의 project)마다 `read.state(ref) !== "active"`다(`missing`도 지금처럼 쉰다). `object-kinds-workflow`가 고친 `workflow_start`의 모양(`workflow_id`와 project) 위에서 고친다.
   - `jobs/store.ts:321,346`, `jobs/reads.ts:110`, `jobs/due.ts`(299 부근), `jobs/events.ts`(166-177): availability를 받던 자리에서 `tx.port(objectGraphRead)`·`snapshot.port(objectGraphRead)`를 쓴다.
   - `wiring/jobs-registration.ts`: `targetAvailabilityOf`(173-178)와 그 port 등록(265 tx, 285 snapshot)을 지운다. `eventPolicyOf(sql).declares`(112-115)의 `appStatusOf(sql, app) !== "active"`를 `createObjectGraphRead`가 아니라 같은 snapshot·tx의 `objectGraphRead.state({ kind: "app", id }) !== "active"`로 바꾼다(`declares`를 부르는 곳이 port holder를 넘기게 한다). 선언에 event가 없을 때의 `false`는 그대로다.
   - `jobs/events_test.ts`(792-968)의 가짜 `jobTargetAvailabilityPort`를 `objectGraphRead` 가짜(앱·project id마다 `active`·`archived`)로 바꾼다. 단정은 그대로다.
6. `on_archive` 값을 읽는 쪽과 맞춘다. wave 0·1이 적은 값 가운데 읽는 쪽이 하는 것과 다른 값만 고친다(app-delete 정한 것 3: "보관을 그래프로 돌리고 이 값을 확인하는 것은 `object-graph-archive`다"). 맞는 값: 앱 workspace의 session과 앱 범위 agent는 `pause`(4), job → 앱 넷과 job → project 둘(`action.$.project`, `agent_workspace.id`의 project)은 `pause`(5), 앱 안의 기록 행·`router.agent_calls.from_app`·`packages.owner_app`은 `keep`, `jobs.jobs.creator_workspace`는 `keep`(`isJobTargetUnavailable`은 만든 workspace를 보지 않는다. wave 0은 넷 다 `pause`로 적었다, references.md 4a). memory 항목의 `.only`는 `pause`(싣는 글이 그 항목을 뺀다, `agent-memory-entries`). 고친 값마다 보고에 적는다.
7. 읽는 쪽을 옮기지 않는 자리는 그대로 둔다(정한 것 1). `apps/lookups.ts`의 `appStatusOf`·`projects/lookups.ts`의 `projectStatusOf`는 앱·project module과 남은 읽는 쪽이 계속 쓴다.

정한 것:

1. 옮기는 읽는 쪽은 "다른 kind의 기록이 앱·project를 가리키고 그 기록이 보관 때 쉬는 자리"다(job, session, agent). 앱 module이 자기 행의 status로 자기 route(tool 호출, 화면 bind, tray, widget, phone, release, run, annotation, notice, SDK 상태)를 거절하는 것은 참조가 아니라 그 kind 자신의 규칙이라 그대로 둔다: 그 자리가 자기 표를 그래프를 돌아 읽으면 같은 SELECT를 한 겹 더 감쌀 뿐이다. `authorizeApp`의 `archivedToAgent`(앱 접근의 한 판단)도 그대로다. skill 배포(a9)는 `object-export-copies`가, 앱 사용 집계(a15)는 참조가 아니라 그대로다.
2. `JobTargetAvailability` port를 지운다: 그 일(`appActive`, `projectActive`)이 `objectGraphRead.state` 하나와 같고, 두 port를 두면 wiring이 같은 상태를 두 길로 만든다.
3. `missing`은 지금 `null`(없는 대상)과 같은 갈래로 간다: 지금 읽는 쪽이 없는 앱과 보관한 앱을 같이 쉬게 하거나(job), 오류만 나눈다(session 열기).
4. 보관에 걸린 commit 뒤 정리는 이 task가 등록하지 않는다: 지금 보관이 commit 뒤에 하는 일이 없다(사본은 harness의 `sync-skills`가 `apps` StateChanged로 맞춘다). 뒤의 task가 `on: "archived"`를 등록하면 돈다.
5. 위험 test는 지금 있는 `jobs/events_test.ts`의 보관 경우를 진짜 상태 읽기 꼴로 돌린다: job이 보관한 대상을 건너뛰지 않으면 보관한 앱에 일이 가고, 거꾸로 선언되지 않은 kind를 `missing`으로 읽어 모든 job이 멈출 수 있다(registry가 kind를 모르면 `state`는 `missing`이다).

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "보관한 앱과 project를 가리키는 job은 target_unavailable로 차례를 건너뛰고 enabled는 그대로이며, 되살리면 다음 차례에 돈다"(`jobs/events_test.ts`, 가짜 availability 대신 `objectGraphRead`로).
- 남지 않음:
  - `grep -rn "JobTargetAvailability\|jobTargetAvailabilityPort\|ALL_TARGETS_AVAILABLE\|targetAvailabilityOf\|appActive\|projectActive" packages tests --exclude-dir=dist`가 0줄이다.
  - `grep -n "objectGraph" packages/core/apps/registration/commands.ts packages/core/projects/registry/commands.ts packages/core/lophn-agent/workspaces/directory.ts`가 셋 다 줄을 낸다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check(돌린 test file)
- 등록할 것: `project-docs/flows/`의 보관·되살림 flow step 줄
- 안 쓰게 된 export(`apps/lookups.ts`·`projects/lookups.ts`에서 부르는 곳이 없어진 함수가 있으면)
- 정한 것: 위 "정한 것" 밖에서 정한 것. 6에서 고친 `on_archive` 값마다 이름과 옛 값·새 값
- 넘길 줄
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 없으면 "없음"

## lead가 더함 (wave 1 독립 review에서)

- 선언되지 않은 kind는 `objectGraphRead`가 `missing`으로 본다. `project` kind는 fix `og-wave1-memory`가 `packages/core/projects/objects.ts`에 선언한다(보관과 되살림만). 보관이 쉬게 하는 참조가 가리키는 kind는 모두 선언돼 있어야 한다.
- memory의 `only` 참조는 `on_archive: "pause"`이고 `memory/inject.ts`가 이름이 보관됨이면 싣지 않는 것으로 그것을 한다. job과 session도 쉰다. session `archive`는 이미 topic을 내지만 `archived` 정리는 아직 하나도 등록되지 않았다.
