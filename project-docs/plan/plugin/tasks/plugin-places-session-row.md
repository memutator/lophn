# plugin-places-session-row

왼쪽 sidebar의 session 줄에 plugin 배지(값)와 오른쪽 클릭 menu 항목(`where: session_row`인 command)을 단다. 배지는 plugin이 낸 surface를 lophn이 줄 끝에 작게 그리고 값이 없으면 아무것도 그리지 않으며 줄의 모양은 그대로다. 값만 내는 자리의 공용 부분(값 읽기, 자리마다 좁힌 catalog로 그리기, action 보내기)을 여기서 만들어 대화 화면의 값 자리가 같이 쓴다. 배지를 그리는 renderer는 계획 `a2ui`의 `a2ui-web-renderer`가 main에 올라간 뒤에 연다.

- 단위: plugin-places (wave 3)
- 선행: plugin-places-sidebar-view, plugin-places-panels. `plugin-places-sidebar-view`와 `shell/left-sidebar.tsx`를 같이 고치고, menu 항목은 `plugin-places-panels`의 `contributionsAt("session_row")`를 쓴다.
- 소유(이 task만 고친다):
  - `packages/shell/renderer/shell/left-sidebar.tsx`
  - `packages/shell/renderer/shell/left-sidebar.module.css`
  - `packages/shell/renderer/workspace/sidebar/workspace-left-sidebar.tsx`
  - `packages/shell/renderer/plugins/value-place.tsx`
  - `tools/wireframes/pages/screens/shell/session-row-scene.tsx`
  - `tools/wireframes/pages/screens/shell.tsx`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `value` 기여(`place: session_badge`), `values.ts`(`PluginValue`, target `{session}`, 자리마다 허락하는 부품, 16 KiB), slot `shell.session_badge`(list, 값), route `plugins/values`·`plugins/action`, StateChanged `plugin_values`, `command` 기여의 `where`
  - 계획: `project-docs/plan/a2ui/README.md`("renderer와 catalog는 대화 화면에 묶지 않는다", catalog는 허락하는 부품을 인자로 받는다)
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 3 "session 줄 배지", "session 줄의 menu 항목"(눌린 session이 command의 인자로 간다), "실제 쓰임 조사"의 배지 줄, 정한 것 26, "다른 roadmap과 맞닿는 곳" 2
  - architecture: `project-docs/architecture/attention.md`(줄의 상태 점과 알림 표시는 그대로)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`
  - 본보기(코드): `packages/shell/renderer/shell/left-sidebar.tsx`(`SessionRow`, `onMenu`, `rowMenu`·`menu` 상태), `workspace/sidebar/workspace-left-sidebar.tsx`(`workspaceMenu`, `onWorkspaceMenu`), tray 값을 그리는 `packages/shell/renderer/shell/tray/`
- 계약:
  - 쓰는 것: `a2ui-web-renderer`가 낸 surface renderer와 kit catalog, `packages/shell/renderer/plugins/`의 `SlotRegistry`·`reportFailure`(`plugin-registry`), `WindowCommands.contributionsAt`·`execute`(`plugin-places-panels`), core route `plugins/values`·`plugins/action`(`plugin-body`).
  - 내놓는 것: `packages/shell/renderer/plugins/value-place.tsx`의 `usePluginValues(place, target)`와 `<ValuePlace place target />`(자리의 부품 목록으로 좁힌 catalog로 그리고, 안 맞는 surface는 그리지 않고 `contract`/`value_invalid`로 올린다). `plugin-conversation-frame`이 쓴다.

## 정한 것

- 값의 target `{session}`은 줄의 `ref`와 맞춘다(kind `session`, `terminal`, `member`). draft와 workflow 줄에는 배지가 없다: menu의 command가 받는 `SessionRef.ref`와 같은 값이라 plugin이 menu에서 받은 session에 그대로 값을 낼 수 있다.
- 배지 값은 이 컴퓨터의 core(`plugins/values {place: "session_badge"}`)에서 sidebar가 한 번 읽어 줄마다 나눈다. 다른 기계의 줄도 같은 값을 본다: 기계가 가진 plugin은 그 기계의 것이고(roadmap 정한 것 10), 줄마다 읽으면 줄 수만큼 read가 생긴다.
- `<ValuePlace>`는 선택 prop `values`를 받는다: 부른 쪽이 이미 읽은 값을 넘기면 스스로 읽지 않는다(sidebar). 없으면 `usePluginValues`로 읽는다(대화 화면). `usePluginValues`의 `target`을 빼면 그 자리의 값 전부다.
- 값은 그 자리 slot에 등록이 선 기여의 것만 그리고 slot의 list 순서로 선다: 꺼진 plugin의 값이 남아도 서지 않고, 순서 규칙을 따로 두지 않는다.
- `value_invalid`는 같은 값(owner, contribution, target, at)마다 한 번만 올린다: 줄이 다시 그려질 때마다 실패 줄이 쌓이지 않는다.
- 배지 칸은 줄 끝의 고정 열(age, 상태 점, Stop) 바로 앞이고 최대 폭을 넘으면 자른다: 상태 점과 행동 단추는 오른쪽 끝 고정 열이다(`ui-design` 규칙).
- 오른쪽 클릭 menu는 current 줄과 Recent 줄 모두에 선다(꺼진 기계의 줄은 빼고): 내장 항목(Recent 줄의 Remove from Recent) 다음 구분선 아래 plugin command다. 항목이 없으면 menu를 열지 않고 기본 동작도 막지 않는다(지금과 같다).
- plugin command를 등록으로 바꾸는 것은 `plugin-places-panels`의 `command` converter(모든 `where`)다. 이 task는 session 줄에 보이는 command를 panels가 낸 `contributionsAt("session_row")`로 읽어 menu를 그리기만 한다. `value-place.tsx`에는 값 converter와 component만 둔다.
- command에 넘기는 `SessionRef`의 `machine`은 `item.machine ?? workspace.ref.machine ?? null`이다: 줄이 자기 기계를 들고 다니는 규칙(`left-sidebar-model.ts`의 `machine`)과 같다.
- gallery page는 Drafts가 아니라 Screens에 바로 둔다: 바꾸는 곳이 이미 Screens가 그리는 `LeftSidebar` 안이라 Drafts에 그리면 그 component를 베껴야 한다(`ui-design`: gallery는 그림을 따로 그리지 않는다).

## 할 일

1. 열기 전에 본다. 계획 `a2ui`의 `a2ui-web-renderer`가 main에 있는지(`packages/shell/renderer/surface/`의 `SurfaceView`, `packages/protocol/a2ui/`의 `KIT_CATALOG`·`narrowCatalog`·`checkSurface`·`normalizeSurface`) 본다. 없으면 시작하지 않고 보고한다. 값의 꼴은 따로 짓지 않고 그 renderer와 catalog를 쓴다. 같이 연다: `packages/protocol/plugins/`의 `values.ts`(`PluginValue`, 자리마다 허락하는 부품 목록, `session_badge`는 Text·Icon·StatusMark), `routes.ts`의 `plugins/values`·`plugins/action`, `slots.ts`의 `SessionRef`와 `shell.command` 받는 값, `plugin-places-panels`가 낸 `WindowCommands.contributionsAt("session_row")`와 실행 길. `packages/shell/renderer/plugins/`의 converter 목록 file과 `SlotRegistration.title`. 계약이 말한 것이 없으면 고치지 말고 멈춰 보고의 "계약 바꾸기 요청"에 적는다. 근거: 계획 README "정한 것"(값만 내는 자리는 a2ui의 renderer와 catalog), `project-docs/plan/a2ui/tasks/a2ui-contract.md`의 "renderer 계약"(`narrowCatalog`로 좁혀 넘긴다).
2. gallery를 먼저 그린다. `shell/left-sidebar.tsx`의 `LeftSidebarProps`에 `badgeOf?: (workspace, item) => ReactNode`, `sessionMenu?: (workspace, item) => readonly MenuItem[]`, `onSessionMenu?: (workspace, item, id) => void`를 더한다. `SessionRow`는 `badge`를 받아 정한 것의 자리에 그리고(`left-sidebar.module.css`의 배지 칸), `menu` 상태는 항목 목록을 들도록 바꿔 Recent의 Remove와 `sessionMenu`의 항목을 한 menu로 보인다(current 줄의 `renderItem`에도 `onMenu`를 단다). gallery는 새 file `tools/wireframes/pages/screens/shell/session-row-scene.tsx`에 가짜 값(한 줄에 Text "PR #12"와 StatusMark good, 한 줄에 Text "$0.42", 값 없는 줄 하나)을 `<ValuePlace values>`로, 가짜 menu 항목("Export as Markdown", "Open in Linear")을 `sessionMenu`로 넘겨 그리고, `tools/wireframes/pages/screens/shell.tsx`에 page 둘을 더한다(`plugin-places-sidebar-view`가 먼저 더한 page 옆): `shell-left-sidebar-session-badge`, `shell-left-sidebar-session-menu`(줄 하나를 `useDrive`로 오른쪽 클릭해 menu를 연 상태. Recent 줄이면 Remove from Recent가 위에 선다). 가짜 값과 항목은 5단계에서 `usePluginValues`와 `contributionsAt`로 바뀐다. 근거: `ui-design` skill(menu 항목에 아이콘), `brief-template.md`의 화면 task 규칙, roadmap 모양 3 "session 줄 배지", "session 줄의 menu 항목".
3. 값만 내는 자리의 공용 부분. `packages/shell/renderer/plugins/value-place.tsx`:
   - converter `valueRegistrations(entry: PluginEntry)`: `value` 기여마다 그 자리의 slot(`session_badge`는 `shell.session_badge`, 나머지 넷은 `conversation.<place>`)에 등록 하나(owner `{kind: "plugin", plugin, sha256}`, `title`, priority 100, render `{place}`). `plugin-registry` 폴더의 converter 목록 file에 `value` 종류로 거는 한 줄은 lead에게 넘길 줄이다. 켜진 plugin을 고르고 갈아 끼우는 것은 loader가 한다. 이 task는 `plugins/list`를 읽지 않는다. 앱이 가진 plugin의 값 등록은 `app-declaration`이 같은 slot에 올린다
   - `usePluginValues(place, target?)`: `useCoreRead`로 `plugins/values {place}`를 읽고(StateChanged `plugin_values`에 다시 읽는다, `shell/tray/use-tray-values.ts`와 같은 꼴) `target`이 있으면 그 target의 값만 준다
   - `<ValuePlace place target values? />`: 그 자리 slot의 등록 순서로 값마다 `checkSurface(value.surface, {catalogs: [narrowCatalog(KIT_CATALOG, <그 자리의 부품 목록>)]})`로 검사하고, 맞으면 `normalizeSurface`로 만든 surface를 `SurfaceView`(좁힌 catalog, `locked: false`, 창의 locale과 시간대, `imageUrl`은 null, `onAction`은 `plugins/action {owner, contribution, target, action: {name, context}}`, `onOpenUrl`은 대화 화면의 surface와 같은 browser 탭 열기)로 그린다. 안 맞으면 그리지 않고 `reportFailure`(`contract`/`value_invalid`, place는 그 slot 이름)를 한 번 올린다. 값이 없으면 아무것도 그리지 않는다(빈 칸도 두지 않는다)
   근거: 계약 "값만 내는 자리"(16 KiB, 자리마다 허락하는 부품, action의 길), `a2ui-web-renderer`의 `SurfaceView` props, roadmap 모양 7 "경계의 값을 두 방향 다 검사한다".
4. 배지와 menu를 잇는다. `workspace/sidebar/workspace-left-sidebar.tsx`: `const badges = usePluginValues("session_badge")`를 한 번 읽고 `badgeOf`는 kind `session`·`terminal`·`member` 줄에 `<ValuePlace place="session_badge" target={{session: item.ref}} values={badges} />`를 준다. `sessionMenu`는 `useWindowCommands()?.contributionsAt("session_row")`를 항목(`id`, `label: title`, 앞에 plugin 아이콘, `shortcut`은 `useKeyLabel`의 그 command key, 첫 항목에 `separatorBefore`)으로 바꾸고 command 목록이 바뀌면(`subscribe`) 다시 만든다. `onSessionMenu`는 `plugin-places-panels`가 낸 실행 길에 `{session: {kind: item.kind, ref: item.ref, machine}}`를 인자로 준다. 실행의 실패는 그 길이 남긴다. Recent의 Remove는 지금 `onRemoveRecent` 그대로다. 근거: roadmap 모양 3 "눌린 session이 command의 인자로 간다", 계약 `shell.command` 받는 값 `{session?: SessionRef}`, `architecture/keybindings.md` 목표(팔레트·menu·사용자 설정이 같은 command id를 쓴다), `architecture/attention.md`(줄의 상태 점과 알림 표시는 그대로).
5. 가짜를 실제 source로 바꾼 뒤 `shell-left-sidebar*` page들이 그대로 그려지는지 본다(배지와 menu가 없는 page는 모양이 그대로여야 한다).
6. flows를 고친다. `project-docs/flows/areas/shell-workspace.yaml`에 새 flow `sidebar-session-menu`(title "session 줄의 오른쪽 클릭 menu에서 command를 부른다", actor person, entries `[ui:sidebar-session-menu]`, boundary `[shell]`, code `shell/left-sidebar.tsx`·`workspace/sidebar/workspace-left-sidebar.tsx`, steps: 항목은 내장(Recent의 Remove)과 `where: session_row`인 command, 누르면 그 줄의 `{kind, ref, machine}`을 인자로 command를 부른다, 항목이 없으면 menu가 없다, outcomes `ran`(`screen:shell-left-sidebar-session-menu`), `no-menu`, crosses_process false)를 `sidebar-recent-hide` 옆에 쓰고, `sidebar-recent-hide`의 `when`을 "Recent 줄의 오른쪽 클릭 menu의 Remove from Recent"로 고친다. `plugins/values`를 가진 flow(`plugin-body`가 쓴다)의 outcome에 `screen:shell-left-sidebar-session-badge`를 더한다. 그 flow가 아직 없으면 보고에 적는다. 근거: `flows` skill "사람이 화면에서 하는 새 동작", "동작 순서·조건이 바뀜".
7. `node packages/shell/renderer/build.ts`, `npm run wireframes`, `npm run check`를 돌린다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: 없음(사용자 data, 권한·secret 경계, 두 번 고친 bug에 닿지 않는다. surface 검사와 URL 규칙은 `a2ui`의 검사기와 그 test가 본다).
- 남지 않음: 해당 없음(Recent의 Remove는 같은 menu의 내장 항목으로 남는다).
- (화면) `npm run wireframes`가 되고, gallery의 `shell-left-sidebar-session-badge`·`shell-left-sidebar-session-menu`가 renderer의 `LeftSidebar`와 `ValuePlace`로 그려진다. `node packages/shell/renderer/build.ts`가 선다.

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: i18n catalog `packages/design/i18n/catalog/left-sidebar.ts`(새 문구가 생기면. type 검사가 key를 보므로 이 task가 더하고 lead가 merge 때 두 쪽을 남긴다), plugin 항목 아이콘(`packages/shell/renderer/icons/`. `plugin-settings-list`가 더한 plugin 아이콘이 있으면 그것을 쓴다), `architecture/workspace-layout.md` "창 틀(shell)"의 왼쪽 sidebar 줄에 배지와 줄 menu
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: `plugin-registry`의 converter 목록 file에 `value` converter를 거는 한 줄(lead)
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다(`<ValuePlace>`의 선택 prop `values`와 `usePluginValues`의 선택 `target`은 이 task가 내놓는 것이라 요청이 아니다)
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
