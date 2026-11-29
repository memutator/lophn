# a2ui-web-conversation

desktop 대화(lophn agent 탭과 harness GUI 탭)에 surface 줄을 단다: agent 답의 `surfaces`를 `SurfaceView`로 그리고, 같은 surface의 옛 판은 접힌 기록으로 두고 마지막 판만 펴며, 단추의 action을 `ui_action`을 실은 사람 메시지로 보내고, 답한 판의 단추를 잠근다. 사람 메시지 쪽은 `actionLine` 한 줄로 보인다.

- 단위: a2ui-web (wave 3)
- 선행: a2ui-web-renderer, a2ui-core
- 소유(이 task만 고친다):
  - `packages/shell/renderer/conversation/message-list/`
  - `packages/shell/renderer/conversation/{thread-layout.ts,agent-tab-fake-source.ts,agent-view.tsx,delivery-state.ts}`
  - `packages/shell/renderer/workspace/agent/agent-tab.tsx`, `packages/shell/renderer/terminal/terminal-gui.tsx`(`openBrowser` 한 줄씩)
  - gallery: `tools/wireframes/pages/screens/{agent.tsx,agent-pages.tsx,agent-tab/scenes.tsx}`
  - `packages/shell/renderer/conversation/queued/queued-messages.tsx`(action 메시지의 고치기 단추)
- 읽을 것:
  - 계약: `project-docs/plan/a2ui/tasks/a2ui-contract.md`의 "ACP"(`surfaces`, `ui_action`, `surfaceStates`), "사람 메시지와 model"(`actionLine`), "renderer 계약"
  - 재료: `project-docs/products/roadmap/a2ui.md`의 정한 것 4·6(좁은 칸과 넓은 칸), 기술 결정 2·4·6
  - architecture: `agent-chat.md`("화면이 그리는 것", 지키는 것 16·17·21·35: 바깥 자원, ACP만 본다, 가상화), `acp.md`("화면")
  - boundary·module: `boundary-catalog.yaml`의 `shell`, `acp`, `module-catalog.yaml`의 `packages/shell/renderer`
  - 본보기: `packages/shell/renderer/conversation/message-list/message-body.tsx`의 `app_card` 갈래, `packages/shell/renderer/conversation/agent-tab-core-source-images.ts`(message 이미지 blob URL), gallery `tools/wireframes/pages/screens/conversation.tsx`(가짜 source로 그리는 대화)
- 계약:
  - 쓰는 것: `SurfaceView`(`packages/shell/renderer/surface/`), `BodyPart`의 `ui_surface`와 `SendInput.ui_action`(`agent-tab-source.ts`, 계약 task가 고정), `surfaceStates`, `actionLine`, `KIT_CATALOG`
  - 내놓는 것: 대화 줄 종류 하나(surface 줄). 계획 `plugin`의 대화 화면 재조립이 이 줄을 "조각 종류로 고르는 slot"의 key 하나로 옮긴다(roadmap "맞닿는 곳" 3). `openUrl`은 browser 탭을 연다.

## 정한 것

- 잠금과 마지막 판은 화면이 ACP 항목에서 `surfaceStates`로 셈한다: core 검사(`conflict`)와 같은 규칙을 snapshot과 갱신 어느 쪽에서 왔든 같게 본다.
- 그 셈은 계약 task가 `layoutOf`에서 `surfaceStates(state.items, state.queued)`로 채운 `ThreadView.surfaces`에서 읽는다. 화면이 ACP 항목을 따로 훑지 않는다(planner가 정함).
- 단추의 action은 composer와 같은 보내기 길(`agent-view.tsx`의 `dispatch`·`deliver`)로 보낸다: 보내는 중·못 보냄·접수 확인 안 됨, `seen`, 다시 보내기를 새로 짓지 않고 같이 쓴다(`agent-chat.md` "보낸 말 하나의 전달 상태").
- 누른 판은 그 보낸 말이 보내는 중이거나 접수된 동안에도 잠근다(대화에 그 사람 메시지가 오기 전에 두 번 누르지 않게). 못 보냈으면 풀린다.
- 옛 판은 한 줄 접힌 기록이고 누르면 그 자리에 잠긴 판을 편다: roadmap 기술 결정 2("옛 판은 접힌 기록")와 계약의 "판마다 혼자 그려진다".
- `ThreadView.surfaces`에 없는 surface(자식 대화 같은 다른 session의 판)는 그 판을 잠근 채 그린다: 답할 session을 이 화면이 모른다.
- 그림은 판의 `lophn-image:<sha>`를 대화의 `imageUrl`(async)로 미리 풀어 `SurfaceView`에 sync 함수로 넘긴다: renderer 계약의 `imageUrl`은 sync이고 대화의 그림 읽기는 core를 부른다.
- `locale`은 `LOPHN_LOCALE`(`packages/design/i18n/format.ts`), `timeZone`은 host가 한 번 읽은 `Intl.DateTimeFormat().resolvedOptions().timeZone`이다: 화면의 다른 글과 같은 언어, 사람의 시간대다.
- 가상화로 화면 밖에 나갔다 온 surface 줄의 입력 값은 처음 값으로 돌아간다: `agent-chat.md` 지키는 것 35(나간 줄의 안 상태는 남지 않는다)와 같고, 남기려면 renderer 계약에 data model을 밖에서 쥐는 칸이 필요하다(보고 "알려진 미완 동작").

## 할 일

1. `packages/shell/renderer/conversation/message-list/surface-row.tsx`(새 file)에 surface 줄을 짓는다. 근거: 계약 "renderer 계약", "ACP"(`surfaceStates`), roadmap 기술 결정 2·4.
   - `SurfaceRowsProvider`와 `useSurfaceRows()`: context 값은 `{surfaces(`ThreadView.surfaces`), act(action), imageUrl(id) → Promise, openUrl(url), now, readOnly, pending: ReadonlySet<"<surface>:<revision>">}`다(`now`는 `AgentView`가 받는 clock 그대로이고 renderer props의 `now: () => number`로 넘긴다). host가 값을 `useMemo`로 쥐어 글 조각마다 바뀌지 않게 한다(`harness-gui` skill "Context 값을 render마다 새로 만들면…"). provider가 없으면(gallery의 본문 조각, 폰 밖) 모든 판을 잠근다.
   - `SurfaceRow({part})`: `part`는 계약의 `{kind: "ui_surface"; surface: AcpSurface}`다. `surfaces.get(part.surface.surface_id)`의 `latest.revision`이 `part.surface.revision`보다 크면 접힌 한 줄("Earlier version", 판 번호)과 펴기 단추, 펴면 잠긴 `SurfaceView`다. 마지막 판이면 `SurfaceView`를 `catalog={KIT_CATALOG}`, `locked = readOnly || answered.has(part.surface.revision) || pending.has(…) || 칸에 없음`으로 그린다. `renderApp`은 넘기지 않는다(첫 판은 kit만, README 정한 것).
   - `onAction`은 `act`를 부르고, `onOpenUrl`은 `openUrl`을 부른다(`http`·`https`는 core가 이미 걸렀다).
   - 그림(core 검사가 그 session에서 읽히는 hash만 받는다. harness session의 그림은 renderer의 한 줄로 남는다): 판의 `messages`에서 `lophn-image:` 글을 모아 `imageUrl`로 풀고 `Map` state로 쥔 뒤 `(sha) => map.get(sha) ?? null`을 넘긴다(정한 것).
2. `message-list/message-body.tsx`: 계약 task가 둔 `case "ui_surface": case "harness_widget": return null;`에서 `ui_surface`만 떼어 `<SurfaceRow key={index} part={part} />`를 돌려준다. `harness_widget`은 `null` 그대로 둔다(a2ui-harness-widget이 채운다). agent 답, 받은 메시지 어디서 와도 본문 순서 그대로 글 사이에 선다(`app_card` 갈래와 같은 자리). 근거: `agent-chat.md` "화면이 그리는 것", 본보기 `app_card` 갈래.
3. `thread-layout.ts`: 계약 task의 `layoutOf`는 `surfaceStates(state.items, state.queued)`를 부를 때마다 새 값을 낸다. `LayoutCache`에 마지막 `(items, queued)` 배열 짝과 그 값을 기억해, 둘이 그대로면(글 조각만 자랄 때) 같은 `ThreadView.surfaces`를 준다. 항목 객체별 cache는 그대로다. `reduceAcp`는 바뀌지 않은 항목을 그대로 둔다. 근거: `agent-chat.md` 지키는 것 37(글 조각마다 대화 전체를 다시 그리지 않는다).
4. 보내기: 근거 `acp.md` 입력 `send`, 계약 "사람 메시지와 model".
   - `packages/shell/renderer/conversation/delivery-state.ts`의 `Outgoing`에 `ui_action?`(계약의 `SendInput.ui_action` 모양)를 더하고 `startSend`·`resend`가 그대로 옮기게 한다.
   - `packages/shell/renderer/conversation/agent-view.tsx`: `dispatch(content, target, delivery, uiAction?)`로 넓히고 `deliver`가 `source.send`에 `ui_action`을 싣는다. `actSurface(action)`은 `readOnly`·`composerLocked`면 하지 않고, `content = textBlocks(action.label)`(`label`이 이미 `actionLine` 한 줄이다), `ui_action = {surface, revision, component, action, context}`, `delivery = "next_turn"`으로 `dispatch`한다. 입력칸의 글과 첨부는 건드리지 않는다. thread 영역을 `SurfaceRowsProvider`로 감싸고 `pending`은 `draft.outgoing`의 `ui_action` 가운데 보내는 중·접수된 것이다. harness GUI 탭도 같은 `AgentView`이므로 같은 길로 간다(`agent-tab-gui-source.ts`의 `send`가 `ui_action`을 싣는 것은 계약 task가 잇는다).
   - `AgentViewHost`에 `openBrowser?: (url: string) => void`를 더하고, `packages/shell/renderer/workspace/agent/agent-tab.tsx`와 `packages/shell/renderer/terminal/terminal-gui.tsx`가 그 탭의 `TabHost`로 `openBrowserTab(host, url)`(`workspace/kinds/browser.tsx`)을 넘긴다. 없는 host(gallery)에서는 아무것도 하지 않는다. 근거: 계약 "내놓는 것"(`openUrl`은 browser 탭을 연다), roadmap 기술 결정 6.
5. 사람 메시지 쪽은 고칠 것이 없다: 글이 `actionLine` 한 줄이라 지금 `UserBody`(plain)가 그린다. 확인만 한다.
   - 줄에 선 action 메시지: `queued/queued-messages.tsx`는 `QueuedView.uiAction`이 있는 줄의 글 고치기(`onEdit`로 가는 단추와 눌러 고치기)를 그리지 않는다. 빼기·옮기기·[Send now]는 그대로다. 근거: 계약 "shell"(`QueuedView.uiAction`, 계획 결정: action 메시지는 줄에서 고치지 못한다). core도 그 메시지의 고치기를 거절한다면 화면은 그 결과를 그대로 보인다.
6. `agent-tab-fake-source.ts`에 장면 `surface`를 더한다(`AGENT_TAB_SCENES`): 답한 surface 하나(사람 메시지에 `ui_action`), 판 1→2로 고친 surface 하나(판 1은 접힘, 판 2는 열림, Table·ChoicePicker·Button), `send`에 `ui_action`이 오면 그 사람 메시지 항목을 `ui_action`째 대화에 더해 잠김이 보이게 한다. gallery에 page `agent-surface`(그 장면)와 `agent-surface-answered`(`useDrive`로 단추를 누른 뒤)를 `tools/wireframes/pages/screens/{agent.tsx,agent-pages.tsx}`와 `agent-tab/scenes.tsx`에 더한다. 근거: `ui-design` skill(상태는 fake source 설정과 drive로 건다), 본보기 `tools/wireframes/pages/screens/conversation.tsx`.
7. 문구는 i18n key다(`packages/design/i18n/catalog/conversation.ts`의 `conversation.label.surface-earlier`·`conversation.button.surface-expand` 꼴). key만 더한다.
8. `project-docs/flows/`(`flows` skill): 새 entry는 없다(`acp/send`를 그대로 쓴다). `areas/sessions.yaml`의 `acp-send`에 "화면의 surface 단추는 `actionLine` 글과 `ui_action`을 실은 send를 보낸다. 마지막 판이 아니거나 답한 판은 화면이 잠근다" step과 `code`에 `message-list/surface-row.tsx`를, `areas/harness.yaml`의 `harness-gui-input` `code`에 같은 file을 더한다. `openUrl`이 browser 탭을 여는 것은 browser 탭 여는 길을 가진 area(`areas/projects.yaml`, `browser-page-open` 옆)에 `ui:surface-open-url` flow 하나로 쓴다(탭 layout이 남는 화면 조작). outcome의 `observe`에 `screen:agent-surface`를 단다.

## 끝남

- `npm run check`가 통과한다.
- `node packages/shell/renderer/build.ts`가 선다.
- 위험 test: 없음. 답한 판·옛 판의 action을 막는 것은 core의 `conflict`(a2ui-core의 test)이고 판 셈은 `surfaceStates`(a2ui-contract의 test)다. 화면의 잠금은 화면이다(write-test "쓰지 않는 test").
- (화면) `npm run wireframes`가 되고, gallery의 `agent-surface`·`agent-surface-answered`가 `SurfaceRow`와 `SurfaceView`로 그려진다(옛 판 접힘, 답한 판 잠김, 누른 뒤 사람 메시지 한 줄). headless Chrome으로 찍어 본다. renderer의 `surface-*` page도 그대로 선다.
- 남지 않음: `grep -n '"ui_surface"' -A1 packages/shell/renderer/conversation/message-list/message-body.tsx`에 `return null`이 없다.

## 보고

- 바꾼 file
- 통과한 check와 찍은 gallery 그림 path
- 등록할 것: i18n catalog `packages/design/i18n/catalog/conversation.ts`의 새 key(key만 더하고 lead가 merge 때 두 쪽을 남긴다), `project-docs/flows/`(위 할 일 8)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"(가상화로 입력 값이 사라지는 것은 여기 적는다)
