# agent-memory-screen

Agents 탭의 memory 칸을 글 상자에서 항목 목록(항목마다 고치고 지운다)으로 바꾸고, 옛 memory file을 가리키던 남은 길(shell main의 [Memory] 열기와 IPC, cascade·update 인계 글의 `memory.md`)을 항목에 맞춘다. 사람과 agent가 명령으로 항목을 읽는 `lophn memory list`를 더한다(roadmap 모양 5 "Agents 탭과 명령으로 본다").

- 단위: agent-memory (wave 2)
- 선행: agent-memory-entries. 항목 schema와 route 위에 선다.
- 소유(이 task만 고친다):
  - `packages/shell/renderer/workspace/agents/{agents-tab.tsx,core-source.ts,core-extensions.ts}`, `packages/shell/renderer/workspace/agents/editor/tab-works.tsx`
  - `packages/shell/main/editor/{memory.ts,ipc.ts}`, `packages/shell/ipc/memory.ts`, `packages/shell/preload/memory-api.ts`
  - `packages/design/i18n/catalog/agents.ts` (여러 task가 key만 더하는 file)
  - `tools/wireframes/pages/screens/agents-tab.tsx` (memory 칸의 wireframe. 지금 없다)
  - `packages/core/main/daemon/wiring/{cascade.ts,updates.ts}` (인계 글의 `memory.md`)
  - `packages/cli/commands/memory.ts` (새 file. 읽기 명령 하나, 본보기 `packages/cli/commands/ask.ts`)
- 읽을 것:
  - architecture: `project-docs/architecture/agent-definition.md` "memory", `ui-kit.md`, `settings.md`
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` 모양 5 "사람이 보고 고친다", "잃는 것"
  - 본보기(화면): `tools/wireframes/pages/screens/agents-tab.tsx`, `ui-design` skill(wireframe을 먼저 고치고 옮긴다)
  - boundary·module: `boundary-catalog.yaml`의 `shell`, `design`, `module-catalog.yaml`의 `packages/shell/renderer`, `packages/shell/main`
- 계약:
  - 쓰는 것: `agent-memory-entries`의 `packages/protocol/lophn-agent/memory.ts`(항목 schema와 route).
  - 내놓는 것: 없다(화면).
- 등록할 것(lead가 고친다): `packages/shell/preload/shell.ts`(memory API를 걷거나 바꾸면), wireframe gallery `tools/wireframes/pages/index.ts`, `project-docs/flows/`(IPC channel, CLI 명령), CLI 명령 표에 `memory` 등록.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.
