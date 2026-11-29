# object-graph-archive

"보관되면 쉰다"를 읽는 쪽 열다섯 군데가 저마다 앱의 status를 묻던 것을 선언의 `on_archive` 정책과 `objectGraphRead.state`로 바꾸고, 보관과 되살림이 `objectGraph.archive`·`restore`를 지나게 한다. 각 자리가 내던 결과(job의 `target_unavailable`, agent의 앱 호출 `not_found`, session 열기 `conflict`, 화면 bind·tray·widget의 거절, skill 배포의 `archived` 표시 등)는 바꾸지 않는다.

- 단위: object-graph (wave 2)
- 선행: 없음
- 소유(이 task만 고친다. 살 단계에서 열다섯 군데를 확정하고 file을 좁힌다):
  - `packages/core/apps/registration/commands.ts` (보관과 되살림 command)
  - `packages/core/apps/{lookups.ts,calls/service.ts,views/table.ts,views/call.ts,tray/handlers.ts,widgets/handlers.ts,events/publish.ts}`
  - `packages/core/jobs/reads.ts`
  - `packages/core/lophn-agent/session/commands.ts`, `packages/core/lophn-agent/run-loop/prepare.ts`, `packages/core/lophn-agent/agents/layers.ts`
  - `packages/core/workflows/{store.ts,agent-primitive.ts}`
  - `packages/core/projects/{lookups.ts,registry/reads.ts}`
  - `packages/core/main/daemon/wiring/{skill-deploy.ts,app-calls.ts,apps.ts,runs.ts,harness.ts,workflows.ts,session-lifecycle.ts,a2a-lists.ts,lophn-agent-team.ts,lophn-agent-registration.ts}`
  - 각 module의 `objects.ts`(on_archive 정책을 적는 곳): `packages/core/{apps,jobs,workflows,router}/objects.ts`, `packages/core/lophn-agent/{session,agents}/objects.ts`
- 읽을 것:
  - architecture: `project-docs/architecture/app-call.md` "보관한 앱과 지우기", `job.md`, `workspace-session.md`, `workflow.md`, `layers.md` 지키는 것 8
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "앱 지우기 하나의 걸음" 아래의 "보관되면 쉰다" 줄, 모양 1 참조 표의 "보관될 때", 정한 것 5
  - boundary·module: `boundary-catalog.yaml`의 `apps`, `app-runtime`, `jobs`, `agent-sessions`, `run-loop`, `workflows`, `projects`
- 계약:
  - 쓰는 것: `object-graph-declare`의 `ARCHIVE_POLICIES`·`objectGraph.archive`/`restore`·`objectGraphRead`, `object-graph-run`의 구현, wave 1이 마친 kind 선언.
  - 내놓는 것: 보관과 되살림이 그래프를 지나는 것(commit 뒤 `on: "archived" | "restored"` 정리가 돈다), 읽는 쪽이 status 대신 그래프의 상태를 묻는 것.
- 등록할 것(lead가 고친다): `project-docs/flows/`.

- 살을 채울 때 볼 것: session을 다시 열 때(`resume`) `objectGraph.restore`를 부르는 곳이 없다(`packages/core/workspaces/directory.ts`). 보관을 정책으로 옮기면서 같이 맞춘다.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.
