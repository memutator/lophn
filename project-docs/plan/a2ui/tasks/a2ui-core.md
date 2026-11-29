# a2ui-core

core가 surface를 받고 지킨다: `ShowSurface`·`UpdateSurface` handler(검사, 접기, 판 번호, 저장), surface 판의 ledger 표, 사람 action(`ui_action`)을 받아 검사하고 model에 tag로 보이기, ACP snapshot·갱신에 `surfaces`·`ui_action` 싣기. tool·CLI·prompt 글은 a2ui-tools가 짓는다.

- 단위: a2ui (wave 2)
- 선행: a2ui-contract
- 소유(이 task만 고친다):
  - `packages/core/lophn-agent/surfaces/`(새 폴더: 판 표 schema step, store, `ShowSurface`·`UpdateSurface`·읽기 handler, port `appCatalogs`·`guiSurfaces`, test)
  - `packages/core/lophn-agent/session/{message-commands.ts,history.ts,fork.ts,message-body.ts,queued-edit.ts}`
  - `packages/core/router/{model.ts,ports.ts,router.ts}`, `packages/core/lophn-agent/run-loop/work.ts`(`ui_action`이 `via`처럼 지나는 길)
  - `packages/core/lophn-agent/run-loop/input-text.ts`, `packages/core/lophn-agent/prompt-assembly/input-tags.ts`
  - `packages/core/main/daemon/wiring/{acp-build.ts,acp-send.ts,ui-surfaces.ts,router.ts}`(`ui-surfaces.ts`는 새 file)
- 읽을 것:
  - 계약: `project-docs/plan/a2ui/tasks/a2ui-contract.md`의 "모양"(route, part, ACP, 검사)
  - 재료: `project-docs/products/roadmap/a2ui.md`의 기술 결정 2·3·4
  - architecture: `acp.md`(지키는 것 7·8·11·12, "core가 갱신을 만드는 법", 입력 표), `agent-chat.md`(지키는 것 15, 저장), `layers.md`(core 안 층), AGENTS.md "호환성"(ledger step과 lock)
  - boundary·module: `boundary-catalog.yaml`의 `lophn-agent`, `agent-sessions`, `acp`, `module-catalog.yaml`의 `packages/core/lophn-agent`
  - 본보기: `packages/core/apps/agent-tools/visual.ts`(`recordMessage`로 message를 올리는 길), `packages/core/lophn-agent/session/message-commands.ts`의 `via_app` 처리, `packages/core/lophn-agent/prompt-assembly/input-tags.ts`의 `shellInput`
- 계약:
  - 쓰는 것: `packages/protocol/a2ui/`의 `checkSurface`·`foldSurface`·`normalizeSurface`·`KIT_CATALOG`, `packages/protocol/lophn-agent/ui-surfaces.ts`의 route 둘, `message-content.ts`의 `ui_surface`·`ui_action`, `inputs.ts`의 `SendMessage.ui_action`, `acp/`의 `surfaces`·`ui_action`·`post_surface`, `INPUT_TAGS.ui_action`
  - 내놓는 것:
    - route `ShowSurface`·`UpdateSurface`의 handler. a2ui-tools의 tool·CLI가 부른다.
    - 판 표 `ui_surfaces(session, surface_id, revision, message, answered_by)`(새 ledger step. 앞 step은 고치지 않는다). update와 action 검사가 이 표만 읽는다.
    - port `appCatalogs(session) → Catalog[]`(지금은 빈 목록. 계획 `app-declaration`이 채운다)와 `guiSurfaces.post(session, surface)`(GUI 탭 session의 surface를 handle로 넘긴다. 지금은 `unavailable`. a2ui-harness-blocks가 `wiring/ui-surfaces.ts`에서 끼운다).
    - action 규칙: `ui_action`의 surface가 그 session에 없으면 `not_found`, 마지막 판이 아니거나 이미 답한 판이면 `conflict`이고 아무것도 쓰지 않는다. 받으면 사람 메시지에 `ui_action` part를 덧붙이고 그 판의 `answered_by`를 같은 transaction에서 채운다.
    - model 글: 그 사람 메시지는 글 한 줄 뒤에 `<lophn-ui-action surface revision action>{context}</lophn-ui-action>`. turn 입력과 history가 같은 함수로 만든다.
    - ACP: snapshot과 `message_recorded`의 agent 항목에 `surfaces`, 사람 항목과 `MessageReceived`에 `ui_action`. `AcpSend`의 `send.ui_action`은 `SendMessage.ui_action`으로, `post_surface`는 lophn session이면 `invalid_input`.

## 정한 것

- 판 번호와 "답했나"는 ledger 표 하나로 본다: update와 action 검사가 session의 message 본문을 훑지 않는다. 표가 새로 생길 뿐 옛 data의 모양은 바뀌지 않아 옮기는 migration이 없다.
- 판의 엇갈림(같은 판 번호 두 번)은 표의 key로 막는다: 두 update가 겹쳐도 하나만 들어간다.
- 표에 판의 정규 surface(`messages` 칸, `normalizeSurface` 결과의 JSON)를 같이 둔다: writer transaction은 blob bytes를 읽지 못해(`Tx`에 blob 읽기가 없다) update를 마지막 판에 접으려면 그 판이 SQL에 있어야 한다. 위 "내놓는 것"의 칸 목록에 없는 칸이라 보고의 "계약 바꾸기 요청"에 적는다.
- 누가 어느 session에 올리나: agent actor는 자기 session(`actor.id === session`)이면 ledger 길이고, 다른 session이면 그 GUI 탭의 팀원일 때만 GUI 길이다. user actor(사람 token, harness GUI 탭 안의 CLI)는 GUI 길만이고 ledger session이면 `forbidden`이다: 사람이 lophn agent의 대화에 agent 답을 꾸며 넣지 못하게 한다.
- GUI 길의 port는 `guiSurfaces: { latest(session, surface_id): AcpSurface | null | undefined; allowed(session, caller): boolean; post(session, surface): Promise<Result<void>> }`다(`undefined`는 그 session의 handle이 없다는 뜻). 접기와 검사를 core 한 곳(이 task의 함수)에서 해 ledger와 GUI가 같은 규칙을 쓰고, a2ui-harness-blocks는 handle 상태를 읽고 넘기기만 한다. 위 `guiSurfaces.post(session, surface)`에 두 함수를 더한 것이라 보고의 "계약 바꾸기 요청"에 적는다.
- `AcpSend`의 `post_surface`는 어느 session에서 오든 거절한다(lophn session은 `invalid_input`, coding session은 `checkCodingInputScope`에서 `forbidden`): port가 handle에 바로 넘기므로, 화면이 보낸 `post_surface`는 검사를 건너뛴 surface다.
- "답한 판"은 `answered_by`의 메시지가 남아 있고 rewind가 숨기지 않은 때만이다: 줄에서 뺀 action 메시지(`answered_by`는 FK `on delete set null`)와 rewind로 숨긴 action 메시지는 답이 아니어서 사람이 다시 답할 수 있다. 화면의 `surfaceStates`(숨긴 항목과 빠진 queued를 세지 않는다)와 같다.
- rewind가 어느 판이든 숨긴 surface는 그 뒤 `UpdateSurface`와 action을 `conflict`로 거절하고, 같은 `surface_id`의 `ShowSurface`도 `conflict`다(계획 결정. rewind 코드를 고치지 않고 검사 때 `hiddenRanges`로 본다). agent는 새 `surface_id`로 다시 보인다.
- `lophn-image:<sha256>` 그림은 그 session의 메시지가 참조하는 이미지(`imageReferenced`)일 때만 받는다: ledger 길에서 `checkSurface`의 `images` 인자로 넘겨 같은 `details.issues`로 돌려준다(계약 "검사"). 새 blob 참조 행을 만들지 않는다. GUI 길은 메시지 blob이 없어 인자를 넘기지 않고 화면이 그 그림을 한 줄로 그린다.
- GUI session에서 "마지막 판"은 core가 port `latest`(handle 상태)로 보고 `UpdateSurface`를 접는다. 그 session의 action을 받을지(마지막 판인가, 답했나)는 harness adapter가 자기 run 장부로 정한다(계약 "GUI(harness) session에서 누가 정하나"). core는 GUI session의 `send.ui_action`을 검사하지 않고 handle에 넘긴다(`acp.md` "ledger 밖의 ACP").

## 할 일

1. 판 표(근거: AGENTS.md "호환성", 위 정한 것). `packages/core/lophn-agent/surfaces/schema.ts`에 `UI_SURFACES_SCHEMA_STEP: SchemaStep`(id `lophn-agent.ui-surfaces.tables`):
   ```sql
   create table ui_surfaces (
     session text not null references sessions (id) on delete cascade,
     surface_id text not null,
     revision integer not null check (revision >= 1),
     message text not null unique references messages (id) on delete cascade,
     messages text not null check (json_valid(messages)),
     answered_by text references messages (id) on delete set null,
     primary key (session, surface_id, revision)
   ) strict;
   ```
   새 step id이고, 한 번 낸 뒤에는 이 SQL을 고치지 않는다(적용기가 id와 hash로 대조한다). step은 새 wiring(아래 6)의 `schemaStepsAfterTeams`에 두고, lead가 그 wiring을 `WIRINGS` 맨 뒤에 놓고 `schema-steps.lock.json` 끝에 `{id, sha256}`를 적는다(이 task는 lock file을 고치지 않는다). session 지우기는 `messages`·`sessions`의 cascade로 이 표의 행도 지운다.
2. `packages/core/lophn-agent/surfaces/store.ts`(SQL 함수, `Pick<Sql, "get" | "all" | "run">`만 받는다): `latestSurface(sql, session, surface_id)` → `{revision, message, messages, answered, invalid} | null`(`invalid`는 그 surface의 어느 판이든 메시지가 `hiddenRanges`·`inHiddenRange`(`../session/rewind/mod.ts`) 안에 있음, `answered`는 위 정한 것), `insertRevision`, `markAnswered(sql, session, surface_id, revision, message)`, `copySurfacesForFork(sql, from, to, messageMap)`.
3. `packages/core/lophn-agent/surfaces/content.ts`(순수): `surfaceContent(surface_id, revision, messages)` → `{schema_version: 1, parts: [{kind: "ui_surface", …}]}`, `actionContent(blocks, action)` → `contentOfBlocks(blocks)`의 parts 뒤에 `ui_action` part 하나, `redactSurface(redact, messages)`(문자열 값만 거치고 component `id`·`component`·자식 id·`@path`·`@call`·`@catalogId`와 그림 `url`·`posterUrl`은 건너뛴다. 근거: `acp.md` 지키는 것 7, `agent-chat.md` "저장 준비 단계에서 redaction"), `appCatalogs(session): Catalog[]`(지금은 `[]`, 계약 "앱 component 자리"), `foldRequest(route, input, base)` → `checkSurface`에 넘길 A2UI 메시지(`UpdateSurface`의 `components`는 `updateComponents`, `data`는 `updateDataModel`로 바꾼다).
4. `packages/core/lophn-agent/surfaces/commands.ts`: writer의 `CommandDefinition` 둘(`showSurface`·`updateSurface`, 계약 `packages/protocol/lophn-agent/ui-surfaces.ts`). 한 transaction 안에서:
   - actor 검사(위 정한 것). writer에 오는 것은 ledger 길뿐이다(GUI 길은 6의 wrapper가 writer 앞에서 끝낸다). agent가 아니거나 `actor.id !== session`이면 `forbidden`.
   - session이 없으면 `not_found`. 그 session의 도는 turn(`turns.state = 'running'`)이 없으면 `conflict`(답은 turn 안의 agent 메시지다, `recordAgent`와 같다).
   - `ShowSurface`: 같은 `surface_id`의 행이 있으면 `conflict`. `UpdateSurface`: 행이 없으면 `not_found`, `invalid`면 `conflict`. base는 마지막 판의 `messages` 칸.
   - `checkSurface(messages, {catalogs: [KIT_CATALOG, ...appCatalogs(session)], base, images: (hash) => imageReferenced(tx.sql, session, hash)})`(`../session/message-images.ts`). 실패는 `checkSurface`의 `invalid_input` 그대로다.
   - `normalizeSurface` → `surfaceContent` → `bodyBlob`·`registerBody`(지금 `message-commands.ts` 안의 private 함수다. export해 같이 쓴다)로 agent 메시지를 `recordAgent`와 같은 열로 넣는다(`from_kind 'agent'`, `turn`은 도는 turn). 준비 증거가 없어 `registerBlobRef`가 실패하면(6의 준비와 base가 엇갈렸다) `conflict`로 바꾼다. `insertRevision`. 답 `{surface_id, revision, message}`.
5. `packages/core/lophn-agent/surfaces/register.ts`: writer·reader Worker가 싣는 팀 등록(`createCoreRegistration() → {commands: [...]}`, `packages/core/host-queue/register.ts`의 꼴). `team-modules.ts`에 올리는 것은 lead다.
6. `packages/core/main/daemon/wiring/ui-surfaces.ts`(새 wiring `uiSurfacesWiring`):
   - `schemaStepsAfterTeams: [UI_SURFACES_SCHEMA_STEP]`.
   - port `guiSurfaces`를 정한 것의 모양으로 `ctx.provide`하고 기본값은 `latest → undefined`, `allowed → false`, `post → unavailable`이다(a2ui-harness-blocks가 같은 file에서 handle로 바꾼다).
   - writer wrapper(`lophn-agent-session.ts`의 `withMessageBody`와 같은 자리): `ShowSurface`·`UpdateSurface` envelope만 잡는다. 읽기 전용 ledger snapshot(`ledgerSnapshot`, `packages/core/lophn-agent/session/rewind/files.ts`)으로 session이 ledger에 있는지 본다.
     - ledger 길: `latestSurface`로 base를 읽고 4와 같은 함수로 접고 검사한 뒤, 입력의 글 값을 `redactSurface`(지금의 product redactor, 알려진 secret을 다 모르면 `unavailable`)로 바꾸고 그 결과의 `surfaceContent` bytes를 `prepareBytes`(`message-body.ts`, `MESSAGE_CONTENT_PURPOSE`)로 준비한다. envelope 입력을 redaction한 값으로 바꿔 안쪽 writer에 넘긴다(같은 schema라 writer가 같은 bytes를 다시 만든다). 성공하면 Bus(`ctx.bus`)에 `MessageRecorded {turn, message, model_call: null}`을 낸다(`harness.ts`가 내는 꼴): 화면이 turn 끝을 기다리지 않고 surface를 받는다.
     - GUI 길(ledger에 없는 session, `images` 인자 없이 검사한다): `guiSurfaces.latest`가 `undefined`면 `not_found`("this conversation is not open in a coding agent chat tab"). `allowed(session, caller)`가 false면 `forbidden`. 같은 접기·검사·redaction 뒤 `post(session, {surface_id, revision, messages})`. 답의 `message`는 null.
7. 사람 action(근거: 계약 "사람 메시지와 model", 위 "action 규칙"):
   - `message-commands.ts` `sendWith`: `input.ui_action`이 있으면 `writeHuman` 앞에서 같은 tx로 `latestSurface`를 읽는다. 없으면 `not_found`, `invalid`·마지막 판 아님·이미 답함(답한 메시지가 이 `input.id`면 replay로 본다)이면 `conflict`이고 아무것도 쓰지 않는다. 받으면 `writeHuman`이 본문을 `actionContent(content, ui_action)`로 만들고(`bodyBlob`이 같은 값을 쓰게 `HumanMessage`에 칸을 더한다) `markAnswered`, `router.route`에 `ui_action`을 싣는다.
   - `session/message-body.ts`: `SendMessage`의 bytes를 `actionContent(redacted blocks, redacted ui_action)`로 만들고(`context`는 `redactValue`), 크기는 `MESSAGE_TEXT_CONTENT_MAX_BYTES`, envelope의 `ui_action`도 redaction한 값으로 바꾼다.
   - router(`via`가 지나는 길 그대로): `packages/core/router/model.ts`의 route 입력과 `packages/core/router/ports.ts`의 `RoutedInput`에 `ui_action?`, `packages/core/router/router.ts`의 `inputOf`가 옮기고, `packages/core/lophn-agent/run-loop/work.ts`의 `MessageReceived` payload에 싣고, `packages/core/main/daemon/wiring/router.ts`의 켤 때 되돌리기가 본문의 `ui_action` part에서 다시 채운다.
   - `session/queued-edit.ts`: `ui_surfaces.answered_by`가 그 메시지인 사람 메시지는 `shell`처럼 `conflict`로 고치기를 막는다(계획 결정). 빼기는 막지 않는다(FK가 `answered_by`를 비운다).
8. model 글(근거: 계약 `INPUT_TAGS.ui_action`, `agent-definition.md` prompt에 들어오는 글):
   - `prompt-assembly/input-tags.ts`: `uiActionInput({surface, revision, action, context})` = `renderTag("ui_action", {surface, revision, action}, canonicalize(context))`(본문 escape는 `renderTag`가 한다).
   - `run-loop/input-text.ts`: `inputParts`의 `message` 갈래가 `input.ui_action`이 있으면 글 줄 뒤에 `\n` + `uiActionInput(...)`을 붙인다(steer면 steer tag 안). `receivedParts`가 `ui_action` 인자를 받아 넘긴다. `wiring/harness.ts`의 `headOf`는 `...head`로 이미 받는다.
   - `session/history.ts`: 사람 메시지 본문의 `ui_action` part를 꺼내 `receivedParts`에 넘긴다. turn 입력과 history가 같은 bytes를 낸다.
9. `session/fork.ts`: 복사한 메시지의 원본→복사 id 표로 `copySurfacesForFork`를 부른다. 복사하지 않은(숨긴) 판은 옮기지 않고, `answered_by`는 그 메시지가 복사됐을 때만 옮긴다.
10. ACP(근거: `acp.md` "core가 갱신을 만드는 법", 지키는 것 7·8):
    - `wiring/acp-build.ts`: `MessageBody`에 `surfaces`와 `uiAction`. `readMessageBody`가 `ui_surface` part를 `redactSurface(env.redact, …)`를 거쳐 `surfaces`로, `ui_action` part를 `{surface, revision, component, action}`로 모은다(context는 ACP에 싣지 않는다). snapshot의 message 항목, `message_recorded` body, queued 항목에 싣는다. `MessageReceived` 갈래는 payload의 `ui_action`을 그대로 둔다.
    - `wiring/acp-send.ts`: `send`가 `ui_action`을 `SendMessage`에 싣는다. `post_surface`는 lophn session이면 `invalid_input`이고 `checkCodingInputScope`가 coding session의 `post_surface`를 `forbidden`으로 막는다(정한 것).
11. test(근거: `write-test`, 위험 하나에 test 하나): `packages/core/lophn-agent/surfaces/surfaces_test.ts` 하나에 SQLite ledger 준비를 file당 한 번 두고 아래 "끝남"의 위험 test를 표로 돈다. 바깥 결과(오류 code, `messages`·`ui_surfaces` 행, 저장된 본문 bytes)로 판정한다. `project-docs/flows/tests/lophn-agent.yaml`에 그 file과 `covers`를 더한다.
12. flows(근거: `flows` skill. 입구 등록은 lead라 줄은 보고 "등록할 것"에 적는다):
    - `project-docs/flows/areas/sessions.yaml`에 flow `ui-surface-show`(entries `route:ui_surfaces/show`)와 `ui-surface-update`(`route:ui_surfaces/update`). outcome: `shown`/`updated`(ledger:messages, ledger:ui_surfaces, event:MessageRecorded), `posted`(GUI 길, response의 message null), `invalid`(invalid_input, issues), `exists`(conflict), `missing`(not_found: surface 없음·session 없음·GUI handle 없음), `stale`(conflict: rewind가 숨김·판 엇갈림), `no-turn`(conflict), `forbidden`(user actor의 ledger session, 남의 session, 팀원이 아닌 GUI 탭), `unavailable`(redaction 미완, 준비 실패, GUI port 기본값). `unauthorized`는 `declared_only`.
    - 같은 file의 `session-send` flow: step "ui_action이 있으면 판을 검사하고 답으로 표시한다"와 outcome `action-unknown`(not_found), `action-stale`(conflict). `acp-send` flow: `post_surface` 갈래 outcome. `queued-edit` flow: action 메시지 `conflict` outcome. `session-fork` flow의 step에 판 표 복사.
    - test file 줄(위 11)은 이 task가 쓴다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test(`surfaces_test.ts`, 표 하나):
  - "사람 action이 없는 surface면 `not_found`, 옛 판·이미 답한 판·rewind가 숨긴 surface면 `conflict`이고 셋 다 `messages`에 행이 생기지 않으며 `answered_by`가 바뀌지 않는다. 마지막 판에 대한 첫 action은 받아 같은 transaction에서 `answered_by`를 채운다."
  - "user actor의 `ShowSurface`가 lophn ledger session을 가리키면, agent actor가 남의 session을 가리키면 `forbidden`이고 아무 행도 생기지 않는다."
  - "같은 마지막 판에서 시작한 두 `UpdateSurface` 가운데 하나만 새 판이 되고 다른 하나는 `conflict`다."
  - "알려진 secret 값이 든 surface 글(`Text.text`, data model 값)과 action `context`는 저장된 본문 bytes에 그 값이 없다."
- 남지 않음: 없음(새 이름만 더한다).

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/core/main/daemon/assembly.ts`(`uiSurfacesWiring`을 `WIRINGS` 맨 뒤에. `schemaStepsAfterTeams`의 `lophn-agent.ui-surfaces.tables`), `packages/core/storage/migration/schema-steps.lock.json` 끝 `{id: "lophn-agent.ui-surfaces.tables", sha256}`, `packages/core/main/daemon/team-modules.ts`(`surfaces/register.ts`), `packages/core/lophn-agent/run-loop/runtime-access.ts`(agent runtime이 여는 core route에 `showSurface`·`updateSurface`), `project-docs/flows/`(위 12의 flow·outcome. test file 줄은 이 task가 썼다)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: `ui_surfaces`의 `messages` 칸, port `guiSurfaces`의 `latest`·`allowed`, 그 밖에 계약 "모양"과 다르게 지은 곳
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것(GUI 길은 a2ui-harness-blocks 전까지 `unavailable`이다). 없으면 "없음"
