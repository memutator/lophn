# mr-agent

5탭 `AgentEditor`를 **Lophn Agent** 단일 시트와 **Coding Preset** 5필드 런처 시트로 분리하고, `harness_choices`를 `dataStep`으로 개별 프리셋 파일로 이관하며, 숨은 별표(`coding_*`) 간접 계층과 `+` 메뉴 중복을 없앤다.

- 단위: mr-agent (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/protocol/lophn-agent/agent-values.ts`
  - `packages/core/lophn-agent/agents/`
  - `packages/shell/renderer/workspace/agents/`
  - `packages/shell/renderer/workspace/add-tab-menu.tsx`
  - `packages/shell/renderer/shell/agent-sections.tsx`
  - `packages/shell/renderer/conversation/composer/account-chip.tsx`
  - `packages/design/i18n/catalog/agents.ts`
  - `project-docs/flows/areas/agents.yaml`
  - `project-docs/flows/tests/lophn-agent.yaml`
- 읽을 것:
  - architecture: `project-docs/architecture/agent-definition.md`

## 할 일

1. `LophnSheet`(`Name/@handle`, `Model`, `Instructions`, `Skills & MCP`, `Permission mode & Browser profile`, Advanced `Isolated context`)와 `CodingPresetSheet`(`Name/@handle`, `CLI Harness`, `Model & Effort`, `Default Account`, `Description` + `Open in`)로 편집기를 재구성하고 기존 `tab-*.tsx` 5개를 지운다.
2. `harness-choices-step.ts` `dataStep`으로 기존 `harness_choices`를 `<handle>-<key>.md` 프리셋으로 이관한다(`agent-values.ts`의 export는 하위 참조 호환을 위해 유지).
3. `coding_*` 별표 즐겨찾기 간접 계층을 걷어내고 `+` 메뉴에서 기본 CLI 런처와 사용자 Coding Preset만 깔끔히 노출한다.

## 끝남

- `npm run check` 및 renderer build 통과.
- 위험 test: `harness_choices` `dataStep` 이관이 기존 값을 손실 없이 분리하고 멱등하게 동작한다.
