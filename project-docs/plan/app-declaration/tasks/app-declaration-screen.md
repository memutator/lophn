# app-declaration-screen

데스크톱의 앱 화면을 하나로 만든다. 앱 workspace 탭, 앱 전용 창, 앱 panel(dock·float·전역 float), preview 탭이 선언의 `screen` 하나를 열고, 화면 key(`surface`)를 들고 있던 layout·설정·단축키를 앱 하나 단위로 옮긴다.

- 단위: app-declaration (wave 2)
- 선행: app-declaration-shape. 선언의 `screen`과 `apps/tools`의 새 칸을 읽는다.
- 소유(이 task만 고친다):
  - `packages/protocol/apps/views.ts`
  - `packages/core/apps/views/`
  - `packages/core/main/daemon/wiring/{apps,host-queue,host-queue_test}.ts`
  - `packages/core/main/daemon/wiring/app-screen-steps.ts` (새 file)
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
