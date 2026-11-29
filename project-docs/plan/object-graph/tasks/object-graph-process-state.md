# object-graph-process-state

object id를 key로 드는 process 안의 표를 "이 표는 그 kind에 딸렸다"는 owned 표로 바꿔, object가 사라지면 key가 저절로 빠지게 한다. 지워도 남는다고 본 표(앱 view 표, 앱 supervisor의 표와 timer·log handle, preview 자리, activation이 쥔 backup blob, core의 desired 상태)를 옮기고, 돌려주지 않던 앱 socket 자리를 돌려준다.

- 단위: object-graph (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/main/app-supervisor/{main.ts,assembly.ts}` (socket 자리 `slots`, 자식별 표, log handle)
  - `packages/protocol/supervision/supervision.ts` (core가 supervisor에 "그 앱이 사라졌다"를 알리는 message가 필요하면)
  - `packages/core/apps/releases/activation/assembly.ts` (`preparedBackups`, `lastKeys`)
  - `packages/core/apps/preview/service.ts`
  - `packages/core/apps/views/table.ts`
  - `packages/core/apps/control.ts` (`desired`, `forget`)
  - `packages/core/main/daemon/wiring/apps.ts` (`appsControl`을 만드는 곳)
- 읽을 것:
  - architecture: `project-docs/architecture/app-call.md`("앱 화면", "preview", "보관한 앱과 지우기"), `activation.md`, `platform.md`(app supervisor)
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "구멍"의 "지워도 process에 남는 상태", 모양 2 "process 안에 든 상태"
  - 이슈: `project-docs/issues/app-socket-slot-never-released.yaml`(번호를 돌려줄 때는 process가 끝난 뒤, 새 앱에는 비어 있는 가장 작은 번호)
  - boundary·module: `boundary-catalog.yaml`의 `app-runtime`, `app-releases`, `supervision`, `child-supervision-protocol`, `shell`, `module-catalog.yaml`의 `packages/core/main`, `packages/shell/main`
- 계약:
  - 쓰는 것: `object-graph-declare`의 `OwnedTables`·`ObjectGraphMain.owned`·`ObjectRemoved`, `object-graph-run`의 구현.
  - 내놓는 것: 위 표들이 owned 표가 된 것. shell main은 앱보다 오래 남는 앱 상태가 없어 owned 표를 두지 않는다. 다른 process(app supervisor)는 core가 지운 object를 알리는 길로 같은 표를 쓴다.
- 등록할 것(lead가 고친다): `project-docs/flows/`(test file), 이슈 `app-socket-slot-never-released`를 닫는 것은 계획 끝에.

## 할 일

1. 앱 socket 자리를 돌려준다(`packages/core/main/app-supervisor/main.ts`, `assembly.ts`). 근거: 이슈 `app-socket-slot-never-released`의 fix 1(process가 끝난 것을 확인한 뒤 돌려주고, 새 앱에는 비어 있는 가장 작은 번호), roadmap "구멍"의 socket 자리 줄.
   - `main.ts`의 `workspaceOf(key)`: key(`<app>` 또는 `preview:<app>`)가 이미 자리를 쥐고 있으면 그 번호를 쓰고, 아니면 `0..SOCKET_SLOTS-1`에서 `slots`가 쥐지 않은 가장 작은 번호를 준다. 없으면 지금처럼 `no free app socket slot`을 던진다. `slots.size`로 번호를 정하는 것을 지운다.
   - `releaseSockets(key)`를 만들어 `SupervisorIo`에 넘긴다: `slots`에서 key를 지운다. socket file은 지우지 않는다(다음에 그 번호를 받는 자식이 띄우기 전에 그 경로의 file을 지운다는 지금 규칙 그대로).
   - `assembly.ts`: `SupervisorIo`에 `releaseSockets(key)`를 더한다. 운영 자식은 종료를 확인한 뒤(`observeEvent`의 `exit`, 또는 `deps.childExited`. 둘 중 OS 종료 확인 뒤에 오는 쪽) `io.releaseSockets(app)`, preview 자식은 `spawned.exited` 뒤 `io.releaseSockets("preview:<app>")`를 부른다. 앱을 보관하거나 멈춰도 process가 끝나면 번호가 돌아온다.
2. app supervisor의 앱별 표를 owned 표로 바꾼다(`assembly.ts`). 근거: roadmap 모양 2 "process 안에 든 상태", "구멍"의 `assembly.ts:328`·`:335`, 계약("다른 process(app supervisor)는 core가 지운 object를 알리는 길로 같은 표를 쓴다").
   - `assembleSupervisor`가 `createOwnedTables()`(`packages/protocol/objects/owned.ts`)를 하나 만든다. `memories`는 `tables.table<MemoryObserver>("app", {drop: (_, memory) => memory.stop()})`, `logFiles`는 `tables.table<AppLogFile>("app")`로 바꾼다. `memoryOf`·`logFileOf`·`shutdown`·`memory`는 같은 표를 쓴다.
   - nonce가 key인 표(`credentials`, `bundleHashes`, `tails`, `waiting`, `startChangesets`)는 object가 아니라 자식 process에 딸려 지금처럼 자식이 끝날 때 지운다. 고치지 않는다.
   - `ops`에 `SUPERVISOR_OPS.forget` handler를 더한다: input `{app}`(app id)를 검사하고 `tables.removed({kind: "app", id: app})`, `{forgotten: true}`를 답한다.
   - 넘길 줄 `packages/core/apps/runtime/control-protocol.ts`: `SUPERVISOR_OPS`에 `forget: "apps.forget"`(주석: 지운 앱의 supervisor 표를 비운다) 한 줄. op 이름은 `worker_request`의 열린 칸이라 `packages/protocol/supervision/supervision.ts`는 고치지 않는다. 이 file은 다른 brief의 소유가 아니다.
3. core의 앱별 표를 `ctx.objects.owned`로 바꾼다. 근거: roadmap "구멍"(앱 view 표, preview, activation이 쥔 backup blob), 계약 "쓰는 것"의 `ObjectGraphMain.owned`, 앱 지우기 걸음 표의 commit 뒤 "process 안의 desired 상태".
   - `packages/core/apps/control.ts`: `AppsControlDeps`에 `owned: ObjectGraphMain["owned"]`를 더한다. `desired`를 `deps.owned<DesiredApp>("app")`로 바꾸고 `AppsControl.forget`과 그 구현을 지운다. `AppsControl`에 `dropInSupervisor(app): Promise<Result<void>>`를 더한다: 감독 pipe가 묶여 있지 않으면 `ok`(다시 뜬 supervisor는 표가 비어 있다), 묶여 있으면 `channel.request(SUPERVISOR_OPS.forget, {app})`.
   - `packages/core/apps/releases/activation/assembly.ts`: `ActivationDeps`에 같은 `owned`를 받는다. `lastKeys`는 `owned<string>("app")`, `preparedBackups`는 `owned<Map<string, PreparedBlob>>("app")`(앱 id → 그 앱의 `${release}:${attempt}` → blob). 넣을 때는 `attempt.app`으로 넣고, `recordBackup`은 입력에 앱이 없으므로 표의 값들에서 key로 찾는다. control.ts가 `createActivationDriver`에 넘긴다.
   - `packages/core/apps/preview/service.ts`: `PreviewServiceDeps`에 `owned`를 받아 `live` Map을 `owned("app")`로 바꾼다(control.ts가 넘긴다). 멈출 때 지우는 지금 규칙(`nonce`가 같을 때만)은 그대로다.
   - `packages/core/apps/views/table.ts`: `createViewTable(ports, owned)`가 `owned<Set<string>>("app", {drop})`로 앱 id → 그 앱 view의 `keyOf(owner, view)` 모음 표를 만들어 open·close·LRU 내보내기에서 같이 고친다. `drop`은 그 key들을 `entries`에서 지운다. 지운 앱의 view는 표에서 빠진다(그 뒤 call은 `view is not open`의 `not_found`. host는 지운 앱의 view를 이미 닫는다).
   - 넘길 줄 `packages/core/apps/views/mod.ts`: `createAppViews(ports, owned)`가 `createViewTable`에 넘긴다. 이 file은 다른 brief의 소유가 아니다.
   - `packages/core/main/daemon/wiring/apps.ts`: `createAppsControl`과 `createAppViews`에 `ctx.objects.owned`를 넘긴다. build에서 `ctx.objects.cleanup({kind: "app", name: "apps.supervisor-state", on: "removed", run: (id) => appsControl.dropInSupervisor(id)})`를 등록한다(되풀이해도 같은 결과다).
   - 넘길 줄 `packages/core/main/daemon/wiring/apps-delete.ts`: wave 0이 등록한 "desired 상태 잊기" 정리(`appsControl.forget`)를 지운다. owned 표가 같은 일을 한다.
4. shell main은 이 task에서 owned 표를 만들지 않는다(`packages/shell/main/desktop/wiring/app-views.ts`를 고치지 않고 소유에서도 뺐다). 근거: 살 단계 조사와 아래 "정한 것".
5. `project-docs/flows/`. 근거: `flows` skill "동작 순서·조건이 바뀜".
   - `areas/app-runtime.yaml`의 `app-supervisor-reconcile` steps에 한 줄: "자식을 띄울 때 그 앱(preview는 `preview:<앱>`)이 socket 자리를 쥐지 않았으면 비어 있는 가장 작은 번호를 받는다. 자리는 자식의 종료를 확인한 뒤 돌아온다. 64자리가 다 차면 start_failed다". `code`에 `packages/core/main/app-supervisor/main.ts`를 더한다.
   - 같은 file의 `app-delete` steps의 commit 뒤 줄에 "core의 앱별 표(원하는 상태, preview, view 표, activation의 기억)는 owned 표라 저절로 비고, 정리 `apps.supervisor-state`가 supervisor의 앱 log handle과 memory 관측을 비운다"를 더하고, wave 0이 적은 desired 상태 잊기 줄을 지운다.
   - test file을 더하거나 지우지 않으므로 `tests/*.yaml`은 그대로다.

### 정한 것

- socket 자리는 앱이 사라질 때가 아니라 자식 process가 끝날 때 돌려준다: 이슈가 보관한 앱도 번호를 쥔다고 적었고, 끝난 process의 번호만 돌려주면 "같은 경로의 낡은 file을 띄우기 전에 지운다"는 규칙이 그대로 맞는다. 그래서 `slots`는 owned 표가 아니다(key에 `preview:<앱>`도 있다).
- supervisor에 지운 앱을 알리는 길은 commit 뒤 정리 하나다(`apps.supervisor-state`): owned 표의 `drop`에 묶으면 core의 desired에 key가 없던 앱(log만 쓴 앱)은 supervisor 표가 비지 않는다.
- activation의 `preparedBackups`는 앱 id로 묶는다: release를 kind로 지우는 신호가 앱 지우기에서 나는지는 wave 0의 선언에 달렸고, 앱 id는 시도 행에 늘 있다.
- shell main에는 owned 표 instance와 `ObjectRemoved`→`removed` 구독을 두지 않는다: shell main은 앱보다 오래 남는 앱 id key 상태를 쥐지 않는다. `app-views.ts`의 표는 기계 key(`machineCores`, `watched`, `sessionsOn`)이고, 지운 앱에 하는 일은 browser 저장소 비우기(`clearAppStorage`, file 정리)뿐이다. 앱 id key 표는 `packages/shell/main/desktop/app-window.ts`의 `opened`(앱 → 전용 창) 하나인데 죽은 창은 `alive()`로 걸러 다시 열고, 지운 앱은 보관 때 이미 view가 없어 해가 없다. 옮길 표 없이 장치를 만들면 쓰이지 않는다(AGENTS.md "속도").
- 쓴 뒤 지우지 않는 `preparedBackups` 줄(시도가 끝나도 남는다)은 고치지 않는다: 옮기는 동안 무엇이 남는지 바꾸지 않는다(README 정한 것). 앱을 지우면 같이 빠진다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: 없음. 사용자 data, 권한, secret에 닿지 않고 처음 고치는 bug다(`write-test`). owned 표가 key를 빼고 `drop`을 부르는 규칙은 `object-graph-run`의 `createOwnedTables` test가 본다.
- 남지 않음: `grep -rn "slots.size" packages`가 0줄이다. `grep -rn "appsControl.forget\|forget(app: string)" packages tests`가 0줄이다. `grep -rn "new Map<string, DesiredApp>\|const preparedBackups = new Map\|const lastKeys = new Map\|const memories = new Map\|const logFiles = new Map" packages`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: 위 "등록할 것" 줄에 더해 `assembly.ts`의 `WIRINGS`에서 `object-graph` wiring이 `appsWiring`보다 앞이어야 한다(`appsWiring`의 build가 `ctx.objects.owned`를 부른다)
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것
- 넘길 줄: 2의 `control-protocol.ts`, 3의 `views/mod.ts`와 `wiring/apps-delete.ts`
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 앱 supervisor 안 `createSupervisor`(`packages/core/apps/runtime/supervisor/`)의 앱별 상태는 이 task 밖이다. 그 밖에 생긴 것
