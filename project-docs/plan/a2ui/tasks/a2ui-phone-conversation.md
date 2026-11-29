# a2ui-phone-conversation

폰 대화(lophn agent session과 coding agent session)에 surface 줄과 action을 단다: agent 답의 `surfaces`를 폰 `SurfaceView`로 그리고, 옛 판은 접고, 단추의 action을 `ui_action`을 실은 사람 메시지로 보내고, 답한 판을 잠근다. desktop과 같은 `surfaceStates`·`actionLine`을 쓴다. `packages/mobile`은 `npm run check` 밖이라 끝남에 `cd packages/mobile && npm ci && npm run typecheck && npm test`가 든다.

- 단위: a2ui-phone (wave 3)
- 선행: a2ui-phone-kit, a2ui-core
- 소유(이 task만 고친다):
  - `packages/mobile/src/screens/session/`
- 읽을 것:
  - 계약: `project-docs/plan/a2ui/tasks/a2ui-contract.md`의 "ACP", "사람 메시지와 model", "renderer 계약"
  - 재료: `project-docs/products/roadmap/a2ui.md`의 정한 것 6(앱 component는 폰에서 안내 글)
  - architecture: `remote.md`(폰 대화 화면은 폰 kit으로 그리고 대화 해석 source만 desktop과 같이 쓴다), `acp.md`("화면"), `agent-chat.md`(지키는 것 16·17·21)
  - boundary·module: `boundary-catalog.yaml`의 `mobile`, `acp`, `module-catalog.yaml`의 `packages/mobile`
  - 본보기: `packages/mobile/src/screens/session/thread.tsx`의 `Body`(`app_card` 갈래), `packages/mobile/src/screens/session/conversation.tsx`의 `source.send`
  - `packages/mobile/README.md`(dev build, emulator, 개발 core와 pairing)
- 계약:
  - 쓰는 것: 폰 `SurfaceView`(`packages/mobile/src/surface/`), `BodyPart`의 `ui_surface`·`SendInput.ui_action`(`packages/shell/renderer/conversation/agent-tab-source.ts`), `surfaceStates`, `actionLine`, `KIT_CATALOG`
  - 내놓는 것: 없음(화면 끝)

## 정한 것

- surface 줄의 `locked`는 다섯 경우의 합이다: session이 읽기 전용(`readOnly`: 보관, headless coding agent), 컴퓨터에 닿지 않음(`useUnreachable`), 마지막 판이 아님, 답한 판(`surfaceStates`의 `answered`), 그 surface의 action을 보내는 중. 앞의 둘은 대기 card가 이미 잠그는 조건이고(`conversation.tsx`의 `Pending`), 보내는 중을 잠그지 않으면 두 번 누른 단추가 core의 `conflict`로 떨어진다.
- surface 상태와 보내기는 `ThreadActions`가 아니라 따로 둔 context로 준다: `ThreadActions`가 바뀌면 그것을 읽는 모든 줄이 다시 그려지는데, 대화는 줄마다 memo라 긴 대화가 글이 흐를 때 다시 그려지지 않게 짜여 있다(`thread.tsx` 머리 주석). 이 context의 기본값은 잠긴 것(보내기 없음)이라 subagent sheet(`ChildSheet`)와 되감은 범위(`Hidden`) 안의 surface는 잠긴다.
- `openUrl`은 폰의 browser로 연다(`Linking.openURL`, `http`·`https`만): 폰에는 browser 탭이 없고, 폰 markdown의 link도 같은 길이다(`Markdown`의 `onOpenLink` 기본).
- action 메시지가 `not_sent`·`changed_elsewhere`로 돌아와도 그 한 줄을 입력칸에 되돌리지 않고 첨부도 되돌리지 않는다: 사람이 쓴 말이 아니고, 입력칸의 초안을 덮는다. surface는 잠김이 풀려 다시 누를 수 있다.
- 옛 판은 접힌 한 줄이고 누르면 잠긴 채 편다: desktop의 "접힌 기록"과 같은 뜻이고 폰의 되감은 범위(`Hidden`)와 같은 꼴이다.
- 화면 안 data model(입력칸의 값)은 줄이 화면 밖으로 나가 list가 그 줄을 내리면 남지 않는다: `SurfaceView`가 data model을 쥐는 계약이고, desktop도 화면 밖 줄의 안 상태를 남기지 않는다(`agent-chat.md` 지키는 것 35). 보고의 "알려진 미완 동작"에 적는다.

## 할 일

1. 계약이 낸 것을 확인한다. `BodyPart`의 `ui_surface`(`agent-tab-source.ts`)가 실은 `AcpSurface`, `SendInput.ui_action`의 모양, `surfaceStates`의 결과를 화면이 읽는 자리. 지금 화면이 받는 것은 `ThreadView`(`layoutOf`의 결과, `thread-layout.ts`)이고 ACP 항목(`AcpState.items`)은 `useAgentTabData` 밖으로 나오지 않는다. 계약 task가 `surfaceStates(state.items)`의 결과를 `ThreadView`에 실었으면 그것을 쓴다. 싣지 않았으면 `thread-layout.ts`를 고치지 말고 보고의 "계약 바꾸기 요청"에 적고 lead에게 묻는다(폰이 같은 규칙을 `ThreadEntry`에서 다시 세면 desktop·core와 갈린다). 근거: 계약 "ACP"(`surfaceStates`는 desktop과 폰이 같은 함수), `agent-chat.md` 지키는 것 21(화면은 ACP만 본다).
2. `packages/mobile/src/screens/session/thread.tsx`: `SurfaceContext`(createContext, 기본값은 잠긴 것)를 더한다. 값은 surface 상태(1의 결과), `sendAction(a)`, 앞의 정한 것의 `readOnly`·닿지 않음을 합친 잠금, 보내는 중인 surface id, `imageUrl(sha256)`, `locale`, `timeZone`이다. 근거: 위 정한 것(따로 둔 context), 계약 "renderer 계약"의 props.
3. `thread.tsx`의 `Body`에 `case "ui_surface"`를 `app_card` 갈래 옆에 더하고 `SurfaceRow`를 그린다. 그 part의 `revision`이 `surfaceStates`의 `latest.revision`이면 폰 `SurfaceView`(`packages/mobile/src/surface/`)를 `catalog={KIT_CATALOG}`, 위 정한 것의 `locked`, context의 `locale`·`timeZone`·`imageUrl`, `onAction={sendAction}`, `onOpenUrl`(위 정한 것)로 펴고, `renderApp`은 넘기지 않는다(앱 component 자리는 `SurfaceView`가 안내 한 줄로 그린다. roadmap 정한 것 6). 마지막 판이 아니면 "이전 판" 한 줄(`Line`)이고 누르면 그 판을 잠긴 `SurfaceView`로 편다. 근거: 기술 결정 2(마지막 판만 그리고 옛 판은 접힌 기록), 4(답한 판의 단추를 잠근다), 계약 "앱 component 자리".
4. `thread.tsx`의 `Hidden`: 되감은 범위의 줄을 잠근 `SurfaceContext`(기본값)로 감싸 그린다. `ChildSheet`(`sheets.tsx`)는 context를 주지 않아 기본값으로 잠긴다. 근거: 위 정한 것, `rowsOf`의 `nested`("read only").
5. `packages/mobile/src/screens/session/conversation.tsx`의 보내기:
   - `deliver(message, uiAction?)`가 `uiAction`을 `source.send`의 `ui_action`으로 싣는다. 보내는 중인 말(`outgoing` state)과 같이 `uiAction`을 쥐어, [Resend](`ThreadActions.resend`)가 같은 id·key·`ui_action`으로 다시 보낸다(core가 한 번만 받는다, `delivery-state.ts` 머리 주석).
   - `sendAction({surface, revision, component, action, context, label})`: `startSend({id: newId("msg"), key: "session-messages-send-<id>", content: textBlocks(label), delivery: "next_turn", queued: active !== null})`를 `deliver`에 `{surface, revision, component, action, context}`와 함께 넘긴다. 입력칸 초안과 첨부는 건드리지 않는다. lophn agent session과 coding agent session(chat 보기)이 같은 `source.send`를 쓴다(`useSource`가 고른 source가 `ui_action`을 core로 옮긴다. 계약 task).
   - `deliver`의 `not_sent`·`changed_elsewhere` 갈래는 `uiAction`이 있으면 `setDraft`·`restore`를 하지 않는다(위 정한 것). 실패 글과 [Resend]는 있는 `OutgoingMessage`가 보인다.
   - 보내는 중인 surface id는 `outgoing`이 `sending`·`accepted`이고 `uiAction`이 있을 때의 `surface`다. 대화에 그 사람 메시지가 들어오면 `answered`가 잠금을 잇는다.
   - 근거: 계약 "사람 메시지와 model"(글은 `actionLine` 한 줄, `ui_action`은 따로), 기술 결정 4(action은 사람 메시지), 본보기 `source.send`.
6. `conversation.tsx`의 `imageUrl`: `thread.tsx`의 `useImage`처럼 `source.imageUrl(session, sha256)`을 읽어 둔 `Map`으로 동기 `imageUrl(sha256): string | null`을 만든다. 처음엔 null을 돌려주고 읽기를 시작하며, 읽히면 state가 바뀌어 다시 그린다. message 이미지 blob만 읽는다(`imageUrl`의 인자는 `SurfaceView`가 `lophn-image:`에서 꺼낸 hash뿐이다). 근거: 기술 결정 6, 계약 "renderer 계약"의 `imageUrl`.
7. `conversation.tsx`: `MessageList`를 `SurfaceContext`로 감싼다(`ThreadContext` 안). `locale`은 `LOPHN_LOCALE`(`@lophn/i18n`, 폰 앱 화면과 같다), `timeZone`은 `Intl.DateTimeFormat().resolvedOptions().timeZone`이다. 잠금의 닿지 않음은 이미 읽는 `useUnreachable()`이다. 근거: 계약 "renderer 계약"(locale·시간대는 인자).
8. 사람 쪽 action 메시지는 고치지 않는다: 글이 `actionLine` 한 줄이라 `UserMessage`·`OutgoingMessage`·`QueuedMessage`가 있는 대로 그 한 줄을 bubble로 보인다. 근거: 계약 정한 것(보이는 글은 화면이 만든 한 줄이다).
9. 문구: "이전 판" 줄과 그 펼치기·접기 글은 `packages/design/i18n/catalog/mobile-session.ts`에 `mobile.session.*` key로 더한다. desktop에 같은 문장이 이미 있으면(a2ui-web-conversation이 먼저 merge되었으면) 그 key를 쓴다. 근거: `ui-kit.md` 폰 UI kit(문구는 i18n key, desktop 문장은 그 key).

## 끝남

- `npm run check`가 통과한다.
- `cd packages/mobile && npm ci && npm run typecheck && npm test`가 통과한다.
- 위험 test: 없음. 화면이다. 옛 판·답한 판에 온 action을 거절하는 판정(`conflict`)과 아무것도 쓰지 않는 것은 core가 하고 a2ui-core의 test가 본다. 폰의 잠금은 그 판정을 화면에 비추기만 한다.
- (화면) 개발 core와 pairing한 dev build에서(`packages/mobile/README.md`) surface를 올린 session을 열면 마지막 판이 펴지고 옛 판이 접히며, 단추를 누르면 한 줄 사람 메시지가 가고 그 판이 잠긴다. 띄우지 못했으면 보고에 "보지 못한 것"으로 적는다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴대로 쓴다.

- 바꾼 file
- 통과한 check(`npm run check`, 폰 앱의 `npm ci`·`typecheck`·`test`)
- 등록할 것: i18n catalog `packages/design/i18n/catalog/mobile-session.ts`의 새 key(key만 더하고 lead가 merge 때 두 쪽을 남긴다)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다(할 일 1의 `surfaceStates`를 읽는 자리)
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것(적어도 화면 밖으로 나간 surface의 입력값). 없으면 "없음"
