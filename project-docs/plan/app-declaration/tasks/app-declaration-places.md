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
    - object graph 설정 참조: 지금 셋에 둘을 더한다. `shell.file_viewers`의 값 `app.<app>.<id>`와 `shell.keybindings`의 `app.<app>.` key는 앱을 지우면 같이 지운다. 보관에는 설정을 고치지 않는다(목록이 그 앱 entry를 빼서 기여가 내려가고, 되살리면 그대로 돌아온다).

core `plugins/host`가 앱 entry를 만들고 `plugins/list`·값·action이 앱 주인을 받게 한다(지금 `owner: {kind: "machine"}`만 내고 앱 주인 action은 `not_found`다). 앱 값을 내는 SDK 함수와 broker 길을 더한다. 창의 loader가 `ui` 없는 앱 entry도 converter에 넣고, converter 표가 앱 기여 다섯을 받아 registry(이미 앱 주인을 안다)에 올린다. `shell.tray` slot의 첫 소비자를 tray가 되게 한다. 오른쪽 sidebar의 `appPanels`, tray의 `trayItems`, 앱 key(`commands/app-keys.ts`)가 선언의 자리와 `keys`를 직접 읽던 길을 지우고 slot registry를 읽는다. Quick launch의 Sidebar panels·Tray 줄과 Keyboard의 앱 줄이 기여 id를 쓰고, Settings의 plugin 목록에 앱 entry가 앱 이름으로 선다(켜고 끄는 단추는 두지 않는다. 기여마다 끄는 곳은 지금 Quick launch 줄이다). 의존 없는 선언 검사가 앱 칸을 보므로 `checkDeclaration`의 앱 주인 갈래는 지운다. plugin 계약 판은 올리지 않는다(앱 칸은 `@lophn/declaration` 판을 따른다).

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
