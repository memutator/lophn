# ui-surface

agent가 대화 안에 화면(surface)을 짜서 보이고, 사람이 그 화면에서 고르고 고친 값으로 답하는 메커니즘이다. surface는 A2UI v1.0(Google이 낸 공개 규격, a2ui.org)의 모양 그대로인 JSON이고 코드가 아니다. lophn agent는 CLI `lophn ui show|update`를 `lophn` tool로 불러 올리고, 터미널 탭의 harness GUI(Claude Code, Codex, OpenCode, omp, Antigravity)는 같은 CLI를 shell에서 부르거나 답 글에 `<a2ui>` 블록을 써서 올린다. 화면은 desktop과 폰이 각자의 kit(`@lophn/ui`, `@lophn/ui-native`)으로 그린다. 사람이 단추를 누르면 그때의 값이 사람 메시지로 그 session에 돌아가 agent의 다음 turn이 된다. 대화(ACP)는 `acp.md`, 화면의 kit은 `ui-kit.md`, harness 쪽은 `harness-gui.md`, 폰 쪽은 `phone-screen.md`가 맡는다.

## 문제

- "후보 셋을 표로 견주고 하나 골라 줘", "이 설정 값들을 확인하고 고쳐서 보내 줘" 같은 일이 긴 글과 글 답으로 오간다. 사람은 표를 글로 읽고 값을 글로 되돌려 쓰고, agent는 그 글을 다시 해석한다.
- 앞서 쓰던 세 길은 이 자리를 채우지 못했다. 앱 카드(`visual.show`)는 앱이 미리 만들어 release한 화면만 띄운다. artifact는 탭으로 따로 열고 사람이 누른 것이 agent에게 돌아가지 않는다. 질문 카드(`ask`)는 고정 모양(질문, 보기, 글 답)이다.
- agent가 쓴 화면을 그냥 받아 그리면 위험하다. 화면이 코드면 사람의 data와 network에 닿고, 바깥 그림 주소 하나로 대화가 밖으로 샌다. 깨진 화면(끊긴 id, 없는 부품, 터무니없이 큰 값)이 사람 대화를 깨면 안 되고, 답한 화면의 단추를 다시 눌러 turn이 두 번 도는 일도 막아야 한다.
- harness GUI의 대화는 lophn ledger에 없다. 같은 surface가 그쪽에서도 서야 하는데 판 번호와 "답했나"를 둘 곳이 따로 필요하다.

## 목표와 비목표

- 목표: agent가 kit 부품으로 화면을 그때그때 조립하고, 사람의 입력이 구조화된 값으로 agent에게 돌아간다. desktop과 폰에서 같은 surface가 각자의 kit으로 그려진다. lophn agent와 harness GUI가 같은 검사와 같은 화면을 쓴다.
- 목표: 틀(surface, 부품 id 목록, data model, action)은 A2UI v1.0 그대로 둔다. 바깥 A2UI agent나 A2UI skill을 쓰는 harness의 출력을 받을 길을 막지 않는다.
- 비목표: agent가 쓴 코드를 실행하는 화면(A2UI의 MCP App, sandbox HTML). 그 자리는 artifact와 앱이다.
- 비목표: 바깥 A2UI agent·MCP server와 직접 잇기(A2A extension, AG-UI transport). 저장 모양만 맞춰 둔다.
- 비목표: A2UI의 `callAgentFunction`·`callRendererFunction`. turn을 거치지 않는 길은 승인과 기록 경로가 새로 필요해 첫 판에 두지 않는다.
- 비목표: 질문 카드(`ask`)와 승인을 surface로 바꾸기. 비밀은 surface로 묻지 않고 `ask secret`으로 묻는다.
- 비목표: agy의 `<agent-embed>` widget. A2UI surface가 아니라 agent가 쓴 HTML이고 보기만 한다(`harness-gui.md`).

## 모델

```
agent ─ lophn ui show|update (CLI. lophn agent는 lophn tool로) ─▶ route ShowSurface | UpdateSurface
          │ 입력 글을 redaction ─ 마지막 판에 접기 ─ 검사(catalog·id·그림·url·크기) ─ 실패면 invalid_input + issue path
          ├ lophn session(ledger): agent 메시지에 part `ui_surface`(판 하나 = surface 전체) + 표 ui_surfaces
          └ harness GUI 탭: port guiSurfaces ─▶ ACP 입력 post_surface ─▶ handle(접은 상태). 대화는 ledger 밖
화면(desktop·폰) ─ ACP 항목 `surfaces` ─ 마지막 판을 kit 부품으로 그린다(입력칸은 화면 안 data model만 바꾼다)
사람이 단추 ─ ACP send + ui_action ─▶ 사람 메시지(글 한 줄 + 묶인 값) ─▶ agent의 다음 turn(<lophn-ui-action> tag)
```

**surface와 판(revision).** surface는 session 안에서 `surface_id`(영문·숫자·`_`·`-` 64자까지)로 구별한다. 판은 1부터 오르고 판마다 혼자 그려진다: 저장하는 것은 증분이 아니라 그 판의 surface 전체를 담은 `createSurface` 메시지 하나다. `show`는 새 surface의 1판이고 첫 메시지가 `createSurface`, 뒤는 같은 `surfaceId`의 `updateComponents`·`updateDataModel`이다. `update`는 마지막 판에 부품(`id`로 바꾸거나 더함)과 값(`path`의 JSON Pointer, `null`이면 그 key를 지움, `path`가 없으면 data model 전체)을 접어 다음 판을 만든다. 화면은 마지막 판만 펴고 옛 판은 접힌 한 줄이며 누르면 잠긴 채로 펴진다. 입력칸 값은 판마다 처음부터 다시 시작한다.

**catalog.** 어느 부품과 함수를 허락하나를 말하는 목록이다. 부품마다 속성 schema, 가리키는 자식 id, agent에게 줄 영어 설명이 한 곳에 있다. surface가 `catalogId`로 고른다. 지금은 둘이다.
- kit catalog(`lophn:kit:1`): A2UI 기본 부품 18개(Row, Column, List, Card, Tabs, Modal, Divider, Text, Image, Icon, Video, AudioPlayer, Button, TextField, CheckBox, ChoicePicker, Slider, DateTimeInput)의 이름과 속성을 그대로 받고, lophn kit에 있는 부품 열 개(Table, BarChart, LineChart, StatusMark, Diff, Grid, Figure, Heading, Metric, Disclosure)를 더한다. 함수는 A2UI 기본 열네 개(required, regex, length, numeric, email, formatString, formatNumber, formatCurrency, formatDate, pluralize, openUrl, and, or, not)다.
- A2UI 기본 catalog: 기본 부품 18개만 허락하는 이름이다. A2UI skill로 쓴 surface의 `catalogId`를 받는다.
- 앱 catalog(`lophn:app:<app>`)는 앱이 공개한 `components`를 낸다. 앱 workspace session은 자기 앱 catalog를 받고, 다른 session은 자기 tool scope에서 command를 부를 수 있는 앱 catalog를 받는다. `lophn ui show|update`가 이 범위를 검사한다. harness 답 글의 `<a2ui>` 블록은 kit 부품을 쓴다.
- 앱 부품의 속성은 선언의 `props` schema를 지나는 literal 값이다. desktop은 부품을 앱의 현재 release에 묶인 격리 webview로 연다. 부품이 낸 action은 surface의 action으로 간다. 부품이 없거나 폰에서 앱 부품을 만나면 해당 자리에 안내를 보인다.
- desktop 대화에서 검사를 통과한 kit·앱 부품은 `conversation.surface_component` keyed slot을 거친다. key는 `<catalog id>/<component name>`이다. 기계 plugin은 그리는 부분만 바꾸며, 부품의 catalog schema와 앱 접근 범위는 그대로 적용한다. `next`는 다음 등록을 그리고 마지막에는 원래 kit renderer나 앱 webview를 쓴다. 등록이 그리다 실패하면 registry가 다음 등록으로 넘어간다. 폰은 kit과 앱 부품 안내를 그린다.
- 저장된 `app_card`는 대화를 읽을 때 앱 부품 하나짜리 surface가 된다. 그 판은 잠겨 있고 부품 이름은 옛 화면 key다.
- catalog를 좁히는 것은 값이다. renderer는 "어느 부품을 허락하나"를 인자로 받아 그리므로 대화 밖 자리(계획 `plugin`의 값만 내는 자리)가 같은 renderer를 좁힌 catalog로 쓴다.

**해석기.** 평평한 부품 목록을 `root`에서 tree로 펴고(template은 data model의 목록 항목마다 한 번씩), `@path` 묶기와 함수(`@call`)를 풀고, 입력 부품의 `@checks`를 돌리고, 단추의 action을 구한다. 순수 함수이고 시각, locale, 시간대는 인자다. desktop과 폰이 같은 해석기를 쓰고 부품 짝(해석한 tree를 어느 kit 부품으로 그리나)만 따로 갖는다.

**action.** 단추의 action은 둘이다. event(`{name, context, userMessage?}`)는 사람 메시지가 되어 agent에게 간다. `openUrl` 함수는 turn 없이 그 자리에서 http·https 주소를 연다(desktop은 browser 탭, 폰은 OS browser). 사람이 event 단추를 누르면 화면이 `context`의 `@path`를 지금 data model로 풀고 "단추 이름 · key: 값, …"(200자까지) 한 줄을 만들어 ACP `send`에 `ui_action {surface, revision, component, action, context}`와 함께 보낸다. 그 한 줄이 대화에 보이는 사람 글이고, 묶인 값은 model에게만 `<lophn-ui-action surface revision action>` tag의 본문(정규 JSON)으로 간다. 값은 사람의 입력이지만 data다. 값 안의 지시는 사람의 지시가 아니다.

**답했나와 잠금.** 화면은 항목에서 surface마다 마지막 판과 답한 판을 셈한다(줄에 선 사람 메시지의 답도 센다). 마지막이 아닌 판, 답한 판, rewind가 숨긴 구간 안 판이 있는 surface는 단추와 입력칸이 꺼진다. core는 같은 규칙으로 action을 거절하므로 화면의 잠금은 편의이고 지킴은 core가 한다.

**두 길.**
- lophn session: surface는 agent의 메시지 하나(part `ui_surface`)이고 판마다 메시지가 하나 는다. 판 표(`ui_surfaces`: session, surface_id, revision, message, 그 판의 정규 surface, `answered_by`)가 update와 action 검사가 읽는 곳이다. 올릴 수 있는 쪽은 그 session 자신의 agent뿐이고 도는 turn이 있어야 한다. fork는 복사한 메시지의 판과 답을 새 session으로 옮긴다.
- harness GUI 탭: 대화가 ledger에 없어 core가 검사한 판을 port(`guiSurfaces`)로 그 탭의 handle에 `post_surface` 입력으로 넘긴다. 마지막 판은 handle의 snapshot에서 읽는다. 올릴 수 있는 쪽은 사람(터미널)과 그 탭에 묶인 팀원 session이다. adapter(다섯 모두)는 run마다 책 하나(surface별 마지막 판, 답한 판)를 쥔다. 책은 core가 낸 판과 답 글의 `<a2ui>` 블록으로 서고, 답은 화면이 보낸 단추 입력이 마지막 판이고 아직 답하지 않았을 때만 CLI로 간다. CLI에 가는 글은 한 줄 뒤에 lophn agent와 같은 tag가 붙고 tag 본문은 A2UI의 action 메시지(`name`, `surfaceId`, `sourceComponentId`, `timestamp`, `context`)다. 대화를 다시 열면 사람 글 끝의 그 tag에서 답한 판을 되살린다.
- 답 글의 `<a2ui>…</a2ui>` 블록(JSON 배열이나 객체 하나, 또는 한 줄에 메시지 하나인 JSONL)은 같은 검사를 지나면 surface가 되어 글에서 빠지고, 못 지나면 글에 그대로 남는다. 코드 fence 안의 블록은 예시라 건드리지 않는다.

**화면.**
- desktop 대화는 surface 줄로 그린다. renderer(해석 결과를 kit 부품으로 그리는 층)는 대화 component 밖에 있고 surface와 허락 catalog를 받는다. 부품 하나가 던지면 그 자리만 한 줄 글이 되고 대화는 깨지지 않는다. catalog에 없거나 속성이 안 맞는 부품, 그릴 수 없는 surface도 한 줄 글이다. 사람은 이 줄에서 고르고 고치고 누른다.
- 폰 대화도 surface 줄을 그린다. 폰 kit(`@lophn/ui-native`)에 없던 부품(탭, slider, 날짜·시각 입력, 그림, 표, chart)을 더했다. 같은 surface JSON을 폰 kit 부품으로 따로 그린다(desktop 화면을 띄우지 않는다. 폰은 webview 없이 React Native로 그린다).
- `Grid`는 놓인 폭에 맞춰 열을 줄이고 `Figure`는 그 자식 아래 caption을 배치한다. `Disclosure`를 열고 닫아도 turn을 보내지 않고 안의 입력 상태를 유지한다.
- Image는 대화에 첨부된 PNG·JPEG·GIF·WebP를 그린다. 사람 메시지의 이미지 hash는 model에 이미지와 같이 알려 주므로 같은 대화에서 `lophn-image:<sha256>`로 다시 배치할 수 있다. `lophn ui show|update --image name=path`는 local file을 첨부하고 JSON의 `lophn-image:@name`을 그 참조로 바꾼다. ledger는 기존 image 준비를 사용해 surface 판의 메시지와 같은 transaction에 영구 참조를 붙인다. coding tab은 자기 탭의 관리 폴더에 있는 ACP 이미지로 읽는다. coding agent의 image upload는 자기 session에 묶인 탭에만 쓴다. 읽을 수 없으면 한 줄 글이다. Video와 AudioPlayer는 한 줄로 보인다.

## 지키는 것

1. **core가 모든 surface를 검사한다.** `show`와 `update`는 사람 화면에 가기 전에 아래 검사를 모두 지나야 한다. 못 지나면 `invalid_input`이고 아무것도 쓰지 않는다. 오류는 문제 칸의 path(`messages[0].createSurface.components[2].text` 같은 것)를 적은 issue 목록(20개까지)을 싣어 agent가 고쳐 다시 보낸다. 화면(desktop, 폰)은 검사를 믿고 다시 하지 않는다. harness GUI의 `<a2ui>` 블록도 같은 검사다.
2. **검사하는 것.** (a) 메시지가 A2UI v1.0 모양(첫 메시지는 `createSurface`, 같은 `surfaceId`)이고 `deleteSurface`, `callRendererFunction`, `agentFunctionResponse`가 없다. (b) 부품이 그 catalog에 있고 속성이 그 부품의 schema에 맞는다. (c) 함수 호출이 catalog의 함수이고 인자 이름과 필수 인자가 맞다. (d) `root`가 있고 모든 자식 id가 있는 부품을 가리키며 순환과 부모 둘이 없다. (e) Image·Video·AudioPlayer의 주소는 대화에서 읽을 수 있는 message blob 또는 GUI 탭의 관리 이미지다. 새 ledger 참조는 쓰는 principal의 image 준비 증거가 있어야 하고, 새 GUI 참조는 그 탭에서 읽을 수 있어야 한다. (f) `openUrl`의 주소가 http·https다. (g) 정규 JSON으로 65,536 bytes 이하다.
3. **surface는 코드도 바깥 network도 낳지 않는다.** 부품은 선언된 JSON이고 kit이 그린다. 그림은 호스트가 대화 안의 참조를 풀어 읽고, 해석기는 검사를 지나온 주소라도 `openUrl`이 http·https가 아니면 action을 만들지 않는다. 화면이 부르는 함수는 catalog의 열네 개뿐이고 turn 없이 부르는 것은 `openUrl` 하나다.
4. **action은 사람 메시지이고 agent에게는 data다.** 단추는 ACP `send`의 `ui_action`으로만 agent에게 간다. 묶인 값(`context`)은 저장 전에 redaction을 거쳐 사람 메시지 본문의 `ui_action` part에 남고, model에게 `<lophn-ui-action>` tag의 본문으로 가며, ACP 항목에는 실리지 않는다(항목에는 `surface`, `revision`, `component`, `action`만). tag는 core가 붙인다.
5. **낡은 판, 답한 판, 숨긴 판은 action을 거절한다.** 없는 surface는 `not_found`. 마지막 판이 아니거나, 이미 다른 메시지가 답했거나, rewind가 그 surface의 어느 판이든 숨겼으면 `conflict`이고 아무것도 쓰지 않는다. 같은 메시지의 재전송은 거절하지 않는다(멱등). 검사와 "답했다" 표시와 메시지 쓰기는 한 transaction이다.
6. **판 번호와 갱신은 core 한 곳에서 지킨다.** 새 `surface_id`가 이미 있으면 `conflict`, 없는 surface의 `update`는 `not_found`, 도는 turn이 없으면 `conflict`다. 검사한 본문과 저장하는 본문의 bytes가 같아야 하므로 준비한 뒤 마지막 판이 바뀌었으면 `conflict`다. rewind가 숨긴 surface는 그 id로 더 올리지 못한다(agent는 새 `surface_id`로 보인다).
7. **올릴 수 있는 쪽이 정해져 있다.** lophn session에는 그 session 자신의 agent만 올린다(사람은 agent의 대화에 agent 답을 꾸며 넣지 못한다. `forbidden`). harness GUI 탭에는 사람과 그 탭에 묶인 팀원만 올린다. 그 밖은 `forbidden`이고 탭이 열려 있지 않은 session은 `not_found`다.
8. **`post_surface`는 core만 보낸다.** 화면이 `acp/send`로 보낸 `post_surface`는 coding session에서는 `forbidden`, lophn session에서는 `invalid_input`이다. 검사를 건너뛴 surface가 handle에 닿는 길이 없다.
9. **surface의 글과 action의 값은 redaction을 거친다.** 입력의 글 값(속성 값, data model의 값)은 저장 전에 지금의 redaction을 거치고 끝내지 못하면 `unavailable`이다. 구조를 가리키는 글(부품 id·이름, catalog id, `@path`·`@call`, template의 자식 id, 그림 주소)은 거치지 않는다: 바꾸면 surface가 깨진다. 저장된 판을 ACP로 낼 때 한 번 더 거친다. action의 `context`(사람이 칸에 친 값)도 보낼 때 같은 redaction을 거쳐 저장 본문과 model 입력 모두 가려진 값이다. 끝내지 못하면 `unavailable`이고 본문이 커서 상한(메시지 본문)을 넘으면 `invalid_input`이다. ACP 항목에는 싣지 않는다.
10. **rewind와 fork는 surface를 따른다.** rewind가 숨긴 구간 안에 판이 있는 surface는 마지막 판까지 모두 잠기고 core도 더 받지 않는다. 숨긴 사람 메시지의 답은 답으로 세지 않는다. fork는 복사한 메시지의 판과 답을 새 session의 같은 판으로 옮기고 숨겨 복사하지 않은 판은 옮기지 않는다.
11. **줄에 선 답 메시지는 글만 고치지 못한다.** 단추를 누른 메시지는 한 줄과 묶인 값이 한 쌍이라 `edit_queued`가 `conflict`다. 빼기는 되고 그러면 그 판에 다시 답할 수 있다.
12. **renderer는 대화에 묶이지 않는다.** 해석기와 부품 짝은 대화 component를 import하지 않고, 허락 catalog와 시각·locale·시간대·그림 주소 읽기·action 처리는 인자다. 전역 mutable 상태가 없다. 같은 surface는 desktop과 폰에서 같은 뜻으로 해석된다(해석기가 하나다).
13. **화면 안 값은 화면이 쥔다.** 입력칸과 체크박스는 화면 안 data model만 바꾸고 agent에 가지 않는다. 단추를 누를 때의 값만 간다. 판이 바뀌면 새 판의 값으로 다시 시작한다. 값은 저장되지 않아 대화 줄이 가상화로 화면 밖에 나가거나 대화를 다시 열면 쳐 둔 값을 잃는다.
14. **한 부품의 오류가 대화를 깨지 않는다.** 부품이 던지거나 그릴 수 없으면 그 자리만 한 줄 글이 되고 나머지 surface와 대화는 그대로다. 폰이 아직 못 그리는 부품은 글로 바꿔 보이고 surface 전체를 버리지 않는다.
15. **비밀은 surface로 묻지 않는다.** agent 지침(workspace prompt와 `lophn-screens` skill)이 `ask secret`을 쓰라고 말하고, 긴 글은 artifact에 두라고 말한다.
16. **지침은 catalog에서 나온다.** agent에게 주는 부품 설명은 catalog 정의가 만든 같은 bytes의 글이라(prompt cache) 부품을 더하고 빼면 설명이 같이 바뀐다. workspace prompt(lophn agent)와 `lophn-screens` skill의 `catalog.md`(harness)가 같은 글을 쓴다. `catalog.md`는 코드가 만든 사본이라 check의 skill size 단계가 어긋나면 잡는다.

## 경계와 계약

- boundary: `ui-surface`(공개 계약). 정의는 protocol, 쓰는 쪽은 core의 `agent-surfaces`, harness-gui(`harness-host-core`), shell renderer, mobile.
- route `ShowSurface {session, messages[], images?}`(`{surface_id, revision: 1, message}`)와 `UpdateSurface {session, surface_id, components?, data?, images?}`(`{surface_id, revision, message}`). `message`는 harness GUI 탭이면 null이다. actor는 agent와 user. 오류는 `invalid_input`(issue path), `not_found`, `conflict`, `forbidden`, `unauthorized`, `unavailable`.
- CLI `lophn ui show` / `lophn ui update <surface_id>`(입력 `--input`·`--input-file`). lophn agent는 별도 tool 없이 `lophn` tool로 `["ui","show","--input","<json>"]`를 부른다. 어느 대화에 올릴지는 CLI가 정한다: lophn agent는 부른 session, 터미널 탭의 harness는 그 탭의 GUI session, background 실행은 그 실행의 session이다. 맨 터미널은 `invalid_input`이다.
- message part `ui_surface {surface_id, revision, messages}`(agent·machine의 답, 쓰는 길은 두 route뿐이라 입력 schema에 없다)와 `ui_action {surface_id, revision, component, action, context}`(사람 메시지, 사람 입력 block에는 없다).
- ACP: message 항목의 `surfaces[]`(surface_id, revision, messages)와 `ui_action`(표시만), 입력 `send.ui_action`과 `post_surface`(`acp.md`). 화면의 마지막 판·답한 판 셈(desktop과 폰이 같은 함수)이 protocol에 있다.
- input tag `lophn-ui-action`(속성 surface, revision, action)과 그 설명이 agent 지침의 "누가 지시할 수 있나"에 있다.
- 표 `ui_surfaces`(ledger schema step `lophn-agent.ui-surfaces.tables`). 판의 정규 surface를 SQL에 두는 이유: writer transaction이 blob bytes를 읽지 못해 update를 마지막 판에 접으려면 그 판이 SQL에 있어야 한다. 메시지를 줄에서 빼면 `answered_by`가 비워진다(FK).
- catalog 정의와 해석기, wire schema(zod 4), 검사는 protocol의 순수 함수이고 core·harness adapter·desktop·폰이 같은 것을 쓴다(module `ui-surface` 계약, 코드 자리는 module-catalog).

## 결정

- **틀은 A2UI v1.0 그대로, 부품만 lophn catalog다.** 이유: 우리 kit으로 그리려고 틀을 새로 지을 이유가 없고, 따로 지으면 A2UI를 말하는 바깥 agent·MCP server와 A2UI skill을 쓰는 harness의 화면을 받을 길을 잃는다. A2UI는 부품 목록을 그리는 쪽이 정하게 짜여 있다. (사람이 방향, agent가 모양, 2026-11-29)
- **renderer는 우리가 짓고 공식 `@a2ui/react`를 쓰지 않는다.** 이유: 공식 SDK는 zod 3, Lit, signals를 끌고 오고 lophn kit이 아니라 자기 부품을 그린다. lophn은 zod 4와 React 19이고 kit이 정본이라는 `ui-kit.md`를 지켜야 한다. wire schema와 해석기는 protocol에 두고 공식 schema JSON에 맞추며, 부품 짝은 web kit과 폰 kit이 각자 가진다. 치르는 것: 공식 규격이 바뀌면 우리가 따라간다. (agent, 2026-11-29)
- **입구는 CLI `lophn ui show|update` 하나이고 따로 된 tool을 두지 않는다.** 이유: tool `ui.show`를 따로 두면 CLI 명령의 tool 이름과 부딪히고, 손으로 쓴 입력 schema가 `--input`보다 model에게 주는 것이 없었다. lophn agent는 `lophn browser`처럼 `lophn` tool로 같은 명령을 부르므로 입구도 검사도 하나다. 버린 안: 별도 tool(`ui.show`, `ui.update`)과 CLI를 두 벌 두기. (agent, 2026-11-29)
- **검사는 core가 하고 화면은 믿는다.** 이유: 깨진 surface가 사람 화면에 가지 않게 하고, agent가 issue path로 바로 고치게 한다(A2UI SDK의 compiler 자리). 화면마다 검사하면 desktop과 폰과 harness가 어긋난다. 같은 검사 함수를 harness GUI의 `<a2ui>` 블록도 쓴다. (agent)
- **action은 사람 메시지다.** 이유: 입력칸은 화면 안에 두고 단추를 누를 때만 값이 agent로 가면 대화 기록이 곧 사람이 한 일의 기록이 되고 rewind·fork·queue 같은 사람 메시지의 규칙을 그대로 쓴다. 한 줄은 CLI·검색·surface를 모르는 화면도 읽는다. 값은 지시가 아니라 data tag에 싣는다. 버린 안: action을 따로 route로 agent에게 넣기(대화 기록과 승인 경로가 새로 필요하다). (agent)
- **한 판에 한 번만 답한다.** 이유: 같은 판의 단추를 두 번 누르면 turn이 두 번 돈다. 마지막 판이 아닌 판의 단추는 사람이 이미 지나온 질문이다. 새 질문은 새 surface로 보인다. 되돌림은 rewind다. (agent)
- **`callAgentFunction`·`callRendererFunction`은 첫 판에 두지 않는다.** 이유: turn을 거치지 않는 길은 승인과 기록 경로가 새로 필요하다. kit 단추에 "아무 앱 command를 이 인자로 부른다"를 묶는 함수는 catalog에 두지 않는다: 화면을 짠 것이 agent라 command와 인자를 agent가 고른 호출이 승인 없이 돌게 된다. 화면 쪽 함수는 `openUrl` 하나다. (사람이 단추는 부품이 정하게, agent가 정리, 2026-11-29)
- **코드도 바깥 network도 없다.** 이유: A2UI의 안전은 선언된 JSON을 client가 자기 부품으로 그리는 데서 온다. 바깥 그림 주소 하나가 대화 내용을 밖으로 보내는 길이 되므로 그림은 session의 message blob과 coding tab의 관리 폴더에서 읽는다. `openUrl`은 사람이 누를 때 browser로 열 뿐이고 http·https만 연다. (agent)
- **surface는 판마다 전체를 저장한다.** 이유: 판 하나가 혼자 그려져야 접은 기록, fork, 폰의 부분 읽기, rewind가 단순하다. 크기 상한(64 KiB, 본문 240 KiB 안)은 정규 JSON 하나에 대한 것이라 상한을 재기도 쉽다. 치르는 것: update를 작게 보내도 저장은 판 전체다. (agent)
- **harness GUI는 `guiSurfaces` port와 handle로 같은 surface를 낸다.** 이유: harness 대화는 ledger 밖이라 core가 검사한 뒤 handle에 넘기는 길(`post_surface`)이 있어야 desktop 탭과 폰이 같은 화면을 읽는다. 판 번호와 "답했나"는 adapter의 책에 두고 다섯 adapter가 한 규칙을 쓴다. 버린 안: harness마다 따로 보이게 하기(검사와 잠금이 다섯 벌이 된다). 한계: CLI 판이 바뀌어 tag가 달라지면 되살린 답이 어긋날 수 있다. (agent)
- **`<a2ui>` 블록은 검사를 지나야 surface가 된다.** 이유: A2UI skill을 쓰는 harness가 답 글에 블록을 써도 같은 규칙으로 막아야 한다. 못 지나면 글로 남겨 사람이 원본을 본다. 다섯 harness 가운데 스스로 A2UI를 내는 것은 확인하지 못했다. (agent)
- **Video와 AudioPlayer는 첫 판에 한 줄이다.** 이유: 재생 부품은 message 이미지 blob 밖의 저장(영상·소리)과 재생 층이 새로 필요하다. (agent)
- **desktop과 폰은 부품 짝을 따로 만든다.** 이유: 폰은 webview 없이 React Native로 그리고 desktop의 반응형 화면을 그대로 띄울 길이 없다. 같은 surface JSON을 기기마다 자기 부품으로 그리는 것이 A2UI가 뜻한 꼴이다. 표는 폰의 markdown이 이미 그리는 view를 부품으로 꺼내 쓰고 chart는 desktop chart의 치수 계산(DOM을 모르는 순수 함수)을 같이 쓰며 그리기만 SVG로 한다. 버린 안: 표와 chart를 폰에서 글로 바꿔 보이기. (사람이 폰에서도 보이게 하자고 함, agent가 방법, 2026-11-29)
- **renderer는 대화 component 밖에 둔다.** 이유: 계획 `plugin`의 값만 내는 자리(session 줄 배지, 창 머리 단추, composer pill, 상태 줄)가 같은 renderer와 kit catalog를 쓰고 자리마다 허락 부품을 좁힌다. 대화에 묶으면 그 자리마다 다시 짓는다. (agent, 2026-11-29)

## 열린 것

- surface 답 turn을 ACP `retry`로 다시 보내면 묶인 값(`<lophn-ui-action>` tag)이 빠지고 한 줄만 간다. harness GUI도 같다(이슈 `acp-retry-drops-surface-answer`).
- 쳐 둔 입력값은 줄이 가상화로 화면 밖에 나가면 잃는다(지키는 것 13).
- chart의 "그릴 수 없는 data" 상태는 다시 시도 단추가 없다(다시 불러올 것이 없다. 불러오지 못했을 때만 호스트가 준다).

## 공개 제품에서 확인한 동작

- Antigravity App의 `/generative_ui`는 작은 위젯은 대화에 넣고 넓은 화면은 side panel의 HTML artifact로 연다. 반복해서 쓰는 앱 화면은 MCP Apps로 등록한다. [Generative UI](https://antigravity.google/docs/commands/generative-ui/), [Extending Antigravity](https://antigravity.google/docs/learn/extending-antigravity/)
- ChatGPT Intelligent UI는 text·visual·interaction을 같은 답에서 조합한다. 네이티브 컴포넌트 라이브러리와 compiler로 화면을 점진적으로 표시한다. [GPT-6 and Intelligent UI](https://openai.com/index/gpt-6-for-everyone/)
- 공개 A2UI catalog는 같은 surface에서 호스트가 제공한 catalog를 섞을 수 있다. lophn은 이 규칙으로 kit과 앱 부품을 조합하고, 대화에 올린 완성 판을 점진적으로 교체한다. [A2UI catalogs](https://a2ui.org/concepts/catalogs/)
