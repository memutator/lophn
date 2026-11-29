# plugin-harness-registry-screens

창(renderer, shell main), 폰, gallery가 harness를 닫힌 표(`HARNESS_ADAPTERS`, `GUI_HARNESSES`, `isGuiHarness`, `HARNESS_RUNTIMES`, `HARNESS_ADAPTER_OF_RUNTIME`)에서 읽지 않고 그 컴퓨터의 `coding_agents/list`(등록을 data로 낸 것, `plugin-harness-registry`)에서 읽게 한다. 그러면 plugin harness가 내장과 같은 자리(Coding agents 목록과 즐겨찾기, 터미널 탭의 이름과 GUI 전환, 새 agent의 runtime 목록, 알림 글)에 선다. 다른 컴퓨터의 session은 그 컴퓨터의 목록에서 이름과 icon을 받는다(roadmap 모양 6). 폰은 `packages/mobile`이라 `npm run check` 밖이다.

- 단위: plugin-harness (wave 4)
- 선행: plugin-harness-registry. `coding_agents/list`의 새 칸(`owner`, `icon_svg`, `commands`, `session_prompt`, `gui`, `runtime`)에 기댄다.
- 소유(이 task만 고친다):
  - `packages/shell/renderer/parts/harnesses/`(새 폴더)
  - `packages/shell/renderer/conversation/agent-tab-gui-source.ts`
  - `packages/shell/renderer/conversation/slash-menu/slash-menu.tsx`
  - `packages/shell/renderer/desktop/connection/waiting/finished.ts`
  - `packages/shell/renderer/desktop/settings/connections/{connections-panel.tsx,prefs.ts}`
  - `packages/shell/renderer/shell/agent-sections.tsx`
  - `packages/shell/renderer/terminal/{terminal-gui.tsx,terminal-tab.tsx}`
  - `packages/shell/renderer/workspace/agents/{agent-glance.tsx,editor/tab-runs.tsx,editor/model-field.tsx}`
  - `packages/shell/renderer/workspace/kinds/terminal.tsx`
  - `packages/shell/renderer/workspace/sidebar/{use-panel-terminals.ts,workspace-left-sidebar.tsx}`
  - `packages/shell/renderer/parts/vendor-icon/vendors.ts`
  - `packages/shell/main/desktop/wiring/{notice.ts,terminal.ts}`
  - `packages/mobile/src/data/coding.ts`
  - `packages/mobile/src/screens/coding/pick.tsx`
  - `packages/mobile/src/screens/session/new-session.tsx`
  - `tools/wireframes/mock/fake-terminal.ts`
- 읽을 것:
  - 계약: `packages/protocol/coding-agent/coding-agents.ts`의 `harnessSettingsViewSchema`와 `codingAgentsList`(`reads: ["plugins"]`), `packages/protocol/coding-agent/relay.ts`의 `coding_sessions/list` 줄(`harness`, `handoff`, label), `packages/protocol/remote/allowlist.ts`(`coding_agents/list`는 `REMOTE_PERSON_ROUTES`)
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 5("붙은 harness는 내장과 같은 자리에 선다"), 모양 6 끝, 정한 것 5(plugin은 desktop의 것이다)
  - architecture: `project-docs/architecture/harness-gui.md`("화면의 route"), `terminal-agent.md`, `remote.md`(다른 컴퓨터의 창이 그 컴퓨터 core를 읽는 길)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`, `coding-agent-harness-api`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`
  - 본보기(코드): 기계마다 읽는 source `packages/shell/renderer/desktop/settings/connections/core-source.ts`(`codingAgentsList`), 기계 범위 provider `packages/shell/renderer/desktop/settings/connections/prefs-store.tsx`, 그 기계의 `StateChanged`를 듣는 꼴 `packages/shell/renderer/workspace/agents/core-source.ts`(965 줄 근처)
- 계약:
  - 쓰는 것: `coding_agents/list`, `coding_sessions/list`, `StateChanged plugins`.
  - 내놓는 것: renderer의 `useHarnesses(machine)`와 순수 함수(`harnessLabel`, `harnessCommand`, `guiOf`, `runtimeChoices`). 다른 task는 기대지 않는다.

## 정한 것

- 창의 harness 목록은 기계마다 `coding_agents/list` 하나를 읽어 둔 것이고 `StateChanged plugins`에서 다시 읽는다: 등록이 바뀌는 때는 plugin 목록이 바뀔 때뿐이다(`plugin-harness-registry` 정한 것). 감지 결과(`discovery`)는 지금처럼 그 목록에 함께 있다.
- 목록을 아직 읽지 못했거나 모르는 id는 이름을 id로, 명령을 없음으로 둔다. 내장 표(`HARNESS_ADAPTERS`)로 먼저 채우지 않는다: 길이 둘이 되면 plugin harness만 늦게 서는 차이가 숨는다.
- GUI가 서는지는 목록의 `gui`(탭에 이미 있는 session이면 `coding_sessions/list`의 `handoff`)로 안다. `isGuiHarness`를 쓰지 않는다.
- runtime 목록(새 agent 편집기)은 목록에서 `runtime`이 있는 줄이다. 내장 runtime과 터미널 id의 짝은 줄의 `id`·`runtime`이 이미 준다.
- harness icon: 내장은 지금 vendor icon, plugin은 `icon_svg`를 `<img src>`로만 그린다(DOM에 SVG 글을 펼치지 않는다, 계약 정한 것). 둘 다 없으면 공용 plugin icon이다.
- shell main(알림·터미널 wiring)은 renderer의 hook을 쓸 수 없으므로 core link로 그 기계의 `coding_agents/list`를 한 번 읽어 둔 이름을 쓰고 `StateChanged plugins`에서 비운다. 못 읽으면 id다.
- 폰은 `coding_agents/list`를 그 컴퓨터에 묻는다. 그 기기에 route가 열려 있지 않으면(`REMOTE_PERSON_ROUTES`) 내장 다섯만 고르게 두고 이미 있는 session은 `coding_sessions/list`의 이름을 쓴다. allowlist를 넓히지 않는다(권한 경계는 이 task의 일이 아니다).
- 사람의 즐겨찾기와 실행 명령어(`shell.coding_agents`)는 id 꼴(`harnessIdSchema`)이면 plugin harness id도 받는다. 목록에 없는 id는 지우지 않고 보이지 않게만 둔다: plugin을 잠깐 끈 동안 사람이 고른 것을 잃지 않는다.

## 할 일

선행 확인: `coding_agents/list`의 줄에 새 칸이 있고 `reads: ["plugins"]`다.

1. `packages/shell/renderer/parts/harnesses/`(근거 정한 것 1·2·4, 본보기 connections `core-source.ts`와 `prefs-store.tsx`):
   - `harnesses.ts`(순수): `harnessLabel(list, id)`, `harnessCommand(list, commands, id)`(사람의 명령 > 줄의 `commands[0]`), `handoffCommand`의 창 쪽(줄의 `session_prompt`; `packages/protocol/coding-agent/handoff.ts`의 문장·따옴표 규칙을 import해 쓴다), `guiOf(list, id)`, `runtimeChoices(list)`, `harnessOfRuntime(list, runtime)`.
   - `use-harnesses.tsx`: 기계 범위 provider와 `useHarnesses(machine?)`. 그 기계의 core에 `coding_agents/list`를 읽고 `StateChanged plugins`에서 다시 읽는다.
   - `harness-icon.tsx`: 정한 것 5.
2. renderer의 쓰는 곳(근거 roadmap 모양 5 "같은 자리", "쓰는 곳"의 file):
   - 이름: `agent-tab-gui-source.ts`, `slash-menu.tsx`, `finished.ts`, `kinds/terminal.tsx`, `use-panel-terminals.ts`, `terminal-gui.tsx`.
   - GUI 판정: `terminal-gui.tsx`, `terminal-tab.tsx`(`isGuiHarness` → 정한 것 3).
   - 명령과 즐겨찾기: `agent-sections.tsx`, `workspace-left-sidebar.tsx`, `connections-panel.tsx`, `prefs.ts`(`HARNESS_IDS` 판정 → id 꼴, 정한 것 8).
   - runtime: `tab-runs.tsx`(`HARNESS_RUNTIMES`·`HARNESS_ADAPTER_OF_RUNTIME` → `runtimeChoices`·`harnessOfRuntime`), `model-field.tsx`(type), `agent-glance.tsx`·`vendors.ts`(icon, 정한 것 5).
   - 넘길 줄 `packages/shell/renderer/workspace/workspace-window.tsx`(1517 줄 근처): `HARNESS_ADAPTER_OF_RUNTIME[target.runtime]`를 `harnessOfRuntime(list, target.runtime)`로. 계획 `object-graph`가 이 file을 고치므로 그 줄 밖은 건드리지 않는다.
   - `isHarnessRuntime`만 쓰는 곳(`agent-card.tsx`, `coding-face.ts`, `editor-model.ts`, `use-workflow.ts`, agents `source.ts`·`fake-source.ts`·`fake-data.ts`)은 고칠 것이 없다(`plugin-harness-registry`가 뜻을 넓혔다).
3. shell main `notice.ts`·`terminal.ts`: 정한 것 6.
4. 폰(정한 것 7, `remote.md`): `data/coding.ts`의 `isGuiHarness(coding.harness)` → 그 session의 `handoff !== null`. `pick.tsx`·`new-session.tsx`는 그 컴퓨터의 `coding_agents/list`에서 `gui`가 있는 줄을 고르게 하고 이름은 줄의 `label`이다. route가 거절되면(정한 것 7) 내장 다섯(`GUI_HARNESSES`와 `HARNESS_ADAPTERS`의 label)으로 둔다. icon은 폰의 지금 vendor 그림이고 plugin harness는 공용 그림이다(`<img>` data URL을 RN이 그리는지 보지 않는다).
5. gallery `tools/wireframes/mock/fake-terminal.ts`: `isGuiHarness` 대신 가짜 목록의 `gui`.
6. 끊은 뒤 남는 쓰는 곳을 센다: `grep -rnwE "GUI_HARNESSES|isGuiHarness|GUI_HANDOFF|HARNESS_ADAPTER_OF_RUNTIME" packages tools tests`. 폰의 되돌아가는 길(정한 것 6) 밖에서 0이면 보고에 "지울 수 있는 export"로 적는다(protocol은 `plugin-harness-registry`의 file이라 lead가 지운다).
7. test: 새로 만들지 않는다(화면과 문구는 test하지 않는다, `write-test`). 바뀐 type에 맞춰 기존 test가 깨지면 고치기만 한다.
8. `project-docs/flows/`: 새 entry는 없다. 바뀐 동작이 있는 flow(`areas/harness.yaml`의 `coding-agents-read`, `harness-gui-open`의 창 쪽, agent 편집기의 runtime 고르기 flow)에 "목록은 그 컴퓨터의 `coding_agents/list`(plugin harness 포함)" step을 더한다. `node tools/flows.ts check`.

## 끝남

- `npm run check`가 통과한다.
- `cd packages/mobile && npm ci && npm run typecheck && npm test`가 통과한다.
- `npm run wireframes`가 되고 gallery의 터미널 GUI page가 그대로 그려진다.
- 위험 test: 없음(화면이 data를 읽는 길만 바꾼다).
- 남지 않음: `grep -rnw "HARNESS_ADAPTERS" packages/shell packages/mobile/src tools/wireframes`가 폰의 되돌아가는 길(`pick.tsx`·`new-session.tsx`) 밖에서 0줄이다. `grep -rnw "HARNESS_RUNTIMES\|HARNESS_ADAPTER_OF_RUNTIME\|isGuiHarness" packages/shell tools/wireframes`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 통과한 check와 무엇으로 확인했는지(gallery, 개발 core). 사람이 해 볼 것: plugin harness 하나(`tests/support/plugins/`의 것이 생기기 전이면 손으로 만든 선언만의 plugin)를 켜고 Settings › Coding agents, 터미널 탭 이름, 새 agent의 runtime 목록에 서는지.
- 등록할 것: i18n catalog key(공용 plugin icon의 이름 글 등)가 있으면 `packages/design/i18n/catalog/`.
- 안 쓰게 된 export: 할 일 6의 결과.
- 넘길 줄: `workspace-window.tsx`.
- **무겁게 짠 것**, **알려진 미완 동작**: 적어도 폰이 `coding_agents/list`를 못 읽을 때 plugin harness를 고르지 못하는 것, 폰이 plugin harness icon을 그리지 않는 것.
