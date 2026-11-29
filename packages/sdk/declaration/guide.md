# @lophn/declaration

## 목적

모든 앱이 같은 apps/declaration 계약으로 선언을 작성하고 검사하는 도우미다.
선언은 앱 code 안의 `lophn.ts`이고 release와 함께 봉인된다. 앱마다 선언 schema의
다른 사본을 만들지 않는다.

## 공개 API와 type

```ts
import { defineApp, validateDeclaration } from "@lophn/declaration";
```

- `defineApp(declaration)` — 앱의 선언(`lophn.ts`의 default export)을 만든다.
- `validateDeclaration(value)` — 선언 값을 검사한다(`ValidationResult`).
- `validateInput(schema, value)` — command 입력을 검사한다.
- `canonicalInputHash(schema, value)` — 정규 입력 hash를 낸다.
- type: `AppDeclaration`, `ScreenDeclaration`, `OperationDeclaration`,
  `CommandDeclaration`, `Place`, `ToolEffect`, `AppCommandUseDeclaration`, `PermissionRequirement`, `OAuthDeclaration`,
  `SkillDeclaration`, `AppKeyDeclaration`, `EventDeclaration`, `SubscriptionDeclaration`, `WidgetDeclaration`, `RunsOn`, `SyncConflictStrategy`, `SyncTablePolicy`, `SyncDeclaration`, `SDKDependency`, `TraySide`, `TraySize`, `ValidationResult`, `ValidationError`

## 선언의 칸

`name`, `description`, `screens`, `operations`, `commands`, `permissions`,
`app_connections`, `sdk_dependencies`와 선택 칸 `icon`, `skills`, `keys`, `events`, `subscriptions`, `widgets`, `runs_on`, `sync`만 있다. 알 수 없는 칸은 거절한다.

- `screens` — 화면 목록이다. 항목은 `{key, label, path, places, params?, tray?}`다. `places`는
  화면을 열 수 있는 자리이고 비지 않고 겹치지 않는다.
  - `tab` — 앱 workspace와 앱 창이다. 첫 `tab` 화면이 앱의 입구다.
  - `panel` — project의 dock·float와 전역 float다. 사람이 "앱 · 화면 label"을 골라
    열고 activity bar에 고정한다. 한 가지 일만 하는 화면을 `panel`로 따로 두면 사람이
    앱 전체를 열지 않고 그 일만 옆에 띄운다. 넓어야만 쓸 수 있는 화면에는 `panel`을 뺀다.
  - `card` — agent 대화 안의 카드다.
  - `sidebar` — 오른쪽 sidebar다.
  - `tray` — 작업 표시줄 tray popup이다.
  - `phone` — 폰 앱이 그리는 React Native 화면이다. 혼자 서는 자리라 `places`에 다른 자리와 같이 쓰면 선언 오류다
    (desktop 짝이 필요하면 key가 다른 화면을 하나 더 둔다). `path`는 `/screens/<key>/index.html`이고 소스는
    `src/screens/<key>/phone.tsx`다(default export가 component이고, 그 dir에 `main.tsx`·`index.html`을 두지 않는다).
    의존, 폰 규칙, 확인은 `design-app` skill의 Phone screens와 `@lophn/ui-native` guide를 읽는다.
  - `tray` 칸 — tray popup의 크기다. `{width?, height?}`이고 단위는 px다. 둘 중 하나는
    있어야 하고 없는 쪽은 기본값(너비 360, 높이 480)이다. 각 쪽은 둘 중 하나다.
    - 숫자: 그 크기로 고정한다.
    - `{min?, max?}`: popup이 화면 내용에 꼭 맞게 그 범위 안에서 늘고 준다. 빈 끝은 아래 한계다
      (`{max: 480}`의 min은 가장 작은 값).
      - 높이는 내용 높이를 따른다(목록이 짧으면 짧고, max를 넘으면 popup 안에서 스크롤한다).
      - 너비는 내용이 줄을 바꾸지 않고 다 보이는 너비(max-content)를 따른다. 작은 표는 표만큼
        좁아지고, 긴 글은 max까지 넓어진 뒤 줄을 바꾼다.
      - 맞추려면 html·body·root 요소에 `height: 100%`·`100vh`나 `width: 100vw`·고정 너비를
        두지 않는다(그러면 내용 크기를 잴 수 없어 그 크기에 머문다).

    popup 전체(화면 이름과 pin이 있는 머리 줄 약 36px 포함)의 크기다. 너비는 120~720, 높이는
    80~720의 정수이고 min은 max보다 클 수 없다. `places`에 `tray`가 없는 화면에 두면 선언
    오류다. 창이 더 작으면 lophn이 창 안으로 줄인다. 크기는 release에 고정되므로 바꾸려면 다시
    release한다.

    ```ts
    // 두세 줄짜리 요약 표: 표 크기에 꼭 맞는다
    { key: "status", label: "Status", path: "/status", places: ["tray"],
      tray: { width: { max: 480 }, height: { max: 480 } } }
    ```
  - `params` — 화면이 받는 인자의 schema다. 없으면 인자가 없는 화면이다. root type은
    object이고 command `inputSchema`와 같은 schema 규칙이다. 한 화면 안의 부분을
    따로 쓰고 싶으면 인자로 가르지 말고 화면으로 나눈다.

- `icon` — 앱 icon이다. 두 꼴 가운데 하나를 쓴다. 없으면 기본 모양이다.
  - `"lucide:<이름>"` — lucide icon 이름이다(`"lucide:folder-kanban"`). 이름은 lucide.dev/icons의
    kebab-case 이름이고, lophn이 theme 글자색으로 그린다. 파일이 필요 없다. 없는 이름은 release
    준비가 거절한다. 앱 agent는 icon을 직접 그리기 전에 이것을 먼저 고른다.
  - bundle 안 이미지 파일의 경로(`"/assets/icon.svg"`) — `.svg`, `.png`, `.webp`만 받고
    64 KiB 이하여야 한다. 파일은 source에 commit해 두면 release에 담기고, 선언했는데 파일이
    없으면 release 준비가 거절한다. 색을 theme에 맞출 필요가 없는 그림일 때 쓴다.

  lophn이 탭과 앱 목록에서 앱을 보일 때 쓴다. 사람이 App details에서 올린 icon이 있으면
  그것이 먼저다.

- `skills` — 앱이 내놓는 skill 목록이다. 항목은 `{name, public, commands}`다. skill 본문은
  source의 `.lophn/skills/<name>/SKILL.md`에 commit한다(release 준비가 없으면 거절한다.
  `.gitignore`가 `.lophn/`을 통째로 빼면 `.lophn/sdk/`로 바꾼다). `name`은 skill 폴더 이름
  규칙(소문자·숫자·`-`, 64자까지)이고 겹치지 못한다. `commands`는 이 선언의 command 이름이다.
  `public`이 true인 skill은 다른 agent에게도 주므로 `commands`가 모두 public command여야
  한다. 없는 command나 비공개 command를 쓰는 public skill은 선언 오류다.
  공개 skill을 지우는 release는 막지 않고, 그 앱의 skill이 배포된 agent가 있으면 준비 결과의
  `removed_public_skills`에 그 skill이 실린다. 배포는 `lophn skill deploy`이고(내장 skill `deploy-skill`),
  public skill이 없는 앱은 배포할 수 없다: 사람이 지켜보는 agent의 밖 호출은 매번 사람에게 묻고, job·flow의 호출은 막힌다.
  flow의 `tool()`은 그 flow의 agent에게 그 workspace에서 그 앱의 skill이 어느 층(전역, workspace, agent)으로든 닿고 꺼져 있지 않을 때 부를 수 있다.
- `keys` — 앱이 내는 key(단축키) 목록이다. 항목은 `{id, title, key: {mac?, other}, context?}`다.
  - `id`는 이 앱 안의 이름이다(영문·숫자·`_ - .`, 1~64자, 겹치지 못한다). Settings › Keyboard에는
    `app.<앱 id>.<id>` command의 줄로 보이고 사람이 바꿀 수 있다. `title`은 그 줄의 이름이다(한 줄).
  - `key.other`는 Linux·Windows의 key, `key.mac`은 macOS의 key다. `mac`이 없으면 `other`와 같다.
    key는 홑 타 하나이고 modifier(`Ctrl`·`Cmd`·`Alt`·`Shift`)가 있거나 F1~F12여야 한다(글 입력을 삼키지 않게).
    예 `"Ctrl+KeyS"`, `"Cmd+KeyS"`, `"F5"`. 두 타 key(`"Ctrl+KeyX Ctrl+KeyE"`)는 선언할 수 없다.
  - `context`는 Settings 줄에 쓰는 context 이름이다. 빼면 `app:<앱 id>`다. 보통 빼 둔다.
  - key는 화면이 `@lophn/app-ui`의 `useCommand`로 같은 `id`에 handler를 건 동안만 돈다. handler가 없으면 줄만 보이고
    아무 일도 없다. 앱 안에서 맞은 key는 앱이 가져가고, 앱이 맞추지 않은 shell key(탭 이동, palette 등)는 shell이 돈다.
    `main`이 먼저 받는 key(탭 닫기 Ctrl+W 등)는 앱에 닿기 전에 shell이 가져가므로 앱 key로 주지 않는다.
- `events` — 이 앱이 내는 event 목록이다. 항목은 `{name, description, payloadSchema, across_machines?}`다. `name`은 1~64자
  (영문·숫자·`_ - .`)이고 겹치지 못한다. `payloadSchema`는 payload의 schema이고 root type은 object이며 command
  `inputSchema`와 같은 규칙(설명을 단다)이다. 앱 process가 `@lophn/cap-tool`의 `publish(name, payload)`로 내고, 선언하지 않았거나
  payload가 schema와 맞지 않으면 core가 `invalid_input`으로 거절한다.
  - event는 일이 일어난 **뒤의 알림**이다. 한 번 전달되고 저장되지 않는다. 그 순간 켜져 있는 구독 앱만 받는다.
    그래서 event만으로 상태를 만들지 말고, 발행 앱은 지금 값을 읽는 read command를 따로 내놓는다. 구독 앱은 켜질 때 그 command를
    한 번 읽는다.
  - `across_machines: true`면 그 event가 앱의 data와 같은 길로 사람의 다른 기계에도 가서, 그 앱이 같은 release로 있는 기계마다
    한 번 난다(발행 앱, 구독 handler, 화면, payload는 그 기계에서 낸 것과 같다). `@lophn/declaration` 6.0.0 이상에서는 `sync: "local"`이
    아닌 한 기본 `"computers"`로 동기화되므로 그대로 쓸 수 있고, `sync: "local"`(또는 5.x에서 `sync`가 비어 표를 하나도 보내지 않는 선언)에 쓰면
    선언 오류다(event는 data와 같이 간다). 칸이 없거나 false면 이 기계에서만 나고, 칸이 없는 옛 선언의 hash는 그대로다. data처럼 늦게 닿을 수 있고
    7일보다 옛 event는 내지 않는다. 사람이 이 앱 workspace를 private으로 둔 기계에서는 그 기계가 낸 event가 다른 기계로 가지
    않고, 다른 기계에서 온 event도 그 기계에서 나지 않는다. 다른 기계에서 온 data의 변경은 이 칸 없이 `data.changed`로 안다.
- `subscriptions` — 이 앱이 듣는 event 목록이다. 항목은 `{source, event, machine?}`다. `source`는 event를 낸 앱의 slug이거나
  lophn이 내는 event의 `"lophn"`이다(lophn이 내는 event의 이름과 payload는 아래 절 "lophn이 내는 event"다. 목록에 없는 이름은 release 준비가 거절한다). 사람 허락은 없다. 받는 handler 이름은 `on.<source>.<event>`로 정해지고
  operation·command와 같은 handler 이름 공간을 쓴다(64자 안, 겹치면 선언 오류). 앱 process가 `@lophn/cap-tool`의
  `subscribe(source, event, handler)`로 그 handler를 등록한다. handler 등록은 필수가 아니다: 등록하지 않은 앱(화면만 구독하는 앱)의 process에는 그 event가 가지 않는다. 선언하지 않은 구독의 handler를 등록하면 앱이 시작하지 못한다.
  - `machine`은 다른 컴퓨터의 앱 event를 받겠다는 뜻이고 값은 그 컴퓨터의 이름이다(1~64자, 앞뒤 공백 없음. 앱 code는 사람의 컴퓨터 id를
    모르므로 이름이다). 이때 `source`는 그 컴퓨터에서의 앱 slug다. 그 컴퓨터가 앱이 선언해 낸 event만 내주고(그 앱 workspace가 private이면 안 준다),
    이 앱 workspace가 private이면 이 앱은 다른 컴퓨터에 구독을 걸지 않고 그 event도 받지 않는다. 이름이 풀리지 않거나(없는 컴퓨터, 같은 이름이 둘) 이 컴퓨터를 가리키면 그 구독은
    받지 못한다. 연결은 그 순간의 event만 나르고 저장하지 않는다: 그 컴퓨터를 끈 사이나 닿지 않는 사이에 난 event는 받지 못한다(`across_machines` event가
    아닌 한 늦게 오지 않는다). `machine`이 없는 구독은 이 컴퓨터의 앱 event를 받고, 같은 앱이 이 컴퓨터에도 있을 때 그 앱의 `across_machines` event도 받는다.
    이름은 앱·job·명단이 바뀔 때마다 다시 푼다: 그 컴퓨터의 이름이 바뀌거나 다른 컴퓨터가 그 이름을 가지면 구독이 멈추고(log만 남는다) 이름이 다른 컴퓨터로 옮겨 가면 그 컴퓨터를 따라간다.
    같은 `source`와 `event`는 컴퓨터 하나만 고른다(handler 이름이 하나다). 다른 컴퓨터의 event가 부른 handler는 받은 call처럼 세 번째 컴퓨터의 앱을 부르지 못하고(`forbidden`), 그 handler가 낸 event는 이 컴퓨터에 머문다. `source`가 `"lophn"`이면 `machine`을 쓰지 못한다.
    다른 컴퓨터의 event는 앱 process의 handler로만 온다(앱 화면의 `useEvent`는 받지 않는다).
  - 전달은 구독 앱의 handler 호출(invocation) 하나다. 앱 호출 기록(`lophn app invocations`)에 어느 앱의 어느 event가
    불렀는지 보인다. handler는 write로 기록되고 changeset을 떠서 rewind 대상이다.
- `widgets` — 앱이 폰 widget 목록에 내는 줄이다. 항목은 `{key, label, screen?}`이고 4개까지다. `key`는
  소문자로 시작하고 소문자·숫자·`_`로 32자까지이며 겹치지 못한다. `label`은 한 줄 1~40자이고 폰이 widget의 머리에 그린다.
  `screen`은 widget을 누르면 열 화면의 key이고, 이 선언에서 `places`가 `["phone"]`인 화면이어야 한다(없으면 누르면 앱이 열린다).
  선언은 목록만 정한다. 값은 앱 process가 `@lophn/cap-notify`의 `setWidget`으로 내고, 선언하지 않은 `key`의 값은 core가 거절한다.
  값의 모양, 새로 하는 때, 작은 위젯에서 첫 줄이 중요한 까닭은 `@lophn/cap-notify` guide와 `design-app` skill의 Widgets를 읽는다.
- `runs_on` — 앱의 backend와 data가 어디서 도는가. 셋 중 하나다: `["computer"]`(remote. 컴퓨터에서만 돈다),
  `["computer","phone"]`(sync. 컴퓨터가 정본이고 폰에도 data 복사본과 backend가 있다), `["phone"]`(standalone.
  폰에서만 돈다). 칸이 없으면 `["computer"]`와 같고 칸이 없는 옛 선언의 hash는 그대로다. 다른 값과 다른 순서는
  거절한다. 폰 화면이 있다고 폰에서 도는 앱이 되지 않으니 폰에서 돌릴 앱만 이 칸에 `"phone"`을 쓴다. 검사 둘:
  `phone`이 있는데 `places`가 `["phone"]`인 화면이 없으면 거절하고, `["phone"]`인데 `commands`, `subscriptions`,
  effect가 `external`인 operation, `widgets`, 폰 밖 자리의 화면 가운데 하나가 있으면 거절한다(돌릴 컴퓨터가 없다).
  폰에서 도는 backend는 text id(`newId()`)를 쓰고, `node:` import·trigger·정수 PK·PK 밖의 UNIQUE와 CHECK를 쓰지 못하며
  (release 준비가 거절한다), 컴퓨터 전용 일(network, secret, 알림, event 발행, agent)은 `external` operation에 둔다.
  `external`은 컴퓨터에 닿지 않으면 `unavailable`이다. 규칙 전부는 `design-app` skill의 bundled file `phone-apps.md`("Apps that run on the phone")다.
- `sync` — 앱 DB 표의 동기화 범위와 충돌 전략이다. `@lophn/declaration` 6.0.0부터는 **`sync`를 적지 않아도 컴퓨터 앱의 모든 표가
  기본 `"computers"`(내 컴퓨터들)로 동기화**된다. 이 컴퓨터에만 둘 표(기기 cache 등)만 `"local"`로 빼고, 앱 전체를 이 컴퓨터 전용으로
  두려면 `sync: "local"`로 둔다.
  - 표별 설정은 `"local"`, destination 이름(`"computers"`·`"personal"` 등), 또는 `{ destination?, conflict? }` object다
    (`{ cache: "local", notes: { conflict: "keep_both" }, session_archive: "personal" }`). `destination`을 빼면 기본 `"computers"`다.
    `conflict`는 `"lww"`(기본, 칸 단위 나중 값) 또는 `"keep_both"`(동시 텍스트 수정 때 승자 row는 원래 PK로 유지하고 패자 텍스트는
    결정론적 사본 PK row로 함께 남김)다. `"local"` 표에는 `conflict`를 둘 수 없다.
  - destination 이름은 소문자로 시작하고 소문자·숫자·`-`로 32자까지다. 표마다 다른 destination이어도 된다. destination마다
    따로 내보내고 읽어 하나가 막혀도 다른 것은 돌고, 다른 컴퓨터는 자기에게 있는 destination의 표만 받는다. `runs_on`에
    `phone`이 있는 앱은 모든 동기화 표가 같은 destination이어야 한다(다르면 선언 오류다). 표 이름은 `lophn_`과 `sqlite_`로
    시작하지 못한다. 적은 표가 앱 DB에 있는지와 PRIMARY KEY가 있는지는 release 준비가 target schema의 DB에서 본다.
  - 사람의 다른 컴퓨터로 보낼 앱은 먼저 `"computers"`(내 컴퓨터들)를 고른다. 사람의 기기 명단에 있는 컴퓨터들이고, 옮기는
    길은 lophn이 고른다(컴퓨터끼리의 연결, 폰, 사람이 Settings에서 더한 같이 보는 폴더). 바깥 도구를 붙일 필요가 없다.
  - 그 밖의 이름(`"personal"`)은 사람이 따로 정한 이름 붙인 폴더다. 이름이 가리키는 폴더 경로는 사람이 기계마다 따로 정하는
    설정이라 같은 선언이 어느 기계에서나 맞고, 이 기계에 그 이름의 destination이 없으면 이 기계는 그 앱의 data를 내보내지도
    읽지도 않는다. 바깥 도구가 그 폴더를 다른 기계로 옮긴다.
  - `["phone"]`인 앱은 쓰지 못한다(폰의 data는 컴퓨터를 거쳐서만 나가는데 그 앱은 컴퓨터 사본이 없다). 다른 기계와 폰에서 온
    변경은 `lophn`의 `data.changed`로 안다(`subscriptions`). `runs_on`에 phone이 있는 앱의 폰 사본은 `sync`와 상관없이 모든
    표를 갖는다.
  동기화하는 표에는 `runs_on`에 phone이 있는 앱과 같은 schema 규칙(text id, 정수 PK·AUTOINCREMENT·PK 밖의 UNIQUE와 CHECK 없음,
  그 표에 건 trigger 없음)을 release 준비가 보고, `@lophn/cap-store` 2.0.0 이상을 고정해야 한다. `"local"`로 뺀 표에는 이 규칙이 없다.
  `"local"` 표에 건 trigger는 동기화하는 표에 써도 된다. 동기화하는 표는 `"local"` 표를 foreign key로 가리키지 못하고, `"local"` 표가
  동기화하는 표를 가리킬 때는 `ON DELETE`·`ON UPDATE`의 `CASCADE`·`SET NULL`·`SET DEFAULT`를 쓰지 못한다(다른 컴퓨터에서 온 변경은 그 동작을
  돌리지 않는다). 동기화하는 표끼리의 foreign key는 같은 destination일 때만 된다(한 destination만 받는 컴퓨터에는 부모 줄이 없다). 컴퓨터마다
  생기는 줄(그 컴퓨터의 원본에서 모은 집계)을 보내면 PRIMARY KEY에 그 컴퓨터의 id를 넣는다. 글 칸(메모·문서 본문)처럼 동시 수정 때 양쪽 글을
  모두 남겨야 하는 표에는 `conflict: "keep_both"`를 고른다.
- `operations` — 앱 안의 operation 목록이다. 화면(`lophnApp.callOperation`)과 앱
  자신이 쓰는 저수준 동작이고, agent·다른 앱·job·flow는 부르지 못한다(core가
  막는다). 항목은 `{name, title, effect}`다. `title`은 화면 `OperationButton`이
  쓰는 글이고, `effect`는 `read`·`write`·`external`이다. lophn이 아는 것은 이
  셋뿐이다. 입력 schema와 설명은 앱 code의 일이고, 결과 크기는 command보다 넉넉하다.
  write·external operation도 core를 지나 줄, 기록, changeset을 거치므로 rewind
  대상이다.
- `commands` — 앱이 골라 내놓는 바깥 명령 목록이다. agent, 다른 앱, job, flow가
  부른다. 의미 단위로 나누고 결과를 작게 둔다(모든 행 목록 같은 화면용 동작은
  operation이다). 항목은 `{name, description, inputSchema, effect, public}`다.
  `inputSchema`는 입력 schema나 입력이 없으면 `null`이다(`null`이 아니면 root type은
  object). `effect`는 `read`·`write`·`external`이다. `public`은 필수 boolean이고
  다른 앱의 agent에 보이는지를 뜻한다. 비공개 command는 그 앱 workspace의 session만 본다.
  agent는 `lophn <앱 slug> <command>`로 부른다.
  - operation과 command의 이름(1~64자, 영문·숫자·`_ - .`)은 합쳐 하나이고
    handler는 이름 하나로 등록한다. 이름을 두 목록에 같이 쓰지 못한다.
  - CLI에서는 command 이름의 `.`을 낱말 경계로, `_`를 `-`로 바꾼다.
    `add_event`는 `lophn <slug> add-event`, `quota.list`는 `lophn <slug> quota list`다.
    입력 필드 `start_time`의 flag는 `--start-time`이다. JSON 입력과 handler 이름은 원래 이름을 쓴다.
    실제 호출법은 `lophn <slug> --help`로 확인한다. 앱 command는 호출마다 현재 선언과 배포를 읽으므로
    새 command를 쓰려고 새 session을 열 필요는 없다.
  - CLI로 바꾼 뒤 같은 이름이 되는 command(`add_event`와 `add-event`)나 같은 flag가 되는
    최상위 입력 필드(`start_time`과 `start-time`, boolean `enabled`와 `no_enabled`)는 선언 오류다.
    필드 충돌 검사는 JSON 안의 nested object에는 적용하지 않는다.
- `permissions` — 앱이 바깥에 닿는 자원이다. 항목은 `{kind, scope, reason}`이고
  kind는 `fs.read`·`fs.write`(`{path, recursive}`), `net.fetch`·`net.listen`
  (`{host, port}`), `secret.use`(`{name, oauth?}`), `notify.send`(`{}`, scope 없음.
  사람에게 알린다. `@lophn/cap-notify` guide), `phone.use`(`{capability}`, 연결된 폰의 기능을 쓴다.
  `capability`는 `"location.get"`, `"network.get"`, `"haptics.play"`, `"clipboard.read"`, `"clipboard.write"`, `"code.scan"`, `"link.open"`, `"share.text"`, `"camera.capture"`, `"photos.pick"`, `"files.pick"`, `"share.file"` 가운데 하나이고 기능마다 따로 선언하며 같은 capability를 두 번 선언하지 못한다. `@lophn/cap-phone`이 요구한다. 폰 화면은 모든 기능을, 컴퓨터의 backend는 위치와 연결 상태만 부르고 컴퓨터 쪽은 lophn 폰 앱이 앞에 있을 때만 답한다. `design-app` skill의 Phone features)다. 같은 `name`의 `secret.use`는 하나뿐이다.
  - `fs.read`·`fs.write`의 `path`는 절대 경로(`/home/alice`, `C:\Users\bob`)이거나 사람의 home 기준 `~`·`~/…`다(슬래시만.
    `.`·`..` 조각, `~user/…`, `~\…`는 `invalid_input`). 컴퓨터마다 home이 다르므로(`/home/alice`, `/home/ubuntu`, `C:\Users\bob`)
    home 아래의 것은 `~/…`로 적는다: 한 release가 모든 컴퓨터에서 돈다. 절대 경로는 home 밖의 자리(`/var/log`)에만 쓴다. `~/…`는 선언·grant·동의
    글에 적은 그대로 남고(펴지 않는다), 앱 code는 `@lophn/cap-fs`로 같은 글을 쓴다(그 package가 `~`를 이 컴퓨터의 home으로 편다). grant는 컴퓨터마다
    따로라 사람은 컴퓨터마다 한 번씩 허락한다.
  - `oauth`를 두면 그 secret은 사람이 sign-in해 받은 OAuth access token이다.
    `{authorization_endpoint, token_endpoint, scopes, params?}`이고 끝점은
    https이거나 loopback http다. `scopes`는 정렬하고 중복을 지운다. `params`는
    authorize URL에 더할 parameter(8개까지)이고 `client_id`, `scope`,
    `redirect_uri`, `state` 같은 OAuth 표준 key는 쓸 수 없다. 쓰는 법은
    `@lophn/cap-secret` guide다.
  - `oauth` 칸(끝점, scope, params)을 바꾸면 늘어난 선언이라 activation 때
    사람에게 다시 묻는다.
- `app_connections` — 이 앱이 부를 다른 앱의 command다(operation은 못 부른다). 항목은
  `{app, commands: string[], reason}`이고 자기 앱은 대상이 될 수 없다.

## lophn이 내는 event

`subscriptions`에 `{source: "lophn", event}`로 들을 수 있는 event다. 이 절이 이름과 payload를 적는 한 곳이다(다른 guide와 skill은 여기를 가리킨다).
이름이 이 목록에 없으면 release 준비가 `subscription lophn/<이름> is not an event lophn publishes: <목록>`으로 거절한다.
같은 목록을 event로 도는 job(`lophn job create`의 trigger), 기다림(`lophn monitor --event`), flow의 `onEvent`도 쓴다(`call.settled`와 `data.changed`는 앱 하나에만 가서 그 셋에는 없다).

약속은 앱 event와 같다: 선언한 구독만 받고, 한 번 전달되고, 저장되지 않으며, 다른 컴퓨터와 폰에는 가지 않는다. 받는 앱 process는 `subscribe("lophn", "turn.ended", async (payload) => …)`(`@lophn/cap-tool`)으로,
화면은 `useEvent`로 받는다. 화면만 듣는 앱은 process handler가 없어도 된다.

- **보이는 범위.** event마다 일어난 workspace가 있고(payload의 `workspace`, `null`은 Home이다. 기계 전체의 일도 Home이다. `worktree.changed`는 `projectId`의 project다),
  앱은 그 앱 workspace에 사는 agent가 call 정책으로 닿을 수 있는 workspace의 일만 받는다(같은 workspace는 늘 닿는다). private workspace의 앱은 Home의 일(창, 연결, 계정, lophn의 판)도 받지 못한다.
  `call.settled`와 `data.changed`는 그 앱 하나에만 간다.
- **payload는 id와 종류, 작은 수뿐이다.** 제목, 메시지 글, tool 입력, 명령 줄, 터미널 출력, file 이름은 싣지 않는다. 필요하면 받은 id로 허락된 read(`sessions.list`, `worktrees()`, `lophn app`·`lophn job`·`lophn workflow`의 읽기 명령)를 한다.
- **대화 event**(`turn`, `message`, `tool_call`, `permission`, `question`, `compact`)는 lophn과 harness session만 낸다. 사람 터미널 탭의 coding agent는 `session.*`만 낸다.
- **놓치면 다시 오지 않는다.** 켜질 때와 core가 다시 뜬 뒤에는 지금 상태를 read로 한 번 읽고(session은 `sessions.list()`, worktree는 `worktrees()`) 그 뒤 event로 고친다. timer로 계속 읽지 않는다.
- **고리는 앱이 끊는다.** lophn은 `lophn` event를 낳은 앱을 따라가지 않는다. handler가 자기가 듣는 event를 다시 일으키지 않게 한다(예: `message.received`를 듣고 같은 session에 메시지를 보내지 않는다).
  job과 flow는 사람이 연 session과 사람이 시작한 workflow의 일만 받고 기다림은 자기 session의 일을 받지 않지만, 앱은 닿는 일을 모두 받는다.

payload의 `workspace`는 `{kind: "project" | "app", id}` 또는 `null`이다. 아래 목록은 이 칸을 줄인다(`worktree.changed`, `call.settled`, `data.changed`를 뺀 모든 payload가 싣는다. `session.*`는 `SessionInfo`의 `workspace`다).

**session**(`@lophn/agent` guide의 `SessionInfo`가 payload다)
- `session.started`, `session.running`, `session.waiting`, `session.idle`, `session.ended` — session의 상태가 바뀐 순간. 사람 터미널 탭의 session도 낸다.
- `worktree.changed` — `{projectId, projectIdentity, worktreeId | null, reason: "created"|"removed"|"updated"|"status"|"branch", at}`. project의 worktree 목록이나 git 상태가 바뀜(status는 150ms로 묶는다. `worktrees()`로 다시 읽는다).

**한 앱에만**
- `call.settled` — `{call, state: "done"|"failed"|"cancelled", fail_reason}`. 이 앱이 보낸 call이 끝남.
- `data.changed` — `{}`. 폰이나 다른 컴퓨터에서 온 변경이 이 앱 DB에 적용됨. 무엇이 바뀌었는지 싣지 않으니 다시 읽는다.

**대화**(`session`은 `ses_` id)
- `turn.started` — `{session, turn}`.
- `turn.ended` — `{session, turn, outcome: "completed"|"failed"|"interrupted"}`.
- `message.received` — `{session, message, from: "human"|"agent"|"app"|"program"|"remote", call | null, steer}`. session이 메시지를 받음. `steer`는 도는 turn에 끼워 넣은 것.
- `tool_call.started` — `{session, turn, tool_call, tool}`. `tool`은 tool 이름.
- `tool_call.ended` — `{session, turn, tool_call, tool, outcome: "ok"|"error"|"denied"|"cancelled"}`.
- `permission.requested` — `{session, turn, request, tool_call, subject, to_parent}`. `subject`는 허락을 묻는 대상의 이름이고 `to_parent`는 부모 agent에게 간 물음.
- `permission.resolved` — `{session, request, outcome: "allow"|"reject"|"cancelled"}`.
- `question.asked` — `{session, turn, question, tool_call, to_parent}`.
- `question.resolved` — `{session, question, outcome: "submitted"|"cancelled"|"human_message"|"parent_reply"}`.
- `compact.started` — `{session, turn | null}`. `compact.ended` — `{session, ok}`.

**앱과 release**(`app`은 `app_` id)
- `app.created`, `app.archived`, `app.deleted` — `{app}`.
- `app.started`, `app.stopped` — `{app, release, mode: "live"|"preview"}`. 앱 process가 떠서 쓸 수 있음, 멈춤.
- `app.unavailable` — `{app, release | null, reason}`. 앱이 쓸 수 없게 됨(시작 실패, 반복 crash, 복원 실패). `reason`은 이유 code.
- `release.prepared` — `{app, release | null, ok}`. release 준비가 끝남(`ok: false`면 실패).
- `release.activated`, `release.activation_failed` — `{app, release}`.
- `preview.started`, `preview.ended` — `{app}`. 앱 preview.
- `app.rewound` — `{app, rewind}`. `rewind`는 되돌림의 id.
- `activation.consent_requested` — `{app, release}`. 사람의 activation 동의를 기다리기 시작함.
- `activation.consent_closed` — `{app, release, outcome: "allow"|"reject"|"cancelled"}`.
- `notice.posted` — `{notice, app | null, kind}`. Inbox에 줄이 올라옴. `kind`는 줄의 종류다.
- `lophn.updated` — `{from | null, to}`. 새 판으로 lophn이 떴다(Home. `from`은 전 판을 모를 때 null).

**일**(`job`, `job_run`, `instance`, `project`는 id, `command`·`workflow`·`step`은 이름)
- `job.run_started` — `{job, job_run, action: "agent_run"|"tool_run"|"workflow_start", session | null, instance | null}`.
- `job.run_ended` — `{job, job_run, state: "done"|"failed"|"cancelled"}`.
- `job.run_held` — `{job, job_run}`. 놓친 차례가 사람의 결정을 기다림.
- workflow event는 모두 `{instance, workflow, project, started_by: "user"|"job"|"workflow"|"agent"}`를 싣고 `workspace`는 그 project다.
  - `workflow.started`, `workflow.escalated`(`+ step | null`), `workflow.human_answered`(`+ step | null`), `workflow.reported`(`+ step`).
  - `workflow.step_handed` — `+ {step, to: "agent"|"human", session | null}`. step을 agent나 사람에게 넘김.
  - `workflow.ended` — `+ {outcome: "completed"|"stopped"}`.
- `project.created`, `project.archived` — `{project}`. project는 지울 수 없어 보관한다.
- `project_command.changed` — `{project, command | null, change: "added"|"updated"|"removed"|"reordered"|"imported"|"settings"}`. project command 정의의 바뀜.
- `project_command.started` — `{project, command, run, worktree | null}`.
- `project_command.ended` — `{project, command, run, status: "succeeded"|"failed"|"stopped"|"timed_out", exit_code | null, ended_by: "process"|"user"|"agent"|"timeout"|"shutdown" | null}`.

**이 컴퓨터의 창**(Home. `workspace.viewed`와 `tab.*`는 그 workspace)
- `window.opened`, `window.closed`, `window.focused` — `{window}`.
- `workspace.viewed` — `{window, workspace}`. 창이 보는 workspace가 바뀜.
- `tab.opened`, `tab.closed` — `{window, tab, kind}`.
- `presence.away` — `{}`. 앞에 있는 사람의 기기가 하나도 없게 됨. `presence.back` — `{host: "desktop"|"phone"|"computer"}`. 다시 생김.
  lophn이 막 뜬 뒤 35초 동안은 판정하지 않는다.

**밖**(Home. `machine`은 `mch_` id)
- `machine.connected`, `machine.disconnected` — `{machine}`. 다른 컴퓨터가 붙고 끊김.
- `file.received` — `{machine, transfer, files}`. 다른 컴퓨터가 보낸 file이 다 내려옴(`files`는 개수). 이름과 경로는 싣지 않는다.
- `mail.received` — `{machine, mail, kind: "call"|"reply", session | null}`. 다른 컴퓨터의 agent가 보낸 call이나 답을 받음. `workspace`는 받은 session의 workspace이고 session이 없으면 Home이다.
- `handoff.received` — `{machine, handoff}`. 다른 컴퓨터가 쓴 handoff 메모가 도착함(`handoff`는 그 session의 이름). `workspace`는 그 폴더를 가진 project이고 없으면 Home이다.
- `account.state_changed` — `{provider, credential, state: "available"|"rejected"|"usage_wait"|"revoked", reason: "authentication"|"quota"|"plan_access"|"refresh_revoked" | null, until | null}`. 계정의 상태가 바뀜(`until`은 다시 쓸 수 있는 때).
- `account.activated` — `{kind: "provider"|"harness", provider | null, harness | null, account | null}`. 쓸 계정이 바뀜(`account` null은 사람의 기본 로그인).

아직 내지 않는 것: agent 정의, skill, MCP의 바뀜과 artifact의 생성과 고침. 화면 신호와 쏟아지는 것(쓰는 중인 model 글, 터미널 출력)은 event로 열지 않는다.

## 요구 permission

없다. 검사 도우미는 앱 밖 접근을 하지 않는다.

## peer 의존

정확한 peer는 없다(단독 사용).

## 예제

```ts
import { defineApp, validateDeclaration } from "@lophn/declaration";

const declaration = defineApp({
  name: "notes",
  description: "메모 앱",
  screens: [],
  operations: [],
  commands: [],
  permissions: [],
  app_connections: [],
  sdk_dependencies: [{ name: "@lophn/declaration", version: "6.3.0" }],
});

const result = validateDeclaration(declaration);
```

## version 정책

판마다 바뀐 점과 앱 code를 옮기는 법은 `migrate-sdk` skill의 메모 `<이름>-<판>.md`(예: `declaration-4.0.0.md`)에 있다(이 SDK의 판을 올리면 그 메모를 같이 쓴다).

- **patch**: API·동작을 유지한 내부 수정·문서·예제 개선이다.
- **minor**: 기존 API를 유지한 추가다. 새 helper나 새 type이 여기 더해진다.
- **major**: API·동작의 제거나 변경이다. 요구 permission의 증가도
  major다(patch나 minor 절에 permission 증가를 두지 않는다).
