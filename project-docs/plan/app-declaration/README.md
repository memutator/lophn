# app-declaration

- 목표: 앱 선언을 한 번에 다시 짠다. 화면 모델(`screens[]`과 `places`)을 덜어 앱 화면을 하나로 하고, sidebar·tray·단축키·첨부 source를 plugin 칸으로 옮기고, `card` 자리를 앱 부품(`components[]`)으로 바꾼다.
- 재료: `project-docs/products/roadmap/plugin.md`(모양 1·2·6, 정한 것 2·19·21), `project-docs/products/roadmap/a2ui.md`("앱 부품", 정한 것 2·3, 기술 결정 7), `project-docs/architecture/{app-call,package,workspace-layout,activation}.md`, change-log `0.19/app-places-taskbar-sidebar-tray.yaml`(같은 종류의 선언 바꾸기 선례).
- 범위 밖: 폰 화면과 폰 홈 widget(앱 선언에 남는다). 기계가 가진 plugin(계획 `plugin`).
- 단위: `app-declaration`.

## 돌리기 전에

세 계획의 것이 main에 있어야 한다.

- `plugin`의 wave 1(plugin 선언의 꼴)과 `plugin-places-panels`(panel과 command의 registry).
- `a2ui`의 wave 1(surface 계약의 앱 부품 자리)과 wave 3(대화의 surface 줄).
- `object-graph`의 wave 0(선언과 실행). "앱을 보관하면 기여를 내리고 지우면 사람이 고른 것까지 지운다"(roadmap 모양 2의 표)를 그 선언으로 적는다.

## 정한 것

- 선언의 큰 판(`@lophn/declaration`)을 한 번만 올린다. 저장된 release의 선언은 ledger step으로 옮긴다. 봉인한 bundle은 고칠 수 없어 사람의 앱은 다시 release해야 한다.
- 화면을 여럿 둔 앱은 한 화면 안의 부분으로 고친다. 자리와 인자는 열릴 때 받는다(`usePlace()`는 남는다).
- 앱이 가진 plugin은 선언뿐이다. shell 안에서 도는 code를 싣지 않는다.
- `visual.show`와 `app_card`는 `ui.show`와 surface 안의 앱 부품으로 흡수하고, 옛 `app_card`는 migration으로 앱 부품 하나짜리 surface가 된다.

## 순서

| wave | task | 하는 일 |
|---|---|---|
| 1 | `app-declaration-shape` | 계약: 새 선언의 꼴(화면 하나, `components[]`, plugin 칸), 옛 선언을 옮기는 규칙 |
| 2 | `app-declaration-core` | release 준비와 검사, ledger step, 앱 호출·view 표가 새 선언을 읽기, object graph에 수명 선언 |
| 2 | `app-declaration-shell` | shell이 plugin 칸에서 sidebar·tray·command를 읽기, 어느 앱이든 탭과 panel로 열기 |
| 2 | `app-declaration-components` | 앱 부품의 build와 surface 안에 끼우기(앱 view binding), `app_card` migration, `visual.show` 흡수 |
| 3 | `app-declaration-guide` | 앱 template, SDK guide, 내장 skill(`new-app`, `design-app`), `sdk-note`와 `migrate-sdk` 메모, `lophn.supported_from` |

- 사람의 앱(Mahas, Masup 등)을 옮기는 것은 이 계획이 끝난 뒤 그 앱 workspace의 agent가 `migrate-sdk` 메모로 한다.

## 사람이 정할 것

없다.

## lead가 할 일

- merge 때마다 `project-docs/flows/`.
- 끝났을 때: `architecture/app-call.md`(앱 화면), `workspace-layout.md`(자리), `acp.md`(card 항목), `package.md`(선언 판). change-log 항목. `schema-steps.lock.json`.
