# object-graph 조사: 종류와 참조 표

wave 0 `object-graph-declare`가 code를 열어 확인한 결과다(main `e46801592`, 제품 판 0.23.204 위. roadmap의 줄 번호는 `cd98340bf` 기준이라 이 표가 맞다). wave 1 이후 brief와 `object-graph-app-delete`가 읽는 재료이고, 정책 칸은 **지금 code가 하는 것**이다(roadmap 정한 것 5: 옮기며 바꾸지 않는다). 지금 아무도 정리하지 않는 줄은 `(구멍)`과 roadmap 정한 것 8이 정한 정책을 같이 적고 task를 `object-graph-holes`로 둔다. 돌려 본 것이 아니라 code를 읽은 것이다.

읽는 법.

- 선언할 file은 소유 module의 `objects.ts`다(`packages/core/<module>/objects.ts`). 그래프가 feature module을 import하지 않으므로 선언은 늘 소유 module이 쓰고 `main/daemon/object-declarations.ts`가 모은다.
- "꼴"은 `ledger`(`LedgerReference`), `file`(`FileReference`), `settings`(`SettingsReference`)다. from이 `-`이면 가리키는 쪽 행이 object가 아니다(`from: null`).
- "task"는 그 줄을 선언으로 옮기는 task다. 같은 줄을 둘이 만지면(kind 선언은 wave 1, 앱 쪽 참조는 `object-graph-app-delete`) 앱 지우기에서 도는 것은 `object-graph-app-delete`가 한다.

## 종류 표

`OBJECT_KINDS` 열셋. id 꼴은 `packages/protocol/base/ids.ts`의 prefix다.

| kind | id 꼴 | 사는 곳 (`lives`) | 지금 있는 수명 command | 선언할 file | 옮기는 task |
|---|---|---|---|---|---|
| app | `app_<ULID>`(slug는 바뀌지 않는다) | ledger(`apps` 표 등)와 file(`<data>/apps/<id>/`, 앱 workspace의 data 폴더와 같은 폴더) | 보관 `app.archive`, 되살림 `app.unarchive`, 지움 `app.delete`(보관한 앱만), 이름 바꿈 `app.rename`(name만. slug 불변) | `packages/core/apps/objects.ts` | `object-graph-app-delete` |
| release | `rel_` | ledger(`releases`) | 없다(앱과 같이 지워진다. 새 release가 activate되면 앞 것이 `superseded`) | `packages/core/apps/objects.ts` | `object-graph-app-delete` |
| project | `prj_` | ledger(`projects`)와 file(`<data>/projects/<id>/`, 사람의 project 폴더) | 보관 `project.archive`, 되살림 `project.unarchive`. 지움 없음. 이름 바꿈은 `project.update` | `packages/core/projects/objects.ts` | `object-kinds-job-artifact`(artifact와 같이) |
| session | `ses_` | ledger(`sessions` 외 자식 표 열 개 안팎) | 보관 `ArchiveSession`, 지움 `DeleteSession`, 이름 바꿈 `RenameSession`(제목. 참조 대상이 아니다). 되살림 command는 없다 | `packages/core/lophn-agent/objects.ts` | `object-kinds-session` |
| agent | `agt_`(handle은 이름. 내장 lophn은 workspace마다 하나) | file(`<data>/agents/<agt>.md`) | 지움 `DeleteAgent`. 이름 바꿈은 `ChangeAgent`가 handle을 바꿈. 보관 없음 | `packages/core/lophn-agent/objects.ts`(`agentObjects({ directory })` factory) | `object-kinds-agent` |
| skill | id 없음. `<앱 id 또는 workspace>/<skill 이름>`이 key | file(workspace의 `skills/<name>/`, 앱 bundle이 봉한 skill) | 없다(file을 사람과 agent가 직접 고친다). 배포는 `skills.deploy`·`skills.undeploy` | `packages/core/agent-workspaces/objects.ts` | `object-export-copies`(wave 3. 그 전에는 kind만 선언하지 않아도 된다) |
| job | `job_` | ledger(`jobs`, `job_runs`) | 지움 `job.delete`. 켜기·끄기·승인 `job.update`·`job.approve`. 보관과 이름 바꿈 없음 | `packages/core/jobs/objects.ts` | `object-kinds-job-artifact` |
| workflow | **id 없음.** `<project id>/<이름>`이 key(이름이 곧 key) | file(`<project>/workflows/<이름>/workflow.yaml`·`flow.ts`) | 이름 바꿈 `RenameWorkflow`, 지움 `DeleteWorkflow`. 보관 없음 | `packages/core/workflows/objects.ts` | `object-kinds-workflow`(id를 준다) |
| artifact | id 없음. `<workspace kind>:<workspace id>/<이름>`(정함: workspace는 project나 app이라 둘이 한 key에 든다) | file(`<workspace data 폴더>/artifacts/<이름>/`) | 지움 `artifacts.delete`(memory route). 이동은 `artifact-move`(data step). 보관·이름 바꿈 없음 | `packages/core/projects/objects.ts` | `object-kinds-job-artifact` |
| annotation | `ann_`(묶음은 `anb_`) | ledger(`annotations`, `annotation_batches`, `annotation_refs`) | 없다(앱 지움과 sweep이 지운다) | `packages/core/apps/objects.ts` | `object-graph-app-delete`(앱 쪽 줄), `object-kinds-job-artifact`(artifact 쪽 줄) |
| memory_entry | 새 id(항목 id. 아직 prefix 없음) | memory(새 ledger 표) | 없다(새로 생긴다) | `agent-memory-entries`가 정한다 | `agent-memory-entries` |
| provider_account | `crd_`(provider는 `pvd_`) | ledger(`provider_credentials`)와 secret(`provider.<crd>.*`) | 이름 바꿈 `RenameProviderCredential`, 지움 `RemoveProviderCredential`(마지막 하나는 `conflict`)·`DisconnectProvider`(provider와 모든 credential). 보관 없음 | `packages/core/lophn-agent/objects.ts` | `object-kinds-accounts` |
| harness_account | `hac_` | ledger(`harness_accounts`)와 file(`<data>/harness-accounts/<harness>/<hac>/`, 폴더 안 symlink, macOS Keychain 항목) | 쓰기 `UseHarnessAccount`, 이름 바꿈 `RenameHarnessAccount`, 지움 `RemoveHarnessAccount`. 보관 없음 | `packages/core/harness-accounts/objects.ts` | `object-kinds-accounts` |

- 종류 표에 없는 id(`pvd_` provider, `pkg_` package, `bpf_` browser profile, `wkt_` worktree, `tab_` 등)는 열셋 밖이다. 그것을 가리키는 칸은 아래 표에서 `-`(object가 아닌 행)로 둔다.
- workflow와 skill, artifact는 id가 없어 `ObjectRef.id`가 key 글자다(계약 1: kind마다 id 꼴이 다르다). 꼴은 `object-kinds-workflow`가 정한다(workflow는 id를 주는 migration이 이 계획에 든다).

## 참조 표

### 앱이 대상 (지울 때 도는 순서대로)

앱 지우기는 `app.delete`(`core/apps/registration/commands.ts:262-300`) 한 command다: 쓰기 앞 처리기가 tx 앞에서 preview를 멈추고 살아 있는 process가 있으면 `unavailable`로 끝내고(`wiring/apps-delete.ts:145-174`, 이 앞 걸음은 선언이 아니다), tx 안에서 `appRemnantsEraser` port(`eraseRemnants`)와 `eraseApp`을 순서대로 부르고 `AppDeleted` event를 내며, commit 뒤 `cleanFiles`와 `AppRemoved`를 낸다. 순서는 아래 번호다.

**tx 안 1: `eraseRemnants`**(`wiring/apps-delete.ts:52-102`)

| # | name | 꼴 | from | to | by | table.column / place | 지금 지울 때 하는 일(code 자리) | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `lophn-agent.sessions.app` | ledger | session | app | id | `sessions.app` | 그 앱 workspace의 session마다 `tx.call(deleteSession)`. 도는 turn 닫기·blob 참조·되돌리기 기록은 session 지우기 그대로(`apps-delete.ts:58-66`, 본체 `session/commands.ts:395-430`). 지운 session id를 commit 뒤 정리에 넘긴다(7) | cascade | pause(새 session 열기 `conflict`: `wiring/router.ts:560`) | - | `lophn-agent/objects.ts` | `object-graph-app-delete` |
| 2 | `router.agent_calls.from_app` | ledger | - | app | id | `agent_calls.from_app`(값 `<앱 id>\|<slug>`, 앞 `<앱 id>\|`로 맞춘다) | `deleteCallsSentByApp`: 받은 session이 앱 밖이어도 답 글이 남지 않게 그 앱이 보낸 call 행을 지운다(`router/store.ts:333-339`, `apps-delete.ts:68`) | cascade | keep | - | `router/objects.ts` | `object-graph-app-delete` |
| 3 | `lophn-agent.agent-file.workspace` | file | agent | app | id | `<data>/agents/<agt>.md`의 `workspace`(`kind: app`) | 그 앱 범위 agent 정의 file마다 `tx.call(agentDelete)`(agent 지우기 전체가 돈다: 아래 agent 줄). 앱의 lophn(`isLophn`)은 `agentDelete`가 막으므로 정의 file만 `store.remove(slot)`로 직접 지운다(`apps-delete.ts:71-95`). file 지움은 tx 안이라 tx가 되돌아가도 되돌아오지 않는다 | cascade | pause(앱이 보관되면 새 session을 못 연다: 1과 같은 길) | - | `lophn-agent/objects.ts` | `object-graph-app-delete` |
| 4a | `jobs.jobs.creator_workspace` | ledger | job | app | id | `jobs.creator_workspace` | `eraseJobsOfApp`: 그 앱 workspace가 만든 job을 `deleteJob`(`job_runs`와 같이)으로 지우고 `jobsChanged`(`jobs/commands.ts:315-332`, `apps-delete.ts:97`) | cascade | keep | - | `jobs/objects.ts` | `object-graph-app-delete` |
| 4b | `jobs.jobs.trigger.$.app` | ledger | job | app | id | `jobs.trigger`의 `$.app`(`$.source_machine`이 없는 것만. 다른 컴퓨터의 앱 event는 이 앱이 아니다) | 4a와 같은 `eraseJobsOfApp`의 둘째 조건 | cascade | pause(`target_unavailable`: `jobs/ports.ts:76`, 읽을 때 달고 다음 차례를 건너뛴다. 되살리면 재개) | - | `jobs/objects.ts` | `object-graph-app-delete` |
| 4c | `jobs.jobs.action.$.app` | ledger | job | app | id | `jobs.action`의 `$.app`(`$.kind = 'tool_run'`) | 4a의 셋째 조건 | cascade | pause(`target_unavailable`) | - | `jobs/objects.ts` | `object-graph-app-delete` |
| 4d | `jobs.jobs.action.$.agent_workspace.id` | ledger | job | app | id | `jobs.action`의 `$.agent_workspace.id`(`$.kind = 'agent_run'`이고 `$.agent_workspace.kind = 'app'`) | 4a의 넷째 조건. **지우는 순서에 들어 있으나 지우기 확인 창은 이것을 세지 못한다**(영향 조회 `erasedJobs`는 `creator_workspace`·`tool_run`·`trigger`만 센다, `workspace-reader.ts:891-899`) | cascade | pause(`target_unavailable`) | - | `jobs/objects.ts` | `object-graph-app-delete` |
| 5 | `apps.app_sync_log.app` | ledger | - | app | id | `app_sync_log.app` | `eraseSyncLog`: sync log 행마다의 blob 참조를 먼저 지우고(`SYNC_LOG_OWNER_KIND`, key는 `seq`) 행을 지운다. 임시 snapshot file은 앱 폴더 아래라 commit 뒤 폴더와 같이 지워진다(`apps/sync/log.ts:687-695`, `apps-delete.ts:98-100`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |

**tx 안 2: `eraseApp`**(`core/apps/registration/delete.ts:25-66`. 위 `eraseRemnants`가 끝난 뒤 이어서 돈다. `eraseRemnants`가 앱 행을 읽으므로 앱 행은 `eraseApp`의 마지막에 지운다)

| # | name | 꼴 | from | to | by | table.column / place | 지금 지울 때 하는 일(code 자리) | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 6a | `apps.app_data_records.backup_blob` | ledger | - | app | id | `app_data_records`(`kind = 'backup'`)의 blob 참조(owner kind `BACKUP_BLOB_OWNER_KIND`, key `<release>/<attempt>`) | `discardBackups`가 blob 참조를 소유 행보다 먼저 지운다. blob file은 평소 gc가 거둔다(`apps/data/discard.ts:8-20`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 6b | `apps.invocations.changeset_blob` | ledger | - | app | id | `invocations`의 changeset blob 참조(`CHANGESET_OWNER_KIND`, key `invocations.id`) | `eraseBlobRefs`로 지운다(`delete.ts:29-33`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 7 | `apps.annotation_batches.app` | ledger | annotation | app | id | `annotation_batches.app`(`target_kind = 'app'`)와 그 batch의 `annotations`, `annotation_refs`, blob 참조(`"annotation"`) | `deleteAnnotations`(blob 참조 → `annotation_refs` → `annotations` → 빈 batch)를 부르고 `DELETE FROM annotation_batches WHERE app = ?`(`delete.ts:34-43`, `annotations/retention.ts:26-42`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 8 | `apps.notices.app` | ledger | - | app | id | `notices.app`(`source = 'app'`. program 줄은 기록이라 trigger가 막고 남는다) | `eraseAppNotices`: 영구 줄까지 지우고 안 읽은 줄마다 `Closed`를 낸다(`notices/commands.ts:70-80`) | cascade | pause(보관하면 `clearAppNotices`가 `persistent = 0` 줄을 지우고 안 읽은 줄마다 Closed를 낸다(`registration/commands.ts:438`, `notices/commands.ts:49-65`). 되살려도 돌아오지 않는다) | - | `apps/objects.ts` | `object-graph-app-delete` |
| 9 | `apps.app_event_publications.publisher` | ledger | - | app | id | `app_event_publications.publisher` | `DELETE`(`delete.ts:45`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 10a | `apps.sdk_reviews.app` | ledger | - | app | id | `sdk_reviews.app` | `eraseAppReviews`가 지운다(`sdk-status/review-store.ts:119-122`). `sdk_features`는 `follow_up_items`로 옮기며 표가 없어졌다(0.23.156) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 10b | `follow-ups.follow_up_items.workspace_id` | ledger | - | app | id | `follow_up_items.workspace_id`(`workspace_kind = 'app'`) | `eraseWorkspaceFollowUps`(`follow-ups/store.ts:241-249`)가 `eraseAppReviews`에서 불린다. **project workspace의 follow-up은 이 칸의 같은 줄이지만 project는 지울 수 없다** | cascade | keep | - | `follow-ups/objects.ts`(정함: 표 주인이 `core/follow-ups`라 거기 둔다. 지금 `apps/sdk-status`가 부른다) | `object-graph-app-delete` |
| 11 | `apps.packages.owner_app` | ledger | - | app | id | `packages.owner_app` | `UPDATE packages SET owner_app = NULL`(`delete.ts:47`). 지운 앱 id는 다시 쓰이지 않아 남기면 누구도 새 판을 못 낸다(`delete.ts:14-16`) | detach | keep | - | `apps/objects.ts`(정함: 표는 `core/apps/packages`) | `object-graph-app-delete` |

erase window 안(`withEraseWindow(tx.sql, WINDOW_TABLES, …)`. `WINDOW_TABLES`는 `apps`, `releases`, `grants`, `invocations`, `app_rewinds` 다섯이다. `activation_*`, `app_data_records`, `app_folders`, `app_icons`는 지우기 trigger가 없어 창 밖에서도 지워진다). 아래 순서 그대로(FK 자식부터):

| # | name | 꼴 | from | to | by | table.column / place (FK) | 지금 지울 때 하는 일(code 자리) | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 12a | `apps.activation_consents.app` | ledger | - | app | id | `activation_consents.app`. `release` → `releases(id)` FK | `DELETE ... WHERE app = ?`(`delete.ts:51`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 12b | `apps.activation_requests.release` | ledger | - | release | id | `activation_requests.release` → `releases(id)` FK | `DELETE ... WHERE release IN (SELECT id FROM releases WHERE app = ?)`(`delete.ts:52-55`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 12c | `apps.app_data_records.app` | ledger | - | app | id | `app_data_records.app`(FK 없음) | `DELETE`(`delete.ts:56`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 12d | `apps.invocations.app` | ledger | - | app | id | `invocations.app`(FK 없음) | `DELETE`(`delete.ts:57`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 12e | `apps.app_rewinds.app` | ledger | - | app | id | `app_rewinds.app`(FK 없음) | `DELETE`(`delete.ts:58`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 12f | `apps.grants.app` | ledger | - | app | id | `grants.app` → `apps(id)` FK | `DELETE`(`delete.ts:59`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 12g | `apps.releases.app` | ledger | release | app | id | `releases.app`(FK 없음. `(app, id)`·`(app, number)` unique) | `DELETE`(`delete.ts:60`). release는 kind이지만 지우는 command가 없어 앱 지우기가 유일한 길이다 | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 12h | `apps.app_folders.app` | ledger | - | app | id | `app_folders.app` → `apps(id)` FK | `DELETE`(`delete.ts:61`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 12i | `apps.app_icons.app` | ledger | - | app | id | `app_icons.app` → `apps(id)` FK | `DELETE`(`delete.ts:62`) | cascade | keep | - | `apps/objects.ts` | `object-graph-app-delete` |
| 12j | (app 종류의 `erase`) | ledger | - | - | - | `apps.id` | `DELETE FROM apps WHERE id = ?`(`delete.ts:63`). 마지막 걸음이고 그 뒤 `AppDeleted`(immutable event라 남는다)를 낸다(`commands.ts:295`) | - | - | - | `apps/objects.ts`(kind의 `erase`) | `object-graph-app-delete` |

위 표에 들지 않는 앱을 가리키는 ledger 칸(지금 아무도 지우지 않는다): `sessions.opened_by_app`(앱이 다른 workspace에 연 session. 정한 것 8: **남긴다**, 그 대화는 그 workspace의 것), `sessions.called_from_id`(`called_from_kind = 'app'`), `agent_calls.from_app`의 받은 쪽(2와 같은 칸), `workflow_instances.participants`·`started_by` JSON 안의 앱 id가 있는지는 확인 못 함. 이 칸들은 `object-graph-holes`의 check가 선언 없는 `app` 이름 칸으로 잡는다.

**다른 앱의 선언이 이 앱을 가리킨다**(release 선언 안 JSON. 지울 때 정리하지 않고 follow-up으로 넘긴다)

| # | name | 꼴 | from | to | by | place | 지금 하는 일(code 자리) | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 13a | `apps.declaration.app_connections` | ledger | app | app | id 또는 name(`conn.app`은 id나 slug) | 다른 앱의 active release `declaration.app_connections[].app` | 지울 때 정리 없음. 영향 조회가 `app_connection`으로 보이고 follow-up을 쓴다(`workspace-reader.ts:938-950`, `cascade.ts:603-704`) | hand_off | keep | hand_off(slug는 불변이라 실제로는 안 일어난다) | `apps/objects.ts` | `object-graph-app-delete` |
| 13b | `apps.declaration.subscriptions` | ledger | app | app | name(`sub.source`는 slug나 id) | 다른 앱의 active release `declaration.subscriptions[].source`(`machine`이 없는 것만) | 13a와 같다. `app_subscription`(`workspace-reader.ts:951-965`) | hand_off | keep | hand_off | `apps/objects.ts` | `object-graph-app-delete` |
| 13c | `workflows.flow.tool_calls` | file | workflow | app | name | `<project>/workflows/<이름>/flow.ts`의 `tool(app, …)`·`onEvent(source, …)` 글자(`flow_literal`) | 13a와 같다(글 검색이라 `find`는 정확하지 않고 follow-up 후보만 만든다). `extractFlowToolCalls`·`extractFlowOnEventCalls`(`workspace-reader.ts:1000-1022`) | hand_off | keep | hand_off | `workflows/objects.ts` | `object-kinds-workflow` |
| 13d | `agent-workspaces.skill_text.mention` | file | skill | app | name | workspace의 skill 문서 본문에 앱 slug·id가 단어로 나온 것(`skill_mention`) | 13c와 같다. `wordMentionExcerpt`(`workspace-reader.ts:1024-1040`) | hand_off | keep | hand_off | `agent-workspaces/objects.ts` | `object-export-copies`(정함: skill 종류를 선언하는 task) |

**설정**(commit 뒤 `cleanSettings`, `apps-delete.ts:178-237`. 앱 지우기가 이 다섯을 같이 지운다. 같은 slug의 새 앱이 배포나 고정을 물려받지 않게 한다)

| # | name | 꼴 | to | by | key / 모양 | 지금 하는 일 | on_delete | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|
| 14a | `config.shell.quick_launch.apps` | settings | app | id | `shell.quick_launch`: `apps[].app`, `order`·`hidden`의 `pin:<앱 id>:…` | 그 앱의 pin과 순서·숨김 id를 걸러 다시 쓴다 | cascade | - | `config/objects.ts` | `object-graph-app-delete` |
| 14b | `config.shell.app_launch` | settings | app | id | `shell.app_launch`의 key `<앱 id>:<surface>` | 그 key를 뺀다 | cascade | - | `config/objects.ts` | `object-graph-app-delete` |
| 14c | `config.shell.sidebar_panels_off` | settings | app | id | `shell.sidebar_panels_off`의 `[].app` | 항목을 뺀다 | cascade | - | `config/objects.ts` | `object-graph-app-delete` |
| 14d | `config.shell.tray_off` | settings | app | id | `shell.tray_off`의 `[].app` | 항목을 뺀다 | cascade | - | `config/objects.ts` | `object-graph-app-delete` |
| 14e | `config.shell.tray_order` | settings | app | id | `shell.tray_order`의 `[].app` | 항목을 뺀다 | cascade | - | `config/objects.ts` | `object-graph-app-delete` |
| 14f | `config.shell.keybindings.app_panel` | settings | app | id | `shell.keybindings`의 `mac`·`other` 안 key `app.panel:<앱 id>:<surface>` | **(구멍)** 아무도 안 지운다. 정한 것 8: cascade | cascade | - | `config/objects.ts` | `object-graph-holes` |
| 14g | `folder.sync.app_policies` | settings | app | id 또는 name(`appSyncOverride`가 id와 slug 둘 다 읽는다. `wiring/folder.ts:532`) | `sync.app_policies`의 key | **(구멍)** 정한 것 8: cascade | cascade | - | `folder/objects.ts` | `object-graph-holes` |
| 14h | `approvals.permission_rules.app_tool` | settings | app | name(`<앱 이름>/<tool>`·`<앱 이름>/*`, `gate/judge.ts:98,206`) | `approvals.permission_rules`의 `global[]`·`projects.<prj>[]` 중 `category: "app_tool"`의 `pattern` | **(구멍)** 정한 것 8: cascade | cascade | follow(정함: 앱 이름은 `app.rename`으로 바뀐다. 패턴이 `lophn-agent/tools/app-tool/command.ts:230`의 `app`(앱 이름)이면 따라가야 한다. holes가 그 글자가 이름인지 slug인지 확인한다) | `approvals/objects.ts` | `object-graph-holes` |
| 14i | `lophn-agent.call_policy.workspaces` | settings | app | id | `lophn-agent.call_policy`의 `private[]`(`kind: "app"`)와 `workspaces[].from`·`to`(`kind: "app"`) | **(구멍)** 정한 것 8: cascade | cascade | - | `lophn-agent/objects.ts` | `object-graph-holes` |

**commit 뒤 정리**(`cleanFiles`, `apps-delete.ts:252-270`. 순서 그대로. 실패하면 log만 남고 다시 하는 장치가 없다. replay에도 다시 돈다: `apps-delete.ts:289-290`이 `replayed`를 안 본다)

| # | 대상 | 하는 일 | code 자리 | 선언으로는 | task |
|---|---|---|---|---|---|
| 15a | process 안 desired 상태 | `appsControl.forget(app)`이 `desired` 표에서 key를 뺀다 | `apps/control.ts:956-958`, 표 `:416` | `ObjectCleanup`이 아니라 process 안 표(`ctx.objects.owned("app")`). 아래 process 안 표 1 | `object-graph-process-state` |
| 15b | skill 배포 네 자리 | `deployments.strip(app)`가 전역 설정, harness 설정, workspace `extensions.json`(Home과 모든 project·앱), 모든 agent 정의 file의 `deployed_skills`에서 그 앱 줄을 거둔다. 못 거둔 자리는 log만 | `wiring/skill-deploy.ts:495-545`, `apps-delete.ts:239-250` | 아래 skill 배포 줄 4개(참조 표의 "skill 배포")와 `ObjectCleanup` 없음 | `object-graph-app-delete` |
| 15c | 앱 폴더 | `removeFolder(<data>/apps/<id>)`. 읽기 전용이면 chmod로 연다. 실패하면 이름 없는 고아로 남는다(앱 workspace의 memory.md·artifacts·skills·extensions.json도 같은 폴더라 같이 사라진다) | `apps-delete.ts:114-130,255-259` | `ObjectCleanup(app, "removed")` | `object-graph-app-delete` |
| 15d | 안 쓰는 bundle file | `sweepBundleFiles(bundleFileStore(root))`가 어느 release도 안 쓰는 hardlink store file을 쓴다(앱 사이에 나눠 쓴다) | `apps-delete.ts:260`, `apps/releases/bundle/share.ts` | `ObjectCleanup(app, "removed")`(정함: 앱 하나의 정리가 아니지만 지움이 계기라 그대로 둔다) | `object-graph-app-delete` |
| 15e | 지운 session의 file | session마다 `eraseToolResults(root, session)`(tool 결과 file)과 `rewindFiles.store.removeSession(session)` | `apps-delete.ts:261-264`, `lophn-agent/session/rewind/erase.ts` | `ObjectCleanup(session, "removed")`. 지운 session마다 신호가 나므로(`ObjectRemoved`) 앱 지우기가 session id 목록을 따로 들고 갈 필요가 없다(정함: 지금은 `Deleted.sessions`로 나른다) | `object-graph-app-delete`, `object-kinds-session` |
| 15f | 설정 다섯 | `cleanSettings`(14a~14e). 설정 갱신이 실패하면 log만 | `apps-delete.ts:178-237,265-269` | `SettingsReference`(commit 뒤 `settingsUpdate`) | `object-graph-app-delete` |

**신호**: `ctx.bus.publish({ type: "AppRemoved", subject: <앱 id>, payload: {} })`(`apps-delete.ts:294-299`. 남지 않는 event). 듣는 곳은 아래 "`AppRemoved`를 듣는 곳".

**tx 앞과 뒤(선언이 아니다)**: tx 앞 `stopPreview`와 `aliveNow`(살아 있는 process가 있으면 `unavailable`, `apps-delete.ts:145-174`). tx 앞 영향 읽기와 tx 뒤 follow-up 쓰기(`createDeleteCascadeWriter`, `cascade.ts:911-996`). 이 둘은 `preview`·`hand_off` 정책이 맡는다.

### 앱이 대상 (보관·되살림)

보관은 `app.archive`(`run_enabled = false`를 같이 저장, `apps/registration/commands.ts:232-244`, 전이 `:438`)이고 tx 안에서 다른 module을 건드리지 않는다. 쉬는 것은 **읽는 쪽 열다섯 군데가 저마다 앱 status를 묻는다**(roadmap). 이 계획이 "정책 `pause`"로 모으는 줄이다(`object-graph-archive`). 지금 찾은 곳:

| # | 읽는 쪽 | 쉬는 모양 | code 자리 |
|---|---|---|---|
| a1 | job event `declares`(보관한 앱은 event를 내지 못한다) | `source_gone` | `wiring/jobs-registration.ts:112-115`, `jobs/reads.ts:100-114` |
| a2 | job 대상(`trigger.app`, `action.app`, `agent_workspace`)이 보관 | `target_unavailable`(enabled는 그대로, 다음 차례를 건너뛴다) | `jobs/ports.ts:76-100`, `wiring/jobs-registration.ts:175` |
| a3 | session 열기 | `conflict` | `wiring/router.ts:556-560` |
| a4 | agent의 앱 tool 호출 | `not_found` | `apps/control.ts:566`, `wiring/app-calls.ts:69-72` |
| a5 | 앱 화면 bind | 거절 | `apps/routes.ts:243,275` |
| a6 | tray 값 | 거절 | `apps/tray/handlers.ts:35` |
| a7 | widget 값 | 거절 | `apps/widgets/handlers.ts:45` |
| a8 | phone 요청 | 거절 | `apps/phone-request/handler.ts:38` |
| a9 | skill 배포(보관한 앱의 배포는 `archived`로 표시하고 사본은 지운다. 기록은 둔다) | `archived` | `wiring/skill-deploy.ts:336` |
| a10 | release 준비·activate·consent | 거절 | `apps/releases/commands.ts:185,462,594` |
| a11 | 앱 run(`run_enabled`) | 거절 | `apps/runtime/commands.ts:111,147`, `apps/runtime/model.ts:30` |
| a12 | annotation 보내기 | 거절 | `apps/annotations/commands.ts:107` |
| a13 | notice 쓰기와 안 읽은 알림 정리 | 거절·정리 | `apps/notices/commands.ts:49-65,312` |
| a14 | SDK 상태 결정 | 거절 | `apps/sdk-status/decide.ts:350,389`, `apps/sdk-status/commands.ts:42` |
| a15 | 앱 사용 조회 | 보관은 빼고 센다 | `wiring/apps-usage.ts:47`, `wiring/apps.ts:516,687` |

열다섯은 roadmap이 센 수이고 위가 찾은 곳이다. 같은 열다섯인지 확인하지 못했다(a4와 a15는 같은 길일 수 있다).

### agent가 대상

지움은 `agent.delete`(`lophn-agent/agents/commands.ts:328-396`). `dispatchable`이라 앱 지우기가 `tx.call`로 부른다. 내장 lophn과 coding 내장 agent는 `forbidden`이다.

| # | name | 꼴 | from | to | by | table.column / place | 지금 지울 때 하는 일(code 자리) | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| g1 | `lophn-agent.sessions.agent` | ledger | session | agent | id | `sessions.agent` | session마다 `tx.call(deleteSession)`. agent 자격이면 `deleteSession`이 `forbidden`이라 같은 순서의 직접 지움 `eraseSessionDirectly`로 간다(**중복**: `session/commands.ts:395-430`과 같은 순서를 다시 적었다, `wiring/agent-delete.ts:61-92,181-194`) | cascade | keep | - | `lophn-agent/objects.ts` | `object-kinds-agent`(이슈 `deleted-agent-leaves-open-sessions-broken`) |
| g2 | `jobs.jobs.creator_agent` | ledger | job | agent | id | `jobs.creator_agent` | `eraseJobsOfAgent`(wiring판): `creator_agent = agent`인 job과 `job_runs`를 지우고 `jobsChanged`(`wiring/agent-delete.ts:135-166`) | cascade | keep | - | `jobs/objects.ts` | `object-kinds-agent` |
| g3 | `jobs.jobs.action.$.agent` | ledger | job | agent | id(agent_run의 `agent`는 id나 handle) | `jobs.action`의 `$.agent`(`$.kind = 'agent_run'`) | g2와 같은 함수의 둘째 조건. **handle로 적힌 job은 못 잡는다**(id만 맞춘다). **중복**: `jobs/commands.ts:336-364`의 `eraseJobsOfAgent`는 id·handle 둘과 workspace 범위를 맞추지만 부르는 곳이 없다 | cascade | pause(`target_unavailable`은 `agent_workspace`만 본다) | hand_off(handle로 가리킬 때) | `jobs/objects.ts` | `object-kinds-agent`(정함: 부르는 곳 없는 `jobs/commands.ts`판은 지운다) |
| g4 | `workflows.workflow_yaml.participants.agent` | file | workflow | agent | name(handle) 또는 id | `<project>/workflows/<이름>/workflow.yaml`의 `participants.<key>.agent`(`workflow_participant`) | 정리 없음. 영향 조회가 보이고 follow-up을 쓴다(`workspace-reader.ts:1130-1160`) | hand_off | keep | hand_off | `workflows/objects.ts` | `object-kinds-workflow` |
| g5 | `workflows.workflow_yaml.creator_agent` | file | workflow | agent | name 또는 id | `workflow.yaml`의 `agent`(`workflow_creator`) | g4와 같다(`workspace-reader.ts:1160-1180`) | hand_off | keep | hand_off | `workflows/objects.ts` | `object-kinds-workflow` |
| g6 | `workflows.workflow_yaml.inputs.default` | file | workflow | agent | name 또는 id | `workflow.yaml`의 `inputs.<key>.default`(agent 값이면 `workflow_input`) | g4와 같다(`workspace-reader.ts:1180-1210`) | hand_off | keep | hand_off | `workflows/objects.ts` | `object-kinds-workflow` |
| g7 | `workflows.flow.agent_calls` | file | workflow | agent | name | `flow.ts`의 `agent("<handle>", …)` 글자(`flow_literal`) | g4와 같다. `extractFlowAgentCalls`(`workspace-reader.ts:740-780`) | hand_off | keep | hand_off | `workflows/objects.ts` | `object-kinds-workflow` |
| g8 | `agent-workspaces.skill_text.mention` | file | skill | agent | name | skill 문서 본문의 agent handle 단어(`skill_mention`) | g4와 같다 | hand_off | keep | hand_off | `agent-workspaces/objects.ts` | `object-export-copies` |
| g9 | `lophn-agent.agent-file.remote_apps` | file | agent | app | id(+ `machine`) | agent 정의 `remote_apps[].{machine, app, name}`(**다른 컴퓨터의 앱**을 가리킨다. 이 컴퓨터의 `apps`가 아니다) | **(구멍)** 아무도 안 정리한다. 정한 것 8의 원칙: 기록은 남기고 지워진 대상으로 보인다(`keep`). 대상이 이 기계에 없으므로 `find`는 id로 안 맞는다 | keep | keep | - | `lophn-agent/objects.ts` | `object-graph-holes` |

agent의 나머지(종류 자신의 `erase`와 commit 뒤 정리):

| 대상 | 하는 일 | code 자리 | 선언으로는 | task |
|---|---|---|---|---|
| 정의 file | `store.remove(loaded.slot)`. file이라 tx가 되돌아가도 되돌아오지 않는다 | `agents/commands.ts:384-386` | agent kind의 `erase` | `object-kinds-agent` |
| avatar 이미지 | `removeStaleImages` | `agents/commands.ts:387` | agent kind의 `erase` | `object-kinds-agent` |
| agent memory file | `<data>/agent-memory/<agt>.md`를 `deps.files.remove`로 지운다. 실패하면 이름 없는 고아 | `agents/commands.ts:388-396`, 자리 `agents/store.ts:102` | `ObjectCleanup(agent, "removed")`. `agent-memory-entries`가 표로 옮기면 사라진다 | `object-kinds-agent`, `agent-memory-entries` |
| MCP secret | `mcp.<agt>.*`·`mcp-oauth.<agt>.*`를 `secretStore.delete` | `wiring/agent-delete.ts:220-234` | `ObjectCleanup(agent, "removed")` | `object-kinds-agent` |
| 지운 session의 file | `eraseToolResults`와 rewind store `removeSession`(session마다) | `wiring/agent-delete.ts:236-240` | `ObjectCleanup(session, "removed")`. 15e와 같은 정리다 | `object-kinds-session` |
| 정리가 도는 길 | after_commit topic `agents.deleted-cleanup`을 쓰기 앞 처리기가 읽고, replay면 건너뛴다. **앱 지우기가 부른 agent 지우기의 topic은 앱 지우기의 writer가 읽지 않는다**(`apps-delete.ts`의 writer는 `appDelete`만 본다) | `wiring/agent-delete.ts:35,168-175,248-271` | `objects.changed` topic 하나 | `object-graph-run` |

### session이 대상

| # | name | 꼴 | from | to | by | table.column / place | 지금 하는 일(code 자리) | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| s1 | `lophn-agent.messages.session` 등 자식 열 | ledger | - | session | id | `messages`, `turns`, `tool_calls`+`tool_call_supplements`, `model_calls`+`model_call_supplements`, `reverts`·`revert_items`·`rewind_apps`·`rewind_files`·`checkpoints`, `session_compact_requests` | `DeleteSession`이 순서대로: `endSession`(도는 turn을 interrupted로 닫고 받은 call 닫기, 대기 request 취소, queue 비우기, `SessionEnded` 발행) → message 본문 blob 참조 → `deleteSessionReverts` → messages → `deleteSessionRecords`(tool call, model call, turn, 앱이 받은 call) → `session_compact_requests` → `sessions`(`session/commands.ts:395-430`, `lophn-agent/register.ts:314-326`) | cascade | - | - | `lophn-agent/objects.ts` | `object-kinds-session` |
| s2 | `router.agent_calls.receiver_session` | ledger | - | session | id | `agent_calls.receiver_session`(`from_app`이 있는 행만) | `deleteAppCallsReceivedBy`: 앱이 보낸 call의 답 글은 받은 session 기록과 같은 수명이라 같이 지운다(`router/store.ts:321-331`). agent가 보낸 call 행은 글이 없어 남는다 | cascade(앱 call만) | keep | - | `router/objects.ts` | `object-kinds-session` |
| s3 | `runs.runs.session` | ledger | - | session | id | `runs.session` | **(구멍)** 안 지운다. 정한 것 8: keep(기록은 남고 "지워진 session"으로 보인다) | keep | keep | - | `runs/objects.ts` | `object-graph-holes` |
| s4 | `jobs.job_runs.session` | ledger | - | session | id | `job_runs.session` | **(구멍)** 안 지운다. keep | keep | keep | - | `jobs/objects.ts` | `object-graph-holes` |
| s5 | `lophn-agent.annotation_refs.session_message` | ledger | - | session | id(`owner_id`는 message id) | `annotation_refs.owner_id`(`owner_kind = 'session_message'`) | `deleteSession`이 지우는 message의 annotation 참조는 따로 안 지운다(`annotation_refs`가 message를 가리키지만 session 지우기 순서에 `annotation_refs`는 없다). 확인 못 함 | (확인 못 함) | keep | - | `apps/objects.ts` | `object-kinds-session`(정함: 지울 때 읽어 본다) |
| s6 | `lophn-agent.sessions.workflow_origin` | ledger | session | workflow | name | `sessions.workflow_origin`의 `$.project`·`$.workflow` | 지움: 정리 없음(session은 그대로 남는다). 이름 바꿈: `renameLedger`가 `json_set`(`wiring/workflows.ts:906-912`) | keep | keep | follow | `workflows/objects.ts`(정함: 칸은 session 표지만 workflow를 아는 쪽이 적는다) | `object-kinds-workflow` |
| s7 | `lophn-agent.sessions.credentials` | ledger | session | provider_account | id | `sessions.credentials`(JSON `{ "<pvd>": { credential, source } }`) | session이 첫 turn 전에 고정한 provider 계정. 계정을 지워도 session은 남고 다음 turn이 그 계정이 없다는 오류로 멈춘다(roadmap 0.23.204) | keep | keep | - | `lophn-agent/objects.ts` | `object-kinds-accounts` |
| s8 | `lophn-agent.sessions.harness_account` | ledger | session | harness_account | id | `sessions.harness_account` | 0.23.204: 그 계정으로 연 session은 다음에 띄울 때 계정이 없다는 오류로 멈춘다(`harness-accounts/commands.ts:147-158`의 주석) | keep | keep | - | `lophn-agent/objects.ts` | `object-kinds-accounts` |
| s9 | `terminal-agents.session_store.harness_account` | file | session | harness_account | id | 터미널 coding session store(`terminal-agents/session-store.ts`)의 `harness_account` | s8과 같다. 다시 열 때 같은 계정 폴더로 띄운다 | keep | keep | - | `terminal-agents/objects.ts` | `object-kinds-accounts` |

session 보관은 `ArchiveSession`(`session/commands.ts:349-395`): `lifecycle = 'archived'`, `endSession(…, "archived")`가 turn을 닫고 `SessionEnded`를 낸다. 되살림 command는 없다. session이 대상인 참조는 보관 때 아무것도 하지 않는다.

### workflow가 대상

정의는 file이고 이름이 key다. 이름 바꿈은 `RenameWorkflow`(`workflows/service.ts:2540-2594`), 지움은 `DeleteWorkflow`(`:2597-2650`). 둘 다 memory route라 writer를 지나지 않고 ledger를 직접 연다(`wiring/workflows.ts`의 `renameLedger` `:875-930`, `deleteLedger` `:932-966`). 그 뒤 `updateLayoutOnRename`·`updateLayoutOnDelete`와 `WorkflowRenamed`·`WorkflowRemoved`(남지 않는 event).

| # | name | 꼴 | from | to | by | table.column / place | 지금 하는 일(code 자리) | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| w1 | `jobs.jobs.action.$.workflow` | ledger | job | workflow | name | `jobs.action`의 `$.project`·`$.workflow`(`$.kind = 'workflow_start'`) | 지움: job과 `job_runs`를 지운다(`wiring/workflows.ts:932-966`의 `deleteLedger`, `:953`). 이름 바꿈: `json_set(action, '$.workflow')`(`:894-904`). **중복**: `jobs/commands.ts:367-400`의 `eraseJobsOfWorkflow`·`renameJobsOfWorkflow`는 부르는 곳이 없다 | cascade | pause(project가 보관되면 `target_unavailable`) | follow | `jobs/objects.ts` | `object-kinds-workflow`(정함: 부르는 곳 없는 `jobs/commands.ts`판은 지운다) |
| w2 | `workflows.workflow_instances.workflow` | ledger | - | workflow | name | `workflow_instances.project`·`workflow` | 지움: 도는 instance는 `stopRecursive`로 멈추고 표는 **남긴다**(기록). 이름 바꿈: `UPDATE workflow_instances SET workflow = ?`(`wiring/workflows.ts:882`) | keep | keep | follow | `workflows/objects.ts` | `object-kinds-workflow` |
| w3 | `follow-ups.flow_sdk_reviews.workflow` | ledger | - | workflow | name | `flow_sdk_reviews.project`·`workflow` | 지움: `DELETE`(`:959`). 이름 바꿈: `UPDATE`(`:887`) | cascade | keep | follow | `follow-ups/objects.ts` | `object-kinds-workflow` |
| w4 | `lophn-agent.sessions.workflow_origin` | ledger | session | workflow | name | s6과 같은 줄 | s6 참조 | keep | keep | follow | `workflows/objects.ts` | `object-kinds-workflow` |
| w5 | `approvals.workflow_modes` | settings | - | workflow | name | `approvals.workflow_modes`의 key `<project id>/<workflow 이름>` | **(구멍)** 지움·이름 바꿈 둘 다 안 한다(roadmap 구멍). 정한 것 8: 지움은 cascade. 이름 바꿈은 (정함: 이름이 곧 key라 따라간다. 설정은 key를 바꿔 쓴다) | cascade | - | follow | `approvals/objects.ts` | `object-graph-holes`(workflow id를 주는 `object-kinds-workflow`가 key를 id로 옮기면 follow는 필요 없다) |
| w6 | `shell.workspace_layout.workflow` | file | - | workflow | name | `<data>/shell/workspaces/<workspace>.json`의 workflow desk·탭 key(`updateWorkspaceLayoutForWorkflowRename`·`…Delete`, `wiring/workflows-files.ts:517`) | 지움·이름 바꿈 둘 다 layout 파일을 고친다 | cascade | - | follow | `projects/objects.ts`(정함: layout 파일은 shell의 것이지만 고치는 code가 core `workflows-files.ts`라 workflow module이 선언한다) | `object-kinds-workflow` |
| w7 | `workflows.workflow_yaml.participants.credential` | file | workflow | provider_account | name(id, id 앞머리, label, email 가운데 무엇이든) | `workflow.yaml`의 `participants.<key>.credential`·`steps.<key>.credential`(`workflows/values.ts:90`) | 정리 없음. 0.23.204의 roadmap: 이름 참조라 계정 이름·지움에 조용히 어긋난다 | hand_off | keep | hand_off | `workflows/objects.ts` | `object-accounts-impact` |
| w8 | `workflows.workflow_yaml.participants.harness_account` | file | workflow | harness_account | name(위와 같다) | `workflow.yaml`의 `participants.<key>.harness_account`·`steps.<key>.harness_account`(`workflows/values.ts:91`) | w7과 같다 | hand_off | keep | hand_off | `workflows/objects.ts` | `object-accounts-impact` |

### artifact가 대상

지움은 `artifacts.delete`(memory route, `projects/artifacts/mod.ts:260-275`)가 `deleteArtifactFolder`로 폴더를 지울 뿐이다. 이름 바꿈은 없다.

| # | name | 꼴 | from | to | by | table.column / place | 지금 하는 일(code 자리) | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| r1 | `apps.annotation_batches.artifact` | ledger | annotation | artifact | name | `annotation_batches.artifact`(`target_kind = 'artifact'`, `app`·`project` 중 하나가 같이 있다) | **(구멍)** artifact를 지워도 남는다. 정한 것 8: cascade | cascade | keep | - | `apps/objects.ts` | `object-kinds-job-artifact` |
| r2 | `workflows.flow.artifact_calls` 등 | file | workflow | artifact | name | `flow.ts`와 skill 본문에 artifact 이름이 나온 것(`flow_literal`, `skill_mention`) | 정리 없음. 영향 조회가 보이고 follow-up을 쓴다(`workspace-reader.ts:1380-1410`) | hand_off | keep | - | `workflows/objects.ts` | `object-kinds-job-artifact` |

### project가 대상

project는 지울 수 없고(`project.archive`·`project.unarchive`만) 이 계획이 그것을 바꾸지 않는다. 보관에 쉬는 줄:

| # | name | 꼴 | from | to | by | place | 지금 하는 일 | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| p1 | `jobs.jobs.action.$.project` | ledger | job | project | id | `jobs.action`의 `$.project`(`workflow_start`)와 `$.agent_workspace.id`(`kind = 'project'`) | project가 보관되면 `target_unavailable`(`jobs/ports.ts:76-100`, `wiring/jobs-registration.ts:175`) | block(정함: project는 지울 수 없다) | pause | - | `jobs/objects.ts` | `object-graph-archive` |
| p2 | `approvals.permission_rules.projects` | settings | - | project | id | `approvals.permission_rules.projects.<prj>` | project가 지워지지 않아 정리 경로가 없다 | keep(정함: 지움이 없다) | keep | - | `approvals/objects.ts` | (없음) |

그 밖에 project id를 담는 칸(지움이 없어 정책 선언이 필요 없다): `sessions.project`, `annotation_batches.project`, `follow_up_items.workspace_id`(`workspace_kind = 'project'`), `workflow_instances.project`, `flow_sdk_reviews.project`, `lophn-agent.call_policy`의 `private[]`·`workspaces[]`(`kind: "project"`). `object-graph-holes`의 check가 선언 없는 칸으로 잡을 때 `block`이나 `keep`으로 한 줄씩 적는다.

### skill 배포 (앱의 skill을 어디에 놓았다는 기록)

배포 기록은 네 자리에 있다(`wiring/skill-deploy.ts:1-3`). 값은 모두 `{ app, skill }` 목록이고 `app`은 앱 id다. 앱 지우기의 `strip`(`:495-545`)이 모든 자리를 돌며 `one.app !== app`으로 거른다. **보관하면 사본만 지우고 기록은 둔다**(`provided && !archived`, `:336`). skill 이름은 id가 아니라 key 글자다. 이 네 줄이 `object-export-copies`가 "원본의 사본" 참조 하나로 모을 것이다.

| # | name | 꼴 | from | to | by | table.column / place | 지금 지울 때 하는 일 | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| d1 | `lophn-agent.extensions.deployed_skills.global` | settings | - | app | id | `lophn-agent.extensions.deployed_skills`(`lophn-agent/extensions/settings.ts:42`) | `strip`의 `global` 층(`skill-deploy.ts:165-170,183-195,528-545`) | cascade | keep(사본만 지운다는 뜻이 아니라 기록은 둔다) | - | `lophn-agent/objects.ts` | `object-graph-app-delete`(앱 지우기가 부르는 `strip`을 선언으로), `object-export-copies` |
| d2 | `terminal-agents.deployed_skills.harness` | settings | - | app | id | `coding-agent.deployed_skills`(`protocol/lophn-agent/skill-settings.ts:26`). 사본은 `lophn harness sync-skills`가 harness 폴더에 쓴다(`terminal-agents/skill-sync.ts`) | `strip`의 `harness` 층. 사본 file은 다음 `sync-skills`가 지운다(확인 못 함) | cascade | keep | - | `terminal-agents/objects.ts` | `object-graph-app-delete`, `object-export-copies` |
| d3 | `agent-workspaces.extensions_json.deployed_skills` | file | project 또는 app 또는 Home | app | id | `<workspace data 폴더>/extensions.json`의 `deployed_skills`(`PROJECT_LAYER.extensionsFile`, Home 포함) | `strip`의 `workspace` 층: `{ workspace: null }`(Home), 모든 project, 모든 앱을 돈다 | cascade | keep | - | `agent-workspaces/objects.ts`(**계약 바꾸기 요청 1**: Home은 kind가 아니라 `FileReference.from`에 못 둔다) | `object-graph-app-delete`, `object-export-copies` |
| d4 | `lophn-agent.agent-file.deployed_skills` | file | agent | app | id | agent 정의 file의 `deployed_skills`(`writeAgentDeployedSkills`) | `strip`의 `agent` 층: 모든 agent를 돈다 | cascade | keep | - | `lophn-agent/objects.ts` | `object-graph-app-delete`, `object-export-copies` |

### 계정이 대상 (0.23.204)

| # | name | 꼴 | from | to | by | place | 지금 하는 일(code 자리) | on_delete | on_archive | on_rename | 선언할 file | task |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| c1 | `lophn-agent.provider_credential_model_blocks.credential` | ledger | - | provider_account | id | `provider_credential_model_blocks.credential` | `RemoveProviderCredential`·`DisconnectProvider`가 같은 tx에서 지운다(`providers/commands.ts:557-563,596-604`) | cascade | keep | - | `lophn-agent/objects.ts` | `object-kinds-accounts` |
| c2 | `secrets.provider_secret` | settings(secret) | - | provider_account | id | secret `provider.<crd>.*`(token 포함, `removeProviderTokens`) | commit 뒤 쓰기 앞 처리기가 지운다. replay면 건너뛴다(다시 이은 provider 값을 안 지우려고)(`providers/login.ts:794-845`) | cascade | - | - | `lophn-agent/objects.ts`(`ObjectCleanup`) | `object-kinds-accounts` |
| c3 | `lophn-agent.sessions.credentials` | ledger | session | provider_account | id | s7과 같은 줄 | s7 | keep | keep | - | `lophn-agent/objects.ts` | `object-kinds-accounts` |
| c4 | `workflows.workflow_yaml.participants.credential` | file | workflow | provider_account | name | w7과 같은 줄 | w7 | hand_off | keep | hand_off | `workflows/objects.ts` | `object-accounts-impact` |
| c5 | `harness-accounts.account_folder` | file | - | harness_account | id | `<data>/harness-accounts/<harness>/<hac>/`(폴더, 공유 link는 하나씩 unlink), macOS Keychain 항목(`claudeKeychainServices`) | `RemoveHarnessAccount` 쓰기 앞 처리기가 순서를 정한다: 그 계정으로 도는 CLI가 있으면 `conflict` `profile_in_use`(= block) → active면 기본 로그인으로 내림(`UseHarnessAccount`) → 폴더 지움 → Keychain → 레지스트리 행(`harness-accounts/sign-in.ts:415-455`, `wiring/harness-accounts.ts:136-165`) | block(도는 process가 잡고 있을 때) 뒤 cascade | - | - | `harness-accounts/objects.ts` | `object-kinds-accounts` |
| c6 | `lophn-agent.sessions.harness_account` | ledger | session | harness_account | id | s8과 같은 줄 | s8 | keep | keep | - | `lophn-agent/objects.ts` | `object-kinds-accounts` |
| c7 | `terminal-agents.session_store.harness_account` | file | session | harness_account | id | s9와 같은 줄 | s9 | keep | keep | - | `terminal-agents/objects.ts` | `object-kinds-accounts` |
| c8 | `workflows.workflow_yaml.participants.harness_account` | file | workflow | harness_account | name | w8과 같은 줄 | w8 | hand_off | keep | hand_off | `workflows/objects.ts` | `object-accounts-impact` |

계정 쪽에서 **계약의 꼴로 적을 수 없는 것**: harness 계정 폴더 하나를 지우는 일이 "block 걷기 → 도는 process 확인 → 기본 계정으로 내림 → 폴더 지움 → Keychain"의 순서 있는 외부 일이다. block은 tx 안의 `find`가 아니라 process(`inUse`)를 보아야 한다. `ObjectCleanup`은 commit 뒤라 "지움을 막는" 쪽에 맞지 않는다. 지금의 쓰기 앞 처리기(`sign-in.ts:remove`)가 하는 일이다(계약 바꾸기 요청 2).

### memory (agent memory → object)

roadmap 모양 5(`agent-memory-entries`)가 새 표를 만든다. 지금은 file이고 참조는 글 안의 id다. 항목마다 가리키는 object를 칸으로 적게 되고 그 칸이 참조 줄이 된다.

| 항목 | 지금 | 이 계획 후 | task |
|---|---|---|---|
| file 셋의 소유 | Home `memory.md`(global), workspace마다 `<workspace data 폴더>/memory.md`, 사람이 만든 agent마다 `<data>/agent-memory/<agt>.md`(`agent-workspaces/workspace/data-folder.ts:38-52`, `agents/store.ts:102`). 각각 8 KiB(`MEMORY_MAX_BYTES`) | 항목 표 하나. 범위(global, workspace, agent)는 칸 | `agent-memory-entries` |
| 앱 지우기와의 관계 | 앱 workspace의 memory.md는 앱 폴더(`<data>/apps/<id>/`)와 같이 지워진다(15c). 다른 workspace의 memory에 적힌 그 앱 줄은 남고 다음에 읽는 agent가 지운다(roadmap) | 항목의 `memory_entry → app` 참조(정책 둘: 그것만 가리키면 같이 지움, 다른 것도 가리키면 남김) | `agent-memory-entries` |
| agent 지우기와의 관계 | `agent-memory/<agt>.md`를 tx 안에서 지운다(위 agent 표) | 같은 tx에서 항목을 지운다 | `agent-memory-entries` |
| 지우기 미리 보기 | memory를 읽지 않는다 | "memory 항목 몇 개가 이것을 가리킨다" | `agent-memory-entries` |

## 같은 일이 두 번 적힌 곳

| 일 | 둘 | 어느 쪽이 도나 | 지울 쪽 |
|---|---|---|---|
| session 지우기 순서 | `session/commands.ts:395-430`(`DeleteSession`)과 `wiring/agent-delete.ts:61-92`(`eraseSessionDirectly`) | 앞은 사람 자격, 뒤는 agent 자격이 `deleteSession`을 `tx.call`하면 `forbidden`이라 갈린다 | `object-kinds-session`이 하나로, `object-kinds-agent`가 중복을 지운다 |
| agent의 job 지우기 | `wiring/agent-delete.ts:135-166`과 `jobs/commands.ts:336-364`(부르는 곳 없음) | 앞이 도는 쪽. 뒤는 `jobs/mod.ts`가 export만 한다 | `object-kinds-agent` |
| workflow의 job 지우기·이름 바꾸기 | `wiring/workflows.ts:874-966`(SQL 직접)와 `jobs/commands.ts:367-400`(`eraseJobsOfWorkflow`·`renameJobsOfWorkflow`, 부르는 곳 없음) | 앞이 도는 쪽 | `object-kinds-workflow` |
| 앱 지우기가 agent 지우기를 부름 | `tx.call(agentDelete)`(`apps-delete.ts:88-93`)가 `agent.delete`의 commit 뒤 정리를 안 부른다 | 앱 지우기의 writer가 `appDelete`만 읽는다. agent의 secret·tool 결과 file 정리는 앱 지우기 때 안 돈다(세션 file은 `cleanFiles`가 따로 지운다) | `object-kinds-agent`(정함: 그래프가 한 `objects.changed` topic으로 읽으면 어느 command가 지웠든 같이 돈다) |

## process 안 표

object id를 key로 드는 core·shell main의 표와 timer. roadmap "구멍"의 "지워도 process에 남는 상태"와 `SessionEnded`·`AppRemoved`를 듣는 곳을 code로 확인한 것이다. 선언은 `ctx.objects.owned(kind, { drop })`(core)이거나 shell main이 `ObjectRemoved`를 받는 구독이다.

| # | 표 | 자리 | key | 지금 누가 비우나 | 옮기는 task |
|---|---|---|---|---|---|
| m1 | `desired`(`Map<app, DesiredApp>`) | `core/apps/control.ts:416` | 앱 id | 앱 지우기 commit 뒤 `appsControl.forget(app)`이 `desired.delete`(`:956`). 보관하면 reconcile이 다시 만든다 | `object-graph-process-state`(앱 지우기가 부르는 `forget` 줄을 이것이 대신한다) |
| m2 | 앱 view 표 `entries`(`Map<string, ViewEntry>`) | `core/apps/views/table.ts:92` | view key(앱 id 포함) | 지운 앱의 view를 비우는 code를 못 찾았다(roadmap 구멍) | `object-graph-process-state` |
| m3 | 앱 process 감독의 표: `memories`, `credentials`, `bundleHashes`, `tails`, `waiting`, `logFiles`, `startChangesets`와 timer·log handle | `core/main/app-supervisor/assembly.ts:328-345` | 앱 id 또는 자식 nonce | nonce별 표는 자식이 끝나면 지운다(`:331-332` 주석). 앱 id별 표(`logFiles`, `memories`)는 앱이 지워져도 남는다(roadmap 구멍) | `object-graph-process-state` |
| m4 | socket 자리 `slots`(`Map<app, number>`, 64개가 끝) | `core/main/app-supervisor/main.ts:63-72` | 앱 id | 돌려주는 code가 없다. 지운 앱까지 합쳐 64번째 앱부터 뜨지 못한다 | `object-graph-process-state`(이슈 `app-socket-slot-never-released`) |
| m5 | preview slot `slots`(`Map<string, AppSlot>`)과 `live` | `core/apps/preview/launcher.ts:169`, `service.ts:189` | 앱 id | 앱 지우기 tx 앞에서 `stopPreview`가 멈춘다(`apps-delete.ts:145-161`). 표를 비우는 것은 launcher가 한다(확인 못 함) | `object-graph-process-state` |
| m6 | activation의 `preparedBackups`, `lastKeys` | `core/apps/releases/activation/assembly.ts:183,185` | `<app>/<attempt>`, 앱 id | 시도 안에서만 쓴다. 앱을 지우면 `lastKeys`가 남는다(roadmap 구멍) | `object-graph-process-state` |
| m7 | folder 교환 상태(`forget`) | `wiring/folder.ts:2272-2273` | 앱 id | `AppRemoved`를 듣고 `forget(app)` | `object-graph-process-state`(`ObjectRemoved`로) |
| m8 | question waits | `wiring/approvals.ts:463-476`, `core/lophn-agent/tools/questions` | session id | `SessionEnded`를 듣고 `waits.cancel(session)`, `service.cancelTurnRequests`, `sessionGrants.clear` | `object-kinds-session` 또는 `object-graph-process-state`(정함: `SessionEnded`는 그대로 두므로(brief) 이 세 줄은 옮기지 않고 두는 쪽이 지금 계약에 맞다. 지움이 계기인 줄만 `owned`로) |
| m9 | wait 목록 `active` | `wiring/waits.ts:142,365-380` | wait의 session | `SessionEnded`를 듣고 그 session의 wait를 `stopped`로 푼다 | 위와 같다 |
| m10 | input request의 `held`(`Map<session, string[]>`) | `wiring/input-request.ts:138-150` | session id | `SessionEnded`를 듣고 `secretStore.release(values)` | 위와 같다 |
| m11 | host queue의 탭 표 | `wiring/host-queue.ts:1552-1556`(`handlers.ended(session)`) | session id | `SessionEnded` | 위와 같다 |
| m12 | run 정산 | `wiring/runs.ts:395-410` | session id | `SessionEnded`(이유 `archived`·`deleted`)에서 `service.sessionEnded` | 위와 같다 |
| m13 | 터미널 coding tracker entry | `terminal-agents/tracker.ts:842-852` | session id | `SessionEnded`에서 `drop(entry)`와 상태 초기화 | 위와 같다 |
| m14 | attention presence | `wiring/attention.ts:97`, `attention/mod.ts:85` | session id | `SessionEnded` | 위와 같다 |
| m15 | shell main의 앱 view와 browser 저장소(`clearStorage`) | `shell/main/desktop/wiring/app-views.ts:403-407,445-448` | 앱 id(+ 기계 id) | `AppRemoved` | `object-graph-app-delete`(`ObjectRemoved`로 바꾼다) |
| m16 | shell main의 layout 파일과 전역 float 파일 | `shell/main/desktop/wiring/layout.ts:47-53` | 앱 id | `AppRemoved`에서 `workspaceStore.remove(app)`·`globalFloats.removeApp(app)` | `object-graph-app-delete` |

`SessionEnded`를 듣는 곳(m8~m14)은 session이 **더 돌지 않게 된** 것(보관, 지움, exited, lophn_stopped)을 듣는다. 지움만이 아니라 보관도 계기라 `ObjectRemoved`로 옮기면 의미가 어긋난다(brief의 정한 것). 이 줄들은 `SessionEnded`를 그대로 듣게 두고, **지움이 계기인** object id 표(m1~m7)만 `owned`로 옮긴다.

## `AppRemoved`를 듣는 곳

| # | 듣는 곳 | 하는 일 | code 자리 |
|---|---|---|---|
| l1 | core `wiring/folder.ts` | `forget(app)`: 그 앱의 폴더 교환 상태(export 예약, held, 따라가기 상태)를 잊는다 | `wiring/folder.ts:2257-2273` |
| l2 | shell main `desktop/wiring/layout.ts` | 그 앱 workspace의 layout 파일(`workspaceStore.remove`)과 전역 float 파일(`globalFloats.removeApp`)을 지운다. 이 컴퓨터의 core가 보낸 event만 받는다 | `layout.ts:47-53` |
| l3 | shell main `desktop/wiring/app-views.ts`(이 컴퓨터) | `clearStorage(event.subject, null)`: 그 앱의 browser 저장소 partition을 비운다 | `app-views.ts:403-407` |
| l4 | shell main `app-views.ts`(다른 기계) | 명단의 다른 컴퓨터마다 `ctx.machines.watch(machine, APP_VIEWS_WATCHER, [{ types: ["AppViewEvent", "AppRemoved"] }])`를 걸어 그 기계가 보낸 `AppRemoved`로 `clearStorage(event.subject, machine)`: 이 컴퓨터에 둔 그 기계 partition만 비운다 | `app-views.ts:410-448` |
| l5 | renderer `global-floats.tsx` | 열린 전역 float 중 그 앱의 `app_panel`·`app_screen`과 그 앱 workspace에서 온 탭을 닫는다. `from?.machine === undefined`·`item.tab.machine === undefined`로 이 컴퓨터 것만(다른 기계의 같은 앱 id는 그 기계의 것) | `shell/renderer/shell/global-floats/global-floats.tsx:241-262` |

`protocol/remote/allowlist.ts:787`이 `AppRemoved`를 다른 컴퓨터로 보내는 allowlist에 둔다(l4가 받는 길). `ObjectRemoved`의 allowlist 줄은 lead가 더한다.

`WorkflowRemoved`·`WorkflowRenamed`(같은 종류의 신호. subject가 project id): 듣는 곳은 renderer `workspace-window.tsx:1134-1160`과 `desk-model.ts:1757,1857`뿐이다. `ObjectRemoved`(kind `workflow`)가 대신하지만 `WorkflowRenamed`는 이름 바꿈이라 신호 하나로 못 옮긴다(계약 2: 신호는 지움에만 난다). 이름 바꿈 신호는 `object-kinds-workflow`가 정한다.

## 계약 바꾸기 요청 (조사하다 계약 1~8로 적을 수 없는 것)

1. **Home workspace가 가리키는 쪽인 file 참조.** `FileReference.from`은 `ObjectKind`인데, skill 배포 기록의 한 자리인 `<data>/home/extensions.json`(Home의 `deployed_skills`)과 Home의 `memory.md`는 Home이 kind가 아니라 `from`에 둘 수 없다. 해결 후보(추천): Home의 `extensions.json`은 `settings`에 가깝게 취급해 `SettingsReference`로 선언한다(값을 읽고 쓰는 길이 `settings`와 다르므로 `read`·`write`를 `SettingsReader`가 아니라 file 길로 받는 새 꼴이 필요하다). 지금은 d3의 Home 줄을 선언에서 빼고 `strip`이 하는 대로 둔다. `object-export-copies`가 정할 일이다.
2. **block이 process 상태를 본다.** harness 계정 지움의 `profile_in_use`는 tx 안의 `find`가 아니라 도는 process(`deps.layout.inUse`)를 본다. `ObjectKindDeclaration`에 tx 밖 `blockers(id): Promise<string[]>`가 없다. 지금의 쓰기 앞 처리기(`sign-in.ts:415-455`)가 하는 일을 그대로 둘지(추천: `object-kinds-accounts`가 쓰기 앞 처리기를 그대로 두고 그래프는 레지스트리 행과 참조만 맡는다), 계약을 넓힐지 `object-kinds-accounts`가 정한다.
3. **file 참조의 `find`가 글 검색이다.** `flow_literal`과 `skill_mention`은 `flow.ts`와 skill 본문을 글자로 찾는다. `FileReference.find`는 `q: Query`(ledger 읽기)만 받아 file을 못 읽는다. file에 사는 kind의 선언은 file을 닫아 쥔 factory로 만든다는 계약 7이 이것을 푼다(`workflowObjects({ files })`). 그래서 계약 바꾸기는 아니고, factory가 `find` 안에서 file을 읽는다는 것을 못박는다.
4. **지움에 command가 없는 kind.** release, annotation은 앱 지우기가 유일한 길이다. `lifecycle: []`로 선언하면 `objects.remove`가 `invalid_input`으로 막아야 한다(`object-graph-run`이 정한다).

## 정한 것

문서에 답이 없어 정해 적은 줄은 17개다. 각 줄에 이유와 같이 달려 있다.
