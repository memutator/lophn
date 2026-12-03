# mr-workflow

워크플로 모델을 `flow.ts` + 선언형 `workflow.yaml` 헤더 + `workflow.md`로 단일화하고, Playbook·코드 열람, `StartBox` 단순화, 스마트 `[Continue]` 통합, `[Save as workflow]` 승격, 사이드바·패널 `derived_status` 정합화를 구현한다.

- 단위: mr-workflow (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/protocol/workflows/`
  - `packages/core/workflows/`
  - `packages/core/agent-workspaces/skills/write-workflow/`
  - `packages/shell/renderer/workflow/`
  - `packages/shell/renderer/workspace/sidebar/workflow-panel.tsx`
  - `packages/shell/renderer/workspace/sidebar/workspace-left-sidebar.tsx`
  - `packages/design/i18n/catalog/workflow.ts`
  - `project-docs/flows/areas/workflows.yaml`
  - `project-docs/flows/tests/workflows.yaml`
- 읽을 것:
  - architecture: `project-docs/architecture/workflow.md`

## 할 일

1. `compileYamlStepsToFlowCode`로 선언형 YAML `steps:`도 동일한 `flow.ts` 실행 경로로 합치고, 상세·실행 조회에 `doc`(`workflow.md`)과 `flow_code`(`flow.ts`)를 실어 Playbook 및 코드 인스펙터로 보여준다.
2. 구조화된 `inputs`가 있을 때 `StartBox`의 `text`를 선택값으로 바꾸고 시작 옵션을 통일한다.
3. `[Retry]`/`[Resume]`/`[Resume with updated code]`를 스마트 `[Continue]`(`code_changed`일 때만 `[Continue with updated code]`)로 합치고, `One-off`/`Overridden` 실행에 `[Save as workflow]`를 더하며, `One-off`의 `[← All runs]` 이동과 `implement · #2` 표기, 잡힌 예외 `"handled"` 표기, `derived_status` 상태 점을 맞춘다.

## 끝남

- `npm run check` 및 renderer build 통과.
- 위험 test: 선언형 `steps` 컴파일 및 `inputs` 전용 시작, `Save as workflow` 저장이 정상 동작한다.
