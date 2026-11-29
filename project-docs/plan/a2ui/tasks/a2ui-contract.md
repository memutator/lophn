# a2ui-contract

A2UI v1.0 wire schema(zod 4)와 해석기, lophn kit catalog, message part `ui_surface`·`ui_action`, surface route 둘, ACP 항목·입력의 surface 칸을 protocol에 고정한다. 앞으로 core·web·폰·harness task가 이 모양만 보고 병렬로 짓는다. 화면을 그리는 code와 core handler는 짓지 않는다. 폰 앱이 shell의 `BodyPart`와 protocol을 source로 읽으므로 끝남에 `cd packages/mobile && npm ci && npm run typecheck && npm test`도 든다(`npm run check` 밖).

- 단위: a2ui (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/protocol/a2ui/`(새 폴더: `wire.ts`, `catalog.ts`, `interpret.ts`, `check.ts`, `icons.ts`, `action-line.ts`, `mod.ts`, test)
  - `packages/protocol/lophn-agent/{message-content.ts,inputs.ts,input-tags.ts,ui-surfaces.ts}`(`ui-surfaces.ts`는 새 file)
  - `packages/protocol/acp/{items.ts,input.ts,state.ts,reduce.ts,surfaces.ts}`(`surfaces.ts`는 새 file), `packages/protocol/events/{acp-project.ts,agent.ts}`
  - shell의 body part와 보내기 통로(칸을 잇기만 한다): `packages/shell/renderer/conversation/{agent-tab-source.ts,thread-layout.ts,agent-tab-core-source-commands.ts,agent-tab-gui-source.ts}`, `packages/shell/renderer/conversation/message-list/message-body.tsx`(새 part의 `case`가 `null`을 돌려주는 한 줄만)
  - SDK 사본: `packages/sdk/agent/{acp-types.ts,package.json}`(1.22.0 → 1.23.0), `packages/core/agent-workspaces/skills/migrate-sdk/agent-1.23.0.md`(새 file), pin 자리 `packages/core/apps/packages/template/app/{AGENTS.md.tmpl,lophn.ts.tmpl,package.json.tmpl}`, `tests/support/app/sample/lophn.ts.tmpl`(`sdk-note`의 grep으로 찾은 것만)
  - root `package-lock.json`(`packages/sdk/agent` 판 줄. `npm install`로 다시 만든다)
- 읽을 것:
  - 재료: `project-docs/products/roadmap/a2ui.md`의 정한 것 1~6, 기술 결정 1~7, "제안", "다른 roadmap과 맞닿는 곳" 2·3·6
  - A2UI v1.0 규격(읽기만): https://a2ui.org/specification/v1.0-a2ui/ 와 그 schema(`common_types.json`, `agent_to_renderer.json`, `renderer_to_agent.json`), 기본 catalog https://a2ui.org/specification/v1.0-basic-catalog-implementation-guide/ 의 `basic_catalog.json`. 속성 이름과 enum은 그 file이 정본이고 아래 표는 요약이다
  - architecture: `acp.md`(항목, 입력, 지키는 것 7·11, "앱 화면"의 SDK 사본), `agent-chat.md`(body part, 지키는 것 16·17), `ui-kit.md`(분류, 폰 kit, chart), `layers.md`(protocol 최상위 영역끼리 순환 금지, "feature module tool 하나를 더할 때")
  - boundary·module: `boundary-catalog.yaml`의 `protocol`, `acp`, `sdk-api`, `design-api`, `module-catalog.yaml`의 `packages/protocol`, `packages/shell/renderer`
  - skill: `.claude/skills/sdk-note/SKILL.md`, `.claude/skills/write-test/SKILL.md`
- 계약:
  - 쓰는 것: `packages/protocol/base/json-values.ts`(`jsonObjectSchema`·`JsonValue`), `packages/protocol/base/ids.ts`, 지금의 `app_card`·`cards`·`via`(옆에 둔다. 고치지 않는다)
  - 내놓는 것: 아래 "모양" 전부. wave 2·3 task는 이것만 보고 짓는다.

## 모양

### A2UI wire (`packages/protocol/a2ui/wire.ts`)

- 받는 agent→renderer 메시지는 셋이다. 봉투 `{version: "1.0", <key>: {...}}`의 key 하나.
  - `createSurface {surfaceId, catalogId?, components?, dataModel?, sendDataModel?, metadata?}`
  - `updateComponents {surfaceId, components}`(id로 덮어쓰거나 더한다)
  - `updateDataModel {surfaceId, path = "/", value}`(`value: null`은 그 key를 지운다)
  - `deleteSurface`, `callRendererFunction`, `agentFunctionResponse`는 schema는 알되 `checkSurface`가 "not supported"로 거절한다(기술 결정 5).
- component 객체: `{id, component, "@catalogId"?, "@accessibility"?, "@checks"?, weight?, ...속성}`. `id: "root"`가 꼭 하나다. 속성 검사는 catalog가 한다(wire는 객체로만 본다).
- 값: 글자 그대로의 값 | `{"@path": "<JSON Pointer>"}`(template 안에서 `/` 없이 쓰면 그 항목 기준) | `{"@call": "<함수>", args?, "@catalogId"?}`. `@`로 시작하는 글자 key는 `@@`로 escape한다.
- 자식: `child: "<id>"` | `children: ["<id>", …]` | `children: {path: "<JSON Pointer>", componentId: "<template id>"}`.
- action: `{event: {name, userMessage?, context?: {key: 값}}}` | `{functionCall: {"@call", args}}`.
- renderer→agent action(`A2uiAction {name, surfaceId, sourceComponentId, timestamp, context, userMessage?}`)도 schema로 둔다. lophn agent에는 이 모양이 아니라 아래 `ui_action`으로 간다. harness adapter가 A2UI skill을 쓰는 CLI에 답을 보낼 때 쓴다.
- 상수: `A2UI_VERSION = "1.0"`, `BASIC_CATALOG_ID = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"`.

### kit catalog (`packages/protocol/a2ui/catalog.ts`)

```ts
type ChildSlots = (props) => readonly ChildRef[];          // 그 component가 가리키는 자식 id(끊긴 id 검사와 tree 만들기)
type CatalogComponent =
  | { kind: "kit"; name: KitComponentName; props: z.ZodType; children: ChildSlots; description: string }
  | { kind: "app"; app: AppId; name: string; props: JsonSchema; description: string };   // 자리만. 이 계획은 만들지 않는다
type Catalog = { id: string; components: Readonly<Record<string, CatalogComponent>>; functions: readonly FunctionName[] };

KIT_CATALOG_ID = "lophn:kit:1"
KIT_CATALOG: Catalog                    // 아래 23개와 함수 14개
narrowCatalog(catalog, names): Catalog  // 허락하는 component만 남긴다(대화 밖 자리가 쓴다)
appCatalogId(app): `lophn:app:${app}`   // 앱 component 자리(계획 app-declaration이 채운다)
catalogInstructions(catalogs): string   // agent에게 줄 영어 설명. component마다 이름, "언제 쓰나" 한 줄, 속성 요약
type KitProps<N extends KitComponentName> = z.infer<...>   // web·폰 mapping이 component마다 이 type을 받는다
```

- `catalogId`가 없거나 `KIT_CATALOG_ID`면 kit 전체, `BASIC_CATALOG_ID`면 기본 18개만 허락한다(A2UI skill로 쓴 surface를 그대로 받는다).
- component마다 속성 schema, 그리는 kit component(web `@lophn/ui` / 폰 `@lophn/ui-native`). 표에 없는 속성 이름과 enum은 `basic_catalog.json`을 따른다. `Dynamic*`은 위 "값"이다.

| component | 속성(요약) | web | 폰 |
|---|---|---|---|
| Row, Column | `children`, `justify`, `align` | renderer의 flex 칸(token 간격) | `View` flex |
| List | `children`(template 포함), `direction`, `align` | flex 칸 | `View`(가로면 `ScrollView`) |
| Card | `child` | `layout/Card` | `layout/surface` `Card` |
| Tabs | `tabs: [{title, child}]` | `navigation/Tabs`·`TabList`·`Tab`·`TabPanel` | `input/choice` `Tabs` + 고른 child |
| Modal | `trigger`, `content` | `overlay/Dialog` | `overlay/sheet` `Sheet` |
| Divider | `axis` | renderer의 선 | `layout/list` `Divider`(세로는 선 View) |
| Text | `text`, `variant`(caption·body) | renderer의 글(typography token) | `primitives/text` `Text` |
| Image | `url`, `description`, `fit`, `variant` | `<img>`(blob URL만) | `Image`(phone-kit이 더함) |
| Icon | `name`(A2UI 이름) 또는 `{svgPath}` | `primitives/Icon`(lucide, `icons.ts` 표) | `primitives/icon` `Icon` |
| Video, AudioPlayer | `url`, `posterUrl`/`description` | 대신 보이는 한 줄(아래 정한 것) | 대신 보이는 한 줄 |
| Button | `child`, `action`, `variant`(default·primary·borderless) | `primitives/Button` | `primitives/button` `Button` |
| TextField | `label`, `value`, `placeholder`, `variant`(shortText·longText·number) | `input/Field`+`Input`/`Textarea` | `input/input` `Field`+`Input` |
| CheckBox | `label`, `value` | `input/Checkbox` | `input/choice` `Checkbox` 줄 |
| ChoicePicker | `options: [{label, value}]`, `value`, `label`, `variant`, `displayStyle`, `filterable` | `input/Checkbox` 묶음 / `SegmentedControl` / `SearchSelect`(filterable) | `Radio`·`Checkbox` 줄 / `FilterChips` |
| Slider | `value`, `min`, `max`, `steps`, `label` | renderer의 `<input type=range>`(token) | `Slider`(phone-kit이 더함) |
| DateTimeInput | `value`(ISO), `enableDate`, `enableTime`, `min`, `max`, `label` | `input/DatePicker`+`TimePicker` | `DateTimeInput`(phone-kit이 더함) |
| Table | `columns: [{id, header, kind: text·number·time, unit?}]`, `rows`(값 또는 `@path`, column id를 key로 가진 객체 배열) | `data/Table` | `Table`(markdown 표 view를 꺼냄) |
| BarChart | `categories`, `series: [{key, label, values}]`, `stacked?`, `xLabel` | `data/BarChart` | `BarChart`(`chart/geometry.ts`·`bar-layout.ts` + `react-native-svg`) |
| LineChart | `x`(ISO 시각 배열), `series`, `xLabel` | `data/LineChart` | `LineChart`(같은 계산 + svg) |
| StatusMark | `tone`(good·warning·serious·critical·neutral), `label` | `feedback/StatusMark` | `feedback/status` `StatusMark` |
| Diff | `before`, `after`, `maxLines?` | `reading/DiffView`(줄은 `shell/renderer/line-diff.ts`의 `compareLines`) | `conversation/activity` `DiffLine` 줄(같은 `compareLines`) |

- 함수 14개: `required`, `regex`, `length`, `numeric`, `email`, `formatString`, `formatNumber`, `formatCurrency`, `formatDate`, `pluralize`, `openUrl`, `and`, `or`, `not`. 앱 command를 바로 부르는 함수는 두지 않는다(정한 것 4).

### 해석기 (`packages/protocol/a2ui/interpret.ts`, 순수)

```ts
type SurfaceState = { surfaceId: string; catalogId: string; components: ReadonlyMap<string, A2uiComponent>; dataModel: JsonValue };
foldSurface(messages: readonly A2uiMessage[], base?: SurfaceState): Result<SurfaceState>   // create·update를 차례로 접는다
normalizeSurface(state): A2uiMessage[]          // [createSurface{surfaceId, catalogId, components(전부), dataModel(전부)}] 하나
surfaceTree(state, catalogs): Result<SurfaceNode>   // "root"부터. 끊긴 id, 순환, template 펼치기(@index)
resolveValue(value, scope: {data, item?, locale, timeZone}): JsonValue   // @path, @call
setDataPath(data, pointer, value): JsonValue     // 입력칸이 화면 안 data model을 바꾼다
resolveAction(component, scope): {kind: "event"; name; context; userMessage?} | {kind: "open_url"; url}
runChecks(component, scope): readonly string[]   // 실패한 @checks의 message
```

- 화면 안 data model은 화면이 쥐고(React state) 이 함수들로 바꾼다. 시각·locale·시간대는 인자다(전역 상태 없음, AGENTS.md "코드").

### 검사 (`packages/protocol/a2ui/check.ts`, 순수)

- `checkSurface(messages, {catalogs, base?}): Result<SurfaceState>`. 실패는 `invalid_input`이고 `details.issues: [{path: "components[3].url", message}]`라 agent가 고친다(기술 결정 3).
- 거절: catalog에 없는 component, 속성 schema 불일치, 끊긴 id·순환·root 없음, 지원하지 않는 메시지, 모르는 함수, `normalizeSurface` 결과의 정규 직렬화가 `UI_SURFACE_MAX_BYTES = 65536`을 넘음, 아래 URL 규칙 위반, TextField `variant: "obscured"`.
- URL: Image·Video·AudioPlayer의 `url`·`posterUrl`은 `lophn-image:<sha256>`(message 이미지 blob)만 받는다. `openUrl`은 `http`·`https`만이고 화면이 browser 탭으로 연다(기술 결정 6).
- 그림이 읽히는가: `checkSurface`의 선택 인자 `images?: (sha256) => boolean`이 있으면 그 hash가 그 session에서 이미 읽히는 blob(그 session의 어떤 메시지가 참조하는 이미지)인지 보고, 아니면 같은 `details.issues`의 `invalid_input`이다. core가 ledger session에 이 인자를 넘긴다(a2ui-core, `imageReferenced`). 그래서 새 blob 참조 행이 필요 없고 읽지 못하는 그림이 화면에 가지 않는다. harness(GUI) session은 메시지 blob이 없어 인자를 넘기지 않고, 그 surface의 그림은 화면의 `imageUrl`이 null이라 대신 보이는 한 줄로 그려진다.

### message part (`packages/protocol/lophn-agent/message-content.ts`)

- `ui_surface {kind: "ui_surface", surface_id, revision, messages}`. `surface_id`는 `[A-Za-z0-9_-]{1,64}`, `revision`은 1부터, `messages`는 `normalizeSurface`의 결과(판마다 혼자 그려진다). 저장 schema에만 더하고 `agentMessageContentInputSchema`에는 넣지 않는다(쓰는 길은 아래 route 하나다).
- `ui_action {kind: "ui_action", surface_id, revision, component, action, context: JsonObject}`. 사람 메시지에 core가 덧붙이는 part다. 사람 입력 block(`userContentBlocksSchema`)에는 없다.
- 본문 상한(240 KiB)은 그대로다. `blocksOfContent`는 두 part를 빼고 돌려준다(history는 글만 읽는다).

### route (`packages/protocol/lophn-agent/ui-surfaces.ts`)

- `ShowSurface`(command): `{session, messages}` → `{surface_id, revision: 1, message: msg_ | null}`. `messages`의 첫 메시지가 `createSurface`이고 뒤는 같은 `surfaceId`의 update뿐이다. 그 session에 이미 있는 `surface_id`는 `conflict`.
- `UpdateSurface`(command): `{session, surface_id, components?, data?: {path?, value}}`(둘 중 하나는 있다) → `{surface_id, revision, message}`. 마지막 판에 접어 새 판으로 올린다. 없는 surface는 `not_found`, 판이 엇갈리면 `conflict`.
- errors: `invalid_input`, `not_found`, `conflict`, `forbidden`, `unauthorized`, `unavailable`. actor는 `["agent", "user"]`다. agent는 tool call 신원을 싣는다(`visual.show`의 `commandOf(..., tool_call)`과 같다). user(사람 token, 사람 터미널 탭의 harness GUI 안 CLI)는 GUI(harness) session에만 올리고 lophn ledger session을 가리키면 `forbidden`이다(검사는 a2ui-core). `message`가 null인 것은 GUI 탭(harness) session이다.
- tool 이름과 입력(정의는 a2ui-tools): `ui.show {messages}`, `ui.update {surface_id, components?, data?}`. CLI `lophn ui show`, `lophn ui update`가 같은 route다.

### 사람 메시지와 model

- `SendMessage` 입력(`inputs.ts`)에 `ui_action?: {surface, revision, component, action, context}`. 글(`content`)은 화면이 `actionLine`으로 만든 한 줄이다.
- `actionLine({label, context}): string`(`action-line.ts`): "<단추 이름> · key: 값, …" 한 줄, 200자에서 자른다. desktop과 폰이 같은 함수를 쓴다.
- `INPUT_TAGS.ui_action = "lophn-ui-action"`, 속성 `["surface", "revision", "action"]`. model은 그 한 줄 뒤에 `<lophn-ui-action surface=… revision=… action=…>{context JSON}</lophn-ui-action>`를 받는다(만드는 code는 a2ui-core).
- harness CLI(GUI 탭)가 받는 사람 메시지는 다르다: 같은 한 줄 뒤에 같은 tag이고 본문은 A2UI renderer→agent action JSON(`A2uiAction {name, surfaceId, sourceComponentId, timestamp, context, userMessage?}`)이다(만드는 code는 a2ui-harness-blocks). A2UI skill을 쓰는 CLI가 그 꼴을 읽는다.

### ACP (`packages/protocol/acp/`)

- `acpSurfaceSchema = {surface_id, revision, messages}`(part와 같은 모양, redaction을 거친 값).
- message 항목: `surfaces?: AcpSurface[]`(agent·harness 답), `ui_action?: {surface, revision, component, action}`(사람 메시지), `widgets?: [{path, title: string | null}]`(agy `<agent-embed>`, a2ui-harness-widget이 채운다). 없으면 없는 것이다. `message_recorded`의 body와 `queued` 항목도 같은 칸을 받는다. reducer가 옮긴다.
- 입력 `send`에 `ui_action?: {surface, revision, component, action, context}`.
- 입력 `post_surface {session, key, surface: AcpSurface}`: core가 CLI `lophn ui show|update`를 GUI 탭 handle로 넘기는 것이다. lophn session의 `AcpSend`는 `invalid_input`, 앱 bridge 허용 목록 밖이다.
- `events/agent.ts`의 `MessageReceived` payload에 `ui_action?`, `events/acp-project.ts`의 `AcpContext.body`에 `surfaces`. projection이 항목에 옮긴다.
- `surfaceStates(items): ReadonlyMap<surface_id, {latest: {item, revision}, answered: ReadonlySet<number>}>`(`acp/surfaces.ts`, 순수): 화면이 마지막 판만 펴고 답한 판의 단추를 잠그는 데 쓴다. desktop과 폰이 같은 함수를 쓴다.

### GUI(harness) session에서 누가 정하나

- core의 port `guiSurfaces`(a2ui-core가 모양과 기본값, a2ui-harness-blocks가 handle에 잇는 구현): `latest(session, surface_id): AcpSurface | null | undefined`(handle 상태의 그 surface 마지막 판. 없으면 null, handle이 없으면 undefined. `UpdateSurface`가 접을 base), `allowed(session, caller): boolean`(사람은 늘, agent는 그 탭의 팀원 session일 때만), `post(session, surface): Promise<Result<void>>`(handle에 `post_surface`로 넘긴다). 접기와 검사는 core가 ledger와 같은 함수로 한다.
- harness adapter는 handle 상태를 읽지 못한다. adapter는 run마다 자기 장부(surface마다 마지막 판과 답한 판)를 쥐고, `post_surface`를 받거나 `<a2ui>` 블록을 surface로 바꿀 때 판을 올리며, `send.ui_action`을 받을 때 그 장부로 "마지막 판이고 아직 답하지 않았나"를 정한다(아니면 그 입력을 버리고 대화에 바뀌는 것이 없다). 화면은 ledger와 같이 `surfaceStates`로 잠근다.

### renderer 계약(짓는 것은 wave 2)

web `SurfaceView`(`packages/shell/renderer/surface/`)와 폰 `SurfaceView`(`packages/mobile/src/surface/`)는 같은 props를 받고 대화 화면을 모른다.

```ts
{ surface: AcpSurface; catalog: Catalog; locked: boolean; locale: string; timeZone: string; now: () => number;
  imageUrl(sha256): string | null; onAction(a: {surface, revision, component, action, context, label}): void;
  onOpenUrl(url): void; renderApp?(ref: {app, component, props}): ReactNode }
```

- `catalog`에 없는 component는 그 자리에 한 줄 글로 바꿔 보이고 surface 전체를 버리지 않는다(정한 것 6). 대화 밖 자리는 `narrowCatalog`로 좁혀 넘긴다.
- `now`는 지금 시각(ms)이다. kit의 날짜·시각·표 부품이 지금을 써야 할 때 이것만 읽고 renderer는 전역 시계를 읽지 않는다(AGENTS.md "코드").
- `imageUrl`이 null이면 그 그림은 대신 보이는 한 줄이다.

### body part(shell, `packages/shell/renderer/conversation/agent-tab-source.ts`)

- `BodyPart`에 `{kind: "ui_surface"; surface: AcpSurface}`와 `{kind: "harness_widget"; path: string; title: string | null}`(ACP `widgets`에서). `partsOf`가 펴고, 화면(desktop `message-body.tsx`, 폰 `thread.tsx`)은 지금 둘 다 그리지 않는다(desktop은 `null`을 돌려주는 `case`, 폰은 이미 있는 `default`). 그리는 것은 a2ui-web-conversation·a2ui-phone-conversation(surface)과 a2ui-harness-widget(widget)이다.

### 앱 component 자리(채우는 것은 계획 `app-declaration`)

- surface 안 component의 `@catalogId: appCatalogId(app)`가 앱 component다. 이 계획에서 그런 catalog는 없다.
- core 검사는 catalog 목록을 인자로 받는다. a2ui-core의 port `appCatalogs(session) → Catalog[]`이 빈 목록을 낸다. 그 앱을 쓸 수 있는 agent에게만 보인다(앱 skill과 같은 규칙)는 그 port가 지킨다.
- renderer는 `renderApp`이 없으면 그 자리를 "앱 component" 한 줄로 그린다. 폰은 늘 한 줄이다(정한 것 6). 앱이 지워져도 surface는 남고 그 자리만 "앱 없음"이다(roadmap "맞닿는 곳" 6).
- `visual.show`, `app_card`, `cards`는 고치지 않는다.

## 정한 것

- 판마다 surface 전체(`createSurface` 하나)를 저장한다: renderer가 판 하나만 읽고, 옛 판도 혼자 그려지며, 64 KiB 상한을 surface 전체에 건다.
- agent는 `recordMessage`로 `ui_surface`를 쓰지 못하고 `ShowSurface`·`UpdateSurface`만 쓴다: 판 번호와 검사를 한 곳에서 지킨다.
- 버튼 값은 사람 메시지의 따로 part(`ui_action`)이고 보이는 글은 화면이 만든 한 줄이다: CLI·검색·폰처럼 surface를 모르는 곳도 사람 말로 읽는다. 이미 있는 `via_app` 꼴과 같다.
- ACP의 새 칸은 optional이다: 항목을 만드는 곳(adapter 다섯, projection, fake source)이 많고 칸을 채우는 곳만 고친다(`via`와 같다).
- kit catalog id를 하나(`lophn:kit:1`) 두고 A2UI 기본 catalog id도 받는다: A2UI skill로 쓴 surface가 그대로 서고, catalog를 넓히는 A2UI 꼴(정한 것 5)과 같다.
- Diff는 `before`·`after` 글을 받는다: agent가 줄 번호를 셈하지 않고, 있는 `compareLines`를 두 화면이 같이 쓴다.
- TextField의 `obscured`는 받지 않는다: secret은 `lophn ask secret`의 보호 창으로만 받는다(제품 지시). surface로 받으면 값이 model로 간다.
- Video·AudioPlayer는 이름은 catalog에 두되 `lophn-image:` 밖 source가 없어 첫 판은 대신 보이는 한 줄로 그린다(기술 결정 6. 재생할 blob 종류가 없다).
- ACP에 `widgets`와 `post_surface`도 이 task에서 더한다: SDK 사본(`@lophn/agent`)의 판을 한 번만 올린다.
- route 이름은 resource `ui_surfaces`, method `show`·`update`다(flow 입구 `route:ui_surfaces/show`·`route:ui_surfaces/update`): 다른 route와 같은 `<표>/<동사>` 꼴이다.
- route의 actor에 `user`가 든다: 사람 터미널 탭의 harness GUI가 사람 token으로 `lophn ui show`를 부르는 길(계획의 결정)이 있어서다. 사람이 lophn agent의 대화에 agent 답을 꾸며 넣지 못하게 user는 GUI session에만 올린다.
- DateTimeInput이 묶는 값은 web과 폰 모두 desktop `DatePicker`·`TimePicker`와 같은 글 꼴이다: 날짜만 `YYYY-MM-DD`, 시각만 `HH:mm`, 둘 다면 `YYYY-MM-DDTHH:mm`(시간대 없음). `min`·`max`도 같은 꼴이다: 두 화면이 같은 값을 주고받고 kit component를 고치지 않는다.
- 화면은 `surfaceStates`를 `AcpState.items`에서 직접 셈하지 않고 `layoutOf`가 낸 `ThreadView.surfaces`로 읽는다: 지금 화면 component는 `ThreadView`만 받고 `items`를 보지 못한다(desktop과 폰 대화가 같은 값을 쓴다).
- 알려진 한계(이 계획에서 풀지 않는다): surface에 친 값은 화면 안 data model(React state)이라 대화가 가상화로 그 줄을 화면 밖으로 내리면 사라진다(`agent-chat.md` 지키는 것 35의 "화면 밖으로 나간 줄의 안 상태"). 다른 컴퓨터의 GUI 탭(원격 창)에서 agy widget이 그려지는지는 확인하지 않았다.
- `surfaceStates`는 줄에 선(`queued`) 사람 메시지의 `ui_action`도 답으로 세고, rewind가 숨긴 판(`hidden` 항목 안의 surface)이 하나라도 있는 surface는 마지막 판까지 답한 것으로 둔다: core가 접수 때 `answered_by`를 채우고 숨긴 surface의 action을 `conflict`로 거절하므로(a2ui-core) 화면의 잠금이 core와 같아야 한다.

## 할 일

0. 시작할 때 `packages/sdk/agent/package.json`의 `version`을 다시 본다. 계획 `lophn-events`도 이 SDK를 올리므로 지금 판의 다음 minor를 쓴다(이 brief를 쓸 때는 1.22.0이라 1.23.0이다). 판이 달라졌으면 아래 1.23.0을 모두 그 판으로 읽고, 메모 file 이름과 `Previous:`도 맞춘다.
1. `packages/protocol/a2ui/wire.ts`를 만든다(근거: 기술 결정 1·2, 위 "A2UI wire"). 정본 schema는 `https://a2ui.org/specification/v1_0/common_types.json`, `https://a2ui.org/specification/v1_0/agent_to_renderer.json`, `renderer_to_agent.json`(같은 폴더)이다. zod 4로 `a2uiMessageSchema`(봉투 6개 key의 union), `a2uiComponentSchema`(공통 칸 + passthrough 속성), 값(`DynamicValue`·`DataBinding`·`FunctionCall`), 자식(`Child`·`ChildList`), `Action`, `CheckRule`, `a2uiActionSchema`(renderer→agent, `metadata?` 포함)를 두고 type(`A2uiMessage`, `A2uiComponent`, `A2uiAction`)을 낸다. `@@` escape와 "모르는 `@` key는 거절"을 schema가 지킨다. 상수 `A2UI_VERSION`, `BASIC_CATALOG_ID`와 `surfaceIdSchema`(`[A-Za-z0-9_-]{1,64}`)도 여기 둔다. 이 폴더는 `packages/protocol/base`와 zod만 import한다(`layers.md`: protocol 최상위끼리 순환 금지. `acp`와 `lophn-agent`가 이 폴더를 import한다).
2. `packages/protocol/a2ui/catalog.ts`(근거: 정한 것 5, 위 "kit catalog"). `KitComponentName`(23개 문자열 union), component마다 zod 속성 schema(이름·enum은 `https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json`이 정본. 기본 18개 밖 다섯은 위 표), `ChildSlots`, `KitProps<N>`, `KIT_CATALOG`, `narrowCatalog`, `appCatalogId`, `catalogInstructions`를 낸다.
   - `description`의 "언제 쓰나" 한 줄은 `packages/design/components/{data,feedback,reading,input,navigation,overlay,layout,primitives}/mod.ts`의 그 component 줄을 영어로 옮긴다(kit이 정본, `ui-kit.md`).
   - DateTimeInput의 `value`·`min`·`max`는 위 정한 것의 글 꼴을 schema(정규식)로 지키고 `enableDate`·`enableTime`이 어느 꼴인지 정한다. Table의 `kind: "time"` 칸과 LineChart의 `x`는 ISO 시각이다.
   - `catalogInstructions`는 같은 catalog면 같은 bytes를 낸다(component는 표 순서, 함수는 위 순서): a2ui-tools가 이 글을 workspace prompt 고정 글과 harness skill에 싣는다(prompt cache). 값 묶기(`@path`), 한 surface가 64 KiB까지, 그림은 `lophn-image:<sha256>`만, `openUrl`은 http·https만, TextField `obscured`가 없다는 것, DateTimeInput 값 꼴을 글에 적는다.
3. `packages/protocol/a2ui/icons.ts`: `basic_catalog.json`의 Icon `name` enum을 lucide 이름으로 짝짓는 표 하나(web `@lophn/ui` `primitives/Icon`과 폰 `lucide-react-native`가 같이 쓴다). 짝이 없는 이름은 표에 두지 않고 renderer가 한 줄 글로 그린다.
4. `packages/protocol/a2ui/interpret.ts`(위 "해석기"). `formatNumber`·`formatCurrency`·`formatDate`·`pluralize`는 `Intl`에 `scope.locale`·`scope.timeZone`을 넘겨 셈하고 지금 시각을 읽지 않는다(AGENTS.md "코드"). `resolveAction`의 `openUrl`은 `http`·`https`가 아니면 `open_url`을 내지 않는다(검사를 지나온 값이라도 화면 쪽에서 한 번 더). `@index` 시스템 함수로 template 항목을 편다.
5. `packages/protocol/a2ui/check.ts`(위 "검사", 기술 결정 3·5·6). 순서: 메시지마다 wire schema → 지원하는 셋인지 → 첫 메시지가 `createSurface`이고 나머지가 같은 `surfaceId`인지(`base`가 있으면 update만) → `foldSurface` → component마다 catalog 고르기(`@catalogId` 없으면 surface의 `catalogId`, `BASIC_CATALOG_ID`면 `narrowCatalog(KIT_CATALOG, 기본 18개)`, `appCatalogId(app)`면 `catalogs`에서 찾고 없으면 거절)와 속성 schema → 자식 id·순환·root → 함수 이름 → URL 규칙과 `obscured` → `images` 인자가 있으면 그림 hash → `normalizeSurface`의 `canonicalize`(`packages/base`) 크기 ≤ `UI_SURFACE_MAX_BYTES`. 실패는 모아서 한 `invalid_input`의 `details.issues`(최대 20개, 넘으면 마지막 issue가 "and N more")로 낸다. issue `path`는 들어온 메시지 기준(`messages[0].createSurface.components[3].url`)이다.
6. `packages/protocol/a2ui/action-line.ts`(`actionLine`), `packages/protocol/a2ui/mod.ts`(이 폴더의 export 전부. 폴더 안 file이라 이 task가 쓴다).
7. `packages/protocol/lophn-agent/message-content.ts`(위 "message part"): `ui_surface`(`messages`는 `z.array(a2uiMessageSchema)`)와 `ui_action`(`context: jsonObjectSchema`) part를 `messagePartSchema`(저장 쪽)에만 더한다. `messagePartInputSchema`·`agentPartInputSchema`·`machinePartInputSchema`는 그대로 둔다. `blocksOfContent`의 `default` 갈래가 두 part를 이미 빼는지 확인하고 주석을 맞춘다.
8. `packages/protocol/lophn-agent/inputs.ts`: `sendMessageInputSchema`에 `ui_action: z.strictObject({surface: surfaceIdSchema, revision, component, action, context: jsonObjectSchema}).optional()`. `errors`는 이미 `not_found`·`conflict`를 든다.
9. `packages/protocol/lophn-agent/input-tags.ts`: `INPUT_TAGS.ui_action = "lophn-ui-action"`, `INPUT_TAG_ATTRIBUTES.ui_action = ["surface", "revision", "action"]`. `UNTRUSTED_SOURCES`에는 넣지 않는다(사람의 답이다).
10. `packages/protocol/lophn-agent/ui-surfaces.ts`(새 file, 위 "route"와 정한 것): `showSurface`·`updateSurface`를 `defineCommand`로(`changes: []`, `compare: z.strictObject({})`, actor는 위 정한 것, errors 여섯), `UI_SURFACE_ROUTES` 배열로 낸다. `UpdateSurface` 입력은 `.refine`으로 `components`와 `data` 중 하나를 요구한다. 출력 `message: idSchema("msg").nullable()`.
11. `packages/protocol/acp/items.ts`: `acpSurfaceSchema`(`messages: z.array(a2uiMessageSchema)`), `AcpSurface` type, message 항목의 optional `surfaces`·`ui_action`·`widgets`. `state.ts`: `acpQueuedSchema`에 `ui_action?`, `message_recorded` 갱신의 `body`에 `surfaces?`. `input.ts`: `send.ui_action?`, `post_surface {type, session, key, surface}`.
12. `packages/protocol/acp/reduce.ts`: `message_recorded`의 `body.surfaces`를 항목에 옮기고(`cards` 옆), `message_added`·`queued`의 `ui_action`을 옮긴다. reduce.ts는 지금처럼 `import type`만 쓰고 `../a2ui/`를 import하지 않는다: 설치 사본은 reduce.ts 하나를 vendor하고 그 type import를 `acp-types.ts`로 돌린다(`packages/core/apps/packages/vendor.ts`의 `AGENT`).
13. `packages/protocol/acp/surfaces.ts`(새 file): `surfaceStates`(위 "ACP"와 정한 것). top-level 항목의 `surfaces`에서 마지막 판(`latest.item`·`revision`)을, `ui_action`이 있는 사람 항목과 줄에 선 메시지에서 답한 판을 모으고, `hidden` 항목 안에 판이 있는 surface는 마지막 판까지 잠근다. 인자는 `(items, queued)`다(정한 것). reduce.ts가 이 file을 import하지 않는다.
14. `packages/protocol/events/agent.ts`: `MessageReceived` payload에 `ui_action?`(ACP 항목과 같은 네 칸). `events/acp-project.ts`: `AcpContext.body`의 돌려줌에 `surfaces`, `MessageReceived` 갈래가 `ui_action`을 사람 항목과 `queued`에 옮긴다(`via` 옆).
15. shell(칸을 잇기만 한다, 근거: `agent-chat.md` 지키는 것 21 "화면은 ACP만 본다"):
    - `agent-tab-source.ts`: `BodyPart`에 위 "body part"의 둘(`ui_surface`, `harness_widget`), `QueuedView`에 `uiAction?: {surface, revision}`(화면이 고치기 단추를 끈다. 계획 결정: action 메시지는 줄에서 고치지 못한다), `ThreadView`에 `surfaces: ReturnType<typeof surfaceStates>`, `SendInput`에 `ui_action?`.
    - `thread-layout.ts`: `partsOf`가 `item.surfaces`를 `cards` 뒤에 `ui_surface` part로, `item.widgets`를 그 뒤에 `harness_widget` part로 편다. `layoutOf`가 `surfaceStates(state.items, state.queued)`를 `surfaces`에 싣는다(자식 대화도 같은 함수). 항목 객체별 cache(`LayoutCache`)는 그대로 둔다.
    - `agent-tab-core-source-commands.ts`, `agent-tab-gui-source.ts`: `send`에 `ui_action`을 그대로 싣는다.
    - `message-list/message-body.tsx`: `case "ui_surface": case "harness_widget": return null;`(그리는 것은 a2ui-web-conversation과 a2ui-harness-widget).
16. SDK 사본(근거: `acp.md` "앱 화면"의 SDK 사본, `sdk-note` skill):
    - `packages/sdk/agent/acp-types.ts`에 zod 없는 type 사본을 더한다: `AcpSurface`와 그 `messages`의 A2UI 메시지 type(wire.ts의 type과 같은 모양), 항목·queued·`message_recorded` body의 새 칸, `send.ui_action`. `post_surface`는 SDK 입력에 넣지 않는다(SDK `AcpInput`은 정본의 부분이다). `packages/sdk/agent/agent_test.ts`의 `Same<…>`가 통과해야 한다.
    - `packages/sdk/agent/package.json` `version` 1.23.0. `lophn.supported_from`은 그대로다(옛 판도 뜬다).
    - pin: `grep -rn '"@lophn/agent"\|@lophn/agent@\|sdk/agent/' packages/sdk packages/core/apps/packages/template tests/support tools/wireframes/package.json project-docs/architecture/app-call.md packages/sdk/*/guide.md`로 찾은 `AGENTS.md.tmpl`(`.lophn/sdk/agent/<판>/guide.md`), `lophn.ts.tmpl`, `package.json.tmpl`, `tests/support/app/sample/lophn.ts.tmpl`을 고치고 `npm install`로 `package-lock.json`의 `packages/sdk/agent` 판을 다시 만든다.
    - `packages/core/agent-workspaces/skills/migrate-sdk/agent-1.23.0.md`: `Previous: 1.22.0`, `Breaking: no`. ACP message 항목에 optional `surfaces`(A2UI surface)·`ui_action`·`widgets`, queued의 `ui_action`이 생겼다는 것, 앱 화면이 대화를 그리면 모르는 칸은 무시해도 되고 아무것도 요구하지 않는다는 것("Nothing is required of an existing app."), 한 줄 예. guide를 고치지 않으므로 `## Instruction diff`는 없다.
    - `node tools/check-sdk-notes.ts`를 돌린다.
17. test(근거: `write-test`): `packages/protocol/a2ui/check_test.ts` 하나. 아래 "끝남"의 위험 test를 표 하나로 돈다. `project-docs/flows/tests/libs-tooling.yaml`에 그 file 줄을 더한다(`covers`는 비우고 `note`에 무엇을 단정하는지 쓴다. route flow의 outcome은 a2ui-core가 만든다).
18. flows: 이 task는 입구를 등록하지 않는다(route 등록은 lead). lead가 `registry.ts`에 route를 올릴 때 쓸 flow를 보고 "등록할 것"에 적는다: `route:ui_surfaces/show`·`route:ui_surfaces/update`는 a2ui-core가 handler를 지은 뒤 그 flow를 갖는다(lead가 이 task merge 바로 뒤에 `declared_only`로 등록한다. 아래 보고). ACP 입력 `send.ui_action`·`post_surface`는 `project-docs/flows/areas/sessions.yaml`의 `acp-send` flow의 step·outcome을 a2ui-core가 고친다.

## 끝남

- `npm run check`가 통과한다. `node tools/check-sdk-notes.ts`가 통과한다.
- `cd packages/mobile && npm ci && npm run typecheck && npm test`가 통과한다(폰이 `BodyPart`·`ThreadView`와 protocol을 source로 읽는다).
- 위험 test(`check_test.ts`, 표 하나): "catalog에 없는 component, 기본 catalog id로 쓴 surface 안의 kit 전용 component(Table), `https:` 그림 URL, `http`·`https`가 아닌 `openUrl`(`javascript:`, `file:`), TextField `obscured`, `images` 인자가 false를 내는 그림 hash, 끊긴 자식 id와 순환, 정규 직렬화가 65,536 byte를 넘는 surface는 모두 `invalid_input`이고 `details.issues`의 path가 그 칸을 가리킨다. 경계 바로 안(65,536 byte)의 surface와 kit 전체를 쓴 정상 surface는 통과한다."
- 남지 않음: `grep -rn '"1\.22\.0"\|agent/1\.22\.0' packages/core/apps/packages/template tests/support packages/sdk/agent/package.json`가 0줄이다(판을 다시 봐 바뀌었으면 그 판으로).

## 보고

- 바꾼 file
- 통과한 check(`npm run check`, `node tools/check-sdk-notes.ts`, 폰 typecheck·test)
- 등록할 것: `packages/protocol/mod.ts`(`a2ui` 영역 export), `packages/protocol/acp/mod.ts`(`export * from "./surfaces.ts"`), `packages/protocol/lophn-agent/mod.ts`(`ui-surfaces.ts` export), `packages/protocol/lophn-agent/registry.ts`(`UI_SURFACE_ROUTES`), `project-docs/flows/`(새 test file 줄은 이 task가 썼다. lead는 이 task가 merge된 바로 뒤에 `route:ui_surfaces/show`·`route:ui_surfaces/update`를 등록하고 두 입구의 flow를 outcome 없이 `declared_only`로 둔다: wave 2 task(a2ui-core, a2ui-tools)가 그 flow에 자기 줄을 쓸 수 있게 한다), `project-docs/flows/areas.yaml`(`packages/protocol/lophn-agent/ui-surfaces.ts`가 드는 area, 아마 `sessions`)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: `surfaceStates`의 인자 `(items, queued)`, `ThreadView.surfaces`·`QueuedView.uiAction`처럼 "모양"과 다르게 지은 곳
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
