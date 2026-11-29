# object-graph-app-delete

앱 지우기를 그래프의 첫 사용자로 옮긴다: 손으로 적은 목록 넷(`eraseApp`, `eraseRemnants`, `cleanSettings`, `cleanFiles`)과 skill 배포 `strip`을 선언과 정리 등록으로 바꾸고, `AppRemoved`를 듣는 다섯 곳을 `ObjectRemoved`로 옮긴다. 무엇이 지워지고 남는지는 바꾸지 않는다.

- 단위: object-graph (wave 0)
- 선행: object-graph-run. 실행이 있어야 옮긴다. 같은 worker가 이어서 한다.
- 소유(이 task만 고친다):
  - `packages/core/apps/registration/{commands.ts,delete.ts,delete_test.ts}`
  - `packages/core/apps/objects.ts` (새 file. app kind와 앱에 딸린 ledger 참조: release·grant·invocation·annotation batch·notice·발행 기록·review·sync log·blob 참조, `packages.owner_app` 떼기)
  - `packages/core/lophn-agent/session/objects.ts` (새 file. session kind와 session → 앱 workspace 참조)
  - `packages/core/lophn-agent/agents/objects.ts` (새 file. agent kind와 앱 범위 agent 정의 → 앱 참조. 앱의 lophn은 정의 file째 지운다)
  - `packages/core/jobs/objects.ts` (새 file. job kind와 job → 앱 참조)
  - `packages/core/jobs/commands.ts` (`eraseJobsOfApp`를 선언으로 옮긴 뒤 지운다), `packages/core/jobs/mod.ts` (그 export 한 줄. wave 0은 한 줄로 돌아 wave 1의 `object-kinds-job-artifact`와 나눠 가져도 된다)
  - `packages/core/router/objects.ts` (새 file. 앱이 보낸 call 행 → 앱 참조)
  - `packages/core/config/object-references.ts` (새 file. 설정 다섯 곳 `SettingsReference`: quick launch, app launch, sidebar panels off, tray off, tray order)
  - `packages/protocol/apps/apps.ts` (`appRemnantsEraser` 지우기)
  - `packages/core/apps/sdk-status/schema.ts` (`eraseApp`을 말하는 주석 한 줄. SQL 밖이다), `packages/core/apps/releases/public-tools_test.ts` (`scanImpact` 부름에 preview 가짜)
  - `packages/core/main/daemon/object-declarations.ts` (wave 0의 선언 목록), `packages/core/main/daemon/assembly.ts` (`createAppsDeleteRegistration`의 import·`TEAMS` 줄과 `appsDeleteWiring` 위 주석), `packages/core/main/daemon/team-modules.ts` (`appsDelete` 줄)
  - `packages/core/main/daemon/wiring/apps-delete.ts`, `packages/core/main/daemon/wiring/apps-delete_test.ts` (tx 앞의 preview 멈춤과 살아 있는 process 검사는 남긴다. commit 뒤 정리는 `ctx.objects.cleanup` 등록으로: desired 상태 잊기, skill 배포 거두기, 앱 폴더, 안 쓰는 bundle file)
  - `packages/core/main/daemon/wiring/lophn-agent-session.ts` (session kind의 commit 뒤 정리 등록: tool result file, rewind 폴더)
  - `packages/core/main/daemon/wiring/workspace-reader.ts` (`scanImpact` 앱 갈래의 `immediate`를 preview에서 만든다. 보관된 앱을 0개로 세던 어긋남이 이것으로 풀린다)
  - `packages/core/main/daemon/wiring/cascade.ts` (`createDeleteCascadeWriter`의 앱 갈래. 지우기 앞에 따로 읽는 job 목록 `snapshotAppJobs`를 preview나 그래프 결과와 맞춘다)
  - `packages/core/main/daemon/wiring/folder.ts` (`AppRemoved` 구독 → `ObjectRemoved`)
  - `packages/shell/main/desktop/wiring/{layout.ts,app-views.ts}`, `packages/shell/renderer/shell/global-floats/global-floats.tsx` (`AppRemoved` 구독 → `ObjectRemoved`)
- 읽을 것:
  - architecture: `project-docs/architecture/app-call.md` "보관한 앱과 지우기", `workspace-session.md`, `job.md`, `folder-sync.md`(앱을 잊는 쪽), `workspace-layout.md`(창 배치 file과 전역 float)
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "앱 지우기 하나의 걸음" 표와 그 아래 줄, 정한 것 5
  - flow: `project-docs/flows/areas/app-runtime.yaml`의 `app-delete`
  - boundary·module: `boundary-catalog.yaml`의 `apps`, `app-runtime`, `app-sync`, `agent-sessions`, `agents`, `jobs`, `router`, `config`, `shell`, `module-catalog.yaml`의 `packages/core/apps`, `packages/core/main`, `packages/shell/main`
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴(`ObjectDeclarations`, `LedgerReference`, `FileReference`, `SettingsReference`, `objectGraph`, `ObjectGraphMain.cleanup`, `ObjectRemoved`)과 `object-graph-run`의 실행. 지우는 session·agent·job 기록의 순서는 지금 `deleteSession`·`agentDelete`가 하는 그대로다.
  - 내놓는 것: 위 새 `objects.ts` file들과 `config/object-references.ts`(wave 1의 `object-kinds-*`와 wave 3의 `object-graph-holes`가 이어 고친다), 앱 지우기가 `tx.port(objectGraph).remove({ kind: "app", id })`로 도는 것, `AppRemoved`가 쓰이지 않게 되는 것.
- 등록할 것(lead가 고친다): `packages/protocol/events/transient.ts`와 `packages/protocol/remote/allowlist.ts`에서 `AppRemoved` 빼기, `project-docs/flows/areas/core-platform.yaml`의 기기 event 글(`app-delete` flow의 걸음은 이 task가 고친다).
- 지키는 test: `packages/core/apps/registration/delete_test.ts`, `packages/core/main/daemon/wiring/apps-delete_test.ts`.

## 할 일

시작 전에 본다: `packages/protocol/events/transient.ts`에 `ObjectRemoved`가 있다(declare 뒤 lead의 등록). 없으면 lead에게 알린다. `TEAMS`·`WIRINGS`·`team-modules.ts`의 `object-graph`는 `object-graph-run`이 걸었다. `project-docs/plan/object-graph/references.md`(declare의 조사)의 앱 지우기 줄이 이 task의 목록이다. 근거: roadmap 정한 것 5, 모양 6 "지금의 동작"(무엇이 지워지고 남는지 바꾸지 않는다. 구멍은 `object-graph-holes`가 메운다).

**지금 걸음이 가는 곳**(roadmap "앱 지우기 하나의 걸음" 표. 순서는 `object-graph-run`의 정한 것 2: `prepare` → 남의 참조(`OBJECT_DECLARATIONS` 순서) → 자기 참조 → kind의 `erase`. 이 task의 kind는 `prepare`를 쓰지 않는다):

| 지금 | 가는 곳 |
|---|---|
| tx 앞: 영향 읽기(`cascade.ts`의 `scanTargetImpact`) | 그대로 cascade 쓰기 앞 처리기. `immediate`만 preview에서(할 일 11·12) |
| tx 앞: preview 멈춤, 살아 있는 process면 `unavailable`(`stopPreview`·`aliveNow`) | 그대로 `apps-delete.ts`의 쓰기 앞 처리기 |
| tx 안: 앱 workspace의 session(`tx.call(deleteSession)`) | 남의 참조 `lophn-agent.sessions.app`(from `session`, `cascade`) + session kind의 `erase`(할 일 1) |
| tx 안: 앱이 보낸 call(`deleteCallsSentByApp`) | 남의 참조 `router.agent_calls.from_app`(from null, `cascade`)(할 일 2) |
| tx 안: 앱 범위 agent 정의(`tx.call(agentDelete)`), 앱의 lophn은 정의 file째 | 남의 file 참조 `lophn-agent.agents.workspace`(`FileReference`, from `agent`, `cascade`) + agent kind의 `erase`(할 일 3) |
| tx 안: 앱에 묶인 job(`eraseJobsOfApp`의 조건 넷) | 남의 참조 넷(from `job`, `cascade`) + job kind의 `erase`(할 일 4) |
| tx 안: sync log, backup·changeset blob 참조, annotation, notice, 발행 기록, review와 앱 workspace follow-up, `packages.owner_app` 떼기 | 앱의 자기 참조(from null. 떼기는 `detach`)(할 일 5) |
| tx 안: erase window의 표 열 개를 FK 자식부터 | 자기 참조(`activation_consents`, `activation_requests`, `app_data_records`, `invocations`, `app_rewinds`, `grants`), `releases`(from `release`, release kind의 `erase`), 마지막에 app kind의 `erase`(`app_folders`, `app_icons`, `apps`)(할 일 5) |
| tx 안: 기록 event `AppDeleted` | 그대로 `commands.ts`가 그래프 뒤에 낸다(할 일 7) |
| commit 뒤: desired 상태 잊기 | app kind 정리 `apps.desired`. owned 표로는 `object-graph-process-state`가 옮긴다(할 일 9) |
| commit 뒤: skill 배포 네 자리(`strip`) | app kind 정리 `apps.skill-deployments`. `strip`은 `skill-deploy.ts`에 남는다(`object-export-copies`가 옮긴다)(할 일 9) |
| commit 뒤: 앱 폴더, 안 쓰는 bundle file | app kind 정리 `apps.folder` 하나(폴더를 지운 뒤 sweep해야 hard link 수가 준다)(할 일 9) |
| commit 뒤: 지운 session의 tool-results와 되돌리기 저장소 | session kind 정리 `lophn-agent.session.files`(할 일 10) |
| commit 뒤: 설정 다섯 곳(`cleanSettings`) | `SettingsReference` 다섯(할 일 6) |
| 신호: `AppRemoved`를 듣는 다섯 곳 | 그래프가 낸 `ObjectRemoved`에서 `payload.kind === "app"`만 듣는다(할 일 13·14) |
| 그 뒤: follow-up 인계 | 그대로 `cascade.ts`(`hand_off`의 실행이다). 지운 job 목록만 그래프 선언에서(할 일 11) |
| replay에도 commit 뒤 정리가 다시 돈다 | 정리가 `OBJECTS_CHANGED_TOPIC`의 `after_commit`에서만 돌고 replay에는 `after_commit`이 없으며 object graph wrapper가 `replayed`를 본다(run 정한 것 4). `apps-delete.ts`에는 commit 뒤 일이 남지 않는다 |

session·agent의 지우기는 지금처럼 `tx.call(deleteSession)`·`tx.call(agentDelete)`다(계약). 그래서 앱 범위 agent가 다른 workspace에 연 session과 그 agent의 job은 지금처럼 `agentRemnantsEraser`가 지우고 그 file은 `AGENT_DELETED_CLEANUP_TOPIC`이 치운다(`object-kinds-agent`가 옮긴다). 지우지 않고 남기는 것(`app-call.md` "보관한 앱과 지우기"의 "지우지 않는 것", `sessions.opened_by_app`, agent 정의의 `remote_apps`, 설정의 구멍 넷)은 선언하지 않거나 그대로 둔다.

1. `packages/core/lophn-agent/session/objects.ts`를 새로 만든다: `export const SESSION_OBJECTS: ObjectDeclarations`. 근거: `workspace-session.md`(session 지움), 계약 "순서는 지금 `deleteSession` 그대로".
   - kind `session`: `lives: "ledger"`, `lifecycle`은 지금 있는 command대로(`ArchiveSession`, `DeleteSession`, `RenameSession`), `label`은 `loadSession`의 `title ?? id`(없으면 null), `status`는 `lifecycle`(`open`→`active`), `erase(tx, id)`는 `loadSession`으로 `state_seq`를 읽어 `tx.call(deleteSession, { session: id }, { state_seq })`이고 실패는 그대로 돌려준다(지금 `eraseRemnants`의 고리와 같다. `prepare`는 두지 않는다: session을 끝내는 일과 session의 표를 `prepare`와 참조로 나누는 것, 부른 자격에 기대는 것은 `object-kinds-session`이 고친다).
   - 참조 `lophn-agent.sessions.app`: `from: "session"`, `to: "app"`, `by: "id"`, `table: "sessions"`, `column: "app"`, `on_delete: "cascade"`, `on_archive: "pause"`(정한 것 3), `find`는 `appWorkspaceSessions(q, target)`의 `{ id, label: title ?? id }`.
2. `packages/core/router/objects.ts`를 새로 만든다: `export const ROUTER_OBJECTS: ObjectDeclarations = { references: [...] }`. 참조 `router.agent_calls.from_app`: `from: null`, `to: "app"`, `table: "agent_calls"`, `column: "from_app"`, `cascade`, `on_archive: "keep"`, `find`는 `deleteCallsSentByApp`과 같은 조건(`substr(from_app, 1, length + 1) = '<app>|'`)의 `id`, `erase`는 `deleteCallsSentByApp`(`router/store.ts`). 근거: 지금 `eraseRemnants`.
3. `packages/core/lophn-agent/agents/objects.ts`를 새로 만든다: `export function agentObjects(deps: { directory: (sql: Query) => AgentDirectory }): ObjectDeclarations`. agent directory는 core main이 앱·workspace 조회를 꽂아 만든다(`wiring/lophn-agent-team.ts`의 `agentDirectory`)라 이 module이 만들 수 없다(layers 지키는 것 3·5). 정의 file adapter는 `register.ts`처럼 `platformEntryUrl(import.meta.url, "agentNodeFs")`를 top-level `await import`로 연다(동기 file API를 core process의 module graph에 정적으로 두지 않는다). 근거: 지금 `eraseRemnants`의 agent 고리, `workspace-session.md` 19줄(앱을 지우면 그 앱의 lophn 정의 file도 지운다).
   - kind `agent`(file kind라 계약 7대로 factory가 닫아 쥔 정의 file store로 읽고 지운다): `lives: "file"`, `lifecycle`은 지금 있는 command대로, `label`은 `directory(q).agent(id)?.name ?? null`, `erase(tx, id)`: `dataRootOf(tx.sql, undefined)`와 `createAgentStore(files, root)`로 `agentSlotOf(root, id)`를 읽는다. file이 없으면 `ok`. `isLophn(id)`면 `store.remove(slot)`(앱의 lophn은 `agentDelete`가 막는다). 아니면 `tx.call(agentDelete, { agent: id }, { hash: file.hash })`.
   - file 참조(`files`) `lophn-agent.agents.workspace`: `from: "agent"`, `to: "app"`, `by: "id"`, `place: "<data>/agents/<id>.md의 workspace"`(정한 것 2), `cascade`, `on_archive: "pause"`, `find`는 `directory(q).agents()` 가운데 `workspace?.kind === "app" && workspace.id === target`인 것.
4. `packages/core/jobs/objects.ts`를 새로 만든다: `export const JOB_OBJECTS: ObjectDeclarations`. 근거: 지금 `eraseJobsOfApp`, `job.md`, layers 지키는 것 6(jobs는 다른 module을 import하지 않는다: `object-graph/declare.ts`, protocol, base, 자기 file만).
   - kind `job`: `lives: "ledger"`, `lifecycle: ["delete"]`(`job.delete`), `label`은 `title`, `erase(tx, id)`는 `deleteJob(tx.sql, id)`(그 job의 `job_runs`도 지운다. 지금 그대로)와 `jobsChanged(tx)`.
   - 참조 넷(모두 `from: "job"`, `to: "app"`, `table: "jobs"`, `cascade`, `on_archive: "pause"`). `find`는 `eraseJobsOfApp`의 조건 하나씩 그대로다: `jobs.jobs.creator_workspace`(`creator_workspace = ?`), `jobs.jobs.trigger.$.app`(`json_extract(trigger, '$.app') = ? AND json_extract(trigger, '$.source_machine') IS NULL`), `jobs.jobs.action.$.app`(`tool_run`), `jobs.jobs.action.$.agent_workspace.id`(`agent_run`이고 `agent_workspace.kind = 'app'`). `column`은 각 이름의 뒤 칸이다. 둘 이상에 걸리는 job은 그래프가 한 번만 지운다.
   - `packages/core/jobs/commands.ts`에서 `eraseJobsOfApp`를 지우고 `packages/core/jobs/mod.ts`의 그 export 줄도 지운다. `deleteJob`이 지운 job의 `job_runs`를 지우는 것은 그대로 둔다(정한 것 7).
5. `packages/core/apps/objects.ts`를 새로 만든다: `export const APP_OBJECTS: ObjectDeclarations`. `core/apps/registration/delete.ts`의 몸과 "지우지 않고 남기는 것" 주석을 여기로 옮기고 `delete.ts`를 지운다. erase window는 표를 지우는 `erase` 안에서 그 표 하나만 연다(`withEraseWindow(tx.sql, ["<표>"], …)`. 지금 trigger는 표마다 자기 이름만 본다: `apps/registration/schema.ts`의 `apps.delete.erase-windows`). 근거: `app-call.md` "보관한 앱과 지우기" 2, `storage/ledger/erase.ts`.
   - kind `app`: `lives: "ledger"`, `lifecycle: ["archive", "restore", "delete", "rename"]`, `label`은 `loadApp`의 `` `${name} (${slug})` ``, `status`는 그 `status`, `erase(tx, id)`: `app_folders`, `app_icons`를 지우고 `apps` 행을 창 안에서 지운다(셋 다 FK로 `apps`를 가리켜 마지막이다).
   - kind `release`: `lives: "ledger"`, `lifecycle: []`(release는 따로 지우지 않는다), `label`은 `` `#${number}` ``, `erase(tx, id)`는 `releases` 행을 창 안에서 지운다.
   - 자기 참조를 **이 순서로** 둔다(모두 `to: "app"`, `by: "id"`, `on_archive: "keep"`, `from: null`이고 `erase`가 지금 SQL·함수를 그대로 부른다. `find`는 같은 조건의 행 key와 짧은 label): ① `apps.app_sync_log.app`(`eraseSyncLog`: blob 참조 뒤 행) ② `apps.blob_refs.backup`(`discardBackups`) ③ `apps.blob_refs.changeset`(그 앱 invocation id의 `eraseBlobRefs(CHANGESET_OWNER_KIND)`) ④ `apps.annotation_batches.app`(batch의 annotation을 `deleteAnnotations`로, 그 뒤 batch. 정한 것 4) ⑤ `apps.notices.app`(`eraseAppNotices`. program 줄은 남는다) ⑥ `apps.app_event_publications.publisher` ⑦ `apps.sdk_reviews.app`(`eraseAppReviews`. 앱 workspace의 follow-up도 지운다. `find`는 둘을 함께 센다) ⑧ `apps.packages.owner_app`(`on_delete: "detach"`, `detach`는 `UPDATE packages SET owner_app = NULL`) ⑨ `apps.activation_consents.app` ⑩ `apps.activation_requests.release`(그 앱 release의 것. 지금 subquery 그대로) ⑪ `apps.app_data_records.app` ⑫ `apps.invocations.app`(창) ⑬ `apps.app_rewinds.app`(창) ⑭ `apps.grants.app`(창) ⑮ `apps.releases.app`(`from: "release"`, `cascade`. `find`는 그 앱의 release). blob 참조(②③)가 소유 행(⑪⑫)보다, FK 자식(⑨⑩)이 `releases`보다, 모두가 app kind의 `erase`보다 앞이다.
6. `packages/core/config/object-references.ts`를 새로 만든다: `export const CONFIG_OBJECT_REFERENCES: ObjectDeclarations = { settings: [...] }`. `wiring/apps-delete.ts`의 `cleanSettings` 몸을 다섯으로 나눠 옮긴다(모두 `to: "app"`, `by: "id"`, `on_delete: "cascade"`): `config.shell.quick_launch`(`order`·`hidden`의 `pin:<app>:`와 `apps`의 그 앱), `config.shell.app_launch`(`<app>:` key), `config.shell.sidebar_panels_off`, `config.shell.tray_off`, `config.shell.tray_order`(`item.app`). `key`는 각 setting의 `key`, `find`는 지울 항목 수, `remove`는 바뀌는 것이 있을 때만 `{ key, action: "set", value }` 한 줄이다. 근거: 지금 `cleanSettings`, `settings.md`, 이 계획 정한 것 "설정의 참조는 선언이 먼저다".
7. `packages/core/apps/registration/commands.ts`의 `delete` handler: 검사(사람, 앱 있음, 접근, 보관됨, revision)는 그대로 두고 `tx.port(appRemnantsEraser).erase(...)`와 `eraseApp(...)`를 `const removed = tx.port(objectGraph).remove({ kind: "app", id: input.app })`로 바꾼다. 실패면 그대로 돌려주고, 이어 `tx.emit(appDeleted, …)`, 결과의 `sessions`는 `removed.value.removed`에서 kind `session`의 id(지운 순서 그대로)다. 출력 schema는 바꾸지 않는다. 위의 주석을 지금 길에 맞춘다. 근거: 계약 "앱 지우기가 `tx.port(objectGraph).remove`로 돈다", run 정한 것 2(앱 행이 아직 있을 때 남의 참조가 돈다).
8. `packages/protocol/apps/apps.ts`에서 `AppRemnantsEraser`와 `appRemnantsEraser`를 지운다(`definePort` import가 남지 않으면 그것도).
9. `packages/core/main/daemon/wiring/apps-delete.ts`: `eraseRemnants`, `createCoreRegistration`, `cleanSettings`, `stripDeployments`, `cleanFiles`, `AppRemoved` publish, 정의 file adapter의 top-level import와 쓰지 않게 된 import를 지운다. writer는 `stopPreview`·`aliveNow`의 앞 검사만 남는다. build에서 `ctx.objects.cleanup`을 이 순서로 등록한다(모두 `kind: "app"`, `on: "removed"`, 되풀이해도 같은 결과): `apps.desired`(`ctx.appsControl.forget(id)`), `apps.skill-deployments`(`createSkillDeployments(ctx).strip(id, log)`. 넘긴 log로 받은 줄이 있으면 그 줄을 담은 `unavailable`을 돌려 다시 하기에 오른다), `apps.folder`(`removeFolder(appFolder(root, id))` 뒤 `sweepBundleFiles(bundleFileStore(root))`). file 머리 주석을 지금 일에 맞춘다. 근거: 지금 `cleanFiles`의 순서, `app-call.md` 2의 commit 뒤 정리.
10. `packages/core/main/daemon/wiring/lophn-agent-session.ts`의 `lophnAgentRewindWiring` build: `store`를 만든 뒤 `ctx.objects.cleanup({ kind: "session", name: "lophn-agent.session.files", on: "removed", run })`. `run(id)`은 `eraseSessionStore(store, id)`와 `eraseToolResults(ctx.root.path, id)`(`session/rewind/erase.ts`)를 기다리고 둘 가운데 false가 있으면 `unavailable`이다. 직접 부른 `session.delete`의 정리(`withRewindFiles`의 `erasedAfter`)는 그대로 둔다(그 길은 아직 그래프를 지나지 않는다. `object-kinds-session`이 옮긴다). 근거: 지금 `cleanFiles`의 session 고리.
11. `packages/core/main/daemon/wiring/cascade.ts`:
    - `CascadeDeps`에 `objects: () => Pick<ObjectGraphMain, "preview">`를 더하고 `cascadeWiring`의 build는 `() => ctx.objects`를 넘긴다. `scanTargetImpact`가 그것을 `scanImpact`에 넘긴다.
    - `snapshotAppJobs`는 job id를 SQL로 다시 짜지 않고 `OBJECT_DECLARATIONS`의 참조 가운데 `from === "job" && to === "app"`인 것의 `find(sql, app)`를 합쳐(겹치면 한 번) 얻고, 그 id의 `title, every, at, trigger, action`을 읽어 지금처럼 요약한다. 지우는 것과 인계 글의 "지운 job"이 같은 선언에서 나온다(지금은 agent_run 조건이 빠져 있다). 근거: skeleton 소유 줄, roadmap "지우기 확인 창이 보이는 것과 실제로 지워지는 것이 어긋난다".
12. `packages/core/main/daemon/wiring/workspace-reader.ts`:
    - `scanImpact`의 deps를 `WorkspaceReaderDeps & { objects: Pick<ObjectGraphMain, "preview"> }`로 넓힌다(`readWorkspaceSnapshot`의 deps는 그대로다. `updates.ts`가 쓴다). `impact.read` handler는 `objects: ctx.objects`를 넘긴다.
    - 앱 갈래의 `immediate`에서 `openSessions`·`releasesCount`·`erasedJobs`·`scopedAgents`로 만들던 줄을 `deps.objects.preview(deps.sql, { kind: "app", id: app.id }, "delete")`에서 만든다(preview가 실패하면 그 결과를 돌려준다): ① `App data and N release(s)`(kind `release` group의 count) ② kind가 있는 그 밖의 group마다 `N session(s)`, `N app-scoped agent definition(s)`, `N job(s)`(그 밖의 kind면 kind 이름) ③ `OBJECT_DECLARATIONS`의 설정 참조 이름인 group의 합이 0보다 크면 `N settings entr(y|ies) that point to it`. kind가 없는 ledger 행 group은 ①의 "App data"에 든다. skill을 받는 곳 줄(`receivers`)과 `declared`·`mentioned`는 그대로다. 보관된 앱을 활성 snapshot에서 찾아 0개로 세던 어긋남이 이것으로 풀린다(roadmap "지금 코드"). 근거: 이 계획의 정한 것(`impact.read`가 `immediate`를 preview에서 만든다), declare의 정한 것.
13. `packages/core/main/daemon/wiring/folder.ts`: Bus 구독의 `"AppRemoved"`를 `"ObjectRemoved"`로 바꾸고 갈래를 `event.type === "ObjectRemoved" && (event.payload as { kind?: unknown }).kind === "app"`일 때 `forget(event.subject)`로 한다. 근거: `folder-sync.md`(앱을 잊는 쪽).
14. shell의 셋. 근거: `workspace-layout.md`(창 배치 file과 전역 float), `app-call.md` 2의 shell 정리.
    - `packages/shell/main/desktop/wiring/layout.ts`: `ctx.relay.conditions`의 type과 handler를 `ObjectRemoved`이고 `payload.kind === "app"`인 것으로.
    - `packages/shell/main/desktop/wiring/app-views.ts`: 이 컴퓨터 relay 구독(browser 저장소 `clearStorage(app, null)`), 다른 기계의 `ctx.machines.watch` 조건 `["AppViewEvent", "ObjectRemoved"]`, `onFrame`의 갈래(`clearStorage(app, machine)`)를 같은 꼴로. 머리 주석도.
    - `packages/shell/renderer/shell/global-floats/global-floats.tsx`: `events.subscribe({ types: ["ObjectRemoved"] }, …)`이고 `message.event.payload.kind === "app"`일 때만 지금 일을 한다.
15. 조립과 남은 자리. 근거: declare 계약 7(항목은 값이거나 factory의 부름), run 정한 것 2(남의 참조는 목록 순서로 돈다).
    - `packages/core/main/daemon/object-declarations.ts`: `OBJECT_DECLARATIONS = [SESSION_OBJECTS, ROUTER_OBJECTS, agentObjects({ directory: agentDirectory }), JOB_OBJECTS, APP_OBJECTS, CONFIG_OBJECT_REFERENCES]`(`agentDirectory`는 `./wiring/lophn-agent-team.ts`). 순서의 까닭(정한 것 1)을 주석으로 둔다.
    - `packages/core/main/daemon/assembly.ts`: `createAppsDeleteRegistration`의 import와 `TEAMS` 줄을 지우고, `appsDeleteWiring` 위 주석을 지금 일(지우기 앞 검사와 앱의 commit 뒤 정리 등록)에 맞춘다. `packages/core/main/daemon/team-modules.ts`: `appsDelete`를 뺀다(팀 등록을 내지 않는다).
    - `packages/core/apps/sdk-status/schema.ts` 4줄의 주석: `eraseApp` → "`apps/objects.ts`의 참조"(SQL 밖이라 schema step hash는 그대로다).
    - `packages/core/apps/releases/public-tools_test.ts`: `scanImpact` 부름에 `objects`(빈 group을 내는 preview 가짜)를 더한다. 단정은 그대로다.
16. test(지키는 test가 지금 결과를 그대로 단정한다. 고치는 것은 준비뿐이다. `write-test`).
    - `packages/core/apps/registration/delete_test.ts`: `open()`의 port 표에서 `appRemnantsEraser` 가짜를 지우고 `objectGraph`에 진짜 실행(`createObjectGraphTx(tx, registry)`)을 넣는다. registry는 `[OTHERS, APP_OBJECTS]`이고 `OTHERS`는 다른 module 자리를 대신하는 `from: null` `cascade` 참조 하나다: `erase`가 부를 때 `apps` 행이 아직 있는지 보고 `erased`에 앱 id를 넣는다. test 넷의 이름과 단정은 그대로다(활성 앱은 conflict이고 아무것도 지우지 않음, agent는 forbidden, 옛 `AppStarted`가 있어도 지움, 그 앱 기록만 지우고 다른 앱과 program 기록과 package 판은 남고 창은 닫힘).
    - `packages/core/main/daemon/wiring/apps-delete_test.ts`: 첫 test는 `createObjectGraphMain`(registry `[APP_OBJECTS, CONFIG_OBJECT_REFERENCES]`)을 만들어 가짜 ctx의 `objects`로 두고 `appsDeleteWiring` build가 정리를 등록하게 한다. writer는 `appsDelete.writer(graph.writer(inner))`이고 `inner`의 결과에 `after_commit: [{ topic: OBJECTS_CHANGED_TOPIC, data: { removed: [{ kind: "app", id: GONE }], archived: [], restored: [], renamed: [] } }]`를 싣는다. 단정은 그대로다(그 앱의 폴더만 지워짐, 다른 앱과 `secrets.json`은 남음, `forget`, 배포 기록, quick launch). 둘째 test는 가짜 ctx에 `objects.cleanup`을 더할 뿐이다. 셋째 test(cascade)는 `ctx.objects`에 진짜 main(registry는 `OBJECT_DECLARATIONS`)을 두고 단정은 그대로다(`erased_jobs` 하나, follow-up 수, handoff).
    - 새 test `packages/core/jobs/objects_test.ts` 하나(정한 것 5): "앱을 지우면 그 앱에 묶인 job(만든 workspace, trigger, tool_run, agent_run의 agent workspace)과 그 run 기록만 지워지고 다른 앱의 job과 다른 컴퓨터 trigger의 job은 남는다". 준비는 `jobsTestSteps`(`jobs/test-steps.ts`)와 `createSql`, registry `[JOB_OBJECTS, 앱 kind 가짜 선언 하나]`, 진짜 `createObjectGraphTx`. 판정은 `jobs`·`job_runs`의 남은 행이다.
    - `project-docs/flows/tests/core-rest.yaml`에 `packages/core/jobs/objects_test.ts`를 올린다(`covers`는 `app-delete:deleted`).
17. `project-docs/flows/`: 지운 file(`delete.ts`)과 바뀐 걸음이 check와 catalog에 맞게 아래 줄을 고친다(orchestrate의 예외: 자기 task가 지운 file의 줄. flows skill "code 칸의 file을 옮기거나 지움"). 근거: `flows` skill 표.
    - `areas/app-runtime.yaml`의 `app-delete`:
      - `code`: `packages/core/apps/registration/delete.ts`를 빼고 `packages/core/apps/objects.ts`, `packages/core/object-graph/remove.ts`를 더한다.
      - steps 셋째: "같은 transaction에서 object graph(`objectGraph.remove`)가 앱을 가리키는 선언을 남의 것부터 돈다: 그 앱 workspace의 session을 session.delete와 같은 규칙으로(그 session이 받은 열린 call의 실패 알림과 보낸 ask의 취소 알림 글은 명령 앞에서 session.delete처럼 준비해 열린 call이 지우기를 막지 않는다), 그 앱이 보낸 call 행(agent_calls), 앱 범위 agent 정의(agent.delete, 앱의 lophn은 정의 file째)와 다른 agent의 할당, 그 앱에 묶인 job(만든 workspace, trigger, tool_run, agent_run의 agent workspace)."
      - steps 넷째: "이어 앱의 참조를 선언 순서로 지운다: sync log, backup과 changeset의 blob 참조, annotation batch와 annotation, notice, 발행 기록, review와 앱 workspace follow-up, package 주인 떼기, 활성화 동의·요청, 데이터 기록, 표마다 연 erase window 안의 invocations, app_rewinds, grants, releases, 마지막에 폴더·icon 표와 apps 행."
      - steps 다섯째: "commit 뒤 object graph가 등록된 정리를 돈다: desired 상태, skill 배포 네 자리(전역, harness, workspace, agent), apps/<id> 폴더(읽기 전용 폴더도)와 안 쓰는 bundle file, 지운 session의 tool-results와 되돌리기 저장소. 이어 설정 참조 다섯(quick launch, app launch, sidebar panel, tray 둘)에서 이 앱을 뺀다. replay된 결과에는 돌지 않는다. 실패는 log를 남기고 process 안에서 다시 한다."
      - steps 여섯째: "남지 않는 event ObjectRemoved를 지운 object마다(kind app, 같이 지운 session·agent·job·release) 내고, folder와 shell은 kind app만 받아 browser 저장소, layout, 전역 float을 정리한다. AppDeleted event는 남는다."
      - `outcomes.deleted.observe`의 `"event:AppRemoved"`를 `"event:ObjectRemoved"`로.
    - `areas/app-runtime.yaml`에서 `"AppRemoved event를 받아 export와 import의 forget을 부른다"`를 `"ObjectRemoved event(kind app)를 받아 export와 import의 forget을 부른다"`로, `areas/shell-workspace.yaml`의 `"core가 앱을 영구히 지우면 AppRemoved 이벤트가 main에 온다"`를 `"core가 앱을 영구히 지우면 ObjectRemoved 이벤트(kind app)가 main에 온다"`로.
    - `node tools/flows.ts check`를 돈다.

정한 것:

1. `OBJECT_DECLARATIONS`의 순서는 `SESSION_OBJECTS`, `ROUTER_OBJECTS`, `agentObjects(…)`, `JOB_OBJECTS`, `APP_OBJECTS`, `CONFIG_OBJECT_REFERENCES`다: 지금 `eraseRemnants`의 순서(session → call → agent → job)이고 남의 참조는 목록 순서로 돈다. wave 1이 더할 때도 이 앞뒤를 지킨다.
2. agent 정의 → 앱 참조는 `FileReference`다: 가리키는 쪽이 file이고 ledger 표가 없다. 지움은 지금처럼 tx 안에서 agent kind의 `erase`(`tx.call(agentDelete)`)가 한다. 빠진 선언 check(`object-graph-holes`)는 ledger 표만 보므로 이 줄은 선언으로만 잡힌다.
3. `on_archive`는 지금 읽는 쪽이 하는 대로 적는다: 앱 workspace의 session, 앱 범위 agent, 앱의 job은 보관되면 쉬고(`pause`. session 열기 `conflict`, agent의 앱 호출 `not_found`, job의 `target_unavailable`), 앱 안의 기록 행은 그대로다(`keep`). 보관을 그래프로 돌리고 이 값을 확인하는 것은 `object-graph-archive`다.
4. annotation은 아직 kind 선언이 없어(`object-kinds-job-artifact`의 `apps/annotations/objects.ts`) `from: null`로 batch째 지운다: `from`이 kind인 cascade는 그 kind의 선언이 있어야 돈다(run의 registry 검사).
5. 새 위험 test는 job 하나다: 손으로 짠 SQL 조건 넷을 참조 넷으로 나누며 다른 앱의 job을 지우거나 지울 job을 남길 수 있고, 지금 그 조건을 보는 test가 없다. session·agent는 같은 `tx.call`이라 바뀌는 곳이 없고, 앱의 행은 `delete_test.ts`가 진짜 그래프로 본다.
6. skill 배포 정리에는 preview를 달지 않는다: 받는 곳 줄은 `scanImpact`가 `receivers`로 이미 내고 `declared`의 `skill_deployment`도 같은 읽기를 쓴다.
7. 지운 job의 `job_runs`는 지금처럼 같이 지운다(`deleteJob`): 이 task는 동작을 바꾸지 않는다. `app-call.md`는 "job run 기록"을 남긴다고 적어 code와 어긋나며, 어느 쪽이 맞는지는 `object-kinds-job-artifact`가 정한다.

## 끝남

- `npm run check`가 통과한다. `node tools/flows.ts check`도.
- 위험 test: 지키는 test의 결과가 그대로 선다.
  - `delete_test.ts`: "활성 앱의 app.delete는 conflict이고 아무것도 지우지 않는다", "agent는 app.delete로 앱을 지우지 못한다", "마지막 ledger 사실이 AppStarted여도 지금 process가 없으면 보관한 앱을 지운다", "보관한 앱을 지우면 그 앱의 기록만 지우고 다른 앱과 program 기록은 남는다"(이제 진짜 그래프와 `APP_OBJECTS`로 돈다).
  - `apps-delete_test.ts`: "app.delete가 끝나면 그 앱의 폴더와 고정만 지워지고 다른 앱과 secret은 남는다"(정리가 그래프의 commit 뒤 실행으로 돈다), "supervisor가 이 앱의 process를 아직 갖고 있으면 app.delete는 unavailable이고 폴더가 남는다", "app.delete의 clean_up=later와 clean_up=now(…)가 follow-up과 handoff를 만든다".
  - 새로: "앱을 지우면 그 앱에 묶인 job(만든 workspace, trigger, tool_run, agent_run의 agent workspace)과 그 run 기록만 지워지고 다른 앱의 job과 다른 컴퓨터 trigger의 job은 남는다"(`jobs/objects_test.ts`).
- 남지 않음:
  - `grep -rnw -e eraseRemnants -e cleanSettings -e cleanFiles -e stripDeployments -e eraseApp -e appRemnantsEraser -e AppRemnantsEraser -e eraseJobsOfApp -e WINDOW_TABLES packages tests tools --exclude-dir=dist --exclude-dir=node_modules`가 0줄이다.
  - `grep -rn "registration/delete.ts" packages tests tools project-docs/flows --exclude-dir=dist`가 0줄이다.
  - `grep -rn "AppRemoved" packages tests tools project-docs/flows --exclude-dir=dist --exclude-dir=node_modules`가 `packages/protocol/events/transient.ts`, `packages/protocol/remote/allowlist.ts`, `project-docs/flows/areas/core-platform.yaml`(셋 다 등록할 것)만 낸다.
  - `grep -rn "createAppsDeleteRegistration" packages`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check(돌린 test file, `node tools/flows.ts check`)
- 등록할 것(lead가 고친다):
  - `packages/protocol/events/transient.ts`: `appRemoved` 정의와 union 줄을 지운다. `packages/protocol/remote/allowlist.ts`: `"AppRemoved"`를 지운다.
  - `project-docs/flows/areas/core-platform.yaml`: 기기 event 목록 글의 "AppRemoved event도 받는다" → "ObjectRemoved event도 받는다".
  - 계획 끝의 문서: `app-call.md` "보관한 앱과 지우기" 2(tx와 commit 뒤 정리를 선언이 한다, shell은 `ObjectRemoved`), `event.md`의 남지 않는 event 목록(`AppRemoved` → `ObjectRemoved`).
- 안 쓰게 된 export: `packages/core/jobs/mod.ts`의 `eraseJobsOfApp` 밖에 생기면(예: `deleteCallsSentByApp`의 router `mod.ts` export)
- 정한 것: 위 "정한 것" 밖에서 worker가 정한 것(`find`의 label 꼴 포함)
- 넘길 줄: 소유 밖에서 고친 file. 없어야 한다
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: `app-call.md`(job run 기록은 남는다)와 `deleteJob`(지운 job의 `job_runs`도 지운다)이 어긋난다. 이 task는 code대로 두고 `object-kinds-job-artifact`가 정한다. 앱 범위 agent가 다른 workspace에 연 session과 그 agent의 job은 그래프 밖(`agentRemnantsEraser`)에서 지워져 `ObjectRemoved`가 나지 않는다(`object-kinds-agent`). 끊긴 commit 뒤 정리는 기동 사이에 다시 하지 않는다(`object-graph-holes`). 그 밖은 "없음"
