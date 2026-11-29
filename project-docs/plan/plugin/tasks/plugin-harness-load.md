# plugin-harness-load

기계가 가진 plugin의 backend process가 harness adapter 메시지 계약을 채우는 길을 단다: backend host가 `harness.*` 메시지를 adapter로 잇고, 함께 쓰는 ACP client를 helper로 내놓아 ACP를 말하는 harness는 명령과 방언만 주면 붙는다(표준 그대로면 선언만으로). 붙은 harness는 내장과 같은 자리(터미널 탭의 감지와 상태 점, `<harness> gui`, 새 agent의 runtime 목록)에 선다. 확인은 둘이다: 내장 antigravity를 ACP helper 위로 옮기기, 녹화로 답하는 가짜 ACP harness를 plugin 폴더로 붙이기(정한 것 28). 가짜 harness로 확인하는 test는 process를 띄우므로 만들기 전에 사람에게 묻는다(AGENTS.md "속도").

- 단위: plugin-harness (wave 5)
- 선행: plugin-harness-registry, plugin-body
- 소유(이 task만 고친다):
  - `packages/core/plugins/harness/`
  - `packages/core/plugins/backend-host.ts`
  - `packages/core/harness-gui/acp-client/`
  - `packages/core/harness-gui/antigravity.ts`
  - `tests/support/plugins/`
- 읽을 것:
  - 계약: `packages/protocol/plugins/harness.ts`와 backend 메시지 `harness.*`(`plugin-harness-registry`), `harness` 기여의 `gui: {acp: {command, dialect}} | {adapter: true}`, 실패 place `harness:<id>`
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 5(ACP는 helper, 길은 하나, 붙는 깊이 둘, plugin harness의 줄도 같은 대화 slot), 모양 8 끝(plugin harness는 돌아갈 내장이 없어 판이 안 맞으면 GUI가 안 열리고 터미널에서는 그대로), 정한 것 7·28
  - architecture: `project-docs/architecture/harness-gui.md`, `acp.md`, `extension.md`(자식 process와 env 차단)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `harness-host-interface`, `acp`; `project-docs/module-catalog.yaml`의 `packages/core/harness-gui`
  - 본보기(코드): `packages/core/harness-gui/antigravity.ts`와 `acp-client/`(`dialect.ts`, `antigravity-dialect.ts`), 녹화 `packages/core/harness-gui/fixtures/antigravity/`(`record.ts`), backend host(`plugin-body`가 낸 `packages/core/plugins/backend-host.ts`)
  - 모양 참고(code는 옮기지 않는다): `../harness-lab/_report/desktop-extensibility/paseo.md`(`registerProvider`, `runAcpProvider({id, label, command, transformers})`)
- 계약:
  - 쓰는 것: harness 등록 port와 adapter 메시지(`plugin-harness-registry`), `PluginBackends.ask`·`on`, `PluginFailures.record`(`plugin-body`).
  - 내놓는 것: backend host API `host.harness.register(id, adapter)`와 `host.harness.acp({command, dialect?})`, 가짜 ACP harness plugin 폴더(`tests/support/plugins/fake-acp-harness/`).

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다. 등록할 것: `project-docs/flows/`(test file).
