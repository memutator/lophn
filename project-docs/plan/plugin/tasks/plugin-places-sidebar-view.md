# plugin-places-sidebar-view

왼쪽 sidebar 머리에 보기를 고르는 dropdown을 두고, 내장 보기(지금 묶음)와 기계가 가진 plugin의 `sidebar_view`가 같이 뜨게 한다. plugin은 workspace와 session을 묶는 기준, 거르는 조건, 순서만 돌려주고 줄(상태 점, 알림 표시, 줄 menu)은 lophn이 그대로 그린다. plugin을 설치해도 지금 보기는 그대로이고, 고른 보기가 사라지거나 넘어지면 내장으로 돌아간다.

- 단위: plugin-places (wave 3)
- 선행: plugin-registry
- 소유(이 task만 고친다):
  - `packages/shell/renderer/shell/left-sidebar.tsx`
  - `packages/shell/renderer/shell/left-sidebar.module.css`
  - `packages/shell/renderer/shell/left-sidebar-model.ts`
  - `packages/shell/renderer/shell/left-sidebar-workspaces.ts`
  - `packages/shell/renderer/shell/sidebar-views.ts`
  - `tools/wireframes/pages/screens/shell/sidebar-view-scene.tsx`
  - `tools/wireframes/pages/screens/shell.tsx`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `sidebar_view` 기여, slot `shell.sidebar_view`(list, 더하는 자리), 함수 입력 `{workspaces: [...]}`과 결과 `{sections: [...]}`의 schema(입력에 없는 ref는 `contract`/`result_invalid`)
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 3 "왼쪽 sidebar의 보기"(목록을 통째로 그리는 보기는 나중), 정한 것 23과 `project-docs/plan/plugin/README.md` "정한 것"(고른 보기는 다시 띄워도 남고 모든 창이 같이 쓴다), "실제 쓰임 조사"의 "내장 화면 바꾸기" 줄, 정한 것 23·25
  - architecture: `project-docs/architecture/workspace-layout.md`("workspace 종류", "창 틀(shell)"은 열지 않는다), `attention.md`(알림 표시)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`
  - 본보기(코드): `packages/shell/renderer/shell/left-sidebar-workspaces.ts`(`sidebarWorkspaces`), `shell/left-sidebar-model.ts`(`groupDeskSessions`, `sessionKey`), `shell/left-sidebar.tsx`(`LeftSidebar`의 section 머리 `sectionHead`), `shell/shell-frame.tsx`(`useSidebarOpen`: localStorage에 두는 창 UI 값)
- 계약:
  - 쓰는 것: `packages/shell/renderer/plugins/`의 `SlotRegistry`, `pluginExport`, `reportFailure`(`plugin-registry`).
  - 내놓는 것: 내장 보기 등록 이름 `builtin:workspaces`. `LeftSidebar`의 `SessionRow`와 줄 menu는 이 task 뒤에 `plugin-places-session-row`가 고친다(같은 file이다).

## 정한 것

- 고른 보기는 `localStorage`의 따로 된 key(`lophn.shell.sidebar-view`)에 두고 `shell/sidebar-views.ts`가 읽고 쓴다. 다시 띄워도 남고 모든 창이 같이 쓴다(planner, sidebar의 열림·폭과 같다: `shell/shell-frame.tsx`의 `useSidebarOpen`·`WIDTH_KEY`). layout file의 꼴과 `shell-frame.tsx`는 바꾸지 않는다. 창 UI 값이라 사용자 data가 아니고 migration이 없다.
- 결과의 `{workspace: ref}` 항목은 그 workspace 묶음을 지금 모양 그대로(머리 줄, current 줄, Recent) 그리고, `{session: key}` 항목은 그 session 줄 하나를 팀 자식 없이 그린다: plugin이 고른 거르기와 순서를 지키면서 줄의 모양(상태 점, 알림 표시, 이름 바꾸기, Stop, 끌기)은 lophn의 것이다(roadmap 모양 3). 같은 session이 두 번 서는 것은 plugin의 선택이라 막지 않는다.
- section의 `title`이 null이면 머리 줄 없이 항목만 선다.
- dropdown은 보기가 둘 이상일 때만 선다. 하나면 지금 "Workspaces" 머리 그대로다: plugin 보기가 없는 사람에게 화면이 바뀌지 않는다.
- 고른 보기가 보기 목록에서 사라지면 저장한 값을 내장으로 되돌린다. 넘어지면(던짐, 결과가 schema나 입력 밖) 그 결과만 내장으로 그리고 고른 것은 둔다(planner): plugin을 나중에 다시 설치해도 보기가 저절로 바뀌지 않고, plugin을 고쳐 다시 실으면(`replacePlugin`이 등록을 한 번에 갈아 끼운다) 같은 보기로 돌아온다.
- "사라짐"은 registry가 내는 "loader가 켜진 plugin을 다 실었다" 상태가 선 뒤에만 센다: 창이 막 떠 plugin이 아직 실리지 않은 동안 되돌리면 다시 띄울 때마다 고른 것을 잃는다. 그동안은 내장을 그리고 값을 쓰지 않는다.
- dropdown의 글은 등록의 `title`이다(계약의 `SlotRegistration.title`). 내장의 title은 "Workspaces"이고 `render`는 null, plugin의 `render`는 보기 함수다.
- 함수가 던지면 `plugin`/`render_threw`, 결과가 schema나 입력 밖이면 `contract`/`result_invalid`이고 place는 `shell.sidebar_view`다: 그리는 동안 부르는 함수라 render의 갈래를 쓴다.
- gallery page는 Drafts가 아니라 Screens에 바로 둔다: 바꾸는 곳이 이미 Screens가 그리는 `LeftSidebar` 안이라 Drafts에 그리면 그 component를 베껴야 한다(`ui-design`: gallery는 그림을 따로 그리지 않는다).

## 할 일

1. 기댈 것을 연다. `packages/protocol/plugins/`의 `sidebar_view` 기여(`id, title, view`), `slots.ts`의 함수 입력 schema(`{workspaces: [{ref, kind, title, machine, sessions: [{key, kind, ref, title, state, agent, harness, at}]}]}`, `state`의 값과 Recent 줄의 표시)와 결과 schema(`{sections: [{title, items}]}`), `SlotRegistration.title`. 보기 함수는 동기이고 순수하다(계약). `packages/shell/renderer/plugins/`의 `useSlot`, converter 목록 file, "loader가 켜진 plugin을 다 실었다" 상태, 내장 등록을 싣는 `builtins` 목록 file, `pluginExport`, `reportFailure`. 계약이 말한 것이 없으면 고치지 말고 멈춰 보고의 "계약 바꾸기 요청"에 적는다. 근거: `plugin-contract`의 "slot과 등록" `shell.sidebar_view` 줄과 `sidebar_view` 결과 규칙.
2. gallery를 먼저 그린다. `shell/left-sidebar.tsx`의 `sectionHead`에서 "Workspaces" 글 자리를 보기 고르기로 바꾼다: 보기가 둘 이상이면 지금 보기 이름과 펼침 아이콘을 단 단추가 design `Menu`를 열고 항목마다 보기 이름, 고른 것에 `shellIcons.current`를 단다. + 단추(`addItems`)는 오른쪽 끝 그대로다. plugin 보기가 고른 것이면 `workspaceList` 안을 결과의 section으로 그린다(6단계). 모양은 `left-sidebar.module.css`(보기 단추, section 머리 줄은 `deskHead`와 같은 꼴). gallery는 새 file `tools/wireframes/pages/screens/shell/sidebar-view-scene.tsx`에 가짜 registry(내장과 가짜 plugin 보기 "By state" 하나: session을 Waiting·Working·Done section으로 묶고 workspace 줄은 뺀다)와 `mock/team-tree.ts`의 data로 그리고, `tools/wireframes/pages/screens/shell.tsx`에 page 둘을 더한다: `shell-left-sidebar-view-menu`(dropdown을 `useDrive`로 연 상태), `shell-left-sidebar-view-plugin`(plugin 보기를 고른 상태). page는 그리기 전에 `lophn.shell.sidebar-view`를 지워 저장한 값이 page 사이로 새지 않게 한다. 가짜 registry는 7단계에서 창의 registry가 든 등록으로 바뀐다. 근거: `ui-design` skill, `brief-template.md`의 화면 task 규칙, roadmap 모양 3 "sidebar 머리에 보기를 고르는 dropdown".
3. 입력에 실을 값을 줄에 더한다. `shell/left-sidebar-model.ts`의 `SidebarSession`에 `agentId?: string`(lophn agent id), `harness?: string`(coding agent harness)을 더하고 `shell/left-sidebar-workspaces.ts`의 `sidebarWorkspaces`가 lophn session 줄(`entry.agent`)과 터미널 줄(`terminal.harness`)에 채운다. 줄의 모양은 바꾸지 않는다. 근거: 계약의 함수 입력 칸 `agent`, `harness`.
4. 보기의 순수 규칙. 새 file `shell/sidebar-views.ts`:
   - `BUILTIN_SIDEBAR_VIEW`(slot `shell.sidebar_view`, owner builtin, contribution `builtin:workspaces`, priority 0)
   - `BUILTIN_SIDEBAR_VIEW`의 `title`은 "Workspaces"(`left-sidebar.heading.workspaces`)
   - converter `sidebarViewRegistrations(entry: PluginEntry)`: `sidebar_view` 기여마다 등록 하나(owner `{kind: "plugin", plugin, sha256}`, `title`, priority 100, render `pluginExport(plugin, view)`). `plugin-registry` 폴더의 converter 목록 file에 `sidebar_view` 종류로 거는 한 줄은 lead에게 넘길 줄이다. 켜진 plugin을 고르고 갈아 끼우는 것은 loader가 한다. 이 task는 `plugins/list`를 읽지 않는다
   - `viewInputOf(workspaces: readonly SidebarWorkspace[])`: 이 창의 모든 workspace 줄(다른 기계 포함)과 그 current 줄(`withChildren`으로 펼친 것, group 묶음 안 포함)과 Recent 줄. `key`는 `sessionKey`다. `state`와 Recent 줄의 표시는 계약이 정한 값으로 옮긴다
   - `viewSectionsOf(result, input, workspaces) → Result<ViewSection[]>`: 결과를 계약 schema로 검사하고 모든 ref·key가 입력에 있는지 본다. 틀리면 `invalid_input`. 맞으면 항목을 `{kind: "workspace", workspace}` | `{kind: "session", workspace, item}`으로 푼다(그 type은 `left-sidebar-model.ts`에 둔다)
   근거: 계약 "`sidebar_view` 함수의 결과: 입력에 없는 ref·key가 있으면 `contract`/`result_invalid`이고 내장 보기로 돌아간다", roadmap 모양 4 "경계의 값을 두 방향 다 검사한다"(입력도 registry가 schema로 본다).
5. 고른 보기를 저장한다. `shell/sidebar-views.ts`의 `useSidebarView(): [string, (id: string) => void]`: key `lophn.shell.sidebar-view`, 값은 고른 보기 id(`builtin:workspaces` 또는 `plugin.<plugin>.<id>`), 없거나 읽지 못하면 `builtin:workspaces`. 꼴은 `shell/shell-frame.tsx`의 `useSidebarOpen`과 같다(처음 그릴 때 읽고 바꿀 때 쓴다, `globalThis.localStorage`가 없으면 메모리에만). 근거: 이 brief의 "정한 것" 첫 줄.
6. `LeftSidebar`가 보기를 그린다. `shell/left-sidebar.tsx`: `useSlot("shell.sidebar_view")`로 보기 목록(내장이 맨 앞), `useSidebarView()`로 고른 것. registry의 "다 실었다" 상태가 선 뒤 고른 것이 목록에 없으면 저장한 값을 내장으로 되돌린다. plugin 보기면 `workspaces`가 바뀔 때마다(`useMemo`) `view(viewInputOf(workspaces))`를 동기로 부르고(던지면 `reportFailure`), `viewSectionsOf`가 실패하면 `reportFailure`(`contract`/`result_invalid`)하고 내장으로 그린다. section마다 머리 줄(title이 있을 때)과 항목: workspace는 `renderWorkspace`, session은 `renderItem`에 팀 자식을 그리지 않는 인자를 더해 그린다. 내장 보기는 지금 code(`mine`, `machineGroups`)다. registry provider가 없는 곳(gallery의 옛 page, `PageLeftSidebar`)에서는 내장만 서고 dropdown이 없다. 근거: roadmap 모양 3 "plugin은 묶는 기준, 거르는 조건, 순서를 주고 줄은 lophn이 그린다", "plugin을 설치해도 지금 보기는 그대로이고, 고른 보기가 사라지면 내장으로 돌아간다", 정한 것 23·25, `architecture/attention.md`(줄의 점과 알림 표시는 그대로).
7. 내장 등록을 싣는다. `BUILTIN_SIDEBAR_VIEW`를 `plugin-registry`의 `builtins` 목록 file에 한 줄로 싣는다(그 task의 file이라 넘길 줄이다).
8. flows를 고친다. `project-docs/flows/areas/shell-workspace.yaml`의 `sidebar-session-open` 옆에 새 flow `sidebar-view-choose`(title "왼쪽 sidebar의 보기를 고른다", actor person, entries `[ui:sidebar-view-choose]`, boundary `[shell]`, code `shell/left-sidebar.tsx`·`shell/sidebar-views.ts`, steps: 보기 목록은 내장과 켜진 plugin의 `sidebar_view`, 고른 것은 `localStorage`에 남아 모든 창이 같이 쓴다, plugin 보기는 workspace·session 값을 넘겨 받은 section으로 lophn이 줄을 그린다, uses `[route:plugins/report]`, outcomes `chosen`(`screen:shell-left-sidebar-view-plugin`, `screen:shell-left-sidebar-view-menu`), `fallback`(던지거나 결과가 틀려 내장으로 그림, `disk:<data>/logs/plugins/<id>.failures.jsonl`), `view-gone`(plugin을 다 실은 뒤 고른 보기가 목록에 없어 저장한 값이 내장으로 돌아감), crosses_process false, docs `[architecture/workspace-layout.md]`)를 쓴다. 근거: `flows` skill "사람이 화면에서 하는 새 동작".
9. `node packages/shell/renderer/build.ts`, `npm run wireframes`, `npm run check`를 돌린다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: 없음(사용자 data, 권한·secret 경계, 두 번 고친 bug에 닿지 않는다. 결과 검사는 화면의 내장 돌아가기이고 schema는 계약이 본다).
- 남지 않음: 해당 없음(더하기만 한다).
- (화면) `npm run wireframes`가 되고, gallery의 `shell-left-sidebar-view-menu`·`shell-left-sidebar-view-plugin`이 renderer의 `LeftSidebar`로 그려진다. 옛 `shell-left-sidebar*` page는 모양이 그대로다. `node packages/shell/renderer/build.ts`가 선다.

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: i18n catalog `packages/design/i18n/catalog/left-sidebar.ts`의 새 key(`left-sidebar.button.choose-view`. 내장 보기 이름은 `left-sidebar.heading.workspaces`를 쓴다. type 검사가 key를 보므로 이 task가 더하고 lead가 merge 때 두 쪽을 남긴다), `architecture/workspace-layout.md` "창 틀(shell)"의 왼쪽 sidebar 줄에 보기 dropdown
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: `plugin-registry`의 `builtins` 목록 file에 내장 보기를 싣는 한 줄, converter 목록 file에 `sidebar_view` converter를 거는 한 줄(lead)
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
