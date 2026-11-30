# plugin: lophn 자체를 넓히는 단위

상태: 로드맵. 2026-11-29 사람이 방향을 냈고 planner가 harness 조사와 코드 조사로 정리했다. 단계 1·2·4·5·6과 따로 둘(`lophn` event, theme), 뒤(기계가 가진 plugin의 event 듣기)는 main에 있다(0.23.205 theme, 0.23.207 lophn-events, 0.23.208 plugin. 지금 모양은 `architecture/plugin.md`와 change-log 항목이 적는다). **남은 것은 단계 3(앱 선언 다시 짜기, 계획 `project-docs/plan/app-declaration/`)과 composer의 첨부 source(`roadmap/at-mention.md`로 옮겨 `@` 언급과 같이 세웠다)다.** 아래 "지금 코드"와 "모양"은 계획을 열기 전의 글이라 구현하며 바뀐 곳이 있다. 큰 갈래는 사람이 정했다("정한 것"에 사람이라고 적은 것). "(agent)"라고 적은 것은 planner가 정한 것이다. 사람이 정할 것은 남지 않았다. **`roadmap/object-graph.md`의 단계 1을 먼저 한다**(사람, 2026-11-29): 앱이 가진 plugin의 수명(모양 2의 표)이 그 module의 선언이 된다. 일은 여섯 갈래로 나뉘어 따로 계획할 수 있다("단계").
배경 문서: `project-docs/PRODUCT.md`, `project-docs/architecture/{event,extension,app-call,workspace-layout,terminal-agent}.md`, `project-docs/products/roadmap/{app-place,app-sdk,tool-extension}.md`. 비교: `../harness-lab/_report/desktop-extensibility/`(9종), `../harness-lab/_report/hook-architecture/`.

## 사람의 말 (원문)

2026-11-29:

> 새로운 로드맵을 열고 싶어 Plugin에 대한 거고
> 아마 우리도 event를 다루는 게 있으니까 그것도 좀 활용하면 될 거 같고
> 일단 ../harness-lab/_report/desktop-extensibility 에 대해서 읽고 오면 좋을 거 같아

planner가 "plugin을 새 단위로 두지 않고 lophn을 넓히는 앱으로 둔다"를 추천했을 때:

> 일단 App 과 Plugin을 분리하는 방향이 맞다고 생각해

plugin의 일에 "agent가 쓰는 것"을 넣었을 때:

> plugin이 agent가 쓰는 것이라는 게 뭔 말이야? 지금도 app command, skill 조합으로 app도 agent가 쓰는데?

Paseo의 provider plugin(ACP를 말하는 새 harness를 `registerProvider` 한 번과 작은 변환 함수로 붙이는 예제)을 설명했을 때:

> 오 그 방식 좋은데?

앱 화면을 놓는 자리(sidebar, tray)는 앱에 남긴다고 했을 때:

> 일단 앱이 플러그인을 소유할 수 있도록 해야할 거 같아 메모 같은 앱은 사이드 바에 넣거나 트레이에 넣거나 가능하니까
> 그리고 그런 것도 이제 플러그인의 모양으로 바꿔야할 거 같고
> 플러그인은 멀티 머신 간에도 공유 가능하다고 봐야할 지 모르겠네

대화 화면에서 값만 내는 자리(단추, pill, 상태)는 열고 메시지 줄·tool 줄을 다시 그리는 것은 열지 않는다고 했을 때:

> 그런 것도 다 넣고 싶은데 dsh는 완전 그냥 탈바꿈도 가능하던데

component로 바꾼 화면은 desktop 창에만 서고 폰에는 가지 않는다고 했을 때:

> 굳이 플러그인이 모바일에서도 같이 돌 필요는 없는 거 같아, 어짜피 주요 작업 환경은 데스크탑이고 사용자가 만든 모바일 앱은 지금도 돌 수 있으니까

ACP를 말하는 harness만 plugin으로 붙이고 자기 protocol을 쓰는 harness의 GUI adapter는 열지 않는다고 했을 때:

> 장기적으로 제품에게 좋은 방향을 고려했을 때는 gui adapter도 plugin으로 여는 게 좋지 않나

기계 사이 정책:

> 플러그인의 멀티 머신간 동기화 정책은 어떻게 할까? 앱이 가진 플러그인은 기본적으로 같이 쓰고, 머신이 가진 플러그인은 굳이 동기화를 안 하는 게 맞는 거 같거든? 왜냐면 옛날에도 정했던 사항인데 크롬이 가진 뭐 그런 것들은 머신이 가지고 있거든 ,
> 그리고 화면 없는 vmi 같은데서는 화면을 쓰는 plugin을 따로 동기화 할 이유도 없으니까

event:

> 그리고 plugin이 쓸 수 있는 event가 얼마나 돼??
> 이런 거 가능한가 shell  이 열릴 때 event 를  calendar app이 구독해서 그 앱이 home에다 lophn agent에게 일정 보고하는 세션을 연다던가

event 목록을 쓰는 곳이 정해질 때 하나씩 연다고 했을 때:

> event 목록을 그냥 많이 열어주는 게 좋지 않나? 지금 너무 좁은 거 같은데 지금 로픈이 가지고 있는 event 목록에 대해서 좀 알려줘봐

안에서 정의된 70종 가운데 "일어난 일"을 밖에 연다고 했을 때:

> lophn 안의 event 자체도 더 넓힐 수도 있을 거 같은데

관측:

> 그렇게하고 관측성은 어떻게하지? mods, plugin을 제공하는 제품들은 좀 뭐랄까 메타적인 관측 도구를 제시하나? 사용자가 플러그인을 계약 대로 잘못 만들었을 수도 있고 그냥 그 플러그인 코드 내에서 버그가 날 수도 있고, 아니면 제품 자체의 버그일 수도 있고 그런 에러에 대한 책임을 구분하는거라든가

모양:

> 근데 dsh 방식대로 하면 우리 lophn을 글래스피즘? 혹은 뭐 사이버펑크 테마로 만든다거나 그런 것도 가능해져?

유지보수 값(slot과 adapter 계약을 열면 lophn이 고칠 때마다 plugin이 깨질 수 있다고 했을 때):

> 그 말은 이제 우리가 harness gui plugin을 업데이트했는데 그걸 쓰고 있던 유저의 플러그인이 깨질 수 있다는거고
> 유저의 플러그인을 유지보수하는 비용을 그 유저의 토큰에 전가하는 꼴이 된다는거네?
> 근데 확장성을 제공한다면 그 플러그인의 유지보수 비용 자체가 발생한다는 건 결국에 피할 수 없는 거 아니야?
> 근데 agent 시대에서 개발을 모르는 유저라하더라도 사실상 매우 싼 값으로 가능한거고
> 우리는 skill, tool 따위로 정확하고 최대한 토큰  효율적으로 마이그레이션 하는 그런 방식을 제공하면 되는 거고 (지금도 관련된 기반이 있긴함, 개선은 이후에 하고)

theme을 색 밖으로 넓히는가:

> theme 넓힌다, 그럼 그걸 preset으로 저장해두고 원래대로 돌아오거나, 그것도 가능하고 lophn agent가 개발해줄 수 있는 것도 맞지?

남은 셋(처음 붙일 harness, hook, slot을 어디까지)을 다시 풀었을 때:

> hook도 열고 싶은데
> 무슨 사이드 바를 말하는거야? 지금도 side bar는 app. sidebar 나 app tray 같은 걸로 열어주잖아
> 그리고 그건 점진적으로 가능하지? 창 틀까지 가는 건 ? 그냥 slot 형태로 재조립하는 일이 추가만 되는거지 뭐 의존성이나 전제에서 걸리는 건 없지 제한된 범위로 출발했다고 필요에  의해 언제든지 좀 열 수 있는 그런 느낌인가?

앱이 가진 plugin의 수명:

> 그리고 하나 궁금한 게 앱이 가지고 있는 플러그인이 있는데 앱이 비활성(아카이브드) 되거나 삭제되면 플러그인은 그런 cascade 정책은 어떻게되지?

a2ui roadmap의 "앱 화면 체계를 어디까지 덜어 내나"가 정해져야 앱 선언의 모양이 나온다고 했을 때:

> 일단 screen 모델은 덜어내고 싶은 게 맞음, 쓸모가 없는 거 같음 어짜피 tray, sidebar는 plugin으로 옮길 자리기도 하니까

`@me` package(앱이 낸 code 조각)를 plugin과 따로 둘지 합칠지:

> package/me 는 plugin 하고 상관 없이 둘까? 이것도 plugin으로 흡수 시킬까

planner가 따로 두는 것을 추천했을 때:

> 오케이 안 합친다

후보로 미뤄 둔 자리(file을 여는 화면, Settings 화면, session 줄 배지와 창 머리 단추, panel 안쪽·왼쪽 sidebar·창 배치)를 다른 제품의 실제 plugin이 무엇에 쓰는지 조사한 뒤. 왼쪽 sidebar는 "보기를 dropdown으로 골라 바꾸고, plugin은 묶는 기준과 순서를 준다"를 추천했다:

> 그거 하자 그리고 file을 여느 화면도 하고 창 머리 단추 , panel 안쪽, 창 배치는 뭔 말이야?

창 머리 단추, panel 안쪽, 창 배치가 무엇인지 듣고:

> 근까 그럼 우리 shell 자체를 바꿀 수 있게 한다는거지? 근데 난 이건 좀 반대인게 우리는 완전 좀 독자적인 desk, float, minimized 이런 개념들이 있어섯 여기까지는 필요 없는 거 같고 상자를 등록하는 건 두고 우리가 만든 상자 자체를 고치는 건 보류하자

남은 추천 셋(session 줄 배지를 연다, session 줄의 오른쪽 클릭 menu 항목을 넣는다, plugin의 설정은 화면 대신 값 선언으로)에:

> session 줄 배지, session 줄 menu 항목 연다 , plugin 설정 추천대로

구현 계획을 세우려던 참에:

> 아아아 잠시만 혹시 그 컴포저에서 +로 context 첨부하고 그거 span으로 바꾸는 그건 기여 지점 있나?

## 무엇인가

다른 제품에서 plugin은 "그 제품 자체를 넓히는 단위"다: 화면의 자리에 무언가를 꽂고, 제품 안에서 일어나는 일을 듣거나 끼어들고, agent가 쓰는 것(tool, provider)을 더한다. lophn에서 사용자의 도메인은 앱이 담는다(`PRODUCT.md` 2절). plugin은 그 반대쪽, lophn의 화면과 lophn에서 일어나는 일을 사람이 자기에게 맞게 넓히는 단위다. 앱과 다른 단위로 둔다(사람, 2026-11-29).

plugin은 "lophn에 꽂는 것의 선언"이다. 주인이 둘이다: 앱이 가진 plugin(메모 앱이 sidebar와 tray에 꽂힌다)과 기계가 가진 plugin(새 harness, 대화 화면을 바꾸는 component). 지금 앱 선언이 직접 하는 sidebar·tray 꽂기도 plugin의 모양으로 옮긴다(사람, 2026-11-29).

plugin은 대화 화면의 부분을 바꾼다: 메시지 줄과 tool 줄을 다시 그린다(사람, 2026-11-29). 그러려면 대화 화면이 plugin과 같은 길(slot)로 조립돼 있어야 한다(모양 4). shell 자체는 열지 않는다: 창의 배치와 desk, float, 접힘은 lophn의 것이고, 내장 상자(sidebar panel, 탭)는 plugin이 옆에 더할 뿐 고치거나 갈아 끼우지 않는다(사람, 2026-11-29).

lophn의 plugin이 하는 일은 셋이다: lophn 화면에 꽂기, lophn에서 일어나는 일을 듣기, lophn이 모르는 harness를 붙이기. 다른 제품의 plugin이 하는 또 하나의 일(agent에게 tool을 주기)은 lophn에서 plugin의 일이 아니다. agent가 쓰는 것은 앱의 command와 skill, 로컬 tool, MCP가 이미 준다.

## 이미 정한 것 (이 roadmap이 딛거나 뒤집는 것)

| 언제 | 누가 | 무엇 | 이 roadmap에서 |
|---|---|---|---|
| 2026-11-07 | 사람 | extension이라는 사용자 개념을 두지 않는다. sidebar panel, tray, 전역 float는 앱이 채우고 lophn은 자리와 hook만 더한다(change-log `0.19/app-places-taskbar-sidebar-tray.yaml`, `roadmap/app-place.md:23`) | **뒤집는다**(사람, 2026-11-29). sidebar·tray에 꽂는 것은 앱이 가진 plugin의 일이 된다(모양 1) |
| 2026-11-10 | 사람 | 앱 event를 연다. event는 일이 일어난 뒤의 알림이고 core는 답을 기다리지 않는다. 버린 길: 저장하는 event, hook(시작 전에 막기)(change-log `0.23/app-events.yaml`, `architecture/event.md` 비목표) | event의 약속은 딛는다. "hook을 두지 않는다"는 **뒤집는다**(사람, 2026-11-29, 모양 9) |
| 2026-11-10 | agent | hook은 쓰는 예가 생기면 `turn.starting` 하나부터 연다(`roadmap/app-sdk.md` 하지 않는 것) | 연다(모양 9). 첫 지점에 `turn.starting`이 든다 |
| 2026-11-21 | 사람 | System Extension(manifest, CJS entry, `contributes`의 commands·keybindings·tools)을 전부 걷어냈다. 쓴 곳이 내장 둘(`harness`, `harness-gui`)뿐이었고 extension tool은 실제 사용자가 없었다(commit `d4dc068e2`, change-log `0.23/local-tools.yaml`) | 되살리지 않는다. 그것은 본체 기능을 따로 켜는 층이었고 사람이 만들어 꽂는 단위가 아니었다. 같은 실패(쓰는 곳 없이 만들기)를 피하려고 첫 사용자를 먼저 정한다 |
| — | — | 앱 마켓을 열지 않는다(`PRODUCT.md:29,97`) | 그대로. plugin도 받아 오는 길을 만들지 않는다 |
| — | — | "lophn이 따로 extension이라는 개념을 두는 것은 아니다"(`PRODUCT.md:27`) | 계획이 land될 때 고친다 |

## 지금 코드 (main `cd98340bf`, 제품 판 0.23.201)

**지금 lophn을 넓히는 일은 앱이 겸한다.** 비교한 제품의 plugin 단위가 가진 장치(선언, 따로 도는 process, 격리된 화면, 뒤 알림 event)는 앱에 있고, plugin이 다시 쓸 재료다.

- 선언: `lophn.ts`, 칸 17개(`packages/protocol/apps/declaration/types.ts:298-316`). `screens`, `commands`, `events`, `subscriptions`, `keys`, `widgets`, `skills`, `permissions`, `runs_on` 등.
- 도는 곳: 앱마다 따로 도는 process와 격리된 `<webview>` 화면. 폰에서도 돈다(`runs_on`).
- 화면 자리 6개: `tab | panel | card | sidebar | tray | phone`(`types.ts:24`). 모두 "앱 화면 하나를 통째로 그리는 자리"다. 예외 하나: tray 항목의 값은 앱이 `setTray`로 짧은 글과 tone만 내고 shell이 그린다(`packages/protocol/apps/tray.ts:12-19`).
- agent에게 주는 것: 공개 command(`lophn <slug> <command>`), 앱이 싣는 skill. 창 command와 단축키는 앱 `keys`가 command registry에 `app.<app>.<id>`로 오른다(`packages/shell/renderer/commands/app-keys.ts:20-47`).
- 쓰고 고치는 loop: 앱 workspace의 session이 짓고, preview, release 검사, activation, 앱 log, rewind.

**앱이 듣는 lophn의 일은 8개뿐이다.** core가 `lophn` source로 내는 앱 event:

- `session.started|running|waiting|idle|ended`(`packages/protocol/lophn-agent/session-lifecycle.ts:13-19`, 터미널 탭의 coding agent 포함)
- `worktree.changed`(`packages/protocol/apps/events.ts:113-121`)
- `call.settled`(보낸 앱에만), `data.changed`(그 앱에만)

받는 길은 앱 process `subscribe`, 앱 화면 `useEvent`, event로 도는 job, `lophn monitor --event`, workflow flow의 `onEvent`다. job과 monitor는 `lophn` source에서 session 5개만 받는다(`packages/core/jobs/commands.ts:150`, `packages/core/lophn-agent/waits/commands.ts:64`).

**Bus에는 훨씬 많은 일이 흐르지만 화면만 받는다.** agent event 20개(`packages/protocol/events/agent.ts:236-262`: turn 시작·끝, tool call 시작·끝, 권한 물음, 질문, compact, 메시지), 남지 않는 event 29개(`events/transient.ts:359-391`), Ledger event 21개. Gateway `watch`는 사람 token만 붙는다(`GATEWAY_ACTORS = ["user"]`).

**shell의 자리는 앱 화면 자리 밖에서는 닫혀 있다.**

- 탭 kind 18개는 정적 목록이다(`packages/shell/renderer/workspace/kinds/registry.ts:26-44`). 앱은 `appScreen`, `appPanel` kind로만 들어간다.
- 오른쪽 sidebar는 내장 7개 뒤에 앱 `sidebar` 화면이 붙는다(`workspace/sidebar/sidebar-panels.tsx`). 왼쪽 sidebar, session 줄, 창 머리, composer, 대화 줄에는 앱이 꽂을 자리가 없다.
- Settings 구역 12개, palette 묶음 6개, composer `/` 내장 14개는 정적이다. `/` 메뉴에는 앱 묶음이 있다(`conversation/slash-menu/types.ts:27-32`).

**하위 harness에는 lophn이 hook을 심는다(반대 방향).** harness 25개 가운데 24개에 관찰 hook을 놓고(`packages/protocol/coding-agent/harness-adapter.ts`), 신호 9종(`hook-signal.ts:7-17`)을 받아 `TerminalAgentSignaled`와 `session.*`로 낸다. harness adapter와 GUI adapter 5개(`packages/core/harness-gui/`)는 코드에 고정이다.

**대화 화면은 하나이고 닫혀 있다.** lophn agent의 대화와 harness GUI(`<harness> gui`)가 같은 화면(`packages/shell/renderer/conversation/`)을 쓴다. 부분은 머리(`header/`), 메시지 줄(`message-list/`), tool 줄과 file 수정 card(`activity/`), 물음 card(`approval-card/`, `question-card/`, `input-request-card/`), 입력창 위 dock(`dock/`: 도는 일, plan, goal, 기다림), composer(`composer/`: 첨부, model·effort·mode 고르기, `/` 메뉴), 아래 상태 줄(`status-view/`)이다. 밖에서 들어오는 것은 둘뿐이다: 답 안의 앱 카드(`card` 자리, agent가 `visual.show`로 연다)와 `/` 메뉴의 묶음(앱, harness, skill, MCP, 사람 명령 file).

**shell 화면의 등록은 셋으로 흩어져 있다.** 탭 kind(`workspace/kinds/registry.ts`, 18개, 밖에서 못 올린다), 오른쪽 sidebar panel 목록(`workspace/sidebar/sidebar-panels.tsx`), 창 command registry(`commands/registry.ts`, `contribute()`). 화면 안쪽(대화의 줄, composer, 머리)은 등록 없이 component가 서로를 직접 import한다. renderer는 esbuild로 묶고(`packages/shell/renderer/build.ts`), 창은 `sandbox: true`, `contextIsolation: true`다(`packages/shell/main/desktop/security.ts`).

**harness를 아는 곳은 셋이고 모두 코드에 고정이다.**

- 터미널 탭에서 알아보고 hook을 심는 표 `HARNESS_ADAPTERS`(25개). 한 칸이 거의 data다: 이름, 명령, hook file의 자리와 꼴(7가지), harness event 이름을 신호 9종으로 옮기는 표, session id와 이름을 읽는 칸, resume 인자.
- GUI adapter 5개(`packages/core/harness-gui/`). claude·codex·opencode·omp는 각 CLI 자신의 경계를 써서 file 하나가 3,200~4,200줄이다. ACP를 말하는 antigravity만 얇다: 함께 쓰는 ACP client(`harness-gui/acp-client/`: 전송, runtime, projector)에 그 harness의 방언(`antigravity-dialect.ts`)을 끼운 141줄짜리 wrapper다.
- agent 정의의 runtime으로 고르는 harness 5개(`packages/protocol/lophn-agent/agent-values.ts:140-146`).

새 harness를 붙이려면 이 표와 file을 고쳐 본체 새 판을 낸다.

**file로 더하는 다른 단위**: 로컬 tool(`tools/*.ts`, 3층, `(realpath, sha256)` 신뢰), skill(6층), MCP(3층), agent 정의(`agents/<id>.md`), theme(`themes/<id>.json`), keybinding 설정. 이것들을 한데 묶어 켜고 끄는 단위는 없다.

## 조사 (2026-11-25·28, `../harness-lab/_report/desktop-extensibility/`)

9종(Claude Desktop, DSH, Orca, Paseo, Happy, herdr, T3 Code, GooeyPi, Emdash). 조사는 실행 없이 소스를 읽었다.

- **plugin 단위는 같다.** 폴더 하나, 선언 file 하나(`paseo-plugin.json`, `orca-plugin.json`, `herdr-plugin.toml`), 기여는 data로 선언한다. backend 코드는 plugin마다 따로 도는 process다(Paseo `fork`, Orca Node worker, herdr 자식 process).
- **화면은 두 길로 갈린다.** shell과 같은 JS realm에서 직접 그리기(DSH slot 131개, Paseo 자리 18개: 표현력이 가장 크고 sandbox가 없다)와 격리된 그릇(Orca `<webview>`, Claude의 숨은 iframe이 tree만 돌려주기, Happy artifact, T3 iframe). 폰과 같이 쓰는 제품(Paseo, Claude)은 DOM을 열지 않고 선언이나 React Native로 좁힌다.
- **작은 자리는 값만 받고 host가 그린다.** Paseo의 머리 단추·composer pill·줄 배지, Claude의 12 primitive, herdr의 `$token` 규칙, Orca의 39 component. 화면 전체를 넘기는 자리(탭, panel, sidebar)와 구분한다.
- **event는 뒤 알림이 대부분이고 replay가 없다.** Paseo lifecycle 14개 가운데 9개가 기다리지 않는 관찰이다(workspace 생성·보관, agent 생성·닫힘·보관, turn 앞·뒤, 권한 앞·뒤). herdr는 26개 가운데 잦은 4개를 뺀 22개를 뒤 알림으로 준다. Orca event 5개.
- **막거나 고치는 hook은 적고 기한이 있다.** Paseo 4개(workspace·worktree·agent 만들기 앞, agent 열기 앞에 env·tool·MCP·system prompt 넣기), Orca 8개(plugin마다 2초, 실패하면 기본은 건너뜀). Orca의 tool 앞 hook이 실제로 막는 곳은 로컬 Claude Code뿐이다.
- **넘어져도 본체가 선다.** 자리마다 error boundary와 기본 화면으로 돌아가기(DSH, Paseo), worker 다시 띄우기(Orca). Emdash는 boundary가 맨 위 하나라 여는 일을 미뤘다.
- **AI가 쓰게 하려면 loop를 닫는다**: 계약 읽기, 돌려 보고 되받기(screenshot, log), 한 번에 되돌리기. DSH는 실행 중 임시로 정의하는 tool을 버리고 오래 남는 묶음과 undo로 갔다.
- **이름만 있는 plugin**: Happy는 slot·plugin·worklet을 문서와 type으로만 두고 배선하지 않았다. T3·Happy는 shell을 닫고 대화 안 앱과 theme만 열었다.
- **multi-harness에서 plugin은 세 층을 가리킨다**: host 앱의 plugin, 하위 harness에 심는 hook, 하위 harness의 skill·MCP를 관리하는 화면.

lophn을 같은 표에 놓으면: 격리된 그릇에서 도는 앱(Happy·T3·Orca frame 쪽), 뒤 알림 event 8개, 하위 harness hook 심기(관찰만), AI loop는 앱에 대해 갖춤(release, 앱 log, rewind).

## 실제 쓰임 조사 (2026-11-29)

후보로 미뤄 둔 자리를 다른 제품의 plugin이 실제로 무엇에 쓰는지 봤다. 본 것: Paseo의 예제 26개와 내장 16개, Orca의 예제 6개와 template 10종, DSH의 `ui-*` package와 시제품, herdr와 Claude Code의 내장, 그리고 공개 목록(Paseo registry의 앞 40개, GitHub topic `paseo-plugin` 223개와 `herdr-plugin` 2,274개 가운데 40개씩)의 한 줄 설명. 공개 목록은 설명만 읽었고 code를 보지 않았다.

| 자리 | 실제 쓰임 |
|---|---|
| file을 여는 화면 | 문서와 미디어를 더 잘 보기다: PDF, Markdown 편집기와 접히는 목차, 영상·그림·HTML 미리 보기, 그림에 표시하기, markdown ticket을 kanban으로. 편집기는 드물다. DSH는 viewer 8개(html, markdown, xlsx·csv·tsv, pdf, office, 그림, code, 글)를 내장으로 싣고 사람이 dropdown으로 바꾼다 |
| Settings 화면 | plugin의 부속이다. Orca는 값의 종류만 선언받아 자기가 그리고, DSH의 시제품은 Settings가 아니라 plugin 목록의 그 plugin 상세에 둔다. 공개 목록에 설정 화면을 내세운 plugin은 없다 |
| 줄 배지, 머리·발의 항목 | 가장 넓게 쓰인다. 사용량과 한도(composer 위의 남은 한도, 풀리는 시각, turn의 속도, 비용), 상태(답을 기다림, 실패, 예약된 작업, GitHub 상태), host의 CPU·메모리. DSH는 session 줄의 오른쪽 클릭 menu에도 항목을 올린다(Markdown으로 내보내기, 다른 앱으로 열기) |
| 내장 화면 바꾸기 | 왼쪽 목록을 자기 방식으로 다시 묶기(할 일별, 부모-자식, label 폴더, 활동 순)와 대화 줄 꾸미기(card 모양, turn 접기) 둘에 몰린다. slot 131개를 가진 DSH에서도 내장 밖이 내장 화면을 가린 예는 둘뿐이고, AI에게 plugin을 만들게 할 때는 놓을 자리를 셋(오른쪽 sidebar 탭, 대화 옆 page, 왼쪽 sidebar 진입 하나)으로만 허락하며 "sidebar를 바꾸지 말라"고 적는다. 창 배치를 바꾸는 plugin은 어디에도 없었다 |

이 넷 밖이 더 많다: 새 harness와 provider, theme(Paseo registry에 Obsidian에서 옮긴 것만 59개), 바깥 서비스 panel(GitHub, Linear, kanban), 일하는 방식 돕기.

## 모양 (추천)

### 1. 가르는 선과 주인

앱과 plugin은 종류가 다른 것이 아니라 맡는 면이 다르다.

| | 앱 | plugin |
|---|---|---|
| 무엇인가 | software: data, 업무 규칙, command, 화면 | lophn에 꽂는 것의 선언 |
| 화면 | 격리된 화면을 갖는다. 사람이나 agent가 열 때 뜬다(`tab`, `panel`, `card`, `phone`) | lophn의 slot에 서는 것을 적는다: 앱 화면, 값, shell 안에서 도는 component |
| agent에게 | 공개 command와 skill을 준다 | 주지 않는다 |
| data | DB, file, 기계 사이 sync | 없다 |

- **앱이 가진 plugin**: 앱 선언 안의 plugin 칸이다. "sidebar panel로 선다(이 인자로 연다)", "tray에 선다(값은 이렇게)"를 적는다. 화면은 앱에 하나뿐이라 화면을 고르지 않는다. 꽂히는 화면과 값은 그 앱의 것이다. 메모 앱은 앱(메모 data, command, 화면)이고, sidebar와 tray에 서는 것은 그 앱의 plugin이다.
- **기계가 가진 plugin**: 폴더 하나다. lophn 자체를 바꾸는 것을 싣는다: 내장 화면의 부분을 바꾸거나 더하는 component, 새 harness, event 듣기.
- 그리는 길이 둘이다. 앱 화면은 격리된 webview에서 돌고 자기 data를 보인다(앱이 가진 plugin이 slot에 세운다). component는 shell 화면 안에서 돌고 내장 부분을 바꾼다(모양 4). csv를 표로 여는 것은 어느 길로도 된다: data가 없으니 component 하나가 가볍다.
- 두 주인이 같은 선언 꼴(꽂는 자리의 이름과 칸)을 쓴다. 설정 화면의 plugin 목록도 하나다.

앱 선언에서 화면 모델(`screens[]`과 `places`)을 덜어 낸다(사람, 2026-11-29). 앱 화면은 하나이고, 어디에 서는지는 앱 선언의 화면 칸이 아니라 plugin 칸과 여는 쪽이 정한다.

| 지금 | 덜어 낸 뒤 |
|---|---|
| `screens[]`: 화면 여럿, 화면마다 `places`를 고른다 | 앱 화면은 하나다(입구 하나). 열릴 때 자리와 인자를 받아 맞춘다(지금도 `usePlace()`로 받는다). 앱 안의 다른 부분은 인자로 연다 |
| `places`의 `tab`, `panel` | 선언하지 않는다. 어느 앱이든 탭과 panel로 열 수 있다 |
| `places`의 `sidebar`, `tray`와 `screens[].tray` | plugin 칸의 기여다: 자리, 이름, 열 때 줄 인자, tray면 값(사람, 2026-11-29) |
| `places`의 `card` | 없앤다. 대화 안은 앱 부품이 맡는다(`roadmap/a2ui.md`의 `components[]`) |
| `keys`(창 command와 단축키) | plugin 칸의 command 기여(agent: 같은 선으로 본다) |
| `places`의 `phone`과 `widgets`(폰 홈 화면) | 앱에 남는다. 폰 화면은 build가 달라 따로다 |

- 이 변경은 `roadmap/a2ui.md`의 "앱 화면 체계를 어디까지 덜어 내나"(그 문서의 A안: 앱 화면은 하나)와 같은 일이다. 두 roadmap의 앱 선언 변경을 하나로 묶어 한 번에 한다: 화면 모델 덜기, plugin 칸, 앱 부품.
- 앱 선언의 꼴이 바뀐다. `@lophn/declaration` 큰 판을 올리고, 저장된 release의 선언은 ledger step으로 옮긴다. 봉인한 bundle은 고칠 수 없어 사람의 앱은 다시 release해야 한다(`sizes`→`places` 때와 같다, 0.19). 화면을 여럿 둔 앱은 한 화면 안의 부분으로 고쳐야 한다.
- 2026-11-07의 "화면은 인자를 받는 앱의 부분, 자리는 lophn이 정함"(`roadmap/app-place.md`)에서 "자리는 화면마다 선언한다"만 버린다. 인자로 부분을 여는 것과 화면이 지금 자리를 아는 것은 남는다.

### 2. plugin의 몸

- 선언에 기여를 data로 적는다. shell과 설정 화면은 코드를 돌리지 않고 선언만 읽어 무엇이 꽂히는지 안다.
- 켜고 끄기는 사람이 한다. 앱이 가진 plugin은 기여마다(지금 `shell.sidebar_panels_off`, `shell.tray_off`가 하는 일), 기계가 가진 plugin은 plugin 하나가 단위다.
- **앱이 가진 plugin**: 앱 release에 봉인되어 activation, rewind를 같이 탄다. 따로 믿음을 묻지 않는다. 코드는 앱 process다.
- **기계가 가진 plugin**: 그 기계의 data root에 폴더로 있다(`<data>/plugins/<id>/`). workspace마다의 층은 두지 않는다(창과 harness는 workspace의 것이 아니라 기계의 것이다). 코드는 두 곳에서 돈다: component는 shell 창 안에서, backend(harness 방언, event 듣기)는 core가 띄우는 자식 process에서. 믿음은 로컬 tool의 길을 쓴다(내용의 hash를 사람이 한 번 승인, 바뀌면 다시 묻는다, `architecture/local-tool.md`).

앱이 가진 plugin은 앱의 상태를 따른다(agent). 따로 사는 것이 아니라 그 앱 active release의 선언이기 때문이다. 지금 앱의 규칙(`architecture/app-call.md` "보관한 앱과 지우기")에 그대로 얹는다.

| 앱의 상태 | plugin의 기여 | 사람이 고른 것(켜고 끔, tray 순서, 바꾼 단축키) |
|---|---|---|
| 꺼져 있음, crash로 멈춤 | 자리는 남고 "앱이 꺼져 있다"를 보인다(지금 sidebar panel과 같다) | 남는다 |
| 보관(archived) | 모두 내린다: sidebar panel, tray 항목, command와 단축키. 열려 있던 화면은 닫힌다(지금의 `lost: app_archived`) | 남는다. 되살리면 그대로 돌아온다 |
| 지움 | 모두 내린다 | 같이 지운다. 앱을 지우는 Tx와 shell의 정리(`AppRemoved`)에 싣는다 |
| 새 release가 기여를 뺌 | 그 기여만 내린다. rewind로 release가 돌아가면 다시 선다 | 남는다 |

- 보관을 "내리되 기억한다"로 두는 까닭: 보관은 되살릴 수 있는 걸음이고(지움은 보관 다음의 사람만 하는 걸음이다), 지금도 보관한 앱은 agent에게 없는 앱이지만 사람에게는 남아 있다.
- 앱이 가진 plugin은 hook을 걸지 못하므로(모양 9) 앱을 보관하거나 지워서 agent의 일이 막히는 일은 없다.
- 반대쪽은 따라가지 않는다. 기계가 가진 plugin이 어떤 앱의 command에 기대고 있을 때 그 앱을 보관하면, plugin은 남고 그 호출이 "없는 앱"으로 실패해 기록된다(모양 7). lophn이 plugin을 같이 끄지 않는다.

### 3. plugin이 닿는 곳

- **화면 자리**: 앱 화면을 lophn의 자리에 세운다. 지금 있는 sidebar panel, tray popup.
- **plugin의 설정**(사람, 2026-11-29): plugin이 설정 화면을 그리지 않는다. 선언에 설정 값(글, 수, 켜고 끔, 고르기)을 적으면 lophn이 설정 화면의 plugin 목록에서 그 plugin 밑에 form으로 그린다(Orca와 DSH의 꼴). 값은 plugin이 읽고, 바뀌면 알림을 받는다.
- **composer의 첨부 source**: plugin이 대화에 붙일 수 있는 것의 종류를 하나 더한다(Paseo `addAttachmentSource`, 예제는 Linear issue).
  - 지금 붙일 수 있는 것은 file과 그림뿐이다(`packages/shell/renderer/conversation/attachments.ts`). 글 속 칩과 후보 읽기는 `roadmap/at-mention.md`(2026-11-13, 구현 전)가 설계했다: `text` block의 `mentions` 범위, 후보를 묻는 읽기 `mentions(query)`, 입력칸을 CodeMirror로 바꾸고 칩을 widget으로.
  - source가 주는 것은 둘이다. 찾기(친 글 → 후보의 이름과 한 줄 설명)와 내용 가져오기(고른 것 → agent에게 실을 글). menu, 검색 칸, 칩, 보내기는 lophn이 그린다.
  - 앱이 가진 plugin은 두 가지를 앱 command 둘로 가리킨다(선언만으로 된다). 기계가 가진 plugin은 backend process의 함수로 답한다.
  - 가져온 내용은 사람의 말이 아니라 data로 싣는다(앱 command의 결과와 같은 취급).
  - `@` 언급이 먼저 구현돼야 선다(칩과 후보 읽기 길이 거기서 나온다).
- **session 줄 배지**(사람, 2026-11-29): 왼쪽 sidebar의 session 줄 끝에 작은 표시를 단다. plugin은 "이 session에는 이 글과 이 tone"만 내고 lophn이 그린다(tray 값과 같은 꼴, surface로 낸다). 줄의 모양은 lophn의 것 그대로다. 값이 없으면 아무것도 그리지 않는다.
- **session 줄의 menu 항목**(사람, 2026-11-29): session 줄의 오른쪽 클릭 menu에 command를 올린다. command 기여에 "어디에 보이나"를 적는 것으로 하고(창 전체, session 줄), 눌린 session이 command의 인자로 간다.
- **file을 여는 화면**(사람, 2026-11-29): 확장자나 file 이름으로 골라 탭 본문을 그린다.
  - 내장 viewer(md, 글, 그림, pdf)도 같은 등록으로 선다. 앱이 가진 plugin은 "이 확장자는 이 앱 화면으로 연다"를 적고 file 경로를 인자로 받는다. 기계가 가진 plugin은 component를 세운다.
  - 같은 file을 여는 것이 여럿이면 탭에서 사람이 고르고, 고른 것을 확장자마다 기억한다. 내장 viewer는 늘 선택지에 남는다.
  - 읽고 쓰는 것은 지금 권한 그대로다: 앱은 자기에게 허락된 file 권한으로, component는 창이 file을 여는 길로.
- **왼쪽 sidebar의 보기**(사람, 2026-11-29): workspace와 session 목록을 묶는 기준과 순서를 plugin이 더한다.
  - sidebar 머리에 보기를 고르는 dropdown을 둔다. 내장 보기와 plugin이 더한 보기가 같이 뜬다. plugin을 설치해도 지금 보기는 그대로이고, 고른 보기가 사라지면 내장으로 돌아간다. 고른 보기는 sidebar 열림과 같은 길로 기억한다(창이 같이 쓰고 다시 띄워도 남는다).
  - plugin은 묶는 기준, 거르는 조건, 순서를 주고 줄은 lophn이 그린다(herdr의 꼴). 상태 점, 알림 표시, 줄 menu가 그대로 선다. 목록을 통째로 그리는 보기(Paseo의 꼴)는 같은 dropdown의 선택지로 나중에 더할 수 있다.
- **항목 자리**: 값만 내고 shell이 그린다. 지금 있는 tray 값(`setTray`: 글, tone), 여는 것은 session 줄 배지(아래)와 대화 화면의 자리들(composer의 pill, 입력창 위 card, 상태 줄, 머리 단추)이다. 창 머리의 단추는 열지 않는다(쓰는 plugin을 찾지 못했고 command와 단축키로 된다).
- **command**: 창 command와 단축키(지금 `keys`).
- **대화 화면**: lophn agent와 harness GUI가 같이 쓰는 화면이라 slot 하나가 둘 다에 선다. 다른 제품이 가장 많이 여는 곳이다(Paseo 7곳, Claude 12곳, DSH slot 59개). 머리의 단추, 메시지 줄, tool 줄(tool 이름으로 고른다), 입력창 위 dock의 card, composer의 pill과 첨부 source, 아래 상태 줄을 연다(사람, 2026-11-29). slot으로 여는 첫 화면이다(모양 4).
- **듣기**: `lophn` event. 전달 약속은 앱 event와 같다(선언한 구독, 한 번 전달, 저장 없음, 놓치면 read로 맞춘다).
  - 목록은 하나이고 듣는 쪽(앱, 기계가 가진 plugin, event로 도는 job, `lophn monitor --event`, workflow flow)이 같은 목록을 쓴다. 지금은 앱이 8개, job과 monitor가 그 가운데 session 5개만 받는다. 이것을 맞춘다.
  - 넓게 연다(사람, 2026-11-29: "지금 너무 좁다"). 안에서 정의된 event는 70종이다(agent event 20, 남지 않는 event 29, 기록 event 21, `packages/protocol/events/`와 `defineEvent`). 밖에 여는 것은 그 가운데 "일어난 일"이고 세 규칙을 지킨다(agent).
    - 안의 event를 그대로 내보내지 않고 밖에 내는 이름(`turn.ended` 꼴)으로 옮긴다. 안의 event는 화면에 맞춰 자주 바뀌고, 밖에 낸 이름과 payload는 약속이 된다.
    - payload는 id와 종류만 싣는다. 대화 글, tool 입력, 터미널 출력은 싣지 않는다(필요하면 허락된 read로 읽는다). 보이는 범위는 지금 `session.*`와 같다(그 workspace가 call 정책으로 닿는 것만, private은 안 보인다).
    - 화면에 "다시 읽어라"고 하는 신호(`StateChanged`, `AcpUpdated`, 앱 view와 sync 신호 9종)와 쏟아지는 것(쓰는 중인 글 `ModelOutputStreamed`, 터미널 출력 `TerminalOutputAppended`)은 열지 않는다.
  - 열 갈래: session(지금 5개), turn의 시작과 끝, 받은 메시지, tool call의 시작과 끝, 권한 물음과 질문의 열림·닫힘, compact, 앱의 생성·보관·지움·시작·멈춤·못 씀과 rewind, activation 동의, notice, job의 놓친 차례, worktree(지금 1개), project command의 바뀜과 실행. event가 아직 없어 새로 내야 하는 것: 창의 열림과 닫힘, job 차례의 시작과 끝, workflow instance의 진행, 다른 기기의 붙음과 끊김, project의 생성과 지움(지금은 `StateChanged`의 이름으로만 흐른다).
  - 새로 내는 것의 첫째는 창이 열렸다는 event다(사람의 예, 2026-11-29). core는 창 없이도 돌므로(always-on 기계) core가 뜬 것과 다른 일이고, core는 창이 붙을 때 이미 안다(`/host-link`의 `hello`).
  - **없는 event를 더 낸다**(사람, 2026-11-29). 나올 곳은 셋이다.
    - 지금 "다시 읽어라"로만 흐르는 대상(`CHANGE_NAMES` 38개)에서 "무슨 일이 일어났나"를 낸다: project의 생성과 지움, job 차례의 시작·끝·실패, workflow instance의 시작·step 넘김·끝, release의 준비·검사·activation과 실패, preview의 시작과 끝, agent 정의·skill·MCP의 바뀜, artifact의 생성과 고침, 로그인의 만료, 사람이 답한 승인.
    - 창이 아는 일: 창의 열림·닫힘·focus, 보고 있는 workspace의 바뀜, 탭의 열림과 닫힘, 사람이 자리를 비움과 돌아옴. shell은 이미 core에 붙을 때의 인사와 보이는 workspace, 탭 상태를 올린다(`/host-link`의 `hello`, `visible`, `report`). 사람이 보고 있는 기기는 core의 주의(`architecture/attention.md`)가 안다.
    - 바깥과 맞닿는 일: 다른 컴퓨터의 붙음과 끊김, 받은 file(`lophn send`), 받은 mail과 handoff, provider의 사용 한도와 오류, lophn의 새 판.
  - workflow는 지금 event를 듣기만 하고(flow의 `onEvent`) 밖으로 내는 것이 없다. 화면용 신호(`StateChanged`의 `workflow_instances`, `WorkflowRenamed`, `WorkflowRemoved`)뿐이다. 낼 것: instance의 시작·끝·실패·멈춤, step이 넘어감(받는 쪽이 agent인지 사람인지), 사람 차례가 됨과 답함, report가 나옴. 고리를 끊는 규칙은 지금 flow와 job이 쓰는 것(자기 instance가 일으킨 event와 사람이 아닌 쪽이 연 session의 event는 받지 않는다, `architecture/workflow.md` 33)을 이 event에도 건다.
  - 내는 방식은 route 선언이다: 상태를 바꾸는 route가 "commit되면 이 이름을 낸다"를 정의에 적고 core가 commit 뒤에 낸다. `StateChanged`의 `changes` 선언과 같은 꼴이라 빠뜨린 것을 check가 잡을 수 있다(`architecture/event.md` 결정, 2026-11-14).
  - 지킬 선: 새 event는 모두 밖에 내는 알림(`lophn` source의 앱 event)이다. 저장하지 않고, core가 듣고 일하지 않고, 화면 갱신에 쓰지 않는다. 모든 변경을 event로 만들던 옛 구조는 type이 150개 가까이 되어 event 하나가 이력 겸 화면 갱신 겸 반응 trigger가 됐고 걷어냈다(`architecture/event.md` "문제", "결정"). 그 셋(기록, 화면, 이어서 할 일)의 길은 그대로 두고 알림만 넓힌다. 듣는 쪽이 없는 event는 core가 내지도 기록하지도 않는다(`event.md` 지키는 것 33).
  - 사람의 예(창이 열리면 Home에서 agent가 일정을 보고한다)는 event로 도는 job으로 된다: 때가 그 event이고 할 일이 agent 호출인 job을 agent가 만들고 사람이 한 번 승인한다. 차례마다 Home에 새 session이 탭으로 열리고 agent가 캘린더 앱의 command로 일정을 읽는다. 앱 process가 event를 듣고 session을 여는 길은 열지 않는다(`architecture/agent-call.md` 36: 앱 code가 사람이 지켜보지 않는 turn과 model 호출을 상한 없이 만들 수 있어서다).
- **모양(theme)**: 지금 theme file이 덮는 것은 색 token뿐이다. 모서리 `radius`는 theme으로 바뀌지 않고 그림자의 색조도 고정이며, 사람이 CSS나 색이 아닌 token을 넣는 길은 비목표다(`architecture/appearance.md`, 사람 2026-11-10 "override는 색 token 전부"). 그래서 네온 색의 팔레트는 지금도 되지만 glassmorphism(반투명 표면, blur, 얇은 테두리)이나 cyberpunk(각진 모서리, glow, 바탕 그림)는 되지 않는다. slot은 구조를 바꾸는 장치이고 이 일은 CSS의 일이다. 길은 둘이다.
  - theme을 색 밖으로 넓힌다: 모양 token(모서리, 테두리, 그림자와 glow), 표면의 투명도와 blur, 창 바탕(그림, gradient). theme file을 그대로 쓴다. token은 shell 창뿐 아니라 앱 화면과 artifact 화면에도 닿으므로 전체가 같이 바뀐다.
  - 그것으로 안 되는 것(scanline 같은 덧씌움, 움직이는 바탕)은 component plugin이 slot에 세운다. plugin이 shell 창에 CSS를 직접 넣는 길은 두지 않는다: shell의 class 이름은 CSS module이라 판마다 바뀌고, 그 CSS는 앱 화면(webview)에 닿지 않아 shell만 바뀐다.
  - 넓힌다(사람, 2026-11-29). 2026-11-10의 "override는 색 token 전부"를 고친다. 그때 색 밖 token을 버린 까닭은 "간격·크기가 앱 화면을 깨뜨린다"였다. 그래서 간격과 크기 token은 지금도 열지 않고, 여는 것은 layout을 바꾸지 않는 모양 token뿐이다(agent). CSS injection 경계는 지금처럼 값의 형식으로 지킨다: 색은 hex, 새 token은 범위가 정해진 수와 `themes/` 안의 그림 file(agent).
  - 저장하고 돌아오기는 지금 장치 그대로다. theme 하나가 `<data root>/themes/<id>.json` file 하나이고 Settings › Appearance에서 모드마다 고른다. 유리 theme을 file로 두고 기본 theme을 다시 고르면 원래대로다. agent도 같은 file을 쓰고, 저장하면 바로 화면이 바뀐다(`architecture/appearance.md` 목표).
  - 창 뒤로 바탕화면이 비치는 진짜 유리는 OS와 창의 일이다(Electron의 투명 창). 창 안에서 바탕 그림 위로 표면이 흐려지는 유리는 CSS만으로 된다.
  - 구현했다(2026-11-29, change-log `theme-shape`). theme file의 `shape`(모서리 배율, card의 투명도와 blur, 그림자 색과 glow, 창 바탕 그림·gradient)이고, 내장 Glass(light)와 Neon(dark)을 같이 실었다. 설계는 `architecture/appearance.md` "모양".
- **harness**(기계가 가진 plugin): 아래 5.

### 4. slot: 내장 화면도 같은 길로 선다

DSH가 화면 전체를 바꿀 수 있는 것은 plugin API가 넓어서가 아니라 내장 화면이 plugin과 같은 길로 조립돼 있어서다. 엔진이 아는 slot은 `root` 하나이고, 그 아래 화면은 모두 "이 slot에 이 component를 세우고, 내 안에 이런 자식 slot을 둔다"는 등록으로 펼쳐진다. 맨 위 layout도, 로고도 등록 하나다. 그래서 plugin이 같은 slot에 더 앞선 등록을 내면 내장 것이 가려진다.

lophn이 가져올 것:

- **slot registry 하나.** 등록은 slot 이름, component, 자식 slot 선언이다. 내장 화면 부분과 plugin이 같은 등록을 쓴다. 지금 따로 있는 등록 셋(탭 kind 18개, sidebar panel 목록, 창 command registry)이 이 하나로 모인다.
- **slot의 꼴 다섯**(DSH와 같다): 하나만 서는 것(앞선 등록이 가린다), 여럿이 줄 서는 것(단추 줄, 항목 줄), key로 고르는 것(tool 이름마다의 tool 줄, 확장자마다의 file 화면), 조건으로 고르는 것, 감싸는 것(메시지 본문을 감싸 고친다).
- **component는 정해진 것만 받는다.** slot마다 받는 값(그 줄의 메시지, 그 session의 상태)과 쓸 수 있는 동작을 type으로 정한다. shell의 내부 store를 통째로 주지 않는다.
- **어디까지 여나**(사람, 2026-11-29).
  - **더한다**: 오른쪽 sidebar의 panel, 탭 종류, 창 command, file을 여는 화면, 왼쪽 sidebar의 보기. 이 자리들은 지금도 목록이거나 목록으로 만들기 쉬워 slot registry에 등록 하나로 선다. 내장 것(panel 일곱: explorer, source control, artifact, workflow, workspaces, jobs, logs. 탭 kind 18개)은 그대로 서고 plugin 것이 옆에 선다.
  - **바꾼다**: 대화 화면의 부분만이다(메시지 줄, tool 줄, 머리 단추, 입력창 위 card, composer 둘레, 상태 줄).
  - **보류한다**: 내장 상자를 고치는 것. panel의 안쪽(source control의 file 줄, workflow의 instance 줄)에 손대기와 내장 panel·탭을 다른 것으로 갈아 끼우기다. 조사에서도 쓰는 plugin을 찾지 못했다.
  - **열지 않는다**: shell 자체. 창의 배치, desk, float, 접힌 것(minimized), 작업 표시줄의 틀은 lophn만의 개념이고 plugin이 바꾸지 않는다. OS 창 틀, native menu, 따로 뜨는 overlay와 보호 입력 창도 같다.
- **넘어지면 내장으로 돌아간다.** slot마다 error boundary를 두고, 넘어진 등록은 빼고 그다음 등록(내장)을 세운다. 넘어진 일은 그 plugin을 쓴 agent가 읽을 수 있게 남긴다.
- **plugin 하나만 바꿔 끼운다.** plugin을 고치면 창을 다시 띄우지 않고 그 plugin의 등록만 바꾼다. agent가 고치고 바로 본다.
- **agent가 slot을 읽는다.** 지금 떠 있는 slot의 목록과 slot마다 받는 값을 agent가 읽는 길을 둔다(DSH `cordis_inspect`). plugin을 쓰는 agent는 이것으로 어디에 무엇을 세울지 안다.

치르는 것:

- **대화 화면을 slot으로 다시 조립해야 열린다.** slot으로 옮긴 부분만 바꿀 수 있다. 대화 화면 code는 116 file 2만 4천 줄이다. 다시 조립하는 화면은 이것 하나다(다른 화면은 더하는 자리만 연다).
- **폰에는 가지 않는다.** plugin은 desktop 창의 것이다(사람, 2026-11-29). component는 desktop 창의 React code이고 폰 앱(`packages/mobile`, React Native)에서 돌지 않는다. 폰의 대화 화면은 내장 그대로다. 폰에서 도는 것은 지금처럼 앱이다(`phone` 화면, widget).
- **격리가 없다.** component는 shell 창과 같은 권한으로 돈다(DSH, Paseo와 같다). 막는 것은 hash 승인, 넘어지면 내장으로 돌아가기, 끄는 단추다. 사람의 agent가 쓴 code의 실수를 막는 선이고(AGENTS.md "속도"), 남이 만든 plugin을 받지 않으므로(모양 10) 이 선으로 둔다.

### 5. harness를 붙이기

Paseo의 provider plugin과 같은 꼴이다: plugin이 provider 계약을 직접 채우거나(`registerProvider`), ACP를 말하는 harness면 얇은 helper에 명령과 작은 변환 함수만 준다(`runAcpProvider({id, label, command, transformers})`). 내장 provider도 같은 등록을 쓴다.

lophn에는 그 계약이 이미 하나로 서 있다. `HarnessGuiAdapter`(`packages/core/harness-gui/adapter.ts`, 108줄)가 harness 하나를 ACP 상태로 옮기는 계약이고(model 목록 읽기, 띄우기, 멈추기, TUI로 넘기는 명령, 지난 session 목록, rewind 미리 보기), 내장 다섯이 이것을 채운다. 탭의 GUI와 터미널 없는 실행을 같이 맡는다. 닫혀 있는 것은 계약이 아니라 등록이다(`HARNESS_GUI_ADAPTERS: Record<GuiHarness, …>`).

- **여는 것은 GUI adapter 계약 자체다.** (사람, 2026-11-29) ACP를 말하는 harness만 여는 것이 아니다. 자기 protocol을 쓰는 harness도 plugin이 계약을 직접 채워 붙는다.
- **ACP는 그 위의 helper다.** 함께 쓰는 ACP client(`harness-gui/acp-client/`)를 plugin이 쓰게 내놓는다. ACP를 말하는 harness는 명령과 방언(그 harness만 다른 곳을 고치는 작은 함수)만 준다. 표준 그대로면 선언만으로 붙는다.
- **길은 하나다.** 내장 다섯과 plugin이 같은 계약과 같은 등록을 쓴다. 내장은 본체에 실려 늘 켜져 있고 plugin으로 쪼개 따로 켜지 않는다(그것이 걷어낸 System Extension이었다).
- **계약이 process를 건넌다.** plugin의 backend는 따로 도는 process다(모양 2). 지금 계약은 core 안에서 객체(session handle, 터미널, spawn)를 주고받으므로 메시지로 다시 적어야 한다. 내장은 같은 메시지 계약을 core 안에서 쓴다(Paseo가 내장 plugin을 process 없이 같은 protocol로 돌리는 것과 같다).
- **계약이 밖에 내놓는 약속이 된다.** 판을 매기고, 바꾸면 plugin을 옮기는 메모를 쓴다(모양 8). 이 계약은 아직 자주 바뀐다(`roadmap/acp-harness-gui.md`, 2026-11-24의 다시 세우기). 바뀌는 것 자체는 막지 않는다. 다만 그 다시 세우기가 끝난 뒤에 여는 순서가 메모를 덜 쓴다.
- 붙은 harness는 내장과 같은 자리에 선다: 터미널 탭의 감지와 상태 점, `<harness> gui`, 새 agent의 runtime 목록.
- 붙는 깊이가 둘이다. 선언의 data(`HARNESS_ADAPTERS` 한 칸과 같은 것: 이름, 명령, icon, hook 자리와 event 표, session 칸)만 있으면 터미널 탭에서 알아보고 hook으로 상태와 알림을 받는다. adapter까지 실으면 GUI와 runtime이 선다.
- plugin harness의 GUI도 같은 대화 화면이다. 그 harness만의 줄(자기 tool의 결과 같은 것)은 같은 plugin이 대화 화면 slot에 component를 세워 그린다(모양 4).

### 6. 기계 사이

plugin은 주인을 따라간다(사람, 2026-11-29).

- **앱이 가진 plugin**: 앱과 같이 쓴다. 앱 release가 컴퓨터 사이를 가므로 메모 앱을 받은 컴퓨터는 그 앱의 sidebar·tray 기여도 같이 받는다. 켜고 끄기는 컴퓨터마다 따로다(창의 배치는 그 컴퓨터의 것이다). 창이 없는 기계(화면 없는 VM)에서는 기여가 설 자리가 없어 아무 일도 하지 않는다.
- **기계가 가진 plugin**: 맞추지 않는다. 그 기계의 data root에 있고 그 기계에서 사람이 승인한다. browser profile처럼 기계의 것이다. harness plugin은 그 기계에 그 CLI가 깔려 있어야 뜻이 있고, 화면을 바꾸는 component는 창이 있는 기계에서만 뜻이 있다. 다른 컴퓨터에서도 쓰려면 폴더를 보내 그 컴퓨터에서 승인한다(`lophn send`). plugin을 위한 내보내기 길을 따로 만들지 않는다.
- 그래서 기계를 건너는 것(앱이 가진 plugin)에는 shell 안에서 도는 code가 없다. 앱이 가진 plugin은 그 앱의 화면·값·command를 가리키는 선언뿐이고, component는 기계가 가진 plugin만 싣는다. 다른 컴퓨터에서 온 code가 승인 없이 이 창 안에서 돌지 않는다.
- 다른 컴퓨터의 session을 이 창에서 볼 때: 그 session의 harness 이름과 icon은 그 컴퓨터의 선언에서 data로 온다. 이 컴퓨터에 그 plugin이 없어도 보인다. 대화 화면을 그리는 component는 사람이 앉은 컴퓨터의 것이다.

### 7. 관측: 누구의 실패인가

조사한 제품 가운데 "누구 잘못인가"를 말해 주는 도구를 따로 둔 곳은 없다. 가르는 것은 구조다: 실패를 잡는 자리가 주인을 정한다.

| 갈래 | 다른 제품이 잡는 자리 |
|---|---|
| 계약을 어김 | 돌리기 전: 선언 schema, import 경계, 묶음 구조 검사(Paseo compiler, DSH `validateGeneratedBundle`, Orca `plugin check`). 도는 중: 경계를 건너는 값을 host가 schema로 검사한다(Paseo는 RPC 입출력을 양쪽에서, Claude는 tree의 크기·깊이·기한을 세고 세 번 어기면 내린다, Orca는 hook이 고친 칸만 다시 검사한다) |
| plugin 안의 bug | plugin의 상자에서 잡는다: 자리마다 error boundary(DSH, Paseo), process가 죽음(Paseo는 그 plugin만 `failed`로 두고 log 끝 500줄을 보인다, Orca는 3번 다시 띄운다), 기한 넘김(Orca hook 2초) |
| 제품의 bug | 따로 가르는 곳이 없다. plugin을 빼도 나는가로 안다: 넘어진 등록을 빼고 내장으로 돌아가기(DSH), "Use default" 단추(Paseo) |

쓴 agent에게 되먹이는 곳은 셋이다: DSH(첫 render가 넘어지면 그 plugin을 쓰던 agent session에 알린다), Happy(화면의 오류와 `console.error`를 모아 agent가 `read_artifact_logs`로 읽는다), Orca(CLI가 검사 결과와 실제 화면 PNG를 돌려준다).

lophn의 모양(agent):

- **실패 한 줄마다 주인과 갈래를 적는다.** 어느 plugin의 어느 기여(slot, harness, event 구독)인가, 갈래는 `contract | plugin | host` 가운데 무엇인가, 무엇이 일어났나, trace id(`architecture/observability.md`), plugin 내용의 hash, lophn 판과 계약 판.
- **갈래는 잡은 자리가 정한다.**
  - `contract`: lophn이 경계에서 잡은 것. 선언 검사 실패, 없는 slot 이름, plugin이 돌려준 값이 그 slot·계약의 schema와 안 맞음, 기한 넘김, 계약 판이 안 맞음.
  - `plugin`: plugin의 상자에서 난 것. component가 그리다 던짐, plugin process가 죽음, handler가 던짐.
  - `host`: 내장 등록에서 난 것, plugin이 꺼진 채 난 것, 그리고 lophn이 plugin에 준 값이 schema와 안 맞은 것.
- **경계의 값을 두 방향 다 검사한다.** plugin이 준 값만이 아니라 lophn이 plugin에 주는 값도 같은 schema로 본다. lophn이 틀린 값을 줘서 plugin이 넘어진 것을 plugin 탓으로 적지 않으려는 것이다(Paseo의 꼴).
- **빼고 다시 해 본다.** plugin 하나, 또는 기계가 가진 plugin 전부를 끄고 창을 다시 그리는 길을 둔다. 끄고도 나면 `host`다. 갈래가 틀리게 적혔을 때(값은 schema에 맞지만 뜻이 틀려 lophn code가 뒤에서 넘어지는 것) 바로잡는 마지막 길이다.
- **계약이 바뀌어 깨진 것을 가른다.** plugin 선언은 자기가 쓴 계약 판을 적고, lophn 판이 오른 뒤 처음 나는 `contract` 실패에는 "계약 판이 달라졌다"가 붙는다. 그 책임은 옮기는 메모를 내야 하는 lophn 쪽에 있다.
- **읽는 것은 agent다.** agent가 plugin의 상태, 실패 줄, log(component의 console, process의 stdout·stderr 끝)를 명령으로 읽는다. 앱의 `app.status`·`app.logs`·`app.invocations`와 같은 자리다. plugin을 다시 싣는 명령은 선언 검사와 첫 render의 결과를 그 명령의 답으로 돌려준다(`release.activate`가 activation 실패를 부른 session에 돌려주는 것과 같다).
- **사람에게는 상태 한 줄이다.** 설정의 plugin 목록에 켜짐, 넘어져 내장으로 돌아감, 꺼짐과 이유 한 줄을 보인다. log 화면을 만들지 않는다(`PRODUCT.md` 4절). plugin이 넘어졌다고 agent session을 저절로 열지 않는다(사람, 2026-10-20: 앱 문제로 agent를 자동으로 열지 않는다).
- event 쪽은 지금 있는 것을 쓴다: 발행 기록의 닿은 수·못 닿은 수·넘기지 않은 수, 구독 handler의 호출 기록.

### 8. 계약이 바뀔 때

plugin에 연 계약(slot이 받는 값, GUI adapter 메시지, 선언의 꼴, event의 이름과 payload)은 lophn이 고칠 수 있다. 그때 plugin을 옮기는 일은 그 사람의 agent가 하고, lophn은 그 일이 정확하고 싸게 되도록 재료를 낸다(사람, 2026-11-29). 확장을 열면 plugin의 유지보수 값은 피할 수 없고, agent가 옮기면 개발을 모르는 사람에게도 싸다.

lophn이 내는 것(앱 SDK의 길을 그대로 쓴다: `sdk-note` skill, 내장 skill `migrate-sdk`, check의 sdk notes):

- 계약마다 판을 매긴다. plugin 선언은 자기가 쓴 판을 적는다.
- 계약을 바꾸는 변경은 옮기는 메모(무엇이 무엇으로 바뀌었나, 앞뒤 예)를 같이 낸다. 메모가 없으면 check가 막는다.
- 깨진 것이 말없이 넘어가지 않는다. 판이 안 맞는 plugin은 싣기 전에 "계약 판이 달라졌다"로 걸러 `contract` 실패로 남긴다(모양 7).
- 옮기기 전에도 쓸 수 있다. 화면 plugin은 내장으로 돌아간다. plugin으로 붙인 harness는 돌아갈 내장이 없어 GUI가 안 열리고 터미널에서는 그대로 쓴다.
- 옮기기는 사람이 시킨다. lophn이 판이 올랐다고 agent session을 저절로 열지 않는다.

메모의 꼴과 token을 아끼는 도구(바뀐 곳만 보이기, 고친 뒤 검사 돌리기)를 다듬는 것은 뒤의 일이다(사람: "개선은 이후에").

### 9. hook: 일어나기 앞에 묻는다

event는 일이 일어난 뒤에 알리고 답을 기다리지 않는다. hook은 lophn이 일을 하기 앞에 plugin에 묻고 답을 기다린다. plugin은 막거나 정해진 칸을 고친다. hook을 연다(사람, 2026-11-29). 2026-11-10의 "hook을 두지 않는다"를 뒤집는다. event의 약속(`architecture/event.md`)은 그대로이고 hook은 event의 길이 아니라 그 일을 하는 command 안의 호출이다.

모양(agent, 비교한 제품이 모인 꼴):

- **지점은 적게 시작한다.** harness들의 hook은 이름이 달라도 같은 자리로 모인다(`../harness-lab/_report/hook-architecture/`: session 시작, 사람 입력, tool 앞·뒤, 멈춤). 첫 지점은 셋이다.
  - session을 열기 앞: 띄우는 설정(env, 인자, system prompt에 붙일 글)을 고친다.
  - turn을 시작하기 앞(사람이나 다른 쪽의 메시지가 agent에 가기 앞): 붙일 글을 더하거나 막는다.
  - tool을 돌리기 앞: 막거나 입력을 고친다.
- **닿는 깊이가 agent마다 다르다.** lophn agent는 loop가 lophn의 것이라 세 지점이 다 선다. harness agent는 loop가 그 CLI의 것이다: 열기 앞과 turn 앞은 lophn이 띄우고 보내는 일이라 서지만, tool 앞은 그 harness가 자기 hook으로 막기를 받아 줄 때만 선다(Orca가 실제로 막는 곳이 로컬 Claude Code뿐인 것과 같은 까닭). 터미널 탭에서 사람이 직접 돌리는 CLI에는 서지 않는다.
- **거는 것은 기계가 가진 plugin뿐이다.** 그 기계에서 사람이 hash를 승인한 code만 agent의 일을 막거나 고친다. 앱이 가진 plugin은 걸지 못한다(기계를 건너오는 것이다, 모양 6).
- **기한이 있다.** plugin이 기한(초 단위) 안에 답하지 않거나 죽으면 그 hook은 건너뛴다. 느린 plugin 하나가 agent를 세우지 않게 하려는 것이다. 막으려고 건 hook은 선언에서 "답이 없으면 막는다"를 고를 수 있다(Orca의 `onError: pass | deny`).
- **hook은 더 막을 수만 있다.** hook이 허락해도 권한 규칙과 승인은 그대로 본다. hook으로 승인을 건너뛰지 못한다.
- **고치는 칸은 지점마다 정해져 있고** lophn이 고친 값을 다시 검사한다.
- **한 일이 보인다.** 어느 plugin이 무엇을 막았고 무엇을 고쳤는지 대화와 실패 기록(모양 7)에 남는다. 막힌 tool은 agent에게 "plugin이 막았다"와 까닭으로 돌아간다.
- 여러 plugin이 같은 지점에 걸면 정해진 순서로 하나씩 묻고, 하나가 막으면 거기서 끝난다.
- 사람이 지켜보지 않는 turn(job)에도 같이 선다.

### 10. 열지 않는 것

- 받아 오는 길(catalog, 설치 동의, 판 올리기): `PRODUCT.md`의 앱 마켓과 같은 이유다.

## 정한 것

1. 앱과 plugin을 다른 단위로 둔다. (사람, 2026-11-29) 2026-11-07의 "extension이라는 사용자 개념을 두지 않는다"를 뒤집는다.
2. 앱이 plugin을 가질 수 있다. 지금 앱 선언이 직접 하는 sidebar·tray 꽂기를 plugin의 모양으로 옮긴다. (사람, 2026-11-29)
3. plugin은 대화 화면의 부분을 바꾼다(메시지 줄·tool 줄 포함). (사람, 2026-11-29) planner의 "plugin은 화면을 갖지 않는다"를 뒤집는다. 그 길은 대화 화면을 plugin과 같은 slot 등록으로 다시 조립하는 것이다(agent, DSH의 꼴). 처음에 "가는 끝은 DSH처럼 화면 전체"로 적었던 것은 25로 거뒀다.
4. `keys`도 plugin 칸으로 옮긴다. (agent) sidebar·tray와 같은 선("desktop 창의 자리에 늘 서 있는 것")이다.
5. plugin은 desktop 창의 것이고 폰에서 돌지 않는다. 폰에서 도는 것은 앱이다. (사람, 2026-11-29) 그래서 폰 홈 화면 `widgets`는 앱 선언에 남는다(agent).
6. plugin은 agent에게 tool이나 skill을 주지 않는다. (사람이 짚음, 2026-11-29)
7. harness를 plugin으로 붙이는 길을 연다. 여는 것은 GUI adapter 계약 자체이고 ACP는 그 위의 helper다. (사람, 2026-11-29: Paseo의 꼴을 보고 "그 방식 좋다", planner가 범위를 ACP harness로 좁혔을 때 "장기적으로는 gui adapter도 plugin으로 여는 게 좋지 않나") planner가 좁힌 근거는 내장 adapter의 크기였고, 옮기는 값은 길을 버릴 근거가 아니다(AGENTS.md "설계 방향").
8. plugin의 event는 뒤 알림이고 저장하지 않는다. (agent) 2026-11-10 결정과 `architecture/event.md`의 약속을 그대로 쓴다.
9. 기계가 가진 plugin의 backend 코드(harness 방언, event 듣기)는 따로 도는 process이고 component는 shell 창 안에서 돈다. 믿음은 둘 다 hash 승인이다. 앱이 가진 plugin은 앱 release의 믿음을 쓴다. (agent) 비교한 제품의 backend plugin이 모두 process를 나눴고, lophn이 막는 것은 agent가 쓴 코드의 실수다(AGENTS.md "속도").
10. 기계 사이: 앱이 가진 plugin은 앱과 같이 쓰고, 기계가 가진 plugin은 맞추지 않는다. (사람, 2026-11-29) browser profile처럼 기계의 것이고, 화면 없는 기계에 화면을 쓰는 plugin을 보낼 이유가 없다.
11. component는 기계가 가진 plugin만 싣는다. 앱이 가진 plugin은 그 앱의 화면·값·command를 가리키는 선언뿐이다. (agent) 기계를 건너온 code가 그 기계의 승인 없이 shell 창 안에서 돌지 않게 하는 선이고, 10과 같은 방향이다.
12. 기계가 가진 plugin의 자리는 data root 하나다. workspace 층과 내보내기 길을 두지 않는다. (agent) 쓰는 곳이 없다.
13. `lophn` event를 넓게 연다. (사람, 2026-11-29) 밖에 내는 이름으로 옮기고, payload는 id와 종류만 싣고, 화면 신호와 쏟아지는 것은 빼는 세 규칙은 agent가 정했다. planner의 "쓰는 곳이 정해질 때 하나씩"을 뒤집는다: event는 저장도 재시도도 없어 여는 값이 작고, 하나 빠질 때마다 본체 판을 올려야 하는 값이 더 크다.
14. plugin의 실패는 주인과 갈래(`contract | plugin | host`)를 붙여 남기고, 갈래는 잡은 자리가 정하며, 경계의 값은 두 방향 다 검사한다. 읽는 것은 agent이고 사람에게는 상태 한 줄이다. (agent) 사람이 물은 "책임 구분"의 답이고 앱 관측과 같은 자리다.
15. plugin에 연 계약은 lophn이 바꿀 수 있고, 깨진 plugin을 옮기는 것은 그 사람의 agent다. lophn은 판, 옮기는 메모, skill과 도구를 낸다. (사람, 2026-11-29) 앱 SDK의 `sdk-note`·`migrate-sdk` 길을 plugin 계약에도 쓴다(agent).
16. theme을 색 밖으로 넓힌다. (사람, 2026-11-29) 2026-11-10의 "override는 색 token 전부"를 고친다. 여는 것은 모양 token(모서리, 테두리, 그림자와 glow), 표면의 투명도와 blur, 창 바탕이고 간격·크기 token은 열지 않는다(agent, 2026-11-10에 버린 까닭이 그대로다). plugin과 기대지 않는 일이다.
17. hook을 연다. (사람, 2026-11-29) 2026-11-10의 "hook을 두지 않는다"를 뒤집는다. 지점을 적게 시작하고, 기계가 가진 plugin만 걸고, 기한을 두고, 더 막을 수만 있고, 한 일을 남기는 모양은 agent가 정했다.
18. slot으로 다시 조립하는 것은 대화 화면이다. (사람, 2026-11-29) 처음에 "필요할 때 sidebar와 탭, 창 틀까지 넓힌다"로 적었던 것은 25로 거뒀다.
19. 앱이 가진 plugin은 앱의 상태를 따른다: 보관하면 기여를 내리되 사람이 고른 것은 기억하고, 지우면 그것까지 지운다. (agent) 지금 앱의 보관·지움 규칙과 같은 선이다.
20. hook의 첫 지점은 셋이다: session 열기 앞, turn 시작 앞, tool 앞. (사람이 추천을 받음, 2026-11-29: "추천대로")
21. 앱 선언의 화면 모델(`screens[]`과 `places`)을 덜어 낸다. 앱 화면은 하나이고 sidebar와 tray에 서는 것은 plugin 칸이 적는다. (사람, 2026-11-29) a2ui의 앱 부품과 한 번의 선언 변경으로 묶는다(agent).
22. `@me` package는 plugin과 합치지 않는다. (사람, 2026-11-29)
23. 왼쪽 sidebar의 보기를 연다. sidebar 머리의 dropdown으로 고르고, plugin은 묶는 기준과 순서를 준다. (사람, 2026-11-29)
24. file을 여는 화면을 연다. (사람, 2026-11-29) 내장 viewer도 같은 등록으로 세우고 여럿이면 사람이 고른다(agent).
25. shell 자체는 plugin에 열지 않는다. 창의 배치와 desk, float, 접힘은 lophn의 것이다. plugin은 상자(panel, 탭, 보기, file 화면)를 더하고, lophn이 만든 상자를 고치거나 갈아 끼우는 것은 보류한다. (사람, 2026-11-29) 대화 화면의 부분을 바꾸는 것(3)은 그대로다(agent가 그렇게 읽음: 대화 화면은 탭 안의 내용이고 shell의 틀이 아니다).
26. session 줄 배지와 session 줄의 menu 항목을 연다. (사람, 2026-11-29) 둘 다 값과 command만 내고 lophn이 그린다(agent). 줄의 모양을 바꾸는 것이 아니라 25의 보류에 들지 않는다.
27. plugin의 설정은 화면을 열지 않고 설정 값을 선언받아 lophn이 plugin 목록의 그 plugin 밑에 그린다. (사람이 추천을 받음, 2026-11-29)
28. 처음 붙일 harness를 사람이 고르지 않는다. (agent, 2026-11-29. 사람이 "왜 필요한가, 검증하려고?"라고 물음) 필요한 것은 계약이 실제로 도는지 보는 첫 사용자다. 둘로 본다: 내장 antigravity를 새 계약 위로 옮기는 것(ACP helper의 길), 그리고 녹화로 답하는 가짜 ACP harness를 plugin 폴더로 붙여 보는 것(밖에서 싣기, 승인, process를 건너는 길. 녹화는 `packages/core/harness-gui/fixtures/`에 있다). 사람이 GUI로 쓰고 싶은 harness가 따로 있으면 그것이 첫 plugin이 된다.

## 사람이 정할 것

없다.

## 단계

| 단계 | 하는 일 |
|---|---|
| 0 (끝) | 조사: 대화 화면을 slot으로 나눌 선, 앱 선언의 `screens[]`·`places`·`keys`를 읽는 곳, 내장 harness 표와 GUI adapter 목록을 닫힌 enum에서 등록으로 바꿀 곳 |
| 1 (끝) | slot registry와 plugin 선언의 꼴(두 주인이 같이 쓴다). 기계가 가진 plugin의 몸: 폴더, 발견, hash 승인, 켜고 끄기, component를 창에 싣고 바꿔 끼우기, 넘어지면 내장으로, 설정 화면의 plugin 목록 |
| 2 (끝) | 대화 화면을 slot으로 다시 조립한다(내장 부분이 등록으로 선다). 첫 component plugin 하나로 확인한다 |
| 3 | 앱 선언 다시 짜기(`roadmap/a2ui.md` 단계 3과 한 일이다): 화면 모델을 덜고, sidebar·tray·keys를 plugin 칸으로, `card`를 앱 부품으로. 선언 큰 판, ledger step, 앱 agent 지침(`sdk-note`), 사람의 앱 옮기기 |
| 4 (끝) | harness 붙이기: 닫힌 enum(터미널 표, GUI adapter, runtime)을 등록으로, GUI adapter 계약을 메시지로 적어 내장 다섯을 그 위에 세운다. plugin process가 같은 계약을 채우는 길과 ACP helper. 첫 plugin harness로 확인한다 |
| 5 (끝) | hook: 첫 지점 셋, 기한과 실패 정책, 기록. `architecture/event.md`의 비목표를 고친다 |
| 6 (끝) | agent가 slot을 읽는 길, plugin의 상태·실패·log를 읽는 명령, plugin을 쓰는 법(내장 skill). `PRODUCT.md`와 architecture 문서 고치기 |
| 따로 (끝) | `lophn` event 넓히기(밖에 내는 이름 목록, 듣는 쪽 다섯이 같은 목록, 없는 event를 route 선언으로 내기, 창이 아는 일). slot·harness와 기대지 않아 먼저 할 수 있다 |
| 따로 (끝) | theme을 색 밖으로 넓히기. plugin과 기대지 않는다. `architecture/appearance.md`를 같이 고친다 |
| 뒤 (끝) | 기계가 가진 plugin의 event 듣기 |
| 뒤 | composer의 첨부 source: `roadmap/at-mention.md`의 단계 3(기계가 가진 plugin)과 4(앱) |
| 보류 | 내장 상자를 고치기(panel 안쪽, 내장 panel·탭 갈아 끼우기) |

1이 바닥이고 2, 3, 4, 5는 서로 기대지 않는다.

## 하지 않는 것

- 걷어낸 System Extension 되살리기(본체 기능을 plugin으로 쪼개기).
- shell 자체를 바꾸기: 창의 배치, desk, float, 접힘, 작업 표시줄의 틀(사람, 2026-11-29).
- component를 격리해 돌리기(Claude의 숨은 iframe, Orca의 webview). 받아 오는 plugin이 없어 치를 값이 없다.
- 폰에서 도는 component.
- 저장되는 event, 구독자 cursor, replay.
- plugin이 agent에게 tool이나 skill을 주기. 앱 command와 skill, 로컬 tool, MCP가 한다(사람이 짚음, 2026-11-29).
- 내장 harness를 plugin으로 쪼개 따로 켜기.
- model provider, 사용량 source를 plugin으로 더하기(쓰는 예가 없다).
- `@me` package를 plugin으로 합치기(사람, 2026-11-29). package는 앱끼리 code를 나누는 길이고(지을 때, 판이 불변이고 release에 봉인된다, `architecture/package.md`) plugin은 lophn에 꽂는 선언이다(돌 때). plugin의 component가 `@me` package를 가져다 쓰는 것은 쓰는 plugin이 나올 때 따로 연다.

## 다른 roadmap과 맞닿는 곳 (2026-11-29 검수)

같은 날 다른 session이 쓴 roadmap 둘과 겹치는 곳이다. `roadmap/a2ui.md`(초안, main의 untracked file)와 `multi-account-registration.md`(구현 중, branch `feat/multi-account-registration`의 worktree에 있다). 아래에서 "고친다"는 이 문서를 고친 것이고, "맞춘다"는 계획을 열 때 두 쪽을 같이 봐야 하는 것이다.

**a2ui**

1. **앱 선언을 두 roadmap이 따로 고친다.** a2ui는 `card` 자리를 없애고 앱 부품(`components[]`)으로 바꾸며, 앱 화면 체계를 어디까지 덜지를 사람이 정할 것으로 남겼다. 이 문서는 `sidebar`·`tray`·`keys`를 plugin 칸으로 옮긴다. 둘 다 선언의 큰 판을 올리고 사람의 앱을 다시 release하게 한다. **한 번의 선언 변경으로 묶는다**(agent). 화면 모델은 덜어 내는 것으로 정해졌다(사람, 2026-11-29, 모양 1): 그 문서의 A안(앱 화면은 하나)이다. `places`는 통째로 사라진다. 그 문서에도 "정한 것 3"으로 옮겨 적었다(사람이 시킴).
2. **항목 자리의 값은 surface로 낸다.** 모양 3의 항목 자리(session 줄 배지, 머리 단추, composer pill, 상태 줄, tray 값)는 "값만 내고 shell이 그린다"였다. a2ui가 바로 그 장치(선언된 JSON을 kit 부품으로 그리는 renderer와 catalog)를 만든다. 자리마다 값의 꼴을 따로 짓지 않고 a2ui의 renderer와 catalog를 쓰되 자리마다 쓸 수 있는 부품을 좁힌다(agent). 그러면 code를 싣지 못하는 앱이 가진 plugin(정한 것 11)도 글과 tone보다 넉넉한 항목을 낸다. 그리는 길은 셋이 된다: surface(data, 폰에서도 그린다), 앱 화면과 앱 부품(격리된 webview), plugin component(shell 창 안).
3. **대화 화면에 줄 종류가 는다.** `ui_surface` 조각과 agy의 widget 조각이 대화 줄에 더해지고 `app_card`는 surface로 흡수된다. 대화 화면을 slot으로 옮길 때(모양 4) 이 줄들도 key로 고르는 slot의 한 key다. "지금 코드"의 "답 안의 앱 카드" 서술은 a2ui가 land되면 낡는다.
4. **GUI adapter 계약이 넓어진다.** a2ui는 harness adapter가 답 글의 `<a2ui>` 블록과 agy의 `<agent-embed>`를 조각으로 바꾸게 한다. 모양 5에서 여는 계약에 "surface와 widget 조각을 낸다"가 들어간다. a2ui가 먼저 land되면 그 모양으로 열고, 뒤에 land되면 계약의 판을 올린다(모양 8).
5. a2ui의 surface는 폰에서도 그린다는 추천이고 이 문서의 plugin은 desktop의 것이다. 어긋나지 않는다: surface는 data라 기기마다 자기 kit으로 그리고, plugin component가 그 줄을 바꾸는 것은 desktop에서만이다.

**multi-account-registration**

6. **harness의 계정이 계약에 든다.** 그 roadmap은 Claude Code와 Codex에 계정 폴더(`<data>/harness-accounts/…`)를 두고 lophn이 띄울 때 env(`CLAUDE_CONFIG_DIR`, `CODEX_HOME`)를 넣으며, session을 시작할 때 계정을 고정한다. 띄우기 입력에 계정이 더해지고, hook 설치와 skill 사본이 기본 폴더와 모든 계정 폴더에 걸린다. 모양 5의 "닫힌 enum을 등록으로"와 "계약을 메시지로"는 이 계정 칸을 가진 계약에서 출발한다. 계정을 가르는 일(무엇을 따로 두고 무엇을 symlink로 나누나, 로그인과 신원 읽기)은 CLI마다 손으로 짠 것이라 plugin harness에 일반 장치로 열지 않는다(agent). plugin harness는 계정 하나로 돈다.
7. **hook은 계정을 바꾸지 못한다.** 모양 9의 "session을 열기 앞" hook은 env를 고칠 수 있다. 계정을 정하는 env와 `LOPHN_*`는 hook이 고칠 수 없는 칸으로 막는다(Orca가 `ORCA_*`를 막는 것과 같다). session의 계정을 hook이 고르게 열지도 않는다: 그 roadmap에서 사람이 "돌려쓰는 정책은 사람이 workflow와 agent로 만들고 lophn은 activate와 session 지정만 둔다"로 정했다(agent가 그 결정에 맞춤).
8. **event.** 그 roadmap은 event를 만들지 않았다(한도는 사람의 앱이 낸다). 이 문서의 새 event 후보(provider의 사용 한도와 오류, 로그인의 만료)에 계정의 상태 바뀜(`usage_wait`과 풀리는 때, `revoked`)과 쓸 계정(active)의 바뀜을 더한다. 돌려쓰기 정책이 이것을 듣는다.
9. **"지금 코드"가 낡는다.** 그 branch가 `harness-gui/claude.ts`, composer(계정 칩), Settings › Coding agents, hook 설치를 고친다. 이 문서의 줄 수와 계약 서술은 main `cd98340bf` 기준이다. 계획을 열 때 다시 센다.

## 같이 고칠 낡은 문서

걷어낸 System Extension을 아직 말하는 곳: `PRODUCT.md:107`(`extensions.harness.enabled`), `architecture/keybindings.md`(extension manifest), `roadmap/{tool-extension,config-surface,agent-platform}.md`. 이 roadmap의 일은 아니고 따로 고친다.
