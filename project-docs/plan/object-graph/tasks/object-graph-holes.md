# object-graph-holes

정책이 비어 있던 참조를 roadmap 정한 것 8의 원칙(기록은 남기고 "지워진 대상"으로 보인다. 설정과 배치처럼 대상 없이는 뜻이 없는 것은 같이 지운다)으로 선언해 메우고, 선언 전체로 "대상이 없는 참조"를 걷는 고아 찾기와, 선언 없이 다른 object의 id를 담는 칸을 잡는 check를 더한다.

- 단위: object-graph (wave 3)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/object-graph/{declare.ts,ports.ts,main.ts}` (고아 찾기에 쓰는 선택 칸 둘을 더한다. 옛 칸은 그대로), `packages/core/object-graph/{orphans.ts,orphans_test.ts}` (새 file)
  - `packages/core/main/daemon/wiring/object-graph.ts` (기동 뒤 고아 찾기)
  - `packages/core/config/object-references.ts` (wave 0이 만든 file. 단축키의 앱 panel, `sync.app_policies`, `lophn-agent.call_policy`를 더하고 다섯 줄에 고아 찾기 칸을 단다)
  - `packages/core/approvals/{objects.ts,objects_test.ts}` (새 file. 권한 규칙의 `app_tool`, `approvals.workflow_modes`)
  - `approvals.workflow_modes`의 key를 workflow id로: `packages/core/approvals/permission-rules/settings.ts`(설명), `packages/core/main/daemon/wiring/{workflows.ts,jobs.ts,jobs-registration.ts,setting-declarations.ts}`(읽는 곳 셋과 data step 등록), `packages/core/main/daemon/wiring/{workflow-modes-step.ts,workflow-modes-step_test.ts}`(새 file. 옛 key를 옮기는 data step), `packages/shell/renderer/workspace/{source.ts,core-source.ts,fake-source.ts}`, `packages/shell/renderer/workflow/use-workflow.ts`(쓰는 곳)
  - `packages/core/lophn-agent/session/objects.ts` (`sessions.opened_by_app`·`called_from_id`는 남긴다)
  - `packages/core/apps/annotations/{objects.ts,objects_test.ts}` (artifact를 지우면 거기 단 annotation은 같이 지운다)
  - `packages/core/runs/objects.ts` (새 file. session을 지워도 `runs.session`은 남는다), `packages/core/jobs/objects.ts` (`job_runs.session`은 남는다)
  - `packages/core/main/daemon/wiring/{apps-delete.ts,lophn-agent-session.ts}` (정리 등록 둘에 고아 찾기 칸을 단다)
  - `packages/core/main/daemon/object-declarations_test.ts` (새 file. 빠진 선언을 잡는 check)
- 읽을 것:
  - architecture: `project-docs/architecture/settings.md`, `keybindings.md`, `approval.md`, `folder-sync.md`(`sync.app_policies`), `run.md`, `annotation.md`, `agent-call.md`
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "구멍", 모양 2 "고아 찾기"·"빠진 선언을 check가 잡는다"(protocol zod의 `idSchema` 표시는 되고, ledger 표와 설정은 선언이 먼저다), 정한 것 4·8
  - 조사: `project-docs/plan/object-graph/references.md`의 14f~14i, s3, s4, r1, g9, w5, "위 표에 들지 않는 앱을 가리키는 ledger 칸"
  - boundary·module: `boundary-catalog.yaml`의 `config`, `approvals`, `runs`, `jobs`, `agent-sessions`, `object-graph`, `module-catalog.yaml`의 `packages/core/object-graph`(바닥), AGENTS.md "속도"(소스를 글로 읽는 test는 쓰지 않는다), "호환성"(ledger 밖 file은 소유 wiring의 `dataSteps`)
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴(`LedgerReference.table`·`column`, `SettingsReference.key`·`find`·`remove`, `ObjectCleanup`), `packages/core/main/daemon/object-declarations.ts`의 `OBJECT_DECLARATIONS`, `object-graph-run`의 실행(`createObjectGraphMain`, `createObjectGraphRead`, 다시 하기 `RETRY_DELAYS_MS`, log `cleanup_gave_up`), wave 0의 `CONFIG_OBJECT_REFERENCES`와 정리 `apps.folder`·`lophn-agent.session.files`, `object-kinds-job-artifact`의 annotation kind와 `apps.annotation_batches.artifact`, `object-kinds-workflow`의 workflow kind(`wfl_` id)와 `workflow.yaml`의 id 칸(읽는 함수 이름은 `object-kinds-workflow`가 정한 것을 쓴다).
  - 내놓는 것(꼴은 옛 것 옆에 더한다):
    - `SettingsReference.targets?(settings: SettingsReader): readonly string[]` — 그 설정이 지금 담은 `to` kind의 id. 이 컴퓨터의 object id만 담는 것이 확실한 참조만 단다.
    - `ObjectCleanup.orphans?(): Promise<readonly string[]>` — 그 정리의 자리에 남아 있는 id(폴더 이름 등). 그 kind의 id 꼴인 것만 낸다.
    - 기동 뒤 고아 찾기(`object-graph-run`의 다시 하기가 놓친 것, 기동 사이에 끊긴 정리), 빠진 선언을 잡는 test(`npm run check`의 test 단계에서 돈다).
- 등록할 것(lead가 고친다): `packages/core/main/daemon/object-declarations.ts`(`RUNS_OBJECTS`, `APPROVALS_OBJECTS`. 이름은 이 task가 정한다), data step `approvals.workflow-modes-by-id`가 `object-kinds-workflow`의 workflow id data step 뒤에 도는지(`WIRINGS` 순서), `project-docs/flows/`(test file 다섯, 기동 고아 찾기 `system:` 줄, data step 줄, 앱 지우기 `app-delete`의 commit 뒤 설정 step에 넷 더하기).

## 할 일

조사(2026-11-29)가 references.md와 다르게 본 것: 권한 규칙 `app_tool`의 pattern 앞부분은 앱 **id**다(`approvals/gate/judge.ts:98,206`이 `${call.app}/${call.tool}`을 맞추고 `call.app`은 `app.tools` read를 앱 id로 부른 결과, `lophn-agent/tools/app-tool/command.ts:198,230`). 그래서 14h는 `by: "id"`이고 이름 바꿈 정책이 필요 없다. `approvals.workflow_modes`의 key는 `<project id>/<workflow 이름>`이고 `object-kinds-workflow` 뒤에도 그대로다(그 brief 82줄). `remote_apps`(g9)는 다른 컴퓨터의 앱이고 core는 그 앱이 지워진 것을 알 길이 없다(core에는 다른 기계의 `AppRemoved`를 듣는 곳이 없다. `app-toolkit`이 닿지 않는 앱을 `unreachable`로 보인다). 근거: roadmap 정한 것 8, 모양 2.

1. 꼴에 선택 칸 둘을 더한다(계약 "내놓는 것"). `packages/core/object-graph/declare.ts`의 `SettingsReference`에 `targets?`, `ports.ts`의 `ObjectCleanup`에 `orphans?`. 주석은 "기동 뒤 고아 찾기가 부른다. 이 컴퓨터의 id만, 그 kind의 id 꼴만 낸다"다. 있는 칸과 run의 실행은 바꾸지 않는다. 근거: roadmap 모양 2 "고아 찾기"(선언을 다 알므로 대상이 없는 참조를 한 번에 찾는다).
2. `packages/core/object-graph/orphans.ts`: `sweepOrphans(deps): Promise<{ settings: number; cleanups: number }>`. deps는 `registry`, `read<T>(fn: (q: Query) => T): Result<T>`(ledger 읽기 한 번), `settings: SettingsReader`, `settingsUpdate`, `cleanups`(kind마다 `on: "removed"` 정리 목록), `log`. 근거: run의 정한 것 6(기동 사이의 것은 고아 찾기가 걷는다), 이 계획 README(고아 찾기는 기동 때 돈다, 명령은 열지 않는다).
   - 후보 모으기: registry에 kind 선언이 있는 `to`의 설정 참조 가운데 `targets`가 있는 것마다 `targets(settings)`, 선언된 kind의 정리 가운데 `orphans`가 있는 것마다 `await orphans()`(던지거나 실패하면 log만 남기고 그 정리는 건너뛴다).
   - 상태 보기: 후보 id를 한 번의 `read` 안에서 `createObjectGraphRead(q, registry).state({ kind, id })`로 본다. `read`가 실패하면 아무것도 치우지 않고 log `orphans_not_read`로 끝난다. `"missing"`인 것만 고아다.
   - 치우기: 고아 object마다 그 kind의 설정 참조의 `remove(settings, id)`를 모아 한 번 `settingsUpdate`(run의 정한 것 8과 같다), 그 kind의 정리 가운데 `orphans`가 그 id를 낸 것만 `run(id)` 한 번(다시 하기에 올리지 않는다. 실패는 log `orphan_cleanup_failed`). 끝에 log `orphans_swept`(수).
   - `ObjectRemoved`는 내지 않는다: 지움은 이미 일어났고 신호는 그때 났다.
3. `packages/core/object-graph/main.ts`: `createObjectGraphMain`이 내는 것에 `sweepOrphans(read)`를 더한다(등록된 정리와 deps의 `settings`·`settingsUpdate`·`log`로 2를 부른다). `ObjectGraphMain`(ctx.objects)에는 더하지 않는다. `packages/core/main/daemon/wiring/object-graph.ts`의 wiring이 `afterReady`에서 `built.sweepOrphans((fn) => ledgerSnapshot(ctx.ledgerPath, (lookup) => fn(lookup.sql)))`를 기다리지 않고 부른다(실패는 log. `ledgerSnapshot`은 `lophn-agent/session/rewind/files.ts:64`). 근거: `wiring/context.ts`의 수명(`afterReady`를 기다리면 control의 ready가 늦다, `wiring/projects.ts:369`), 본보기 `wiring/lophn-agent-session.ts:156-177`(기동 뒤 `sweepRewind`).
4. 고아 찾기 칸을 단다. 근거: 1의 계약(이 컴퓨터의 id만).
   - `wiring/apps-delete.ts`의 정리 `apps.folder`: `orphans`는 `<root>/apps/`의 폴더 이름 가운데 앱 id 꼴(`idSchema("app")`)인 것(`appFolder`는 꼴이 아니면 던진다). 조사로는 앱 행보다 먼저 `apps/<id>/`를 만드는 길이 없다(folder take-in은 `appCreate`로 행을 먼저 만들고 임시 bundle은 `<root>/folder-tmp/`에 둔다). 다른 길을 찾으면 그 폴더를 빼는 조건을 적고 보고한다.
   - `wiring/lophn-agent-session.ts`의 정리 `lophn-agent.session.files`(wave 0·`object-kinds-session`이 등록한 이름 그대로): `orphans`는 `<root>/tool-results/`(`TOOL_RESULTS_FOLDER`, `protocol/lophn-agent/tool-results.ts`)의 session id 꼴 폴더 이름. 되돌리기 저장소는 기동 때 `sweepRewind`가 이미 걷는다.
   - `config/object-references.ts`의 wave 0 다섯 줄(quick launch, app launch, sidebar panels off, tray off, tray order)에 `targets`: 설정 값에 든 앱 id 꼴 값. 각 설정의 schema에 다른 컴퓨터의 앱을 담는 칸(machine)이 없는지 보고 단다(지금 `shell-settings.ts`에 machine 칸은 없다).
5. 설정 참조의 구멍을 메운다(정한 것 8: 앱을 지우면 단축키·sync 정책·권한 규칙·call 정책의 그 앱 줄은 지운다). 모두 `to: "app"`, `by: "id"`, `on_delete: "cascade"`, `remove`는 바뀌는 것이 있을 때만 `{ key, action: "set", value }` 한 줄이다. 근거: 지금 `cleanSettings`의 꼴(wave 0이 `config/object-references.ts`로 옮겼다), references.md 14f~14i.
   - `config/object-references.ts`:
     - `config.shell.keybindings.app_panel`(`shell.keybindings`, `shell-settings.ts:332`): `mac`·`other` 안 key가 `app.panel:<id>:`로 시작하는 것(`APP_PANEL_ID`, `protocol/shell/keybindings.ts:999`). `targets`는 그 key의 앱 id.
     - `folder.sync.app_policies`(`shell-settings.ts:542-549`): key가 그 앱 id인 줄. slug로 적힌 key(`appSyncOverride`가 slug도 읽는다, `wiring/folder.ts:279-285`)는 `remove`가 알 수 없어 남긴다(정한 것 2). `targets`는 앱 id 꼴인 key만.
     - `lophn-agent.call_policy.app`(`callPolicySetting`, `config/setting-declarations.ts:19`): `private[]`에서 `{kind: "app", id}`를 빼고, `workspaces[]`에서 `from`이나 `to`가 그 앱인 줄을 뺀다. `targets`는 두 자리의 앱 id.
   - `approvals/objects.ts`(새 file, `export const APPROVALS_OBJECTS: ObjectDeclarations`):
     - `approvals.permission_rules.app_tool`(`approvals/permission-rules/settings.ts`): `global[]`과 `projects.<prj>[]`에서 `category: "app_tool"`이고 `pattern`이 `<id>/`로 시작하는 규칙을 뺀다. `targets`는 두지 않는다(정한 것 3).
     - `approvals.workflow_modes`(`to: "workflow"`, `by: "id"`): 6이 key를 workflow id로 옮긴 뒤 그 key를 뺀다. `targets`는 `wfl_` 꼴 key.
6. `approvals.workflow_modes`의 key를 workflow id로 옮긴다(roadmap 모양 4 "이름으로 가리키지 않는다", 정한 것 8 "workflow를 지우면 그 workflow의 승인 mode 설정은 지워진다"). 값(참가자 key → mode)은 그대로다.
   - 읽는 곳 셋: `wiring/workflows.ts:1075`, `wiring/jobs.ts:591`, `wiring/jobs-registration.ts:195`의 `` [`${project}/${workflow}`] ``를 workflow id로(`object-kinds-workflow` 뒤 세 자리에는 workflow id가 있다. 없으면 그 자리가 쓰는 정의 읽기에서 얻는다).
   - 쓰는 곳: renderer `workspace/source.ts`(534-545)의 `readWorkflowModes(project, workflow)`·`saveWorkflowModes(project, workflow, modes)`를 `(workflowId)`·`(workflowId, modes)`로, `workspace/core-source.ts`(568-593)와 `fake-source.ts`, 부르는 `workflow/use-workflow.ts`를 맞춘다.
   - `wiring/workflow-modes-step.ts`(새 file): data step `approvals.workflow-modes-by-id`. `<root>/settings.json`의 `approvals.workflow_modes`에서 `<prj>/<name>` 꼴 key마다 그 project의 workflow 정의 `workflow.yaml`의 id를 읽어(읽는 함수는 `object-kinds-workflow`가 정한 것) key를 바꾼다. project는 있는데 그 이름의 정의가 없는 key는 지운다(그 workflow는 이미 없다. 정한 것 8). project가 없거나 폴더를 읽다 오류가 난 key는 그대로 두고 step은 실패하지 않는다(사람의 설정을 추측으로 지우지 않는다). 이미 `wfl_` 꼴인 key는 그대로(다시 돌아도 같다). 바뀐 것이 없으면 file을 쓰지 않는다. `setting-declarations.ts`의 wiring `dataSteps`에 단다(그 wiring이 권한 설정의 data step을 이미 낸다). `approvals/permission-rules/settings.ts`의 설명을 "keyed by workflow id"로 고친다.
7. ledger 참조의 구멍을 메운다(정한 것 8: 기록은 남긴다). 근거: references.md s3, s4, r1, "위 표에 들지 않는 앱을 가리키는 ledger 칸".
   - `packages/core/runs/objects.ts`(새 file, `export const RUNS_OBJECTS`): `runs.runs.session`(`from: null`, `to: "session"`, `table: "runs"`, `column: "session"`, `on_delete: "keep"`, `on_archive: "keep"`, `find`는 `select id, … from runs where session = ?`). run 목록은 session을 이어 읽지 않아 지운 session의 run은 제목 없이 보인다(지금과 같다, `shell/renderer/app-frame/app-runs.ts`).
   - `packages/core/jobs/objects.ts`: `jobs.job_runs.session`(`from: null`, `keep`/`keep`).
   - `packages/core/lophn-agent/session/objects.ts`: `lophn-agent.sessions.opened_by_app`(`from: "session"`, `to: "app"`, `keep`/`keep`. 그 대화는 그 workspace의 것이다, 정한 것 8), `lophn-agent.sessions.called_from_id.app`·`.project`(`called_from_kind`로 가른다. `keep`/`keep`).
   - `packages/core/apps/annotations/objects.ts`: `object-kinds-job-artifact`가 `on_delete: "keep"`으로 둔 `apps.annotation_batches.artifact`를 `"cascade"`로(from이 annotation kind라 annotation kind의 `erase`가 지운다). `find`가 그릇 칸(`project`나 `app`)과 `artifact` 둘 다 맞추는지 본다: 다른 workspace의 같은 이름 artifact의 annotation을 지우면 안 된다.
8. 빠진 선언을 잡는 check를 test로 쓴다: `packages/core/main/daemon/object-declarations_test.ts`. 근거: roadmap 정한 것 4, 모양 2(ledger 표는 선언이 먼저고 check는 선언 없이 id 꼴 이름을 가진 칸을 찾아 묻는다), AGENTS.md(소스를 글로 읽지 않는다: 이 test는 schema step을 SQLite에 적용한 결과를 읽는다).
   - 모든 schema step을 모은다(`schema-steps_test.ts`의 `registeredSteps()`와 같은 꼴: `WIRINGS`의 `schemaSteps`, `assemble(TEAMS)`의 것, `schemaStepsAfterTeams`). 빈 DB에 차례로 적용한다(`storage/migration/migrations.ts:148`의 `applyMigrations`나 같은 일. `foreignKeys: "off"` step을 지킨다).
   - `sqlite_master`의 표마다 `PRAGMA table_info`로 칸을 읽는다. 후보: 이름이 kind 이름(`app`, `release`, `project`, `session`, `agent`, `job`, `workflow`, `artifact`, `annotation`, `credential`, `harness_account`)이거나 `_<그 이름>`·`_<그 이름>_id`로 끝나는 칸.
   - 선언된 칸: `OBJECT_DECLARATIONS`의 `LedgerReference`마다 `table`과 `column`의 `.$` 앞부분.
   - 빠진 칸 목록이 비어야 한다. 참조가 아닌 칸은 test 안의 `NOT_REFERENCES: Record<"<표>.<칸>", string>`에 이유와 함께 둔다(예: harness가 자기 session id를 적는 칸, 다른 컴퓨터의 id, 그 kind 자신의 표의 칸). 목록의 줄이 가리키는 칸이 없어져도 실패한다(낡은 줄이 남지 않게).
   - 설정과 file 참조는 보지 않는다: 설정의 id 칸은 그냥 문자열이라 기계로 못 가린다(roadmap 모양 2).
9. test. 근거: `write-test`(데이터를 잃는 규칙만).
   - `object-graph/orphans_test.ts`: "기동 뒤 고아 찾기는 지워진 object의 남은 설정 줄과 정리 자리만 치우고, 있는 object, 선언되지 않은 kind, id 꼴이 아닌 key와 폴더, targets를 내지 않는 참조, ledger를 못 읽은 때에는 아무것도 건드리지 않는다". 준비는 작은 registry와 가짜 설정·정리.
   - `approvals/objects_test.ts`: "앱을 지우면 그 앱 id로 시작하는 app_tool 규칙만 전역과 모든 project에서 빠지고 다른 앱·다른 category의 규칙은 순서와 함께 남으며, workflow를 지우면 그 workflow의 mode만 빠진다"(`remove`를 진짜 설정 값으로).
   - `wiring/workflow-modes-step_test.ts`: "data step 뒤 workflow mode의 key는 workflow id가 되고 값은 그대로이며, 정의가 없는 key만 빠지고, 다시 돌려도 같다". 임시 root 하나. 사람의 `~/.lophn`을 쓰지 않는다.
   - `apps/annotations/objects_test.ts`: "artifact를 지우면 그 workspace의 그 이름 artifact에 단 annotation만 지워지고 다른 workspace의 같은 이름 artifact와 앱에 단 annotation은 남는다"(진짜 `createObjectGraphTx`와 annotation schema step).
   - 8의 `object-declarations_test.ts`.
   - test file 다섯을 `project-docs/flows/tests/`의 group file에 올린다(orchestrate의 예외: 자기 task가 더한 test file의 줄). `covers`는 lead가 flow를 만든 뒤 잇는다.

정한 것:

1. `remote_apps`(g9)는 메우지 않고 선언도 하지 않는다: 대상이 다른 컴퓨터에 있어 이 core는 지움을 모르고, 기록은 남기고 닿지 않는 앱으로 보이는 지금 동작이 정한 것 8의 "기록은 남긴다"와 같다. file 참조는 빠진 선언 check가 보지 않는다. 그래서 skeleton이 적은 `wiring/agent-delete.ts`의 commit 뒤 정리는 하지 않고 소유에서 뺐다.
2. `sync.app_policies`의 slug key는 지우지 않는다: 설정 참조는 대상 id만 받고, commit 뒤에는 앱 행이 없어 slug를 읽을 수 없다. Settings의 sync 화면은 id key를 쓴다(worker가 `desktop/settings/sync/core-source.ts:255-261`에서 본다. slug로 쓰면 보고한다).
3. 권한 규칙에는 고아 찾기 칸(`targets`)을 달지 않는다: 다른 컴퓨터 앱의 규칙도 같은 꼴(`<앱 id>/<tool>`)이라 이 컴퓨터에 없는 앱 id가 고아라는 보장이 없고, 사람이 손으로 쓴 규칙을 잃는다. 지울 때의 `remove`는 지운 앱 id만 맞추므로 안전하다.
4. `approvals.workflow_modes`는 key를 workflow id로 옮긴다: 지움이 내는 것은 workflow id뿐이라 `<project>/<이름>` key는 설정 참조가 찾을 수 없고, id key면 이름 바꿈에도 따라갈 것이 없다(roadmap 모양 4).
5. 빠진 선언 check는 `tools/check-*.ts`가 아니라 test다: schema step과 선언을 import해야 하고 core는 Electron의 Node(Temporal)에서만 뜬다(`tools/check.ts`). test는 `npm run check`의 test 단계에서 돌아 같은 자리를 막는다. skeleton의 `tools/check-objects.ts`와 `tools/check.ts` 등록은 없다.
6. 고아 찾기는 정리를 한 번만 부르고 다시 하기에 올리지 않는다: 다음 기동이 다시 걷는다. `ObjectRemoved`는 내지 않는다.
7. MCP secret(`mcp.<agt>.*`)과 provider secret은 고아 찾기에 넣지 않는다: 남아도 쓰는 곳이 없고 사람이 보지 않는다. 앱 폴더와 tool 결과 폴더는 disk를 차지한다.

lead가 더함(wave 0 app-delete 보고에서):
- 앱 지우기의 commit 뒤 정리가 기동 사이에 끊기면 다시 하지 않는다. 옛 code는 replay된 `app.delete`가 정리를 다시 돌려 우연히 다시 하기가 됐고, 그래프는 replay를 건너뛴다. 고아 찾기가 앱 폴더와 tool 결과 폴더를 걷는 것이 이 자리를 메운다.
- `apps/objects.ts`의 annotation 정리가 아무 앱의 빈 `annotation_batches` 행을 모두 지운다(`NOT EXISTS` 전역 DELETE, 옛 `deleteAnnotations` 그대로). 빈 batch가 사람이 쓰고 있는 것인지 보고, 그렇다면 지운 앱의 batch만 지우게 좁힌다.

## 끝남

- `npm run check`가 통과한다. `node tools/flows.ts check`도.
- 위험 test:
  - "기동 뒤 고아 찾기는 지워진 object의 남은 설정 줄과 정리 자리만 치우고, 있는 object, 선언되지 않은 kind, id 꼴이 아닌 key와 폴더, targets를 내지 않는 참조, ledger를 못 읽은 때에는 아무것도 건드리지 않는다"(`orphans_test.ts`)
  - "앱을 지우면 그 앱 id로 시작하는 app_tool 규칙만 전역과 모든 project에서 빠지고 다른 앱·다른 category의 규칙은 순서와 함께 남으며, workflow를 지우면 그 workflow의 mode만 빠진다"(`approvals/objects_test.ts`)
  - "data step 뒤 workflow mode의 key는 workflow id가 되고 값은 그대로이며, 정의가 없는 key만 빠지고, 다시 돌려도 같다"(`workflow-modes-step_test.ts`)
  - "artifact를 지우면 그 workspace의 그 이름 artifact에 단 annotation만 지워지고 다른 workspace의 같은 이름 artifact와 앱에 단 annotation은 남는다"(`annotations/objects_test.ts`)
  - "ledger의 다른 object id 칸은 모두 참조로 선언되거나 이유와 함께 빠진다"(`object-declarations_test.ts`)
- 남지 않음: `grep -rn '\${project}/\${workflow}\|\${projectId}/\${workflowName}' packages tests --exclude-dir=dist`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check(돌린 test file)
- 등록할 것: 위 "등록할 것" 줄. `NOT_REFERENCES`에 넣은 칸 목록(lead가 references.md와 대조한다)
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것
- 넘길 줄
- 계약 바꾸기 요청: 1의 두 칸 밖에 꼴을 바꿔야 했던 곳
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 앱이 지워진 뒤 slug로 적힌 `sync.app_policies` key는 남는다(정한 것 2). 그 밖에 없으면 "없음"

- lead가 더함(`object-kinds-agent` 보고에서): agent 정의 file, image, MCP secret은 이제 commit 뒤 정리(`agents.files`, `agents.mcp-secrets`)가 지운다. `agents.files`가 세 번 다시 해도 실패하면 ledger의 session·job·memory는 이미 없고 정의 file만 남아, 그 agent가 file에서 다시 목록에 선다. agent는 file이 곧 object라 ledger와 대조하는 고아 찾기로 잡을 수 없다. 고아 찾기에 "지운 agent의 file"을 알아볼 표시(예: 지운 agent id를 ledger에 남겨 대조)가 필요한지 정하고, 필요하면 가장 작은 꼴로 한다.
- lead가 더함(wave 1 독립 review에서): 기동 사이에 끊기거나 replay로 건너뛴 commit 뒤 정리를 고아 찾기가 걷는다: agent 정의 file, 앱 폴더, harness 계정 폴더, provider secret, session file. 그리고 주인 object가 없는 memory 항목(옮겨 온 고아), 남은 `agent-memory/*.md`와 `*.unmigrated`(옮기지 못한 file은 사람에게 보인다).
- lead가 더함(`object-graph-archive` 보고에서): Router가 session을 스스로 끝낼 때(`SessionDirectory.archive` in `lophn-agent/workspaces/directory.ts`: 다른 컴퓨터에서 끝낸 team member, 실패한 spawn)는 그래프의 `archive`를 부르지 않는다. `ArchiveSession` command만 부른다. session에 `on: "archived"` 정리를 등록하기 전에 이 길도 그래프를 지나게 한다(router·remote mail test의 가짜 tx에 port를 단다).
- lead가 더함(wave 2 독립 review에서): 대상이 `missing`인 job과 memory 항목은 영영 쉰다. 고아 찾기가 그것을 걷는다(정한 것 8의 정책대로). `missing`과 `archived`를 다르게 다루는 곳이 셋이다: job과 `workspaceArchived`는 missing도 쉬고, `lophn-agent/workspaces/directory.ts`(~283)는 없는 앱 workspace를 일부러 연다. `workspaceUsable`은 둘에 다른 문장을 낸다. 부르는 쪽마다 규칙 하나로 맞추고 test로 지킨다.
- lead가 더함(실제 앱 확인에서): 다른 컴퓨터 B에서 앱을 지워도 A의 창에 열린 B 앱 workspace의 앱 탭이 남는다(B의 Home으로 옮겨야 사라진다). `global-floats.tsx`는 이 컴퓨터 core의 float만 닫는다. 다른 기계의 `ObjectRemoved` kind `app`을 그 기계의 workspace 탭과 float에도 적용한다.
