# app-declaration-places

앱이 가진 plugin을 산다. core가 active release 선언의 `plugin` 칸을 `plugins/list`에 앱 entry로 내고, 창이 그 기여 다섯(sidebar panel, tray, command와 단축키, file 화면, 값)을 기계가 가진 plugin과 같은 slot registry로 세운다. 옛 길(선언의 `sidebar`·`tray` 자리와 `keys`를 직접 읽던 곳)은 지운다.

- 단위: app-declaration (wave 3)
- 선행: app-declaration-shape, app-declaration-screen. 선언의 `plugin` 칸과 화면 key 없이 앱 화면을 여는 길을 쓴다.
- 소유(이 task만 고친다):
  - `packages/protocol/plugins/`
  - `packages/core/plugins/`
  - `packages/core/main/daemon/wiring/{plugins,app-plugin-steps}.ts`
  - `packages/core/apps/permissions/broker/`
  - `packages/core/main/app-supervisor/assembly.ts`
  - `packages/sdk/cap-notify/`
  - `packages/core/config/{shell-settings,object-references}.ts`
  - `packages/shell/ipc/app-keys.ts`
  - `packages/shell/renderer/plugins/`
  - `packages/shell/renderer/workspace/sidebar/{sidebar-panels,plugin-panel}.tsx`
  - `packages/shell/renderer/shell/tray/`
  - `packages/shell/renderer/commands/{app-keys,window}.ts`
  - `packages/shell/renderer/editor/viewers/registry.ts`
  - `packages/shell/renderer/desktop/settings/{quick-launch,keyboard,plugins}/`
  - `packages/core/apps/control.ts`
  - `packages/core/main/daemon/wiring/apps-delete_test.ts`
  - `packages/core/main/daemon/wiring/app-plugin-steps_test.ts` (새 file)
  - `packages/shell/renderer/workspace/workspace-window.tsx`
  - `packages/shell/renderer/workspace/project-settings/quick-launch-editor.tsx`
  - `packages/shell/renderer/desktop/main.tsx`
  - `tools/wireframes/pages/screens/project-window.tsx`
  - `tools/wireframes/pages/screens/shell/tray-scene.tsx`
  - `tools/wireframes/pages/screens/shell/sidebar-app-panel.tsx`
  - `tools/wireframes/mock/mock-desktop.tsx`
  - `packages/design/i18n/catalog/{project,workspace-settings}.ts` (key만 더하는 공용 file. `project.ts`는 `app-declaration-components`도 key를 고친다)
- 읽을 것:
  - 계획: `project-docs/plan/app-declaration/README.md`("정한 것", "뼈대를 쓰며 정한 것")
  - roadmap: `project-docs/products/roadmap/plugin.md` 모양 1·2·6, 정한 것 2·4·19·21
  - architecture: `project-docs/architecture/plugin.md`(slot registry, 값만 내는 자리, "열린 것"의 첫 줄), `project-docs/architecture/object-graph.md`("참조와 정책"), `project-docs/architecture/app-notice.md`(tray 값), `project-docs/architecture/workspace-layout.md`(오른쪽 sidebar, 작업 표시줄의 tray), `project-docs/architecture/keybindings.md`, `project-docs/architecture/app-call.md`("보관한 앱과 지우기")
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `plugin`, `plugin-host`, `plugin-contract`, `app-capability`
- 계약:
  - 쓰는 것: 선언의 `plugin.contributes`(`app-declaration-shape`), `screen.params`, 화면 key 없이 데스크톱 앱 화면을 여는 renderer의 길(`app-declaration-screen`). `app-declaration-components`가 같은 wave에 `packages/shell/renderer/app-frame/`을 소유하므로 그 길은 import만 한다.
  - 내놓는 것:
    - `plugins/list`의 앱 entry: archived가 아니고 active release가 `plugin` 칸을 가진 이 컴퓨터의 앱마다 하나. `{id: <앱 id>, owner: {kind: "app", app, release}, name: 앱 이름, description: 앱 설명, contract: null, enabled: true, state: "on" | "invalid", sha256: null, trusted_sha256: null, ui: null, contributes, settings: {}, problem}`. `contributes`는 그 release 선언의 기여를 `appContributionSchema`로 다시 읽어 지난 것이고, 못 지난 기여는 빼고 `problem`(`contract`/`declaration_invalid`)을 단다. 앱 process가 꺼져 있거나 멈춰도 entry는 선다(자리는 "앱이 꺼져 있다"를 그린다). 앱의 보관·되살림·지움·release 바뀜에 창이 목록을 다시 읽는다. `pluginEntrySchema.id`는 기계 plugin id 또는 앱 id다. `plugins/status`·`set_enabled`·`reload`·`trust`·`untrust`는 앱 entry를 받지 않는다(`not_found`).
    - 기여가 서는 자리: `sidebar_panel` → `shell.sidebar_panel`(앱 화면을 자리 `sidebar`, `params`는 `args`), `tray` → `shell.tray`(자리 `tray`, popup 크기는 `size`, 값은 지금 앱 tray 값), `command` → `shell.command`(command id `app.<app>.<id>`. `app_page`는 지금 `keys`처럼 앱 page가 key를 받고, `app_command`는 사람이 부른 그 앱 command이고 입력은 `{}`, session 줄 menu면 `{session}`), `file_viewer` → `shell.file_viewer`(id `app.<app>.<id>`, 자리 `panel`, `params`는 `args`에 `path`를 더한 것), `value` → 값 자리 slot(앱 값).
    - 앱 값: `@lophn/cap-notify`의 `setValue({contribution, target?, surface})`와 `clearValue({contribution, target?})`. 권한은 tray·widget과 같은 `notify.send`이고, 그 앱 active release의 `value` 기여만 받는다(아니면 `invalid_input`). 상한은 plugin 값과 같다. 값의 단추는 `plugins/action`(owner `{kind: "app", app}`)이 `on_action.app_command`를 입력 `{target, action}`으로 부른다.
    - 사람이 고른 것: `shell.sidebar_panels_off`, `shell.tray_off`, `shell.tray_order`의 항목은 `{app, contribution}`이다. data step `shell.app-places-contribution`(이 task의 wiring file, lead가 `WIRINGS`에 등록한다)이 `{app, screen}`을 `{app, contribution: screen}`으로 옮긴다(옮기는 규칙에서 기여 id가 옛 화면 key다). 단축키 override(`app.<app>.<id>`)는 id 꼴이 같아 옮기지 않는다.
    - 앱 값의 route(planner, 2026-11-30): `plugins/set_value`(memory, `actors: ["app"]`, `changes: []`, 입력 `{contribution, target: {session} | null, surface}`(surface가 null이면 지운다), 출력 `{set: true}`, 오류 `invalid_input`·`forbidden`·`not_found`·`conflict`). 앱 주인은 앱 자격에서만 오고 입력에 없다. broker 길 `/_lophn/broker/notify/value`가 그 앱 자식의 app credential로 부른다.
    - `plugins/status`·`trust`·`untrust`·`set_enabled`·`reload`의 입력 `plugin`은 기계 plugin id 또는 앱 id를 받고(planner), 앱 id면 handler가 `not_found`다(입력 parse의 `invalid_input`이 아니다).
    - plugin 계약 hash는 바뀌지 않는다(planner): 이 task와 `app-declaration-components`는 hash에 드는 schema(`pluginDeclarationSchema`, backend·`harness.*` 메시지, `SLOTS`의 props, hook 입출력)를 고치지 않고 `contract.lock.json`도 고치지 않는다. 계약 판은 wave 4의 `app-declaration-release`가 ACP `cards`를 지우며 2.0.0으로 올린다.
    - object graph 설정 참조: 지금 셋에 둘을 더한다. `shell.file_viewers`의 값 `app.<app>.<id>`와 `shell.keybindings`의 `app.<app>.` key는 앱을 지우면 같이 지운다. 보관에는 설정을 고치지 않는다(목록이 그 앱 entry를 빼서 기여가 내려가고, 되살리면 그대로 돌아온다).

core `plugins/host`가 앱 entry를 만들고 `plugins/list`·값·action이 앱 주인을 받게 한다(지금 `owner: {kind: "machine"}`만 내고 앱 주인 action은 `not_found`다). 앱 값을 내는 SDK 함수와 broker 길을 더한다. 창의 loader가 `ui` 없는 앱 entry도 converter에 넣고, converter 표가 앱 기여 다섯을 받아 registry(이미 앱 주인을 안다)에 올린다. `shell.tray` slot의 첫 소비자를 tray가 되게 한다. 오른쪽 sidebar의 `appPanels`, tray의 `trayItems`, 앱 key(`commands/app-keys.ts`)가 선언의 자리와 `keys`를 직접 읽던 길을 지우고 slot registry를 읽는다. Quick launch의 Sidebar panels·Tray 줄과 Keyboard의 앱 줄이 기여 id를 쓰고, Settings의 plugin 목록에 앱 entry가 앱 이름으로 선다(켜고 끄는 단추는 두지 않는다. 기여마다 끄는 곳은 지금 Quick launch 줄이다). 의존 없는 선언 검사가 앱 칸을 보므로 `checkDeclaration`의 앱 주인 갈래는 지운다. 이 task는 plugin 계약의 hash와 판을 바꾸지 않는다(판은 마지막 task가 올린다)(앱 칸은 `@lophn/declaration` 판을 따른다).

## 할 일

순서는 계약(protocol) → core → broker·SDK → 창 → 설정 → data step → 남의 file 최소 맞춤 → flows다. 끝에서 `npm run check`가 통과해야 하므로 7·17번(남의 file)을 빼먹지 않는다.

1. **plugin 계약: 앱 entry와 앱 값 route** (`packages/protocol/plugins/routes.ts`, `ids.ts`).
   - `pluginEntrySchema.id`를 `pluginEntryIdSchema = z.union([pluginIdSchema, appIdSchema])`로 바꾼다(`appIdSchema`는 `packages/protocol/projects/values.ts`). `owner`의 `app` 갈래(`{kind: "app", app, release}`)는 이미 있다. 근거: README "뼈대를 쓰며 정한 것"의 "앱 entry id는 앱 id다"(기계 plugin id 꼴 `^[a-z][a-z0-9-]*$`에 `_`가 없어 `app_…`과 겹치지 않는다).
   - `pluginsStatus`·`pluginsTrust`·`pluginsUntrust`·`pluginsSetEnabled`(`"*"` 말고)·`pluginsReload`의 입력 `plugin`도 `pluginEntryIdSchema`로 넓힌다. 앱 id가 입력 parse에서 `invalid_input`으로 떨어지면 계약("앱 entry를 받지 않는다(`not_found`)")과 다르기 때문이다. 거절은 handler가 한다(3번). `pluginsFailures`·`pluginsLogs`·`pluginsBundle`·`pluginsReport`의 `plugin`은 그대로 기계 plugin id다.
   - 새 route `pluginsSetValue`(`resource: "plugins"`, `method: "set_value"`, `name: "plugins.set_value"`, `actors: ["app"]`, `changes: []`, 입력 `{contribution: contributionIdSchema, target: valueTargetSchema, surface: z.unknown()}`(surface가 null이면 지운다), 출력 `{set: true}`, `errors: ["invalid_input", "forbidden", "not_found", "conflict"]`)를 더하고 `PLUGIN_ROUTES`에 넣는다. `changes`를 비우는 까닭: 값 표가 `StateChanged plugin_values`를 스스로 내고(`packages/core/plugins/values.ts`), 그 이름은 이미 `tools/check-reads.ts`의 `PUBLISHED_OUTSIDE_ROUTES`에 "앱의 값 내기"로 올라 있다. broker가 받는 꼴 `brokerValueInputSchema`(위 입력에 `process_nonce`·`mode`를 더한 것, `packages/protocol/apps/tray.ts`의 `brokerTrayInputSchema`와 같은 꼴)를 `packages/protocol/plugins/values.ts`에 둔다. 근거: 계약 "앱 값", `packages/core/apps/permissions/broker/notify.ts`의 tray·widget 길.
   - `SLOTS`의 `props`와 `pluginDeclarationSchema`는 고치지 않는다: plugin 계약 hash(`contract.lock.json`)에 든다(`tools/check-sdk-notes.ts`의 `pluginContractHash`). wave 3에서는 hash가 바뀌면 안 되고(계약, planner) `contract.lock.json`도 고치지 않는다. 새 route와 넓힌 입력은 hash에 들지 않는다(route schema는 계약 hash 밖이다). check의 sdk notes가 hash 바뀜을 찍으면 hash에 드는 schema를 건드린 것이니 되돌린다.
2. **앱 주인 선언 검사 갈래 지우기** (`packages/protocol/plugins/declaration.ts`, `declaration_test.ts`, `packages/core/plugins/folder.ts`). `checkDeclaration(decl, owner)`를 `checkDeclaration(decl)`(기계만)로 줄이고 `MACHINE_ONLY_KINDS`, `appOnlyIssues`, `owner === "app"` 갈래를 지운다. `folder.ts`의 `checkDeclaration(raw, "machine")` 한 곳을 고친다. `declaration_test.ts`의 `"app …"` 다섯 줄을 지운다(앱 칸은 shape의 의존 없는 검사기가 보고, ledger 사본은 4번의 entry 만들기가 다시 본다). 머리 주석의 "`app-declaration`이 싣는다"를 지금 꼴로 고친다. 근거: 뼈대 "의존 없는 선언 검사가 앱 칸을 보므로 `checkDeclaration`의 앱 주인 갈래는 지운다".
3. **core 목록과 route** (`packages/core/plugins/host.ts`, `routes.ts`, `registration.ts`, `values.ts`).
   - `host.ts`: `HostDeps`에 `apps(): Promise<readonly AppPluginSource[]>`(`{app, release, name, description, contributes: unknown[]}`, archived가 아니고 active release 선언에 `plugin` 칸이 있는 이 컴퓨터의 앱만)와 `clock`을 더한다. 순수 함수 `appEntryOf(source, at): PluginEntry`(export)가 기여마다 `appContributionSchema.safeParse`와 기여 id 겹침을 보고, 지난 것만 `contributes`에 두고 못 지난 것이 있으면 `problem: {kind: "contract", code: "declaration_invalid", message: "contributes.<i>: <issue>; …", at}`을 단다. `state`는 지난 기여가 하나라도 있으면 `"on"`, 없으면 `"invalid"`다(정한 것: 계약은 `"on" | "invalid"`만 정했다). 나머지 칸은 계약 그대로(`contract: null`, `enabled: true`, `sha256: null`, `trusted_sha256: null`, `ui: null`, `settings: {}`). `entries()`·`list()`·`entry()`가 앱 entry를 같이 내고(기계 plugin 뒤, 앱 id 순), `contributionOf`는 기계 plugin만 본다(backend·실패 기록이 쓴다). 앱 기여를 찾는 `appContribution(app, id)`를 더한다. `rescanApps()`가 앱 목록만 다시 읽어 바뀌었으면 `publish()`와 listener를 부른다. 근거: 계약 "`plugins/list`의 앱 entry", README "옮기는 규칙"의 마지막 줄(ledger 사본은 다시 검사하지 않고 `plugins/list`가 기여를 다시 읽는다).
   - `routes.ts`: `status`·`trust`·`untrust`·`set_enabled`·`reload`는 `entry.owner.kind === "app"`이면 `unknown(plugin)`(`not_found`)이다. `set_enabled`의 `"*"`는 `owner.kind === "machine"`인 entry만 모은다. `action`의 `owner.kind === "app"` 갈래(지금 `not_found`와 주석 "`app-declaration`이 잇는다")를 바꾼다: 그 앱 entry가 `on`이고 그 id의 기여가 `kind: "value"`이고 `on_action`이 있을 때만 새 dep `callApp(app, command, input)`을 `on_action.app_command`와 입력 `{target, action}`으로 부르고, 그 밖은 `not_found`, 앱이 돌지 않거나 거절하면 `unavailable`이다. 새 handler `setValue`: `parseActor(who.actor)?.kind === "app"`이 아니면 `forbidden`, 그 앱 entry가 없거나 `on`이 아니거나 기여가 그 앱의 `value`가 아니면 `invalid_input`(계약), 아니면 `values.set({kind: "app", app}, contribution, <기여의 place>, target, surface)`이고 상한 글이 오면 `invalid_input`이다. 앱 주인은 입력이 아니라 자격에서만 온다(다른 앱의 값을 바꾸지 못하게). 근거: 계약 "앱 값", architecture `plugin.md` "값만 내는 자리"(상한 16 KiB, 주인마다 500개).
   - `registration.ts`의 `memoryRoutes`에 `pluginsSetValue`를 더한다.
   - 앱 entry가 목록에서 빠지거나(보관, 지움) release가 바뀌면 그 앱의 값을 `values.clear({kind: "app", app})`로 지운다(plugin이 꺼지면 값을 지우는 것과 같은 까닭: 서지 않는 기여의 값이 남지 않게). 앱 process가 멈출 때는 지우지 않는다(tray 값과 같다).
4. **core 조립** (`packages/core/main/daemon/wiring/plugins.ts`). `createPluginHost`에 `apps`를 준다: 이 컴퓨터의 앱 목록과 앱마다의 `apps/tools`(shape가 더한 `plugin` 칸)를 core reader(`ctx.runtime.readers.read`, `wiring/apps.ts`가 `appGrantsList`를 읽는 것과 같은 길)로 읽는다. bus 구독에 `StateChanged`의 `apps`(보관·되살림·지움)와 `AppViewChanged`(release 바뀜, rewind)를 더해 `rescanApps()`를 부르고, `startUp`에서도 한 번 읽는다. `callApp`은 `ctx.peek.appCallPath.call({target: {mode: "live", app, release: null}, kind: "command", name, input, caller: {kind: "person", view_session: "plugin-value:<contribution>"}}, {actor: "user"})`로 잇는다(`wiring/runs.ts`의 사람 호출과 같은 꼴). 머리 주석 "앱이 가진 plugin은 앱 wiring의 일이다"를 고친다. 근거: 계약 "앱의 보관·되살림·지움·release 바뀜에 창이 목록을 다시 읽는다"(창은 `plugins/list`를 `plugins` 변경으로 다시 읽는다).
5. **broker 길** (`packages/core/apps/permissions/broker/{notify,server}.ts`, `packages/core/main/app-supervisor/assembly.ts`). `NoticePostPort`에 `setValue(child, input)`, `NotifyService`에 `value(child, body)`를 더한다. `value`는 `tray`와 똑같이 `brokerValueInputSchema` parse → `liveOnly(child, "notify.send", {})` → `currentAccess` → `notifyGranted`를 거친 뒤에만 core에 닿는다. `server.ts`의 `BROKER_ROUTES`에 `notifyValue: "/_lophn/broker/notify/value"`와 표 한 줄을 더한다. `assembly.ts`의 `notice`에 `setTray`와 같은 꼴로 `setValue`(`asChild`로 `plugins/set_value`를 그 자식의 app credential로 부른다)를 더한다. 근거: README "앱 값은 `@lophn/cap-notify`의 `setValue`·`clearValue`이고 권한은 `notify.send`다".
6. **SDK** (`packages/sdk/cap-notify/{notify,mod}.ts`, `guide.md`). `NOTIFY_VALUE_PATH`, `ValueRequest = {contribution: string; target?: {session: string}; surface: unknown[]}`, `NotifyClient.setValue(request)`·`clearValue({contribution, target?})`와 같은 이름의 module 함수(`setTray`·`clearTray`와 같은 꼴: live mode에서만 보내고 preview·test는 아무것도 하지 않는다)를 더한다. 보내기 전에 기여 id 꼴(`^[a-z][a-z0-9-]{0,63}$`), surface가 배열인지, 16 KiB를 본다(SDK는 protocol을 import하지 못해 사본 상수다, 지금 `TRAY_TEXT_MAX`처럼). `mod.ts`에 export, `guide.md`에 선언(`plugin.contributes`의 `value` 기여)과 함께 쓰는 법 한 절. 판은 올리지 않는다(`app-declaration-release`가 올린다). 근거: 계약 "앱 값", release brief "SDK 판".
7. **앱 자격이 닿는 operation 목록** (`packages/core/apps/control.ts`). `APP_CHILD_OPERATIONS`에 `pluginsSetValue.name`을, `appsOperationPolicies()`에 `{name: pluginsSetValue.name, actors: ["machine", "app"], kind: "command"}`를 더한다(`appTraySet`과 같은 두 줄). 빠지면 앱 credential이 route에 닿지 못해 늘 `forbidden`이다(`appCredentialIssuer`의 상한).
8. **창 registry와 loader** (`packages/shell/renderer/plugins/{registry,converters,loader.tsx,slot.tsx,value-place.tsx}`).
   - `registry.ts`의 `replacePlugin(plugin, regs)`이 `owner.kind`가 `plugin`이면 `owner.plugin`, `app`이면 `owner.app`이 그 id인 등록을 갈아 끼우게 한다(id가 겹치지 않는다. 1번). `states()`는 기계 plugin만이다(보고 route가 plugin id만 받는다).
   - `converters.ts`: `APP_CONVERTERS: { [K in AppContribution["kind"]]: AppConverter<K> }`와 `AppConverterContext {app, release, name, callApp(command, input): Promise<void>}`, 앱 등록의 `render` 꼴 `AppRender {app, release, name, contribution, value?}`를 더한다. 앱 등록의 owner는 `{kind: "app", app, release}`, priority는 `admit`이 0으로 내린다.
   - `loader.tsx`: `ui` 없이 `owner.kind === "app"`이고 `state === "on"`인 entry를 import 없이 `APP_CONVERTERS`로 바꿔 `registry.replacePlugin(entry.id, regs)`에 준다. 목록에서 빠진 앱은 `replacePlugin(id, [])`로 내린다. `callApp`은 loader의 `core`로 `apps/call_tool`(`appCallTool`, 사람 자격, caller `{kind: "person", view_session: <창 id>}`)을 부른다. `KIND_SLOT`에 `tray: "shell.tray"`, `value`의 자리를 더해 실패 보고의 자리가 맞게 한다.
   - `slot.tsx`의 `itemKey`와 `value-place.tsx`의 `usePlaceItems` key가 앱 주인을 `owner.kind`가 아니라 `owner.app`으로 가르게 한다(한 자리에 앱 둘이 서면 key가 겹친다). `PluginBody`가 앱 등록의 `settings`를 `{}`로 준다.
   - `value-place.tsx`: `appValueConverter`(owner app, `render: {place}`)를 더하고 `valueConverter` 주석의 "`app-declaration`이 올린다"를 지운다. 값의 action은 이미 `plugins/action`(owner 그대로)으로 간다.
   근거: architecture `plugin.md` "slot registry"(등록의 주인에 앱과 release), 지키는 것 9(앱이 가진 plugin에는 component가 없다: 앱 등록은 lophn이 그리는 앱 화면·command·값뿐이다).
9. **오른쪽 sidebar** (`packages/shell/renderer/workspace/sidebar/{plugin-panel,sidebar-panels}.tsx`). `plugin-panel.tsx`에 `appSidebarPanelConverter`(등록 하나, `title`은 기여 `title`)를 둔다. `sidebar-panels.tsx`의 `appPanels(off, read)`와 `ScreensRead`·`AppScreens` 읽기를 지우고 `sidebarPanelsFor(ctx, off)`가 `windowSlots.resolve("shell.sidebar_panel")`의 앱 등록을 `{app, contribution}`이 `off`에 없는 것만 패널로 세운다(`kinds`는 기여의 `workspaces`, icon은 앱 icon). 패널 key는 `appPanelKey(app, contribution)` = `app:<app>:<contribution>`(옮기는 규칙에서 기여 id가 옛 화면 key라 저장된 열린 panel key가 그대로 맞는다). `AppSidebarBody`는 `app-declaration-screen`이 화면 key를 뺀 `EmbeddedView`(자리 `sidebar`, `params`는 기여의 `body.app_screen.args ?? {}`)를 import만 해서 쓴다. 앱이 꺼져 있으면 지금처럼 `useNotRunningFailure`가 "앱이 꺼져 있다"를 그린다. 근거: 계약 "기여가 서는 자리"의 `sidebar_panel`.
10. **tray** (`packages/shell/renderer/shell/tray/tray.tsx`). `trayConverter`(기여 하나 → `shell.tray` 등록 하나)를 이 file에 두고 converter 표에 올린다. `trayItems(off, order, registrations, values)`가 `windowSlots.resolve("shell.tray")`의 앱 등록을 읽어 `TrayItem`(`key: <app>:<contribution>`, `release`는 owner의 release, `size`는 기여의 `app_screen.size`, 글과 tone은 그 앱의 tray 값)을 낸다. `TrayItem.screen`은 기여 id를 들고 `PopupBody`는 `app_screen.args`를 `params`로 연다. `TrayHost`·`TraySettingsPreview`의 `screens` prop을 지운다. 이 slot의 첫 소비자다. 근거: 계약 `tray` → `shell.tray`, architecture `app-notice.md`(tray 값은 앱마다 하나).
11. **command와 단축키** (`packages/shell/renderer/commands/{window,app-keys}.ts`, `packages/shell/ipc/app-keys.ts`).
    - `window.ts`: `appCommandConverter`(`key: appKeyCommand(app, id)` = `app.<app>.<id>`, render는 `ContributedCommand` 꼴의 metadata(`context`가 없으면 `app:<app>`, `source: App: <앱 이름>`)와 `run`)를 둔다. `commandOf`가 앱 등록이면 그 metadata를 쓰고, `sync`가 `run.app_command`인 앱 등록에만 handler(`registry.register(id, (arg) => render.callApp(<command>, arg?.session === undefined ? {} : {session: arg.session}))`)를 단다. `app_page`는 지금 `keys`처럼 handler 없이 key만 묶는다(앱 page가 받는다). 근거: 계약 `command` → `shell.command`.
    - `app-keys.ts`: `AppKeyContributions`, `contributionOf`, `AppKeyDeclaration`·`ScreensRead` import를 지운다. `ownKeys`는 `app_page` 등록의 key만 page에 보낸다(`app_command` key를 page가 삼키면 창 command가 돌지 않는다). `appKeyCommand`, `createAppKeysBridge`, `useAppKeysBridge`는 그대로 둔다(`app-frame/webview-host.tsx`가 쓴다, 그 폴더는 같은 wave의 `app-declaration-components` 소유).
    - `packages/shell/ipc/app-keys.ts`: `AppKeysPayload.keys`의 주석을 "앱 page가 받는 command 기여(`run.app_page`)의 id → 지금 듣는 글"로 고친다. channel 이름은 그대로다.
12. **file 화면** (`packages/shell/renderer/editor/viewers/registry.ts`, 이 폴더의 새 file `app-file-view.tsx`). `appFileViewerConverter`가 `match`의 key마다 등록 하나(owner app)를 내고 `render.value`가 `AppFileView`다. `PluginFileView`(`plugin-file-view.tsx`, 이미 "plugin(또는 앱)"을 받는다)가 `SlotItem`으로 `{path, readOnly, file}`을 주면 `AppFileView`는 `file` 통로를 쓰지 않고 그 앱의 active `fs.read` grant(`apps/grants` 읽기)가 `path`를 덮는지 본다. 덮지 않으면 열지 않고 까닭 한 줄("이 앱은 이 file을 읽을 권한이 없다", 새 i18n key)을 그리고, 덮으면 `EmbeddedView`(자리 `panel`, `params` = `{...body.app_screen.args, path}`)를 연다. 저장 id는 `viewerIdOf`가 이미 내는 `app.<app>.<id>`다. 근거: README "뼈대를 쓰며 정한 것"(grant 밖이면 열지 못하고 까닭을 보인다, lophn이 내용을 건네는 길은 열지 않는다), 계약 `file_viewer`.
13. **설정 화면** (`packages/shell/renderer/desktop/settings/{quick-launch,keyboard,plugins}/`).
    - `quick-launch/source.ts`: `SidebarPanelPick {app, screen}`을 `ContributionPick {app, contribution}`으로 바꾸고 `picksFromValue`·`byTrayOrder`가 `contribution`을 읽는다. `quick-launch-panel.tsx`·`tray-list.tsx`의 Sidebar panels·Tray 줄이 화면 목록 대신 `windowSlots`의 `shell.sidebar_panel`·`shell.tray` 앱 등록(줄 이름은 기여 `title`)에서 선다. 기여마다 켜고 끄는 곳은 여기 그대로다. 근거: README "뼈대를 쓰며 정한 것"(Settings › Plugins에는 켜고 끄는 단추가 없고 기여마다 끄는 것은 빠른 실행 설정의 줄이다).
    - `keyboard/`: 앱 줄은 `commands.contributions()`의 `app.<app>.<id>`에서 선다(11번이 같은 id로 기여한다). 화면 선언의 `keys`를 읽는 곳이 남았으면 지운다. `app.panel:*` 줄은 `app-declaration-screen`의 것이라 건드리지 않는다.
    - `plugins/`: `owner.kind === "app"`인 entry는 앱 이름, 상태(`on`·`invalid`와 `problem` 한 줄)만 있는 줄이다. trust·untrust·켜고 끄기 단추와 설정 form을 두지 않는다(`model.ts`의 `canTrust`류가 앱 entry에 false를 낸다). `plugins-panel.tsx` 머리 주석의 "app-declaration이 같은 목록에 더한다"를 지운다. `testdata/`에 앱 entry 하나를 더해 gallery `settings-plugins` page가 그 줄을 그리게 한다(ui-design: 화면 모양은 renderer와 fake data로 고친다).
14. **사람이 고른 것과 object graph 참조** (`packages/core/config/{shell-settings,object-references}.ts`).
    - `shell-settings.ts`: `sidebarPanelsOffSetting`·`trayOffSetting`·`trayOrderSetting`의 항목을 `{app: string(1..64), contribution: string(1..128)}`로 바꾸고 설명 글을 "기여"로 고친다. `contribution`을 기여 id 꼴로 좁히지 않는 까닭: 옮긴 값은 옛 화면 key 그대로이고(README "옮기는 규칙"의 마지막 줄) 좁히면 사람의 값이 setting 검사에서 버려진다.
    - `object-references.ts`: `screenList`를 `contributionList`로 이름과 주석을 고친다(셋 그대로). 둘을 더한다: `config.shell.file_viewers.app`(`fileViewersSetting`, 값이 `app.<app>.`로 시작하는 key를 지운다. setting 선언이 export되지 않았으면 export한다)과 `config.shell.keybindings.app`(`keybindingsSetting`의 `mac`·`other`에서 `app.<app>.`로 시작하는 key를 지운다. 이미 있는 `config.shell.keybindings.app_panel`의 `app.panel:<app>:`과 겹치지 않는다: 앱 id는 `app_`로 시작한다). 다섯 모두 `on_delete: "cascade"`다. 보관에는 설정을 고치지 않는다(목록이 그 앱 entry를 빼고, 되살리면 돌아온다). 근거: 계약 "object graph 설정 참조", architecture `object-graph.md` "참조와 정책", `app-call.md` "보관한 앱과 지우기".
15. **data step `shell.app-places-contribution`** (`packages/core/main/daemon/wiring/app-plugin-steps.ts`, 새 file). `appPlacesContributionStep: DataStep`과 `appPluginStepsWiring: WiringFactory`(`name: "app-plugin-steps"`, `dataSteps: [appPlacesContributionStep]`)를 낸다. 선례는 `wiring/coding-gui-flag.ts`(settings.json을 읽고 `.tmp`에 써서 rename, 파일 mode를 지킨다)다.
    - 대상: `<data>/settings.json`의 `"shell.sidebar_panels_off"`, `"shell.tray_off"`, `"shell.tray_order"` 셋.
    - 앞: `[{"app": "app_…", "screen": "<key>"}, …]`. 뒤: `[{"app": "app_…", "contribution": "<key>"}, …]`. 항목의 다른 칸은 버리지 않고 `screen`만 `contribution`으로 이름을 바꾼다. 순서는 그대로다(`tray_order`의 순서가 사람의 것이다).
    - 이미 `contribution`이 있는 항목, 문자열 `app`·`screen`이 없는 항목, 배열이 아닌 값은 그대로 둔다(그런 값은 옛 setting 검사에서도 틀린 값이었다. 지우지 않는다). file이 없거나 JSON이 아니거나 object가 아니면 아무것도 하지 않는다. 바꿀 것이 없으면 쓰지 않는다. 그래서 두 번 돌아도 같다.
    - 단축키 override(`app.<app>.<id>`)는 id 꼴이 같아 옮기지 않는다(계약). `shell.file_viewers`의 값도 그대로다.
    - lead가 `packages/core/main/daemon/assembly.ts`의 `WIRINGS`에 `app-declaration-screen`의 `app-screen-steps` 뒤로 등록한다(README "lead가 할 일"). task 안에서 check를 통과시키려면 worker가 그 한 줄을 넣고 보고의 "등록할 것"에 적는다.
    - 개발과 확인은 `.dev-data/<id>/`의 data root로 한다. `~/.lophn`을 읽거나 쓰지 않는다.
16. **위험 test** (아래 "끝남"의 넷). test file을 더하면 `project-docs/flows/tests/<group>.yaml`에 path와 `covers`를 올린다(`write-test`).
17. **창의 부르는 곳과 test·gallery 맞추기**.
    - `packages/shell/renderer/workspace/workspace-window.tsx`: `sidebarPanelsFor(sidebarCtx, quickPrefs.sidebarPanelsOff)`, `<TrayHost off order side />`에서 `panelApps` 인자를 뺀다(두 곳). `panelApps`(`useScreensRead`)를 다른 곳(빠른 실행의 App 목록, 앱 panel 고르기)이 아직 쓰면 남긴다.
    - `packages/shell/renderer/workspace/project-settings/quick-launch-editor.tsx`: `SidebarPanelPick`과 `.screen`을 13번의 `ContributionPick`·`.contribution`으로.
    - `packages/shell/renderer/desktop/main.tsx`: `AppKeyContributions` import와 `<AppKeyContributions />` 한 줄을 지운다(앱 command는 loader가 slot registry로 올린다).
    - `packages/core/main/daemon/wiring/apps-delete_test.ts`: settings 값을 `{app, contribution}`으로 고치고 위험 test 셋째의 두 참조(`shell.file_viewers`, `shell.keybindings`의 `app.<app>.`)를 같은 표에 더한다.
    - `tools/wireframes/pages/screens/project-window.tsx`(`sidebarPanelsFor(ctx, [], null)`의 셋째 인자), `tools/wireframes/pages/screens/shell/tray-scene.tsx`, `tools/wireframes/pages/screens/shell/sidebar-app-panel.tsx`, `tools/wireframes/mock/mock-desktop.tsx`: 가짜 앱 `screens`로 tray·sidebar 앱 자리를 세우던 것을 가짜 `plugins/list`의 앱 entry(와 그것이 올린 registry 등록)로 바꾼다. 장면의 모양은 그대로다(ui-design: gallery는 renderer를 fake data로 그린다).
    - i18n: 12번 file 화면의 까닭 한 줄은 `packages/design/i18n/catalog/project.ts`의 `document.*` 옆에, 13번 앱 줄의 글(있으면)은 `packages/design/i18n/catalog/workspace-settings.ts`의 `settings.plugins.*` 옆에 key를 더한다. `project.ts`는 `app-declaration-components`도 key를 고치는 공용 file이라 key 줄만 더한다(merge 충돌은 두 쪽 key를 다 남긴다).
18. **flows** (`project-docs/flows/`, `flows` skill). `route:plugins/set_value`의 flow(area `plugins` 또는 `app-surface`의 `tray-set` 옆, outcome `set`·`cleared`·`forbidden`(앱 자격이 아님)·`invalid_input`(그 앱의 value 기여가 아님, 상한)), `flow:plugin-action`에 앱 주인 갈래 outcome(`ran`, `not_found`, `unavailable`), `flow:plugin-read`·`plugin-trust`·`plugin-enable`·`plugin-reload`에 "앱 entry는 `not_found`"를, `sdk:cap-notify/setValue`·`clearValue`의 `link:sdk`, `system:shell-app-places-contribution` flow(`areas/core-platform.yaml`의 `data-steps-apply` `uses`에 더한다), sidebar·tray·앱 key를 그리는 `ui:` flow의 steps(화면 선언 대신 slot registry), 새 test file의 `tests/*.yaml` 줄. `node tools/flows.ts check`가 통과해야 한다.

## 끝남

- `npm run check`가 통과한다. 창을 고쳤으니 `node packages/shell/renderer/build.ts`도 선다.
- `node tools/flows.ts check`가 통과한다.
- plugin 계약 lock(`packages/protocol/plugins/contract.lock.json`)이 바뀌지 않았다(`PLUGIN_CONTRACT_VERSION`도 1.0.0 그대로).
- 위험 test:
  - "앱 entry에는 다섯 종류 밖의 기여와 `component` body가 서지 않고, 못 지난 기여만 빠지고 그 entry에 `problem`이 붙는다" — `appEntryOf`의 순수 함수 test, 표로(`tab_kind`·`hook`·`component` body·같은 id 둘·맞는 기여 하나와 틀린 하나). 까닭: ledger 사본은 다시 검사하지 않아 이 함수가 창 안 slot에 서는 것의 마지막 문이다(`plugin.md` 지키는 것 9). `declaration_test.ts`에서 지운 앱 줄을 대신한다. 새 file `packages/core/plugins/host_test.ts`.
  - "앱 값과 그 단추는 그 앱 자기 것에만 닿는다: 앱 자격은 다른 앱이나 선언하지 않은 기여의 값을 쓰지 못하고, `plugins/action`은 그 기여의 `on_action.app_command`만 입력 `{target, action}`으로 부른다" — `routes_test.ts`(이미 있다)에 handler 하나와 가짜 host·가짜 `callApp`으로, 입력에서 부른 command 이름까지 이어 본다(orchestrate brief 규칙: 실행 경로는 입력부터 실행기까지). 같은 표에 "`plugins/status`·`set_enabled`·`reload`·`trust`는 앱 entry에 `not_found`"를 한 줄 둔다.
  - "앱을 지우면 다섯 설정(`shell.sidebar_panels_off`·`tray_off`·`tray_order`의 그 앱 항목, `shell.file_viewers`의 `app.<app>.` 값, `shell.keybindings`의 `app.<app>.` key)에서 그 앱 것만 빠지고 다른 앱과 내장 값은 남는다" — `apps-delete_test.ts`의 지금 settings 표에 줄을 더한다(새 test가 아니다).
  - "`shell.app-places-contribution`은 사람이 끈 것과 순서를 하나도 잃지 않고 `{app, contribution}`으로 옮기며, 두 번 돌거나 settings.json이 없거나 틀린 항목이 있어도 다른 것을 바꾸지 않는다" — 새 file `packages/core/main/daemon/wiring/app-plugin-steps_test.ts`, 임시 data root 하나에 표로.
  - 쓰지 않는 것: 앱 값 broker의 `notify.send` 판정(지금 `notify_test.ts`가 tray·widget에서 보는 같은 `notifyGranted` 길이다. 새 판정이 아니면 줄 하나만 더한다), 화면 줄·문구, registry 순서(이미 `registry_test.ts`).
- 남지 않음(모두 0줄):
  - `grep -rn "AppKeyContributions\|SidebarPanelPick\|appOnlyIssues\|MACHINE_ONLY_KINDS" packages tools tests`
  - `grep -rn "checkDeclaration([^)]*\"\(app\|machine\)\")" packages tools tests`
  - `grep -rn "app-declaration" packages/protocol/plugins packages/core/plugins packages/shell/renderer/plugins packages/shell/renderer/desktop/settings/plugins`
  - `grep -rn "places.includes(\"sidebar\")\|places.includes(\"tray\")\|app\.keys\b" packages/shell/renderer`
  - `grep -rn "screen: \"s\"\|item.screen\b\|pick.screen\b" packages/core/main/daemon/wiring/apps-delete_test.ts packages/shell/renderer/desktop/settings/quick-launch packages/shell/renderer/shell/tray packages/shell/renderer/workspace`
- 화면: `npm run wireframes`가 되고 gallery의 `settings-plugins`(앱 줄), `project-window`·`tray-scene`·`sidebar-app-panel`이 slot registry로 선 앱 panel과 tray를 그린다.

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`)
  - `packages/core/main/daemon/assembly.ts`의 `WIRINGS`에 `appPluginStepsWiring`(`app-screen-steps` 뒤).
  - `tools/check-reads.ts`의 `PUBLISHED_OUTSIDE_ROUTES`는 고칠 것이 없다(`plugin_values`·`plugins`가 이미 있다). `plugins/set_value`에 `changes`를 달았으면 적는다.
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
  - 볼 것: `appPluginSectionSchema`·`AppPluginSection`(shape가 쓰는지), `app-frame/app-views.tsx`의 `ScreensRead`·`AppScreens`·`appScreenLabel`(그 file은 `app-declaration-release` 소유다).
- 정한 것: 문서에 답이 없어 worker가 정한 것
  - 이미 정한 것:
    - 앱의 값은 앱 process가 멈춰도 남고, 보관·지움·release 바뀜에 지운다(planner): tray 값과 같다.
    - route `plugins/set_value`와 넓힌 입력(앱 id → `not_found`)(planner, 계약에 적었다).
    - 앱 entry의 `state`(지난 기여가 없으면 `invalid`), 설정 항목의 `contribution` 길이(128), `view_session` 글.
- 넘길 줄: 남의 file을 최소로 맞춘 곳
  - 없음이 기대값이다(17번의 file은 이제 소유다).
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
