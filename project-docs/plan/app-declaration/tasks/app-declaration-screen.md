# app-declaration-screen

데스크톱의 앱 화면을 하나로 만든다. 앱 workspace 탭, 앱 전용 창, 앱 panel(dock·float·전역 float), preview 탭이 선언의 `screen` 하나를 열고, 화면 key(`surface`)를 들고 있던 layout·설정·단축키를 앱 하나 단위로 옮긴다.

- 단위: app-declaration (wave 2)
- 선행: app-declaration-shape. 선언의 `screen`과 `apps/tools`의 새 칸을 읽는다.
- 소유(이 task만 고친다):
  - `packages/protocol/apps/views.ts`
  - `packages/core/apps/views/`
  - `packages/core/main/daemon/wiring/{apps,host-queue,host-queue_test}.ts`
  - `packages/core/main/daemon/wiring/app-screen-steps.ts` (새 file)
  - `packages/core/main/daemon/wiring/app-screen-steps_test.ts` (새 file)
  - `packages/core/main/daemon/wiring/apps-delete_test.ts`
  - `packages/protocol/lophn-agent/host-queue.ts`
  - `packages/shell/ipc/shortcuts_test.ts`
  - `packages/shell/main/desktop/{app-window.ts,wiring/app-views.ts}`
  - `packages/shell/renderer/workspace/{app-screen-tab.tsx,use-surface-requests.ts,model.ts}`
  - `packages/shell/renderer/workspace/kinds/{app-screen,app-preview}.tsx`
  - `packages/shell/renderer/workspace/project-settings/quick-launch.ts`
  - `packages/shell/renderer/shell/{layout-source,desk-model}.ts`
  - `packages/shell/renderer/shell/tray/tray-memory.tsx`
  - `packages/shell/renderer/apps/{source.ts,testdata/fake-apps.ts}`
  - `packages/shell/renderer/desktop/{entry.tsx,router.ts,main.tsx}`
  - `tools/wireframes/pages/screens/settings-pages.tsx`
  - `tools/wireframes/pages/screens/shell/{sidebar-app-panel,tray-scene}.tsx`
  - `tools/wireframes/pages/screens/project-float/pages.tsx`
  - `packages/cli/commands/tab.ts`
  - `packages/core/config/{shell-settings,object-references}.ts`
  - `packages/protocol/shell/keybindings.ts`
  - `packages/shell/ipc/app-frame.ts`
  - `packages/shell/main/app-frame/`
  - `packages/shell/main/workspace/`
  - `packages/shell/renderer/app-frame/`
  - `packages/shell/renderer/apps/core-source.ts`
  - `packages/shell/renderer/workspace/{app-panel-tab,app-preview-tab,workspace-window}.tsx`
  - `packages/shell/renderer/workspace/kinds/app-panel.tsx`
  - `packages/shell/renderer/workspace/project-settings/quick-launch-editor.tsx`
  - `packages/shell/renderer/workspace/sidebar/sidebar-panels.tsx`
  - `packages/shell/renderer/shell/{quick-launch,tray/tray}.tsx`
  - `packages/shell/renderer/shell/global-floats/`
  - `packages/shell/renderer/desktop/settings/{quick-launch,keyboard}/`
  - `packages/shell/renderer/desktop/dev-mock/app-space.ts`
  - `tools/wireframes/mock/mock-desktop.tsx`
- 읽을 것:
  - 계획: `project-docs/plan/app-declaration/README.md`("정한 것", "뼈대를 쓰며 정한 것")
  - roadmap: `project-docs/products/roadmap/plugin.md` 모양 1의 표(`places`의 `tab`, `panel`은 선언하지 않는다)
  - architecture: `project-docs/architecture/app-call.md`("앱 화면"), `project-docs/architecture/workspace-layout.md`(앱 workspace, 앱 전용 창, 전역 float, 빠른 실행, 저장. 문서는 layout 판을 13으로 적지만 코드는 14다), `project-docs/architecture/object-graph.md`("참조와 정책"), `project-docs/architecture/keybindings.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`, `apps`, `config`, `host-queue-interface`
- 계약:
  - 쓰는 것: `app-declaration-shape`가 내놓은 선언의 `screen {path, params?}`과 `apps/tools`의 `screen`.
  - 내놓는 것:
    - `app_views.open`: 입력의 `screen`은 자리가 `phone`(폰 화면 key)과 `card`(옛 카드 화면 key. `app-declaration-components`가 지운다)일 때만 있고, `tab`·`panel`·`sidebar`·`tray`에는 없다(있으면 `invalid_input`). 이 네 자리는 선언의 `screen`을 열고 `params`를 `screen.params`로 검사한다. 답에 `screen`(그 page를 내주는 bundle 안 폴더 이름, `screens/<dir>/`)을 더한다. shell main은 화면 byte를 이 값으로 읽는다. shell IPC(`ipc/app-frame.ts`)도 같은 규칙이다.
    - shell renderer에서 데스크톱 앱 화면을 여는 길(`AppView` 같은 component의 props)에 화면 key가 없다. 뒤 task(`app-declaration-places`의 sidebar·tray·file 화면, `app-declaration-components`의 부품)가 이 길을 쓴다.
    - 앱 panel은 앱 하나가 하나다. layout 판 15의 탭 `app_panel {app}`(`surface` 없음), 전역 float 판 5, `shell.quick_launch`의 `apps: [{app}]`와 단추 id `pin:<app>`, `shell.app_launch`의 key `<app>`, 단축키 id `app.panel:<app>`, 보관소 key `global:<app>`. object graph의 설정 참조(`config.shell.quick_launch`, `config.shell.app_launch`, `config.shell.keybindings.app_panel`)가 이 꼴을 본다.
    - data step `shell.app-panel-one-screen`(이 task의 wiring file, lead가 `WIRINGS`에 등록한다): settings.json의 세 설정과 `<data>/shell/workspaces/*.json`(판 14 → 15), `<data>/shell/global-floats.json`(판 4 → 5)을 옮긴다. 같은 앱의 surface가 여럿이면 처음 것(목록 순서, key는 정렬 순서) 하나만 남긴다.
    - `lophn tab open --preview <app> --screen <key>`의 `--screen`은 폰 화면 key만 받는다(데스크톱 화면은 하나라 고를 것이 없다). 없는 key는 `not_found`이고 글에 폰 화면 key 목록을 싣는다.

core의 view 표가 데스크톱 자리(tab, panel, sidebar, tray)를 선언의 `screen` 하나로 열고 답에 page 폴더를 싣게 한다. shell main(view 열기와 다시 묶기, 앱 전용 창, 화면 byte, annotate)이 화면 key 없이 열고, renderer의 앱 workspace 탭, 앱 panel 탭, preview 탭, 빠른 실행의 App 목록, 전역 float이 앱 하나를 단위로 다룬다. sidebar panel과 tray는 지금 읽는 길 그대로 두고 여는 호출에서 화면 key만 뺀다(그 둘을 plugin 칸으로 옮기는 것은 `app-declaration-places`다). 화면 key를 담던 layout file, 전역 float file, 설정 셋, 단축키 id를 data step으로 옮기고 object graph의 설정 참조를 새 꼴에 맞춘다. CLI `tab open`과 host queue의 preview target은 `--screen`을 폰 화면에만 쓴다. `card` 자리와 `visual.show`는 건드리지 않는다.

## 할 일

지금 모양: 화면 byte는 선언의 `path`가 아니라 화면 key로 찾는다. shell main이 `lophn-app://<label>/<key>/index.html`(`packages/shell/main/app-frame/app-protocol.ts`의 `appEntryUrl`·`parseAppUrl`)을 열고, core `apps/screen_file`(`packages/protocol/apps/calls/screen.ts`, `packages/core/apps/screens/serve.ts`의 `serveScreenFile`)이 bundle의 `screens/<key>/`에서 내준다. 이 task는 그 자리에 key 대신 page 폴더(`screens/<dir>/`의 `<dir>`)를 넣는다. `apps/screen_file`의 입력 칸 `screen`은 이름과 모양(`screenKeySchema`) 그대로 두고 폴더 이름을 싣는다(폰과 카드는 key가 곧 폴더다). 저장된 key는 다섯 군데다: layout file의 `app_panel` 탭 `surface`와 `quick`, 전역 float file, settings의 `shell.quick_launch`·`shell.app_launch`·`shell.keybindings`. sidebar·tray의 `{app, screen}` 설정 셋(`shell.sidebar_panels_off`, `shell.tray_off`, `shell.tray_order`)은 `app-declaration-places`가 옮긴다. 손대지 않는다.

1. **core view 표.** `packages/protocol/apps/views.ts`: `appViewsOpenInputSchema.screen`을 optional로 하고 refine으로 자리가 `phone`·`card`일 때만 있고 그 밖(`tab`, `panel`, `sidebar`, `tray`)에는 없게 한다(어기면 `invalid_input`). `appViewsOpenOutputSchema`에 `screen: z.string().min(1)`(page 폴더)을 더한다. `packages/core/apps/views/ports.ts`의 `ReleaseView`에 `screen?: {path; params?}`와 `phone_screens: {key; params?}[]`를 더하고 `screens`는 카드 때문에 둔다(`app-declaration-components`가 지운다). `packages/core/apps/views/table.ts`의 `checkScreen`을 자리로 가른다: 데스크톱 넷은 `declaration.screen`(없으면 `invalid_input` "the app has no desktop screen"), `phone`은 `phone_screens`의 key, `card`는 지금처럼 `screens`에서 key와 `card` 자리. params는 고른 화면의 schema로 본다. 폴더는 데스크톱이면 `screen.path`의 `^/screens/([^/]+)/index\.html$`, 폰·카드면 key다. 데스크톱 `path`가 그 꼴이 아니면(계획 전 옛 앱의 `/main` 같은 path) `unavailable`이고 글은 "release the app again with path /screens/<dir>/index.html"이다. `ViewEntry`에 폴더를 두고 `outputOf`가 싣는다. `identityOf`는 그대로다(`screen`이 없는 args도 정규화된다). `packages/core/main/daemon/wiring/apps.ts`의 `release(app, release)` port가 `screen`과 `phone_screens`를 같이 싣는다. `views_test.ts`의 fixture를 바꾼다: 데스크톱 화면은 `screen {path: "/screens/main/index.html"}` 하나, 폰은 `phone_screens`, 카드는 옛 `screens`. 근거: 계약 "`app_views.open`", README "`app_views.open`의 답이 page 폴더를 싣고".
2. **shell IPC와 main.** `packages/shell/ipc/app-frame.ts`의 `openBase.screen`과 `appViewOpenSchema`를 core와 같은 규칙으로(데스크톱 자리에 없음), `appFrameViewStateSchema.screen`은 열린 page 폴더로 둔다. `packages/shell/main/app-frame/`: `view-model.ts`의 `OPEN_KEYS`·`checkOpen`이 `screen`을 자리에 따라 받고, `binding.ts`의 `bindView`가 core 답의 `screen`(폴더)을 `target.screen`에 둔다. `registry.ts`의 `entryUrl`·`open`·`refreshEntry`·`bindGuest`·`views()`, `network-policy.ts`의 `navigationAllowed`, `app-ipc.ts`의 `senderView`, `app-protocol.ts`의 `ProtocolView.screen`은 key 대신 그 폴더를 쓴다(URL 첫 마디가 폴더다). 다시 묶기(`refreshEntry`)는 core 답의 폴더로 `target.screen`을 바꾼다(release가 바뀌면 폴더 이름도 바뀔 수 있다). `annotate.ts`는 앱 view의 `view.screen`을 폴더 대신 `null`로 보낸다(`annotationViewSchema.screen`은 nullable이고 데스크톱 화면에는 key가 없다. 저장된 annotation은 그대로 읽힌다). 앱 전용 창: `declaration-source.ts`의 `createEntryScreen`을 지우고, `packages/shell/main/desktop/app-window.ts`의 `#app-window=<app>/<release>/<screen>`를 `#app-window=<app>/<release>`로 줄이고 `packages/shell/main/desktop/wiring/app-views.ts`의 `entryScreen` dep을 뺀다(데스크톱 화면이 없는 앱은 core가 `invalid_input`으로 답한다). 이 폴더의 test(`app-protocol_test.ts`, `registry_test.ts`, `annotate_test.ts`, `app-agent_test.ts`)를 새 모양으로 고친다. 근거: 이 task 본문 "shell main(view 열기와 다시 묶기, 앱 전용 창, 화면 byte, annotate)이 화면 key 없이 연다".
3. **renderer가 여는 길.** `packages/shell/renderer/app-frame/embedded-view.tsx`의 `EmbeddedViewProps`(`AppViewOpen` 기반)에서 데스크톱 자리의 `screen`을 뺀다: `screen`은 `place`가 `phone`·`card`일 때만 받는 칸이고 keep `signature`도 그때만 싣는다. 이것이 뒤 task가 쓰는 "화면 key 없이 데스크톱 앱 화면을 여는 길"이다. `app-window.tsx`(`AppWindowProps.screen` 삭제), `machine-app-source.ts`의 `findMatchingAppPanelTab`(앱만 맞춘다), `app-views.tsx`의 `appScreenLabel`(화면 이름이 없으니 앱 이름만 남는 자리는 지운다)을 고친다. `AppScreens`에 데스크톱 화면이 있는지(`screen` 칸이 있는가)를 더하고 `coreAppScreens`가 `apps/tools`의 `screen`을 읽는다. `screens`·`keys`는 남긴다(sidebar·tray·key는 아직 그 길로 읽고 마지막 task가 지운다). `packages/shell/renderer/apps/core-source.ts`의 `screenToOpen(app, release, screen?)`은 화면 key 없이 데스크톱 화면을 열고(`place: "tab"`), key는 폰 화면에만 받는다. 근거: 계약 "renderer에서 데스크톱 앱 화면을 여는 길에 화면 key가 없다".
4. **renderer의 자리들.** 앱 panel: `workspace/kinds/app-panel.tsx`(`openPinnedAppPanel(host, pin:{app}, …)`, `fromStored`·`toStored`가 `surface`를 읽고 쓰지 않는다, 고르는 화면은 앱 목록이다), `workspace/app-panel-tab.tsx`(`PanelChoice {app, title}`, `panelScreens`는 데스크톱 화면이 있는 앱, `AppPanelTab`의 `screen` prop 삭제), `workspace/workspace-window.tsx`(`APP_PANEL` command의 arg가 `<app>`, `launchAppPanel`·`rememberFloatRect`·`quickPins`·hover 항목이 `launchKey(app)`과 `pinId({app})`). 빠른 실행: `workspace/project-settings/quick-launch-editor.tsx`, `shell/quick-launch.tsx`(`QuickPinButton`, `appPanelBindingId(pin.app)`), `desktop/settings/quick-launch/`(`source.ts`의 `launchKey = app`, `quickFromValue`가 `apps[]`의 `{app}`를 읽는다). 전역 float: `shell/global-floats/store.ts`의 `globalKey(app)` = `global:<app>`, `global-floats.tsx`의 `find(app)`·`add`. preview 탭: `workspace/app-preview-tab.tsx`는 데스크톱 화면 하나와 폰 화면 목록을 고르게 하고 폰 화면만 key로 연다. sidebar·tray: `workspace/sidebar/sidebar-panels.tsx`와 `shell/tray/tray.tsx`는 지금처럼 `screens`의 `sidebar`·`tray` 자리로 목록과 끈 것(`{app, screen}`)을 정하되 `EmbeddedView`에 `screen`을 넘기지 않는다(옛 sidebar 전용 화면이 있던 앱은 그 자리에 데스크톱 화면이 열린다. 계획 중간의 dev에서만이다). Keyboard: `desktop/settings/keyboard/model.ts`의 `appRows`가 `{app, label}`과 `appPanelBindingId(app)`을 쓰고, 모르는 `app.panel:*` id의 줄 이름은 앱 id다. dev mock과 wireframe: `desktop/dev-mock/app-space.ts`의 `mockViews`와 `screens()`, `tools/wireframes/mock/mock-desktop.tsx`의 `TabSpec.screen`과 `app_panel` 저장 꼴. 근거: 계약 "앱 panel은 앱 하나가 하나다", 이 task 본문.
5. **화면 key를 들고 다니는 나머지 file.** 앱 workspace 탭: `packages/shell/renderer/workspace/app-screen-tab.tsx`가 `screenToOpen(app, release)`의 답을 key 없이 열고(`state {screen: key}`와 `<EmbeddedView screen={…} place="tab">`의 key를 뺀다) `workspace/kinds/app-screen.tsx`를 맞춘다. preview: `workspace/kinds/app-preview.tsx`의 `fields.screen`은 폰 화면 key만이고, `workspace/use-surface-requests.ts`(253~290줄 근처)는 core preview target의 `screen`을 폰 화면 key로만 쓴다(null이면 데스크톱 화면 preview). 탭 모델: `workspace/model.ts`의 `TabItem.screen`은 폰 preview에만 남기고 앱 panel 탭에서 쓰지 않는다. 빠른 실행: `workspace/project-settings/quick-launch.ts`의 `QuickPin {app}`, `pinId = pin:<app>`, `sameQuickPin`, `quickOrder`. `packages/shell/renderer/shell/layout-source.ts`(398~412줄 근처의 quick `apps[]` 읽기)와 `shell/desk-model.ts`의 `WorkspaceQuick.apps: {app}[]`. tray: `shell/tray/tray-memory.tsx`의 `TrayPopupItem.screen`은 메모리 값이라 key 대신 앱만 둔다(tray 목록의 key는 4대로 그대로다). 앱 열기 port: `packages/shell/renderer/apps/source.ts`의 `screenToOpen`·`OpenScreen`, `apps/testdata/fake-apps.ts`. 앱 전용 창 길: `packages/shell/renderer/desktop/entry.tsx`(`appWindowRoute`), `desktop/router.ts`(`openAppWindow(app, release)`, `Route.screen` 삭제), `desktop/main.tsx`(529~543줄 근처). host queue 계약 `packages/protocol/lophn-agent/host-queue.ts`: preview target의 `screen` 주석을 "폰 화면 key. null이면 데스크톱 화면"으로 고친다(값의 schema는 그대로). test: `packages/shell/ipc/shortcuts_test.ts`의 `appPanelBindingId("app_x", "main")`을 한 인자로, `packages/core/main/daemon/wiring/apps-delete_test.ts`(670~693, 924~934줄 근처)의 `pin:A:main`·`A:main`·`app.panel:A:main`을 `pin:A`·`A`·`app.panel:A`로 바꾸고 앱을 지우면 셋이 같이 지워지는지 그대로 본다. wireframe: `tools/wireframes/pages/screens/settings-pages.tsx`(`appPanelBindingId(APP_BUDGET)`), `TabSpec.screen`을 쓰는 `tools/wireframes/pages/screens/shell/{sidebar-app-panel,tray-scene}.tsx`와 `tools/wireframes/pages/screens/project-float/pages.tsx`. 근거: 지금 코드가 이 file들에서 화면 key를 들고 다닌다(조사한 줄).
6. **단축키 id와 설정 참조.** `packages/protocol/shell/keybindings.ts`: `APP_PANEL_ID`를 `^app\.panel:([^:\s]{1,64})$`로, `appPanelBindingId(app)`, `parseBindingId`의 arg는 `<app>`, `Binding.arg`·`KeyOverrides` 주석을 고친다. `packages/core/config/shell-settings.ts`: `quickLaunchSetting.apps`를 `{app}`로, `appLaunchSetting`의 key를 앱 id로, key 상한 주석을 고친다. `packages/core/config/object-references.ts`: `pinOf`·`appPanelPrefix`의 앞자리 맞추기를 같은 값 맞추기로 바꾼다(`pin:<app>`, `app.panel:<app>`, `shell.app_launch`의 key `<app>`). 지금 `startsWith("<app>:")`이 그대로 남으면 새 id를 못 맞춰 앱을 지워도 설정이 남는다. 근거: 계약 "object graph의 설정 참조가 이 꼴을 본다", `project-docs/architecture/object-graph.md` "참조와 정책".
7. **저장 판 올리기(shell main).** `packages/shell/main/workspace/workspace-layout.ts`의 `WORKSPACE_SCHEMA_VERSION`을 15로, 머리 주석의 판을 고친다. `kinds/app-panel.ts`의 `app_panel` 탭에서 `surface`를 지운다(`{kind, key, title?, app}`). `quickSchema.apps`는 `{app}`다. 판 13 읽기(`parseLegacyV13Layout`, `workspace-layout-store.ts`)는 그대로 두되 data step(8)이 판 13 file의 앱 부분을 먼저 옮겨 두므로 같은 kind schema로 읽혀야 한다. `packages/shell/main/workspace/global-floats.ts`의 `GLOBAL_FLOATS_SCHEMA_VERSION`을 5로 올린다. `global-floats_test.ts`, `workspace-layout_test.ts`를 새 꼴로 고친다. 근거: 계약 "layout 판 15", "전역 float 판 5".
8. **data step `shell.app-panel-one-screen`**(새 file `packages/core/main/daemon/wiring/app-screen-steps.ts`): `appPanelOneScreenStep: DataStep`과 그것을 `dataSteps`에 둔 `appScreenStepsWiring: WiringFactory`(name `app-screen-steps`)를 낸다. 선례 `packages/core/main/daemon/wiring/shell-agent-tabs.ts`의 `rewrite`(ENOENT면 건너뜀, 바꿀 것이 없으면 쓰지 않음, `.tmp`에 쓰고 rename, mode 유지)와 `places-default-on.ts`(settings.json을 못 읽으면 그대로 둔다)를 따른다. 옮기는 꼴:
   - `<root>/shell/workspaces/*.json` 판 14: 모든 desk의 `tabs`, `floats[].tab`, `detached`의 탭 가운데 `kind: "app_panel"`에서 `surface`를 지운다(탭과 key는 남긴다. 같은 앱의 탭이 둘이면 둘 다 남는다: 탭 key는 이미 하나씩이고 사람이 연 탭을 지울 까닭이 없다). `quick.apps`는 `{app}`로 바꾸고 같은 앱은 처음 것 하나만, `quick.order`·`quick.hidden`의 `pin:<app>:<surface>`는 `pin:<app>`으로 바꾸고 겹치면 처음 것만 남긴다. `schema_version`을 15로 쓴다. 판 13 file은 같은 일을 하고 판을 13으로 둔다(shell main이 읽을 때 commands를 옮기며 15로 쓴다). 다른 판, JSON이 아닌 file은 건드리지 않는다.
   - `<root>/shell/global-floats.json` 판 4: `tab.kind == "app_panel"`인 float의 `surface`를 지우고 `tab.key`를 `global:<app>`로 바꾼다. 같은 앱의 float이 여럿이면 목록의 처음 것 하나만 남긴다(key가 겹치기 때문이다). 다른 kind의 float은 그대로 두고 판을 5로 쓴다.
   - `<root>/settings.json`: `shell.quick_launch`는 layout의 `quick`과 같은 규칙이다. `shell.app_launch`의 key `<app>:<surface>`는 `<app>`으로, 같은 앱이 여럿이면 key 정렬 순서의 처음 것만 남긴다. `shell.keybindings`의 `mac`·`other` 각각에서 `app.panel:<app>:<surface>` key를 `app.panel:<app>`으로, 겹치면 key 정렬 순서의 처음 것만 남긴다. 다른 key와 다른 설정은 byte 그대로다. 이 셋이 남으면 `keybindingsSetting.check`가 id를 거절해 설정 전체가 읽히지 않는다.
   - 두 번 돌려도 같다(판 15·5와 콜론 없는 id는 다시 바꾸지 않는다). ledger가 새것이어도 지우는 것은 같은 앱의 겹친 항목뿐이다(file 안의 것끼리만 보고 ledger의 앱 목록을 읽지 않는다).
   - `WIRINGS`(`packages/core/main/daemon/assembly.ts`) 등록은 lead가 한다(README "lead가 할 일": shell file을 옮기는 step 묶음 뒤, `shellAgentTabsWiring` 뒤). check가 지나려면 등록이 있어야 하므로 등록할 것에 적는다.
   - 근거: 계약 "data step `shell.app-panel-one-screen`", AGENTS.md "저장된 data의 모양이 바뀌면 같은 변경에 migration".
9. **CLI와 host queue.** `packages/cli/commands/tab.ts`의 `--screen` 도움말을 폰 화면 key만으로 고친다(57, 62줄 근처). `packages/core/main/daemon/wiring/host-queue.ts`: `TabDeps.screens`가 `apps/tools`의 `phone_screens`(1387줄 근처의 구현)를 읽고, preview target의 `screen`이 그 key에 없으면 `not_found`에 폰 화면 key 목록을 싣는다(지금 글 "no screen named X; this preview has: …"의 목록이 폰 화면이다). `screen`이 null이면 데스크톱 화면을 여는 preview 탭이다. `host-queue_test.ts`의 fake `screens`(`home`, `pocket`)와 `--screen "home"`이 ok인 case를 고친다(이제 `home`은 `not_found`). host queue 계약 file의 주석은 5에서 고친다. 근거: 계약 "`--screen`은 폰 화면 key만".
10. **test와 flows.** 새 test file `packages/core/main/daemon/wiring/app-screen-steps_test.ts`에 위험 test를 둔다. `project-docs/flows/tests/core-rest.yaml`에 그 file과 `covers`를 더한다. `app_views/open`의 실패 갈래가 바뀌므로(데스크톱 자리에 `screen`이 오면 `invalid_input`, 데스크톱 화면 없음, 옛 path의 `unavailable`) `project-docs/flows/areas/app-surface.yaml`의 그 flow outcome `when`을 고친다. `tab open`의 `--screen` 뜻이 바뀌므로 host queue preview flow의 `when`을 고친다. 고친 test file(`views_test.ts`, `host-queue_test.ts`, `global-floats_test.ts`, `workspace-layout_test.ts`)의 `note`가 화면 key를 적으면 고친다.

## 끝남

- `npm run check`가 통과한다. 화면 쪽을 건드렸으니 `node packages/shell/renderer/build.ts`와 `npm run wireframes`도 된다.
- 위험 test: "data step `shell.app-panel-one-screen`은 layout file(판 14와 13), 전역 float file, settings 셋의 앱 panel 항목을 앱 하나 단위로 옮기며 같은 앱의 첫 항목을 남기고, 다른 kind의 탭·float·다른 설정 key는 byte 그대로 두고, 다른 판·JSON이 아닌 file은 건드리지 않으며, 두 번 돌려도 같다". 한 임시 root에 file 넷을 두고 표로 본다. 옮긴 settings가 `keybindingsSetting`과 `quickLaunchSetting`·`appLaunchSetting`의 검사를 지나는 것도 같이 본다. 근거: 사람의 data root를 옮기는 규칙(`write-test` "migration"). 틀리면 사람이 단 단축키와 고정한 앱이 사라지거나 설정 전체가 거절된다.
- 위험 test: "`app_views.open`은 데스크톱 자리에 `screen`이 오면 `invalid_input`이고, 데스크톱 자리는 선언의 `screen`을 그 `params` schema로 검사해 열며 답의 `screen`이 page 폴더다". `views_test.ts`의 기존 params·자리 test(422줄 근처)를 새 규칙으로 고친다(새 test를 더하지 않는다). 근거: view 표가 앱 page에 줄 인자를 거르는 경계다.
- 남지 않음: `grep -rnE "appPanelBindingId\([^)]*,|pin:\\$\{[^}]*\}:\\$\{|global:\\$\{[^}]*\}:\\$\{|createEntryScreen|surface: z\.string" packages tools tests`가 0줄이다(`surface`는 ui surface가 아닌 앱 panel 칸만 본다. 남는 줄은 그 뜻인지 보고 적는다). `grep -rn "app\.panel:[^\"']*:[^\"']*" packages tools tests`의 남은 줄은 data step과 그 test뿐이다.
- `cd packages/mobile`은 건드리지 않는다(폰 view는 `screen` 칸을 그대로 보낸다).

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/core/main/daemon/assembly.ts`의 `WIRINGS`에 `appScreenStepsWiring`(`shellAgentTabsWiring` 뒤). 그 밖에 lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
