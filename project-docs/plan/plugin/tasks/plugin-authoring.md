# plugin-authoring

agent가 plugin을 쓰고 고치는 loop를 닫는다: 지금 떠 있는 slot의 목록과 slot마다 받는 값을 읽는 길(`plugins/slots`, `lophn plugin slots`), plugin을 쓰는 내장 skill(폴더, 선언, ui와 backend 입구, 믿음과 다시 싣기, 상태·실패·log 읽기, 빼고 다시 해 보기, harness 붙이기), 계약 판이 바뀔 때 옮기는 메모(`migrate-sdk`의 `plugin-<x.y.z>.md`)가 없으면 막는 check.

- 단위: plugin (wave 5)
- 선행: plugin-harness-load. skill이 harness를 붙이는 backend host API까지 적는다.
- 소유(이 task만 고친다):
  - `packages/core/plugins/slots.ts`
  - `packages/cli/commands/plugin.ts`
  - `packages/core/agent-workspaces/skills/write-plugin/`
  - `packages/core/agent-workspaces/skills/migrate-sdk/plugin-1.0.0.md`
  - `tools/check-sdk-notes.ts`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 route `plugins/slots`(`{slots: [{name, form, place, owners, props: JsonSchema, live}]}`), `plugins/report`의 `registrations`, `PLUGIN_CONTRACT_VERSION`
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 4 "agent가 slot을 읽는다", 모양 7 "읽는 것은 agent다"·"빼고 다시 해 본다", 모양 8 전부(판, 메모, check, 옮기기는 사람이 시킨다), "조사"의 "AI가 쓰게 하려면 loop를 닫는다", 정한 것 6·15
  - architecture: `project-docs/architecture/extension.md`, `observability.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `coding-agent-cli-interface`, `sdk-api`; `project-docs/module-catalog.yaml`의 `packages/core/agent-workspaces`, `packages/cli`
  - 본보기: 내장 skill `packages/core/agent-workspaces/skills/write-skill/`, `new-app/`, `migrate-sdk/SKILL.md`와 메모 꼴, check `tools/check-sdk-notes.ts`, `.claude/skills/sdk-note/`
- 계약:
  - 쓰는 것: `PluginHost`와 `plugins/report`가 받아 둔 등록(`plugin-body`), `packages/protocol/plugins/slots.ts`의 `SLOTS`.
  - 내놓는 것: route `plugins/slots`의 handler, CLI `lophn plugin slots`, 내장 skill `write-plugin`, check의 plugin 계약 메모 규칙.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다. 등록할 것: 내장 skill 목록(`packages/core/agent-workspaces/`의 skill 등록 file), `project-docs/flows/`(내장 skill, route, CLI), `sdk-note`(앱 agent가 읽는 지침이 늘었는지).
