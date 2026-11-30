# app-declaration-components

앱 부품을 산다. 선언의 `components`가 그 앱의 catalog(`lophn:app:<app>`)가 되어 agent가 surface에 kit 부품과 섞어 쓰고, 대화 화면이 앱 부품을 그 자리에 봉한 view로 끼운다. `visual.show`, 쓰는 길의 `app_card`, ACP의 `cards`, `card` 자리를 지우고, 저장된 옛 `app_card`는 읽어 낼 때 앱 부품 하나짜리 surface로 보인다.

- 단위: app-declaration (wave 3)
- 선행: app-declaration-shape, app-declaration-screen. 선언의 `components`와 화면 key 없이 view를 여는 `app_views.open`을 쓴다.
- 소유(이 task만 고친다):
  - `packages/protocol/a2ui/`
  - `packages/protocol/acp/{items,surfaces}.ts`
  - `packages/protocol/lophn-agent/{message-content,tool-lists}.ts`
  - `packages/protocol/shell/app-bridge-types.ts`
  - `packages/protocol/apps/views.ts`
  - `packages/sdk/app-ui/`
  - `packages/core/apps/agent-tools/`
  - `packages/core/apps/views/`
  - `packages/core/apps/screens/skills.ts`
  - `packages/core/lophn-agent/surfaces/`
  - `packages/core/lophn-agent/agents/tools-no-visual-step.ts` (새 file)
  - `packages/core/lophn-agent/agents/tools-no-visual-step_test.ts` (새 file)
  - `packages/core/lophn-agent/run-loop/prepare.ts`
  - `packages/core/main/agent-tools.ts`
  - `packages/core/main/agent-runtime/product-driver.ts`
  - `packages/core/agent-workspaces/{tool-lists.ts,prompts/prompts.ts}`
  - `packages/coding-agent/skills/lophn-agent.ts`
  - `packages/core/harness-gui/{a2ui-blocks,a2ui-blocks_test}.ts`
  - `packages/core/main/daemon/wiring/{acp-build,ui-surfaces,agent-handle}.ts`
  - `packages/core/main/daemon/wiring/apps.ts` (view 표의 `release()` port를 채우는 곳. 같은 wave의 `app-declaration-places`는 이 file을 고치지 않는다)
  - `packages/shell/ipc/app-frame.ts`
  - `packages/shell/main/app-frame/`
  - `packages/shell/preload/{app,app-tool,app-tool_test}.ts`
  - `packages/shell/renderer/app-frame/`
  - `packages/shell/renderer/conversation/`
  - `packages/shell/renderer/surface/`
  - `packages/shell/renderer/workspace/visuals/`
  - `packages/mobile/src/screens/session/thread.tsx`
  - `packages/mobile/src/surface/`
  - `packages/mobile/src/gallery/parts.tsx`
  - `packages/design/i18n/catalog/{conversation,project,mobile-session}.ts` (key만 더하고 지우는 공용 file. `project.ts`는 `app-declaration-places`도 key를 더한다)
- 읽을 것:
  - 계획: `project-docs/plan/app-declaration/README.md`("정한 것", "뼈대를 쓰며 정한 것")
  - roadmap: `project-docs/products/roadmap/a2ui.md` "앱 부품", 정한 것 2·3·4·6, 기술 결정 7, "다른 roadmap과 맞닿는 곳" 6
  - architecture: `project-docs/architecture/ui-surface.md`(catalog, 검사, 화면, 지키는 것 1·12·14·16), `project-docs/architecture/acp.md`(card 항목), `project-docs/architecture/app-call.md`("앱 화면" 2·3), `project-docs/architecture/phone-screen.md`, `project-docs/architecture/agent-definition.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `ui-surface`, `acp`, `agent-surfaces`, `sdk-api`, `project-docs/module-catalog.yaml`의 `packages/protocol/a2ui`, `packages/core/lophn-agent/surfaces`, `packages/mobile/src/surface`
  - 선례: data step `agents.tools-no-commands`(`packages/core/lophn-agent/agents/tools-no-commands-step.ts`)
- 계약:
  - 쓰는 것: 선언의 `components[] {name, description, path, props?}`(`app-declaration-shape`), `app_views.open`과 그 답의 `screen`(`app-declaration-screen`), `packages/protocol/a2ui/catalog.ts`의 `appCatalogId`와 `CatalogComponent`의 `kind: "app"` 자리, `surface-view.tsx`의 `renderApp`. `app-declaration-places`가 같은 wave에 쓰는 `AppView`의 props는 지우거나 바꾸지 않고 더하기만 한다.
  - 내놓는 것:
    - 앱 catalog: session마다 kit catalog 뒤에 그 session의 agent가 command를 부를 수 있는 앱(앱 command 호출의 막기와 같은 판정: 앱 workspace의 session은 그 앱, 그 밖은 앱 skill이 닿은 앱) 가운데 active release에 `components`가 있는 앱마다 `{id: "lophn:app:<app>", components: {<name>: {kind: "app", app, name, props, description}}, functions: []}`. `props`가 없는 부품은 빈 object schema다. 검사는 앱 부품의 속성을 그 schema로 보고(`validateInput`) 자식을 두지 못하게 한다. lophn agent의 workspace prompt와 harness GUI 탭의 `ShowSurface`(`lophn ui show|update`)가 같은 catalog 목록을 쓰고, agent에게 주는 설명은 `catalogInstructions`가 낸 글이다. harness 답 글의 `<a2ui>` 블록은 늘 kit 부품만 받는다: 앱 부품은 harness session에 `lophn ui show|update`로만 오른다(planner, 2026-11-30).
    - `app_views.open`의 자리 `component`: 입력 `component: <부품 이름>`(이 자리에서만 있다), `params`는 그 부품의 `props`로 검사한다. 지금 도는 release를 따르는 live view이고(카드처럼 판에 고정하지 않는다) release가 바뀌면 다시 묶인다. 그 release에 그 이름의 부품이 없으면 `not_found`. `card` 자리와 입력의 `card` 표시 참조는 지운다. 데스크톱 자리 목록은 `tab | panel | sidebar | tray | component | phone`이고 shell IPC, preload, shell main, `app-bridge-types.ts`, `@lophn/app-ui`의 `usePlace`가 같은 목록이다(`@lophn/declaration`의 `Place`는 `app-declaration-release`가 지운다).
    - 부품이 surface에 올리는 action: `@lophn/app-ui`의 `useSurfaceAction()`이 `(name: string, context?: JsonObject) => void`를 준다. 자리가 `component`일 때만 닿고, 창이 그것을 그 surface의 그 부품 id에서 누른 kit 단추의 event와 같은 `ui_action`으로 보낸다. 잠긴 판에서는 버린다.
    - 데스크톱 `renderApp`: 그 앱의 지금 release로 부품 view를 그 자리에 끼운다. 앱이 없거나 보관됐거나 그 release에 부품이 없으면 그 자리만 "부품 없음" 한 줄이다(나머지 surface는 그린다). 폰은 앱 부품 자리를 안내 한 줄로 그린다(앱 부품은 폰에서 돌지 않는다).
    - 옛 `app_card`: message part schema에서 읽기는 남고 agent·machine 입력 schema에서는 빠진다. 대화를 읽어 낼 때(ACP 투영) message M의 i번째 `app_card {app, view, params?}`는 surface `{surface_id: "app-card-<M>-<i>", revision: 1, messages: [createSurface {surfaceId: 같은 값, catalogId: "lophn:app:<app>", components: [{id: "root", component: <view>, ...params}], dataModel: {}}]}`가 된다(`params`의 key가 `id`·`component`이거나 `@`로 시작하면 뺀다). 판 표(`ui_surfaces`)에 없어 답할 수 없고 화면은 잠긴 판으로 그린다.
    - ACP message 항목의 `cards`(`AcpCard`)는 wave 3에서 지우지 않는다(planner, 2026-11-30: plugin 계약 hash가 wave 3에서 바뀌면 안 된다. `acpMessageItemSchema`와 `post_surface`가 든 `acpInputSchema`가 hash에 든다). 이 task부터 카드를 내는 곳이 없어 그 칸은 늘 빈 배열이고 창의 카드 길은 없다. schema 칸, SDK `@lophn/agent`의 `AcpCard`, harness adapter와 test·wireframe의 `cards: []`는 `app-declaration-release`가 `@lophn/agent`·plugin 계약 판과 같이 지운다. 위 일 문단의 "ACP `cards`, harness adapter의 `cards: []`를 지운다"도 그 task의 일이다. 옛 카드 판의 잠김은 surface id 머리 `app-card-`로 가린다(schema 칸을 더하지 않는다, 같은 까닭).
    - `visual.show`(tool, tool 목록, prompt와 skill 글)를 지운다. data step `agents.tools-no-visual`이 저장된 agent 정의의 `tools`에서 `visual.show`를 뺀다(`wiring/agent-handle.ts`의 `dataSteps`, `agents.tools-no-commands` 바로 뒤).

protocol의 catalog와 검사에 앱 부품을 들이고, core의 `appCatalogs()`가 session마다 앱 catalog를 내고 `[KIT_CATALOG]`를 박아 둔 곳 가운데 agent에게 가는 글(turn 준비에서 session마다 붙이는 앱 부품 설명, `lophn-agent` skill)과 `ShowSurface`의 검사가 session의 catalog 목록을 쓰게 한다. harness 답 글의 `<a2ui>` 블록은 kit 부품만 받고, desktop surface 줄과 폰 대화는 `KIT_CATALOG`를 둔 채 `lophn:app:` 접두사로 앱 부품을 가른다. harness agent에게 앱 부품 설명이 가는 자리는 `lophn-agent` skill이 만들어지는 길을 읽고 정하되, 설명은 catalog가 낸 같은 글이고 그 앱을 쓸 수 있는 agent에게만 간다. core view 표와 shell main·IPC·preload가 `card` 자리를 `component` 자리로 바꾸고, desktop 대화의 surface 줄이 `renderApp`으로 부품 view를 끼운다(옛 `workspace/visuals/`의 app card 그릇을 옮겨 쓰고 카드 길은 지운다). 부품 page가 action을 올리는 preload 통로와 SDK hook을 더한다. 옛 `app_card`를 대화를 읽어 내는 길에서 surface로 바꾸고 `visual.show`와 그 tool 목록 줄을 지운다. ACP의 `cards` 칸과 harness adapter의 `cards: []`는 빈 채로 두고 `app-declaration-release`가 지운다. 폰 대화는 앱 부품 자리를 안내 한 줄로 그린다(`packages/mobile`은 root check 밖이라 그 폴더의 typecheck와 test를 따로 돈다).

## 할 일

순서는 계약(protocol) → core(view 표, catalog, 검사, 투영, 지우기, data step) → shell main·IPC·preload·SDK → 창 → 폰 → i18n → flows다. plugin 계약 hash에 드는 schema(ACP 항목, ACP 입력, slot props)는 하나도 고치지 않는다.

1. **catalog와 검사** (`packages/protocol/a2ui/{catalog,check,check_test}.ts`).
   - `catalog.ts`: `appCatalog(app: Id<"app">, components: readonly {name, description, props?}[]): Catalog`를 더한다. 꼴은 계약 그대로 `{id: appCatalogId(app), components: {<name>: {kind: "app", app, name, props, description}}, functions: []}`이고 `props`가 없으면 `{type: "object", properties: {}, additionalProperties: false}`(빈 object schema, `validateInput`이 읽는 `InputSchema` 꼴)다. `catalogInstructions`는 머리 글(`INSTRUCTIONS_HEAD`)을 매번 싣으므로, 앱 catalog 절만 내는 `catalogSections(catalogs)`를 같은 file에서 나눠 둘 다 그 함수를 쓰게 한다(같은 catalog면 같은 bytes). `CatalogComponent`의 `app` 갈래 주석 "(계획 app-declaration이 채운다)"를 지운다.
   - `check.ts`의 component 검사: `entry.kind === "app"`이면 `propsOf(component)`를 `validateInput(entry.props as InputSchema, props)`(`packages/protocol/apps/declaration/schema.ts`)로 보고, 실패의 칸 path(`input.<field>` 꼴)를 그 부품의 path(`messages[0].createSurface.components[3].<field>`)로 옮겨 issue에 싣는다. 앱 부품의 속성 값에 묶음(`@path`)이나 함수 호출(`@call`)이 있으면 거절한다(정한 것: 그리기 전에 검사한 값이 앱에 가는 값이어야 schema 검사가 뜻이 있다. 묶으면 입력이 바꾼 값이 검사 없이 앱에 간다). 앱 부품은 자식 칸이 없다(`childRefsOf`가 이미 kit만 본다). 근거: 계약 "검사는 앱 부품의 속성을 그 schema로 보고(`validateInput`) 자식을 두지 못하게 한다", architecture `ui-surface.md` 검사.
   - `checkSurface`·`narrowCatalog`·`findCatalog`의 꼴은 바꾸지 않는다: 같은 wave의 `app-declaration-places`가 소유한 `packages/shell/renderer/plugins/value-place.tsx`가 쓴다.
2. **옛 카드 판의 잠김** (`packages/protocol/acp/{items,surfaces}.ts`).
   - `items.ts`: 상수 `APP_CARD_SURFACE_PREFIX = "app-card-"`만 더한다. `acpCardSchema`, `AcpCard`, `acpMessageItemSchema.cards`, `state.ts`·`reduce.ts`·`input.ts`, `packages/protocol/events/acp-project.ts`, `packages/sdk/agent/acp-types.ts`는 고치지 않는다: 그 schema가 `tools/check-sdk-notes.ts`의 `pluginContractHash`에 들고(`SLOTS["conversation.message"].props`가 ACP message 항목을, `harness.*` backend 메시지가 `acpInputSchema`·`acpUpdateSchema`를 싣는다) wave 3에서 hash가 바뀌면 안 된다(planner). `cards`는 이 task부터 늘 빈 배열이다.
   - `surfaces.ts`의 `surfaceStates`: id가 `APP_CARD_SURFACE_PREFIX`로 시작하는 판은 답한 판으로 센다. 그래서 데스크톱 surface 줄(`answered.has(revision)`)과 폰이 따로 고치지 않고 잠긴 판으로 그린다. 같은 머리를 agent가 새로 쓰지 못하게 4번의 검사가 막는다(그래야 잠김이 옛 카드에만 선다). 근거: 계약 "판 표(`ui_surfaces`)에 없어 답할 수 없고 화면은 잠긴 판으로 그린다", planner의 "schema 칸 없이 id 머리로".
   - `packages/protocol/plugins/contract.lock.json`은 이 task도 `app-declaration-places`도 고치지 않는다. check의 sdk notes가 hash 바뀜을 찍으면 위 schema를 건드린 것이니 되돌린다.
3. **메시지 본문과 tool 목록** (`packages/protocol/lophn-agent/{message-content,tool-lists}.ts`, `packages/core/agent-workspaces/tool-lists.ts`, `packages/core/apps/agent-tools/`).
   - `message-content.ts`: `appCardPartInputSchema`를 `messagePartInputSchema`, `agentPartInputSchema`, `machinePartInputSchema`에서 빼고 `appCardPartSchema`는 읽는 `messagePartSchema`에 남긴다. 주석을 "옛 `visual.show`가 남긴 앱 카드. 새로 쓰지 않고, 대화를 읽어 낼 때 앱 부품 하나짜리 surface로 보인다"로 고친다. 근거: README "정한 것"(저장된 `app_card`는 고쳐 쓰지 않는다), 계약 "옛 `app_card`".
   - `tool-lists.ts`(protocol): `READ_TOOLS`를 지우고 `workspaceToolNames`가 `COMMON_TOOLS`와 `WORKSPACE_TOOLS[kind]`만 잇게 한다. `packages/core/agent-workspaces/tool-lists.ts`의 `"visual.show"` 줄을 지운다.
   - `packages/core/apps/agent-tools/` 폴더(`visual.ts`, `app-card.ts`, `mod.ts`)를 지운다. `packages/core/main/agent-tools.ts`의 `APPS_AGENT_TOOLS` import와 spread 두 줄을 지운다.
4. **session의 앱 catalog와 surface 검사** (`packages/core/lophn-agent/surfaces/{content,prepare,commands,ports,surfaces_test}.ts`, 새 file `packages/core/lophn-agent/surfaces/catalogs.ts`, `packages/core/main/daemon/wiring/ui-surfaces.ts`).
   - `content.ts`: 자리만 있던 `appCatalogs(_session)`를 지우고 `catalogsOf(apps: readonly Catalog[]) => [KIT_CATALOG, ...apps]`, `nextSurface(input, base, catalogs, images?)`로 바꾼다(session이 아니라 catalog 목록을 받는다). 새 surface(`createSurface`)의 id가 `APP_CARD_SURFACE_PREFIX`로 시작하면 `invalid_input`(path `…createSurface.surfaceId`)이다.
   - `catalogs.ts`(새 file): 순수 함수 `sessionAppCatalogs({workspace, apps, reached})`. `apps`는 active release에 `components`가 있는 앱의 `{app, components}`, `reached(app)`는 그 session의 agent가 그 앱 command를 부를 수 있는가다. 앱 workspace의 session은 그 앱 하나, 그 밖은 `reached`가 참인 앱마다 `appCatalog`를 앱 id 순으로 낸다(같은 재료가 같은 prompt bytes가 되게). 근거: 계약 "앱 catalog"(앱 command 호출의 막기와 같은 판정: `packages/core/apps/calls/gate.ts`의 `callAllowed`가 agent에게 쓰는 "own app 또는 skill이 닿은 앱").
   - `prepare.ts`: `SurfaceDeps`에 `appCatalogs(session): Promise<Result<Catalog[]>>`를 더해 ledger 길과 GUI 탭 길이 모두 그 목록으로 redaction(`redactMessages`·`redactUpdate`)과 `nextSurface`를 부른다.
   - `ui-surfaces.ts`: `appCatalogs`를 잇는다. session → agent·workspace는 ledger snapshot으로, 앱 목록과 선언의 `components`는 core reader의 `apps/tools`(shape가 더한 `components` 칸)로, `reached`는 `createSkillDeployments(ctx).appAccess(who, app)`(`wiring/skill-deploy.ts`, 앱 call Gate가 쓰는 같은 읽기)로 한다. GUI 탭 session(ledger 밖)은 그 탭 팀원 session의 agent·workspace로 같은 판정을 한다. `post_surface` 입력은 고치지 않는다(2번).
   - `commands.ts`(writer command, Worker 안이라 IO가 없다): 닿음은 준비 단계가 이미 판정했다. writer는 입력이 가리키는 `lophn:app:<app>` id마다 tx의 ledger에서 그 앱의 active release 선언 `components`를 읽어 catalog를 만들어 `nextSurface`에 준다(준비 뒤 release가 바뀌었으면 검사가 다시 판정한다). active 선언을 읽는 함수는 apps 쪽의 것(`packages/core/apps/releases/store.ts`의 `loadActiveDeclaration`)을 그 module의 공개 export로 쓴다. `check-deps`가 막으면 표를 SQL로 따로 읽지 말고 보고한다(orchestrate worker 규칙).
5. **옛 `app_card` 읽어 내기** (`packages/core/main/daemon/wiring/acp-build.ts`, `packages/core/lophn-agent/surfaces/content.ts`).
   - `content.ts`에 순수 함수 `appCardSurface(message, index, part): AcpSurface`를 둔다: surface id `app-card-<message>-<index>`로 `{surface_id, revision: 1, messages: [{version: A2UI_VERSION, createSurface: {surfaceId: 같은 값, catalogId: appCatalogId(part.app), components: [{id: "root", component: part.view, ...props}], dataModel: {}}}]}`. `props`는 `part.params`에서 key가 `id`·`component`이거나 `@`로 시작하는 것을 뺀 것이다. `index`는 그 메시지 본문에서 `app_card` part만 0부터 센 번호다(정한 것).
   - `acp-build.ts`의 `readMessageBody`: `case "app_card"`가 `cards`가 아니라 `surfaces`에 `appCardSurface`를 (redaction을 거쳐) 넣는다. `MessageBody.cards`는 늘 빈 배열로 남기고(1044줄·1853줄의 `cards` 칸은 schema가 요구한다) 채우는 곳만 없앤다. 저장된 본문은 읽기만 한다(README "정한 것"). surface 줄 redaction의 `[KIT_CATALOG]`는 자식 자리를 알려는 것이라 그대로 둔다(앱 부품은 자식이 없다).
   - 이 판은 `ui_surfaces` 표에 없어 단추 답은 `checkUiAction`(`surfaces/action.ts`)이 `not_found`로 거절한다. 고칠 것이 없는지 확인만 한다.
6. **agent가 받는 설명** (`packages/core/agent-workspaces/prompts/prompts.ts`, `packages/coding-agent/skills/lophn-agent.ts`).
   - `prompts.ts`: `UI_SURFACE_INSTRUCTIONS`는 kit만 싣는 고정 글로 둔다(workspace 종류마다 하나라 prompt cache를 깨지 않는다. 주석의 "앱 component 설명은 계획 app-declaration이 이 자리에 더한다"를 지운다). session마다 붙일 `appComponentInstructions(catalogs): string`(앱 catalog가 없으면 `""`, 있으면 `catalogSections` 글과 한 줄 머리 "Apps you can use also give these components; put them in a surface with their catalog id")을 export한다. 이 글을 session의 system prompt에 붙이는 곳은 turn 준비(`packages/core/lophn-agent/run-loop/prepare.ts`의 `build`, `workspacePrompt` 다음)이고 catalog를 읽는 port는 `packages/core/main/agent-runtime/product-driver.ts`가 준다(지금 `deploymentsOf`를 주는 곳). turn 준비에 session의 앱 catalog를 읽는 port 하나(`deploymentsOf`와 같은 machine 자격 읽기)와 system prompt 뒤에 이 글을 붙이는 줄을 더한다.
   - `lophn-agent.ts`(harness 팀원과 background에 까는 공용 skill, 한 harness의 모든 session이 같은 file을 본다): kit 설명은 그대로 두고 두 문장을 더한다: "An app you can use may give components; they are described in that app's skill and go in a surface with catalog id `lophn:app:<app id>`."과 "A `<a2ui>` block in your reply takes kit components only; show an app's component with `lophn ui show` or `lophn ui update`." 앱마다의 설명은 그 앱을 쓸 수 있는 agent에게만 가야 하므로 공용 skill에 넣지 않고, 배포된 앱 skill 사본(`packages/core/apps/screens/skills.ts`의 `readAppSkills`가 내는 것, `lophn harness sync-skills`가 닿은 앱만 깐다)에 딸린 file `components.md`(`catalogSections([그 앱 catalog])`)로 둔다(`readAppSkills`가 그 앱 active release의 `components`가 있으면 `files`에 더한다). 근거: 계약 "설명은 catalog가 낸 같은 글이고 그 앱을 쓸 수 있는 agent에게만 간다", 뼈대 "`lophn-agent` skill이 만들어지는 길을 읽고 정하되".
7. **view 표: `component` 자리** (`packages/protocol/apps/views.ts`, `packages/core/apps/views/{table,ports,views_test}.ts`). `app-declaration-screen`이 만든 꼴(입력의 `screen`은 `phone`·`card`에만) 위에서 `card`를 `component`로 바꾼다.
   - 입력: `component: <부품 이름>`은 자리 `component`에서만 있고 그 밖에서 오면 `invalid_input`, `card` 자리와 카드 표시 참조는 지운다. 답의 `screen`은 그 부품의 page 폴더(`screens/<dir>/`)다.
   - `table.ts`: 지금 도는 release 선언의 `components`에서 이름을 찾고 없으면 `not_found`, `params`는 그 부품의 `props`로 `validateInput`. 카드의 판 고정(`releaseOf`의 `place === "card"`, 다시 열기 신원의 `place !== "card"`)을 지워 `component` view도 지금 도는 release를 따른다. release가 바뀌어 다시 묶을 때 새 release에 그 부품이 없으면 그 view는 `lost`(`conflict`)다. `ports.ts`의 `ReleaseView`에서 카드에만 남아 있던 `screens`를 지우고 `components: readonly {name, path, props?}[]`를 둔다. 그 값을 채우는 `release()` port(`packages/core/main/daemon/wiring/apps.ts`, 지금 553줄 근처 `screens: loaded.value.declaration.screens`)를 선언의 `components`로 바꾼다.
   - `views_test.ts`의 card 줄(113, 310, 466, 495 근처)을 `component` 줄로 바꾼다(판 고정을 지키던 test는 지운다: 설계가 바뀌었다).
   근거: 계약 "`app_views.open`의 자리 `component`", README "뼈대를 쓰며 정한 것"(부품 view는 지금 release를 따른다).
8. **data step `agents.tools-no-visual`** (`packages/core/lophn-agent/agents/tools-no-visual-step.ts` 새 file, `packages/core/main/daemon/wiring/agent-handle.ts`). 선례 `tools-no-commands-step.ts`를 따른다: `<data>/agents/agt_*.md`의 front matter `tools` 목록에서 `"visual.show"`만 빼고 같은 `stringify` 옵션으로 `.tmp`에 써 rename한다. 앞 `tools: [visual.show, agent.memory]` → 뒤 `tools: [agent.memory]`. 다 빠져 빈 목록이 되면 선례처럼 칸을 지운다(정의 schema에서 칸 없음과 빈 목록이 같은 뜻인지 확인하고, 다르면 빈 목록으로 둔다. 고르지 않은 tool이 늘면 안 된다). front matter가 없거나 YAML이 아니거나 `tools`에 `visual.show`가 없는 file은 쓰지 않는다. 그래서 두 번 돌아도 같다. 본문(front matter 아래)은 byte 그대로다. `agentHandleWiring.dataSteps`에서 `agentToolsNoCommandsStep` 바로 뒤에 넣고 머리 주석의 순서 글을 고친다. 개발과 확인은 `.dev-data/<id>/`로 한다. 근거: README "정한 것", 계약.
9. **harness GUI** (`packages/core/harness-gui/{a2ui-blocks,a2ui-blocks_test}.ts`).
   - `<a2ui>` 블록(`takeBlocks`의 `accept`)은 지금처럼 늘 `[KIT_CATALOG]`로만 검사한다. 앱 부품이 든 블록은 못 지나 글에 남는다.
   - `takePosted`: core가 그 session의 catalog로 이미 검사해 `post_surface`로 넘긴 판이다. 책에 접으려고 다시 검사할 때 kit catalog 뒤에, 그 판이 가리키는 `lophn:app:<app>` id마다 그 판에 쓰인 부품 이름을 속성 검사 없이(`{type: "object"}`) 받는 catalog를 더한다. 그 다음 판(`ui update`)도 같다. 앱 부품의 속성 검사와 닿음 판정은 core 한 곳(4번)이다. `createSurfaceBook()`의 꼴과 adapter 다섯(`claude`, `codex`, `omp`, `opencode`, `acp-client/projector`)은 고치지 않는다. 그 file의 `cards: []`도 그대로다(2번).
   - `a2ui-blocks_test.ts`에 줄 둘: 앱 부품이 든 `<a2ui>` 블록은 surface가 되지 않는다, core가 넘긴 앱 부품 판은 책에 접힌다.
   근거: 계약(harness 답의 `<a2ui>` 블록은 kit만), 정한 것(아래).
10. **shell main, IPC, preload, SDK** (`packages/shell/ipc/app-frame.ts`, `packages/shell/main/app-frame/`, `packages/shell/preload/{app,app-tool}.ts`, `packages/protocol/shell/app-bridge-types.ts`, `packages/sdk/app-ui/`).
    - 자리 목록을 `tab | panel | sidebar | tray | component | phone`으로: `ipc/app-frame.ts`의 `place` enum과 `card`의 refine(`component`가 있음 ⇔ 자리 `component`), `main/app-frame/registry.ts`(291·393줄 근처의 card 판 고정과 card 참조 검사), `view-model.ts`(113줄 자리 목록, `OPTIONAL_KEYS`의 `card` → `component`), `app-connection.ts`의 `Place`, `registry_test.ts`의 card 줄, `preload/app-tool.ts`의 `PLACES`, `app-bridge-types.ts`의 `place`, `sdk/app-ui/use-place.ts`의 `Place`.
    - 부품의 action 통로: `ipc/app-frame.ts`에 guest → host channel `APP_SURFACE_ACTION_CHANNEL = "app:surface-action"`(값 `{name: string, context: JsonObject}`)을 둔다. `preload/app-tool.ts`의 `lophnApp`에 `surfaceAction(name, context)`를 더해 자리가 `component`일 때만 `transport.sendToHost`로 보내고 그 밖에서는 아무것도 하지 않는다. `app-bridge-types.ts`에 같은 칸을 적는다. 이름 길이(1~64)와 context가 JSON object인지는 preload에서 본다.
    - SDK: 새 file `packages/sdk/app-ui/use-surface-action.ts`의 `useSurfaceAction(): (name: string, context?: JsonObject) => void`(bridge가 없거나 자리가 `component`가 아니면 아무것도 하지 않는 함수), `mod.ts` export, `guide.md`에 "앱 부품" 절(선언 `components`, `usePlace()`의 `component` 자리와 `params`가 `props`, `useSurfaceAction`)과 `place === "card"` 예를 고친다. 판은 올리지 않는다(`app-declaration-release`).
    근거: 계약 "부품이 surface에 올리는 action", 데스크톱 자리 목록.
11. **창: 부품 view와 surface 줄** (`packages/shell/renderer/{app-frame,surface,conversation,workspace/visuals}/`).
    - `app-frame/embedded-view.tsx`(와 `webview-host.tsx`): `card` prop을 지우고 `component?: string`, `onSurfaceAction?(action: {name, context})`를 더한다(`APP_SURFACE_ACTION_CHANNEL`의 `ipc-message`). 같은 wave의 `app-declaration-places`가 sidebar·tray·file 화면에서 `EmbeddedView`를 쓰므로 다른 props는 지우거나 바꾸지 않는다(계약).
    - `surface/surface-view.tsx`: `renderApp`의 ref에 그 부품의 `id`를 더한다(더하기만).
    - 새 file `conversation/message-list/app-component.tsx`: `workspace/visuals/app-card-block.tsx`의 그릇(`ViewChrome`, `HeadSlotScope`, `EmbeddedView`, 연결 잃음 처리)을 옮겨 `AppComponentView({app, component, props, surface, revision, id, locked})`로 만든다. 앱이 없거나 보관됐거나 open이 `not_found`(그 release에 부품 없음)면 그 자리만 "부품 없음" 한 줄(새 key `conversation.label.surface-app-component-missing`, `packages/design/i18n/catalog/conversation.ts`에 더한다)이고 surface의 나머지는 그대로 그린다. `onSurfaceAction`은 `locked`면 버리고 아니면 `SurfaceRows.act({surface, revision, component: id, action: name, context, label})`로 보낸다(kit 단추와 같은 `ui_action`). 판 고정(`contract_changed`)과 `not_card` 갈래는 옮기지 않는다.
    - `conversation/desktop-parts.ts`·`desktop-parts-impl.tsx`: `AppCard`를 `AppComponent`(위 component)로 바꾼다. `surface-row.tsx`가 `useDesktopParts()`가 있을 때 `renderApp`으로 `AppComponent`를 준다(없으면 `SurfaceView`의 지금 "App component" 한 줄). `catalog={KIT_CATALOG}`는 그대로다: 창은 앱 부품을 catalog가 아니라 `lophn:app:` 머리와 `renderApp`으로 그리고 검사는 core가 이미 했다(정한 것: 뼈대의 "desktop surface 줄·폰 대화가 session의 catalog 목록을 쓴다"는 창에 그 목록이 없어 필요하지 않다).
    - `message-body.tsx`의 `case "app_card"`, `agent-tab-source.ts`의 `BodyPart`의 `app_card` 갈래와 `AcpCard` import, `thread-layout.ts`의 `item.cards` 매핑(칸은 늘 빈 배열이다)과 `thread-layout_test.ts`의 그 기대를 지운다. 이 file들의 ACP item literal에 든 `cards: []`는 schema가 요구하니 그대로 둔다. `agent-tab-fake-source.ts` 1276줄의 가짜 카드는 앱 부품을 든 surface 한 판으로 바꿔 gallery의 대화 page가 그 줄을 그리게 한다(`cards: []` 칸은 남긴다).
    - `packages/shell/renderer/workspace/visuals/` 폴더를 지운다.
    근거: 계약 "데스크톱 `renderApp`", 뼈대 "옛 `workspace/visuals/`의 app card 그릇을 옮겨 쓰고 카드 길은 지운다", architecture `app-call.md` "앱 화면" 2·3.
12. **폰** (`packages/mobile/src/screens/session/thread.tsx`, `packages/mobile/src/surface/`, `packages/mobile/src/gallery/parts.tsx`). `thread.tsx`의 `case "app_card"`(그것만 쓰던 `apps` map이 있으면 그것도)를 지운다. 앱 부품 자리는 `surface/surface-view.tsx`가 이미 `mobile.kit.label.app-component` 한 줄로 그린다(고칠 것이 없는지 확인만). 옛 카드에서 온 판은 2번의 `surfaceStates`로 잠긴다. `gallery/parts.tsx`의 견본 surface에 앱 부품 하나를 넣어 그 한 줄이 보이게 한다. 근거: 계약 "폰은 앱 부품 자리를 안내 한 줄로", architecture `phone-screen.md`.
13. **i18n과 preload test** (`packages/design/i18n/catalog/{conversation,project,mobile-session}.ts`, `packages/shell/preload/app-tool_test.ts`).
    - `conversation.ts`에 `conversation.label.surface-app-component-missing`("부품 없음" 한 줄)을 더한다.
    - 안 쓰게 된 key `app-card.notice.contract-changed`·`not-card`·`unavailable`, `conversation.notice.visual-app-card`, `conversation.notice.visual-unavailable-drawing`(`project.ts`), `mobile.session.label.app-card`, `mobile.session.label.app-card-unknown`(`mobile-session.ts`)을 지운다. template literal로 만든 key가 없는지 앞부분(`app-card.`, `visual-`)으로 grep한다. `project.ts`는 `app-declaration-places`도 key를 더하는 공용 file이라 key 줄만 고친다(merge 충돌은 두 쪽 key를 다 남긴다).
    - `app-tool_test.ts`가 `PLACES`나 bridge 칸(`surfaceAction`)을 보면 맞춘다.
14. **flows** (`project-docs/flows/`, `flows` skill). `tool:visual.show`의 flow `tool-visual-show`(`areas/agent-tools.yaml`)와 801줄의 `visual.show` 글을 지운다. `route:app_views/open`의 outcome에 `component` 자리(`not_found`: 그 release에 부품 없음, `invalid_input`: 다른 자리에 `component`)를, surface 올리기 flow(`ui show|update`)에 "닿지 않은 앱 catalog는 `unknown catalog`로 거절"을, 대화 읽기 flow에 "옛 `app_card`는 잠긴 surface"를 더한다. `sdk:app-ui/useSurfaceAction`(`link:sdk`), `ipc:app:surface-action`(`link:ipc`, `areas/ipc.yaml`), 앱 부품 view와 "부품 없음"의 `ui:` flow(`areas/app-surface.yaml` 또는 대화 area), data step(`areas/agents.yaml` 1666줄 flow의 `code`와 steps 줄에 `agents.tools-no-visual`), 새 test file의 `tests/*.yaml` 줄. `node tools/flows.ts check`가 통과해야 한다.
15. **확인**. 창을 고쳤으니 `node packages/shell/renderer/build.ts`를 돈다. 폰을 고쳤으니 `cd packages/mobile && npm ci && npm run typecheck && npm test`를 돈다(root check 밖이다).

## 끝남

- `npm run check`가 통과한다.
- `node packages/shell/renderer/build.ts`가 선다.
- `cd packages/mobile && npm ci && npm run typecheck && npm test`가 통과한다.
- `node tools/flows.ts check`가 통과한다.
- plugin 계약이 그대로다: `PLUGIN_CONTRACT_VERSION` 1.0.0, `packages/protocol/plugins/contract.lock.json`을 고치지 않았고 check의 sdk notes가 hash 바뀜을 찍지 않는다. `git diff --stat`에 `packages/protocol/acp/{state,reduce,input}.ts`, `packages/protocol/events/acp-project.ts`, `packages/sdk/agent/acp-types.ts`, harness adapter 다섯이 없다.
- 위험 test:
  - "앱 부품의 속성이 선언한 `props` schema를 못 지나면 그 칸의 path와 함께 거절되고, `props`가 없는 부품은 속성을 받지 않으며, 묶은 값과 `app-card-` 머리의 새 surface id도 거절된다" — `check_test.ts`(이미 있다)와 `surfaces_test.ts`의 표에 줄을 더한다.
  - "agent는 command를 부를 수 있는 앱의 부품만 쓴다: 앱 workspace session은 그 앱 catalog만, 다른 session은 skill이 닿은 앱의 catalog만 받고, 닿지 않은 앱의 `lophn:app:<app>` 부품을 쓴 surface는 `unknown catalog`로 거절된다" — `sessionAppCatalogs`의 표와 `prepareSurface`를 가짜 deps로 한 번 이어 본다. `surfaces_test.ts`.
  - "저장된 옛 `app_card`는 고쳐 쓰지 않고 읽어 낼 때 `app-card-<M>-<i>` 잠긴 판 하나가 되며, 그 판에 단추로 답하면 거절된다" — `appCardSurface`(params의 `id`·`component`·`@…` key가 빠지는 것 포함), `surfaceStates`가 답한 판으로 세는 것, 표에 없는 판의 `checkUiAction`이 `not_found`인 것. `surfaces_test.ts`.
  - "`agents.tools-no-visual`은 정의 `tools`에서 `visual.show`만 빼고 다른 칸과 본문 byte를 바꾸지 않으며, 두 번 돌거나 `agents/`가 없거나 front matter가 틀린 file이 있어도 다른 것을 바꾸지 않는다" — 새 file `packages/core/lophn-agent/agents/tools-no-visual-step_test.ts`(선례 `tools-no-commands-step_test.ts`), 임시 data root.
  - 쓰지 않는 것: 화면의 "부품 없음" 줄과 폰 한 줄(화면), `useSurfaceAction`이 `component` 자리에서만 보내는 것(preload의 한 줄 조건이고 받는 쪽이 잠긴 판을 버린다), view 표의 `component` 자리 거절(`views_test.ts`의 지금 open 표에 줄로 바꿔 둔다, 새 test가 아니다).
- 남지 않음(모두 0줄):
  - `grep -rn "visual\.show\|VISUAL_TOOLS\|APPS_AGENT_TOOLS\|READ_TOOLS\|cardViewDeclared\|cardParams" packages tools tests`
  - `grep -rn "AppCardBlock\|AppCardRef\|VisualBlock\|desktop\.AppCard\|workspace/visuals" packages tools tests`
  - `grep -rn "item\.cards\|kind: \"app_card\"\|case \"app_card\"" packages/shell/renderer packages/mobile/src packages/core/apps packages/core/lophn-agent`(저장된 `app_card`를 읽는 곳은 `packages/protocol/lophn-agent/message-content.ts`의 읽기 schema와 `packages/core/main/daemon/wiring/acp-build.ts`의 투영뿐이라 이 path에는 없다. `cards: []` literal과 `AcpCard`는 wave 4가 지우니 이 grep에 넣지 않는다)
  - `grep -rn "\"card\"" packages/shell/ipc packages/shell/main/app-frame packages/shell/preload packages/core/apps/views packages/protocol/apps/views.ts packages/protocol/shell/app-bridge-types.ts packages/sdk/app-ui`
  - `grep -rn "app-declaration\|appCatalogs(_session" packages/protocol/a2ui packages/core/lophn-agent/surfaces packages/core/agent-workspaces/prompts`
  - `grep -rn "visual-app-card\|app-card\.notice\|visual-unavailable\|mobile\.session\.label\.app-card" packages tools`
- 화면: `npm run wireframes`가 되고 gallery의 대화 page(`agent-tab-fake-source.ts`의 앱 부품 surface)와 `surface` page가 그려진다. gallery에는 webview가 없어 앱 부품 자리는 "App component" 한 줄이다(`ui-design` 함정).

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`)
  - 없음이 기대값이다: data step은 이미 등록된 `agentHandleWiring`의 `dataSteps`에 든다. 새 route·event 이름이 없어 `tools/check-reads.ts`의 `PUBLISHED_OUTSIDE_ROUTES`도 그대로다. 달라졌으면 적는다.
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
  - 볼 것: `packages/protocol/apps/declaration/`의 `Place`의 `card`(그 file은 `app-declaration-release` 소유), `KIT_CATALOG`를 더는 쓰지 않는 곳.
- 정한 것: 문서에 답이 없어 worker가 정한 것
  - 이미 정한 것:
    - 앱 부품의 속성은 literal 값뿐이고 묶음(`@path`)·함수 호출(`@call`)은 받지 않는다(planner): 검사가 앱이 받는 값을 그대로 본다. 묶음은 필요가 보일 때 연다.
    - harness 답 글의 `<a2ui>` 블록은 늘 kit 부품만 받고 앱 부품은 `lophn ui show|update`로만 오른다(planner): adapter는 run을 열 때 session의 catalog를 모르고, 상태에 따라 달라지는 규칙보다 한 규칙이 agent에게 말하기 쉽다.
    - 옛 카드 판의 잠김은 surface id 머리 `app-card-`로 가린다(planner): plugin 계약 hash에 드는 surface schema에 칸을 더하지 않는다.
    - `index`는 `app_card` part끼리 0부터 센 번호다. 창의 surface 줄과 폰은 `KIT_CATALOG` 그대로이고 앱 부품은 `lophn:app:` 머리와 `renderApp`으로 그린다(planner가 받음).
    - writer command가 active 선언을 읽는 import를 `check-deps`가 막으면 우회하지 않고 보고한다.
- 넘길 줄: 남의 file을 최소로 맞춘 곳
  - `app-declaration-release`가 지울 것(이 task부터 늘 비거나 쓰이지 않는다. plugin 계약 판과 `@lophn/agent` 판을 올리며 같이 지운다): `packages/protocol/acp/items.ts`의 `acpCardSchema`·`AcpCard`·`acpMessageItemSchema.cards`, `packages/protocol/acp/state.ts`의 update body `cards`, `packages/protocol/acp/reduce.ts`의 `cards` 세 곳과 `reduce_test.ts`, `packages/protocol/events/acp-project.ts`의 `AcpCard`와 `cards: []`, `packages/sdk/agent/acp-types.ts`의 `AcpCard`와 `cards` 두 칸, `packages/core/main/daemon/wiring/acp-build.ts`의 `MessageBody.cards`와 1044·1853줄의 `cards`, harness adapter의 `cards: []`(`packages/core/harness-gui/claude.ts` 4곳, `codex.ts` 3곳, `omp.ts` 3곳, `opencode.ts` 4곳, `acp-client/projector.ts` 6곳), test·화면의 `cards: []`(`packages/core/terminal-agents/{background,member}_test.ts`, `packages/core/main/daemon/wiring/terminal-agents_test.ts`, `packages/shell/renderer/conversation/{agent-tab-fake-source,thread-layout_test}.ts`, `tools/wireframes/pages/screens/harness-gui.tsx`), 그리고 `packages/protocol/plugins/contract.lock.json`.
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
