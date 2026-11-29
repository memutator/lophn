# plugin-authoring

agent가 plugin을 쓰고 고치는 loop를 닫는다: 지금 떠 있는 slot과 slot마다 받는 값을 읽는 길(route `plugins/slots`, CLI `lophn plugin slots`), Home의 lophn이 `<data root>/plugins/`에 쓸 수 있게 하는 것, plugin을 쓰는 내장 skill `write-plugin`(폴더, 선언, ui와 backend 입구, slot, 믿음과 다시 싣기, 상태·실패·log 읽기, 빼고 다시 해 보기, harness 붙이기, 계약 판), 계약이 바뀌었는데 판과 옮기는 메모(`migrate-sdk`의 `plugin-<x.y.z>.md`)가 없으면 막는 check.

- 단위: plugin (wave 5)
- 선행: plugin-harness-load. skill이 harness를 붙이는 backend host API까지 적는다.
- 소유(이 task만 고친다):
  - `packages/core/plugins/{slots.ts,routes.ts}`
  - `packages/cli/commands/plugin.ts`
  - `packages/core/agent-workspaces/skills/write-plugin/`(새 폴더)
  - `packages/core/agent-workspaces/skills/migrate-sdk/plugin-1.0.0.md`(새 file)
  - `packages/protocol/plugins/contract.lock.json`(새 file)
  - `tools/check-sdk-notes.ts`
  - `packages/core/agent-workspaces/workspace/{workspace-folders.ts,workspace-folders_test.ts,workspace-data.ts,workspace-info.ts}`
  - `packages/core/main/daemon/workspace-folders-glue.ts`
  - `packages/core/main/agent-runtime/product-driver.ts`
- 읽을 것:
  - 계약: `packages/protocol/plugins/routes.ts`의 `pluginsSlots`(`{slots: [{name, form, place, owners, props: JsonSchema, live: [{plugin, contribution, state}]}]}`)와 `pluginsReport`의 `registrations`, `packages/protocol/plugins/slots.ts`의 `SLOTS`, `declaration.ts`의 `PLUGIN_CONTRACT_VERSION`·`contractCompatible`, `backend.ts`의 `PluginBackendHost`(harness 포함), `hooks.ts`, `harness.ts`
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 4 "agent가 slot을 읽는다", 모양 7 "읽는 것은 agent다"·"빼고 다시 해 본다", 모양 8 전부(판, 메모, check, 옮기기는 사람이 시킨다), "조사"의 "AI가 쓰게 하려면 loop를 닫는다", 정한 것 6·12·15
  - architecture: `project-docs/architecture/extension.md`, `observability.md`, `agent-definition.md`(skill 층과 내장 skill), `ui-kit.md`의 "앱 SDK 판과 지원 하한"(메모 사슬 규칙)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `coding-agent-cli-interface`, `sdk-api`, `agent-workspaces`; `project-docs/module-catalog.yaml`의 `packages/core/agent-workspaces`, `packages/cli`
  - 본보기: 내장 skill `packages/core/agent-workspaces/skills/write-skill/`(SKILL.md와 딸린 file, 저장 위치 표의 "Written only from Home"), `migrate-sdk/SKILL.md`와 첫 판 메모 꼴(`flow-1.0.0.md`), check `tools/check-sdk-notes.ts`(`checkSdkNotes`의 메모 사슬), 내장 skill 목록 `packages/protocol/lophn-agent/skill-settings.ts`, Home 쓰기 범위 `packages/core/agent-workspaces/workspace/workspace-folders.ts`(`workspaceScope`의 `globalSkillsFolder`), CLI 꼴 `packages/cli/commands/plugin.ts`, `.claude/skills/sdk-note/SKILL.md`
- 계약:
  - 쓰는 것: `PluginReports.registrations()`(`ctx.peek.pluginReports`, `plugin-body`), `SLOTS`, 모든 `plugins/*` route와 `lophn plugin *`.
  - 내놓는 것: route `plugins/slots`의 handler, CLI `plugin.slots`, 내장 skill `write-plugin`, Home의 `Plugins folder:` 줄과 쓰기 범위, check의 plugin 계약 규칙과 `contract.lock.json`.

## 정한 것

- `plugins/slots`의 `props`는 `z.toJSONSchema(SLOTS[name].props, {io: "output", unrepresentable: "any"})`다: component가 받는 것은 host가 검사한 뒤의 값이고, JSON Schema로 못 적는 칸(함수 등)이 있어도 목록 전체가 실패하지 않는다.
- `live`는 창들의 마지막 `registrations`를 `(slot, plugin, contribution)`마다 하나로 모은다. 한 창이라도 `fallback`이면 `fallback`, 아니고 하나라도 `on`이면 `on`, 아니면 `off`다: agent가 알고 싶은 것은 "어디선가 넘어졌나"다. 창이 없으면 빈 목록이다(slot 정의는 그대로 나온다).
- Home의 lophn만 `<data root>/plugins/`에 쓴다(workspace info `Plugins folder:` 줄, `workspaceScope`의 Home 쓰기 목록). 전역 개인 skill 보관소와 같은 자리이고 같은 까닭이다: 기계의 것이라 workspace에 묶이지 않는다(정한 것 12). project·앱 session은 쓰지 않고 Home에 넘긴다(skill이 말한다). 쓸 수 있어도 승인 전에는 아무것도 돌지 않는다(hash 승인).
- 고칠 때마다 hash가 바뀌어 사람이 다시 승인해야 한다. skill은 이것을 숨기지 않는다: `lophn plugin reload <id>` 뒤 상태가 `changed`면 사람에게 Settings › Plugins의 [Trust]를 눌러 달라고 한 줄로 말한다. agent가 승인하는 길은 없다(`plugins/trust`는 사람만).
- skill 글은 영어다(내장 skill이 모두 영어이고 agent가 읽는다). lophn 저장소 path, 계획·task 이름, core 내부 이름을 쓰지 않는다(`sdk-note` "말"과 같은 규칙). 쓰는 이름은 plugin이 보는 것(`plugin.json`, `activate(host)`, slot 이름, `lophn plugin *`)뿐이다.
- skill이 다루는 것: 폴더와 `plugin.json`(contract 판, 기여 종류와 칸), ui 입구(component export와 slot이 주는 props: `lophn plugin slots`를 먼저 읽는다), backend 입구(`activate(host)`, `host.on`, `host.setValue`), hook, harness 붙이기 셋(선언만의 터미널, 선언만의 표준 ACP, `host.harness.acp`와 방언, `host.harness.register`와 adapter), 다시 싣기와 승인, 읽기(`status`, `failures`, `logs`의 갈래 `contract | plugin | host`), 빼고 다시 해 보기(`lophn plugin disable --all` 뒤에도 나면 `host`), 계약 판이 바뀌었을 때(`migrate-sdk`의 `plugin-<version>.md`를 `Previous:`로 거슬러 읽는다), 하지 않는 것(agent에게 tool을 주지 않는다, shell 틀을 바꾸지 않는다, 받아 오는 길이 없다). 긴 것은 딸린 file(`slots.md`, `harness.md`)로 나눈다.
- 계약 판 check: `contract.lock.json`에 `{version, sha256}`을 두고, sha256은 plugin code가 기대는 schema의 JSON Schema(`pluginDeclarationSchema`, `coreToBackendMessageSchema`, `backendToCoreMessageSchema`, `SLOTS`마다 `props`(이름 순), `HOOK_INPUT`·`HOOK_OUTPUT`(지점 순))를 이은 글의 hash다. 주석과 내부 구현은 hash에 들지 않는다. 판이 그대로인데 hash가 다르면 "계약이 바뀌었다: `PLUGIN_CONTRACT_VERSION`을 올리고 메모를 쓰고 lock을 고친다", 판이 lock과 다르면 "lock을 새 판과 hash로 고친다", 지금 판과 하한(`<MAJOR>.0.0`, `contractCompatible`이 받는 가장 낮은 판)의 `plugin-<x.y.z>.md`가 없으면 SDK 메모와 같은 말로 막는다. 메모 사슬(`Previous:`·`Breaking:`)은 지금 규칙을 그대로 쓴다(`plugin`을 아는 part로 더한다).
- 첫 판 메모 `plugin-1.0.0.md`는 `Previous: none`, `Breaking: n/a`이고 "처음 판이다, `write-plugin` skill을 읽는다"다(본보기 `flow-1.0.0.md`). 이 계획이 land되기 전이라 1.0.0이 첫 낸 판이다.
- `migrate-sdk/SKILL.md`는 고치지 않는다: 앱 agent가 읽는 지침이라 바꾸면 Instruction diff가 붙고, plugin을 옮기는 절차는 `write-plugin`이 쓴다. 그래서 `sdk-note`의 앱 쪽 메모는 없다.

## 할 일

선행 확인: `plugin-harness-load`가 main에 있다(`host.harness`). `plugins/slots`는 계약에 있고 `areas/plugins.yaml`의 `ignore`에 남아 있다.

1. `packages/core/plugins/slots.ts`: `slotsHandler(deps: {reports: () => PluginReports | null})`. `SLOTS`를 이름 순으로 돌며 정한 것 1·2의 줄을 짓는다. `packages/core/plugins/routes.ts`의 `reads`에 `[key(pluginsSlots), slots]`. 근거 roadmap 모양 4 "agent가 slot을 읽는다".
2. CLI `packages/cli/commands/plugin.ts`에 `plugin.slots`(입력 없음, `routes: [pluginsSlots]`, `effect: "read"`, summary는 slot 수와 `fallback` 수). 근거 계약 route 표, 본보기 같은 file의 `plugin.status`.
3. Home 쓰기 범위(정한 것 3, `approval.md`의 workspace 범위, 본보기 `globalSkillsFolder`).
   - `workspace-folders.ts`: `WorkspaceFacts.pluginsFolder?: string | null`, `workspaceScope`의 Home 쓰기 목록에 더한다. project·앱에는 넣지 않는다.
   - `workspace-data.ts`·`workspace-info.ts`: Home workspace info에 `  Plugins folder: <path>` 줄.
   - `workspace-folders-glue.ts`·`product-driver.ts`: `<data root>/plugins`(`packages/core/plugins/folder.ts`의 `PLUGINS_FOLDER`)를 Home일 때만 채운다.
4. 내장 skill `packages/core/agent-workspaces/skills/write-plugin/`(정한 것 4·5·6). `SKILL.md`(frontmatter `name: write-plugin`, description은 "Make or fix a lophn plugin: ..."처럼 언제 쓰는지), `slots.md`, `harness.md`. 예는 실제로 도는 꼴이다: 이 계획의 `tests/support/plugins/fake-acp-harness/plugin.json`과 계약의 칸 이름을 보고 쓴다. `lophn plugin *` 명령은 `packages/cli/commands/plugin.ts`의 이름과 같다. `node tools/check-skills.ts`(check가 부른다)를 지나야 한다.
5. 메모 `migrate-sdk/plugin-1.0.0.md`(정한 것 8).
6. check(정한 것 7): `tools/check-sdk-notes.ts`에 `checkPluginContract(root)`를 더해 `checkSdkNotes`의 끝에서 부르고, 메모 이름 검사의 `known`에 `plugin`을 더한다. `packages/protocol/plugins/contract.lock.json`을 지금 판과 hash로 만든다. 판 올리기와 lock 고치기를 사람이 손으로 하게 두고 check가 고쳐 주지 않는다(schema-steps lock과 같다).
7. 위험 test(`write-test`: 쓰기 범위 경계).
   - `packages/core/agent-workspaces/workspace/workspace-folders_test.ts`에 표 줄을 더한다: Home의 쓰기 목록에 plugins 폴더가 있고, project·앱 workspace의 쓰기·읽기 목록에는 없다.
   - `plugins/slots`와 check에는 test를 더하지 않는다(읽기만 하는 길이고, check는 `npm run check`가 돈다).
8. `project-docs/flows/`(`flows` skill: route, CLI, 내장 skill을 더했다).
   - `areas/plugins.yaml`: `plugin-slots-read`(actor agent, entries `route:plugins/slots`; outcome `ok`; observe `response`; docs `products/roadmap/plugin.md`), `ignore`의 `route:plugins/slots` 줄을 지운다.
   - `areas/cli.yaml`의 `links`에 `cli:plugin.slots` → `plugin-slots-read`.
   - `areas/agents.yaml`: `skill-write-plugin`(entries `skill:write-plugin`, 본보기 `skill-write-skill`의 outcome `loaded`·`not-available`·`not-found`, `menu`는 skill 목록에 lead가 올린 값), Home의 file 쓰기 범위 flow(`grep -n "Global skills folder\|globalSkillsFolder" project-docs/flows/areas/*.yaml`로 찾는다)에 "Home은 Plugins folder에도 쓴다" step.
   - `tests/`의 `workspace-folders_test.ts` 줄에 `covers`.
   - `node tools/flows.ts check`.

## 끝남

- `npm run check`가 통과한다(sdk notes 단계가 plugin 규칙을 돈다).
- 위험 test: "Home session만 plugins 폴더에 쓰고, project·앱 session의 범위에는 그 폴더가 없다."
- `node tools/check-sdk-notes.ts`에서 `PLUGIN_CONTRACT_VERSION`을 그대로 두고 `packages/protocol/plugins/slots.ts`의 props 하나에 칸을 더하면 막히고, 되돌리면 지나는 것을 손으로 한 번 본다(test file은 두지 않는다).
- `lophn plugin slots`가 개발 core(`npm run dev`)에서 slot 목록을 돌려준다.
- 남지 않음: `grep -n "plugins/slots" project-docs/flows/areas/plugins.yaml`이 `ignore` 줄 없이 flow의 entry에서만 나온다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 등록할 것: 내장 skill 목록 `packages/protocol/lophn-agent/skill-settings.ts`에 `{name: "write-plugin", workspaces: ["home"], can_disable: false, menu: true}`(계획 `object-graph`의 `object-export-copies`가 이 file을 고치므로 lead가 한 줄로 더한다), `.claude/skills/sdk-note/SKILL.md`에 plugin 계약 판(lock과 `plugin-<x.y.z>.md`)의 절(lead·planner의 file), `project-docs/flows/`.
- `sdk-note`: 앱 agent가 읽는 지침은 바뀌지 않았다(정한 것 9). 바뀌었으면 그 file과 Instruction diff를 적는다.
- **무겁게 짠 것**, **알려진 미완 동작**: 적어도 고칠 때마다 사람이 다시 승인해야 하는 것, 창이 없을 때 `live`가 비는 것, project·앱 session에서 plugin을 쓰려면 Home에 넘겨야 하는 것.
