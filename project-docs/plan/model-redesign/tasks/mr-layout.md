# mr-layout

Arc식 탭별 독립 Split은 유지하면서 Agent Workspace Gravity, 멀티 leaf `Pane Stack` 제거, Float·Detached 직관화, 종료된 워크플로 Desk 정리, Paseo/Orca/T3 참고 2단계 세션 복구(Hot Reattach + Cold `Sleeping` 지연 복구)를 구현한다.

- 단위: mr-layout (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/shell/main/layout/`
  - `packages/shell/renderer/shell/desk-model.ts`
  - `packages/shell/renderer/shell/float-model.ts`
  - `packages/shell/renderer/shell/global-floats/`
  - `packages/shell/renderer/workspace/open-policy.ts`
  - `packages/shell/renderer/workspace/use-surface-requests.ts`
  - `packages/shell/renderer/workspace/desk-switcher.tsx`
  - `packages/shell/renderer/workspace/kinds/{agent.tsx,terminal.tsx,host.ts}`
  - `project-docs/flows/areas/workspace.yaml`
  - `project-docs/flows/tests/shell.yaml`
- 읽을 것:
  - architecture: `project-docs/architecture/workspace-layout.md`, `project-docs/architecture/workspace-session.md`, `project-docs/architecture/terminal-agent.md`

## 할 일

1. **Agent Workspace Gravity**: 에이전트가 여는 `browser`·`terminal` 작업 탭과 터미널 내 로그인 URL이 해당 `owner`가 현재 펼쳐진 Split/Group 또는 확장된 Float를 따라 열리게 한다(백그라운드일 때만 기존 `minimized` Float).
2. 멀티 leaf Split 안의 숨은 `Pane Stack`(`‹ 1/3 ›`)을 걷어내고(단일 leaf `Tab Group` 폴더는 유지, 기존 다중 스택은 읽을 때 펼침), 수동 Float는 `pinned: true` 기본값, Detached 창 OS `×`는 탭 닫기(`[Dock]`으로 복귀), `DeskSwitcher`에 완료된 워크플로 Desk 정리 액션을 둔다.
3. **2단계 세션 복구**: `agent` 탭(`ses_`)과 복구 대상 `terminal` 탭(최신 `cliSessionId`를 추적하는 코딩 에이전트 탭 및 Split 구성원/이름 지정 셸)을 레이아웃에 저장하고, Core 생존 시 즉시 재연결(Tier 1), 콜드 재시작 시 프로세스 즉시 스폰 없이 `Sleeping` 슬롯(`[Resume session]` 클릭·포커스 시 지연 복구, 실패 시 바인딩 유지 + `[Retry resume]`)으로 복원한다(Tier 2).

## 끝남

- `npm run check` 및 renderer build 통과.
- 위험 test: 콜드 재시작 시 PTY를 즉시 띄우지 않고 `Sleeping` 슬롯과 최신 `cliSessionId`·`draft`를 보존하며, 멀티 leaf 레거시 스택을 손실 없이 펼친다.
