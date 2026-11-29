# object-kinds-job-artifact

job과 artifact(와 거기 단 annotation)를 그래프의 종류로 옮긴다: job이 가리키는 앱·agent·project의 참조를 jobs 쪽에서 선언하고, 부르는 곳 없는 jobs의 지우기 함수를 지우며, artifact 지우기(file에 사는 kind)를 `objects.remove`로 writer를 지나게 하고 지우기 확인 창의 artifact 갈래를 preview로 바꾼다.

- 단위: object-kinds (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/jobs/{commands.ts,commands_test.ts,mod.ts,objects.ts,objects_test.ts}` (`eraseJobsOfAgent`·`eraseJobsOfWorkflow`·`renameJobsOfWorkflow`처럼 부르는 곳 없는 함수를 지운다)
  - `packages/core/projects/artifacts/{mod.ts,objects.ts,artifacts_test.ts}`
  - `packages/core/apps/annotations/{retention.ts,objects.ts}`
  - `packages/core/main/daemon/wiring/projects.ts` (artifact 지우기 memory route)
  - `packages/core/main/daemon/wiring/cascade.ts` (`wrapCascadeMemoryHandlers`의 artifact 갈래)
  - `packages/core/main/daemon/wiring/workspace-reader.ts` (`scanImpact`의 artifact 갈래)
  - `packages/shell/main/artifact/{delete.ts,delete_test.ts}` (쓰이지 않는 shell 쪽 지우기. sidebar 지우기는 이미 core `artifacts/delete`를 부른다)
- 읽을 것:
  - architecture: `project-docs/architecture/job.md`, `artifact.md`, `annotation.md`, `layers.md` 지키는 것 6·8
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "같은 일이 두 번 적힌 곳", "구멍"(artifact를 지워도 남는 annotation은 `object-graph-holes`가 메운다. 여기서는 지금처럼 남긴다), 정한 것 5
  - boundary·module: `boundary-catalog.yaml`의 `jobs`, `projects`, `apps`, `module-catalog.yaml`의 `packages/core/jobs`(다른 module의 표를 SQL로 읽지 않는다), `packages/core/projects`
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴(`LedgerReference`, `objectRemove`), `object-graph-run`의 실행, wave 0이 만든 `packages/core/jobs/objects.ts`.
  - 내놓는 것: job kind와 job → 앱·agent·project 참조의 선언(`object-kinds-agent`가 `agent-delete.ts`의 job 지우기 중복을 지우며 기댄다), artifact kind와 annotation 참조의 선언. job → workflow 참조는 `object-kinds-workflow`가 id로 선언한다(여기서는 적지 않는다).
- 등록할 것(lead가 고친다): `packages/core/main/daemon/object-declarations.ts`, `project-docs/flows/`.

## 할 일

job의 지우기 SQL은 지금 셋이다: 쓰이는 `wiring/agent-delete.ts`의 `eraseJobsOfAgent`(줄 135-170), 쓰이는 `wiring/workflows.ts`의 `deleteLedger`, 부르는 곳 없는 `jobs/commands.ts`의 `eraseJobsOfAgent`·`eraseJobsOfWorkflow`·`renameJobsOfWorkflow`(줄 336-407). 부르는 곳 없는 것은 쓰이는 것과 고르는 job이 다르다(handle도 보고 범위 agent는 workspace로 좁힌다). 선언은 **쓰이는 쪽**을 따른다: 무엇이 지워지고 남는지 바꾸지 않는다(README 정한 것).

1. job kind와 job이 가리키는 참조를 `packages/core/jobs/objects.ts`에 둔다(wave 0이 job kind와 job → 앱 참조를 만들었다). 근거: `job.md`, module `packages/core/jobs`(다른 module의 표를 SQL로 읽지 않는다: 모두 `jobs` 표만 읽는다), roadmap 모양 1.
   - job kind: `lives: "ledger"`, `lifecycle: ["delete"]`, `label`은 job 제목(없으면 null), `erase`는 `store.ts`의 `deleteJob`(job run 뒤 job 행) 뒤 `jobsChanged(tx)`. wave 0이 이미 이렇게 적었으면 그대로 둔다.
   - `jobs.jobs.creator_agent`: `from: "job"`, `to: "agent"`, `by: "id"`, `column: "creator_agent"`, `on_delete: "cascade"`, `on_archive: "keep"`. `find`: `creator_agent = ?`.
   - `jobs.jobs.action.$.agent`: `from: "job"`, `to: "agent"`, `by: "id"`, `on_delete: "cascade"`, `on_archive: "keep"`. `find`: `json_extract(action, '$.kind') = 'agent_run' and json_extract(action, '$.agent') = ?`. 두 참조를 합치면 지금 `agent-delete.ts`의 `eraseJobsOfAgent`가 고르는 job과 같다(handle을 보지 않고 workspace로 좁히지 않는다. `action.agent`는 만들 때 푼 agent id다, `protocol/jobs/values.ts`의 `jobActionSchema`).
   - project 참조 셋. project는 지울 수 없어 `on_delete`는 `keep`이다(roadmap "하지 않는 것"). `on_archive`는 지금 job을 쉬게 하는 것(`ports.ts`의 `isJobTargetUnavailable`, `target_unavailable`)만 `pause`다.
     - `jobs.jobs.action.$.project`(workflow_start): `on_archive: "pause"`.
     - `jobs.jobs.action.$.agent_workspace.id`(agent_run, `agent_workspace.kind`가 `project`인 것): `on_archive: "pause"`. 앱인 것은 wave 0의 job → 앱 참조다.
     - `jobs.jobs.creator_workspace`(값이 `prj_`인 것): `on_archive: "keep"`.
   - job → workflow 참조는 적지 않는다(`object-kinds-workflow`가 id로 선언한다).
2. `jobs/commands.ts`의 `remove` handler(`jobDelete`)가 `loadOwned` 검사 뒤 `deleteJob`·`jobsChanged` 대신 `tx.port(objectGraph).remove({ kind: "job", id: input.job })`를 부른다. 결과는 그대로 `{ job }`. 근거: declare 정한 것("지우는 command가 자기 검사 뒤 부른다"), flow `job-delete`.
3. 지운 job의 명세를 job module 한 곳에서 낸다. `jobs/commands.ts`에 `jobsReferencing(q: Query, target: ObjectRef): ErasedJobSpec[]`를 두고 `mod.ts`로 낸다: 이 file의 job 참조 가운데 `to`가 `target.kind`인 것의 `find`로 job id를 모아(겹치면 하나) 그 job의 `{id, title, summary}`를 id 순으로 돌려준다. `summary`는 지금 follow-up 글에 쓰는 꼴 그대로(`wiring/cascade.ts`의 `summarizeJobRow`와 `agent-delete.ts`의 `summarizeJob`이 같은 글을 낸다: `"<every … at …|on <source>.<event>|scheduled> -> <agent …|tool <app>.<tool>|workflow <project>/<workflow>>"`)다. 그 함수를 `jobs/commands.ts`로 옮기고, 지금 `jobs/commands.ts`에 있는 다른 꼴의 `summarizeJobRow`(부르는 곳 없는 `eraseJobRows`만 쓴다)를 지운다. `object-kinds-agent`와 `object-kinds-workflow`가 지우기 앞에 이것으로 follow-up에 실을 job 목록을 읽는다. 근거: `cascade.ts`의 `buildDeleteHandoffBody`("Erased jobs"), 아래 정한 것.
4. 부르는 곳 없는 함수를 지운다: `jobs/commands.ts`의 `eraseJobsOfAgent`, `eraseJobsOfWorkflow`, `renameJobsOfWorkflow`, `eraseJobRows`와 `mod.ts`의 그 export. `packages/core/jobs/commands_test.ts`의 test "eraseJobsOfAgent, eraseJobsOfWorkflow, and renameJobsOfWorkflow clean up and update jobs deterministically"(줄 235)를 지운다(지운 함수를 지키는 test다, `write-test` "설계와 안 맞는 옛 test는 지운다"). `eraseJobsOfApp`은 wave 0이 지웠다. 근거: roadmap "같은 일이 두 번 적힌 곳".
5. annotation kind와 annotation → artifact 참조를 새 file `packages/core/apps/annotations/objects.ts`에 둔다.
   - annotation kind: `lives: "ledger"`, `lifecycle: ["delete"]`, `label`은 `note`의 첫 줄(80자까지, 행이 없으면 null), `erase`는 `retention.ts`의 `deleteAnnotations(tx, [id])`(screenshot blob 참조, ref, 행, 비게 된 묶음). `retention.ts`의 sweep은 그대로 둔다. 근거: `annotation.md` 지키는 것 20.
   - `apps.annotation_batches.artifact`: `from: "annotation"`, `to: "artifact"`, `by: "id"`, `table: "annotation_batches"`, `column: "artifact"`, `on_delete: "keep"`, `on_archive: "keep"`. `find`는 `target_kind = 'artifact'`이고 그릇 칸(`project`나 `app`)과 `artifact`가 대상과 같은 묶음의 annotation들. 지금 artifact를 지워도 annotation은 남는다(같이 지우는 것은 `object-graph-holes`). 근거: roadmap "구멍", 정한 것 8.
6. artifact kind를 새 file `packages/core/projects/artifacts/objects.ts`에 둔다: `lives: "file"`, `lifecycle: ["delete"]`, id 꼴은 `<그릇 id>/<name>`(예 `prj_…/report`, 아래 정한 것), `label(q, id)`는 `<name>`(id 꼴이 아니면 null), `erase` 없음(폴더는 route가 지운다). id를 만들고 푸는 함수 둘(`artifactObjectId(workspace, name)`, `artifactOfObjectId(id)`)을 같은 file에 둔다. `label`이 file을 읽지 않으므로 값(`ARTIFACT_OBJECTS`)으로 낸다. file을 읽어야 하는 file kind는 `agentObjects({ directory })`처럼 reader를 닫은 factory로 낸다(workflow가 그렇다): `label`·`status`가 ledger `Query`만 받아도 계약을 바꾸지 않는다. 근거: `artifact.md` 모델("신원은 `{project, name}`이나 `{app, name}`이다").
7. artifact 지우기(memory route `artifacts/delete`)가 그래프를 지나게 한다. `projects/artifacts/mod.ts`의 `artifactHandlers`가 `removed(ref: ObjectRef): Promise<Result<unknown>>`를 받고, `remove` handler는 지금 검사(`authorizeArtifactDelete`, `deleteArtifactFolder`의 slug·symlink·realpath)와 폴더 지우기가 성공한 뒤 `removed({ kind: "artifact", id })`를 부른다. 그것이 실패하면 log만 남기고 지금 결과(`deleted: true`)를 돌려준다. `wiring/projects.ts`가 `artifactHandlers(ctx.root.path, (ref) => ctx.objects.remove(ref))`로 끼운다(declare: file에 사는 kind의 지움은 `objects.remove`로 writer를 지난다). 근거: declare 정한 것, `artifact.md` 지키는 것 24(폴더 하나만 지운다), boundary `projects`.
   - sidebar의 지우기(`shell:artifact-delete`)는 이미 이 route를 부른다(`packages/shell/main/desktop/wiring/artifact.ts`의 `remove`가 `ctx.coreInternal("memory", "artifacts", "delete", input)`). 그래서 지우는 길은 하나이고 sidebar 지우기도 `ObjectRemoved`를 낸다. 쓰이지 않는 `packages/shell/main/artifact/delete.ts`(`deleteArtifactFolder`, `nodeArtifactDeleteFs`)와 `delete_test.ts`를 지운다. 그 test의 단정(그 폴더만 지운다, 안의 symlink는 따라가지 않고 link만 지운다, realpath가 artifacts 밖이면 거절, 이름 검사)이 `projects/artifacts/artifacts_test.ts`의 `artifacts/delete` test에 다 있는지 보고 빠진 것은 그 test 표에 더한다(`write-test`: 지우는 test가 지키던 경계 검사를 같이 없애지 않는다).
8. 지우기 확인 창의 artifact 갈래를 preview로 바꾼다. `wiring/workspace-reader.ts`의 `scanImpact` artifact 갈래(줄 1345-1412)에서 `immediate`를 `ctx.objects.preview(q, { kind: "artifact", id }, "delete")`의 결과로 만든다: 첫 줄은 지금 글 `Artifact folder artifacts/<name>`, 그 뒤 `outcome`이 `removed`인 group마다 `"<count> <reference>"` 한 줄(지금 artifact에는 없다. `kept`인 annotation은 싣지 않는다). wave 0이 앱 갈래에 같은 일을 하며 `scanImpact` deps에 preview를 넣었으면 그 길을 쓴다. 대상이 없는지(not_found) 보는 지금 검사와 `mentioned`(flow literal, skill 글)는 그대로다. 근거: declare 정한 것("`impact.read`가 `immediate`를 그것에서 만든다").
9. `wiring/cascade.ts`의 `wrapCascadeMemoryHandlers` artifact 갈래는 바꿀 것이 없는지 본다: 감싼 route가 이제 안에서 그래프를 부를 뿐이고, 영향 조회 → 지우기 → follow-up 인계(`hand_off`의 실행, declare 정한 것) 순서는 그대로다. 고쳤으면 보고한다.
10. 위험 test(아래 끝남)를 wave 0이 만든 `packages/core/jobs/objects_test.ts`에 더한다(준비: 그 file의 ledger 준비를 같이 쓴다. 순수 `find`와 `jobsReferencing`이라 그래프 실행은 필요 없다).
11. `project-docs/flows/`(`flows` skill):
    - `areas/automation.yaml`의 `job-delete`: 둘째 step을 "자기 검사 뒤 object graph로 지운다. job kind의 지우기가 job run과 job 행을 지운다"로, `deleted`의 observe에 `event:ObjectRemoved`를 더하고 `code`에 `packages/core/jobs/objects.ts`를 더한다.
    - `areas/projects.yaml`의 `artifacts-delete`: step을 "대상 폴더를 검증해 지운 뒤 `objects.remove`로 artifact를 object graph에서 지운다(annotation은 남는다, `ObjectRemoved`). clean_up 지정에 따라 후속 정리를 인계한다"로, observe에 `event:ObjectRemoved`를 더한다. `code`에 `packages/core/projects/artifacts/objects.ts`, `packages/core/main/daemon/wiring/projects.ts`.
    - `areas/projects.yaml`의 `artifact-delete`(sidebar): `code`에서 `packages/shell/main/artifact/delete.ts`를 빼고 step의 검사 줄을 "main이 core `artifacts/delete`를 부르고 core가 이름·symlink·realpath를 검사해 지운다"로 바꾼다.
    - `tests/shell.yaml`의 `packages/shell/main/artifact/delete_test.ts` 줄을 지우고 그 `covers`(`artifact-delete:deleted`, `artifact-delete:forbidden`)를 `tests/core-rest.yaml`의 `projects/artifacts/artifacts_test.ts` 줄로 옮긴다.
    - `tests/core-rest.yaml`: `packages/core/jobs/objects_test.ts` 줄의 `covers`에 더하고(`covers`는 `node tools/flows.ts index --area agents`·`automation`에서 agent 지우기의 job 갈래 outcome을 고른다. 맞는 outcome이 없으면 `job-delete:deleted`), `jobs/commands_test.ts` 줄에서 지운 test만 덮던 outcome이 있으면 뺀다.

### 정한 것

- 선언은 쓰이는 `agent-delete.ts`의 고르기(만든 agent이거나 `agent_run`이 부르는 agent)를 따르고 부르는 곳 없는 `jobs/commands.ts`의 고르기(handle, workspace 좁히기)는 버린다: 지금 지워지는 job을 바꾸지 않는다.
- 지운 job의 명세(`jobsReferencing`)를 job module이 낸다: 그래프의 결과는 `ObjectRef`뿐이고 commit 뒤에는 job 행이 없어, follow-up 글의 제목과 요약은 지우기 앞에 같은 선언으로 읽어야 한다. 같은 글을 내는 함수가 셋(cascade, agent-delete, jobs) 있던 것을 하나로 모은다.
- artifact의 object id는 `<그릇 id>/<name>`이다: artifact에는 바뀌지 않는 id가 없고 신원이 `{project | app, name}`이며, 그릇 id의 접두사(`prj_`, `app_`)가 그릇 종류를 가른다. artifact는 이름 바꾸기가 없어 id를 따로 주지 않는다.
- artifact 폴더를 지운 뒤 그래프 지우기가 실패해도 성공으로 돌려준다: 폴더는 이미 없고, 지금 artifact를 가리키는 ledger 참조는 모두 `keep`이라 tx 안에서 바뀌는 것이 없다.
- job run은 job과 같이 지운다(job kind의 `erase`): 지금 코드가 그렇고, run을 job과 따로 보이는 화면·명령이 없다. 문서의 "job run 기록은 남는다"는 넘길 줄로 lead에게 넘긴다.
- `label`은 폴더를 보지 않는다: 있는지는 route가 지우기 앞에 이미 본다(`not_found`).

## 끝남

- `npm run check`가 통과한다.
- 위험 test(`jobs/objects_test.ts`): "agent를 가리키는 job 참조 둘은 그 agent가 만든 job과 그 agent를 부르는 `agent_run` job만 찾고, 다른 agent가 만든 job과 다른 agent를 부르는 job, `tool_run`·`workflow_start` job은 찾지 않으며, `jobsReferencing`이 그 job들의 제목과 요약을 겹침 없이 돌려준다." 여러 경우는 준비 한 번에 표로 돈다.
- 남지 않음: `grep -rn "eraseJobsOfWorkflow\|renameJobsOfWorkflow\|eraseJobRows\|nodeArtifactDeleteFs" packages tests`가 0줄이다. `grep -rn "artifact/delete.ts" packages project-docs/flows`가 0줄이다. `grep -rn "eraseJobsOfAgent" packages tests`는 `packages/core/main/daemon/wiring/agent-delete.ts`의 지역 함수만 남는다(`object-kinds-agent`가 지운다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/core/main/daemon/object-declarations.ts`(`apps/annotations/objects.ts`, `projects/artifacts/objects.ts`. `jobs/objects.ts`는 wave 0에서 이미 있다), `project-docs/flows/`(위 11을 lead가 합칠 때 겹치면)
- 안 쓰게 된 export(`ErasedJobSpec`이 `jobs/commands.ts`와 `protocol/base`에 둘 있으면 적는다)
- 정한 것: 위 "정한 것" 밖에서 정한 것. 9에서 고친 것
- 넘길 줄: `project-docs/architecture/app-call.md` "보관한 앱과 지우기"의 "지우지 않는 것"에 든 "job run 기록"은 틀렸다: job을 지우면 그 job의 run은 같이 지워진다(`store.ts`의 `deleteJob`, 지금 코드와 이 task의 job kind `erase`). run을 job과 따로 보이는 화면이나 명령은 없다(`job_run.list`는 job 하나의 run만 읽는다). lead가 계획을 닫을 때 고친다.
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: `annotations` sweep은 그래프를 지나지 않는다. 그 밖에 없으면 "없음"
