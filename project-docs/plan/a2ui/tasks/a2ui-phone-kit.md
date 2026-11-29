# a2ui-phone-kit

폰 kit(`@lophn/ui-native`)에 surface가 쓰는데 없는 component를 더하고 폰 surface renderer를 짓는다. 표는 markdown의 표 view를 component로 꺼내고, chart는 desktop의 치수 계산을 같이 쓰며 `react-native-svg`로 그린다. 폰 renderer는 대화 화면을 모른다(대화에 다는 것은 a2ui-phone-conversation). `packages/mobile`과 `packages/design/native`는 `npm run check` 밖이라 끝남에 `cd packages/mobile && npm ci && npm run typecheck && npm test`가 든다.

- 단위: a2ui-phone (wave 2)
- 선행: a2ui-contract
- 소유(이 task만 고친다):
  - 폰 kit: `packages/design/native/data/`(새 폴더: `table.tsx`, `chart.tsx`), `packages/design/native/input/{slider.tsx,date-time-input.tsx}`(새 file), `packages/design/native/primitives/image.tsx`(새 file), `packages/design/native/reading/markdown.tsx`(표 view를 `data/table.tsx`로 옮긴다), `packages/design/native/{mod.ts,guide.md,package.json}`(0.4.0 → 0.5.0)
  - SDK 판: `packages/core/agent-workspaces/skills/migrate-sdk/ui-native-0.5.0.md`(새 file), `packages/sdk/app-ui-native/package.json`(`@lophn/ui-native` pin, 1.12.3), `packages/sdk/app-ui-native/guide.md`(peer 표와 자기 판), `packages/core/agent-workspaces/skills/migrate-sdk/app-ui-native-1.12.3.md`(새 file), `packages/core/apps/packages/vendor.ts`(`UI_NATIVE` 규칙: chart 계산 file을 사본에 싣는다), `packages/core/apps/packages/install_test.ts`(`tinyPackages`)
  - 폰 의존(`d3-scale`): `packages/mobile/{package.json,package-lock.json,tsconfig.json}`
  - 폰 renderer: `packages/mobile/src/surface/`(새 폴더: `surface-view.tsx`, component 짝 표)
  - 폰 kit gallery: `packages/mobile/src/gallery/parts.tsx`
- 읽을 것:
  - 계약: `project-docs/plan/a2ui/tasks/a2ui-contract.md`의 "kit catalog" 표(폰 열), "해석기", "renderer 계약", "앱 component 자리"
  - 재료: `project-docs/products/roadmap/a2ui.md`의 정한 것 6(폰에서 그리는 방법 전부)
  - architecture: `ui-kit.md`의 "폰 UI kit"(문구는 i18n key, accessibility 이름과 role, 앱 화면 안의 Sheet 층, 사본 `sdk/ui-native/<판>`), `phone-screen.md`(폰 화면 build와 host module), `layers.md`
  - boundary·module: `boundary-catalog.yaml`의 `design-native`, `mobile`, `sdk-api`, `module-catalog.yaml`의 `packages/design/native`, `packages/mobile`
  - 본보기: `packages/design/native/reading/markdown.tsx`(표, "Native has no table layout" 줄), `packages/design/native/reading/mermaid.ts`(parser와 native view), `packages/design/components/data/chart/{geometry.ts,bar-layout.ts}`(DOM 없는 치수 계산), `packages/design/native/conversation/activity.tsx`의 `DiffLine`
  - skill: `.claude/skills/sdk-note/SKILL.md`, `packages/mobile/README.md`
- 계약:
  - 쓰는 것: `packages/protocol/a2ui/`(`surfaceTree`, `resolveValue`, `setDataPath`, `resolveAction`, `runChecks`, `KIT_CATALOG`, `KitProps`, `icons.ts`, `actionLine`), `AcpSurface`, `packages/shell/renderer/line-diff.ts`의 `compareLines`
  - 내놓는 것: 폰 kit의 `Table`, `BarChart`, `LineChart`, `Slider`, `DateTimeInput`, `Image`(`@lophn/ui-native` 0.5.0. 앱의 폰 화면도 쓴다). 폰 `SurfaceView`(계약의 props 그대로, `renderApp`은 받지 않고 앱 component는 늘 한 줄). 짝 표는 `Record<KitComponentName, …>`이다. 폰 kit에 이미 있는 것(Card, Tabs, Sheet, Divider, Text, Icon, Button, Field·Input, Checkbox·Radio, FilterChips, StatusMark)은 그대로 쓴다.

## 정한 것

- 새 kit component는 React Native core와 이미 든 peer(`react-native-svg`, `lucide-react-native`)만으로 짓는다: native module을 더하면 dev build를 다시 지어야 하고 폰 앱 host module 목록이 는다.
- 폰 renderer는 폰 앱(`packages/mobile`)에 두고 kit에 넣지 않는다: 그리는 곳이 lophn 폰 대화뿐이고 kit은 앱의 폰 화면이 쓰는 SDK part다.
- chart 계산(`geometry.ts`, `bar-plot.tsx`가 쓰는 `scaleBand`)이 `d3-scale`을 쓰므로 `d3-scale` 4.0.2(`packages/design/package.json`과 같은 판)를 kit의 `dependencies`와 폰 앱 의존으로 더한다. `PHONE_HOST_MODULES`(`packages/protocol/apps/phone-screen.ts`)는 고치지 않는다: kit 안의 의존이라 base bundle이 kit과 같이 묶고 앱 화면이 import하는 이름이 아니다. 목록을 바꾸면 `PHONE_BASE_FORMAT`과 폰 앱 판이 올라간다(`phone-screen.md` 결정).
- 선 chart의 path는 `d3-shape` 없이 kit 안에서 `M…L…`로 만든다(null에서 끊는다): 몇 줄이고 의존이 하나 늘지 않는다.
- chart는 desktop `ChartFrame`처럼 [Show table]로 같은 값을 `Table`로 보인다: 폰에는 hover tooltip이 없고(guide "hover로만 보이는 것을 두지 않는다"), 너무 가는 막대와 기타로 합친 계열의 값은 표에서 읽는다(`bar-layout.ts` 주석 "값은 표 보기에 남는다").
- SVG 안의 축 글자는 사람의 글 배율을 따르지 않는다: `textWidth`가 token의 caption em으로 폭을 셈하고, 배율을 곱하면 글이 SVG 밖으로 나간다(`ui-kit.md` 폰 UI kit "고정 크기 상자 안의 글").
- `DateTimeInput`의 값은 desktop `DatePicker`·`TimePicker`와 같은 꼴(`"YYYY-MM-DD"`, `"HH:mm"`, 둘 다면 `"YYYY-MM-DDTHH:mm"`)이고 지금 시각은 `now` 인자로 받는다: 두 화면이 agent에게 같은 모양을 보내고 kit이 시계를 읽지 않는다(AGENTS.md "코드").
- surface의 Icon은 계약 `icons.ts`의 이름마다 `lucide-react-native`의 이름 import 하나를 둔 `Record`로 푼다: `icons` 전체 map을 import하면 base bundle에 icon 전부가 실린다.
- 값이 `@path`가 아닌 입력칸은 화면 안에서만 바뀌고 data model에 쓰지 않는다: 묶인 곳이 없어 action의 `context`에 실을 수 없다(A2UI "사람의 입력").
- TextField `longText`도 kit `Input`(한 줄)으로 그린다: 여러 줄 입력칸은 kit `input/input.tsx`(소유 밖)에 prop을 더하는 일이다. 보고의 "알려진 미완 동작"에 적는다.
- 새 component의 gallery 그림은 있는 page(`DisplayPage`, `ControlsPage`, `ConversationPage`)에 더한다: page 목록(`packages/mobile/src/gallery/gallery.tsx`)은 소유 밖이다.

## 할 일

1. `packages/design/native/data/table.tsx`(새 file): `Table`과 `TableProps`(`columns: readonly {header: ReactNode; align?: "left" | "center" | "right"}[]`, `rows: readonly (readonly ReactNode[])[]`)를 만든다. 몸은 `reading/markdown.tsx`의 `blocks` `default:` 갈래(표)를 그대로 옮긴다: 가로 `ScrollView` 안 `minWidth: "100%"`, 칸은 `flex: 1`·`minWidth: 96`으로 폭을 나누다 최소 폭에 닿으면 옆으로 민다, 머리 줄은 500·`text.secondary`, 줄 사이 `border.subtle`, 글 14/20(`scaleText`), `selectable`. 칸마다 native `Text` 하나로 감싸 넘겨받은 inline node가 그 안에 겹치게 한다. "Native has no table layout" 주석도 이 file로 옮긴다. 근거: roadmap 정한 것 6(표), 계약 kit catalog `Table`(폰 열).
2. `packages/design/native/reading/markdown.tsx`: 표 갈래를 `<Table columns={…} rows={…} />` 한 줄로 바꾼다. `node.header`의 칸을 `inlines(look, cell)`로, `node.align[column]`을 `align`으로 넘긴다. 문서의 표 모양(폭, 밀기, 머리 줄)은 그대로다. 근거: 같은 표 view를 대화 markdown과 surface가 같이 쓴다(roadmap 정한 것 6).
3. `packages/design/native/data/chart.tsx`(새 file): `BarChart`·`BarChartProps`, `LineChart`·`LineChartProps`. props는 web(`components/data/chart/bar-chart.tsx`, `line-chart.tsx`)과 같은 이름이다: `categories`, `series: readonly Series[]`, `domain?`, `stacked?`, `xLabel`, `locale?`, `timeZone?` / `x: readonly Date[]`. DOM 없는 계산은 상대 경로로 그대로 import한다(`ui-kit.md` 지키는 것 4):
   - `validate.ts`의 `checkBars`·`checkTimeSeries`, `palette.ts`의 `colorSeries`·`labelPolicy`, `preflight.ts`의 `seriesDrawable`, `types.ts`의 `Series`·`Slot`
   - `geometry.ts`의 `GEOMETRY`·`axisGutter`·`plotBox`·`valueScale`·`barPath`·`tickIndexes`·`largest`·`textWidth`·`placeBottomLabels`·`labelsFit`, `bar-layout.ts`의 `barItems`, `format.ts`의 `axisNumber`·`axisDate`·`tooltipDate`·`exactNumber`
   - 범주 띠는 web `bar-plot.tsx`처럼 `d3-scale`의 `scaleBand`(`paddingInner(0.2)`, `paddingOuter(0.1)`), 시간 축은 `line-chart.tsx`처럼 `scaleLinear`다. 계산 순서(probe 축 → `axisGutter` → `plotBox` → 축)는 web `BarPlot`·`LinePlot`을 따른다.
   - 그리기는 `react-native-svg`의 이름 import(`Svg`, `Path`, `Line`, `Circle`, `Text as SvgText`)다(`phone-screen.md` 격리: 기본 import는 폰에서 깨진다). 폭은 감싼 `View`의 `onLayout`으로 재고 높이는 `GEOMETRY.height`다. 색은 `useTheme().color.chart[slot]`, `"other"`는 `tokens.chart.other`의 지금 scheme 값이다. 선은 위 정한 것대로 직접 만든 path, 앞뒤가 빈 값은 점(`Circle`)이다(web `isolated`).
   - 범례는 `labelPolicy`대로 2계열부터 plot 아래에 줄바꿈하는 점·이름 줄이다. 검사가 실패하거나 `seriesDrawable`이 false면 plot 대신 `common.chart.unreadable` 한 줄, 범주·계열이 없으면 빈 plot 대신 한 줄이다.
   - [Show table]·[Show chart](`common.button.show-table`·`show-chart`)가 1의 `Table`로 바꿔 보인다. 표의 머리와 칸은 web `BarChart`·`LineChart`의 `table` 값과 같다(숫자는 `exactNumber`, 시각은 `tooltipDate`, 숫자 칸 오른쪽 맞춤).
   - 근거: roadmap 정한 것 6(chart), 계약 kit catalog `BarChart`·`LineChart`(폰 열), `ui-kit.md` chart.
4. `packages/design/native/input/slider.tsx`(새 file): `Slider`·`SliderProps`(`value`, `min`, `max`, `step?`, `disabled?`, `onValueChange`). `View` 선과 손잡이를 `PanResponder`로 끌고, 누르는 자리는 높이 44 이상이다. 감싼 `Field`의 label을 accessibility 이름으로 갖고(`useFieldLabel`, `input/input.tsx`) `accessibilityRole="adjustable"`, `accessibilityValue {min, max, now}`, `increment`·`decrement` action을 준다. 지금 값을 손잡이 옆 글로 보인다. 근거: `ui-kit.md` 폰 UI kit(accessibility 이름과 role), guide 폰 규칙(44).
5. `packages/design/native/input/date-time-input.tsx`(새 file): `DateTimeInput`·`DateTimeInputProps`(`value: string`(빈 글은 아직 안 고름), `mode: "date" | "time" | "datetime"`, `now: Date`, `min?`, `max?`, `locale?`, `step?`, `disabled?`, `onValueChange`). `Input` 모양의 누르는 칸(달력·시계 `Icon`, 고른 값은 `formatDate`, 비었으면 `common.label.pick-date`·`pick-time`)이 kit `Sheet`를 연다. Sheet 안은 달력 한 장(`components/input/calendar/month.ts`의 `monthWeeks`·`shiftDayByMonth`·`weekdayOf`, `components/input/filter/range.ts`의 `toDay`·`parseDay`, 달 넘김 `common.button.previous-month`·`next-month`, `min`·`max` 밖의 날은 누를 수 없다)와 시각 목록(desktop `TimePicker`와 같은 `step` 간격)이다. native module을 쓰지 않는다(위 정한 것 첫 줄). label과 role은 4와 같다. 근거: roadmap 정한 것 6(날짜 입력), 계약 kit catalog `DateTimeInput`.
6. `packages/design/native/primitives/image.tsx`(새 file): `Image`·`ImageProps`(`uri: string | null`, `description?`, `fit?: "contain" | "cover" | "fill" | "none" | "scale-down"`, `variant?: "icon" | "avatar" | "smallFeature" | "mediumFeature" | "largeFeature" | "header"`). React Native `Image`에 `resizeMode`를 짝짓고 `variant`는 크기(icon 24, avatar 40 둥근, feature는 폭에 맞춘 비율, header는 폭 전체)다. `description`이 `accessibilityLabel`이고 `accessibilityRole="image"`다. `uri`가 null(아직 못 읽음, 없음)이면 같은 크기의 `surface.subtle` 칸에 `description`을 글로 보인다. 근거: 계약 kit catalog `Image`, 기술 결정 6(message 이미지 blob만. 주소를 고르는 것은 renderer다).
7. `packages/design/native/mod.ts`: `── primitives ──`에 `Image`, `── input ──`에 `Slider`·`DateTimeInput`, 새 `── data ──` 절에 `Table`·`BarChart`·`LineChart`를 "언제 쓰나" 한 줄과 함께 더한다(Table과 Markdown 표, BarChart와 LineChart가 갈리는 지점을 쓴다). `guide.md`의 목록을 같은 줄로 맞추고, 판 줄(`file:.lophn/sdk/ui-native/0.5.0`, `sdk_dependencies`의 `"0.5.0"`), "이미지" 규칙에 `Image`가 `data:` URI와 `useAppFile`이 준 주소를 그린다는 것, 의존 표에 `d3-scale`(이 package가 의존으로 가져온다)을 고친다. 근거: `ui-kit.md` 모델(분류 목록의 "언제 쓰나"), 지키는 것 7·11.
8. `packages/design/native/package.json`: `version` 0.4.0 → 0.5.0(minor: 새 component), `dependencies`에 `"d3-scale": "4.0.2"`. `lophn.supported_from`은 그대로 둔다(옛 판으로 지은 화면이 그대로 돈다). 근거: `sdk-note` skill 1·4.
9. `packages/core/apps/packages/vendor.ts`의 `UI_NATIVE`: `files`에 `design/components/data/chart/{geometry,bar-layout,palette,types,format,preflight,validate,bins}.ts`와 `design/components/input/{calendar/month,filter/range}.ts`를 같은 상대 위치의 `vendor/design/…`로 더하고, `rewrite`에 kit file이 쓰는 specifier(`../../components/data/chart/<file>.ts`, `../../components/input/calendar/month.ts`, `../../components/input/filter/range.ts`)를 더한다. `bins.ts`는 `preflight.ts`의 type import 때문에 든다. 머리 주석의 "token 표와 markdown 모델"에 chart 계산과 달력 계산을 더한다. 같은 변경에서 `packages/core/apps/packages/install_test.ts`의 `tinyPackages`가 새 vendor file을 만들게 한다(없으면 `vendored source is missing`으로 앞의 두 test가 깨진다). 근거: `ui-kit.md` 폰 UI kit(사본 `sdk/ui-native/<판>`), 지키는 것 9, "사용자 앱에 닿는 길"의 vendor.
10. `packages/sdk/app-ui-native/package.json`: peer `@lophn/ui-native` 0.4.0 → 0.5.0. pin이 바뀌면 이 SDK의 byte가 바뀌므로 `version` 1.12.2 → 1.12.3이고, 같은 변경에서 `packages/sdk/app-ui-native/guide.md`의 peer 표(`@lophn/ui-native` 0.5.0)와 자기 판 줄 두 곳(1.12.3)과 메모 `packages/core/agent-workspaces/skills/migrate-sdk/app-ui-native-1.12.3.md`(본보기 `app-ui-native-1.9.2.md`: "Move together with `@lophn/ui-native` 0.5.0")를 쓴다. 근거: `sdk-note` skill 1(같이 움직이는 package), 2.
11. `packages/core/agent-workspaces/skills/migrate-sdk/ui-native-0.5.0.md`(새 file): `Previous: 0.4.0`, `Breaking: no. Move together with @lophn/app-ui-native 1.12.3 if the app uses it.`, 새 component마다 한 줄 예, `package.json`·`lophn.ts`의 판 before/after, "a screen built with 0.5.0 requires a lophn phone app carrying 0.5.0", `## Instruction diff`(7의 `guide.md` 변경을 `git diff`로 뽑은 hunk). 본보기는 `ui-native-0.4.0.md`. `node tools/check-sdk-notes.ts`가 통과한다. 근거: `sdk-note` skill 3·5.
12. 폰 앱 의존: `packages/mobile/package.json`의 `dependencies`에 `"d3-scale": "4.0.2"`, `devDependencies`에 `"@types/d3-scale": "4.0.9"`(design과 같은 판)를 더하고 `cd packages/mobile && npm install`로 `package-lock.json`을 다시 만든다. `packages/mobile/tsconfig.json`의 `paths`에 `"d3-scale": ["./node_modules/@types/d3-scale"]`를 더한다(다른 bare module과 같이 폰 앱의 node_modules로 푼다). Metro는 고치지 않는다: `packages/` 쪽 bare import는 이미 폰 앱의 node_modules로 푼다(`metro.config.js`). 근거: 위 정한 것, `packages/mobile/README.md`.
13. `packages/mobile/src/surface/components.tsx`(새 file): 짝 표 `Record<KitComponentName, (node, scope) => ReactNode>`. 계약 kit catalog의 폰 열대로 짝짓는다.
    - Row·Column은 `View` flex(`justify`·`align`을 flex 값으로). Row는 `flexWrap: "wrap"`이라 좁으면 다음 줄로 접힌다(roadmap 정한 것 6 "놓인 폭에 맞춰 접힌다"). List는 `View`, `direction`이 가로면 가로 `ScrollView`다. template 자식은 `surfaceTree`가 펼친 대로 그 항목 scope로 그린다.
    - Card는 `Card`, Tabs는 `Tabs`(넘치면 가로 `ScrollView`로 감싼다) + 고른 child(화면 state), Modal은 `trigger`를 누르면 `Sheet`가 `content`를 연다, Divider는 가로 `Divider`·세로는 1px `View`, Text는 `Text`(`variant`를 kit의 type step에), Icon은 `Icon`(위 정한 것의 `Record`. `{svgPath}`는 `react-native-svg` `Path` 24 viewBox), StatusMark는 `StatusMark`다.
    - Image는 6의 `Image`이고 `uri`는 `url`이 `lophn-image:<sha256>`일 때만 `imageUrl(sha256)`, 아니면 null이다(검사를 지난 surface도 바깥 주소를 그리지 않는다. 기술 결정 6, `agent-chat.md` 지키는 것 16).
    - Button은 child가 Text면 그 글을 label로 kit `Button`(`default`→`secondary`, `primary`→`primary`, `borderless`→`ghost`), 아니면 그 child를 그린 `Pressable`(높이 44 이상)이다. 누르면 `resolveAction`: `event`면 `onAction({surface, revision, component: id, action: name, context, label: actionLine({label: 단추 글, context})})`, `open_url`이면 `onOpenUrl(url)`. `runChecks`가 message를 내면 단추 아래에 보이고 누를 수 없다. `locked`면 누를 수 없다.
    - TextField는 `Field`+`Input`(`number`는 `keyboardType="numeric"`, `longText`는 위 정한 것), CheckBox는 `Checkbox`를 앞에 둔 `Row`, ChoicePicker는 하나 고르기면 `Radio` 줄·여럿이면 `Checkbox` 줄·`displayStyle` chips에 하나 고르기면 `FilterChips`, `filterable`이면 위에 `Input`으로 label을 거른다. Slider는 4, DateTimeInput은 5(`enableDate`·`enableTime`으로 `mode`, `now`는 그릴 때의 `new Date()`)다. 값이 `@path`면 바꿀 때 `setDataPath`로 화면 data model에 쓴다. `runChecks`의 message는 `Field`의 hint다. `locked`면 입력칸을 `pointerEvents="none"`으로 감싸고 흐리게 둔다(scroll은 남는다).
    - Table은 1의 `Table`(칸은 `kind`대로 `formatNumber`+`unit`, `formatDate`, 글), BarChart·LineChart는 3(`x`의 ISO 시각을 `Date`로, `locale`·`timeZone`을 넘긴다), Diff는 `compareLines(before, after)`(`packages/shell/renderer/line-diff.ts`)의 줄을 `DiffLine`으로, `maxLines`를 넘으면 나머지 줄 수 한 줄이다.
    - Video·AudioPlayer는 그 자리의 한 줄(`description`이 있으면 같이)이다.
    - 근거: 계약 "kit catalog" 표(폰 열), "해석기", 기술 결정 4·6.
14. `packages/mobile/src/surface/surface-view.tsx`(새 file): `SurfaceView`. props는 계약 "renderer 계약" 그대로이고 `renderApp`은 받지 않는다. `foldSurface(surface.messages)` → `surfaceTree(state, [catalog])`로 tree를 만들고, data model은 `state.dataModel`에서 시작하는 React state다(`surface_id`·`revision`이 바뀌면 새로 시작한다). 마디마다 `resolveValue(value, {data, item, locale, timeZone})`로 속성을 풀어 13의 짝에 넘긴다. 자리 바꾸기는 셋이다: `@catalogId`가 앱 catalog인 마디는 "앱 component는 컴퓨터에서 보인다" 한 줄(늘 한 줄, 계약 "앱 component 자리"), `catalog.components`에 없는 component는 그 이름을 담은 한 줄, 접기나 tree가 실패하면(`Result`의 err) surface 자리에 한 줄이다. 어느 경우에도 나머지 마디는 그린다. protocol은 다른 폰 code처럼 상대 경로(`../../../protocol/a2ui/mod.ts`)로 import한다. 근거: 계약 "renderer 계약"(catalog 밖은 한 줄, surface 전체를 버리지 않는다), roadmap 정한 것 6, README 정한 것(renderer는 대화를 모르고 catalog를 인자로 받는다).
15. `packages/mobile/src/gallery/parts.tsx`: `DisplayPage`에 `Table`(좁은 칸에서 옆으로 미는 열 많은 표 하나), `BarChart`(묶음·누적), `LineChart`(null 있는 계열 포함), `Image`(`uri` 있음·null), `ControlsPage`에 `Slider`·`DateTimeInput`(세 `mode`), `ConversationPage`에 catalog의 component를 모두 쓴 지어낸 `AcpSurface` 하나를 `SurfaceView`로(앱 component 하나, Video 하나, `locked` 판 하나 포함) 더한다. 근거: `ui-kit.md` 폰 UI kit(gallery가 모든 조각을 light·dark로 그린다).
16. 문구: 새 글은 `t()` key다. desktop에 이미 있는 문장(`common.chart.*`, `common.button.show-table`·`show-chart`·`previous-month`·`next-month`, `common.label.pick-date`·`pick-time`)은 그 key를 쓰고, 폰에만 있는 문장(앱 component 줄, catalog 밖 component 줄, 못 그린 surface 줄, Video·AudioPlayer 줄, 나머지 diff 줄 수)은 `packages/design/i18n/catalog/mobile-kit.ts`에 `mobile.kit.*` key로 더한다. 근거: `ui-kit.md` 폰 UI kit(문구는 i18n key).

## 끝남

- `npm run check`가 통과한다(sdk notes, vendor 사본의 자기 완결 test `install_test.ts` 포함).
- `cd packages/mobile && npm ci && npm run typecheck && npm test`가 통과한다.
- 위험 test: 없음. 새 것은 화면이다. 사본이 자기 완결인지는 이미 있는 `install_test.ts`의 "모든 SDK 사본은 자기 완결이고 @lophn/ui 사본에는 폰 kit이 들지 않는다"가 늘린 vendor 규칙까지 본다. 해석 규칙(값 묶기, action, 검사)은 계약 task의 test가 본다.
- 남지 않음: `grep -n "minWidth: 96" packages/design/native/reading/markdown.tsx`가 0줄이다(표 view가 `data/table.tsx`로 옮겨졌다). `grep -rn "0\.4\.0" packages/design/native packages/sdk/app-ui-native --include=*.json --include=guide.md`가 0줄이다.
- (화면) dev build의 gallery `Display`·`Controls`·`Conversation` page에서 새 component와 sample surface가 light·dark로 그려진다(dev build와 emulator 규칙은 `packages/mobile/README.md`). 띄우지 못했으면 보고에 "보지 못한 것"으로 적는다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴대로 쓴다.

- 바꾼 file
- 통과한 check(`npm run check`, 폰 앱의 `npm ci`·`typecheck`·`test`, `node tools/check-sdk-notes.ts`)
- 등록할 것: i18n catalog `packages/design/i18n/catalog/mobile-kit.ts`의 새 key(key만 더하고 lead가 merge 때 두 쪽을 남긴다), `project-docs/flows/`(test file을 더했을 때만 `tests/mobile.yaml`. `@lophn/ui-native`는 `packages/design/native`라 flows의 SDK export 목록(`packages/sdk/*/mod.ts`)에 들지 않는다)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 소유 밖을 고친 곳이 있으면 그 path와 이유
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것(적어도 TextField `longText`의 여러 줄). 없으면 "없음"
