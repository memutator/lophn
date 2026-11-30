# app-declaration-shape

앱 선언에 새 칸 넷(데스크톱 화면 하나 `screen`, 폰 화면 `phone_screens`, 앱 부품 `components`, 앱이 가진 plugin `plugin`)을 더하고, 옛 칸(`screens`, `keys`)으로 쓴 선언에서도 검사기가 같은 새 칸을 내게 한다(늘리기). 폰 화면을 읽는 core 쪽을 새 칸으로 옮긴다.

- 단위: app-declaration (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/protocol/apps/declaration/`
  - `packages/sdk/declaration/mod.ts`
  - `packages/protocol/plugins/{declaration,ids,slots,values}.ts`
  - `packages/core/apps/packages/vendor.ts`
  - `packages/core/apps/declaration/{reads,describe}.ts`
  - `packages/core/apps/phone/`
  - `packages/core/apps/releases/prepare/`
- 읽을 것:
  - 계획: `project-docs/plan/app-declaration/README.md`("정한 것", "뼈대를 쓰며 정한 것")
  - roadmap: `project-docs/products/roadmap/plugin.md` 모양 1·2, `project-docs/products/roadmap/a2ui.md` "앱 부품"
  - architecture: `project-docs/architecture/app-call.md`("선언의 두 층", "앱 화면"), `project-docs/architecture/plugin.md`("선언과 계약 판"), `project-docs/architecture/package.md`, `project-docs/architecture/phone-screen.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `app-spi`, `plugin-contract`, `sdk-api`, `project-docs/module-catalog.yaml`의 `packages/protocol`, `packages/core/apps`
  - 선례: change-log `project-docs/products/change-log/0.19/app-places-taskbar-sidebar-tray.yaml`
- 계약:
  - 쓰는 것: `packages/protocol/plugins/declaration.ts`의 `appContributionSchema`(앱 칸 다섯의 모양), `packages/protocol/apps/declaration/schema.ts`의 `validateInput`, `scope.ts`의 `screenPath`.
  - 내놓는 것(뒤 task 모두가 기댄다. 바꾸려면 lead에게 요청한다):
    - 선언의 새 칸. 모두 없어도 되고, 비면 정본 json에 칸을 두지 않는다.
      ```ts
      screen?: { path: string; params?: InputSchema }                 // 데스크톱 앱 화면 하나. 이름은 앱 이름이다
      phone_screens?: { key: string; label: string; path: string; params?: InputSchema }[]
      components?: { name: string; description: string; path: string; props?: InputSchema }[]
      plugin?: { contributes: AppPluginContribution[] }               // 1~200개
      type AppPluginContribution =
        | { kind: "sidebar_panel"; id; title; icon?; workspaces: ("project"|"home"|"app")[]; body: { app_screen: { args?: JsonObject } } }
        | { kind: "command"; id; title; key?: { other: string; mac?: string }; context?: string;
            where?: ("window"|"session_row")[]; run: { app_page: true } | { app_command: string } }
        | { kind: "file_viewer"; id; title; match: { extensions?: string[]; names?: string[] }; body: { app_screen: { args?: JsonObject } } }
        | { kind: "value"; id; place: ValuePlace; title; on_action?: { app_command: string } }
        | { kind: "tray"; id; title; app_screen: { args?: JsonObject; size?: TraySize } }
      ```
    - 검사 규칙: `screen.path`와 `components[].path`는 `/screens/<dir>/index.html`이고, `phone_screens[].path`는 `/screens/<key>/index.html`이다. 셋의 `<dir>`은 서로 겹치지 않는다. 부품 `name`은 `^[A-Za-z][A-Za-z0-9_-]{0,63}$`이고 32개까지, `props`가 없으면 속성을 받지 않는다. 기여 `id`는 `^[a-z][a-z0-9-]{0,63}$`이고 한 선언 안에서 하나다. `app_screen`이 있는 기여는 `screen`이 있어야 하고 열 때 줄 인자(`args`, 없으면 `{}`. `file_viewer`는 `path` 글을 더한 것)가 `screen.params`를 지나야 한다(`screen.params`가 없으면 `args`를 둘 수 없고 `file_viewer`도 둘 수 없다). `app_command`는 이 선언의 command 이름이다. command의 `key`는 지금 `keys`와 같은 규칙(modifier가 있는 홑 타나 F키)이다. `widgets[].screen`은 `phone_screens`의 key다. `runs_on`에 phone이 있으면 `phone_screens`가 있어야 하고, `["phone"]`이면 `screen`, `components`, `plugin`을 둘 수 없다.
    - 옛 칸에서 새 칸 내기(`upgradeDeclaration`, 의존 없는 순수 함수. ledger step이 같은 규칙을 SQL로 쓴다. 규칙은 README "뼈대를 쓰며 정한 것"의 "옮기는 규칙"이다). 검사기는 옛 칸(`screens`가 비지 않았거나 `keys`가 있다)으로 쓴 선언이면 새 칸을 이 규칙으로 내서 옛 칸과 같이 돌려준다. 옛 칸과 새 칸이 같이 오면 새 칸은 옛 칸에서 낸 것과 같아야 한다(검사한 값을 다시 검사해도 통과한다). 새 칸으로만 쓴 선언의 출력에는 `screens: []`가 있다(읽는 곳의 type을 이 wave에 건드리지 않으려는 것이다. 마지막 task가 지운다).
    - `apps/tools`(`app.tools`)의 답에 `screen?`, `phone_screens?`, `components?`, `plugin?`을 더한다. 값은 선언 그대로다. `screens`와 `keys`는 마지막 task까지 그대로 둔다.
    - 의존 없는 이름 목록 셋(기여 id 꼴 `CONTRIBUTION_ID`, `PLUGIN_ICON_NAMES`, `VALUE_PLACES`)은 `packages/protocol/apps/declaration/` 안에 두고 `packages/protocol/plugins/`가 그것을 import한다. `appContributionSchema`의 입력 type과 선언의 `AppPluginContribution`이 갈리면 tsc가 실패하게 묶는다(`AssertTraySize`와 같은 꼴). plugin 계약 hash(`contract.lock.json`)는 바뀌지 않아야 한다.
    - 폰: `apps/phone_screens`의 답 모양은 그대로이고 값은 `phone_screens`에서 온다.

새 칸의 type과 검사를 `packages/protocol/apps/declaration/`에 더하고(새 file을 더하면 `vendor.ts`의 `@lophn/declaration` 목록에도 더한다), `@lophn/declaration`이 새 type을 내보내게 한다. plugin 칸은 의존 없는 검사기가 직접 본다: `@lophn/declaration`은 zod를 들일 수 없고, `defineApp`과 봉인한 bundle의 다시 검사가 같은 오류를 잡아야 한다. 옛 칸으로 쓴 선언에 새 칸을 내는 `upgradeDeclaration`을 검사기 안에서 부른다. core에서 `apps/tools`가 새 칸을 싣고, 설명 빈칸 검사(`describe.ts`)가 새 칸을 보고, 폰 화면 목록과 바뀜 판정(`apps/phone/`)과 release 준비의 build 대조(`from-source.ts`: 선언한 화면·부품·폰 화면 폴더와 build가 지은 `dist/screens/<dir>/`가 양쪽으로 맞는가)가 새 칸을 읽는다. 데스크톱 화면을 여는 쪽(view 표, shell)과 sidebar·tray·key·card를 읽는 쪽은 이 task가 옮기지 않는다. 옛 칸을 지우거나 SDK 판을 올리지 않는다.

## 할 일

검사기 정본은 `packages/protocol/apps/declaration/`의 의존 없는 file이다(zod·node import 금지, `vendor.ts`가 그대로 앱 bundle에 싣는다). 지금 `validateDeclaration`(`value.ts`)은 `validateLayers`(`tools.ts`)로 `screens`를, `validateKeys`로 `keys`를, `validateWidgets`·`validateRunsOn`이 `screens`의 `places`를 본다. 출력은 `normalizeJson`을 지난 정본이고 `screens`는 key 순이다. 이 출력이 곧 봉인한 `declaration.json`이고 `release.record`(`packages/core/apps/releases/commands.ts`)와 띄울 때의 `readBundleCopy`(`packages/core/apps/releases/activation/desired.ts`, `sealed: true`)가 다시 검사한다. 그래서 출력은 다시 넣어도 같은 값이어야 한다.

1. 이름 목록 셋을 `packages/protocol/apps/declaration/types.ts`로 옮긴다: `CONTRIBUTION_ID`(지금 `packages/protocol/plugins/ids.ts`), `PLUGIN_ICON_NAMES`(지금 `packages/protocol/plugins/slots.ts`), `VALUE_PLACES`(지금 `packages/protocol/plugins/values.ts`). 값과 순서는 그대로다. plugin 쪽 셋은 그 이름을 types.ts에서 import해 지금 export 이름 그대로 다시 내보내고(`ids.ts`의 `CONTRIBUTION_ID`, `slots.ts`의 `PLUGIN_ICON_NAMES`와 `pluginIconSchema`, `values.ts`의 `VALUE_PLACES`와 `valuePlaceSchema`), 쓰는 쪽 import는 바꾸지 않는다. 근거: 계약 "의존 없는 이름 목록 셋". `packages/protocol/plugins/declaration.ts`가 이미 `../apps/declaration/types.ts`의 `TraySize`를 import하는 길과 같다.
2. 새 칸의 type을 `types.ts`에 더한다: `AppScreenDeclaration {path; params?}`, `PhoneScreenDeclaration {key; label; path; params?}`, `ComponentDeclaration {name; description; path; props?}`, `AppPluginContribution`(계약의 다섯 갈래. `icon`은 `(typeof PLUGIN_ICON_NAMES)[number]`, `place`는 `(typeof VALUE_PLACES)[number]`, 칸이 `JsonObject`인 `args`, `size`는 `TraySize`), `AppPluginDeclaration {contributes: AppPluginContribution[]}`. `AppDeclaration`에 `screen?`, `phone_screens?`, `components?`, `plugin?`을 더하고 `screens: ScreenDeclaration[]`는 필수 그대로 둔다(출력에는 늘 있다. README "새 칸만 쓴 선언의 출력에는 wave 3까지 `screens: []`"). `DECLARATION_KEYS`에 넷을 이름 순 자리에 더하고 `OPTIONAL_KEYS`에 넷과 `screens`를 더한다(입력에 `screens`가 없으면 `[]`로 본다). 근거: 계약 "선언의 새 칸".
3. 새 file `packages/protocol/apps/declaration/upgrade.ts`(새 file): `upgradeDeclaration(old: {screens: readonly ScreenDeclaration[]; keys?: readonly AppKeyDeclaration[]})`가 `{screen?, phone_screens?, components?, plugin?}`을 낸다. 규칙은 README "옮기는 규칙" 그대로이고, 입력 `screens`는 검사를 지난 값(key 순)이다. 순서를 이렇게 고정한다(ledger step이 SQL로 같은 순서를 낸다): `phone_screens`와 `components`는 화면 key 순, `plugin.contributes`는 sidebar 기여 전부(화면 key 순) → tray 기여 전부(화면 key 순) → command 기여 전부(`keys`의 id 순). 칸이 없는 값은 두지 않는다: `params`가 없으면 `params`·`props`가 없고, tray의 `app_screen`은 화면의 `tray`가 있을 때만 `{size: tray}`이고 없으면 `{}`, command의 `context`는 있을 때만, `where`는 두지 않는다. 기여가 하나도 없으면 `plugin` 칸이 없다. 이 함수는 새 칸 검사(5)를 돌리지 않는다: 옮긴 id는 옛 key라 `CONTRIBUTION_ID`나 겹침 규칙에 어긋날 수 있고(README), 그 판정은 `plugins/list`가 한다. 근거: README "옮기는 규칙", 계약 "옛 칸에서 새 칸 내기".
4. `value.ts`의 `validateDeclaration`에서 옛 칸 갈래를 정한다. `validateLayers`·`validateKeys`를 지난 뒤 `screens.length > 0 || keys.length > 0`이면 옛 칸 선언이다. 이때 `upgradeDeclaration`의 값을 출력에 싣는다. 입력에 새 칸이 같이 왔으면 칸마다 `sameJson`으로 낸 값과 대조해 다르거나(낸 값에 없는 칸이 왔으면 그것도) 거절한다(`invalid_input`, 글: "`<칸>` must be what `screens` and `keys` give; declare either the old fields or the new ones"). 새 칸 검사(5)는 돌리지 않는다. 옛 칸이 없으면 새 칸을 5로 검사하고 출력에 `screens: []`를 둔다(`keys` 칸은 없다). 근거: 계약 "옛 칸과 새 칸이 같이 오면 새 칸은 옛 칸에서 낸 것과 같아야 한다", README "늘리기는 검사기가 한다".
5. 새 file `packages/protocol/apps/declaration/surfaces.ts`(새 file)에 `screen`·`phone_screens`·`components`의 검사를, 새 file `packages/protocol/apps/declaration/plugin.ts`(새 file)에 `plugin` 칸의 검사를 둔다. 계약의 검사 규칙을 모두 건다. 계약에 숫자가 없는 것은 이렇게 정한다:
   - 화면 폴더 `<dir>`(`screen.path`, `components[].path`의 가운데, `phone_screens[].key`)는 `^[a-z0-9][a-z0-9_-]{0,63}$`다. 셋의 폴더는 서로 겹치지 않는다. `params`·`props`는 지금 `objectSchema`(`tools.ts`)로 본다. `components`는 32개까지, `name`은 계약의 꼴이고 겹치지 않는다. `description`과 `phone_screens[].label`은 한 줄이다(`singleLine`). 출력은 `phone_screens`가 key 순, `components`가 name 순이다(옮기는 규칙의 순서와 같게).
   - `plugin.contributes`는 1~200개이고 출력은 적힌 순서 그대로다. `appContributionSchema`(`packages/protocol/plugins/declaration.ts`)가 거절하는 것은 모두 거절한다: 모르는 칸, `title` 1~80자, `workspaces` 1~3개, `icon`이 `PLUGIN_ICON_NAMES` 밖, `match.extensions`의 꼴(`^[a-z0-9][a-z0-9_+-]*$`), `where`가 `window`·`session_row` 밖, tray `size`의 꼴. 그 위에 계약의 규칙: id 꼴과 겹침, `app_screen`이 있는 기여는 `screen`이 필요, 열 때 줄 인자(`args ?? {}`, `file_viewer`는 `path`에 글을 더한 것)가 `validateInput(screen.params, …)`를 지남(`screen.params`가 없으면 `args`와 `file_viewer`를 둘 수 없다. `file_viewer`는 `screen.params.properties.path.type`이 `"string"`이어야 한다), `app_command`와 `on_action.app_command`는 이 선언의 command 이름, command의 `key`는 `keyChordOk`(`value.ts`의 `keys` 규칙), `file_viewer`의 `match`는 비지 않음, tray `size`는 지금 `traySize`(`tools.ts`)와 같은 범위(`TRAY_SIZE`)다. `traySize`는 `places` 인자 없이 쓸 수 있게 나눈다. 출력은 `where`처럼 적지 않은 칸을 채우지 않는다(zod default를 흉내내지 않는다).
   - `validateWidgets`는 `screens` 대신 `phone_screens`(옛 칸 선언이면 3이 낸 값)의 key를 본다. `validateRunsOn`(`tools.ts`)은 `phone_screens`가 비지 않았는지와, `["phone"]`이면 지금 막는 것에 더해 `screen`·`components`·`plugin`이 없는지를 본다(옛 칸 선언은 3이 낸 값으로 같은 판정이 된다). 글은 새 칸 이름을 쓴다.
   - 근거: 계약 "검사 규칙", 이 task 본문 "`defineApp`과 봉인한 bundle의 다시 검사가 같은 오류를 잡아야 한다".
6. `packages/protocol/plugins/declaration.ts`에 `AssertTraySize`와 같은 꼴로 `z.input<typeof appContributionSchema>`와 선언의 `AppPluginContribution`을 묶어, 칸이 갈리면 tsc가 실패하게 한다(가능하면 두 방향. `JsonObject`와 `jsonObjectSchema`의 type 차이로 한 방향만 서면 zod 입력 → 선언 type 쪽을 둔다). `node tools/check-sdk-notes.ts`의 plugin 계약 hash가 그대로여야 한다(JSON Schema로 hash하므로 상수를 옮겨도 바뀌지 않는다). 근거: 계약 마지막 줄.
7. `packages/protocol/apps/declaration/mod.ts`와 `packages/sdk/declaration/mod.ts`가 2의 새 type을 내보낸다. `upgradeDeclaration`은 내보내지 않는다(SDK API가 아니고 마지막 task가 지운다). `packages/core/apps/packages/vendor.ts`의 `DECLARATION.files` 목록에 `upgrade.ts`, `surfaces.ts`, `plugin.ts`를 더한다. 근거: 이 task 본문 "새 file을 더하면 `vendor.ts`의 목록에도 더한다". `@lophn/declaration`의 판(6.3.0)은 올리지 않는다(README "계획 중간에는 main에 올리지 않는다").
8. `apps/tools`: `packages/protocol/apps/declaration/read.ts`의 `appDeclarationOutputSchema`에 `screen`, `phone_screens`, `components`, `plugin`을 optional로 더한다. `plugin.contributes`는 `z.array(jsonObjectSchema)`처럼 느슨하게 받는다(옛 선언에서 낸 기여는 옛 key라 기여 schema를 못 지날 수 있고, 다시 읽는 것은 `plugins/list`다). `packages/core/apps/declaration/reads.ts`의 `createDeclarationReads`가 선언 값 그대로 넷을 싣는다(칸이 없으면 싣지 않는다). `screens`·`keys`는 그대로 둔다. 근거: 계약 "`apps/tools`의 답".
9. `packages/core/apps/declaration/describe.ts`의 `descriptionGaps`가 새 칸의 빈 설명을 센다: `phone_screens.<key>.label`, `components.<name>.description`과 `components.<name>.props.<필드>`(`inputGaps`. agent가 부품 속성을 채우는 글이라서다), `plugin.contributes.<id>.title`. `screens` 줄은 그대로 둔다. 근거: 이 task 본문 "설명 빈칸 검사가 새 칸을 본다".
10. 폰: `packages/core/apps/phone/screens.ts`의 `readPreview`와 `readPhoneScreens`가 `declaration.screens.filter(isPhoneScreen)` 대신 `declaration.phone_screens ?? []`를 읽고(`screen: key`, `label`, `params`는 그대로 싣는다) `isPhoneScreen`과 `ScreenDeclaration` import를 지운다. `packages/core/apps/phone/changed.ts`의 `countPhoneScreenApps`는 `(declaration.phone_screens?.length ?? 0) > 0`이다. `screens_test.ts`·`changed_test.ts`가 ledger에 넣는 선언을 새 칸으로 바꾼다(그 test는 검사기를 거치지 않은 JSON을 넣는다). 근거: 계약 "폰". 계획 전에 만든 dev data root의 release는 ledger 사본에 새 칸이 없어 폰 화면이 안 보인다(README "다시 release해서 본다").
11. release 준비: `packages/core/apps/releases/prepare/from-source.ts`의 `phoneScreenProblem`을 둘로 가른다. 평가한 선언(`evaluated.stdout`, 검사 전 값)에 `screens`가 비지 않았거나 `keys`가 있으면 지금 검사 그대로다(fixture 앱 `tests/support/app/{phone,local}`과 sample이 옛 칸이고 마지막 task가 옮긴다). 새 칸 선언이면 양쪽 대조를 한다: `screen`과 `components[]`의 폴더마다 `readBuiltScreens`의 `screens/<dir>/main.js`가, `phone_screens[]`의 key마다 `screens/<key>/phone.json`이 있어야 하고, build가 지은 폴더(`main.js`나 `phone.json`이 있는 `screens/<dir>/`) 가운데 선언에 없는 것이 있으면 실패다. 글은 지금처럼 앱 agent가 읽고 고칠 한 줄이다(`src/screens/<dir>/main.tsx`·`phone.tsx`를 가리킨다). `PHONE_BUILD_PACKAGE` 검사는 그대로다. 근거: 이 task 본문 "build 대조". 이 대조의 test는 subprocess를 띄우는 `from-source_test.ts`뿐이라 새 case를 더하지 않는다(AGENTS.md).
12. 위험 test 둘을 `packages/protocol/apps/declaration/validate_test.ts`에 더한다(아래 "끝남"). 기존 test는 옛 칸으로 쓴 그대로 통과해야 한다(늘리기라 옛 선언의 판정이 바뀌지 않는다). 예외: 옛 `["phone"]` 앱에 `keys`가 있으면 이제 `plugin`이 생겨 거절된다. 그런 선언이 test나 fixture에 있으면 보고한다.
13. `project-docs/flows/tests/libs-tooling.yaml`의 `validate_test.ts` 줄 `note`에 새 칸 검사와 옛 칸 옮기기를 한 문장 더한다. 입구(route, SDK value export)는 바뀌지 않는다(`AppPluginContribution` 등은 type이다).

## 끝남

- `npm run check`가 통과한다. `node tools/check-sdk-notes.ts`가 plugin 계약 hash 그대로 통과한다(`packages/protocol/plugins/contract.lock.json`을 고치지 않는다).
- 위험 test: "옛 칸(`screens`, `keys`)으로 쓴 선언은 옮기는 규칙대로 `screen`·`phone_screens`·`components`·`plugin`을 내고, 그 출력을 봉인한 선언처럼 다시 검사해도 같은 값이다". 한 번 준비한 표로 본다: tab·panel·card 화면 하나(template 꼴), sidebar만, sidebar와 tray를 같이 가진 화면(같은 id 기여 둘), `params`와 `tray`가 있는 화면, phone 화면과 widget, `context`가 있는 `keys`, 화면이 없는 앱. 근거: 띄울 때마다 봉인한 선언을 다시 검사하므로(`desired.ts`) 출력이 다시 검사에서 바뀌거나 떨어지면 사람의 앱이 뜨지 않는다. 마지막 task의 ledger step이 이 표의 기대값을 옮겨 쓴다.
- 위험 test: "새 칸 선언은 겹치는 화면 폴더, `screen` 없는 `app_screen` 기여, `screen.params`를 못 지나는 `args`, 없는 `app_command`, 겹치는 기여 id, `[\"phone\"]` 앱의 `screen`, 옛 칸과 다르게 같이 온 새 칸을 `invalid_input`으로 거절한다". 표 하나로 본다. 근거: `write-test`의 "program이 하는 결정적 판정". `defineApp`이 받은 것을 core가 다시 검사하는 길이라 둘이 갈리면 준비가 늦게 떨어진다.
- 남지 않음: `grep -rn "screens.filter(isPhoneScreen)\|isPhoneScreen" packages/core/apps/phone`이 0줄이다. 옛 칸(`screens`, `keys`, `ScreenDeclaration`)은 이 task에서 지우지 않는다.
- `git diff --stat -- packages/protocol/plugins/contract.lock.json`이 비었다.

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: 없음이 기대값이다(`vendor.ts`와 `protocol/apps/declaration/mod.ts`는 이 task 소유다). 있으면 lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다): `packages/core/apps/phone/screens.ts` 안의 `isPhoneScreen`, `ScreenDeclaration` import 등
- 정한 것: 문서에 답이 없어 worker가 정한 것. 이 brief가 정한 것(폴더 꼴 `^[a-z0-9][a-z0-9_-]{0,63}$`, `plugin.contributes`의 옮기는 순서, `screens` 입력 생략 허용, `from-source.ts`의 옛 칸 갈래)을 바꿨으면 그것도
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: 계획 전에 만든 dev release는 ledger 사본에 새 칸이 없어 폰 화면이 빠진다(다시 release하면 보인다)
