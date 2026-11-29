# plugin-conversation-frame

대화 화면의 틀 쪽 자리 넷을 list slot으로 다시 조립한다: 머리 단추(`conversation.header_button`), 입력창 위 dock의 card(`conversation.dock_card`), composer의 pill(`conversation.composer_pill`), 아래 상태 줄의 항목(`conversation.status_item`). 지금 항목은 내장 등록으로 서고, 그 옆에 두 주인의 값(surface, `VALUE_PLACE_PARTS`로 좁힌 catalog)과 기계가 가진 plugin의 component가 slot의 순서대로 선다. 대화 화면이 plugin에 주는 session 값(`SlotSession`)도 여기서 만들어 `plugin-conversation-rows`가 같이 쓴다. 머리·dock·composer·상태 줄의 틀은 그대로이고 plugin에 열지 않는다. lophn agent 대화와 harness GUI가 같은 `AgentView`라 slot 하나가 둘 다에 선다. 폰은 범위 밖이다.

- 단위: plugin-conversation (wave 4)
- 선행: plugin-registry, plugin-places-session-row. 값 자리는 `plugin-places-session-row`의 `value-place.tsx`(`valueConverter`, `usePluginValues`, 자리마다 좁힌 catalog로 그리는 `ValueItem`)를 넓혀 쓴다. 계획 `a2ui`는 main에 닫혔다(`b078331c0`). plan branch가 그 위에 rebase된 뒤 연다.
- 소유(이 task만 고친다):
  - `packages/shell/renderer/conversation/header/`
  - `packages/shell/renderer/conversation/dock/`
  - `packages/shell/renderer/conversation/composer/`
  - `packages/shell/renderer/conversation/status-view/`
  - `packages/shell/renderer/conversation/agent-view.tsx`
  - `packages/shell/renderer/conversation/agent-view.module.css`
  - `packages/shell/renderer/conversation/slot-session.ts`(새 file)
  - `packages/shell/renderer/conversation/slot-session_test.ts`(새 file)
  - `packages/shell/renderer/conversation/frame-slots.ts`(새 file)
  - `packages/shell/renderer/plugins/value-place.tsx`
  - `packages/shell/renderer/workspace/kinds/agent.tsx`(`viewHost`의 한 칸만)
  - `tools/wireframes/pages/screens/agent-tab/plugin-frame-scene.tsx`(새 file)
  - `tools/wireframes/pages/screens/harness-gui.tsx`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `slots.ts`(`SLOTS`의 `conversation.header_button`·`dock_card`·`composer_pill`·`status_item`: list, 바꿈, 주인 기계·앱, 받는 값 `{session: SlotSession, settings}`, `slotSessionSchema`), `values.ts`(`VALUE_PLACES`, `valuePlaceSlot`, `VALUE_PLACE_PARTS`, `valueTargetSchema`), `declaration.ts`(`component`·`value` 기여, `priority` 1~1000 기본 100), `routes.ts`(`plugins/values`·`plugins/action`)
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 3 "항목 자리"(창 머리 단추는 열지 않는다: 대화 화면 머리의 단추와 다르다), "대화 화면", 모양 4 "어디까지 여나"의 "바꾼다", "폰에는 가지 않는다", "실제 쓰임 조사"의 줄 배지·머리·발 항목 줄, 정한 것 3·5·11·25, "다른 roadmap과 맞닿는 곳" 2·5. composer의 첨부 source는 이 계획에서 하지 않는다(계획 README "정한 것")
  - architecture(main): `project-docs/architecture/agent-chat.md`("화면이 그리는 것": dock의 card 순서, session 기능), `harness-gui.md`("화면": capability가 없는 칸은 숨긴다), `ui-surface.md`("catalog를 좁히는 것은 값이다", 결정 "renderer는 대화 component 밖에 둔다")
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`, `acp`, `ui-surface`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`
  - flows: `project-docs/flows/areas/plugins.yaml`의 `plugin-values-read`(이 컴퓨터의 사람 자격만 받는다), `plugin-action`, `areas/shell-desktop.yaml`의 `plugin-ui-load`
  - 본보기(코드): `packages/shell/renderer/plugins/value-place.tsx`(`ValueItem`, `Values`, `sameOwner`, `CATALOGS`), `plugins/slot.tsx`(`SlotItem`, `useSlot`, 머리 주석의 "render가 component가 아닌 자리"), `plugins/converters.ts`(`PluginRender`), `workspace/kinds/kind.ts`(`slotWorkspaceOf`), `conversation/agent-view.tsx`(`AgentHeader`·`ComposerDock`·`AgentComposer`·`StatusFooter`를 놓는 곳, `openUrl`, `SurfaceRowsProvider`를 두는 꼴), `header/agent-header.tsx`(`status`, `useCardHead`), `dock/composer-dock.tsx`(`cards`, `DockCardId`), `composer/agent-composer.tsx`(`data-composer-actions`, `data-composer-scope`의 `usage`), gallery 본보기 `tools/wireframes/pages/screens/shell/session-row-scene.tsx`(값 등록을 `valueConverter`로 만드는 꼴)
- 계약:
  - 쓰는 것: `packages/shell/renderer/plugins/`의 `useSlot`, `SlotItem`, `SlotRegistryProvider`·`createSlotRegistry`(gallery), `CONVERTERS.component`(gallery), `valueConverter`·`usePluginValues`(`plugin-places-session-row`), a2ui의 `SurfaceView`·`narrowCatalog`(그 file 안에서 이미 쓴다), core route `plugins/values`·`plugins/action`.
  - 내놓는 것:
    - `conversation/slot-session.ts`: `slotSessionOf(input) → SlotSession | null`, `ConversationSlotsProvider`, `useSlotSession(): SlotSession | null`, `useSlotOpenUrl(): (url) => void`. `plugin-conversation-rows`가 대화 줄 slot의 `session`으로 쓴다.
    - `AgentViewHost.workspace?: SlotSession["workspace"]`(탭이 놓인 workspace).
    - `plugins/value-place.tsx`의 `usePlaceItems(place, {session, builtins, onOpenUrl}) → ReactNode[]`.
    - 내장 등록(`conversation/frame-slots.ts`의 `FRAME_BUILTIN_REGISTRATIONS`)과 priority. 아래 "정한 것"의 표다. 앱이 가진 plugin의 값 등록은 `app-declaration`이 같은 slot에 올린다.

## 정한 것

- 틀의 내장 항목도 등록이다. 그 등록의 `render`는 `null`이고 그림은 자리가 그린다: 자리(머리, dock, composer)가 지금처럼 내장 항목을 만들어 `contribution` 이름으로 쥔 표를 `usePlaceItems`에 주고, `usePlaceItems`는 slot의 순서대로 내장은 표의 그림, plugin component는 `<SlotItem>`, 값은 `ValueItem`을 낸다. 이유: 내장 항목(Goal card, model 단추)은 자리의 상태와 handler를 많이 받는데 plugin이 받는 값은 `{session, settings}` strict schema라 같은 props로 줄 수 없다. `plugin-registry`가 정한 "render가 component가 아닌 자리는 `resolve`로 읽고 plugin 등록만 `<SlotItem>`으로 그린다"와 같은 꼴이다. 순서를 slot이 정하고 agent가 slot 목록에서 내장 항목을 본다(roadmap 모양 4 "내장 화면 부분과 plugin이 같은 등록을 쓴다").
- 이 slot들은 바꾸는 자리(`place: "change"`)라 plugin priority를 0으로 내리지 않는다. plugin 기여의 priority는 1 이상이라 내장 priority가 위치를 정한다:

  | slot | 내장 등록(priority) | plugin 기본(100)이 서는 곳 |
  |---|---|---|
  | `conversation.header_button` | `builtin:steps-detail`(0) | Steps 단추 앞(왼쪽) |
  | `conversation.dock_card` | `builtin:goal`(500), `builtin:todo`(400), `builtin:running`(300), `builtin:waiting`(200), `builtin:queue`(0) | Waiting과 Queue 사이 |
  | `conversation.composer_pill` | `builtin:model`, `builtin:account`, `builtin:toggles`, `builtin:mode`(모두 0, 이 순서) | model 단추 앞(왼쪽) |
  | `conversation.status_item` | `builtin:usage`(0) | 사용량 앞(왼쪽) |

  이유: 가로 줄은 내장 조작(Steps, model, 사용량)이 지금 끝자리를 지켜 손이 익은 자리가 그대로다. dock은 Queue(다음 turn 줄)가 입력칸 바로 위에 남고, 사용량·한도 card(실제 쓰임 조사의 "composer 위의 남은 한도")가 입력칸 가까이 선다. plugin이 501 이상을 주면 Goal 위로 간다. dock에는 Waiting card가 있어 card가 다섯이다(skeleton의 넷은 옛 셈이다).
- 머리의 Archived 표시와 실패 한 줄은 단추가 아니라 상태 글이라 slot 밖에 그대로 두고 slot 앞에 선다. `trailing`(터미널 탭의 GUI·TUI 전환 단추)은 탭이 준 조각이라 slot 밖 끝에 그대로 둔다.
- plugin dock card는 dock의 펼침 상태(`DockCardId`, 하나만 펼친다)에 들지 않는다. 값 card는 surface 그대로 서고 component card는 자기가 그린다. 이유: 펼침 규칙은 내장 card의 요약 줄 꼴(`DockCard`)에 묶여 있다.
- 값은 이 컴퓨터의 core에서 읽고(`usePluginValues(place, {session}, {machine: null})`) action도 이 컴퓨터로 보낸다(`ValueItem`의 `machine`에 `null`). 대화가 다른 기계의 session이어도 같다. 이유: `plugins/values`·`plugins/action`은 이 컴퓨터의 사람 자격만 받고(`plugin-values-read` flow), 기계가 가진 plugin과 창에 실린 component는 이 컴퓨터의 것이다(roadmap 정한 것 10·11). session 줄 배지와 같은 선이다. `machine`을 빼면 대화를 감싼 기계 범위(`MachineScope`)의 core를 읽어 다른 기계에서는 `forbidden`이다.
- 값의 target은 `{session: <보고 있는 session id>}`다. 그 자리 값 가운데 이 target의 것만 선다. target이 null인 값(대상이 없는 값)은 대화 화면에 서지 않는다. 이유: 대화 화면의 자리는 session 하나의 것이다(`valueTargetSchema` 주석).
- 아직 만들지 않은 새 session(`session === null`)에는 `SlotSession`이 없어 내장 항목만 선다. plugin component와 값은 첫 말을 보내 session이 생긴 뒤 선다. 이유: 받는 값의 `session.id`가 필수다.
- `SlotSession`은 `AgentView` 한 곳에서 만든다: `id`는 보고 있는 session, `kind`는 harness가 있으면 `coding` 아니면 `lophn`(harness는 `props.harness ?? meta?.harness`), `harness`는 그 id, `machine`은 `useScopeMachine()`(null은 이 컴퓨터), `workspace`는 `host.workspace ?? null`. 값으로 memo한다(대화 줄이 memo라 매번 새 객체를 주지 않는다). Home은 `{kind: "home", id: "home"}`이다(`slotWorkspaceOf`와 같다. `sourceWorkspaceOf`의 `global`을 그대로 넘기면 schema가 거절한다).
- `AgentViewHost`에 `workspace`를 더해 탭 host가 준다. agent 탭은 `workspace/kinds/agent.tsx`의 `viewHost`가 `workspaceOf(tab)`으로 채운다. harness GUI 탭은 `terminal/terminal-gui.tsx`(이 task 소유가 아니다)의 `host={{…}}`에 `workspace` 한 칸이 넘길 줄이다. 그 줄이 들기 전까지 harness GUI의 `SlotSession.workspace`는 null이다(계약이 받는 값이다). 이유: `openBrowser`를 같은 두 곳이 주는 길(a2ui `a2ui-web-conversation`)과 같다.
- `open_url` 단추는 그 탭의 browser 탭으로 연다: `usePlaceItems`의 `onOpenUrl`에 `AgentView`의 `openUrl`(`host.openBrowser`)을 준다. 대화 안 surface 줄과 같은 길이다(`plugin-places-session-row` 보고가 권한 것).
- 머리가 card 안이면 항목 그림은 `useCardHead`로 card 머리(`ContentCard`)에 올라가 `AgentView` 밖에서 mount된다. 그래서 항목 그림은 `AgentView` 안의 context(`ConversationSlotsProvider`)를 읽지 않는다: `usePlaceItems`는 `AgentHeader` 안에서 부르고 필요한 값을 인자로 받는다. registry와 event 통로는 창 범위라 card 머리에서도 같다.

## 할 일

1. 열기 전에 본다. plan branch가 main(`a2ui` 닫힘)에 rebase됐는지(`conversation/message-list/surface-row.tsx`, `dock/waiting-card.tsx`, `AgentViewHost.openBrowser`가 있다), `plugins/value-place.tsx`에 `valueConverter`·`usePluginValues`·`ValueItem`·`CATALOGS`가 있는지, `protocol/plugins/slots.ts`의 네 slot이 list·바꿈·`sessionProps`인지 본다. 계약이 말한 것이 없으면 고치지 말고 멈춰 "계약 바꾸기 요청"에 적는다. 근거: 계획 README 순서(wave 4는 `a2ui` wave 4 뒤, frame은 `plugin-places-session-row` 뒤).
2. `conversation/slot-session.ts`(새 file. node test가 읽으므로 `.ts`이고 JSX와 `.tsx` file을 import하지 않는다. provider는 `Context.Provider`를 그대로 낸다):
   - `slotSessionOf({session, harness, workspace, machine}): SlotSession | null`. 순수 함수이고 위 "정한 것"의 칸 규칙이다. `session`이 null이면 null이다.
   - `ConversationSlotsProvider`(값 `{session: SlotSession | null, openUrl: (url: string) => void}`), `useSlotSession()`, `useSlotOpenUrl()`. provider가 없으면 `{session: null, openUrl: 아무것도 안 함}`이다(대화 조각만 그리는 gallery).
   - `agent-view.tsx`: `AgentViewHost`에 `workspace?: SlotSession["workspace"]`(주석: 탭이 놓인 workspace, plugin에 주는 session 값의 `workspace`)를 더하고, `slotSession`을 값으로 memo해 `view`(`data-agent-view` section) 전체를 `ConversationSlotsProvider`로 감싼다(`openUrl`은 지금 surface 줄에 주는 것).
   - `workspace/kinds/agent.tsx`의 `viewHost`: `workspace`를 `workspaceOf(tab)`에서 `{kind: "home", id: "home"} | {kind: "project" | "app", id}`로 채운다.
   근거: 계약 `slotSessionSchema`·`SessionRef` 주석(null은 이 컴퓨터), `plugin-contract.md`의 `SlotSession` 칸, 위 "정한 것".
3. `conversation/frame-slots.ts`(새 file): 내장 contribution 이름 상수(`FRAME_BUILTIN.stepsDetail` 같은 꼴)와 `FRAME_BUILTIN_REGISTRATIONS: SlotRegistration[]`(owner builtin, `render: null`, 위 표의 slot·이름·priority). `plugins/builtins.ts`의 `builtinRegistrations()`에 `...FRAME_BUILTIN_REGISTRATIONS` 한 줄을 더한다(넘길 줄). 근거: `plugin-registry` 정한 것(내장 등록은 `builtins.ts` 목록 하나에서 오른다).
4. `plugins/value-place.tsx`에 `usePlaceItems(place, {session, builtins, onOpenUrl}): ReactNode[]`를 더한다(`ValuePlace`와 `valueConverter`는 그대로):
   - `useSlot(valuePlaceSlot(place))`의 순서대로 등록마다:
     - 내장이면 `builtins[registration.contribution]`(없거나 null이면 건너뛴다)
     - plugin component(`render`가 `PluginRender`이고 `contribution.kind === "component"`)면 `<SlotItem registration props={{session}} />`. 받는 값 검사와 넘어지면 빼기는 `SlotItem`이 한다(`host`/`props_invalid`, `plugin`/`render_threw`)
     - 값 등록(`render.place`가 있는 등록)이면 이 등록(owner와 contribution이 같은)의 값마다 `ValueItem`(`machine: null`, `onOpenUrl`). 안 맞는 surface는 그리지 않고 `contract`/`value_invalid`가 한 번 오른다(지금 `ValueItem` 그대로)
   - `session`이 null이면 plugin component와 값 등록을 건너뛰고 값도 읽지 않는다.
   - 값은 `usePluginValues(place, {session: session.id}, {machine: null})`로 읽는다. 그릴 수 없는 값(검사를 못 지나는 surface)은 항목으로 세지 않는다(부른 쪽이 빈 dock 틀을 그리지 않게 길이로 판단한다).
   - 근거: 계약 "값만 내는 자리"(자리마다 허락하는 부품, action의 길), roadmap 모양 7(경계의 값을 두 방향 다 검사한다), 위 "정한 것".
5. 머리. `header/agent-header.tsx`: 지금 `status`의 Steps 단추(`data-steps-detail` Menu)를 그림으로 만들어 `usePlaceItems("header_button", {session: useSlotSession(), builtins: {[stepsDetail]: session === null ? null : stepsMenu}, onOpenUrl: useSlotOpenUrl()})`에 주고, `status`는 실패 한 줄, Archived 표시, 그다음 항목들 차례로 그린다. `AgentHeader`는 `AgentView` 안에서 그려지므로 두 hook을 여기서 불러도 된다(card 머리로 올라가는 것은 그림뿐이다). `useCardHead`의 deps에 항목이 바뀌는 것(registry version, 값)을 넣어 card 머리가 따라 바뀌게 한다. 근거: roadmap 모양 3 "항목 자리"(대화 화면 머리의 단추), `harness-gui.md` "화면".
6. dock. `dock/composer-dock.tsx`: 지금 다섯 card를 `{[goal]: …, [todo]: …, [running]: …, [waiting]: …, [queue]: …}` 표로 만들어 `usePlaceItems("dock_card", …)`의 결과를 `cards`로 쓴다. 항목이 하나도 없으면 dock을 그리지 않는다(지금과 같다). 펼친 card가 사라지면 접는 effect는 내장 card id만 본다. plugin card의 둘레(폭, 사이 간격)는 `composer-dock.module.css`에서 내장 card와 맞춘다. 근거: `agent-chat.md` "화면이 그리는 것"(dock의 card 순서), 위 "정한 것"의 표.
7. composer pill. `composer/agent-composer.tsx`: `data-composer-actions` 안의 `ModelPicker`, `AccountChip`, `ToggleChips`, `ModeMenu`를 표로 만들어 `usePlaceItems("composer_pill", …)`의 결과를 보내기 단추 앞에 놓는다. 읽기 전용 composer(archive한 session)는 줄 자체가 없어 그대로다. 근거: roadmap 모양 4 "바꾼다"(composer 둘레), capability가 없는 칸은 지금처럼 그림이 null이라 서지 않는다(`harness-gui.md` "화면").
8. 상태 줄. `composer/agent-composer.tsx`의 `data-composer-scope` 줄: `props.usage`(지금 `StatusFooter`)를 `builtin:usage`로 넣은 `usePlaceItems("status_item", …)`의 결과를 오른쪽 끝에 놓는다. 줄은 workspace chip이 있거나 항목이 하나라도 있으면 선다. `status-view/status-footer.tsx`는 고칠 일이 없으면 두지 않는다. 근거: `status-footer.tsx` 머리 주석(composer 아래 줄 오른쪽 끝), roadmap "실제 쓰임 조사"(사용량과 한도, 상태).
9. 위험 test `conversation/slot-session_test.ts` 하나: "대화 화면이 plugin에 주는 session 값은 틀 slot 넷의 받는 값 schema를 지난다". `slotSessionOf`가 만든 값(lophn과 harness, Home·project·app workspace와 null, 이 컴퓨터와 다른 기계)에 `settings: {}`를 얹어 `checkProps("conversation.header_button", …)` 등 넷이 null을 돌려주는지 표로 본다. 근거: roadmap 모양 7, `write-test` skill(경계의 값이 틀리면 모든 plugin 항목이 말없이 `props_invalid`로 빠진다. 바로 그 실수 `global`이 가까이 있다).
10. gallery. 새 file `tools/wireframes/pages/screens/agent-tab/plugin-frame-scene.tsx`에 `AgentView`를 `createFakeAgentTabSource({scene: "harness"})`(머리, dock의 Goal·Todo·Running·Queue, composer가 다 있는 장면)로 그리는 장면 하나를 만든다(`conversation.tsx`의 `Conversation`이 하는 준비를 따른다):
    - `SlotRegistryProvider`에 `createSlotRegistry({report: noop, builtins: builtinRegistrations})`를 주고 `replacePlugin("usage", …)`·`replacePlugin("github", …)`로 값 등록(`valueConverter`)과 component 등록(`CONVERTERS.component`, `exportOf`가 이 file 안의 React component를 낸다)을 올린다.
    - `EventsProvider`의 `createFakeSource({…, answers: [fakeAnswer(pluginsValues, ({place}) => …)]})`로 값을 준다: 머리 값 Button "Open PR", dock 값 Card("Weekly limit · 62% used · resets 18:00"와 StatusMark), composer 값 pill Text "$0.42", 상태 줄 값 StatusMark good "CI", 그리고 component 머리 단추 하나.
    - `tools/wireframes/pages/screens/harness-gui.tsx`의 `harnessGuiArea.pages`에 page `harness-gui-plugin-frame`을 더한다(설명: 값과 component가 내장 항목 옆 어디에 서는지, harness GUI와 lophn 대화가 같은 slot이라는 것).
    - card 밖의 `AgentView`라 머리는 view bar 한 줄이다(card 머리는 `ContentCard`가 있어야 선다).
    근거: `ui-design` skill(gallery는 renderer component를 그대로 그린다), `brief-template.md`의 화면 task 규칙.
11. flows(`flows` skill). 새 route·명령·IPC·entry는 없다.
    - `project-docs/flows/areas/plugins.yaml`의 `plugin-values-read` outcome `ok`의 observe에 `screen:harness-gui-plugin-frame`을 더한다.
    - `areas/shell-desktop.yaml`의 `plugin-ui-load` steps에 "대화 화면의 틀 넷(머리 단추, dock card, composer pill, 상태 줄)은 list slot이다. 내장 항목이 등록으로 서고 값(이 컴퓨터의 core에서 그 session target으로 읽는다)과 component가 priority 순으로 옆에 선다. session이 아직 없으면 내장만 선다" 한 줄을 더하고, outcome `loaded` observe에 같은 screen을 더한다.
    - `project-docs/flows/tests/shell.yaml`에 `slot-session_test.ts`와 단정하는 outcome을 올린다.
    - `node tools/flows.ts check --file <고친 file>`로 본다.
12. `node packages/shell/renderer/build.ts`, `npm run wireframes`, 바꾼 곳의 test(`ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron --test packages/shell/renderer/conversation/slot-session_test.ts`), 끝에 `npm run check`를 돌린다.
13. screenshot. gallery http server(`python3 -m http.server`)는 auto mode가 막은 일이 있다. `npm run wireframes` 뒤 headless Electron에서 `file://`로 `tools/wireframes/dist/index.html?frame=harness-gui-plugin-frame`을 열어 `capturePage`로 찍는다(module script가 막히면 `webPreferences.webSecurity: false`). 찍는 script는 worktree 밖 임시 폴더에 두고 commit하지 않는다. 찍은 그림의 path를 보고에 적는다.

## 끝남

- `npm run check`가 통과한다. `node packages/shell/renderer/build.ts`가 된다.
- 위험 test: "대화 화면이 plugin에 주는 session 값은 틀 slot 넷의 받는 값 schema를 지난다(lophn·harness, Home·project·app, 이 컴퓨터·다른 기계)". 넘어진 plugin 항목이 빠지고 나머지가 서는 것은 `plugins/registry_test.ts`가 resolve 층에서 이미 본다. React 층 test는 DOM 도구가 없어 쓰지 않고 gallery로 본다.
- 남지 않음: 해당 없음(지운 이름이 없다).
- (화면) `npm run wireframes`가 되고 `harness-gui-plugin-frame`이 renderer의 `AgentView`로 그려진다. plugin 등록이 없는 지금 page들(`harness-gui-dock`, `new-agent-status-full` 같은)은 모양이 그대로다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check, 찍은 screenshot의 path
- 등록할 것: i18n catalog `packages/design/i18n/catalog/conversation.ts`(새 문구가 생기면), `project-docs/architecture/agent-chat.md` "화면이 그리는 것"과 `harness-gui.md` "화면"에 틀 넷이 slot이라는 한 줄(lead가 계획 끝에 고친다)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: `plugins/builtins.ts`에 `...FRAME_BUILTIN_REGISTRATIONS` 한 줄, `terminal/terminal-gui.tsx`의 `TerminalGui` host에 `workspace` 한 칸(`plugin-harness-registry-screens` 소유. 들기 전까지 harness GUI의 `workspace`는 null)
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다(`usePlaceItems`와 `slot-session.ts`는 이 task가 내놓는 것이라 요청이 아니다)
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
