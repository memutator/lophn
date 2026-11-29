# plugin-harness-registry

harness를 아는 닫힌 목록 셋(터미널 표 `HARNESS_ADAPTERS`, GUI adapter 표 `HARNESS_GUI_ADAPTERS`와 `GUI_HARNESSES`, agent runtime `HARNESS_RUNTIMES`)을 등록으로 바꾸고, GUI adapter 계약(`HarnessGuiAdapter`)을 process를 건너는 메시지로 다시 적어 내장 다섯(claude, codex, opencode, omp, antigravity)을 그 메시지 계약 위에 세운다(내장은 core 안에서 같은 계약을 쓴다). 계정(`harness_account`)을 받는 지금 띄우기 입력과 a2ui의 surface·widget 조각을 내는 것이 계약에 든다. 계획 `a2ui`의 `a2ui-harness-blocks`가 main에 올라간 뒤 연다.

- 단위: plugin-harness (wave 4)
- 선행: plugin-contract
- 소유(이 task만 고친다):
  - `packages/protocol/coding-agent/`
  - `packages/protocol/acp/gui-session.ts`
  - `packages/protocol/acp/harness-catalog.ts`
  - `packages/protocol/lophn-agent/agent-values.ts`
  - `packages/protocol/plugins/harness.ts`
  - `packages/coding-agent/harnesses/`
  - `packages/core/harness-gui/`
  - `packages/core/terminal-agents/`
  - `packages/core/main/daemon/wiring/harness-runners.ts`
  - `packages/core/main/daemon/wiring/terminal-agents.ts`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `harness` 기여(`terminal`, `gui`, `runtime`), backend 메시지의 `harness.*` 자리
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 5 전부(계약 자체를 연다, ACP는 helper, 길은 하나, 계약이 process를 건넌다, 붙는 깊이 둘, 계약 판), 모양 6 끝(다른 컴퓨터의 session은 harness 이름과 icon을 data로 받는다), 정한 것 7·28, "다른 roadmap과 맞닿는 곳" 4·6(계정 칸에서 출발, 계정을 가르는 일은 plugin harness에 열지 않는다)·9
  - architecture: `project-docs/architecture/harness-gui.md`(모델, "경계와 계약"의 adapter 계약, handoff 둘), `terminal-agent.md`("hook 신호", "harness 표와 hook 설치"), `coding-agent.md`(hook 설치 규칙), `acp.md`, `layers.md`("harness와 lophn feature module")
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `harness-host-interface`, `coding-agent-harness-api`, `acp`; `project-docs/module-catalog.yaml`의 `packages/core/harness-gui`, `packages/core/terminal-agents`, `packages/core/harness-accounts`
  - 본보기(코드): `packages/core/harness-gui/adapter.ts`(`HarnessGuiAdapter`, `HarnessGuiRun`, `HARNESS_GUI_ADAPTERS`), `harness-gui/index.ts`(toggle 흐름), `harness-gui/antigravity.ts`와 `acp-client/`(얇은 ACP adapter), `packages/protocol/coding-agent/harness-adapter.ts`(`HarnessAdapter`, `HARNESS_ADAPTER_OF_RUNTIME`), `gui-harness.ts`(`GUI_HANDOFF`), `packages/core/terminal-agents/member.ts`(`RUNTIME_OF_GUI`), `open.ts`(`harness_account`)
- 계약:
  - 쓰는 것: `packages/protocol/plugins/`, `PluginHost.list()`(`plugin-body`), a2ui가 harness adapter에 더한 surface·widget 조각.
  - 내놓는 것: `packages/protocol/plugins/harness.ts`의 adapter 메시지(catalog 읽기, 띄우기와 run, 입력, session id·TUI 명령·도는 일 알림, 멈추기, 지난 session, rewind 미리보기, 탭 terminal의 쓰기·신호)와 backend 메시지 `harness.*`, harness 등록 port(id → 터미널 칸, GUI adapter, runtime 여부; 내장 다섯은 늘 켜져 있다). 닫힌 type(`GuiHarness`, `HarnessId`, `HarnessRuntime`)을 쓰던 곳은 등록에서 읽는다. renderer(`packages/shell/renderer/`)와 폰(`packages/mobile/`)의 쓰는 곳은 넘길 줄로 맞춘다. 폰을 고치면 `cd packages/mobile && npm ci && npm run typecheck && npm test`를 돌린다.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다. 등록할 것: `packages/protocol/coding-agent/mod.ts`·`packages/protocol/plugins/mod.ts`의 내보내기, `project-docs/flows/`. 쓰는 곳이 넓어 한 session에 끝나지 않으면 보고에 나눌 선을 적는다.
