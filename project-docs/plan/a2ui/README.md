# a2ui

- 목표: agent가 대화 안에 A2UI surface를 짜서 보이고, 사람이 그 화면으로 답한다. desktop과 폰에서 그린다.
- 재료: `project-docs/products/roadmap/a2ui.md`(정한 것 1~6, 기술 결정 1~7, "다른 roadmap과 맞닿는 곳"), `project-docs/architecture/{acp,agent-chat,ui-kit,phone-screen,harness-gui}.md`.
- 범위 밖: 앱 부품(`components[]`)과 `card` 자리 없애기, `app_card`를 surface로 옮기기(계획 `app-declaration`). agent가 쓴 code를 실행하는 surface, 바깥 A2UI agent와 잇기, 질문 카드를 surface로 바꾸기.
- 단위: `a2ui`(계약과 core), `a2ui-web`, `a2ui-phone`, `a2ui-harness`.

## 정한 것

roadmap의 "정한 것"과 "기술 결정"을 따른다. 이 계획에서 더 정한 것:

- renderer와 catalog는 대화 화면에 묶지 않는다: 해석기와 부품 짝은 대화 component 밖에 두고 catalog는 "어느 부품을 허락하나"를 인자로 받는다. 계획 `plugin`의 값만 내는 자리가 같은 renderer를 쓴다.
- surface를 올리는 입구는 CLI `lophn ui show|update` 하나다(lead, a2ui-tools 중). lophn agent는 따로 된 tool 없이 `lophn` tool로 그 명령을 부른다(`lophn browser`와 같다). tool `ui.show`를 따로 두면 CLI 명령의 tool 이름과 부딪히고, 손으로 쓴 입력 schema가 `--input`보다 model에게 주는 것이 없었다.
- 첫 판의 surface에는 kit 부품만 선다. 앱 부품 자리는 계약에 적어 두고 `app-declaration`이 채운다. 그때까지 `visual.show`와 `app_card`는 그대로 둔다.

## 순서

| wave | task | 하는 일 |
|---|---|---|
| 1 | `a2ui-contract` | 계약: A2UI v1.0 wire schema와 해석기(평평한 목록 → tree, 값 묶기, 기본 함수), kit catalog(기본 18개와 표·chart·상태 표시·diff), message part `ui_surface`, ACP 항목과 action 입력 |
| 2 | `a2ui-core` | surface의 저장(ledger 표)과 검사, action을 사람 메시지로 받기, ACP로 내기 |
| 2 | `a2ui-tools` | `ui.show`·`ui.update`와 CLI `lophn ui`, workspace prompt의 catalog 설명, harness skill |
| 2 | `a2ui-web-renderer` | `@lophn/ui` 부품 짝과 renderer(대화 밖에서도 쓰는 꼴) |
| 2 | `a2ui-phone-kit` | 폰 kit에 없는 부품(표를 markdown의 view에서 꺼냄, chart를 SVG로, 탭, slider, 날짜 입력 등)과 폰 renderer |
| 3 | `a2ui-web-conversation` | desktop 대화에 surface 줄, 단추의 action을 사람 메시지로, 답한 판 잠그기 |
| 3 | `a2ui-phone-conversation` | 폰 대화에 surface 줄과 action |
| 3 | `a2ui-harness-blocks` | harness GUI: 답 글의 `<a2ui>` 블록을 surface로 |
| 4 | `a2ui-harness-widget` | agy의 `<agent-embed>`를 widget 줄로(봉한 view, 품은 Tailwind file). desktop 대화와 폰 대화에 그 줄 |

- `a2ui-phone-*`는 `packages/mobile`이라 `npm run check` 밖이다. 그 폴더의 typecheck와 test를 brief의 끝남에 넣는다.

## 다른 계획과

- 어느 계획에도 기대지 않고 시작한다.
- `plugin`의 대화 화면 재조립과 harness 등록은 이 계획의 wave 4가 main에 올라간 뒤 연다(같은 file이다).
- `plugin`의 session 줄 배지는 `a2ui-web-renderer`가 main에 올라간 뒤 연다. 그래서 **이 계획은 wave마다 main에 올린다**(중간 land).
- `@lophn/agent`의 판을 세 task가 올린다(`a2ui-contract`, `agent-memory-entries`, `lophn-events-guide`. 지금 1.22.0). 먼저 main에 올라간 쪽이 1.23.0이고, 뒤에 올리는 쪽은 land 앞에 다음 판으로 고친다(메모 file 이름, pin, lock).
- `plugin-hook-points`도 `protocol/lophn-agent/input-tags.ts`에 한 줄을 더한다.
- `app-declaration`은 wave 1의 계약(앱 부품 자리) 뒤에 선다.

## 사람이 정할 것

없다.

## lead가 할 일

- merge 때마다 `project-docs/flows/`(tool, CLI, ACP 입력).
- wave 2와 wave 4가 끝날 때마다 `land.sh`로 main에 올린다(다른 계획이 기다린다). 중간 land(wave 2)는 e2e 없이 `LOPHN_LAND_SKIP_E2E=1 project-docs/plan/tools/lead/land.sh a2ui`로 올리고, 계획의 마지막 land(wave 4)는 e2e까지 돈다(사람, 2026-11-29, planner가 전함: land 네 번이 main에서 이미 깨진 OAuth test와 과부하 timeout으로 떨어졌다). 이 env는 lead session에서 사람이 직접 허락한다. land를 기다리는 동안 다음 wave worker는 띄우고, plan branch에 합치는 것만 land 뒤에 한다. 다른 계획의 land가 도는 동안 worker는 셋까지다. `tests/e2e/oauth_test.ts`가 rebase에서 충돌하면 main의 것을 받는다.
- 뼈대를 쓰며 정한 것: `lophn ui`를 harness가 부를 때의 신원은 `lophn browser`가 하는 대로 따른다. Video·AudioPlayer는 첫 판에 한 줄 대신 보이기다. action 메시지는 줄에 선 동안 고치지 못한다. rewind로 가려진 surface는 더 고치거나 답할 수 없다. surface 줄은 wireframe이 없어 renderer task가 gallery page를 먼저 그린다.
- 끝났을 때: `architecture/`에 surface 문서를 새로 쓰고 `acp.md`, `ui-kit.md`(kit catalog), `phone-screen.md`, `harness-gui.md`를 고친다. `sdk-note`(agent 지침이 바뀐다). change-log 항목.
