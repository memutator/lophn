# app-declaration

- 목표: 앱 선언을 한 번에 다시 짠다. 화면 모델(`screens[]`과 `places`)을 덜어 desktop 앱 화면을 하나로 하고, sidebar·tray·단축키를 plugin 칸으로 옮기고(계약의 앱 칸은 `sidebar_panel`, `command`, `tray`, `file_viewer`, `value` 다섯이다), `card` 자리를 앱 부품(`components[]`)으로 바꾼다.
- 재료: `project-docs/products/roadmap/plugin.md`(모양 1·2·6, 정한 것 2·19·21), `project-docs/products/roadmap/a2ui.md`("앱 부품", 정한 것 2·3, 기술 결정 7), `project-docs/architecture/{app-call,package,workspace-layout,activation}.md`, change-log `0.19/app-places-taskbar-sidebar-tray.yaml`(같은 종류의 선언 바꾸기 선례).
- 범위 밖: 폰 화면과 폰 홈 widget(앱 선언에 남는다). 기계가 가진 plugin(계획 `plugin`).
- 단위: `app-declaration`.

## 돌리기 전에

선행은 모두 main에 있다: plugin 계약의 앱 칸과 slot registry(0.23.208), surface 계약의 앱 부품 자리와 대화의 surface 줄(0.23.206), object graph(0.23.209). 계약의 앱 칸(`appPluginSectionSchema`)과 앱 부품 자리(`lophn:app:<app>` catalog, `renderApp`)는 꼴만 있고 채우는 곳이 없다. 그것을 채우는 것이 이 계획이다.

## 정한 것

- 선언의 큰 판(`@lophn/declaration`)을 한 번만 올린다. 저장된 release의 선언은 ledger step으로 옮긴다. 봉인한 bundle은 고칠 수 없어 사람의 앱은 다시 release해야 한다.
- 화면을 여럿 둔 앱은 한 화면 안의 부분으로 고친다. 자리와 인자는 열릴 때 받는다(`usePlace()`는 남는다).
- 앱이 가진 plugin은 선언뿐이다. shell 안에서 도는 code를 싣지 않는다.
- `visual.show`와 `app_card`는 surface 안의 앱 부품으로 흡수한다(surface는 `lophn ui show|update`로 올린다. 전용 tool은 없다). 저장된 메시지의 옛 `app_card`는 고쳐 쓰지 않고, 대화를 읽어 낼 때 앱 부품 하나짜리 surface로 보인다: 메시지 본문은 trigger로 못 고치는 blob이고 본문을 다시 쓴 선례가 없으며, 대화 항목은 읽을 때마다 본문에서 다시 만든다. 그 앱의 지금 release에 같은 이름의 부품이 없으면 "부품 없음"으로 보인다. (planner, 2026-11-30)
- 폰 화면은 `screens[]`에서 꺼내 선언의 폰 화면 칸으로 둔다(지금은 `places: ["phone"]`인 screen이다). `widgets[].screen`과 `runs_on`의 검사가 그 칸을 본다.
- 옛 release는 새 판에서 시작하지 못한다: 앱을 띄울 때마다 봉인한 bundle의 `declaration.json`을 검사하고, ledger step은 ledger의 사본만 고친다. 사람의 앱은 그 앱의 agent가 `migrate-sdk` 메모로 다시 release할 때까지 멈춘다("다시 release"는 사람이 roadmap에서 정했다. 앞선 `sizes` → `places` 때와 같다). 옛 선언을 읽을 때 새 모양으로 바꿔 주던 길(`upgradeDeclaration`)은 마지막 task가 지운다: 남기면 옛 앱이 계속 돌지만 선언을 고칠 때마다 옛 모양을 같이 챙겨야 하고 "옛 모양을 읽는 호환 장치를 만들지 않는다"에 어긋난다(사람, 2026-11-30 "지운다"). 다른 컴퓨터가 옛 판이면 서로의 release를 받지 못한다.
- agent 정의의 `tools`에 적힌 `visual.show`는 data step으로 뺀다(선례 `agents.tools-no-commands`).
- SDK 판을 올리는 김에 남은 것을 같이 지운다: 이슈 `extension-tool-category-left`(`@lophn/agent`), `keybindings-ext-id-space-left`.

## 순서

처음 적은 다섯(shape, core, shell, components, guide)은 가운데 셋이 같은 file 아홉 묶음을 같이 고쳐 나란히 돌 수 없었다. 선언의 type을 한 번에 바꾸면 읽는 곳 60여 군데가 같이 깨지므로 새 칸을 더해 같이 읽게 하고(늘리기) → 읽는 곳을 옮기고 → 옛 칸을 지우며 큰 판을 올린다(줄이기). 옮기기 가운데 데스크톱 화면 하나(`screen`)는 "자리"와 "부품" 둘 다와 file이 겹쳐(설정과 참조 선언, Quick launch 설정 화면, view 표, shell main의 app-frame, renderer의 app-frame) 그 둘 앞에 혼자 돈다. 나란히 도는 것은 wave 3의 둘뿐이다.

| wave | task | 선행 | 하는 일 |
|---|---|---|---|
| 1 | `app-declaration-shape` | 없음 | 선언에 `screen`, `phone_screens`, `components`, `plugin`을 더하고 옛 칸으로 쓴 선언에서도 같은 새 칸을 낸다. `apps/tools`, 폰 화면, release 준비가 새 칸을 읽는다 |
| 2 | `app-declaration-screen` | shape | 데스크톱 화면을 하나로: view 표, shell main, 탭·panel·앱 창·preview·빠른 실행·전역 float. 화면 key를 들던 layout·설정·단축키를 data step으로 옮긴다 |
| 3 | `app-declaration-places` | shape, screen | 앱이 가진 plugin: `plugins/list`의 앱 entry, 기여 다섯을 slot registry로, 앱 값과 action, 사람이 고른 것을 기여 id로 |
| 3 | `app-declaration-components` | shape, screen | 앱 부품: 앱 catalog, 검사, `component` 자리, `renderApp`, 부품의 action. `visual.show`·`app_card` 쓰기·ACP `cards`·`card` 자리를 지우고 옛 카드는 surface로 읽는다 |
| 4 | `app-declaration-release` | places, components | 옛 칸을 지우고 ledger step, `@lophn/declaration` 7.0.0과 다른 SDK 판, 메모, template·guide·skill·fixture. 남은 두 이슈 |

이 계획은 병렬 계획이지만 거의 한 줄이다: wave 1·2·4는 task가 하나씩이고 wave 3만 둘이다.

- 사람의 앱(Mahas, Masup 등)을 옮기는 것은 이 계획이 끝난 뒤 그 앱 workspace의 agent가 `migrate-sdk` 메모로 한다.

### 옮기는 규칙 (6.x 선언 → 새 모양)

`app-declaration-shape`의 `upgradeDeclaration`과 `app-declaration-release`의 ledger step이 같은 규칙을 쓴다. 옛 선언의 `screens`는 정본 json에서 key 순이다.

- `screen`: 자리에 `tab`이 있는 첫 화면, 없으면 `panel`·`sidebar`·`tray` 가운데 하나를 가진 첫 화면의 `{path, params?}`. 그런 화면이 없으면 칸이 없다. 고르지 않은 `tab`·`panel` 화면은 버린다(봉인한 bundle에는 남지만 ledger 사본에는 없다).
- `phone_screens`: 자리가 `["phone"]`인 화면마다 `{key, label, path, params?}`.
- `components`: 자리에 `card`가 있는 화면마다 `{name: key, description: label, path, props?: params}`.
- `plugin.contributes`: 자리에 `sidebar`가 있는 화면마다 `{kind: "sidebar_panel", id: key, title: label, workspaces: ["project", "home", "app"], body: {app_screen: {}}}`, `tray`가 있는 화면마다 `{kind: "tray", id: key, title: label, app_screen: {size?: tray}}`, `keys`의 항목마다 `{kind: "command", id, title, key, context?, run: {app_page: true}}`. 하나도 없으면 칸이 없다.
- `screens`와 `keys`는 지운다. `widgets`, `runs_on`, 나머지 칸은 그대로다. `declaration_hash`는 그대로다.
- 옮긴 id는 옛 key 그대로라 새 선언 검사의 id 꼴이나 겹침 규칙에 어긋날 수 있다(한 화면이 sidebar와 tray를 같이 가졌으면 두 기여가 같은 id다). ledger 사본은 다시 검사하지 않고, `plugins/list`가 기여를 다시 읽을 때 못 지난 기여만 빼고 앱 entry에 `problem`을 단다. 서는 slot이 달라 같은 id끼리 부딪히지 않는다.

### 뼈대를 쓰며 정한 것

- Settings › Plugins에는 앱이 가진 plugin이 상태만 보이는 줄로 선다(켜고 끄는 단추는 없다). 기여마다 켜고 끄는 것은 지금처럼 빠른 실행 설정의 줄에서 한다: 사람이 보던 자리를 옮기지 않는다. (planner)
- 앱의 file 화면이 앱의 `fs.read` grant 밖의 file을 받으면 열지 못하고 그 까닭을 화면에 보인다. lophn이 내용을 건네는 길은 열지 않는다: 권한 경계를 새로 내는 일이라 필요가 보일 때 따로 정한다. (planner)
- 큰 판 뒤에 옛 선언으로 봉인한 release는 시작하지 못하고, 그 앱은 "다시 release해야 한다"는 까닭을 줄에 보인다(그냥 꺼진 앱과 구분한다). 앱 agent에게는 platform note의 follow-up으로 간다. (planner)

- task는 다섯이다: 선언 모양(1) → 데스크톱 화면 하나(2) → 자리 ∥ 부품(3) → 줄이기(4). 화면 하나를 따로 둔 까닭: 자리·부품과 겹치는 file이 많고, shape에 붙이면 한 session을 넘는다.
- 늘리기는 검사기가 한다: 옛 칸으로 쓴 선언의 출력에 옮기는 규칙으로 낸 새 칸이 같이 있다. 읽는 곳마다 둘 다 읽는 함수를 두면 줄이기 task가 그 60여 군데를 다시 고쳐야 한다.
- 옛 칸과 새 칸이 같이 오면 새 칸은 옛 칸에서 낸 것과 같아야 한다: `defineApp`이 검사한 값을 core가 다시 검사한다.
- 새 칸만 쓴 선언의 출력에는 wave 3까지 `screens: []`가 있다: 읽는 곳의 type을 늘리기에서 건드리지 않으려는 것이다.
- 계획 중간에는 main에 올리지 않는다(land는 끝에 한 번): `@lophn/declaration` 6.3.0의 byte가 중간에 바뀌고 판은 마지막 task가 올린다. 계획 중간의 dev data root에 계획 전에 만든 release는 새 칸이 없으니 다시 release해서 본다.
- SDK 판과 메모는 마지막 task 하나가 올린다: 판 번호가 한 번씩만 오르고 메모 사슬이 하나다.
- 화면과 부품의 `path`는 `/screens/<dir>/index.html`이고 폴더가 서로 겹치지 않는다: 화면 byte는 bundle 안 폴더(`screens/<dir>/`)로 내주고 build(`src/screens/<dir>/main.tsx`, 폰은 `phone.tsx`)를 바꾸지 않는다.
- `app_views.open`의 답이 page 폴더를 싣고 입력의 화면 key는 `phone`에만 있다: 데스크톱 화면은 key가 없다.
- 부품 view는 지금 release를 따른다(카드처럼 판에 고정하지 않는다): 옛 `app_card`도 "그 앱의 지금 release"의 부품으로 그린다는 결정과 같은 길이다.
- 앱 file 화면은 앱 화면을 자리 `panel`에 `path` 인자로 연다: 탭 안의 앱 화면이 `panel`이고 새 자리를 만들 까닭이 없다. file은 앱이 자기 `fs.read` grant로 읽는다.
- `plugins/list`의 앱 entry id는 앱 id다: 기계 plugin id에는 `_`가 없어 겹치지 않고, 앱 slug는 이름을 바꾸면 바뀐다.
- 앱 칸은 의존 없는 선언 검사기가 본다(`@lophn/declaration`에 zod를 들이지 못한다). 이름 목록(기여 id 꼴, icon 이름, 값 자리)은 의존 없는 곳에 하나 두고 plugin 계약이 import한다. plugin 계약의 hash는 wave 3까지 바뀌지 않는다.
- ACP의 `cards` 칸은 마지막 task가 지운다: wave 3의 부품 task는 카드를 내는 곳과 그리는 길만 지우고 칸은 빈 채로 둔다. 대화 메시지의 slot이 그 schema를 props로 받아 칸을 빼면 plugin 계약의 hash가 바뀌므로, `@lophn/agent`와 plugin 계약의 판을 마지막 task가 같이 올린다(wave 3의 두 task가 계약 잠금 file을 같이 고치지 않게).
- harness의 답 글 `<a2ui>` 블록은 kit 부품만 받는다. 앱 부품은 `lophn ui show|update`로만 harness session에 선다: adapter는 run을 시작할 때 그 session의 앱 catalog를 모르고, 상태에 따라 달라지는 규칙보다 하나로 정한 규칙이 agent에게 설명하기 쉽다. (planner)
- 앱 부품의 props는 글자 그대로의 값만 받는다(data 묶기 없음): 검사가 앱이 실제로 받는 값을 본다. 묶기는 쓰임이 보일 때 연다. (planner)
- 앱의 값(배지, pill)은 앱 process가 멈춰도 남고 보관·지움·release 바뀜에 지운다(tray 값과 같다). (planner)
- 앱 command의 단축키는 지금 `keys`의 규칙(modifier가 있는 홑 타나 F키)이다: 앱 page가 맞추는 key라 글 입력을 삼키면 안 된다.
- 앱 값은 `@lophn/cap-notify`의 `setValue`·`clearValue`이고 권한은 `notify.send`다: tray 값·widget과 같은 길과 같은 권한이다.
- data step은 task마다 자기 wiring file에 둔다(`shell.app-panel-one-screen`, `shell.app-places-contribution`, `shell.keybindings-no-ext`). agent 정의의 `visual.show` 빼기(`agents.tools-no-visual`)는 선례대로 `agent-handle`의 `dataSteps`에 둔다. ledger step은 줄이기 task 하나뿐이다.
- 사람이 고른 것의 id는 옛 화면 key다(`{app, screen}` → `{app, contribution: screen}`): 옮기는 규칙의 기여 id와 같아, 앱 agent가 메모대로 id를 옛 key로 두면 끈 것과 순서가 이어진다.

## 사람이 정할 것

없다.

## lead가 할 일

- merge 때마다 `project-docs/flows/`.
- data step wiring 셋(`app-screen-steps`, `app-plugin-steps`, `keybindings-ext-step`)을 merge할 때 `packages/core/main/daemon/assembly.ts`의 `WIRINGS`에 등록한다(shell file을 옮기는 step 묶음 뒤).
- 계획 중간에 land하지 않는다("뼈대를 쓰며 정한 것").
- wave 1과 2는 한 worker가 이어서 한다(선언의 새 모양을 아는 채로 읽는 곳을 옮긴다). wave 3의 둘만 나란히 돈다. 계획 중간에는 main에 올리지 않고 끝에 한 번 e2e까지 돌려 올린다.
- 사람의 data를 옮기는 step(ledger step 하나, data step 넷)은 `.dev-data`로만 돌려 본다. 올라간 뒤 사람의 앱은 다시 release할 때까지 멈추고, 계약 1.x로 쓴 기계 plugin은 계약 판을 올리고 다시 승인할 때까지 꺼진다. change-log의 `checklist`에 둘 다 "해야:"로 적는다.
- 끝났을 때: `architecture/app-call.md`(앱 화면), `workspace-layout.md`(자리. layout 판은 지금 문서의 13이 아니라 코드의 14에서 15로 간다), `acp.md`(card 항목), `package.md`(선언 판), `ui-surface.md`와 `plugin.md`의 "열린 것"(이 계획이 채운다고 적힌 줄). change-log 항목. `schema-steps.lock.json`.
