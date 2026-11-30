# app-declaration-components

앱 부품을 산다. 선언의 `components`가 그 앱의 catalog(`lophn:app:<app>`)가 되어 agent가 surface에 kit 부품과 섞어 쓰고, 대화 화면이 앱 부품을 그 자리에 봉한 view로 끼운다. `visual.show`, 쓰는 길의 `app_card`, ACP의 `cards`, `card` 자리를 지우고, 저장된 옛 `app_card`는 읽어 낼 때 앱 부품 하나짜리 surface로 보인다.

- 단위: app-declaration (wave 3)
- 선행: app-declaration-shape, app-declaration-screen. 선언의 `components`와 화면 key 없이 view를 여는 `app_views.open`을 쓴다.
- 소유(이 task만 고친다):
  - `packages/protocol/a2ui/`
  - `packages/protocol/acp/`
  - `packages/protocol/events/acp-project.ts`
  - `packages/protocol/lophn-agent/{message-content,tool-lists}.ts`
  - `packages/protocol/shell/app-bridge-types.ts`
  - `packages/protocol/apps/views.ts`
  - `packages/sdk/agent/acp-types.ts`
  - `packages/sdk/app-ui/`
  - `packages/core/apps/agent-tools/`
  - `packages/core/apps/views/`
  - `packages/core/lophn-agent/surfaces/`
  - `packages/core/lophn-agent/agents/tools-no-visual-step.ts` (새 file)
  - `packages/core/agent-workspaces/{tool-lists.ts,prompts/prompts.ts}`
  - `packages/coding-agent/skills/lophn-agent.ts`
  - `packages/core/harness-gui/{a2ui-blocks,claude,codex,omp,opencode}.ts`
  - `packages/core/harness-gui/acp-client/projector.ts`
  - `packages/core/main/daemon/wiring/{acp-build,ui-surfaces,agent-handle}.ts`
  - `packages/shell/ipc/app-frame.ts`
  - `packages/shell/main/app-frame/`
  - `packages/shell/preload/{app,app-tool}.ts`
  - `packages/shell/renderer/app-frame/`
  - `packages/shell/renderer/conversation/`
  - `packages/shell/renderer/surface/`
  - `packages/shell/renderer/workspace/visuals/`
  - `packages/mobile/src/screens/session/thread.tsx`
  - `packages/mobile/src/surface/`
  - `packages/mobile/src/gallery/parts.tsx`
- 읽을 것:
  - 계획: `project-docs/plan/app-declaration/README.md`("정한 것", "뼈대를 쓰며 정한 것")
  - roadmap: `project-docs/products/roadmap/a2ui.md` "앱 부품", 정한 것 2·3·4·6, 기술 결정 7, "다른 roadmap과 맞닿는 곳" 6
  - architecture: `project-docs/architecture/ui-surface.md`(catalog, 검사, 화면, 지키는 것 1·12·14·16), `project-docs/architecture/acp.md`(card 항목), `project-docs/architecture/app-call.md`("앱 화면" 2·3), `project-docs/architecture/phone-screen.md`, `project-docs/architecture/agent-definition.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `ui-surface`, `acp`, `agent-surfaces`, `sdk-api`, `project-docs/module-catalog.yaml`의 `packages/protocol/a2ui`, `packages/core/lophn-agent/surfaces`, `packages/mobile/src/surface`
  - 선례: data step `agents.tools-no-commands`(`packages/core/lophn-agent/agents/tools-no-commands-step.ts`)
- 계약:
  - 쓰는 것: 선언의 `components[] {name, description, path, props?}`(`app-declaration-shape`), `app_views.open`과 그 답의 `screen`(`app-declaration-screen`), `packages/protocol/a2ui/catalog.ts`의 `appCatalogId`와 `CatalogComponent`의 `kind: "app"` 자리, `surface-view.tsx`의 `renderApp`. `app-declaration-places`가 같은 wave에 쓰는 `AppView`의 props는 지우거나 바꾸지 않고 더하기만 한다.
  - 내놓는 것:
    - 앱 catalog: session마다 kit catalog 뒤에 그 session의 agent가 command를 부를 수 있는 앱(앱 command 호출의 막기와 같은 판정: 앱 workspace의 session은 그 앱, 그 밖은 앱 skill이 닿은 앱) 가운데 active release에 `components`가 있는 앱마다 `{id: "lophn:app:<app>", components: {<name>: {kind: "app", app, name, props, description}}, functions: []}`. `props`가 없는 부품은 빈 object schema다. 검사는 앱 부품의 속성을 그 schema로 보고(`validateInput`) 자식을 두지 못하게 한다. lophn agent의 workspace prompt와 harness GUI의 검사(`ShowSurface`, `<a2ui>` 블록)가 같은 catalog 목록을 쓰고, agent에게 주는 설명은 `catalogInstructions`가 낸 글이다.
    - `app_views.open`의 자리 `component`: 입력 `component: <부품 이름>`(이 자리에서만 있다), `params`는 그 부품의 `props`로 검사한다. 지금 도는 release를 따르는 live view이고(카드처럼 판에 고정하지 않는다) release가 바뀌면 다시 묶인다. 그 release에 그 이름의 부품이 없으면 `not_found`. `card` 자리와 입력의 `card` 표시 참조는 지운다. 데스크톱 자리 목록은 `tab | panel | sidebar | tray | component | phone`이고 shell IPC, preload, shell main, `app-bridge-types.ts`, `@lophn/app-ui`의 `usePlace`가 같은 목록이다(`@lophn/declaration`의 `Place`는 `app-declaration-release`가 지운다).
    - 부품이 surface에 올리는 action: `@lophn/app-ui`의 `useSurfaceAction()`이 `(name: string, context?: JsonObject) => void`를 준다. 자리가 `component`일 때만 닿고, 창이 그것을 그 surface의 그 부품 id에서 누른 kit 단추의 event와 같은 `ui_action`으로 보낸다. 잠긴 판에서는 버린다.
    - 데스크톱 `renderApp`: 그 앱의 지금 release로 부품 view를 그 자리에 끼운다. 앱이 없거나 보관됐거나 그 release에 부품이 없으면 그 자리만 "부품 없음" 한 줄이다(나머지 surface는 그린다). 폰은 앱 부품 자리를 안내 한 줄로 그린다(앱 부품은 폰에서 돌지 않는다).
    - 옛 `app_card`: message part schema에서 읽기는 남고 agent·machine 입력 schema에서는 빠진다. 대화를 읽어 낼 때(ACP 투영) message M의 i번째 `app_card {app, view, params?}`는 surface `{surface_id: "app-card-<M>-<i>", revision: 1, messages: [createSurface {surfaceId: 같은 값, catalogId: "lophn:app:<app>", components: [{id: "root", component: <view>, ...params}], dataModel: {}}]}`가 된다(`params`의 key가 `id`·`component`이거나 `@`로 시작하면 뺀다). 판 표(`ui_surfaces`)에 없어 답할 수 없고 화면은 잠긴 판으로 그린다.
    - ACP message 항목의 `cards`(`AcpCard`)와 SDK `@lophn/agent`의 그 type을 지운다.
    - `visual.show`(tool, tool 목록, prompt와 skill 글)를 지운다. data step `agents.tools-no-visual`이 저장된 agent 정의의 `tools`에서 `visual.show`를 뺀다(`wiring/agent-handle.ts`의 `dataSteps`, `agents.tools-no-commands` 바로 뒤).

protocol의 catalog와 검사에 앱 부품을 들이고, core의 `appCatalogs()`가 session마다 앱 catalog를 내고 `[KIT_CATALOG]`를 박아 둔 곳(workspace prompt, `lophn-agent` skill, harness GUI의 `<a2ui>` 블록과 `ShowSurface`, desktop surface 줄, 폰 대화)이 session의 catalog 목록을 쓰게 한다. harness agent에게 앱 부품 설명이 가는 자리는 `lophn-agent` skill이 만들어지는 길을 읽고 정하되, 설명은 catalog가 낸 같은 글이고 그 앱을 쓸 수 있는 agent에게만 간다. core view 표와 shell main·IPC·preload가 `card` 자리를 `component` 자리로 바꾸고, desktop 대화의 surface 줄이 `renderApp`으로 부품 view를 끼운다(옛 `workspace/visuals/`의 app card 그릇을 옮겨 쓰고 카드 길은 지운다). 부품 page가 action을 올리는 preload 통로와 SDK hook을 더한다. 옛 `app_card`를 ACP 투영에서 surface로 바꾸고 ACP `cards`, harness adapter의 `cards: []`, `visual.show`와 그 tool 목록 줄을 지운다. 폰 대화는 앱 부품 자리를 안내 한 줄로 그린다(`packages/mobile`은 root check 밖이라 그 폴더의 typecheck와 test를 따로 돈다).

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
