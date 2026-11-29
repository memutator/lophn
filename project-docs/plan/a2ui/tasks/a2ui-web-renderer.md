# a2ui-web-renderer

desktop의 surface renderer를 짓는다: 해석기 결과를 `@lophn/ui` component로 그리는 짝 표와 `SurfaceView`. 대화 화면을 모르고 허락하는 catalog를 인자로 받아, 계획 `plugin`의 값만 내는 자리도 같은 renderer를 쓴다. 대화에 다는 것은 a2ui-web-conversation이다.

- 단위: a2ui-web (wave 2)
- 선행: a2ui-contract
- 소유(이 task만 고친다):
  - `packages/shell/renderer/surface/`(새 폴더: `surface-view.tsx`, component 짝 표, module CSS)
  - `tools/wireframes/pages/screens/surface.tsx`(새 file: catalog의 component마다 가짜 surface를 그리는 Screens page)
  - `packages/shell/renderer/icons/surface.ts`(새 file: A2UI 아이콘 이름 → lucide 표)
- 읽을 것:
  - 계약: `project-docs/plan/a2ui/tasks/a2ui-contract.md`의 "kit catalog" 표(web 열), "해석기", "renderer 계약", "앱 component 자리"
  - 재료: `project-docs/products/roadmap/a2ui.md`의 정한 것 4·5·6(폭에 맞춰 접힌다), 기술 결정 1·6
  - architecture: `ui-kit.md`(kit이 정본, 분류, chart, gallery의 Screens 묶음), `agent-chat.md`(지키는 것 16·17: 바깥 image와 link), `layers.md`(shell은 protocol·base·design만)
  - boundary·module: `boundary-catalog.yaml`의 `shell`, `design-api`, `module-catalog.yaml`의 `packages/shell/renderer`
  - 본보기(kit): `packages/design/components/{data,feedback,reading,input,navigation,overlay,layout,primitives}/mod.ts`의 "언제 쓰나" 줄
  - skill: `.claude/skills/ui-design/SKILL.md`
- 계약:
  - 쓰는 것: `packages/protocol/a2ui/`(`surfaceTree`, `resolveValue`, `setDataPath`, `resolveAction`, `runChecks`, `KIT_CATALOG`, `KitProps`, `icons.ts`, `actionLine`), `AcpSurface`, `packages/shell/renderer/line-diff.ts`의 `compareLines`(Diff)
  - 내놓는 것: `SurfaceView`(계약의 props 그대로). 짝 표는 `Record<KitComponentName, …>`로 두어 catalog에 component가 늘면 type 검사가 빠진 짝을 잡는다. `onAction`은 `actionLine`으로 만든 `label`을 같이 준다. `catalog`에 없거나 그리지 못하는 component, `renderApp`이 없는 앱 component는 그 자리의 한 줄 글이다.

## 정한 것

- `@lophn/ui`에 없는 것(Row·Column·List의 칸, Text, Divider, Image, Slider)은 kit에 더하지 않고 renderer 안에서 token CSS로 그린다: 사용자 앱이 그대로 쓸 kit component가 아니고(`ui-kit.md` 범용 기준), kit에 더하면 SDK 판과 gallery Kit page가 따라온다.
- 사람이 보고 승인할 곳은 gallery Screens의 page 하나다: 승인된 wireframe이 없어 실제 renderer를 가짜 surface로 그린다.
- component 하나가 그리다 던지면(kit `Card`는 Card 안 Card에서 던진다, chart는 맞지 않는 data를 거절한다) 그 자리만 한 줄 글로 바꾼다: 정한 것 6("못 그리는 부품은 글로, surface 전체를 버리지 않는다")을 화면 쪽에서도 지키고, 대화 전체가 깨지지 않게 한다.
- Card 안의 Card는 안쪽을 Card 틀 없이 자식만 그린다: kit `Card`가 겹침을 막고(`layout/card/card.tsx`) core 검사는 겹침을 거절하지 않는다.
- Text는 markdown으로 읽지 않고 글 그대로 그린다: link와 image를 그리면 `agent-chat.md` 지키는 것 16·17을 renderer가 다시 져야 한다.
- Modal의 Dialog 제목은 고정 i18n 글이다: A2UI Modal에는 제목 칸이 없고 kit `Dialog`는 `title`을 꼭 받는다.
- Button의 `label`(→ `actionLine`)은 event의 `userMessage`가 있으면 그것, 없으면 자식 Text의 글, 그것도 없으면 component id다: A2UI의 `userMessage`가 "사람 말로 보일 글"이라는 뜻이다.
- `locked`는 event 단추와 입력칸을 끄고 `openUrl` 단추는 둔다: `openUrl`은 turn 없이 화면에서 도는 함수이고(정한 것 4) 답이 아니다.
- Table의 `time` 열은 상대 시각이 아니라 `locale`·`timeZone`의 절대 날짜·시각 글(`text` 열)로 그린다: 지난 대화의 판은 시간이 지나도 같은 글로 읽혀야 한다.
- DateTimeInput의 값은 desktop `DatePicker`·`TimePicker`와 같은 글 꼴이다: `enableDate`만이면 `YYYY-MM-DD`, `enableTime`만이면 `HH:mm`, 둘 다면 `T`로 이은 `YYYY-MM-DDTHH:mm`(폰 renderer도 같다, planner가 정함).

## 할 일

1. gallery부터 짓는다(`ui-design` skill "새 화면(page) 만들기"). `tools/wireframes/pages/screens/surface.tsx`에 `surfaceArea: Area`(id `surface`, title `Surface`)를 만들고 아래 page를 둔다. page는 `SurfaceView`를 `catalog={KIT_CATALOG}`, `locale="en"`, `timeZone="UTC"`, `onOpenUrl`·`onAction`은 마지막 `label`을 page 아래 한 줄(token inline style)에 보이는 것으로 그린다. `now`는 고정 시각이다. 가짜 surface는 이 file 안의 A2UI 메시지에서 `checkSurface(messages, {catalogs: [KIT_CATALOG]})`를 거쳐 `normalizeSurface`로 만든 `AcpSurface`이고, 통과하지 않으면 던진다(catalog가 바뀌면 smoke가 잡는다). 그림 하나는 `imageUrl`이 고정 `data:` URL로 답하고 나머지 sha는 null이다(core 검사는 그 session에서 읽히는 hash만 받지만 gallery는 검사 뒤의 화면만 본다). 근거: `ui-design` skill, `ui-kit.md`(gallery의 Screens 묶음), 이 brief의 정한 것 2.
   - `surface-layout`: Row·Column·List(template 포함)·Card(안에 Card 하나)·Tabs·Modal(단추로 연다)·Divider(가로·세로)·Text(variant 전부)·Image(그린 것, 못 읽은 것)·Icon(이름, `svgPath`)·Video·AudioPlayer
   - `surface-inputs`: TextField 세 variant, CheckBox, ChoicePicker 세 모양(여럿 고르기, 하나 고르기, filterable), Slider, DateTimeInput 세 모양, Button 세 variant, `@checks`가 실패한 칸과 그래서 꺼진 단추
   - `surface-data`: Table(text·number·time 열과 `@path` 행), BarChart(쌓은 것 포함), LineChart, StatusMark 다섯 tone, Diff
   - `surface-narrow`: 같은 form surface를 360px 칸과 760px 칸에 나란히(무대 폭은 inline style)
   - `surface-locked`: `locked`인 같은 form
   - `surface-fallback`: catalog에 없는 component, `@catalogId: appCatalogId(...)`인 앱 component(`renderApp` 없음), `narrowCatalog(KIT_CATALOG, [...])`로 Table을 뺀 catalog에 Table이 든 surface
2. `packages/shell/renderer/surface/surface-view.tsx`에 `SurfaceView`(계약 "renderer 계약"의 props 그대로, `memo`로 내보낸다. 같은 `surface`·`locked`면 다시 그리지 않는다). 근거: 계약 "해석기", "renderer 계약".
   - `foldSurface(surface.messages)`로 상태를 얻고 data model은 `useState`로 쥔다. `surface.surface_id`나 `revision`이 바뀌면 그 판의 data model로 다시 시작한다.
   - `surfaceTree(state, [catalog])`가 실패하면(끊긴 id, 순환, root 없음: core 검사를 거치지 않은 옛 data) surface 자리 전체를 한 줄 글로 둔다.
   - 바깥 칸은 `data-surface`·`data-revision`을 달고 `container-type: inline-size`다.
   - 이 폴더는 `packages/shell/renderer/conversation/`을 import하지 않는다(정한 것 "renderer와 catalog는 대화 화면에 묶지 않는다", README). 쓰는 것은 `packages/protocol/a2ui/`, `@lophn/ui/*`, `@lophn/i18n`, `../line-diff.ts`, `../icons/`뿐이다(`layers.md`: shell은 protocol·base·design만).
3. `packages/shell/renderer/surface/components.tsx`에 짝 표 `KIT_COMPONENTS: { [N in KitComponentName]: (p: { props: KitProps<N>; node; scope }) => ReactNode }`. `scope`는 data, `setData`(→ `setDataPath`), `locked`, `locale`, `timeZone`, `imageUrl`, `onAction`, `onOpenUrl`, 자식 그리기다. 값은 모두 `resolveValue`로 푼다. 근거: 계약 "kit catalog" 표의 web 열, `KitProps`.
   - Row·Column·List: renderer의 flex 칸(`surface.module.css`, 간격은 `--space-*`). `justify`·`align`은 flex 칸으로, `weight`는 `flex-grow`. Row는 줄을 넘기고(`flex-wrap`), 좁은 칸(`@container`)에서는 세로로 선다. List `direction: horizontal`은 가로 scroll이다.
   - Card → `layout/Card`(겹치면 정한 것대로). Tabs → `navigation/Tabs`·`TabList`·`Tab`·`TabPanel`(고른 탭은 화면 state). Modal → `trigger`를 그리고 누르면 `overlay/Dialog`에 `content`. Divider → token 선(axis).
   - Text → variant마다 typography token, 글 그대로. Image → `url`의 `lophn-image:<sha>`를 `imageUrl(sha)`로 바꿔 `<img alt={description}>`(`fit`은 `object-fit`, `variant`는 크기 token). null이면 description을 쓴 한 줄이다. 다른 URL은 그리지 않는다(기술 결정 6, core가 이미 거절한다). Icon → `primitives/Icon`에 `packages/shell/renderer/icons/surface.ts`(새 file `surfaceIcons`)의 lucide 표(key는 계약 `icons.ts`의 이름). `{svgPath}`는 `viewBox="0 0 24 24"` `<svg><path d>`를 `currentColor`로. 모르는 이름은 빈 칸이다. Video·AudioPlayer → 한 줄 글(description이 있으면 붙인다).
   - Button → `primitives/Button`(`primary`→`primary`, `default`→`secondary`, `borderless`→`ghost`), 자식을 단추 안에 그린다. 누르면 `resolveAction`: `event`면 `onAction({surface, revision, component, action: name, context, label: actionLine({label, context})})`(label은 정한 것), `open_url`이면 `onOpenUrl(url)`. 자기 `runChecks`가 실패하면 꺼진다.
   - TextField → `input/Field` + `Input`(`shortText`, `number`는 `type="number"`) / `Textarea`(`longText`). CheckBox → `input/Checkbox`. ChoicePicker → `multipleSelection`은 `Checkbox` 묶음, 하나 고르기에 `filterable`이면 `SearchSelect`, 아니면 `SegmentedControl`. Slider → renderer의 `<input type="range">`(token CSS)와 label. DateTimeInput → `DatePicker`(`enableDate`)와 `TimePicker`(`enableTime`), 값 꼴은 정한 것. 입력은 모두 `setDataPath`로 그 `@path`를 바꾸고 `runChecks`의 첫 message를 Field 오류로 보인다.
   - Table → `data/Table`(`kind` `text`·`number`, `unit`, `time`은 정한 것, `rows`는 값이나 `@path`, `rowKey`는 행 번호). BarChart·LineChart → `data/BarChart`·`LineChart`(`x`는 `Date`로, `xLabel`). StatusMark → `feedback/StatusMark`(tone 이름이 token `status`의 key와 같다). Diff → `reading/DiffView`에 `compareLines(before, after)`와 `maxLines`.
   - `DatePicker`·`TimePicker`·`Table`이 받는 `now: Date`는 계약 props의 `now: () => number`에서 만든다. renderer가 전역 시각을 읽지 않는다(AGENTS.md "코드"). gallery page는 고정 시각을 넘긴다.
4. 짝 표 밖의 것은 그 자리의 한 줄 글이다(`surface-view.tsx`): `catalog.components`에 없는 이름(좁힌 catalog 포함)은 "이 component는 여기서 못 그린다"와 이름, `@catalogId`가 `lophn:app:`인 component는 `renderApp`이 있으면 `renderApp({app, component, props})`, 없으면 "앱 component" 한 줄. component마다 error boundary를 둬 던지면 같은 한 줄로 바꾼다(정한 것). 근거: 계약 "renderer 계약", "앱 component 자리", roadmap 정한 것 6.
5. 문구는 i18n key다(`packages/design/i18n/catalog/conversation.ts`, `conversation.label.surface-*`: 못 읽는 surface, 못 그리는 component, 앱 component, 그림 없음, media, Modal 제목). key만 더한다. 근거: `ui-design` skill 3.

## 끝남

- `npm run check`가 통과한다.
- `node packages/shell/renderer/build.ts`가 선다.
- 위험 test: 없음. 화면이고(write-test "쓰지 않는 test"), 바깥 그림은 core의 `checkSurface`(a2ui-contract의 test)와 shell CSP `img-src 'self' data: blob:`가 막는다.
- (화면) `npm run wireframes`가 되고, gallery의 `surface-layout`·`surface-inputs`·`surface-data`·`surface-narrow`·`surface-locked`·`surface-fallback`이 `SurfaceView`로 그려진다. headless Chrome으로 light·dark를 찍어 본다(`harness-gui` skill "확인"의 명령, `#/<page-id>`).
- 남지 않음: `grep -rn "conversation/" packages/shell/renderer/surface`가 0줄이다(renderer가 대화 화면을 모른다).

## 보고

- 바꾼 file
- 통과한 check와 찍은 gallery 그림 path
- 등록할 것: `tools/wireframes/pages/index.ts`(`surfaceArea`를 Screens에), i18n catalog `packages/design/i18n/catalog/conversation.ts`의 새 key(key만 더하고 lead가 merge 때 두 쪽을 남긴다), `packages/shell/renderer/icons/mod.ts`의 `surfaceIcons` export 한 줄
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
