# plugin-conversation-rows

대화 화면의 줄을 slot으로 다시 조립한다: 메시지 줄(`conversation.message`, actor로 고르는 chain), 메시지 본문(`conversation.message_body`, wrap), tool 줄(`conversation.tool_row`, tool 이름으로 고르는 keyed, 내장은 `*`), surface 줄(`conversation.surface_row`, 줄 종류로 고르는 keyed, 내장은 `*`). 지금 줄들이 내장 등록으로 서고, 기계가 가진 plugin의 component가 더 앞선 등록으로 그 줄을 바꾸며 안에서 `next`(내장 줄)를 그릴 수 있고, 넘어지면 내장 줄로 돌아간다. 계약에 비워 둔 `conversation.surface_row`의 key와 `item` schema를 a2ui가 main에 낸 줄 종류로 같은 판(1.0.0) 안에서 채운다. lophn agent 대화와 harness GUI가 같은 `AgentThread`라 slot 하나가 둘 다에 선다. 폰은 범위 밖이다.

- 단위: plugin-conversation (wave 4)
- 선행: plugin-registry, plugin-conversation-frame. 줄 slot의 `session`은 `plugin-conversation-frame`이 만드는 `useSlotSession()`(`conversation/slot-session.ts`)이다. 계획 `a2ui`는 main에 닫혔다(`b078331c0`). plan branch가 그 위에 rebase된 뒤 연다.
- 소유(이 task만 고친다):
  - `packages/shell/renderer/conversation/message-list/`
  - `packages/shell/renderer/conversation/activity/`
  - `packages/shell/renderer/conversation/thread/`
  - `packages/shell/renderer/conversation/agent-thread.tsx`
  - `packages/shell/renderer/conversation/thread-layout.ts`
  - `packages/shell/renderer/conversation/thread-layout_test.ts`
  - `packages/shell/renderer/conversation/agent-tab-source.ts`(줄 type의 `item` 칸만)
  - `packages/shell/renderer/plugins/registry.ts`(chain이 고르는 칸만)
  - `packages/shell/renderer/plugins/registry_test.ts`
  - `packages/protocol/plugins/slots.ts`(`conversation.surface_row`의 `item`과 key 목록만)
  - `tools/wireframes/pages/screens/agent-tab/plugin-rows-scene.tsx`(새 file)
  - `tools/wireframes/pages/screens/agent.tsx`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `slots.ts`(`SLOTS`의 대화 줄 넷: 꼴, 바꿈, 주인 기계, 받는 값 `{item, session, next | children, settings}`), `declaration.ts`(`component` 기여의 `slot`·`key`·`when.role`·`priority`), `plan/plugin/tasks/plugin-contract.md`의 slot 표("`conversation.surface_row`의 key와 `item`의 schema는 `a2ui`가 land된 뒤 `plugin-conversation-rows`가 이 판 안에서 채운다")
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 4("slot", "component는 정해진 것만 받는다", "넘어지면 내장으로 돌아간다", "폰에는 가지 않는다"), 모양 5 끝(plugin harness의 줄도 같은 slot), "실제 쓰임 조사"의 "내장 화면 바꾸기"(대화 줄 꾸미기), 정한 것 3·5·18·25, "다른 roadmap과 맞닿는 곳" 3·5
  - architecture(main): `project-docs/architecture/agent-chat.md`("화면이 그리는 것": 한 줄의 단위는 ACP 항목, tool 묶기, 가상화), `acp.md`, `harness-gui.md`("화면"), `ui-surface.md`("화면", 열린 것의 `app_card`)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`, `acp`, `ui-surface`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`
  - 본보기(코드): `conversation/agent-thread.tsx`(`itemsOf`가 줄 종류마다 그림을 고른다, `turnOf`, `userMessage`, `receivedMessage`, `nestedItems`), `thread-layout.ts`(`entryOf`, `messageEntry`, `callViewOf`, `layoutEntries`의 묶음), `activity/tool-groups.ts`, `activity/tool-line.tsx`, `message-list/message-body.tsx`(part마다 그림), `message-list/surface-row.tsx`(`SurfaceRowsProvider`를 쓰는 꼴), `message-list/harness-widget.tsx`, `plugins/slot.tsx`(`<Slot>`의 `fallback`, `Chain`의 `next`, wrap), `plugins/registry.ts`(`resolve`의 chain)
- 계약:
  - 쓰는 것: `packages/shell/renderer/plugins/`의 `<Slot>`, `useSlotRegistry`, `CONVERTERS.component`(gallery), `createSlotRegistry`·`SlotRegistryProvider`(gallery), `checkProps`(`plugins/call.ts`), `useSlotSession()`(`plugin-conversation-frame`), `packages/protocol/acp/items.ts`의 `AcpMessageItem`·`AcpToolItem`·`acpSurfaceSchema`·`acpWidgetSchema`.
  - 내놓는 것:
    - `protocol/plugins/slots.ts`: `SURFACE_ROW_KINDS = ["ui_surface", "harness_widget"]`, `surfaceRowItemSchema`(아래 "정한 것"), `conversation.surface_row`의 `item`.
    - 내장 등록 넷(`message-list/row-slot.tsx`의 `ROW_BUILTIN_REGISTRATIONS`): `builtin:message`(chain, `when` 없음), `builtin:message-body`(wrap), `builtin:tool-row`(key `*`), `builtin:surface-row`(key `*`). 모두 priority 0이다.
    - `agent-view.tsx`와 `agent-view.module.css`는 `plugin-conversation-frame`의 것이라 고치지 않는다(`agent-thread.tsx`가 그 css module을 읽기만 한다).

## 정한 것

- surface 줄의 key는 `ui_surface`(agent·harness가 올린 A2UI 화면)와 `harness_widget`(agy의 `<agent-embed>` widget) 둘이다. `item`은 `{kind: "ui_surface", message, surface: AcpSurface}` 또는 `{kind: "harness_widget", message, widget: AcpWidget}`이고 `message`는 그 surface가 든 message id다(strict, `kind`로 가르는 union). 이유: main의 message 본문이 따로 그리는 화면 줄이 이 둘이고 ACP의 schema(`acpSurfaceSchema`, `acpWidgetSchema`)를 그대로 쓴다. `app_card`는 열지 않는다: 계획 `app-declaration`이 surface로 옮기며 없앨 줄이라(`ui-surface.md` 열린 것) 지금 key로 열면 그 계획이 계약 판을 올려 지워야 한다. 계약 brief가 "이 판 안에서 채운다"고 비워 둔 자리라 계약 바꾸기 요청이 아니다.
- chain은 `when.role`을 `item.actor`에 맞춘다. 지금 `plugins/registry.ts`는 `props.item.role`을 읽는데 `AcpMessageItem`에는 `role`이 없어 role을 거르는 plugin 등록이 어느 메시지에도 서지 않는다(bug). `actor`가 `received`인 메시지(다른 쪽이 보낸 것)는 role을 거르지 않는 등록에만 선다: 계약의 `when.role`은 `user | agent`뿐이다. `slots.ts`의 `when` 주석에 이것을 적는다.
- 줄의 단위는 ACP 항목 하나다(`agent-chat.md`). plugin에 주는 `item`은 화면용으로 줄인 줄(`ThreadMessage`, `ToolCallView`)이 아니라 ACP 항목 그대로다. 그래서 `thread-layout.ts`가 줄을 만들 때 원래 항목을 줄에 싣는다(`ThreadMessage.item`, `ToolCallView.item`, tool에서 온 줄 `subagent`·`edit`·`call`·`release-consent`·`questions`의 `item`). 같은 항목 객체라 layout cache를 그대로 쓴다.
- tool 줄은 agent가 부른 tool(`by: "agent"`)이고 key는 `item.tool`(정본 이름)이다. 사람이 친 `!` 명령 줄(`shell`, `by: "user"`)과 아직 항목이 없는 도는 명령(`pendingShell`)은 사람 쪽 줄이라 slot에 서지 않는다.
- 이어진 일반 tool call 묶음(`tools` 줄, `ToolLine` 하나)은 항목 여럿이라 slot 하나에 서지 못한다. 그 call의 tool 이름에 plugin 등록이 앞서면(`resolve("conversation.tool_row", {key: tool})`의 첫 등록이 내장이 아니면) 그 call은 묶음에서 빠져 혼자 slot 줄이 되고, 앞뒤의 call은 지금처럼 묶인다. plugin이 `*`로 등록하면 모든 call이 혼자 선다. 그 plugin 등록이 넘어지면 registry가 빼므로 다음 그림에서 그 call은 다시 묶음에 든다. 묶음 줄 자체는 내장 그림이다. 이유: `agent-chat.md`의 묶기 규칙을 그대로 두고 plugin이 이름으로 고른 tool만 바꾼다.
- 내장 줄의 그림은 지금 `itemsOf`·`MessageBody`가 만드는 그대로이고 slot에는 `RowSlot`으로 건넨다: `RowSlot`은 그 줄의 내장 그림을 context(`BuiltinRow`)에 두고 `<Slot>`을 그리며, 내장 등록의 component는 가장 가까운 `BuiltinRow`의 그림을 낸다. plugin이 `next`를 그리면 같은 context 아래라 그 줄의 내장 그림이 선다. 이유: 내장 줄은 `AgentThreadProps`의 handler와 묶음 상태(rewind, fork, 받은 메시지의 부탁 줄)를 많이 받는데 plugin이 받는 값은 strict schema라 `<Slot>` props로 같이 줄 수 없다. 줄마다 context 하나라 줄 안의 줄(메시지 안 본문, 본문 안 surface 줄)도 자기 그림을 읽는다. `<Slot>`의 `fallback`에도 내장 그림을 줘서 내장 등록이 아직 없는 registry(목록 줄이 들기 전)에서도 대화가 비지 않는다.
- `useSlotSession()`이 null이면(아직 만들지 않은 새 session, provider가 없는 gallery 조각) `RowSlot`은 slot 없이 내장 그림만 그린다. 흘러나오는 글(`LiveMessage`)과 아직 확정되지 않은 보낸 말(`outgoing`)은 ACP 항목이 아니라 slot에 서지 않는다.
- 메시지 줄은 사람의 말(bubble 전체), agent의 말(`AgentTurn` 묶음 안의 `Said` 하나. 묶음의 이름 줄과 복사·Fork 단추는 그대로다), 받은 메시지(chip이 붙은 줄 전체)다. 본문 wrap은 셋 모두의 본문(agent·받은 메시지는 `MessageBody`, 사람은 `UserBody`)을 감싼다. 숨긴 구간(`hidden`) 안의 줄과 subagent 자식 대화도 같은 길이다.
- React key는 지금 줄의 key(`entry.id`)를 `RowSlot`에 그대로 단다. 가상화(`ThreadScroll`)가 key로 줄을 잰다.

## 할 일

1. 열기 전에 본다. plan branch가 main(`a2ui` 닫힘)에 rebase됐는지(`message-list/surface-row.tsx`, `message-list/harness-widget.tsx`, `BodyPart`의 `ui_surface`·`harness_widget`), `plugin-conversation-frame`이 merge됐는지(`conversation/slot-session.ts`의 `useSlotSession`), `protocol/plugins/slots.ts`의 `conversation.surface_row.props.item`이 `z.unknown()`인지 본다. 계약이 말한 것이 없으면 고치지 말고 멈춰 "계약 바꾸기 요청"에 적는다. 근거: 계획 README 순서, `plugin-contract.md` slot 표.
2. 계약을 채운다. `packages/protocol/plugins/slots.ts`: `SURFACE_ROW_KINDS`와 `surfaceRowItemSchema`(위 "정한 것". `acpSurfaceSchema`·`acpWidgetSchema`를 `../acp/items.ts`에서 쓴다)를 더하고 `conversation.surface_row`의 `item: z.unknown()`과 그 주석을 바꾼다. `SlotRegistration.when` 주석에 "`role`은 메시지의 `actor`와 맞춘다. `received`는 role을 거르는 등록에 서지 않는다"를 쓴다. `PLUGIN_CONTRACT_VERSION`은 1.0.0 그대로다. 근거: 계약 brief(이 판 안에서 채운다), `ui-surface.md`.
3. chain을 고친다. `plugins/registry.ts`의 `resolve` chain 갈래가 `props.item.actor`를 읽게 하고, `plugins/registry_test.ts`의 chain case가 `{item: {actor: "agent"}}`·`{item: {actor: "user"}}`로 보게 고친다(지금 case가 `role`로 맞춰 bug를 지나쳤다). 근거: 위 "정한 것", `write-test` skill(고친 bug는 test가 본다).
4. 줄에 ACP 항목을 싣는다. `agent-tab-source.ts`의 `ThreadMessage`에 `item: AcpMessageItem`, `ThreadSubagent`·`ThreadEdit`·`ThreadCall`·`ThreadReleaseConsent`·`ThreadQuestions`에 `item: AcpToolItem`을, `activity/model.ts`의 `ToolCallView`에 `item: AcpToolItem`을 더하고 `thread-layout.ts`의 `messageEntry`·`entryOf`·`callViewOf`가 채운다. 폰(`packages/mobile`)은 이 type을 읽기만 하고 칸을 지우지 않으므로 고치지 않는다. 근거: `agent-chat.md`(줄의 단위는 ACP 항목), 위 "정한 것".
5. `message-list/row-props.ts`(새 file, 순수, JSX와 `.tsx`를 import하지 않는다): `messageRowProps(item, session)`, `toolRowProps(item, session)`, `surfaceRowItem(message, part)`(`BodyPart`의 `ui_surface`·`harness_widget` → `item`). 화면과 test가 같은 함수로 props를 만든다.
6. `message-list/row-slot.tsx`(새 file):
   - `BuiltinRow` context, `RowSlot({name, slotKey?, props, builtin})`. `props.session`이 null이면 `builtin`만 그린다. wrap slot이면 `<Slot name props fallback={builtin}>{builtin}</Slot>`, 그 밖이면 `BuiltinRow`에 `builtin`을 두고 `<Slot name props slotKey fallback={builtin} />`이다.
   - `ROW_BUILTIN_REGISTRATIONS`: chain·keyed 내장의 render는 `BuiltinRow`의 그림을 내는 component, wrap 내장의 render는 `children`을 그대로 내는 component다.
   - `plugins/builtins.ts`의 `builtinRegistrations()`에 `...ROW_BUILTIN_REGISTRATIONS` 한 줄을 더한다(넘길 줄).
   - 근거: `plugin-registry` 정한 것(내장 등록은 `builtins.ts` 목록 하나에서 오른다), `plugins/slot.tsx`(`fallback`, `Chain`의 `next`), 위 "정한 것".
7. 줄을 slot에 세운다. `agent-thread.tsx`:
   - `useSlotSession()`과 `useSlotRegistry()`를 읽고 registry를 `useSyncExternalStore(registry.subscribe, registry.version)`로 구독해 `settled` memo의 deps에 version과 session을 넣는다(plugin을 다시 싣거나 등록이 넘어지면 줄을 다시 고른다).
   - `itemsOf`의 `message` 갈래: 사람·agent·받은 메시지의 지금 그림을 `RowSlot name="conversation.message"`(`messageRowProps(entry.item, session)`)의 `builtin`으로 주고, 그 안의 본문(`MessageBody`·`UserBody`)을 `RowSlot name="conversation.message_body"`로 감싼다.
   - `tools` 갈래: 위 "정한 것"대로 plugin 등록이 앞서는 call만 묶음에서 떼어 `RowSlot name="conversation.tool_row" slotKey={call.tool}`(`builtin`은 그 call 하나의 `ToolLine`)로 세우고 나머지는 지금처럼 `ToolLine`으로 묶는다.
   - `subagent`·`edit`·`call`·`release-consent`·`questions` 갈래: 지금 그림을 `RowSlot name="conversation.tool_row" slotKey={entry.item.tool}`의 `builtin`으로 준다.
   - `shell`, `turn-end`, `provider-error`, `permission-denied`, `info`, `command-output`, `approval-result`, `hidden`의 틀은 slot 밖 그대로다. `nestedItems`도 같은 `itemsOf`라 숨긴 구간 안 줄이 같은 길을 탄다.
   - 근거: roadmap 모양 4 "바꾼다"(메시지 줄, tool 줄), `agent-chat.md` "화면이 그리는 것".
8. surface 줄. `message-list/message-body.tsx`의 `ui_surface`·`harness_widget` 갈래: 지금 그림(`SurfaceRow`, `HarnessWidgetRow`)을 `RowSlot name="conversation.surface_row" slotKey={part.kind}`(`item`은 `surfaceRowItem(message, part)`, `session`은 `useSlotSession()`)의 `builtin`으로 준다. `app_card`, 글, 그림, reasoning은 그대로다. 근거: roadmap "다른 roadmap과 맞닿는 곳" 3(surface와 widget 줄도 key로 고르는 slot의 한 key), 위 "정한 것".
9. 위험 test `message-list/row-props_test.ts` 하나: "lophn이 대화 줄 slot에 넘기는 값(메시지·tool·surface 줄)은 그 slot의 받는 값 schema를 지난다". `createFakeAgentTabSource`의 장면(`report`, `sender-chips`(받은 메시지), `harness`, `surface`, `rewind`(숨긴 구간))의 `acp(SESSION_MAIN)` 상태를 `layoutOf`로 늘어놓고, 숨긴 구간 안까지 모든 메시지·tool 줄과 surface part에 `row-props.ts`로 props를 만들어 `next`(함수)·`children`·`settings: {}`를 얹고 `checkProps`가 null인지 표로 본다. `session`은 `slotSessionOf`(lophn과 harness 하나씩)다. 근거: roadmap 모양 7(경계의 값을 두 방향 다 검사한다), `write-test` skill(틀리면 모든 plugin 줄이 말없이 `props_invalid`로 빠진다. 화면용 줄을 넘기는 실수가 가까이 있다).
10. gallery. 새 file `tools/wireframes/pages/screens/agent-tab/plugin-rows-scene.tsx`에 `AgentView`를 fake source 장면으로 그리는 장면을 만든다(`conversation.tsx`의 `Conversation`이 하는 준비를 따른다). `SlotRegistryProvider`에 `createSlotRegistry({report: noop, builtins: builtinRegistrations})`를 주고 `replacePlugin("review", …)`로 component 등록을 `CONVERTERS.component`로 올린다(`exportOf`가 이 file 안의 React component를 낸다). component는 셋이다:
    - tool 줄: 그 장면의 tool 하나(예: `file.read`)를 key로, 머리 한 줄("Reviewed by plugin")을 단 테두리 안에 `next`를 그린다
    - 본문 wrap: agent 메시지(`when.role: ["agent"]`)의 본문 위에 작은 꼬리표 한 줄을 달고 `children`을 그린다
    - surface 줄: key `ui_surface`로 머리 한 줄을 단 틀 안에 `next`를 그린다
    `tools/wireframes/pages/screens/agent.tsx`의 `agentArea.pages`에 page 둘을 더한다: `new-agent-plugin-rows`(장면 `report`: tool 줄과 본문 wrap), `new-agent-plugin-surface-row`(장면 `surface`). 설명에 plugin이 내장 줄을 안에 그린다는 것과 넘어지면 내장 줄로 돌아간다는 것을 쓴다. 던지는 plugin page는 만들지 않는다: React가 잡은 오류를 console error로 찍어 `wireframes smoke`(check:full)가 실패한다. 근거: `ui-design` skill, `brief-template.md`의 화면 task 규칙.
11. flows(`flows` skill). 새 route·명령·IPC·entry는 없다.
    - `project-docs/flows/areas/shell-desktop.yaml`의 `plugin-ui-load` steps에 "대화 줄은 slot이다: 메시지 줄(actor로 고르는 chain), 본문(wrap), tool 줄(tool 이름, 내장 `*`), surface 줄(`ui_surface`·`harness_widget`, 내장 `*`). plugin 등록이 앞서는 tool call은 묶음에서 빠져 혼자 줄이 되고 넘어지면 묶음으로 돌아간다. session이 없으면 내장 줄만 선다" 한 줄을 더하고, outcome `loaded`의 observe에 `screen:new-agent-plugin-rows`·`screen:new-agent-plugin-surface-row`를 더한다.
    - `project-docs/flows/tests/shell.yaml`에 `row-props_test.ts`와 단정하는 outcome을 올린다.
    - `node tools/flows.ts check --file <고친 file>`로 본다.
12. `node packages/shell/renderer/build.ts`, `npm run wireframes`, 바꾼 곳의 test(`ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron --test packages/shell/renderer/conversation/message-list/row-props_test.ts packages/shell/renderer/plugins/registry_test.ts packages/shell/renderer/conversation/thread-layout_test.ts`), 끝에 `npm run check`를 돌린다.
13. screenshot. gallery http server(`python3 -m http.server`)는 auto mode가 막은 일이 있다. `npm run wireframes` 뒤 headless Electron에서 `file://`로 `tools/wireframes/dist/index.html?frame=<page id>`를 열어 `capturePage`로 두 page를 찍는다(module script가 막히면 `webPreferences.webSecurity: false`). 찍는 script는 worktree 밖 임시 폴더에 두고 commit하지 않는다. 찍은 그림의 path를 보고에 적는다.

## 끝남

- `npm run check`가 통과한다. `node packages/shell/renderer/build.ts`가 된다.
- 위험 test:
  - "lophn이 대화 줄 slot에 넘기는 값(메시지·tool·surface 줄)은 그 slot의 받는 값 schema를 지난다(lophn·harness 장면, 받은 메시지, 숨긴 구간 안)"
  - `plugins/registry_test.ts`의 chain case가 `actor`로 고른다(고친 bug).
  - 넘어진 plugin 줄이 빠지고 다음 등록(끝은 내장)이 서는 것은 `registry_test.ts`가 resolve 층에서 이미 본다. React 층 test는 DOM 도구가 없어 쓰지 않고 gallery로 본다.
- 남지 않음: `grep -rn "item?.role\|item: { role" packages/shell/renderer/plugins`가 0줄이다.
- (화면) `npm run wireframes`가 되고 `new-agent-plugin-rows`·`new-agent-plugin-surface-row`가 renderer의 `AgentView`로 그려진다. plugin 등록이 없는 지금 대화 page들(`new-agent-conversation`, `harness-gui-terminal-tab`, `harness-gui-long-thread` 같은)은 모양이 그대로다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check, 찍은 screenshot의 path
- 등록할 것: i18n catalog `packages/design/i18n/catalog/conversation.ts`(새 문구가 생기면), `project-docs/architecture/agent-chat.md` "화면이 그리는 것"과 `harness-gui.md` "화면"에 대화 줄이 slot이라는 한 줄(lead가 계획 끝에 고친다)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: `plugins/builtins.ts`에 `...ROW_BUILTIN_REGISTRATIONS` 한 줄
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다(`surface_row`의 `item`과 key는 계약이 이 task에 맡긴 자리라 요청이 아니다)
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
