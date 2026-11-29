# object-graph-holes

정책이 비어 있던 참조를 roadmap 정한 것 8의 원칙(기록은 남기고 "지워진 대상"으로 보인다. 설정과 배치처럼 대상 없이는 뜻이 없는 것은 같이 지운다)으로 선언해 메우고, 선언 전체로 "대상이 없는 참조"를 걷는 고아 찾기와, 선언 없이 다른 object의 id를 담는 칸을 잡는 check를 더한다.

- 단위: object-graph (wave 3)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/config/object-references.ts` (앱을 지우면 `shell.keybindings`의 `app.panel:<app>:…`, `sync.app_policies`, `approvals.permission_rules`의 projects, `lophn-agent.call_policy`의 그 앱 줄을 지운다. workflow를 지우면 `approvals.workflow_modes`의 그 줄을 지운다)
  - `packages/core/lophn-agent/session/objects.ts` (`sessions.opened_by_app`은 남긴다)
  - `packages/core/apps/annotations/objects.ts` (artifact를 지우면 거기 단 annotation은 같이 지운다)
  - `packages/core/runs/objects.ts` (새 file. session을 지워도 `runs.session`은 남는다), `packages/core/jobs/objects.ts` (`job_runs.session`은 남는다)
  - `packages/core/main/daemon/wiring/agent-delete.ts` (앱을 지우면 agent 정의의 `remote_apps`에서 그 앱 줄을 지우는 commit 뒤 정리)
  - `packages/core/object-graph/orphans.ts` (새 file), `packages/core/main/daemon/wiring/object-graph.ts` (기동 때 고아 찾기)
  - `tools/check-objects.ts` (새 file. 빠진 선언을 잡는 check)
- 읽을 것:
  - architecture: `project-docs/architecture/settings.md`, `keybindings.md`, `approval.md`, `folder-sync.md`(`sync.app_policies`), `run.md`, `annotation.md`, `agent-call.md`
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "구멍", 모양 2 "고아 찾기"·"빠진 선언을 check가 잡는다"(protocol zod의 `idSchema` 표시는 되고, ledger 표와 설정은 선언이 먼저다), 정한 것 4·8
  - boundary·module: `boundary-catalog.yaml`의 `config`, `approvals`, `runs`, `jobs`, `agent-sessions`, `module-catalog.yaml`의 `tools`, AGENTS.md "속도"(check와 test의 구분: 소스를 글로 읽는 test는 쓰지 않는다)
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴(`LedgerReference.table`·`column`, `SettingsReference.key`), `packages/core/main/daemon/object-declarations.ts`의 목록, `object-graph-run`의 실행.
  - 내놓는 것: 고아 찾기(`object-graph-run`의 다시 하기가 놓친 것을 기동 때 걷는다), `npm run check`의 새 단계.
- 등록할 것(lead가 고친다): `tools/check.ts`(새 check 단계), `packages/core/main/daemon/object-declarations.ts`(`runs/objects.ts`), `project-docs/flows/`.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.
