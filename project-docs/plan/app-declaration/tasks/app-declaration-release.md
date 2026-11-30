# app-declaration-release

옛 화면 모델(`screens`, `places`, `keys`)을 선언에서 지우고 `@lophn/declaration`의 큰 판을 올린다(줄이기). 저장된 release의 선언은 ledger step으로 옮기고, SDK 판과 지침(guide, template, skill, `migrate-sdk` 메모)과 test fixture를 새 모양으로 고친다. 이슈 `extension-tool-category-left`와 `keybindings-ext-id-space-left`를 같이 닫는다.

- 단위: app-declaration (wave 4)
- 선행: app-declaration-places, app-declaration-components. 옛 칸을 읽는 곳이 모두 새 칸으로 옮겨진 뒤에 지운다.
- 소유(이 task만 고친다):
  - `packages/protocol/apps/declaration/`
  - `packages/sdk/`
  - `packages/core/apps/declaration/`
  - `packages/core/apps/packages/{template,vendor.ts}`
  - `packages/core/apps/releases/{schema,schema_test,public-tools_test}.ts`
  - `packages/core/main/daemon/wiring/{agent-memory,keybindings-ext-step}.ts`
  - `packages/core/storage/migration/schema-steps.lock.json`
  - `packages/core/agent-workspaces/skills/{design-app,migrate-sdk}/`
  - `packages/protocol/approvals/denial.ts`
  - `packages/protocol/lophn-agent/{agent-values,agent-definitions}.ts`
  - `packages/protocol/shell/keybindings.ts`
  - `packages/shell/ipc/shortcuts_test.ts`
  - `packages/shell/renderer/desktop/settings/keyboard/`
  - `packages/shell/renderer/app-frame/app-views.tsx`
  - `packages/core/folder/apps/apps_test.ts`
  - `packages/core/lophn-agent/tools/app-remote_test.ts`
  - `packages/core/main/daemon/wiring/{apps-delete_test,remote_test}.ts`
  - `packages/core/remote/{call_test,host_test}.ts`
  - `tests/support/app/`
  - `tests/e2e/app-release_test.ts`
- 읽을 것:
  - 계획: `project-docs/plan/app-declaration/README.md`("정한 것", "뼈대를 쓰며 정한 것"의 "옮기는 규칙")
  - skill: `.claude/skills/sdk-note/SKILL.md`, `packages/core/agent-workspaces/skills/migrate-sdk/SKILL.md`
  - architecture: `project-docs/architecture/package.md`(SDK 판, 지원 하한), `project-docs/architecture/activation.md`(봉인한 bundle을 띄울 때의 검사), `project-docs/architecture/app-call.md`(옛 `sizes` → `places` 선례), `project-docs/architecture/keybindings.md`
  - 이슈: `project-docs/issues/extension-tool-category-left.yaml`, `project-docs/issues/keybindings-ext-id-space-left.yaml`의 `decided`
  - 선례: ledger step `apps.releases.declaration-places`(`packages/core/apps/releases/schema.ts`, trigger `releases_immutable`을 지우고 다시 만든다), change-log `project-docs/products/change-log/0.19/app-places-taskbar-sidebar-tray.yaml`
- 계약:
  - 쓰는 것: 앞 task 넷이 내놓은 새 칸과 그 읽는 곳 전부. 옮기는 규칙(README).
  - 내놓는 것(계획이 끝난 모양):
    - 선언: `screens`, `keys`, `ScreenDeclaration`, `AppKeyDeclaration`, `Place`, `upgradeDeclaration`이 없다. 옛 칸이 든 선언은 `invalid_input`이고 글이 `migrate-sdk` 메모를 가리킨다. 새 칸만 쓴 선언의 출력에 `screens: []`가 없다. `TraySize`는 tray 기여의 `size`로 남는다.
    - `apps/tools`의 답: `{app, slug, release, declaration_hash, name, description, tools, public_skills?, operations, screen?, phone_screens?, components?, plugin?, events?, subscriptions?, widgets?, runs_on?, facts, evidence}`(`screens`, `keys`가 없다).
    - ledger step `apps.releases.declaration-one-screen`: `releases.declaration`에 `$.screens`가 있는 행을 옮기는 규칙대로 고친다. `declaration_hash`는 그대로다(준비 때 낸 값이다). 마지막 wiring(`agentMemoryWiring`)의 `schemaStepsAfterTeams` 끝과 `schema-steps.lock.json` 끝에 더한다.
    - 봉인한 bundle은 고치지 않는다: 6.x 선언으로 봉인한 release는 띄울 때의 다시 검사(`desired.ts`)에서 `unavailable`이고, 다른 컴퓨터가 낸 6.x release는 받지 않는다. 사람의 앱은 그 앱의 agent가 메모대로 다시 release할 때까지 멈춘다.
    - SDK 판: `@lophn/declaration` 7.0.0(지원 하한 7.0.0). 이 계획이 바이트를 바꾼 `@lophn/app-ui`(`Place`, `useSurfaceAction`), `@lophn/app-ui-native`(선언 pin), `@lophn/agent`(ACP `cards`, `extension_tool`), `@lophn/cap-notify`(`setValue`, `clearValue`)도 `sdk-note` skill대로 판과 하한을 정하고 메모를 쓴다. pin(`packages/sdk/*/package.json`, template, `tests/support/app/*`)을 같이 고친다.
    - data step `shell.keybindings-no-ext`(이 task의 wiring file, lead가 `WIRINGS`에 등록한다): settings.json `shell.keybindings`의 `ext.harness-gui.rewind`를 `agent.rewind`로 옮기고 나머지 `ext.*` key를 지운다.

선언 검사기와 type에서 옛 칸과 옛 칸에서 새 칸을 내던 길을 지우고 `apps/tools`의 답과 renderer의 앱 목록 type(`app-views.tsx`)에서 `screens`·`keys`를 뺀다. 같은 규칙의 ledger step을 SQL로 쓴다(검사기의 `upgradeDeclaration`과 같은 결과를 내야 하므로 둘이 같이 있는 동안 대조한 뒤 함수를 지운다). `@lophn/declaration`을 7.0.0으로 올리고 이 계획에서 바뀐 다른 SDK의 판, pin, `migrate-sdk` 메모(옛 앱을 옮기는 법: 화면 여럿을 화면 하나와 인자로, `card` 화면을 부품으로 — 이름을 옛 화면 key로 두면 지난 대화의 카드가 새 부품으로 보인다, `sidebar`·`tray`·`keys`를 plugin 칸으로 — 기여 id를 옛 key로 두면 사람이 고른 것이 이어진다, `phone` 화면을 `phone_screens`로)와 Instruction diff를 쓴다. 앱 template(`lophn.ts.tmpl`, `package.json.tmpl`, `AGENTS.md.tmpl`)과 SDK guide, 내장 skill `design-app`을 새 모양으로 고치고, test fixture(`tests/support/app/`)와 남은 test 안 선언, e2e `app-release_test`를 새 모양으로 바꾼다. 두 이슈의 `ext.*` 갈래와 `extension_tool`을 지운다.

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
