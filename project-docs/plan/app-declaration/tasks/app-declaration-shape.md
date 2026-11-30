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

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
