# A2UI: agent가 대화 안에 화면(surface)을 짜서 보이고, 사람이 그 화면으로 답한다

상태: 로드맵 초안. 2026-11-29 사람이 방향을 냈고 lophn(design step, workflow `feature-*`)이 코드, A2UI 문서, 사람의 `agy`를 읽고 정리했다. surface(단계 1·2·4)는 0.23.206으로 main에 있다(지금 모양은 `architecture/`의 surface 문서와 change-log 항목 `a2ui`가 적는다). **남은 것은 단계 3(앱 부품과 화면 모델 덜기, 계획 `project-docs/plan/app-declaration/`)이다.** 사람이 정할 것은 남지 않았다. "기술 결정"은 agent가 정한 것이다. 2026-11-29에 사람이 plugin roadmap을 다루던 session에서 앱 화면 체계를 정했고(정한 것 3), 그 session의 planner가 이 문서에 옮기고 "다른 roadmap과 맞닿는 곳"을 더했다(사람이 시킴). 그 뒤 이 문서는 그 planner가 이어 맡는다(사람, 2026-11-29).
배경 문서: `project-docs/PRODUCT.md`(4절 축 2, 6절 "그다음"), `project-docs/architecture/{app-call,artifact,acp,harness-gui,ui-kit,phone-screen,workspace-layout,approval,agent-definition}.md`, `project-docs/products/roadmap/{app-place,modality,plugin,object-graph}.md`.

## 사람의 말 (원문)

2026-11-29:

> 그 구글에서 ai ui인가 뭐시기 있거든? 그거 좀 만들어보고 싶은데

"구글의 AI UI"를 Google이 낸 공개 규격 A2UI(Agent-to-User Interface, a2ui.org, Apache 2.0, 지금 v1.0)로 읽었고, 사람이 그 해석을 이어 받아 답했다.

> 대화 안에서 하고 그리고 고민인게 일단 우리 ui kit가 있어서 앱 만들 때 agent가 그걸 쓰기도 하고 아니면 사용자 컴포넌트도 가져올 수도 있을 거 같고 그리고 지금 앱 screen 구분이 너무 의미가 없어서 그건 좀 덜어내고 싶거든
> 그리고 harness-gui에서는 그걸 a2ui를 번역할까 싶기도해 왜냐면 우리 ui kit를 쓰고 할려면 a2ui를 그대로 가져오지 않고 우리만의 프로토콜을 만들어야할 것 같기도 해서

"사용자 컴포넌트"가 사람의 앱이 내놓는 부품이냐고 물었을 때:

> a

> 그럼 하나 궁금한 게 agy에서 그 기능을 쓰고 우리 harness-gui로 볼 때는 어떻게 보이는거임?

같은 날 plugin roadmap(`roadmap/plugin.md`)을 다루던 session에서, 이 문서의 "앱 화면 체계를 어디까지 덜어 내나"가 정해져야 앱 선언의 모양이 나온다는 말을 듣고:

> 일단 screen 모델은 덜어내고 싶은 게 맞음, 쓸모가 없는 거 같음 어짜피 tray, sidebar는 plugin으로 옮길 자리기도 하니까

2026-11-29, 이 문서를 plugin roadmap의 planner가 이어 맡은 뒤. "단추가 무엇을 하나"의 두 안(agent에게 돌아가 다음 turn이 된다 / 앱 command를 바로 부른다)을 듣고:

> 2는 그냥 컴포넌트에 따라 달라지는 거 아녀? 그걸 굳이 하드하게 정해둘 필요가 있나?

남은 둘(부품을 어디까지 주나, 폰에서도 그리나)의 추천을 듣고. 폰 쪽 추천은 "답하는 데 필요한 부품만 그리고 표와 chart는 글로 바꿔 보인다"였다:

> 표 차트 같은 걸 모바일 반응형으로 만들어두고 폰에서도 보이게끔 ㄱㄴ? 1은 추천대로 ㄱㄱ a2ui에서 가능한 것들로

## A2UI가 무엇인가 (a2ui.org 문서 요지, 2026-11-29 읽음)

- agent가 화면을 **코드가 아니라 선언된 JSON**으로 보낸다. client는 자기 UI 부품으로 그것을 그린다. 실행되는 코드가 없어 안전하고, client의 디자인을 그대로 따른다.
- **catalog**: client가 그릴 줄 아는 부품과 각 부품의 속성 schema(JSON Schema), 함수, agent에게 줄 설명(`instructions`). agent는 catalog에 있는 부품만 쓴다. 한 surface 안에서 catalog 여럿을 섞을 수 있다(부품마다 `@catalogId`). 기본 catalog는 부품 18개(Row, Column, List, Card, Tabs, Modal, Divider, Text, Image, Icon, Video, AudioPlayer, Button, TextField, CheckBox, ChoicePicker, Slider, DateTimeInput)와 함수 14개(formatString, formatNumber, formatCurrency, formatDate, pluralize, required, regex, length, numeric, email, openUrl, and, or, not)다.
- **surface**: 화면 한 덩어리. 메시지는 `createSurface` → `updateComponents`(부품을 id로 잇는 평평한 목록) → `updateDataModel`(값)이다. 부품 속성은 값이거나 data model 경로(`@path`)에 묶이거나 함수 호출(`@call`)이다.
- **사람의 입력**: 입력칸·체크박스는 client 안의 data model만 바꾸고 agent에 가지 않는다. 단추를 누르면 `action`(이름, 묶인 값, 선택 `userMessage`)이 agent로 가서 다음 turn이 된다. v1.0은 turn 없이 agent 쪽 함수를 부르는 `callAgentFunction`, agent가 client 함수를 부르는 `callRendererFunction`도 있다.
- Gemini, Google Cloud, Opal, Flutter GenUI가 쓴다. React·Lit·Angular·Flutter·SwiftUI·Compose renderer가 있다.
- 같은 요청을 (1) 미리 만든 widget 고르기, (2) catalog 부품으로 즉석 조립, (3) 생성한 HTML을 sandbox에서 실행 셋으로 풀 수 있고, A2UI의 중심은 (2)다.

## 왜

- PRODUCT.md 4절 축 2: 사람에게 오는 interface가 채팅 글에 갇히면 안 된다. 6절은 "MVP에서는 채팅 안에서 앱의 부품을 가져다 쓰는 데까지"라고 한다.
- lophn의 지금 길 셋은 이 자리를 채우지 못한다.
  - 앱 카드(`visual.show`)는 **앱이 미리 만들어 release한 화면**만 띄운다(위 (1)). 앱이 없거나 그 화면이 없으면 글로 떨어진다.
  - artifact는 agent가 쓰는 HTML(위 (3))이지만 **탭으로 따로 열고, 사람이 누른 것이 agent에게 돌아가지 않는다.**
  - 질문 카드(`ask`)는 고정 모양(질문, 보기, 글 답)이다.
- 그래서 "후보 셋을 표로 견주고 하나 골라 줘", "이 설정 값들 확인하고 고쳐서 보내 줘" 같은 일이 긴 글과 글 답으로 오간다. (2)는 agent가 그때그때 lophn kit과 사람의 앱 부품으로 화면을 조립하고, 사람이 그 화면에서 고르고 고친 값이 그대로 agent에게 돌아간다.
- 사람은 앱 화면을 자리마다 나누는 지금 체계가 의미 없다고 본다. 덜어 내기로 정했다(정한 것 3).

## 지금 코드 (main `6eff26d35`, 제품 판 0.23.202)

- 메시지 조각(`packages/protocol/lophn-agent/message-content.ts`): `text`, `reasoning`, `app_card {app, view, params?}`, `harness_tool`, `shell`, `image`, `resource_link`, `resource`. agent·machine 답 본문은 합쳐 240 KiB까지.
- 대화에 시각물을 올리는 tool은 `visual.show` 하나다(`packages/core/apps/agent-tools/visual.ts`). 앱 선언의 `card` 자리 화면과 `params` schema를 검사하고 `app_card` part를 `recordMessage`로 올린다. ACP는 이것을 message 항목의 `cards`로 낸다(`architecture/acp.md`).
- desktop 대화는 `app_card`를 앱 view binding의 webview로 그린다(`renderer/conversation/message-list/message-body.tsx`, `workspace/visuals/`). 폰 대화(`packages/mobile/src/screens/session/thread.tsx`)는 앱 카드를 안내 글로 그린다.
- 앱 화면: 선언의 `screens[]`가 `{key, label, path, places, params?, tray?}`이고 `Place = "tab" | "panel" | "card" | "sidebar" | "tray" | "phone"`이다(`packages/protocol/apps/declaration/types.ts`). 화면마다 나갈 자리를 고른다. 이 체계는 `app-place` 로드맵(2026-11-07)에서 만들었다.
- kit: `@lophn/ui`(웹, 분류 8개: primitives, input, layout, navigation, data, feedback, overlay, reading)와 `@lophn/ui-native`(폰). 같은 token에서 나온다(`architecture/ui-kit.md`).
- 대화 markdown(`packages/design/components/reading/markdown/markdown.tsx`)은 HTML 블록을 실행하지 않고 원문 그대로 `<pre>`로 그린다.
- 공식 A2UI 웹 SDK(`@a2ui/react`·`@a2ui/web_core` 0.16.1)는 zod 3, Lit, signals에 기댄다. lophn은 zod 4.6.5와 React 19다.

## 제안

대화에 **UI surface**라는 메시지 조각을 더한다. agent가 A2UI v1.0 모양의 surface(부품 목록 + 값)를 보내면 대화가 lophn kit 부품과 사람의 앱 부품으로 그 자리에서 그리고, 사람이 단추를 누르면 그때의 값이 사람 메시지로 그 session에 돌아가 agent의 다음 turn이 된다.

```
agent ─ ui.show {A2UI createSurface(+components, dataModel)} ─▶ core 검사(catalog·id·크기) ─▶ message part `ui_surface`
      ─ ui.update {surface_id, components? | data?}           ─▶ 같은 surface의 새 판
대화 화면 ─ lophn catalog renderer
            ├ kit 부품: renderer가 @lophn/ui(폰은 @lophn/ui-native)로 바로 그린다
            └ 앱 부품: 그 앱의 봉한 화면 조각(앱 view binding)을 그 자리에 끼운다
사람의 입력 ─ 화면 안 data model
사람이 단추 ─▶ ACP send (via surface: action 이름 + 묶인 값 + 읽을 한 줄) ─▶ 새 turn
```

### 프로토콜: A2UI 틀 위에 lophn catalog

사람은 "우리 kit을 쓰려면 우리만의 프로토콜을 만들어야 할 것 같다"고 했다. agent의 판단은 **틀은 A2UI v1.0 그대로, 부품만 lophn catalog**다.

- A2UI는 부품 목록을 **그리는 쪽이 정하게** 짜여 있다. 규격은 틀(surface, 부품 id 목록, data model, action)뿐이고 어떤 부품이 있는지는 catalog가 말한다. Google Maps의 agentic UI toolkit도 기본 catalog에 자기 부품(GoogleMap, PlaceDetailsCompact)을 더한 catalog 하나다.
- 그래서 kit을 쓰려고 틀을 새로 지을 필요가 없다. 따로 지으면 얻는 것이 없고, A2UI를 말하는 바깥 agent·MCP server와 A2UI skill을 쓰는 harness의 화면을 받을 길을 잃는다.
- lophn catalog는 셋을 합친 것이다.
  - **kit catalog**: lophn이 내놓는 부품. A2UI 기본 부품 18개의 이름과 속성을 그대로 받고 kit 부품으로 그린다(번역은 이 짝 표 하나다). 기본에 없는 kit 부품(표, 간단한 chart, 상태 badge 등)을 더한다. 더하는 것은 정한 것 5다.
  - **앱 catalog**: 사람의 앱이 내놓는 부품(정한 것 2). 앱 하나가 catalog 하나다.
  - agent는 workspace prompt에 실린 catalog 설명대로 쓴다. 앱 부품은 그 앱을 쓸 수 있는 agent에게만 보인다(앱 skill과 같은 규칙).

### 앱 부품

- 앱 선언에 `components[]`를 더한다: `{name, description, props: JSON Schema, path}`. `path`는 화면 build가 내는 부품 entry다. 지금 `card` 자리 화면이 이것으로 바뀐다(`card` 자리를 없앤다, 정한 것 3).
- 앱 부품은 AI가 짠 앱 코드라 대화 renderer 안에서 바로 돌리지 않는다. 지금 앱 카드처럼 앱 view binding(release 고정, 봉한 webview)으로 그 부품 자리에 끼운다. 부품 속성은 view `params`로, 부품이 낸 action은 surface의 action으로 올린다.
- 앱 부품의 kit은 앱이 고정한 판의 `@lophn/ui`다(앱 화면과 같다).

### harness GUI

- harness agent(Claude Code, Codex, OpenCode, omp, agy)는 lophn agent의 tool `ui.show`/`ui.update`와 짝인 CLI `lophn ui show|update`로 surface를 그 탭의 대화에 올린다. harness skill에 적는다(browser·visual과 같은 길).
- A2UI skill(`npx skills add a2ui-project/a2ui`)을 쓰는 harness가 답 글에 `<a2ui>…</a2ui>` 블록을 쓰면 harness-gui adapter가 그 블록을 surface로 바꾼다(같은 검사를 거친다). 다섯 harness 가운데 스스로 A2UI를 내는 것은 확인되지 않았다.

### harness 자신의 화면 기능: agy의 generative UI (2026-11-29 조사)

사람의 `agy` 1.5.19 실행 파일을 읽어 확인한 것:

- agy의 화면 기능은 **A2UI가 아니다.** 내장 skill `generative_ui`가 있다. agent가 Tailwind와 inline JS로 된 HTML file 하나를 자기 artifact 폴더(`~/.gemini/antigravity-cli/brain/<대화>/…`)에 쓰고, 답 글에 `<agent-embed src="file:///…/widget.html"></agent-embed>`를 넣으면 agy 화면이 그 자리에 iframe으로 그린다(450px 이하는 대화 안, 크면 옆 panel artifact). Tailwind는 `https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js` 하나만 허용하고, 색은 host가 넣는 CSS 변수(`--background`, `--card`, `--foreground`, `--primary`, `--chart-1`…`6` 등)와 `themechange` event를 쓴다. 기본 실험 값 `jetski-generative-ui`가 켜져 있다.
- 실행 파일에 A2UI 이름(Vertex AI의 `A2uiClientContext` proto)이 있지만 CLI가 A2UI surface를 내는 길은 보이지 않았다.
- 사람의 agy 대화 기록에는 `<agent-embed>`를 쓴 적이 없다. `agy acp`(lophn harness GUI가 붙는 길)에서도 이 skill이 붙는지는 확인하지 못했다.
- **지금 lophn harness GUI에서는** 그 tag가 글로 보인다(위 markdown 규칙). 위젯은 보이지 않는다. 코드로 확인했고 실제 agy turn으로 재현하지는 않았다.

harness GUI 원칙(사람, 2026-11-25: 각 harness GUI는 그 CLI 자신이 하는 대로 한다)에 따라:

- **agy GUI는 `<agent-embed>`를 agy처럼 대화 안에 그린다.** adapter가 답 글의 tag를 "harness widget" 조각으로 바꾸고, 화면은 그 file을 artifact와 같은 봉한 view(폴더 밖 읽기와 바깥 network를 막음)로 대화 안에 높이 450px(넓은 창 800px)까지 끼운다. 더 크면 [Open]이 artifact 탭(file source)으로 연다.
- Tailwind URL 하나는 바깥에 나가지 않고 lophn이 판을 고정해 품은 같은 file로 답한다. 테마 변수는 lophn token을 agy 이름에 짝지어 넣고, 테마가 바뀌면 `themechange`를 보낸다.
- 읽는 file은 그 agy 대화의 artifact 폴더 안만이다. 그 밖 경로의 tag는 글로 둔다.
- 이것은 A2UI surface가 아니라 agent가 쓴 HTML이다. 보기만 하고 누른 것이 agent에게 돌아가지 않는다(agy에서도 그렇다).

## 정한 것

1. **A2UI가 맞다. surface는 대화 안에 뜬다.** (사람, 2026-11-29)
2. **"사용자 컴포넌트"는 사람의 앱이 내놓는 부품이다.** 예: Masup의 사용량 막대. 앱이 부품(이름, 설명, 속성 schema)을 내놓으면 agent가 대화 안 surface에서 kit 부품과 섞어 쓴다. 지금 앱마다 따로 만드는 대화 카드 화면이 이 부품으로 바뀐다. 바깥 UI library 부품을 앱에 들이는 일은 이 주제가 아니다. (사람, 2026-11-29)
3. **앱의 화면 모델을 덜어 낸다. 앱 화면은 하나다.** (사람, 2026-11-29) 아래 "사람이 정할 것"에 있던 세 안 가운데 A다.
   - 앱은 화면 여럿에 자리(`tab`, `panel`, `card`, `sidebar`, `tray`)를 골라 붙이지 않는다. 화면은 하나이고 열릴 때 자리와 인자를 받아 맞춘다. 앱 안의 다른 부분은 인자로 연다.
   - `card` 자리는 없애고 앱 부품이 맡는다. 폰 화면은 build가 달라 따로 남는다.
   - sidebar와 tray에 서는 것은 앱 선언의 화면 칸이 아니라 plugin 칸이 적는다(`roadmap/plugin.md` 모양 1). 탭과 panel은 선언하지 않고 어느 앱이든 열 수 있다.
   - 버린 안: B(`card`만 없앤다. 사람이 말한 의미 없는 구분이 대부분 남는다), C(앱 화면도 surface로. 앱의 표현이 크게 좁아지고 모든 앱을 다시 짓는다).
   - 치르는 것: 자리마다 전혀 다른 화면을 따로 둘 수 없다(한 화면 안에서 자리와 인자로 바꾼다). Mahas·Masup을 고쳐 다시 release한다.

4. **단추가 하는 일은 부품이 정한다. 한 가지로 묶지 않는다.** (사람, 2026-11-29) 갈래는 셋이다(agent가 정리).
   - kit 단추의 action: 누른 단추와 묶인 값이 사람 메시지로 그 session에 돌아가 agent의 다음 turn이 된다(A2UI의 기본 길, 기술 결정 4).
   - catalog가 정한 화면 쪽 함수(`openUrl` 같은 것): turn 없이 그 자리에서 돈다.
   - 앱 부품 안의 동작: 그 앱이 정한다. 자기 operation을 바로 부를 수도 있고(지금 앱 화면이 하는 것과 같다. 봉한 release의 code이고 그 앱의 grant로 돈다), action을 surface로 올려 agent에게 돌려보낼 수도 있다.
   - 열지 않는 것은 하나다: kit 단추에 "아무 앱 command를 이 인자로 바로 부른다"를 묶는 함수는 catalog에 두지 않는다. 화면을 짠 것이 agent라 command와 인자를 agent가 고른 호출이 승인 없이 돌게 된다. turn 없이 바로 도는 단추가 필요하면 그 앱이 그런 부품을 내놓는다.

5. **kit catalog는 A2UI 기본 부품 18개에 표, 막대·선 chart, 상태 표시, 견주기(diff)를 더한다.** (사람이 추천을 받음, 2026-11-29) 더하는 것은 A2UI의 catalog 넓히기(자기 부품을 더한 catalog)로 하고, lophn kit에 이미 있는 부품만 더한다(`packages/design/components/data`의 table·chart, `feedback`의 status-mark, `reading`의 diff-view). 부품이 늘수록 agent의 prompt에 싣는 설명이 길어지므로 이 넷으로 시작한다.
6. **폰에서도 그린다. 표와 chart도 폰에서 보인다.** (사람, 2026-11-29) 방법은 agent가 정했다.
   - 폰 앱은 webview 없이 React Native로 그린다(mermaid도 parser와 native view로 그린다, `packages/design/native/reading/mermaid.ts`). 그래서 desktop의 반응형 화면을 폰에 그대로 띄우는 길은 없고, 같은 surface JSON을 폰 kit 부품으로 따로 그린다. 이것이 A2UI가 뜻한 꼴이다(기기마다 자기 부품으로).
   - 표: 폰의 markdown이 이미 표를 그린다(칸이 폭을 나눠 쓰다가 최소 폭에 닿으면 옆으로 민다, `native/reading/markdown.tsx`). 그 view를 부품으로 꺼내 쓴다.
   - chart: desktop chart의 치수 계산은 DOM을 모르는 순수 함수다(`components/data/chart/geometry.ts`, `bar-layout.ts`). 폰은 그 계산을 같이 쓰고 그리기만 `react-native-svg`로 한다(폰 앱에 이미 든 의존이다).
   - 상태 표시와 diff: 폰 kit의 `feedback/status`와 `reading/code-block`으로 그린다.
   - 기본 18개 가운데 폰 kit에 없는 것(탭, slider, 날짜 입력, 그림, modal 등)은 폰 kit에 더한다. 아직 못 그리는 부품은 글로 바꿔 보이고 surface 전체를 버리지 않는다.
   - 부품은 놓인 폭에 맞춰 스스로 접힌다. desktop에서도 surface는 좁은 대화 칸과 넓은 칸에 다 뜬다.
   - 앱 부품은 폰에서 안내 글로 둔다(앱의 폰 화면 build가 따로다).

## 기술 결정 (agent)

1. **renderer는 직접 짓는다.** 공식 `@a2ui/react`는 zod 3, Lit, signals를 끌고 오고 lophn kit이 아니라 자기 부품을 그린다. A2UI v1.0 wire schema(zod 4)와 해석기(평평한 목록 → tree, `@path` 묶기, 기본 함수)는 `packages/protocol`에 두고, 부품 짝은 웹 `@lophn/ui`, 폰 `@lophn/ui-native`로 따로 만든다. 공식 schema JSON을 기준으로 맞춘다. 이유: 의존을 줄이고 kit이 정본이라는 `ui-kit.md`를 지킨다.
2. **저장은 A2UI v1.0 JSON 그대로다.** message part `ui_surface {surface_id, revision, messages}`. `ui.update`는 같은 `surface_id`의 새 판을 올리고 화면은 마지막 판만 그린다(옛 판은 접힌 기록). surface 하나는 64 KiB까지(본문 상한 240 KiB 안).
3. **검사는 core가 한다.** `ui.show`·`ui.update`는 catalog에 없는 부품, 맞지 않는 속성, 끊긴 id, 크기 초과를 `invalid_input`으로 돌려보내 agent가 고치게 한다(A2UI SDK의 compiler 자리). 사람 화면에 깨진 surface가 가지 않는다.
4. **action은 사람 메시지다.** 단추는 ACP `send`에 `via: {surface, action}`과 묶인 값을 싣는다. 대화에는 "<단추 이름> + 값 요약" 한 줄로 보인다. 값은 agent에게 `lophn-ui-action` tag의 data로 간다(지시가 아니다). 답한 판의 단추는 잠근다.
5. **`callAgentFunction`·`callRendererFunction`은 첫 판에 두지 않는다.** turn을 거치지 않는 길은 승인과 기록 경로가 새로 필요하다.
6. **코드도 바깥 network도 없다.** `openUrl`은 browser 탭으로 연다. Image·Video·AudioPlayer는 바깥 URL을 그리지 않고 message 이미지 blob(`image` part와 같은 저장)만 쓴다.
7. **`visual.show`와 `app_card`는 `ui.show`와 surface 안 앱 부품으로 흡수한다.** 옛 `app_card` part는 migration으로 앱 부품 하나짜리 surface로 옮긴다(옛 경로를 남기지 않는다, AGENTS.md 호환성).

## 사람이 정할 것

없다.

## 단계

1·2·4는 끝났다(0.23.206). 3은 계획 `app-declaration`이다.

1. **화면 밖**: A2UI v1.0 schema와 해석기, lophn kit catalog 정의(부품 schema와 agent 설명), `ui_surface` part와 migration, tool `ui.show`/`ui.update`와 CLI, core 검사, ACP 항목과 action 입력, workspace prompt의 catalog 설명, harness skill.
2. **화면(renderer)**: desktop 대화의 surface renderer(kit 부품 짝), 앱 부품 자리(앱 view binding), action 한 줄 표시와 잠금. 폰 대화의 renderer와 폰 kit에 더할 부품(정한 것 6).
3. **앱 부품과 앱 화면 정리**: 선언 `components[]`, 화면 build, 화면 모델 덜기(`screens[]`와 `places`를 없애고 화면 하나로, 정한 것 3), 앱 SDK guide·skill과 `migrate-sdk` 메모, 사람의 앱(Mahas, Masup) 옮기기. `roadmap/plugin.md` 단계 3(sidebar·tray·단축키를 plugin 칸으로)과 한 일이다: 선언의 큰 판을 한 번만 올리고 앱을 한 번만 다시 release하게 한다.
4. **harness GUI**: `<a2ui>` 블록 변환, agy `<agent-embed>` widget 그리기.

## 다른 roadmap과 맞닿는 곳 (2026-11-29, plugin roadmap을 쓴 session이 검수해 더함)

**`roadmap/plugin.md`**

1. **앱 선언을 한 번에 고친다.** plugin roadmap은 sidebar·tray·단축키를 앱 선언의 plugin 칸으로 옮기고, 이 문서는 화면 모델을 덜고 `card`를 앱 부품으로 바꾼다. 둘 다 `@lophn/declaration`의 큰 판을 올린다. 한 변경으로 묶는다(단계 3).
2. **surface renderer를 대화 밖에서도 쓴다.** plugin roadmap에는 값만 내고 shell이 그리는 자리(session 줄 배지, 창 머리 단추, composer pill, 상태 줄, tray 값)가 있다. 그 자리들이 값의 꼴을 따로 짓지 않고 이 문서의 renderer와 kit catalog를 쓴다(자리마다 쓸 수 있는 부품을 좁힌다). 그래서 renderer와 catalog는 대화 화면에 묶이지 않게 짓는다: 해석기와 부품 짝은 대화 component 밖에 두고, catalog는 "어느 부품을 허락하나"를 인자로 받는다.
3. **대화 화면이 slot으로 다시 조립된다.** plugin roadmap은 대화 화면의 내장 부분을 등록 꼴(slot)로 옮겨 plugin이 줄을 바꿀 수 있게 한다. `ui_surface` 조각과 agy widget 조각은 그때 "조각 종류로 고르는 slot"의 한 key가 된다. 어느 쪽이 먼저 land되든 뒤에 오는 쪽이 맞춘다.
4. **harness GUI adapter 계약이 plugin에 열린다.** plugin roadmap은 `HarnessGuiAdapter` 계약을 plugin이 채울 수 있게 연다. 이 문서의 adapter 일(`<a2ui>` 블록을 surface로, agy `<agent-embed>`를 widget 조각으로)은 그 계약이 내는 것에 든다. 이 문서가 먼저 land되면 그 모양으로 열리고, 뒤에 land되면 계약의 판을 올리고 옮기는 메모를 쓴다.
5. plugin은 desktop 창의 것이고 폰에서 돌지 않는다(plugin roadmap). surface는 data라 폰에서도 그린다(정한 것 6). 어긋나지 않는다.

**object graph(`architecture/object-graph.md`. roadmap은 끝나 지웠다)**

6. `ui_surface` 조각이 앱 부품을 가리킨다(앱과 부품 이름). object graph가 정한 원칙(기록은 남기고 "지워진 대상"으로 보인다)에 따라, 앱을 지우거나 보관하거나 release가 부품을 빼도 지난 대화의 surface는 남고 그 부품 자리를 "앱 없음"으로 그린다. 지금 `app_card`가 하는 것과 같다. 이 참조를 그 module에 선언한다.

## 같이 고칠 문서 (계획을 열 때)

- `architecture/`에 surface 문서를 새로 쓴다(문제, 모델, 지키는 것, 결정). `app-call.md`의 앱 화면·`visual.show`, `acp.md`의 card 항목, `harness-gui.md`(agy widget, `<a2ui>`), `ui-kit.md`(kit catalog), `workspace-layout.md`(자리), `phone-screen.md`(폰 대화).
- `boundary-catalog.yaml`, `module-catalog.yaml`, `project-docs/flows/`(tool, CLI, ACP 입력).
- 앱 SDK guide·template과 `migrate-sdk` 메모(선언 `components[]`, `card` 제거).
- `PRODUCT.md` 6절의 "채팅 안에서 앱의 부품을 가져다 쓰는 데까지"는 이 일로 채워진다(사람이 고치는 문서라 제안만 한다).

## 하지 않는 것 (초안)

- agent가 쓴 코드를 실행하는 surface(A2UI의 MCP App, sandbox HTML). 그 자리는 artifact와 앱이다. agy widget은 agy 원칙을 따르는 harness GUI의 일이고 lophn agent에게는 주지 않는다.
- 바깥 A2UI agent·MCP server와 A2UI로 직접 잇기(A2A extension, AG-UI transport). 저장 모양만 맞춰 둔다.
- A2UI Express 같은 축약 입력 형식. agent는 JSON으로 쓴다.
- 질문 카드(`ask`)를 surface로 바꾸기. 승인·질문은 그대로 둔다.
- 바깥 UI library 부품을 앱이나 catalog에 들이기(정한 것 2).
