# lophn-events-conversation

session 안에서 일어난 일(turn의 시작과 끝, 받은 메시지, tool call의 시작과 끝, 권한 물음과 질문의 열림·닫힘, compact)을 Bus의 agent event에서 밖에 내는 이름으로 옮겨 `ctx.lophnEvents`로 낸다. payload는 id와 종류만 싣는다.

- 단위: lophn-events (wave 2)
- 선행: lophn-events-names. 이름 목록, payload schema, `ctx.lophnEvents`를 쓴다.
- 소유(이 task만 고친다):
  - `packages/core/lophn-agent/session/lifecycle.ts`
  - `packages/core/lophn-agent/session/{conversation-events,conversation-events_test}.ts`
  - `packages/core/main/daemon/wiring/session-lifecycle.ts`
- 읽을 것:
  - architecture: `project-docs/architecture/event.md`(모델의 "agent event", 지키는 것 11·19·33·35), `project-docs/architecture/workspace-session.md`(session 상태 파생), `project-docs/architecture/approval.md`(turn 안 request), `project-docs/architecture/agent-chat.md`
  - 제품 결정: `project-docs/products/roadmap/plugin.md` 모양 3 "듣기"의 세 규칙, 이 계획의 `README.md` "정한 것"
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `agent-sessions`, `events`. `project-docs/module-catalog.yaml`의 `packages/core/lophn-agent`, `packages/core/main`
  - 본보기(code): `createSessionLifecycle`의 `onAgentEvent`·`visibleTo`와 wiring의 Bus 구독(`LIFECYCLE_AGENT_EVENTS`)
- 계약:
  - 쓰는 것: `packages/protocol/events/lophn.ts`의 `turn.*`, `message.received`, `tool_call.*`, `permission.*`, `question.*`, `compact.*`(이름과 payload는 `lophn-events-names` brief의 "event 목록"), port `ctx.lophnEvents`, Bus의 agent event(`packages/protocol/events/agent.ts`의 `TurnStarted`, `TurnEnded`, `MessageReceived`, `ToolCallStarted`, `ToolCallEnded`, `TurnRequestOpened`, `TurnRequestClosed`, `QuestionAsked`, `QuestionResolved`, `CompactStarted`, `CompactEnded`)
  - 내놓는 것: 위 열한 event가 commit 뒤(agent event가 Bus에 오른 뒤) 한 번씩 난다. session의 workspace를 `workspace`로 싣는다. 터미널 탭의 coding agent는 내지 않는다(`session.*`만, `lophn-events-names`의 정한 것).

## 할 일

1. `packages/core/lophn-agent/session/conversation-events.ts`를 새로 만든다. agent event 하나를 밖에 내는 이름과 payload로 옮기는 순수 함수와 그 목록이다. 근거: `lophn-events-names`의 "event 목록", `plugin.md` 모양 3 "듣기"의 세 규칙(밖에 내는 이름으로 옮김, id와 종류만), `event.md` 모델의 "agent event".
   - `CONVERSATION_AGENT_EVENTS`: `TurnStarted`, `TurnEnded`, `MessageReceived`, `ToolCallStarted`, `ToolCallEnded`, `TurnRequestOpened`, `TurnRequestClosed`, `QuestionAsked`, `QuestionResolved`, `CompactStarted`, `CompactEnded`.
   - `conversationEventOf(event, workspace, tool)`: `event`는 Bus의 agent event(`packages/protocol/events/agent.ts`의 `AgentEvent`), `workspace`는 그 session의 workspace(`Workspace | null`), `tool`은 `ToolCallEnded`에 붙일 tool 이름(`string | null`)이다. `{event, payload}`(`LophnEventName`과 `LophnEventPayload`로 type을 맞춘다)나 null을 돌려준다. `session`은 늘 envelope의 `event.session`이다. 칸은 아래에서만 읽는다:
     - `TurnStarted` → `turn.started`: `turn` ← `payload.turn`.
     - `TurnEnded` → `turn.ended`: `turn`, `outcome` ← `payload.outcome.kind`. `messages`·`active_ms`·`error`는 싣지 않는다.
     - `MessageReceived` → `message.received`: `message`, `from` ← `payload.from.kind`, `call`, `steer`. `body`·`reply_to`·`via`는 싣지 않는다.
     - `ToolCallStarted` → `tool_call.started`: `turn`, `tool_call`, `tool`. `display`는 싣지 않는다.
     - `ToolCallEnded` → `tool_call.ended`: `turn`, `tool_call`, `outcome`, `tool` ← 인자 `tool`. 인자가 null이면 null을 돌려준다(내지 않는다).
     - `TurnRequestOpened` → `permission.requested`: `turn` ← `payload.request.turn`, `request` ← `payload.request.id`, `tool_call` ← `payload.request.tool_call`, `subject` ← `payload.request.subject.kind`, `to_parent` ← `payload.request.to_parent`. `always_patterns`·`reason`·subject의 나머지 칸은 싣지 않는다.
     - `TurnRequestClosed` → `permission.resolved`: `request`, `outcome`.
     - `QuestionAsked` → `question.asked`: `turn`, `question` ← `payload.group`, `tool_call`, `to_parent`.
     - `QuestionResolved` → `question.resolved`: `question` ← `payload.group`, `outcome`.
     - `CompactStarted` → `compact.started`: `turn`(null 그대로).
     - `CompactEnded` → `compact.ended`: `ok`.
     - 모든 payload에 인자 `workspace`를 `workspace`로 싣는다.
2. `packages/core/lophn-agent/session/lifecycle.ts`의 `createSessionLifecycle`이 대화 event도 낸다. 근거: 본보기 `onAgentEvent`·`rowInfo`, `lophn-events-names` 정한 것의 "대화 event는 ledger의 session(lophn, harness runtime)만 낸다", `event.md` 지키는 것 33·35.
   - `LifecycleDeps`에 `publishLophn(event, payload): void`를 더한다(wiring이 `ctx.lophnEvents.publish`로 꽂는다).
   - `AgentEventLike`를 payload까지 받는 Bus의 agent event로 바꾼다(`AgentEvent`). `onAgentEvent`는 지금처럼 `deps.anySubscriber()`가 false면 먼저 끝낸다. 그다음 type이 `CONVERSATION_AGENT_EVENTS`에 있으면 대화 event를 내고, `LIFECYCLE_AGENT_EVENTS`의 `session.*` 파생은 지금 그대로 한다(`TurnStarted` 같은 겹치는 type은 둘 다 한다).
   - workspace는 `select workspace_kind, workspace_id from sessions where id = ? and harness_gui = 0 and runs_on is null`(`rowInfo`와 같은 거르기, `workspaceOfRow`로 바꾼다)로 읽는다. 행이 없으면 내지 않는다. 그래서 터미널 탭의 coding agent(`term:`, ledger 행이 없다), GUI 탭의 팀원 session, 다른 컴퓨터에서 도는 팀원의 자리는 대화 event가 없다.
   - `ToolCallEnded`에는 tool 이름이 없다. `ToolCallStarted`를 볼 때 `tool_call → {tool, session, turn}`을 메모리 map에 쥐고 `ToolCallEnded`에서 꺼내 지운다. map에 없으면 `tool_calls` 표의 `tool`(lophn runtime의 tool call이 남는다, `packages/core/lophn-agent/tools/model.ts`)을 읽고, 그것도 없으면 `conversationEventOf`에 null을 넘긴다. `TurnEnded`가 오면 그 turn의, `SessionEnded`가 오면 그 session의 남은 항목을 지운다.
   - `conversationEventOf`가 null이 아니면 `deps.publishLophn(event, payload)`. 보이는 범위(audience), schema 검사, 듣는 쪽이 없을 때 건너뛰기는 port가 한다. 여기서 audience를 다시 만들지 않는다.
3. `packages/core/main/daemon/wiring/session-lifecycle.ts`를 고친다. 근거: 본보기 wiring의 Bus 구독, `lophn-events-names`의 "core의 내는 길"(port `ctx.lophnEvents`).
   - Bus 구독의 types를 `LIFECYCLE_AGENT_EVENTS`와 `CONVERSATION_AGENT_EVENTS`의 합으로 바꾼다(같은 type은 한 번).
   - `send`가 받은 event를 줄이지 않고 그대로 `lifecycle.onAgentEvent`에 넘긴다(지금의 `{type, session}` cast를 지운다). 다음 microtask에 보는 것은 그대로 둔다.
   - `publishLophn: (event, payload) => ctx.lophnEvents.publish(event, payload)`. `ctx.lophnEvents`는 늦게 생기는 칸이라 build에서 잡아 두지 않고 부를 때 읽는다.
4. `packages/core/lophn-agent/session/conversation-events_test.ts`에 위험 test 하나를 쓴다(`write-test`). 준비는 `lifecycle_test.ts`와 같은 in-memory SQLite 하나다: `sessions` 표에 열린 project와 private project의 lophn session 한 줄씩, policy는 private project를 `private`에 둔다. `createSessionLifecycle`에 `publishLophn`이 받은 `{event, payload}`를 모으게 하고 `TurnStarted`, `MessageReceived`(body에 글이 있는 것), `ToolCallStarted`(display가 있는 것), `TurnRequestOpened`를 표로 넣는다. 판정은 모은 것마다 `mayReachWorkspace(policy, {kind: "app", id: 앱}, lophnEventScope(event, payload))`이다: private project의 session에서 난 것은 false, 열린 project의 것은 true. 근거: `event.md` 지키는 것 33(보이는 범위는 `session.*`와 같다), `lophn-events-names` 정한 것(workspace로 듣는 쪽 다섯이 같은 규칙을 쓴다).
5. `project-docs/flows/`에서는 이 task가 더한 동작과 test file의 줄만 고친다(그 밖의 줄은 lead의 것이다). 근거: `flows` skill "test file을 더하거나 지움", "사람이 화면에서 하는 새 동작(입구 없음)".
   - `areas/sessions.yaml`: `session-lifecycle-publish` 바로 뒤에 flow `conversation-events-publish`를 더한다. `title` "core가 lophn·harness session의 대화(turn, 받은 메시지, tool call, 권한 물음, 질문, compact)를 lophn event로 낸다", `actor: system`, `entries: [system:conversation-event]`, `uses: [route:app_events/publish]`, `boundary: [agent-sessions, events]`, `code`는 위 세 file과 `packages/core/apps/events/publish.ts`, `steps`는 1~3을 세 줄로(Bus의 agent event 열한 가지, session 행에서 workspace, id와 종류만 싣고 `ctx.lophnEvents`로 냄), `outcomes`는 `published`(`observe: ["ledger:invocations", "ledger:app_event_publications", "event:AppEventPublished"]`), `skipped`(`when`: 터미널 탭의 coding agent, GUI 탭의 팀원, 다른 컴퓨터의 자리, tool 이름을 모르는 `ToolCallEnded`, 듣는 쪽 없음. `observe: []`), `invisible`(`when`: 구독한 앱이 그 session의 workspace에 닿지 못한다. `observe: ["ledger:app_event_publications"]`), `crosses_process: true`, `docs: [architecture/event.md, architecture/workspace-session.md]`.
   - `tests/lophn-agent.yaml`: `packages/core/lophn-agent/session/conversation-events_test.ts`, `covers: [conversation-events-publish:invisible]`.

### 정한 것

- 거르기는 `session.*`의 `rowInfo`와 같다(`harness_gui = 0`, `runs_on is null`): GUI 탭의 팀원은 이미 터미널 session으로 서고 다른 컴퓨터의 자리는 이 컴퓨터의 session이 아니다.
- `tool_call.ended`의 `tool`은 `ToolCallStarted`에서 쥔 이름, 없으면 `tool_calls` 표, 둘 다 없으면 내지 않는다: `ToolCallEnded`가 tool을 싣지 않는데 계약은 `tool`을 요구한다.
- 옮기는 일은 순수 함수 하나의 표로 둔다: 열한 갈래에서 무엇을 싣고 무엇을 뺐는지 한 곳에서 읽힌다.
- session 행을 읽기 전에 `anySubscriber`로 끊는다: 듣는 쪽이 없으면 tool call마다 행을 읽지 않는다(`event.md` 지키는 것 33).

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "private project의 lophn session에서 난 turn·받은 메시지·tool call·권한 물음 event는 그 project에 닿지 못하는 앱의 보이는 범위에 들지 않는다"(`conversation-events_test.ts`).
- 남지 않음: 없음(이름을 바꾸거나 지우지 않는다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고"를 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: 없음으로 본다(`conversation-events.ts`는 `lifecycle.ts`만 쓴다). 생겼으면 적는다.
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것
- 넘길 줄: 소유 밖에서 최소로 맞춘 곳(5의 flows 줄은 이 task의 일이라 적지 않는다)
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 없으면 "없음"
