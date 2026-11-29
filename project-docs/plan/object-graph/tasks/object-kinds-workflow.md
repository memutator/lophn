# object-kinds-workflow

workflow 정의에 바뀌지 않는 id를 주고, workflow를 이름으로 가리키던 칸(workflow instance, flow SDK 검토 기록, job의 할 일, session의 workflow origin)을 id로 옮겨 참조로 선언한다. 이름 바꿈과 지움을 그래프로 옮겨 `WorkflowLifecycle`의 `renameLedger`·`deleteLedger`(writer를 거치지 않고 ledger를 연다)를 지우고, `WorkflowRenamed`·`WorkflowRemoved`를 듣는 창을 `ObjectRemoved`와 id로 옮긴다.

- 단위: object-kinds (wave 1)
- 선행: object-kinds-agent. `cascade.ts`·`workspace-reader.ts`·`workspace-window.tsx`를 이어 고치고, job-artifact와 session이 만든 `jobs/objects.ts`·`session/objects.ts`에 workflow 참조를 더한다.
- 소유(이 task만 고친다. 가리키는 쪽을 id로 옮기면 그 값을 쓰고 읽는 곳을 같은 변경에서 고친다: AGENTS.md "protocol을 바꾸면 쓰는 쪽을 같은 변경에서 고친다"):
  - `packages/core/workflows/{objects.ts,ports.ts,service.ts,service_test.ts,declaration.ts,store.ts,reads.ts,rows.ts}`
  - `packages/protocol/workflows/{declaration.ts,routes.ts,values.ts,instances.ts}`
  - `packages/protocol/base/ids.ts` (접두사 `wfl`), `packages/protocol/jobs/values.ts` (`jobActionSchema`의 `workflow_id`)
  - `packages/core/follow-ups/{store.ts,objects.ts}` (`flow_sdk_reviews`)
  - `packages/core/jobs/{objects.ts,commands.ts,ports.ts,reads.ts,scheduler.ts}` (job → workflow 참조, `workflow_start`의 풀기·시작·읽기)
  - `packages/core/lophn-agent/session/objects.ts` (session → workflow 참조)
  - `packages/core/main/daemon/wiring/{workflows.ts,workflows-files.ts,jobs.ts,updates.ts}`
  - `packages/core/main/daemon/wiring/cascade.ts` (`wrapCascadeMemoryHandlers`의 workflow 갈래, `snapshotWorkflowJobs`)
  - `packages/core/main/daemon/wiring/workspace-reader.ts` (`scanImpact`의 workflow 갈래)
  - `packages/cli/commands/{workflow.ts,job.ts}`
  - `packages/shell/renderer/shell/{desk-model.ts,desk-switcher.tsx,left-sidebar.tsx,left-sidebar-model.ts,left-sidebar-workspaces.ts}`
  - `packages/shell/renderer/workspace/{workspace-window.tsx,workflow-desk-sync.ts,core-source.ts,source.ts,fake-source.ts}`, `packages/shell/renderer/workspace/sidebar/workflow-panel.tsx`, `packages/shell/renderer/workspace/kinds/{workflow.tsx,artifact.tsx}`, `packages/shell/renderer/workflow/run-view.tsx` (workflow desk·탭의 key와 지움)
  - `packages/shell/main/artifact/{registry.ts,source.ts}`, `packages/shell/main/workspace/kinds/workflow.ts` (workflow artifact source를 id로 푼다)
- 읽을 것:
  - architecture: `project-docs/architecture/workflow.md`(정의의 자리와 신원 1, `participants.*.credential`), `job.md`, `workspace-layout.md`
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` 모양 4 "이름으로 가리키지 않는다", "구멍"의 "이름으로 가리키는 것", "다른 roadmap과 맞닿는 곳"의 workflow 정의 → 계정 줄(이름으로 가리키는 참조: 선언하고 영향 조회에 나오게 하며 고치는 일은 agent에게 넘긴다)
  - AGENTS.md "호환성"(ledger의 칸을 바꾸는 schema step, project 폴더의 `workflow.yaml`에 id를 넣는 data step)
  - boundary·module: `boundary-catalog.yaml`의 `workflows`, `jobs`, `agent-sessions`, `module-catalog.yaml`의 `packages/core/workflows`, `packages/core/follow-ups`
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴(`objectRemove`, `LedgerReference`의 `by`·`on_rename`, file 안의 참조 `FileReference`), `object-graph-run`의 실행.
  - 내놓는 것: workflow kind(`lives: "file"`)와 그 id 꼴, workflow를 id로 가리키는 참조의 선언, workflow 정의 → provider 계정·harness 계정 참조(`by: "name"`, 지움·이름 바꿈은 `hand_off`), `WorkflowRenamed`·`WorkflowRemoved`가 쓰이지 않게 되는 것.
- 등록할 것(lead가 고친다): `assembly.ts`의 `WIRINGS` 맨 뒤 wiring의 schema step과 `schema-steps.lock.json`, data step의 자리, `packages/protocol/events/transient.ts`·`packages/protocol/remote/allowlist.ts`에서 `WorkflowRenamed`·`WorkflowRemoved` 빼기, `packages/protocol/workflows/mod.ts`, `packages/core/main/daemon/object-declarations.ts`, `project-docs/flows/`.

## 할 일

지금 workflow 정의의 key는 폴더 이름이다(`workflow.md` 정의의 자리와 신원 1: 신원은 `(project id, name)`). 이름을 바꾸면 `wiring/workflows.ts`의 `renameLedger`(줄 875-930)가 writer를 거치지 않고 ledger를 열어 `workflow_instances.workflow`, `flow_sdk_reviews.workflow`, `jobs.action.$.workflow`, `sessions.workflow_origin.$.workflow`를 SQL로 고치고, `updateWorkspaceLayoutForWorkflowRename`이 창 배치 file(`<data>/shell/workspaces/<prj>.json`)의 desk key·`workflow` 칸·workflow 탭과 workflow artifact 탭의 key를 고치고, `WorkflowRenamed`를 낸다. 지우면 도는 instance를 멈춘 뒤 `deleteLedger`(줄 932-966)가 같은 길로 `workflow_start` job과 job run, `flow_sdk_reviews` 행을 지우고, 폴더와 배치 항목을 지우고 `WorkflowRemoved`를 낸다. instance, session의 origin, `approvals.workflow_modes`는 지울 때 그대로 남는다. 이 task는 정의에 바뀌지 않는 id를 주고 가리키는 쪽을 id로 옮겨, 이름 바꿈이 폴더 밖을 고치지 않게 하고 지움을 그래프로 돌린다(roadmap 모양 4). 무엇이 지워지고 남는지는 바꾸지 않는다(README 정한 것).

순서는 셋으로 끊는다. **가**(1-4)는 id를 만들고 저장된 data를 옮기기만 한다: 새 칸은 비어도 되고(`optional`, nullable) 쓰고 읽는 쪽은 아직 이름을 쓰므로 가만 끝내도 `npm run check`가 통과한다. 거기서 한 번 check를 돌리고 commit한다. **나**(5-8)는 쓰고 읽는 쪽을 id로 옮긴다. **다**(9-13)는 선언을 적고 지움·이름 바꿈을 바꾸고 옛것을 지운다.

### 가. id와 옮기기

1. id의 꼴과 자리. 근거: roadmap 모양 4, `workflow.md` 정의 2(선언은 정의된 칸만 읽고 나머지는 보존한다).
   - 접두사 `wfl`("Workflow")을 `packages/protocol/base/ids.ts`의 `ID_PREFIXES`에 더한다.
   - `workflow.yaml` 맨 위 칸 `id`다. `packages/protocol/workflows/declaration.ts`의 `workflowDeclarationSchema`에 `id: idSchema("wfl").optional()`을 더한다(id 없는 file은 2가 id를 줄 때까지 읽힌다).
   - workflow kind의 object id는 이 `wfl_…` 하나다(project를 싣지 않는다. id는 전역에 하나다). `ObjectRemoved`의 subject가 이것이다.
   - `ListWorkflows`의 항목(`packages/protocol/workflows/instances.ts`의 `workflowEntrySchema`)에 `id: idSchema("wfl").nullable()`을 더한다(`workflow.yaml`이 없는 폴더는 null). `packages/core/workflows/declaration.ts`의 `entryOf`가 채운다.
2. 정의에 id를 주는 program 규칙(`packages/core/main/daemon/wiring/workflows-files.ts`). 정의는 agent가 file tool로 쓰므로(`workflow.md` 개요) 새 정의에는 id가 없다.
   - `createWorkflowFiles`의 `list(project)`가 `workflow.yaml`을 읽을 때 `id`가 없으면 새 `wfl_` id를 맨 위에 적는다(주석·순서를 지키는 `patchWorkflowDeclarationYaml`과 같은 길, temp에 쓰고 rename). id는 `IdSource`로 받는다(AGENTS.md "코드").
   - 같은 id가 두 폴더(같은 project든 다른 project든)에 있으면 `workflow.yaml`의 수정 시각이 이른 쪽이 id를 지키고 나머지는 새 id를 받는다(아래 정한 것).
   - `ImportWorkflow`(`importBundle`)는 묶음의 `id`를 버리고 새 id를 적는다. `overwrite`로 같은 이름 폴더를 덮으면 그 폴더의 id를 지킨다. `SaveWorkflow`(one-off·override instance를 정식으로 올리기)는 새 폴더에 새 id를 적는다. `ExportWorkflow`는 그대로 싣는다(받는 쪽 import가 바꾼다).
   - `(project, name) → id`와 `id → (project, name)`을 푸는 동기 reader를 이 file에 둔다(`createWorkflowDirectory(dataRoot)`). writer·reader Worker 안에서도 쓰므로 동기 file 읽기로 짠다(본보기: `wiring/apps-delete.ts`가 tx 안에서 agent 정의 file을 읽는 `createNodeAgentFiles` 길).
3. ledger의 schema step 둘(새 id, 이미 낸 SQL은 고치지 않는다. AGENTS.md "호환성"). SQL은 값으로 두고 lead가 `WIRINGS` 맨 뒤 wiring의 `schemaStepsAfterTeams`와 `schema-steps.lock.json`에 더한다.
   - `workflows.instances-workflow-id`(`packages/core/workflows/store.ts`): `ALTER TABLE workflow_instances ADD COLUMN workflow_id TEXT;` `CREATE INDEX workflow_instances_workflow_id ON workflow_instances(workflow_id, id);`
   - `follow-ups.flow-sdk-reviews-workflow-id`(`packages/core/follow-ups/store.ts`): `ALTER TABLE flow_sdk_reviews ADD COLUMN workflow_id TEXT;` `CREATE INDEX flow_sdk_reviews_workflow_id ON flow_sdk_reviews(workflow_id, created_at, id);`
   - `jobs.action`과 `sessions.workflow_origin`은 JSON 칸이라 schema step이 없다. `packages/protocol/jobs/values.ts`의 저장 꼴 `jobActionSchema` `workflow_start`에 `workflow_id: idSchema("wfl").optional()`을 더한다.
4. data step 셋을 `wiring/workflows.ts`의 `workflowsWiring`(`dataSteps`)에 이 순서로 둔다(data step은 schema step 뒤에 돈다, `wiring/context.ts` 머리 주석). 셋 다 되풀이해도 같은 결과다(이미 id가 있으면 건너뛴다, `data-steps.ts`). ledger는 본보기 `wiring/lophn-split.ts`의 `lophnSplitDataStep`처럼 `<root>/lophn.db`를 직접 연다(runtime 앞이라 writer와 겹치지 않는다).
   - `workflows.definition-ids`: `<root>/projects/<prj>/workflows/<name>/workflow.yaml`마다 2의 규칙으로 id를 적는다.
   - `workflows.ledger-workflow-ids`: 정의의 `(project, name) → id`로 `workflow_instances.workflow_id`(`one_off = 0`인 행만. one-off는 정의가 없다), `flow_sdk_reviews.workflow_id`, `jobs.action`의 `workflow_start`에 `workflow_id`를 채운다. 맞는 정의가 없는 행(지운 workflow의 instance, one-off)은 id 없이 둔다.
   - `workflows.layout-workflow-ids`: `<root>/shell/workspaces/<prj>.json`의 workflow desk(key가 정의 이름이거나 `workflow` 칸이 이름인 desk)의 key와 `workflow` 칸, `kind: "workflow"` 탭의 key(`workflow:<name>`)와 `fields.workflow`, workflow artifact 탭의 key(`artifact-workflow:<project>:<name>:…`)와 `fields.workflow`를 id로 바꾼다. `active_desk`도 따라 바꾼다. instance desk(key가 instance id)는 그대로다. 맞는 정의가 없는 항목은 그대로 둔다. 근거: `workflow.md` "Layout", `workspace-layout.md`, 본보기 `wiring/workspace-rename.ts`의 `workspaceLayoutsStep`.
   - 이 data step이 배치 file을 바꾼 뒤 renderer가 아직 이름 key를 쓰면 workflow desk가 Main에 합쳐진다(`mergeVanished`). 그래서 가는 commit하되 나의 화면 단계(7)까지 끝낸 뒤 land한다(한 branch, 한 task).

### 나. 쓰고 읽는 쪽을 id로

5. 쓰는 쪽이 id를 적는다. 신원·거르기·시작·지움은 id로 한다. 이름 칸은 남겨 그 행을 쓴 때의 이름으로 두고 이름 바꿈이 고치지 않는다(아래 정한 것).
   - instance: `store.ts`의 `create`가 `workflow_id`를 적는다(정의에서 시작한 instance는 그 정의의 id, one-off는 null).
   - SDK 검토 기록: `follow-ups/store.ts`의 `insertFlowSdkReview`가 `workflow_id`를 받는다.
   - job: `jobs/commands.ts`의 action 풀기(`workflow_start`, 줄 95-110)가 `<project 이름>/<name>`을 project와 정의 id로 풀어 `workflow_id`를 적는다(정의가 없으면 `not_found`). 풀기는 2의 reader를 job의 tx port로 받는다(`jobs/ports.ts`에 port 하나, `wiring/jobs.ts`가 끼운다).
6. 읽는 쪽이 id로 찾고, 살아 있는 것은 지금 이름을 보인다(아래 정한 것 "이름").
   - instance: `ListWorkflowInstances`(`routes.ts`의 `workflowInstanceList`)의 거르기 입력을 `workflow` 이름에서 `workflow_id`로 바꾸고 `reads.ts`가 그 칸으로 거른다. instance를 내는 출력(`instances.ts`의 `workflowInstanceSchema`·`workflowInstanceSummarySchema`·`workflowChildSummarySchema`, `rows.ts`)에 `workflow_id`를 더한다. `workflow`는 행의 이름(기록) 그대로다. 부르는 쪽(`workspace/core-source.ts`·`source.ts`·`workspace-window.tsx`, `cli/commands/workflow.ts`)을 id로 맞춘다.
   - SDK 검토 기록: `loadLastFlowSdkReview`가 `(project, workflow_id)`로 찾고 `wiring/updates.ts`가 정의 항목의 id를 넘긴다.
   - job: `jobs/reads.ts`의 job 목록이 `workflow_start` action의 `workflow`를 `workflow_id`의 지금 이름으로 바꿔 낸다(5의 port를 read에도 단다. 정의가 없으면 행의 이름 그대로). 그래서 Jobs 탭과 `cli/commands/job.ts`가 고칠 것 없이 지금 이름을 보인다(고칠 것이 있으면 맞춘다). `wiring/jobs.ts`의 `start`는 `workflow_id`의 지금 이름으로 key를 만들어 시작하고, `workflow_id`가 없는 job은 시작하지 않고 `target_unavailable`로 보인다(`jobs/ports.ts`의 `isJobTargetUnavailable`, 아래 정한 것). `scheduler.ts`의 `workflowModesOf`는 지금 이름으로 묻는다(`approvals.workflow_modes`는 이 task 밖).
   - session의 origin: JSON 모양(`{project, workflow, instance, step}`, `protocol/base/workflow-origin.ts`)은 바꾸지 않는다. session이 가리키는 것은 이미 id인 `instance`이고 그 instance가 `workflow_id`를 갖는다. `workflow`는 넘긴 때의 이름(기록)이다. SDK `SessionInfo.workflow`의 모양도 그대로다(SDK 판을 올리지 않는다).
7. 화면. workflow desk의 key와 `desk.workflow`, workflow 탭·workflow artifact 탭의 key와 `fields.workflow`를 id로 만든다(`desk-model.ts`, `workflow-desk-sync.ts`, `desk-switcher.tsx`, `left-sidebar*.ts(x)`, `sidebar/workflow-panel.tsx`, `kinds/workflow.tsx`, `kinds/artifact.tsx`, `workflow/run-view.tsx`, `fake-source.ts`). desk 이름과 sidebar의 정의 이름은 `ListWorkflows` 항목의 지금 이름이다. Run 화면 머리의 instance 이름은 행의 이름(기록)이다. shell main의 workflow artifact source(`shell/main/artifact/{registry,source}.ts`, `shell/main/workspace/kinds/workflow.ts`)는 id로 폴더를 푼다(같은 data root의 `workflow.yaml`을 읽는다). 근거: `workflow.md` "Layout"·`DeskSwitcher`, `artifact.md` 지키는 것 9.
8. 나를 마치고 `npm run check`를 돌린다.

### 다. 선언, 지움, 이름 바꿈

9. workflow kind와 참조를 선언한다(정책은 지금 하는 일 그대로).
   - `packages/core/workflows/objects.ts`(새 file): `export function workflowObjects(deps: { directory: WorkflowDirectory }): ObjectDeclarations`. file kind는 이렇게 file reader를 닫은 factory로 낸다(`agentObjects({ directory })`와 같은 꼴): `label`·`status`가 ledger `Query`만 받아도 계약을 바꾸지 않는다. lead가 `object-declarations.ts`에 `workflowObjects({ directory: createWorkflowDirectory(<data root>) })`로 더한다. workflow kind: `lives: "file"`, `lifecycle: ["delete", "rename"]`, `label(q, id)`는 reader의 `id → (project, name)`으로 `<project 이름>/<name>`(없으면 null), `erase` 없음(폴더는 route가 지운다). 참조:
     - `workflows.workflow_instances.workflow_id`(`LedgerReference`): `from: null`, `to: "workflow"`, `by: "id"`, `on_delete: "keep"`, `on_archive: "keep"`. 지금 지워도 instance는 남는다.
     - workflow 정의 → provider 계정·harness 계정(`FileReference`, `files`에): `workflows.workflow.steps.credential`, `workflows.workflow.participants.credential`(→ `provider_account`), `workflows.workflow.steps.harness_account`, `workflows.workflow.participants.harness_account`(→ `harness_account`). `from: "workflow"`, `by: "name"`, `place`는 `"<data>/projects/<prj>/workflows/<name>/workflow.yaml의 steps.*.credential"` 꼴, `on_delete: "hand_off"`, `on_rename: "hand_off"`, `on_archive: "keep"`. `find(q, target)`는 계정 행으로 그 계정의 id·id 앞머리·이름·이메일을 얻어(`resolveCredentialRef`·`resolveHarnessAccountRef`와 같은 맞추기, 대소문자 무시) 그 값을 적은 정의를 reader로 찾는다. 근거: roadmap "다른 roadmap과 맞닿는 곳" workflow 정의 → 계정 줄, `workflow.md` 정의의 계정, declare 계약 5의 `FileReference`.
   - `packages/core/jobs/objects.ts`: `jobs.jobs.action.$.workflow_id`: `from: "job"`, `to: "workflow"`, `by: "id"`, `on_delete: "cascade"`, `on_archive: "keep"`. `find`: `json_extract(action, '$.kind') = 'workflow_start' and json_extract(action, '$.workflow_id') = ?`. 지금 `deleteLedger`가 지우는 job과 같다. `jobsReferencing`(`object-kinds-job-artifact`)이 이 참조도 읽는다.
   - `packages/core/follow-ups/objects.ts`(새 file): `follow-ups.flow_sdk_reviews.workflow_id`: `from: null`, `to: "workflow"`, `by: "id"`, `on_delete: "cascade"`, `on_archive: "keep"`, `erase`는 그 행을 지운다.
   - `packages/core/lophn-agent/session/objects.ts`: `lophn-agent.sessions.workflow_origin.$.instance`: `from: "session"`, `to: "workflow"`, `by: "id"`, `on_delete: "keep"`, `on_archive: "keep"`. `find`는 origin의 instance가 그 workflow의 instance인 session(`workflow_instances.workflow_id`와 이어서).
   - `approvals.workflow_modes`의 설정 참조는 적지 않는다(`object-graph-holes`가 `config/object-references.ts`에 적는다).
10. 지우기(memory route `workflows/delete`, `service.ts`의 `remove`). 검사(project 풀기, 정의 있음)와 도는 instance 멈추기(`stopRecursive`)는 그대로다. 그 뒤 `lifecycle.deleteLedger` 대신 `objects.remove({ kind: "workflow", id })`(core 안 자격, `ObjectGraphMain.remove`를 port로 받는다)를 부르고, 성공하면 지금처럼 `files.remove`로 폴더를 지운다. `erased_jobs`는 그래프 결과의 kind `job` 수다. 창 배치 file의 desk·탭 항목은 `ctx.objects.cleanup({ kind: "workflow", name: "workflows.layout", on: "removed", run })`가 지운다(`run(id)`은 `shell/workspaces/*.json`마다 그 id의 desk와 탭을 뺀다. `removeWorkflowFromLayoutText`를 id로 바꿔 쓴다). 정리 등록은 `wiring/workflows.ts`의 `build`에서 한다. 근거: declare 정한 것("file에 사는 kind의 지움은 `objects.remove`로 writer를 지난다"), `deleteLedger`가 하던 순서(ledger 먼저, 폴더 다음).
11. 이름 바꾸기(`service.ts`의 `rename`)는 검사 뒤 `files.rename`(폴더)만 하고 `StateChanged{projects, jobs}`를 낸다(job 목록이 지금 이름을 다시 읽게). ledger, 창 배치, event를 고치지 않는다(가리키는 쪽이 모두 id다). `workflowRename`의 출력에서 `updated_jobs`를 지운다(`routes.ts`, CLI 요약 `cli/commands/workflow.ts`). 그래프의 `rename`은 부르지 않는다: id로 가리키는 참조에는 따라갈 것이 없고, 이 workflow를 이름으로 가리키는 것(다른 flow code 안의 `workflow({ workflow })` 부르기, `approvals.workflow_modes`)은 program이 고치지 않으며 지금 이름 바꿈도 그것을 고치거나 follow-up을 쓰지 않는다. file kind에는 writer에 닿는 이름 바꿈 command가 없다(declare 4는 `objects.remove`뿐이다). 근거: roadmap 모양 4.
12. 지운 것을 듣는 창을 `ObjectRemoved`로 옮긴다. `workspace-window.tsx`의 `WorkflowRenamed`·`WorkflowRemoved` 구독(줄 1131-1170)을 `ObjectRemoved`(`payload.kind === "workflow"`) 하나로 바꾸고, `desk-model.ts`의 `removeWorkflowDesk`를 id로 받게 바꾸고 `renameWorkflowDesk`를 지운다. 이름이 바뀌면 desk·탭의 key가 id라 그대로이고 이름은 `StateChanged{projects}` 뒤 workflow 목록을 다시 읽어 바뀐다. 근거: declare 신호 2, 이 task의 계약(`WorkflowRenamed`·`WorkflowRemoved`가 쓰이지 않게 된다).
13. 손으로 적은 것을 지운다. `packages/core/workflows/ports.ts`의 `WorkflowLifecycle`(`renameLedger`, `deleteLedger`, `updateLayoutOnRename`, `updateLayoutOnDelete`, `publishRenamed`, `publishRemoved`. `publishImported`는 쓰는 곳이 남으면 둘 자리로 옮긴다), `wiring/workflows.ts`의 그 구현, `workflows-files.ts`의 `renameWorkflowInLayoutText`·`updateWorkspaceLayoutForWorkflowRename`·`updateWorkspaceLayoutForWorkflowDelete`. `wiring/cascade.ts`의 `snapshotWorkflowJobs`(→ `jobsReferencing(sql, { kind: "workflow", id })`), 그것과 앱 갈래가 더는 쓰지 않으면 `summarizeJobRow`·`hasTable`. `WorkflowRenamed`·`WorkflowRemoved`의 정의(`protocol/events/transient.ts`)와 allowlist 줄은 lead가 뺀다(등록할 것).
14. 지우기 확인 창과 인계. `wiring/cascade.ts`의 `wrapCascadeMemoryHandlers` workflow 갈래: `(project, name)`을 2의 reader로 id로 푼 뒤 지우기 앞에 영향 조회와 `jobsReferencing`을 읽는다(나머지 순서는 그대로). `wiring/workspace-reader.ts`의 `scanImpact` workflow 갈래(줄 1254-1342): 도는 instance 수를 `workflow_id`로 세고(이 줄은 route가 멈추는 것이라 그대로 둔다), job은 `workflow_id`로 거르고, `immediate`는 첫 줄 `Workflow folder workflows/<name> and desk layout` 뒤에 preview(`{ kind: "workflow", id }`)의 `removed` group(job, SDK 검토 기록)마다 한 줄이다. `declared`·`mentioned`는 그대로다(`hand_off`). 근거: declare 정한 것(`immediate`는 preview에서).
15. 위험 test 셋(아래 끝남). `packages/core/workflows/service_test.ts`의 rename·delete test(줄 938, `lifecycle` 가짜로 `renameLedger`·`deleteLedger`를 세는 것)와 layout helper test(줄 1145)는 지운 설계를 지키므로 지우고(`write-test`), 그것이 덮던 `workflow-rename:*`·`workflow-delete:*` outcome은 새 test가 덮는다.
16. `project-docs/flows/`(`flows` skill):
    - `areas/automation.yaml`의 `workflow-rename`: step을 "workflow 폴더 이름을 바꾸고 StateChanged(projects, jobs)를 낸다. 가리키는 쪽(job, instance, SDK 검토 기록, 창 배치)은 바뀌지 않는 workflow id를 써서 고치지 않는다. job 목록·desk·sidebar는 id로 지금 이름을 읽고, 지난 instance와 session origin은 그때의 이름이다"로, `renamed`의 observe에서 `event:WorkflowRenamed`를 빼고 `event:StateChanged`.
    - `workflow-delete`: step을 "도는 instance를 멈추고 object graph로 workflow를 지운다(그 workflow를 시작하는 job과 job run, SDK 검토 기록을 지우고 instance와 session 기록은 남긴다). commit 뒤 창 배치의 desk·탭을 지우고 `ObjectRemoved`를 낸 뒤 폴더를 지운다. clean_up 지정 시 follow-up을 인계한다"로, observe의 `event:WorkflowRemoved`를 `event:ObjectRemoved`로, `ledger:jobs`, `ledger:flow_sdk_reviews`를 더한다. 두 flow의 `code`에 `packages/core/workflows/objects.ts`, `packages/core/main/daemon/wiring/workflows-files.ts`.
    - id를 적는 것이 보이는 flow(`ListWorkflows`, workflow import·save)의 step에 "id가 없는 정의는 id를 받는다" 한 줄, job 만들기 flow의 step에 "workflow_start는 정의 id로 저장한다" 한 줄. `node tools/flows.ts index --area automation`으로 찾는다.
    - `tests/core-rest.yaml`: `workflows/service_test.ts`의 `covers`를 새 test에 맞추고, 새 test file을 더했으면 그 줄.

### 정한 것

- id는 `workflow.yaml`의 `id` 칸이다: 폴더를 사람이나 agent가 `mv`로 옮겨도 id가 따라간다. 접두사는 `wfl`이다(`wfi`는 instance다).
- program이 id 없는 정의에 id를 적는다(목록을 읽을 때): 정의는 agent가 file tool로 쓰므로 만들 때 program이 끼지 않는다.
- 같은 id가 두 폴더에 있으면 `workflow.yaml` 수정 시각이 이른 쪽이 id를 지킨다: 폴더 복사(사람의 `cp -r`, agent의 file 쓰기)는 새 file을 만들어 복사본이 늘 늦다.
- 이름(planner가 정함): 살아 있는 것(job 행의 화면과 CLI, desk, sidebar의 정의)은 읽을 때 id로 지금 이름을 풀어 보인다. 기록(지난 instance·run, session의 workflow origin)은 그 행을 쓴 때의 이름을 보인다. 그래서 행의 이름 칸은 지우지 않고 이름 바꿈이 고치지 않는다: one-off instance와 지운 workflow의 instance는 정의가 없어 이름밖에 없고, route 출력·SDK `SessionInfo.workflow`의 모양을 바꾸지 않는다.
- session의 `workflow_origin`은 모양을 바꾸지 않고 `instance`(이미 id)로 workflow를 가리킨다: origin에 칸을 더하면 SDK type이 바뀌어 SDK 판을 올려야 하고, instance가 이미 `workflow_id`를 갖는다(planner가 정함).
- `workflow_id`가 없는 `workflow_start` job(옮길 때 정의가 없던 것)은 돌지 않고 `target_unavailable`로 보인다: 지금도 그런 job은 시작할 때마다 `not_found`로 실패한다. 지우지 않는다(지워지는 것을 바꾸지 않는다).
- `approvals.workflow_modes`는 지금처럼 이름으로 둔다: 이름 바꿈·지움에 그 설정을 맞추는 것은 `object-graph-holes`의 일이고(roadmap 정한 것 8), 이 task가 바꾸면 그 설정 file의 data step이 하나 더 든다.
- 이름 바꿈은 그래프를 지나지 않는다: file kind가 writer에 닿는 command는 `objects.remove`뿐이고(declare 4), id로 가리키는 참조에는 따라갈 것이 없다(planner가 정함).
- 가(id와 옮기기)를 먼저 끝내 check를 통과시킨다: 저장된 data를 옮기는 부분을 쓰는 쪽 변경과 떼어 보고 되돌릴 수 있게 한다(planner가 정함).

## 끝남

- 가를 마친 commit에서 `npm run check`가 통과하고, 끝에서 다시 통과한다.
- 위험 test 첫째(migration, 임시 data root에 옛 꼴의 `workflow.yaml` 셋(두 project에 같은 이름 하나 포함)과 SQLite file 하나): "data step 셋을 돌리면 모든 정의가 서로 다른 id를 갖고, 옮기기 전에 이름으로 가리키던 job·instance·SDK 검토 기록·저장된 desk와 탭이 모두 같은 정의의 id를 가리키며, 정의가 없는 one-off·지운 workflow의 instance는 id 없이 이름이 그대로이고, 두 번 돌려도 결과가 같다."
- 위험 test 둘째(core 경계, 그래프를 올린 writer): "workflow를 지우면 그 workflow를 시작하는 job과 그 job run, 그 workflow의 SDK 검토 기록만 지워지고, 다른 project의 같은 이름 workflow의 job과 그 workflow의 instance·session 기록은 남으며, 그 뒤 이름을 바꾼 다른 workflow의 job은 바뀐 폴더로 시작되고 job 목록에 바뀐 이름으로 나온다." 입력(`workflows/delete`·`workflows/rename`)부터 그래프와 job 시작·읽기까지 이어 본다.
- 위험 test 셋째(순수 함수, 2의 규칙): "id 없는 `workflow.yaml`은 id를 받고 주석과 다른 칸이 그대로이며, 같은 id를 가진 두 폴더 가운데 수정 시각이 늦은 쪽만 새 id를 받는다."
- 남지 않음: `grep -rn "renameLedger\|deleteLedger\|WorkflowLifecycle\|publishRenamed\|publishRemoved\|updateLayoutOnRename\|updateLayoutOnDelete\|renameWorkflowInLayoutText\|updateWorkspaceLayoutForWorkflowRename\|renameWorkflowDesk\|snapshotWorkflowJobs\|updated_jobs" packages tests`가 0줄이다. `grep -rn "WorkflowRenamed\|WorkflowRemoved" packages tests`가 0줄이다(lead가 `transient.ts`·`remote/allowlist.ts`를 고친 뒤).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check(가를 마친 commit과 끝의 `npm run check`, data step을 옛 data root 사본에 돌린 결과)
- 등록할 것: `assembly.ts`의 `WIRINGS` 맨 뒤 wiring의 `schemaStepsAfterTeams`에 schema step 둘과 `schema-steps.lock.json`의 `{id, sha256}` 둘, data step 셋의 자리(`workflowsWiring`의 `dataSteps`면 없음), `packages/protocol/events/transient.ts`와 `packages/protocol/remote/allowlist.ts`에서 `WorkflowRenamed`·`WorkflowRemoved` 빼기, `packages/protocol/workflows/mod.ts`, `packages/core/main/daemon/object-declarations.ts`(`workflowObjects({ directory })`, `follow-ups/objects.ts`), `project-docs/flows/`. 끝난 뒤 `architecture/workflow.md`의 "정의의 자리와 신원 1"(신원이 id가 된다)과 "Layout"은 lead가 고친다(README "lead가 할 일").
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것
- 넘길 줄: 소유 밖에서 최소로 맞춘 곳
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 기록(지난 instance, session origin)과 그것을 id로 풀지 않는 곳은 이름 바꿈 뒤 옛 이름이다(정한 것대로). `approvals.workflow_modes`는 이름을 바꾸면 맞지 않는다(지금과 같다). 그 밖에 없으면 "없음"

## lead가 더함

- `wiring/cascade.ts`의 자기 `summarizeJobRow`(`snapshotAppJobs`, `snapshotWorkflowJobs`가 쓴다)를 `jobsReferencing(q, target)`(`jobs/mod.ts`, `object-kinds-job-artifact`가 냈다)로 바꾼다. `jobsReferencing`은 `JOB_OBJECTS`의 참조만 읽으므로 먼저 job → workflow 참조를 `jobs/objects.ts`에 선언한다.
