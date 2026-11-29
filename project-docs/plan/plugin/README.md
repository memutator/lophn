# plugin

- 목표: plugin을 연다. 기계가 가진 plugin의 몸과 slot registry를 깔고, 더하는 자리와 값만 내는 자리를 열고, 대화 화면을 slot으로 다시 조립하고, hook과 harness 붙이기를 연다.
- 재료: `project-docs/products/roadmap/plugin.md`(정한 것 1~28, 모양 1~10, "실제 쓰임 조사", "다른 roadmap과 맞닿는 곳"), `project-docs/architecture/{extension,event,harness-gui,terminal-agent,approval,workspace-layout,agent-chat}.md`.
- 범위 밖: shell 자체(창 배치, desk, float, 접힘), lophn이 만든 상자를 고치거나 갈아 끼우기, 폰, 받아 오는 길, agent에게 tool 주기, `@me` package 합치기. 앱 선언의 plugin 칸은 계획 `app-declaration`.
- 단위: `plugin`(몸과 registry), `plugin-places`(더하는 자리와 값만 내는 자리), `plugin-conversation`(대화 화면), `plugin-hook`, `plugin-harness`.

## 정한 것

roadmap의 "정한 것"을 따른다. 이 계획에서 더 정한 것:

- plugin 선언의 꼴은 wave 1에서 두 주인(앱, 기계)이 같이 쓰게 고정한다. `app-declaration`이 그것을 앱 선언에 싣는다.
- 값만 내는 자리(session 줄 배지, 대화 화면의 단추·card·pill·상태 줄)는 계획 `a2ui`의 renderer와 catalog를 쓴다. 자리마다 쓸 수 있는 부품을 좁힌다.
- composer의 첨부 source는 `@` 언급(`roadmap/at-mention.md`)이 구현된 뒤에 연다. 이 계획의 task로 두지 않는다.
- harness 붙이기의 확인은 내장 antigravity를 새 계약 위로 옮기는 것과 녹화로 답하는 가짜 ACP harness plugin 둘로 한다(roadmap 정한 것 28).

## 순서

| wave | task | 하는 일 |
|---|---|---|
| 1 | `plugin-contract` | 계약: plugin 선언의 꼴(기여의 종류와 칸, 설정 값, 계약 판), slot registry의 등록 꼴과 slot의 꼴 다섯, 실패 한 줄의 꼴(`contract | plugin | host`) |
| 2 | `plugin-body` | core: 기계가 가진 plugin의 발견(`<data>/plugins/<id>/`), hash 승인, 켜고 끄기, backend 자식 process, 상태·실패·log를 읽는 route와 CLI |
| 2 | `plugin-registry` | renderer: slot registry, component를 창에 싣고 plugin 하나만 바꿔 끼우기, 넘어지면 내장으로, 경계의 값을 두 방향 다 검사 |
| 2 | `plugin-settings-list` | 설정 화면의 plugin 목록(켜고 끔, 상태 한 줄), 선언한 설정 값의 form |
| 3 | `plugin-places-panels` | 오른쪽 sidebar panel 목록, 탭 kind, 창 command를 registry로 옮기고 plugin이 더하게 한다 |
| 3 | `plugin-places-files` | file을 여는 화면: 내장 viewer를 등록으로, 여럿이면 고르기와 기억 |
| 3 | `plugin-places-sidebar-view` | 왼쪽 sidebar 머리의 보기 dropdown, plugin이 주는 묶는 기준과 순서 |
| 3 | `plugin-places-session-row` | session 줄 배지(값)와 줄 menu 항목(command에 보이는 자리) |
| 3 | `plugin-hook-points` | hook 셋(session 열기 앞, turn 시작 앞, tool 앞), 기한과 실패 정책, 한 일의 기록 |
| 3 | `plugin-events` | 기계가 가진 plugin의 backend가 `lophn` event를 듣는 길 |
| 4 | `plugin-conversation-rows` | 대화 화면 재조립: 메시지 줄, tool 줄, surface 줄을 key로 고르는 slot으로 |
| 4 | `plugin-conversation-frame` | 대화 화면 재조립: 머리 단추, 입력창 위 card, composer pill, 상태 줄 |
| 4 | `plugin-harness-registry` | 닫힌 enum(터미널 표, GUI adapter, runtime)을 등록으로: protocol id를 열고 core의 harness registry, core·coding-agent·CLI hook이 그것을 읽게 |
| 4 | `plugin-harness-registry-messages` | GUI adapter 계약을 메시지(`harness.ts`)로 적고 내장 다섯을 core 안 loopback으로 그 위에 |
| 4 | `plugin-harness-registry-screens` | renderer, shell main, 폰, gallery가 내장 표 대신 `coding_agents/list`를 읽게 |
| 5 | `plugin-harness-load` | plugin process가 adapter 계약을 채우는 길, ACP helper, 가짜 ACP harness plugin으로 확인 |
| 5 | `plugin-authoring` | agent가 slot을 읽는 길, plugin을 쓰는 내장 skill, 계약이 바뀔 때의 옮기는 메모 check |

- wave 3의 `plugin-places-session-row`는 계획 `a2ui`의 `a2ui-web-renderer`가 main에 올라간 뒤 연다(배지를 그 renderer로 그린다). 같은 file을 고치는 `plugin-places-sidebar-view`와 command의 자리를 정하는 `plugin-places-panels` 뒤다.
- wave 4의 `plugin-conversation-*`는 계획 `a2ui`의 wave 4가 main에 올라간 뒤 연다. `plugin-conversation-frame`은 `plugin-places-session-row` 뒤다(값 자리의 부품을 같이 쓴다).
- wave 5는 `plugin-harness-load` 다음에 `plugin-authoring`이 차례로 돈다.
- `plugin-conversation-rows`는 `plugin-conversation-frame` 뒤다: plugin이 받는 session 값(`SlotSession`)은 frame이 소유한 `AgentView`에서만 만들 수 있어 frame이 `conversation/slot-session.ts`로 내놓고 rows가 읽는다. rows는 registry chain이 `item.role` 대신 ACP 항목의 `actor`를 보게 고친다.
- (앞서 적은 것) 둘이 같은 file(대화 화면)을 고친다. 두 task는 소유를 폴더로 가른다(`message-list`·`activity`·`thread` / `header`·`dock`·`composer`·`status-view`).
- wave 4의 `plugin-harness-registry`는 `a2ui-harness-blocks`가 main에 올라간 뒤 연다(adapter가 내는 조각이 계약에 든다).
- `plugin-events`는 계획 `lophn-events`의 wave 1(이름 목록) 뒤에 연다.

## 다른 계획과

- `plugin-contract`는 어느 계획에도 기대지 않는다. `plugin-body`의 "앱이 사라지면" 쪽은 없다(앱이 가진 plugin은 `app-declaration`).
- `app-declaration`은 wave 1(선언의 꼴)과 `plugin-places-panels`(panel과 command의 registry) 뒤에 선다. 그 계획은 아직 열지 않았으므로 중간 land는 하지 않는다(사람, 2026-11-29, planner가 전함). land는 다른 계획이 이 계획의 것을 기다릴 때나 계획 끝에 한다. 중간 land를 꼭 해야 하면 `LOPHN_LAND_SKIP_E2E=1 land.sh plugin`(e2e 없이)으로 하고 마지막 land만 e2e까지 돈다. 다른 계획의 land가 도는 동안 worker는 셋까지만 돌린다.
- `object-graph`와 같은 file을 고치는 곳: `workspace-window.tsx`, `shell/left-sidebar*.ts(x)`, `shell/main/workspace/kinds/`, `run-loop/prepare.ts`, `wiring/harness.ts`, `terminal-agents/`. `lophn-events-window`도 `workspace-window.tsx`를 고친다. `status.py ready`가 도는 task와 겹치면 내지 않는다.

## 사람이 정할 것

없다.

## lead가 할 일

- merge 때마다 `project-docs/flows/`(route, CLI, 내장 skill), 등록 file. `boundary-catalog.yaml`의 낡은 `extension-api`·`shell-extension`을 plugin으로 바꾼다.
- 뼈대를 쓰며 정한 것: 계약 1판에서 plugin backend는 lophn route를 부르지 못한다. harness agent의 tool 앞 hook은 열지 않는다. `session.opening`의 결과는 그 session 동안 고정한다. 설정 값 선언은 기계가 가진 plugin만이다. 고른 sidebar 보기는 sidebar 열림과 같은 길(`localStorage`, 창이 같이 쓰고 다시 띄워도 남는다)로 기억한다. 화면 task(설정의 plugin 목록, 보기 dropdown, 배지)는 wireframe이 없어 gallery page를 먼저 그린다.
- 살을 채우며 정한 것: lophn agent의 run loop는 다른 process라 hook을 route(`plugins/hook`, runtime만 부른다)로 묻는다. plugin을 끈 것이 다른 상태보다 앞선다(꺼져 있으면 아무것도 싣지 않는다). panel과 탭의 icon은 lophn이 가진 이름 목록에서 고르고, harness의 icon만 plugin 폴더의 SVG를 `<img>`로 그린다. 기여를 등록으로 바꾸는 것은 registry의 loader가 종류마다 converter로 한다. 승인한 hash와 backend를 읽는 사이의 틈은 알려진 한계다.
- `wiring/plugins.ts`에는 `plugin-hook-points`와 `plugin-events`가 한 줄씩 더한다. merge 때 둘 다 남긴다.
- 화면이 읽는 harness 목록(`coding_agents/list`)은 기계의 `EventClient`를 key로 한 module 값(`parts/harnesses/use-harnesses.tsx`의 WeakMap)에 둔다. 창 registry처럼 "전역 mutable 상태를 두지 않는다"의 예외로 받았다: 그 기계의 `MachineData`로 옮기는 것이 맞지만 그 file들이 이 계획의 소유가 아니었다.
- `plugin-harness-registry`는 셋으로 나눴다(닫힌 이름 16개가 102 file 511줄에 쓰인다). 닫힌 type은 이름을 두고 string id가 되어 type만 쓰는 곳 40여 file은 고치지 않는다. `-messages`와 `-screens`는 `plugin-harness-registry` 뒤이고 서로 기대지 않는다. `plugin-harness-load`는 `-messages` 뒤다. wave 5와 harness brief는 살을 채웠다. conversation 두 brief는 `a2ui` wave 4가 main에 올라간 뒤 채운다.
- 살을 채우며 정한 것(harness·authoring): plugin harness id는 `plugin.<plugin>.<기여 id>`이고 켜진 plugin만 등록한다. harness icon은 `coding_agents/list`에 SVG data URL로 실어 `<img>`로만 그린다(다른 컴퓨터의 session도 data로 icon을 받는다, roadmap 모양 6. 계약 brief의 `lophn-shell://` 주소 안을 버렸다). backend는 승인한 내용의 사본(`<data root>/plugin-copies/<id>/<sha256>/`)에서 돈다(이슈 `plugin-backend-import-after-hash`). Home의 agent가 `<data root>/plugins/`에 쓸 수 있다(plugin을 쓰는 것은 agent이고 승인 전에는 아무것도 돌지 않는다). plugin을 고칠 때마다 hash가 바뀌어 사람이 다시 승인한다(roadmap 모양 2, skill이 이것을 알린다). 계약 바뀜은 `protocol/plugins/contract.lock.json`(판과 schema hash)과 `plugin-<x.y.z>.md` 메모를 sdk notes check가 본다.
- wave 4를 열기 전에 `a2ui`가 main에 올라갔는지 본다. 안 올라갔으면 wave 4의 다른 task만 연다.
- 끝났을 때: `architecture/extension.md`를 plugin 문서로 다시 쓰고 `event.md`(hook 비목표), `harness-gui.md`(계약과 등록), `agent-chat.md`(slot)를 고친다. `PRODUCT.md` 2절의 "extension이라는 개념을 두지 않는다"는 사람이 고치는 문서라 제안만 한다. `sdk-note`(내장 skill이 는다). change-log 항목.
