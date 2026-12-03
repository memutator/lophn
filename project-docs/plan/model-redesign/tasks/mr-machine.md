# mr-machine

모바일 `Act as hub` 대칭 제어, 통합 Custodian 보관 피드백, 컨텍스트 인지 `lophn send` 및 `Transfers / Share` 모달, 오프라인 E2EE `browser_vault` carry, `Home` `WorkspacesPanel` 컴퓨터별 분리 및 원격 `Project Settings`를 구현한다.

- 단위: mr-machine (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/protocol/remote/`
  - `packages/protocol/folder/transfers.ts`
  - `packages/core/folder/`
  - `packages/core/secrets/vault-sync.ts`
  - `packages/core/main/daemon/wiring/{context,folder,remote,secrets}.ts`
  - `packages/cli/commands/send.ts`
  - `packages/mobile/src/`
  - `packages/shell/renderer/desktop/transfers/`
  - `packages/shell/renderer/desktop/connection/{remote-panel,sync-panel,export-workflow-dialog}.tsx`
  - `packages/shell/renderer/shell/{left-sidebar,workspaces-panel}.tsx`
  - `packages/shell/renderer/workspace/settings/{project-settings,project-settings-page}.tsx`
  - `packages/shell/renderer/conversation/`
  - `packages/design/i18n/catalog/{mobile-carry,settings-sync,workspace-settings}.ts`
  - `project-docs/flows/areas/{remote,folder,mobile}.yaml`
  - `project-docs/flows/tests/{folder,remote,secrets}.yaml`
- 읽을 것:
  - architecture: `project-docs/architecture/multi-computer.md`, `project-docs/architecture/remote.md`, `project-docs/architecture/folder-sync.md`

## 할 일

1. 모바일 `ComputerScreen`에 `Keep running`·`Act as hub` 토글을 대칭 노출하고, 오프라인 컴퓨터별 Custodian 보관 내역(VM Hub / Phone / Shared Folder)을 백엔드와 UI에 표시한다.
2. `lophn send`에 `target_project`·`suggested_path`와 `transfers/place` 경로 검증 배치를 추가하고, 데스크톱 `Transfers / Share` 모달(파일 드래그앤드롭 + 체크리스트 설정 내보내기 + 3단계 진행 표시 + `[Place in project]` / `[Review & Apply]`), 대화 내 Transfer Card, `export-workflow-dialog.tsx` 체크리스트 수정을 구현한다.
3. 오프라인·듀얼부팅 머신 간 브라우저 프로필·로그인 동기화를 위해 컴퓨터 공개키별 E2EE `browser_vault` carry(`machines/<mch>/vault.json`)를 추가한다.
4. `Home` `WorkspacesPanel`을 머신별 분리 표시로 통일하고, 원격 컴퓨터 프로젝트의 `Project Settings` 조회·편집과 `My computers` 저수준 네트워크 설정의 `Advanced` 접기를 지원한다.

## 끝남

- `npm run check`, renderer build, `packages/mobile` `typecheck` 및 `test` 통과.
- 위험 test: E2EE `browser_vault` 암복호화 왕복 및 비인가 머신 복호화 거부, `transfers/place` 경로 탈출(`..`) 차단이 검증된다.
