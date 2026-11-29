# plugin-contract

plugin 계약을 `packages/protocol/plugins/`에 고정한다: 두 주인(기계가 가진 plugin 폴더, 뒤에 앱 선언 안의 plugin 칸)이 같이 쓰는 선언의 꼴, slot registry의 등록 꼴과 slot의 꼴 다섯, slot마다 받는 값, 값만 내는 자리, hook 지점, backend process 메시지, 실패 한 줄의 꼴, route와 CLI 이름. 구현은 하지 않는다. 어느 계획에도 기대지 않는다.

- 단위: plugin (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/protocol/plugins/`
- 읽을 것:
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 "모양" 1~10, "정한 것" 1~28(특히 11 component는 기계가 가진 plugin만, 25 shell 자체는 닫고 내장 상자는 고치지 않는다, 26 session 줄, 27 설정 값), "실제 쓰임 조사", "다른 roadmap과 맞닿는 곳" 1~7
  - 계획: `project-docs/plan/plugin/README.md`, `project-docs/plan/a2ui/README.md`(값만 내는 자리는 그 renderer와 catalog를 쓴다), `project-docs/plan/app-declaration/README.md`(앱 선언의 plugin 칸이 이 꼴을 싣는다), `project-docs/plan/lophn-events/README.md`(구독하는 event 이름)
  - architecture: `project-docs/architecture/extension.md`(hash 신뢰의 길), `event.md`(뒤 알림의 약속, hook 비목표), `approval.md`("앱 skill 배포와 앱·MCP·로컬 tool 신뢰", "사람의 허락이 드는 설정"), `observability.md`(trace id, 오류 봉투), `harness-gui.md`("경계와 계약"의 adapter 계약), `terminal-agent.md`("hook 신호", harness 표), `agent-chat.md`(ACP 항목), `workspace-layout.md`(창 틀은 열지 않는다), `layers.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `protocol`, `shell`, `acp`, `extension-api`·`shell-extension`(걷어낸 System Extension의 낡은 칸), `coding-agent-cli-interface`; `project-docs/module-catalog.yaml`의 `packages/protocol`
  - 본보기(코드): route 정의 `packages/protocol/apps/app-log.ts`(`defineRead`·`defineMemory`, log 줄 꼴), 신뢰 목록 `packages/protocol/approvals/permission-rules.ts`(`localToolTrustEntrySchema`), 설정 선언 `packages/protocol/config/declaration.ts`(`SettingFolderDeclaration`), ACP 항목 `packages/protocol/acp/items.ts`(`acpMessageItemSchema`, `acpToolItemSchema`), harness 표 `packages/protocol/coding-agent/harness-adapter.ts`(`HarnessAdapter`), tray 값 `packages/protocol/apps/tray.ts`, 앱 key `packages/protocol/apps/declaration/types.ts`(`AppKeyDeclaration`)
  - 모양 참고(code는 옮기지 않는다): `../harness-lab/_report/desktop-extensibility/dsh.md`(slot registry, 꼴, priority, error boundary와 fallback), `paseo.md`(plugin 몸, provider 등록)
- 계약:
  - 쓰는 것: `packages/protocol/base/route.ts`(`defineRead`, `defineMemory`), `packages/protocol/base/values.ts`(`atSchema`), `packages/protocol/acp/items.ts`(`acpMessageItemSchema`, `acpToolItemSchema`), `packages/protocol/coding-agent/harness-adapter.ts`(`HarnessAdapter`의 칸 이름), `packages/protocol/apps/declaration/types.ts`(`TraySize`), `packages/protocol/lophn-agent/agent-values.ts`(`AgentRuntime`)
  - 내놓는 것: 아래 모양 전부. 다른 task는 이 file들만 import하고, 바꿔야 하면 고치지 않고 보고의 "계약 바꾸기 요청"에 적는다.

### file

| file | 담는 것 |
|---|---|
| `declaration.ts` | `PLUGIN_CONTRACT_VERSION`, `pluginIdSchema`, 기여 schema(종류마다), `pluginDeclarationSchema`(기계), `appPluginSectionSchema`(앱), `checkDeclaration(decl, owner)`, `contractCompatible(declared, current)` |
| `slots.ts` | `SLOT_FORMS`, `SLOTS` 표(slot 이름 → 꼴, 열린 주인, 받는 값 schema), `SlotSession`, 등록 꼴의 type |
| `values.ts` | 값 자리(`VALUE_PLACES`), 자리마다 허락하는 부품 이름, 값의 target, 크기 상한, action 입력 |
| `hooks.ts` | hook 지점 셋, 지점마다 입력·출력 schema, 기한과 실패 정책의 기본값, hook이 고칠 수 없는 env 이름 |
| `backend.ts` | core ↔ backend process 메시지(양쪽), backend 입구 module의 꼴 |
| `failures.ts` | 실패 한 줄(`pluginFailureSchema`), 실패 code → 갈래 표, log 한 줄(`pluginLogLineSchema`) |
| `settings.ts` | 설정 key 셋의 값 schema(`plugins.trust`, `plugins.off`, `plugins.settings`). 선언(`declareSetting`)은 core가 한다 |
| `routes.ts` | route 정의와 `PLUGIN_ROUTES` |
| `mod.ts` | 다시 내보내기와 `ROUTES` |

### 선언

기계가 가진 plugin은 폴더 하나다: `<data root>/plugins/<id>/plugin.json`(선언), 선택 `ui` 입구, 선택 `backend` 입구, 그 밖 file. 앱이 가진 plugin은 앱 선언 안의 칸(`appPluginSectionSchema`)이고 `app-declaration`이 싣는다.

```ts
PLUGIN_CONTRACT_VERSION = "1.0.0"
type PluginId = string            // /^[a-z][a-z0-9-]{0,63}$/. 폴더 이름과 같다(설정 항목 id 규칙 SETTING_ENTRY_ID 안이다)
type ContributionId = string      // /^[a-z][a-z0-9-]{0,63}$/. 한 주인 안에서 하나
type ExportName = string          // /^[A-Za-z_$][A-Za-z0-9_$]*$/. ui 입구 module의 named export

type PluginDeclaration = {        // plugin.json
  id: PluginId
  name: string                    // 1..80
  description?: string            // ..400
  contract: string                // semver. 이 plugin이 쓴 계약 판
  ui?: string                     // 폴더 안 상대 경로(.ts .tsx .js .mjs). shell 창에서 도는 ESM 입구
  backend?: string                // 폴더 안 상대 경로(.ts .js .mjs). core가 띄우는 자식 process 입구
  contributes: Contribution[]     // 1..200
}
type AppPluginSection = {         // 앱 선언 안. id와 판은 앱과 선언 판이 대신한다. ui·backend 칸이 없다
  contributes: AppContribution[]
}

type Body = { component: ExportName } | { app_screen: { args?: JsonObject } }
```

기여의 종류(`kind`로 가른다)와 칸:

| kind | 칸 | 기계 | 앱 |
|---|---|---|---|
| `sidebar_panel` | `id, title, icon?, workspaces: ("project"\|"home"\|"app")[], body: Body` | `body.component` | `body.app_screen` |
| `tab_kind` | `id, title, icon?, body: {component}`. 탭 kind 이름은 `plugin.<plugin>.<id>` | O | X |
| `command` | `id, title, key?: {other, mac?}, context?, where: ("window"\|"session_row")[]`(기본 `["window"]`)`, run`. command id는 `plugin.<plugin>.<id>`, 앱은 `app.<app>.<id>`(지금 `appKeyCommand`) | `run: {ui: ExportName}` | `run: {app_page: true}`(지금 `keys`처럼 앱 page가 key를 받는다) 또는 `{app_command: string}` |
| `file_viewer` | `id, title, match: {extensions?: string[], names?: string[]}`(하나 이상, 확장자는 점 없이 소문자)`, body: Body` | `body.component` | `body.app_screen`(file 경로를 인자 `path`로 받는다) |
| `sidebar_view` | `id, title, view: ExportName` | O | X |
| `value` | `id, place: ValuePlace, title, on_action?` | 값과 action은 backend가 맡는다(`backend` 칸이 있어야 한다) | 값은 앱이 내고 action은 `on_action: {app_command}` |
| `component` | `id, slot: ConversationSlot, export: ExportName, key?`(keyed slot)`, when?: {role?: ("user"\|"agent")[]}`(chain slot)`, priority?: 1..1000`(기본 100) | O | X |
| `tray` | `id, title, app_screen: {args?, size?: TraySize}` | X | O |
| `subscription` | `id, event: string`(`lophn` event 이름. 목록은 계획 `lophn-events`) | O(`backend`가 있어야 한다) | X(앱은 선언의 `subscriptions`) |
| `hook` | `id, point: HookPoint, timeout_ms?: 100..10000`(기본 2000)`, on_error?: "pass"\|"deny"`(기본 `pass`)`, order?: 0..1000`(기본 100) | O(`backend`가 있어야 한다) | X |
| `harness` | `id, label, icon?`(폴더 안 svg)`, terminal: HarnessTerminal, gui: {acp: {command: string[], dialect: boolean}} \| {adapter: true} \| null, runtime: boolean` | O | X |
| `setting` | `id`(= 값의 key)`, title, description?, type: "text"\|"number"\|"boolean"\|"choice", default, choices?: {value, title}[], min?, max?` | O | X |

- `harness`의 `icon`은 plugin 폴더 안 SVG file이다. 창은 plugin ui URL(`lophn-shell://desktop/plugins/<id>/<sha256>/…`, 승인한 hash의 것)을 `<img>`로만 그리고 DOM에 글로 펼쳐 넣지 않는다.
- `sidebar_panel`·`tab_kind`의 `icon`은 lophn icon 묶음의 이름 하나다: `slots.ts`의 닫힌 목록 `PLUGIN_ICON_NAMES`(renderer가 kit의 icon으로 옮긴다)에 있는 것만 받고, 없거나 모르는 이름이면 공용 plugin icon을 그린다. plugin이 주는 SVG나 file 경로는 받지 않는다(창에 plugin이 준 그림 file을 세우지 않는다).
- `HarnessTerminal`은 `HarnessAdapter`의 칸에서 `id`를 뺀 것과 같은 이름·뜻이다(`label`은 기여에 있다). `gui`와 `runtime`이 무엇을 주고받는지(adapter 메시지)는 `plugin-harness-registry`가 `backend.ts`의 `harness.*` 메시지로 채운다. 이 task는 그 이름 자리만 남긴다.
- `checkDeclaration(decl, owner: "machine" | "app")`는 issue 목록(`{path, message}`)을 돌려준다: schema, id 겹침, 앱 주인이 표의 X 종류나 `component` body를 실음, `value`·`subscription`·`hook`이 `backend` 없이 옴, `component`·`sidebar_view`·`command.run.ui`·`body.component`가 `ui` 없이 옴, `file_viewer.match`가 빔, `component.key`가 keyed slot 밖에 옴, `component.when`이 chain slot 밖에 옴.
- `contractCompatible(declared, current)`: MAJOR가 같고 declared가 current보다 높지 않으면 true.

### slot과 등록

slot의 꼴 다섯(`SLOT_FORMS`):

| 꼴 | 서는 것 | 넘어지면 |
|---|---|---|
| `single` | priority가 가장 높은 등록 하나 | 그다음 등록 |
| `list` | 모두, priority 높은 순(같으면 내장, 그다음 plugin id 순, 그다음 선언 순) | 그 등록만 빠진다 |
| `keyed` | key마다 priority가 가장 높은 등록. key가 없는 등록이 없으면 내장의 `*` | 그 key의 그다음 등록 |
| `chain` | priority 순으로 `when`이 맞는 첫 등록. 내장이 끝에서 늘 맞는다 | 그다음 맞는 등록 |
| `wrap` | 감싸는 등록 모두가 내장을 감싼다(priority가 높을수록 바깥) | 그 wrapper만 빠지고 안쪽을 그대로 그린다 |

등록 꼴(renderer의 registry가 구현한다. type은 `slots.ts`에 둔다. component는 `unknown`으로 둔다):

```ts
type SlotOwner =
  | { kind: "builtin" }
  | { kind: "plugin"; plugin: PluginId; sha256: string }
  | { kind: "app"; app: string; release: string }
type SlotRegistration = {
  slot: SlotName
  owner: SlotOwner
  contribution: string            // 내장은 "builtin:<이름>"
  title?: string                  // 사람에게 보이는 이름. viewer 고르기와 sidebar 보기 dropdown이 쓴다. plugin은 기여의 `title`
  priority: number                // 내장 0, plugin 기본 100
  key?: string                    // keyed
  when?: { role?: ("user" | "agent")[] }   // chain
  render: unknown                 // component 또는 값 자리 spec
  children?: SlotName[]           // 이 등록 안에 둔 자식 slot
}
```

`SLOTS` 표. "더하는 자리"는 plugin이 내장을 가리지 못한다(정한 것 25): plugin 등록의 priority를 내장 위로 올리지 않고, plugin의 key는 `plugin.<plugin>.` 아래라 내장 key와 겹치지 않으며, 겹치면 그 기여를 `contract`/`declaration_invalid`로 거절한다. "바꾸는 자리"는 대화 화면의 부분뿐이다.

| slot | 꼴 | 자리 | 열린 주인 | 받는 값(host → plugin, 들어갈 때 검사) |
|---|---|---|---|---|
| `shell.sidebar_panel` | list | 더함 | 기계, 앱 | `{workspace: {kind, id, machine}, settings}` |
| `shell.tab_kind` | keyed(kind 이름) | 더함 | 기계 | `{tab: {key, args: JsonObject \| null}, workspace, settings}` |
| `shell.command` | keyed(command id) | 더함 | 기계, 앱 | handler 인자 `{session?: SessionRef}`(`where: session_row`로 눌렸을 때) |
| `shell.file_viewer` | keyed(확장자·file 이름), 사람이 고름 | 더함 | 기계, 앱 | `{path, readOnly, file: {read, write?, watch}, settings}` |
| `shell.sidebar_view` | list | 더함 | 기계 | 함수 입력 `{workspaces: [{ref, kind, title, machine, sessions: [{key, kind, ref, title, state, recent, agent, harness, at}]}]}`(아래 "sidebar 보기 함수") |
| `shell.session_badge` | list(값) | 더함 | 기계, 앱 | 값 자리 |
| `shell.tray` | list(값과 앱 화면) | 더함 | 앱 | 지금 tray 값(`setTray`) |
| `conversation.message` | chain(`when.role`) | 바꿈 | 기계 | `{item: AcpMessageItem, session: SlotSession, next}` |
| `conversation.message_body` | wrap | 바꿈 | 기계 | `{item: AcpMessageItem, session, children}` |
| `conversation.tool_row` | keyed(tool 이름, 내장 `*`) | 바꿈 | 기계 | `{item: AcpToolItem, session, next}` |
| `conversation.surface_row` | keyed(줄 종류) | 바꿈 | 기계 | `{item, session, next}`. key와 `item`의 schema는 `a2ui`가 land된 뒤 `plugin-conversation-rows`가 이 판 안에서 채운다 |
| `conversation.header_button` | list | 바꿈 | 기계(값·component), 앱(값) | `{session}` |
| `conversation.dock_card` | list | 바꿈 | 기계(값·component), 앱(값) | `{session}` |
| `conversation.composer_pill` | list | 바꿈 | 기계(값·component), 앱(값) | `{session}` |
| `conversation.status_item` | list | 바꿈 | 기계(값·component), 앱(값) | `{session}` |

- `SlotSession = {id, kind: "lophn" | "coding", harness: string | null, workspace: {kind, id} | null, machine: string | null}`. `SessionRef = {kind, ref, machine}`(왼쪽 sidebar 줄의 `sessionKey`와 같은 것).
- 모든 component는 `settings`(그 plugin의 설정 값)를 같이 받는다. `next`는 같은 값으로 그다음 등록을 그리는 component다(plugin이 내장 줄을 안에 그릴 수 있다).
- `single`은 plugin에 열지 않은 내장 조립 slot(대화 화면의 틀 부분)이 쓴다. 위 표의 열린 slot 가운데 `single`은 없다.
- 받는 값 schema는 zod로 두고 registry가 component에 주기 전에 검사한다(틀리면 `host`/`props_invalid`). plugin이 돌려주는 것(값, `sidebar_view`의 결과, hook 결과)은 받을 때 검사한다(틀리면 `contract`).
- 화면 쪽 module의 꼴: ui 입구는 ESM이고 named export가 기여의 `component`·`export`·`view`·`run.ui` 이름이다. `react`와 `react/jsx-runtime`은 shell 창의 것을 쓴다: 묶을 때 `globalThis.__lophnPluginHost`(`{react, jsxRuntime}`)를 읽는 shim으로 바꿔 끼운다. 묶은 file은 `lophn-shell://desktop/plugins/<id>/<sha256>/ui.js`(와 `ui.css`)로 창에 선다.
- `sidebar_view` 함수의 결과: `{sections: [{title: string | null, items: ({workspace: ref} | {session: key})[]}]}`. 입력에 없는 ref·key가 있으면 `contract`/`result_invalid`이고 내장 보기로 돌아간다.
- **sidebar 보기 함수**: `view(input) => result`는 동기이고 순수하다. lophn이 지금 줄로 부르고 줄이 바뀔 때마다 다시 부른다(plugin이 줄을 들고 있거나 core를 읽지 않는다). Promise를 돌려주면 `contract`/`result_invalid`, 던지면 `plugin`/`handler_threw`이고 둘 다 내장 보기로 돌아간다. 입력 session 줄의 칸: `state`는 줄의 상태 점과 같은 값 `"working" | "waiting" | "finished" | "ended" | "idle"`(점이 없는 줄은 `idle`, 지금 `packages/shell/renderer/parts/agent-session/activity.ts`의 `SessionDot`에 `idle`을 더한 것), `recent`는 그 줄이 workspace의 Recent(끝났거나 닫은 session) 묶음에 있으면 true, `at`은 마지막으로 움직인 때(epoch ms, 모르면 0), `kind`는 줄의 종류(`session`·`terminal`·`member`·`draft`·`workflow`), `agent`는 agent id나 null, `harness`는 harness 이름이나 null.

registry가 지키는 것(`plugin-registry`가 `packages/shell/renderer/plugins/`에 구현하고 자리 task가 기댄다. type은 `slots.ts`에 둔다):

- `resolve(slot, {key?, props?})`는 꼴대로 선 등록을 낸다. 사람이 고르는 keyed slot(`shell.file_viewer`)은 이긴 것 하나가 아니라 그 key의 등록 모두(내장 포함, priority 순)를 낸다. 고르기와 기억은 자리 task가 한다.
- 등록 하나를 등록마다의 error boundary 안에 그리는 component(`<SlotEntry registration props />`)를 내놓는다. 자리 task가 고른 등록 하나를 그려도 넘어지면 같은 fallback(그 slot의 다음 등록, 없으면 내장)과 같은 실패 보고를 탄다. `<Slot>`도 이것으로 그린다.
- 내장 등록은 한 곳에서 창의 registry에 싣는다: `packages/shell/renderer/plugins/builtins.ts`의 목록(`plugin-registry`의 file이다. 뒤 task가 더하는 줄은 lead의 등록이다).
- plugin 기여를 등록으로 바꾸는 일은 loader 한 곳이 한다. 기여 종류마다 변환 함수(`ContributionConverter = (entry: PluginEntry, contribution: Contribution, ui: PluginUiModule) => SlotRegistration[]`)를 loader에 올리고, loader가 그 결과로 `replacePlugin(plugin, registrations)`를 부른다. 자리 task는 자기 종류의 변환 함수를 내고 `plugins/list`를 스스로 읽지 않는다.
- command를 부르는 길은 창의 command registry `CommandRegistry.execute(id, arg)`(`packages/shell/renderer/commands/registry.ts`)다. `WindowCommands`에는 `execute`가 없다. `shell.command`의 handler 인자 `{session?: SessionRef}`는 이 `arg`로 간다.

### 값만 내는 자리

```ts
type ValuePlace = "session_badge" | "header_button" | "dock_card" | "composer_pill" | "status_item"
type ValueTarget = { session: string } | null
type PluginValue = {               // core 메모리에만 둔다. 저장하지 않는다(tray 값과 같다)
  owner: { kind: "plugin"; plugin: PluginId } | { kind: "app"; app: string }
  contribution: ContributionId
  place: ValuePlace
  target: ValueTarget
  surface: unknown                 // A2UI surface. 검사는 a2ui의 검사기와 자리의 부품 목록으로 한다
  at: At
}
```

- 값 하나 16 KiB, 주인 하나에 500개까지. `surface`가 null이면 그 값을 지운다.
- 자리마다 허락하는 부품(A2UI 기본 부품 이름과 kit catalog의 상태 표시): `session_badge` Text·Icon·상태 표시, `header_button` Button·Icon·Text, `composer_pill` Row·Text·Icon·Button·상태 표시, `status_item` Row·Text·Icon·상태 표시, `dock_card` Card·Row·Column·List·Divider·Text·Icon·Button·상태 표시.
- action: surface의 단추가 누른 것은 `plugins/action {owner, contribution, target, action: {name, context}}`로 core에 가고, 기계 plugin은 backend의 `action` 메시지로, 앱은 `on_action.app_command`(입력 `{target, action}`)로 간다.

### hook

```ts
type HookPoint = "session.opening" | "turn.starting" | "tool.before"
// 입력
session.opening: { session, runtime: AgentRuntime | "coding_agent", harness: string | null, agent: string | null,
                   workspace: {kind, id} | null, cwd: string | null, args: string[], env_keys: string[] }
turn.starting:   { session, turn, runtime, sender: { kind: string }, text: string }
tool.before:     { session, turn, tool_call, tool: string, input: unknown }
// 출력. deny가 있으면 그 지점에서 멈춘다
session.opening: { deny?: string, env?: Record<string, string>, args?: string[] /* 뒤에 붙인다 */, system_append?: string /* lophn agent만, 8 KiB */ }
turn.starting:   { deny?: string, append?: string /* agent에게 data로 붙인다, 8 KiB */ }
tool.before:     { deny?: string, input?: unknown /* tool의 inputSchema로 다시 검사한다 */ }
```

- `HOOK_LOCKED_ENV`: `/^(LOPHN_|LPN_|ELECTRON_|NODE_CHANNEL_FD$)/`와 계정을 정하는 `CLAUDE_CONFIG_DIR`, `CODEX_HOME`. hook이 이 이름을 고치면 그 칸만 버리고 `contract`/`result_invalid`를 남긴다.
- 기한을 넘기거나 process가 죽으면 `on_error`대로 한다(`pass`는 건너뜀, `deny`는 막음). 여러 hook은 `order`, 그다음 plugin id 순으로 하나씩 묻고, 다음 hook은 앞이 고친 입력을 받는다.
- hook이 허락해도 권한 규칙과 승인은 그대로다(더 막을 수만 있다).

### backend process

core가 Node 자식 process로 띄운다(`fork`의 IPC, JSON 메시지). stdout·stderr의 줄은 그 plugin의 log가 된다. env는 로컬 tool과 같이 `LOPHN_*`, `ELECTRON_*`, `NODE_CHANNEL_FD`를 뺀다.

```ts
// backend 입구 module
export default { activate(host: PluginBackendHost): void | Promise<void>, deactivate?(): void | Promise<void> }
// core → backend
{ type: "start", plugin, contract, lophn_version, settings }
{ type: "settings", values }
{ type: "event", subscription, name, payload, at }
{ type: "hook", call, hook, point, input, deadline_ms }
{ type: "action", contribution, target, action }
{ type: "stop" }
// backend → core
{ type: "ready" }
{ type: "hook_result", call, result }
{ type: "set_value", contribution, target, surface }
{ type: "fail", contribution: string | null, message }   // handler가 던졌다. plugin/handler_threw
// harness.* : plugin-harness-registry가 채운다
```

### 실패와 log

```ts
type PluginFailure = {
  at: At
  kind: "contract" | "plugin" | "host"
  plugin: PluginId | null; app: string | null         // 내장이면 둘 다 null
  contribution: string | null
  place: string     // slot 이름 | "declaration" | "bundle" | "backend" | "hook:<point>" | "event:<name>" | "harness:<id>"
  code: "declaration_invalid" | "unknown_slot" | "contract_version" | "props_invalid" | "value_invalid"
      | "result_invalid" | "timeout" | "render_threw" | "handler_threw" | "process_exited" | "start_failed" | "bundle_failed"
  message: string                                       // redaction 뒤 2000자까지
  trace: string | null
  plugin_sha256: string | null
  lophn_version: string
  contract_version: string | null                       // plugin이 적은 판
  contract_changed: boolean                             // plugin이 적은 판이 지금 판보다 낮다
  window: string | null                                 // 창이 낸 실패면 그 창
}
type PluginLogLine = { at: At, source: "ui" | "backend", level: "log" | "warn" | "error", text: string /* 300자 */, window: string | null }
```

갈래는 잡은 자리가 정한다(`FAILURE_KIND`): `contract`는 선언 검사·없는 slot·판 안 맞음·plugin이 준 값·결과가 schema와 안 맞음·기한 넘김, `plugin`은 plugin 등록이 그리다 던짐·handler가 던짐·process가 죽음·시작 실패·묶기 실패, `host`는 내장 등록이 던짐·lophn이 준 값이 schema와 안 맞음(`props_invalid`)·plugin이 꺼진 채 난 것.

### 설정 key

| key | 값 | 선언 |
|---|---|---|
| `plugins.trust` | `[{plugin, sha256, trusted_at}]` | `locked: true`(사람만) |
| `plugins.off` | `PluginId[]`(기본 `[]`) | agent도 바꾼다(빼고 다시 해 보기) |
| `plugins.settings` | folder 설정 `plugin-settings`, 항목 `<id>.json` = `Record<string, string \| number \| boolean>` | 선언한 `setting`과 안 맞는 값은 읽을 때 기본값으로 둔다 |

`sha256`은 폴더 안 file(점으로 시작하는 것 빼고)의 상대 경로와 내용 hash를 경로 순으로 이어 만든 hash다. 폴더 밖을 가리키는 symlink가 있으면 `invalid`다.

### route(resource `plugins`)와 CLI

| route | 꼴 | 부르는 쪽 | 입력 → 출력 |
|---|---|---|---|
| `plugins/list` | read | user, agent | `{}` → `{plugins: PluginEntry[]}` |
| `plugins/status` | read | user, agent | `{plugin}` → `PluginEntry & {contributions: [{id, kind, state: "on" \| "fallback" \| "off"}], backend: "none" \| "running" \| "restarting" \| "failed", recent: PluginFailure[]}` |
| `plugins/trust` | memory | user(기기 거절) | `{plugin, sha256}` → `{trusted: true}`. 지금 hash와 다르면 `conflict` |
| `plugins/untrust` | memory | user(기기 거절) | `{plugin}` → `{trusted: false}` |
| `plugins/set_enabled` | memory | user, agent | `{plugin: PluginId \| "*", enabled}` → `{plugins: PluginId[]}`(`"*"`는 기계가 가진 plugin 전부) |
| `plugins/reload` | memory | user, agent | `{plugin}` → `{check: Issue[], bundle: "ok" \| "none" \| PluginFailure, backend: "started" \| "none" \| PluginFailure, render: {windows: number, failures: PluginFailure[]} \| null}` |
| `plugins/failures` | read | user, agent | `{plugin?, since?, limit?}` → `{failures, truncated}` |
| `plugins/logs` | read | user, agent | `{plugin, source?, since?, limit?}` → `{lines: PluginLogLine[], truncated}` |
| `plugins/slots` | read | user, agent | `{}` → `{slots: [{name, form, place: "add" \| "change", owners, props: JsonSchema, live: [{plugin, contribution, state}]}]}` |
| `plugins/values` | read | user | `{place?}` → `{values: PluginValue[]}` |
| `plugins/action` | memory | user | 위 "action" |
| `plugins/bundle` | read | user(shell main) | `{plugin, sha256, file: "ui.js" \| "ui.css"}` → `{content_type, text}`. 켜진 plugin의 지금 hash만 |
| `plugins/report` | memory | user(창) | `{window, failures: FailureInput[], logs: LogInput[], registrations?: [{slot, plugin, contribution, state}], rendered?: {plugin, sha256, ok}}` → `{}` |
| `plugins/hook` | memory | machine(agent runtime만) | `{point: HookPoint, input: HOOK_INPUT[point], tool_input_schema?: JsonObject}`(`tool_input_schema`는 `tool.before`만, 그 tool의 입력 JSON Schema) → `{output: HOOK_OUTPUT[point], applied: [{plugin, hook, action: "pass" \| "deny" \| "change"}]}`. `changes`가 없다 |

```ts
type PluginEntry = {
  id: PluginId
  owner: { kind: "machine" } | { kind: "app"; app: string; release: string }
  name: string; description: string | null; contract: string | null
  enabled: boolean                              // `plugins.off`에 없다. Settings의 켜고 끄기가 읽는다
  state: "on" | "off" | "untrusted" | "changed" | "invalid"
  sha256: string | null; trusted_sha256: string | null
  ui: { url: string } | null                    // on이고 ui가 있을 때만
  contributes: Contribution[]                   // 검사를 지난 것
  settings: Record<string, string | number | boolean>
  problem: { kind, code, message, at } | null   // 사람에게 보이는 한 줄
}
```

- 싣는 규칙: plugin은 `enabled`이고 `state`가 `on`일 때만 무엇이든 싣는다(ui 묶음, backend, 값, hook, 구독). `enabled: false`면 믿음이나 검사와 상관없이 아무것도 싣지 않고 `state`는 `off`다(`off`가 `untrusted`·`changed`·`invalid`보다 앞선다). `enabled`는 따로 실어 Settings가 `state`에서 켜짐을 짐작하지 않게 한다.
- StateChanged 이름: `plugins`(목록과 상태), `plugin_values`(값).
- CLI(`lophn plugin`): `list`, `status <id>`, `trust <id>`, `untrust <id>`, `enable <id>`, `disable <id> | --all`, `reload <id>`, `failures [<id>]`, `logs <id>`, `slots`.
- `plugins/hook`은 lophn agent의 loop가 hook을 묻는 길이다: loop는 agent runtime 자식 process에서 돌아 core 안의 hook runner를 직접 부르지 못하고 machine 자격의 loopback으로만 core에 닿는다(`layers.md` "core 안"). handler는 `plugin-hook-points`가 달고 runtime의 machine route 목록(`RUNTIME_MACHINE_ROUTES`)에 올린다. 오류는 `invalid_input`, `forbidden`(agent runtime이 아닌 자격)이다.
- 오류 code는 공통 일곱만 쓴다. 없는 plugin은 `not_found`, 사람만의 route를 agent·기기가 부르면 `forbidden`.

## 정한 것

- 선언은 `plugin.json`(JSON)이다: shell과 설정 화면이 믿기 전에도 code를 돌리지 않고 읽어야 한다(roadmap 모양 2).
- 기여는 모두 `contributes` 한 목록에 `kind`로 둔다(설정 값, 구독, hook 포함): 실패 한 줄이 기여 id 하나로 가리킨다.
- 대화 화면의 값 자리 넷과 session 줄 배지는 `value` 한 종류의 `place`로 둔다: 값의 꼴과 action 길이 같다.
- 앱이 가진 plugin은 `tab_kind`, `sidebar_view`, `component`, `subscription`, `hook`, `harness`, `setting`을 싣지 못한다: shell 창에서 도는 code와 hook은 기계가 가진 plugin만(정한 것 11, 모양 9), 앱의 event 구독과 설정은 앱 선언과 앱 화면에 이미 있다.
- 계약 판은 하나(`PLUGIN_CONTRACT_VERSION`)다: plugin이 적는 판도, 옮기는 메모의 줄(`migrate-sdk`의 `plugin-<x.y.z>.md`)도 하나라 가장 단순하다.
- 판 맞추기는 MAJOR가 같고 plugin 판이 지금 판보다 높지 않으면 싣는다: 앱 SDK의 지원 하한과 같은 셈이다.
- 믿음은 로컬 tool과 같은 꼴의 따로 된 locked 설정(`plugins.trust`)이다: `approvals.local_tool_trust`에 섞으면 `/permissions` 화면과 plugin 목록이 서로의 줄을 보인다.
- 켜고 끄기(`plugins.off`)는 agent도 바꾼다: "빼고 다시 해 보기"(모양 7)를 agent가 하고, 믿지 않은 plugin은 켜도 서지 않는다.
- 설정 값은 folder 설정(`plugin-settings/<id>.json`)이다: plugin마다 file 하나로 지금 설정 장치를 그대로 쓴다.
- 묶은 ui는 core가 hash를 본 뒤 내주고(`plugins/bundle`), shell main이 `lophn-shell://desktop/plugins/…`로 창에 세운다: 같은 origin이라 CSP를 넓히지 않고, 믿는 자리가 core 하나다.
- React는 shell 창의 것을 global shim으로 넘긴다: plugin이 React를 따로 묶으면 hook이 shell tree에서 돌지 않는다.
- 값의 `surface`는 이 판에서 `unknown`과 크기 상한만 보고, 부품 검사는 `a2ui`의 검사기를 쓰는 소비 task가 한다: 이 task는 다른 계획에 기대지 않는다.
- 대화 줄의 받는 값은 지금 ACP 항목 schema(`acpMessageItemSchema`, `acpToolItemSchema`)를 그대로 쓴다: 화면은 ACP만 본다(`agent-chat.md`).
- backend는 `fork`의 IPC로 메시지를 주고받는다: stdout·stderr를 log로 그대로 남길 수 있다.
- hook은 backend 메시지로 묻는다: hook을 거는 것은 기계가 가진 plugin의 backend뿐이다(모양 9).
- `harness.*` 메시지는 `harness.ts`에 두고 `backend.ts`의 두 방향 union이 그 목록을 펼쳐 싣는다. 이 task는 빈 목록으로 만든다: `plugin-harness-registry`가 자기 소유 file(`harness.ts`) 하나만 고쳐 메시지를 채우게 하려는 것이다.
- `PluginBackendHost`의 칸은 메시지와 하나씩 맞춘다(아래 할 일 5): 계약 표가 이름만 정했고, 메시지 밖의 길을 두면 backend가 core에 닿는 둘째 길이 생긴다(이 판은 plugin 자격을 두지 않는다).
- harness icon만 plugin 폴더의 SVG file이다: harness 로고는 닫힌 icon 이름 목록이 담지 못하는 상표이고, 기계가 가진 plugin은 hash 승인을 거친다. `<img>`로만 그려 SVG 안의 script가 창에서 돌지 않게 한다. panel·탭 icon은 닫힌 이름 규칙 그대로다.
- `plugins/report`는 `changes`를 비운다: 창이 올린 보고가 `StateChanged plugins`를 내면 창이 다시 읽고 다시 보고하는 고리가 된다.

## 할 일

계약 task다. 모양은 위 "선언"부터 "route와 CLI"까지가 정본이고, 아래는 그것을 file로 옮기는 순서다. 위에 없는 칸을 더하지 않는다. 정할 수 없는 것은 보고의 "정한 것"에 적는다. 모든 file은 `packages/protocol/` 안만 import한다(`tools/check-deps.ts`).

1. `packages/protocol/plugins/declaration.ts`를 만든다(계약 "선언", roadmap 모양 1·2, 정한 것 11).
   - `PLUGIN_CONTRACT_VERSION`, `pluginIdSchema`·`contributionIdSchema`·`exportNameSchema`(계약의 정규식).
   - 기여 종류마다 `z.strictObject`와 `kind` literal을 둔다. 표의 "기계" 열과 "앱" 열이 다르므로 union을 둘로 낸다: 기계 `contributionSchema`, 앱 `appContributionSchema`(X인 종류가 없고 `Body`가 `app_screen`뿐이다). `command.where`의 기본 `["window"]`, `component.priority`의 기본 100, `hook`의 `timeout_ms`·`on_error`·`order` 기본은 schema의 `default`로 둔다(값은 `hooks.ts`의 상수를 쓴다).
   - `harnessTerminalSchema`: `packages/protocol/coding-agent/harness-adapter.ts`의 `HarnessAdapter`에서 `id`·`label`을 뺀 칸을 zod로 적는다. `z.output<typeof harnessTerminalSchema>`가 `Omit<HarnessAdapter, "id" | "label">`에 들어가는지를 type으로 묶어(`satisfies` 꼴) 두 쪽이 갈리면 `tsc`가 실패하게 한다. `harness` 기여의 `gui.adapter`가 주고받는 것은 이름 자리만 둔다(할 일 5의 `harness.ts`).
   - `pluginDeclarationSchema`(`contributes` 1..200, `ui`·`backend`는 폴더 안 상대 경로: 절대 경로와 `..` 마디를 거절하고 확장자는 계약대로), `appPluginSectionSchema`.
   - `checkDeclaration(decl: unknown, owner: "machine" | "app"): {path: string, message: string}[]`: 주인의 schema로 읽은 뒤 계약에 적은 검사 아홉(id 겹침, 앱 주인이 X 종류나 `component` body를 실음, `backend` 없는 `value`·`subscription`·`hook`, `ui` 없는 `component`·`sidebar_view`·`command.run.ui`·`body.component`, 빈 `file_viewer.match`, keyed slot 밖의 `component.key`, chain slot 밖의 `component.when`)을 모두 모아 돌려준다(첫 issue에서 멈추지 않는다). keyed·chain은 `slots.ts`의 `SLOTS`로 판정한다.
   - `contractCompatible(declared, current)`: semver를 읽지 못하면 false.
2. `packages/protocol/plugins/slots.ts`를 만든다(계약 "slot과 등록", roadmap 모양 4).
   - `SLOT_FORMS`, `SlotName`, `SlotOwner`, `SlotRegistration`(component·spec은 `unknown`), `SlotSession`·`SessionRef`의 schema와 type.
   - `SLOTS`: slot 이름 → `{form, place: "add" | "change", owners: ("machine" | "app")[], props}`. `props`는 표의 "받는 값" zod schema다. 대화 줄은 `packages/protocol/acp/items.ts`의 `acpMessageItemSchema`·`acpToolItemSchema`를 그대로 쓰고, `conversation.surface_row`의 `item`은 `z.unknown()`으로 두어 `plugin-conversation-rows`가 채울 자리임을 주석으로 적는다. `next`·`children`·`file.read` 같은 함수와 React 노드 칸은 `z.custom`으로 꼴만 본다(값을 넘기기 전 검사가 함수까지 부르지 않게).
   - "registry가 지키는 것"의 type: `SlotResolve`(사람이 고르는 keyed slot은 그 key의 등록 모두), `PluginUiModule`(`Readonly<Record<ExportName, unknown>>`), `ContributionConverter`. 구현은 `plugin-registry`다.
   - `sidebarViewInputSchema`(session 줄의 `state`·`recent`·`kind` 값을 위 "sidebar 보기 함수"대로)·`sidebarViewResultSchema`(계약의 `{sections: [...]}`), `PLUGIN_ICON_NAMES`(lophn icon 묶음의 이름 목록. kit이 쓰는 icon에서 panel·탭에 쓸 만한 것을 고른다)와 `pluginIconSchema`, ui 입구의 global 이름 `PLUGIN_UI_HOST_GLOBAL = "__lophnPluginHost"`와 그 값 type, 묶은 file의 URL을 만드는 `pluginUiUrl(plugin, sha256, file: "ui.js" | "ui.css")`(`lophn-shell://desktop/plugins/<id>/<sha256>/<file>`).
3. `packages/protocol/plugins/values.ts`를 만든다(계약 "값만 내는 자리", 다른 roadmap과 맞닿는 곳 2): `VALUE_PLACES`, 자리마다 허락하는 부품 이름 표(`VALUE_PLACE_PARTS`), 자리 → slot 이름(`session_badge` → `shell.session_badge`, 나머지 넷 → `conversation.<place>`), `valueTargetSchema`, `pluginValueSchema`(`surface: z.unknown()`), 상한 상수(`PLUGIN_VALUE_MAX_BYTES = 16 * 1024`, `PLUGIN_VALUES_PER_OWNER = 500`), `plugins/action`의 입력 schema. 크기는 `JSON.stringify` byte 수로 세는 `pluginValueBytes(value)`로 한 곳에서 잰다.
4. `packages/protocol/plugins/hooks.ts`를 만든다(계약 "hook", roadmap 모양 9, 다른 roadmap과 맞닿는 곳 7): `HOOK_POINTS`, 지점마다 입력·출력 schema 표(`HOOK_INPUT`, `HOOK_OUTPUT`; `runtime`은 `packages/protocol/lophn-agent/agent-values.ts`의 `agentRuntimeSchema`에 `"coding_agent"`를 더한 것), 기본값 상수(`HOOK_TIMEOUT_MS_DEFAULT = 2000`, 범위 100..10000, `HOOK_ON_ERROR_DEFAULT = "pass"`, `HOOK_ORDER_DEFAULT = 100`), 글 상한(`HOOK_TEXT_MAX_BYTES = 8 * 1024`: `system_append`·`append`), `HOOK_LOCKED_ENV`와 `isLockedEnv(name)`. 출력 schema는 칸 하나가 틀리면 그 칸만 버릴 수 있게 칸마다 따로 검사할 수 있는 꼴(strictObject의 `shape`를 쓰는 쪽이 꺼내 쓸 수 있게)로 둔다.
5. `packages/protocol/plugins/backend.ts`와 `harness.ts`를 만든다(계약 "backend process", 정한 것 9).
   - `harness.ts`: `HARNESS_CORE_TO_BACKEND`·`HARNESS_BACKEND_TO_CORE`(빈 schema 목록)와 "`plugin-harness-registry`가 채운다"는 주석.
   - `backend.ts`: `coreToBackendMessageSchema`·`backendToCoreMessageSchema`(`type`으로 가르는 union, `harness.ts`의 목록을 펼친다), `PluginBackendModule`(`{activate(host), deactivate?()}`), `PluginBackendHost`. host의 칸은 메시지와 하나씩이다: `plugin`, `contract`, `lophnVersion`, `settings`(지금 값), `on("settings" | "event" | "hook" | "action", handler)`(hook handler의 돌려준 값이 `hook_result`가 된다), `setValue(contribution, target, surface)`. stdout·stderr가 log이므로 log 함수를 따로 두지 않는다.
   - backend env에서 빼는 이름 규칙을 상수로 둔다(`BACKEND_DROPPED_ENV = /^(LOPHN_|ELECTRON_|NODE_CHANNEL_FD$)/`, 로컬 tool과 같다).
6. `packages/protocol/plugins/failures.ts`를 만든다(계약 "실패와 log", roadmap 모양 7, `observability.md`의 trace).
   - `pluginFailureSchema`, `pluginLogLineSchema`, 상한(`PLUGIN_FAILURE_MESSAGE_MAX = 2000`, `PLUGIN_LOG_TEXT_MAX = 300`).
   - 갈래는 code만으로 정해지지 않는다(`render_threw`는 내장이면 `host`, plugin이면 `plugin`; 꺼진 plugin의 것은 `host`). `failureKind(code, {builtin, pluginOff})` 순수 함수 하나로 계약의 `FAILURE_KIND` 문단을 옮긴다.
   - `plugins/report`가 받는 `FailureInput`(`at`, `lophn_version`, `contract_changed`, `window`는 core가 채우므로 뺀 꼴)과 `LogInput`.
7. `packages/protocol/plugins/settings.ts`를 만든다(계약 "설정 key", 정한 것 27): key 상수 셋(`PLUGINS_TRUST_KEY`, `PLUGINS_OFF_KEY`, `PLUGIN_SETTINGS_KEY`)과 folder 이름 `PLUGIN_SETTINGS_FOLDER = "plugin-settings"`, 값 schema 셋, 선언한 `setting` 기여와 저장된 값으로 쓸 값을 내는 `effectiveSettings(contributions, stored)`(안 맞는 값과 없는 값은 기본값. `plugin-body`와 `plugin-settings-list`가 같이 쓴다). folder hash의 규칙(계약 "설정 key" 끝 문단)은 구현하지 않고 이 file의 주석으로 적는다(구현은 `plugin-body`).
8. `packages/protocol/plugins/routes.ts`를 만든다(계약 "route와 CLI", 본보기 `packages/protocol/apps/app-log.ts`).
   - `pluginEntrySchema`(`enabled` 칸과 위 "싣는 규칙"을 주석으로), `issueSchema`, route 열넷을 `defineRead`·`defineMemory`로 적는다. `actors`는 표의 "부르는 쪽"이다(user, agent; 기기와 창과 shell main은 모두 actor `user`이고 기기 거절은 handler가 한다).
   - `errors`는 공통 일곱에서만 고른다: 없는 plugin `not_found`, 사람만의 route를 agent·기기가 부름 `forbidden`, `plugins/trust`의 hash가 지금과 다름 `conflict`, `plugins/action`의 backend가 돌지 않음 `unavailable`. read는 `reads: ["plugins"]`(`plugins/values`는 `["plugin_values"]`), 상태를 바꾸는 memory는 `changes: ["plugins"]`, `plugins/action`·`plugins/report`는 `changes: []`(정한 것).
   - `PLUGIN_ROUTES`(열넷 모두). `plugins/hook`은 `actors: ["machine"]`, `changes: []`, `errors: ["invalid_input", "forbidden"]`이다.
9. `packages/protocol/plugins/mod.ts`: 모든 file을 다시 내보내고 `ROUTES = PLUGIN_ROUTES`.
10. 돌려 보려고 lead의 등록 file 두 곳에 한 줄씩 더한다: `packages/protocol/events/changes.ts`의 `CHANGE_NAMES`에 `plugins`, `plugin_values`(route의 `changes`·`reads`가 type으로 이 이름을 요구한다), `packages/protocol/mod.ts`의 `ALL_ROUTES`에 `PLUGIN_ROUTES`(shell main의 허용 목록 `packages/shell/main/desktop/core/routes.ts`가 이것을 읽는다). 보고의 "등록할 것"에 그대로 적는다.
11. 위험 test 하나: `packages/protocol/plugins/declaration_test.ts`(write-test "선언 비교": 앱이 가진 plugin에 shell 창에서 도는 code와 hook이 실리지 않는 선이 정한 것 11의 경계다). 표 하나로 본다: 앱 주인의 `component`·`hook`·`setting`·`tab_kind`, `body.component`를 실은 앱 `sidebar_panel`, `backend` 없는 `hook`·`subscription`, `ui` 없는 `component`가 issue를 내고, 맞는 기계 선언과 앱 선언은 issue가 없다. `contractCompatible`의 MAJOR 다름·더 높은 판·읽지 못하는 판도 같은 file에서 본다.
12. `project-docs/flows/`를 고친다(`flows` skill). route 열넷이 새 entry라 소유가 필요하다.
    - `project-docs/flows/areas.yaml`에 area `plugins`를 더한다: `entries`는 `packages/protocol/plugins/`, `packages/core/plugins/`; `owns`는 "기계가 가진 plugin의 발견·hash 승인·켜고 끄기", "plugin backend process의 띄우기·다시 띄우기·멈추기", "plugin의 실패·log 기록", "plugin hook 묻기", "plugin event 전달"; `read`는 `architecture/extension.md`, `architecture/event.md`, `products/roadmap/plugin.md`, `packages/protocol/plugins/`.
    - `project-docs/flows/areas/plugins.yaml`을 만든다: `flows: []`, `links: []`, `ignore`에 route 열넷을 하나씩 둔다. 이유는 "handler는 `plugin-body`가 단다"(`plugins/slots`는 "`plugin-authoring`이 단다", `plugins/hook`은 "`plugin-hook-points`가 단다").
    - `project-docs/flows/tests/libs-tooling.yaml`에 `packages/protocol/plugins/declaration_test.ts`를 `covers: []`와 note로 올린다(덮을 outcome이 아직 없다).
    - `node tools/flows.ts check`가 통과하는지 본다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "앱이 가진 plugin 선언에 component, hook, setting, 탭 kind나 component body가 실리면 `checkDeclaration`이 issue를 내고, backend 없는 hook·구독과 ui 없는 component도 issue를 내며, MAJOR가 다르거나 지금보다 높은 계약 판은 맞지 않는다고 본다."
- `node tools/flows.ts check`가 통과하고 `node tools/flows.ts entries --unaccounted`에 `route:plugins/*`가 없다.
- 남지 않음: 없음(새 폴더다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것(돌려 보려고 더한 줄은 그대로 적는다): `packages/protocol/mod.ts`(`ALL_ROUTES`에 `PLUGIN_ROUTES`), `packages/protocol/events/changes.ts`(`CHANGE_NAMES`에 `plugins`, `plugin_values`), `project-docs/boundary-catalog.yaml`(`extension-api`·`shell-extension`을 plugin 계약 칸으로), `project-docs/module-catalog.yaml`(`packages/protocol/plugins`), `packages/shell/main/desktop/core/allowlist.ts`의 `RENDERER_MEMORY_ROUTES`에 `memory:plugins/report`, `memory:plugins/trust`, `memory:plugins/untrust`, `memory:plugins/set_enabled`(renderer가 부르는 memory route는 이 목록에 있어야 열린다).
- 안 쓰게 된 export: 없을 것이다(새 file만 만든다).
- 정한 것: 계약에 답이 없어 정한 것(예: route마다 고른 `errors`, schema `default`를 둔 칸, `z.custom`으로 둔 칸).
- 넘길 줄: 없음이 정상이다. 있으면 적는다.
- 계약 바꾸기 요청: 위 모양을 file로 옮기다 맞지 않는 곳(예: `HarnessAdapter`와 `harnessTerminalSchema`가 type으로 맞지 않음).
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음".
- **알려진 미완 동작**: 이 task는 handler가 없다. route는 `plugin-body`가 handler를 달기 전까지 부르면 core가 모른다고 답한다. 그 밖에 있으면 적는다.
