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
- 옛 release는 새 판에서 시작하지 못한다: 앱을 띄울 때마다 봉인한 bundle의 `declaration.json`을 검사하고, ledger step은 ledger의 사본만 고친다. 사람의 앱은 그 앱의 agent가 `migrate-sdk` 메모로 다시 release할 때까지 멈춘다("다시 release"는 사람이 roadmap에서 정했다. 앞선 `sizes` → `places` 때와 같다). 다른 컴퓨터가 옛 판이면 서로의 release를 받지 못한다.
- agent 정의의 `tools`에 적힌 `visual.show`는 data step으로 뺀다(선례 `agents.tools-no-commands`).
- SDK 판을 올리는 김에 남은 것을 같이 지운다: 이슈 `extension-tool-category-left`(`@lophn/agent`), `keybindings-ext-id-space-left`.

## 순서

task는 다시 나눈다(brief를 쓸 때 정한다). 처음 적은 다섯(shape, core, shell, components, guide)은 가운데 셋이 같은 file 아홉 묶음을 같이 고쳐(view 표, release 준비와 build, `apps/tools` 읽기, app-frame의 자리 type, 설정과 참조 선언, plugin 목록 route, renderer의 plugin loader, schema step 등록, flows와 i18n) 나란히 돌 수 없다. 선언의 type을 한 번에 바꾸면 읽는 곳 60여 군데가 같이 깨지므로, 새 칸을 더해 같이 읽게 하고(늘리기) → 읽는 곳을 옮기고 → 옛 칸을 지우며 큰 판을 올리는(줄이기) 순서로 나눈다. 나란히 돌 수 있는 것은 가운데(옮기기)의 "자리"(sidebar·tray·command를 plugin 칸으로)와 "부품"(`components[]`, surface에 끼우기) 둘이다.

- 사람의 앱(Mahas, Masup 등)을 옮기는 것은 이 계획이 끝난 뒤 그 앱 workspace의 agent가 `migrate-sdk` 메모로 한다.

## 사람이 정할 것

없다.

## lead가 할 일

- merge 때마다 `project-docs/flows/`.
- 끝났을 때: `architecture/app-call.md`(앱 화면), `workspace-layout.md`(자리), `acp.md`(card 항목), `package.md`(선언 판), `ui-surface.md`와 `plugin.md`의 "열린 것"(이 계획이 채운다고 적힌 줄). change-log 항목. `schema-steps.lock.json`.
