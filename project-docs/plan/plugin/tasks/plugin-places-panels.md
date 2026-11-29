# plugin-places-panels

shell 화면의 등록 셋(오른쪽 sidebar panel 목록, 탭 kind, 창 command)을 slot registry로 옮기고 기계가 가진 plugin이 그 옆에 더하게 한다: plugin panel(component body), plugin 탭 kind(`plugin.<plugin>.<id>`), plugin command(`plugin.<plugin>.<id>`, 단축키, "어디에 보이나" `where`). 내장 panel 일곱, 탭 kind 열여덟, 앱 sidebar panel과 앱 key는 그대로 서고 plugin은 가리지 못한다.

- 단위: plugin-places (wave 3)
- 선행: plugin-registry, plugin-body
- 소유(이 task만 고친다):
  - `packages/shell/renderer/workspace/kinds/registry.ts`
  - `packages/shell/renderer/workspace/kinds/kind.ts`
  - `packages/shell/renderer/workspace/kinds/plugin-kind.tsx`
  - `packages/shell/renderer/workspace/sidebar/sidebar-panels.tsx`
  - `packages/shell/renderer/workspace/sidebar/plugin-panel.tsx`
  - `packages/shell/renderer/workspace/workspace-window.tsx`
  - `packages/shell/renderer/commands/`
  - `packages/shell/renderer/workspace/add-tab-menu.tsx`
  - `packages/protocol/shell/keybindings.ts`
  - `packages/shell/main/workspace/kinds/`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `sidebar_panel`·`tab_kind`·`command` 기여, slot `shell.sidebar_panel`(list)·`shell.tab_kind`(keyed)·`shell.command`(keyed), "더하는 자리"의 규칙(plugin key는 `plugin.<plugin>.` 아래, priority를 내장 위로 올리지 않는다), 받는 값 schema
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 3("화면 자리", "command", "session 줄의 menu 항목"의 `where`), 모양 4("slot registry 하나", "어디까지 여나"의 "더한다"·"보류한다"·"열지 않는다"), 정한 것 4·25
  - architecture: `project-docs/architecture/workspace-layout.md`("탭의 주인", "저장": 저장하는 탭 kind는 `fromStored`·`toStored`, "창 틀(shell)"은 열지 않는다), `keybindings.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`
  - 본보기(코드): `packages/shell/renderer/workspace/kinds/kind.ts`(`TabKindDef`), `workspace/sidebar/sidebar-panels.tsx`(`builtinPanels`, `appPanels`, `sidebarPanelsFor`), `commands/window.ts`(`contribute`, `ContributedCommand`, Settings › Keyboard가 읽는 `contributions()`), `commands/app-keys.ts`(앱 key가 command로 오르는 길)
- 계약:
  - 쓰는 것: `packages/shell/renderer/plugins/`의 `SlotRegistry`, `<Slot>`, `pluginExport`, `usePluginSettings`(`plugin-registry`), core route `plugins/list`(`plugin-body`).
  - 내놓는 것:
    - `tabKindOf`, `tabKindLabel`, `sidebarPanelsFor`의 이름과 꼴은 그대로 두고 registry에서 읽는다(쓰는 곳 `shell/layout-source.ts`, `shell/global-floats/`, `workspace/detached/`, `shell/left-sidebar.tsx`는 고치지 않는다)
    - `ContributedCommand`에 `where: ("window" | "session_row")[]`를 더하고 `WindowCommands.contributionsAt(where)`를 낸다. session 줄 menu(`plugin-places-session-row`)는 이것으로 항목을 고르고 누른 session을 `execute(id, {session})`의 인자로 준다
    - plugin 탭 kind는 layout file에 `{kind: "plugin.<plugin>.<id>", key, args}`로 남고, 그 plugin이 꺼졌거나 없으면 "plugin이 꺼져 있다" 한 줄로 선다(탭을 지우지 않는다)

## 정한 것

- 이 task는 `plugins/list`를 읽지 않는다. plugin의 기여는 registry loader가 이 task가 낸 converter로 등록으로 옮긴다(`plugin-registry`의 "정한 것"). 등록은 `PluginRender`(plugin, 이름, hash, 기여, export)와 `title`을 싣는다.
- 표의 내장 command(`packages/protocol/shell/keybindings.ts`의 `KEYBINDINGS`)는 registry로 옮기지 않는다. 같은 표로 main이 먼저 받는 키를 정하고, flows의 `key:` 입구도 그 표에서 나온다. registry로 옮기는 것은 기여한 command 목록(`contribute`, `contributions()`)이다. 지금 오르는 것은 project command(내장)와 앱 key(앱)이고, 여기에 plugin command가 더해진다. handler 표(`commands/registry.ts`의 `CommandRegistry`)는 mount된 화면이 handler를 거는 곳이라 그대로 둔다(`keybindings.md` 지키는 것 4·17).
- 앱 sidebar panel은 지금처럼 `sidebarPanelsFor`가 앱 화면 읽기에서 만든다. 앱 선언의 plugin 칸으로 옮겨 같은 slot에 올리는 것은 `app-declaration`의 일이다. 보이는 순서는 지금처럼 내장 다음에 앱이고, plugin panel은 그 뒤에 더한다.
- plugin 탭 kind의 정의는 이름 꼴(`plugin.<plugin>.<id>`)로 찾는 공통 정의 하나다(`pluginTabKindOf(name)`, 이름마다 한 번 만든다). plugin ui를 싣기 전에도 layout을 읽어야 하고, 그 plugin이 꺼졌거나 없어도 탭을 지우지 않는다(계약).
- plugin 탭은 탭 줄 + menu의 "Plugins" 묶음에서 연다(planner가 받음). kind마다 하나이고(key는 kind 이름) `args`는 null이다.
- layout 판(13)을 올리지 않는다. 새 칸이 아니라 새 kind 값이고, 옛 빌드가 새 file을 읽는 경우는 지키지 않는다(AGENTS.md "호환성": 새 판으로 이어지면 된다).
- plugin panel·탭의 icon은 기여의 `icon?`이다. 계약에서 이 값은 lophn icon 묶음(`packages/shell/renderer/icons/`)의 이름이다. 없거나 모르는 이름이면 plugin 공통 icon을 쓴다.

## 할 일

1. `workspace/kinds/registry.ts`(근거: 계약 slot `shell.tab_kind` keyed·더함, 내놓는 것 "이름과 꼴 그대로", `workspace-layout.md` "저장").
   - `BUILTIN_TAB_KINDS` 18개를 `shell.tab_kind` 내장 등록 목록 `BUILTIN_TAB_KIND_REGISTRATIONS`로 내놓는다. 등록마다 `contribution: "builtin:<kind>"`, `priority: 0`, `key: kind.kind`, `render: TabKindDef`이고, `plugins/builtins.ts`의 한 줄은 넘길 줄로 더한다.
   - `kinds` Map과 `registerTabKind`를 지운다.
   - `tabKindOf(kind)`는 셋으로 가른다.
     - 문자열이 아니면 undefined다.
     - plugin 이름 꼴이면 `pluginTabKindOf(kind)`다.
     - 그 밖이면 `windowSlots.resolve("shell.tab_kind", {key: kind})`의 첫 내장 등록의 `render`다.
   - `tabKindLabel`은 plugin kind면 그 등록의 `title`(없으면 빈 글자), 아니면 지금대로다.
   - 이름 꼴은 계약 `pluginIdSchema`와 기여 id 규칙을 이은 것이다.
2. `workspace/kinds/plugin-kind.tsx`(새로)의 `pluginTabKindOf(name): TabKindDef`.
   - `labelKey`: 공통 "Plugin"이다.
   - `icon`은 plugin 공통 icon이고, `iconOf`는 그 기여의 `icon`이 lophn icon 이름이면 그 icon이다.
   - `titleOf`: 그 등록의 `title`이고, 없으면 `tab.title`이다.
   - `fromStored`: `args`가 JSON object나 null일 때만 `{key, kind, title: "", fields: {args}}`이고, 아니면 null이다.
   - `toStored`: `{kind, key, args}`다.
   - `render`: `useSlot("shell.tab_kind", {key: kind})`의 첫 plugin 등록을 `<SlotItem>`으로 그리고, props는 `{tab: {key, args}, workspace: {kind, id, machine}}`(`TabHost.workspace`·`machine`)이다. 서는 등록이 없거나 넘어졌으면 "plugin이 꺼져 있다" 한 줄이다. 다만 `usePluginsLoaded()`가 false인 동안은 빈 본문이다: 창을 띄운 직후 아직 싣지 않은 plugin을 꺼졌다고 보이지 않게 하려는 것이다.
   - 같은 file에 converter `tabKindConverter`를 둔다. `tab_kind` 기여 하나는 등록 하나이고, key는 `plugin.<plugin>.<id>`, `title`은 기여의 title, `render`는 `PluginRender`다(`body.component` export). `plugins/converters.ts`의 `CONVERTERS` 줄은 넘길 줄로 더한다.
3. `workspace/sidebar/sidebar-panels.tsx`(근거: 계약 `shell.sidebar_panel` list·더함, 받는 값 `{workspace, settings}`).
   - `builtinPanels()`의 일곱을 내장 등록 목록 `BUILTIN_PANEL_REGISTRATIONS`(`contribution: "builtin:<key>"`)로 내놓는다. 이름은 registry를 읽을 때 `t()`로 푼다: 정의에는 message key를 둔다.
   - `SidebarCtx`에 `workspace: {kind, id, machine}`을 더한다.
   - `sidebarPanelsFor(ctx, off, screens)`는 이름과 꼴을 그대로 둔다. 돌려주는 순서는 `[...내장 등록(resolve 순서 = 지금 순서), ...appPanels(off, screens), ...plugin 등록마다 pluginPanel(registration)]`이고, 지금처럼 `kinds`와 `available`로 거른다.
   - `workspace/sidebar/plugin-panel.tsx`(새로): `pluginPanel(registration): SidebarPanel`.
     - key는 `plugin.<plugin>.<id>`, label은 `title`, icon은 기여의 `icon`(없거나 모르면 plugin 공통 icon), kinds는 기여의 `workspaces`다.
     - render는 `<RightSidebar title panel={key}>` 안의 `<SlotItem slot="shell.sidebar_panel" registration props={{workspace: ctx.workspace}} />`다.
     - 같은 file에 `sidebarPanelConverter`를 둔다(기계가 가진 plugin의 `body.component`).
4. `commands/window.ts`(근거: 계약 `shell.command` keyed·더함, 내놓는 것 `where`·`contributionsAt`, `keybindings.md` "binding의 세 층", 지키는 것 4·6·11).
   - `ContributedCommand`에 `where?: readonly ("window" | "session_row")[]`를 더한다. 없으면 `["window"]`다.
   - `createWindowCommands`의 deps에 `slots?: SlotRegistry`를 더한다. 기본값은 `windowSlots`다(gallery `harness-gui.tsx`와 `desktop/main.tsx`는 고치지 않는다).
   - `contribute(command, owner = {kind: "builtin"})`는 `slots.register({slot: "shell.command", owner, contribution, priority: 0, key: command.id, title: command.title, render: command})`의 Disposable을 돌려준다. `contribution`은 내장이면 `builtin:<id>`, 앱이면 id다.
   - `let contributed` 목록을 지운다. 대신 `slots`를 구독해 `shell.command`의 지금 등록으로 `contributions()`를 다시 만든다.
     - 내장·앱 등록은 `render` 그대로다.
     - plugin 등록은 기여에서 `{id: key, title, other: [key.other], mac: [key.mac ?? key.other], context, where, source: "Plugin: <name>"}`를 만든다.
     - 목록이 바뀌면 지금 `contribute`가 하던 대로 key를 다시 묶고 `refresh`·`notify`를 부른다.
   - plugin 등록마다 `registry.register(id, (arg) => runPluginFunction({registration, input: arg ?? {}, inputSchema: <SLOTS["shell.command"]의 받는 값>}))`을 걸고, 등록이 빠지면 같이 푼다.
   - `contributionsAt(where)`는 `contributions()` 가운데 `where`가 든 것이다.
   - 같은 file에 `commandConverter`를 둔다. 기계가 가진 plugin의 `command` 기여를 `where`에 상관없이(`window`, `session_row` 모두) 등록 하나로 옮긴다. `run.ui` export가 handler이고 key는 `plugin.<plugin>.<id>`다.
   - 자리마다 보이는 command를 읽는 길은 `contributionsAt(where)` 하나다(React에서는 `useContributedCommands`처럼 구독하는 `useCommandsAt(where)`를 `commands/react.tsx`에 더한다). `plugin-places-session-row`는 이것으로 `session_row` command를 읽어 menu를 그리고, 자기 converter를 두지 않는다.
   - `commands/app-keys.ts`: `contribute(contributionOf(app, key), {kind: "app", app: app.app, release: app.release})`.
   - `commands/commands_test.ts`: `createWindowCommands`에 `createSlotRegistry()`를 넘긴다. 지금 test가 그대로 지나야 한다.
5. `workspace/workspace-window.tsx`.
   - `useSlot("shell.sidebar_panel")`·`useSlot("shell.tab_kind")`·`useSlot("shell.command")`로 구독한다. plugin이 바뀌면 panel 목록, 탭 줄 이름, + menu를 다시 그리기 위해서다.
   - `sidebarCtx.workspace`를 지금 `WorkspaceRef`와 기계로 채운다.
   - + menu에 넘길 plugin 탭 줄을 만든다. `shell.tab_kind`의 plugin 등록마다 `{label: title, onSelect}`이고, 누르면 `openTab({kind: key, key, title})`이다. 이미 열려 있으면 지금 `openTab`대로 그 탭을 고른다.
   - project command의 `contribute`는 그대로다(내장 owner).
6. 소유 안의 다른 셋을 고친다.
   - `packages/protocol/shell/keybindings.ts`: `DYNAMIC_ID`와 `BindingCommand` type이 `plugin.<plugin>.<id>`를 받게 한다(근거: `keybindings.md` 지키는 것 11). 사람이 plugin command의 키를 바꿔 저장할 수 있어야 하고, core의 `shell.keybindings` 검사도 같은 규칙을 쓴다. `ext`는 건드리지 않는다.
   - `packages/shell/main/workspace/kinds/plugin.ts`(새로): layout `z.strictObject({kind: <plugin 이름 꼴>, key: tabKey, args: JSON object | null})`, `restore`는 탭 그대로다. `kinds/registry.ts`의 `tabKindOf`가 이름 꼴이면 이것을 돌려준다. 이것이 없으면 main이 그 탭을 등록되지 않은 kind로 건너뛰어 layout에서 지운다(`workspace-layout.ts`의 `skipUnregisteredTabs`). 근거: `workspace-layout.md` "저장".
   - `packages/shell/renderer/workspace/add-tab-menu.tsx`: prop `pluginTabs?: readonly {label, icon, onSelect}[]`를 더하고, 있으면 "Plugins" 묶음 줄을 그린다. 근거: 위 "정한 것".
7. 문구 key를 `packages/design/i18n/catalog/`에 더한다. kind 이름 "Plugin", "plugin이 꺼져 있다" 한 줄, + menu "Plugins", command source "Plugin: {name}"이다.
8. 위험 test `packages/shell/main/workspace/kinds/plugin_test.ts`(대상 옆)를 쓴다. main의 `parseWorkspaceLayoutFile`이 plugin 탭을 건너뛰지 않고 읽는지, `layoutTabSchema`가 그 탭을 받는지 본다. layout file에서 탭을 지우는 곳은 main이다. renderer의 `fromStored`·`toStored`는 `args`를 그대로 옮기는 두 줄이고 `.tsx`라 `node --test`가 읽지 못해 test하지 않는다.
9. `project-docs/flows/`.
   - `areas/shell-workspace.yaml`의 `# ---- 새 탭 열기 ----` 묶음에 flow `plugin-tab-open`을 더한다.
     - `entries: [ui:plugin-tab-open]`, `actor: person`, `when: "탭 줄 끝 + menu의 Plugins 줄"`
     - outcomes: `tab-opened`(`disk:<data>/shell/workspaces/<workspace>.json`), `plugin-off`(등록이 없어 한 줄이 선다)
   - `areas/keys.yaml`의 `key-press` steps에 한 줄을 더한다: "기여한 command(project command, 앱 key, plugin command)는 slot `shell.command`의 등록에서 오고, plugin command는 인자를 검사한 뒤 plugin export를 부른다. 던지면 그 등록을 빼고 실패를 올린다". outcome `plugin-failed`(`disk:<data root>/logs/plugins/<id>.failures.jsonl`)도 더한다.
   - `key-record` steps의 동적 id 꼴에 `plugin.<plugin>.<id>`를 더한다.
   - `tests/shell.yaml`에 test file을 `plugin-tab-open:tab-opened`로 올린다.

## 끝남

- `npm run check`가 통과한다. `node packages/shell/renderer/build.ts`가 된다.
- (화면) `npm run wireframes`가 된다. Screens › Shell·Project workspace·Settings › Keyboard의 page는 옮기기 전과 같게 그려진다: 옮기기 전후 headless screenshot을 견준다. 정한 것 "보이는 것이 바뀌지 않는다"를 확인하는 일이다.
- 위험 test: "plugin 탭은 그 plugin이 꺼졌거나 없어도 main이 layout file을 읽을 때 빠지지 않는다"
- 남지 않음: `grep -rn "registerTabKind\|new Map<string, TabKindDef>\|builtinPanels(" packages/shell/renderer`와 `grep -rn "let contributed" packages/shell/renderer/commands`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것
  - 넘길 줄로 더한 목록 줄을 적는다. `plugins/builtins.ts`에는 `BUILTIN_TAB_KIND_REGISTRATIONS`와 `BUILTIN_PANEL_REGISTRATIONS`, `plugins/converters.ts`에는 `tabKindConverter`, `sidebarPanelConverter`, `commandConverter`다.
  - plugin 공통 icon(`packages/shell/renderer/icons/`)을 더한다.
  - 더한 i18n key 목록을 적는다.
- 안 쓰게 된 export
- 정한 것
- 넘길 줄: `plugins/builtins.ts`·`plugins/converters.ts`의 목록 줄
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 없으면 "없음"
