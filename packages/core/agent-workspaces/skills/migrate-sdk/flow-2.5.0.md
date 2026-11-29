# @lophn/flow 2.5.0

Previous: 2.4.0
Breaking: no.

`onEvent({ source: "lophn", event }, handler)` can now listen to the same `lophn` events an app can, except `call.settled` and `data.changed` (they go to one app only): conversation, app and release, job and workflow, project command, window, and outside events. The names and payloads are in the `@lophn/declaration` guide, section "lophn이 내는 event". Before, only `session.*` and `worktree.changed` worked. A name that is not in that list makes the subscribe fail with `invalid_input` (one line in the flow log).

```ts
// before: only session events
onEvent({ source: "lophn", event: "session.idle" }, (e) => { /* ... */ });
// after: also what happens inside a session, a job or a project command
onEvent({ source: "lophn", event: "turn.ended" }, (e) => { /* e.payload: { session, turn, outcome, workspace } */ });
onEvent({ source: "lophn", event: "project_command.ended" }, (e) => { /* e.payload: { project, command, run, status, ... } */ });
```

What a flow does not get: events of a workspace it cannot reach under the call policy, events of a session the person did not open (a job, workflow, spawn, call or unattended run opened it), and the `workflow.*` events of its own instance. Known limit: `workflow.*` events reach flows and jobs only for instances the person started; events of instances a job, a parent workflow or an agent started go to apps and waits (`lophn monitor`) only. Events are not stored: after a restart read the current state with `tool()`.

Nothing is required of an existing flow: `workflow check` stamps the new `flow_sdk` version in `workflow.yaml`. Use the new names only when the flow must react to them.

## Instruction diff

lophn changed the instruction text for agents that write workflows. When a flow must react to something lophn does, look the event name up in the `@lophn/declaration` guide section instead of guessing; do not list an event the flow cannot receive (`call.settled`, `data.changed`) and do not rely on `workflow.*` events of instances the person did not start.

```diff
# write-workflow skill
@@ -230,5 +230,11 @@ if (!draft.ok) {
 - `onEvent({ source, event, workspace? }, handler)`:
-  non-persistent subscription to app events (`source: "<app>"`) or lophn session
-  events (`source: "lophn"`). Returns an unsubscribe disposer. Events missed
-  while stopped are not replayed; query current state with `tool()` after restart.
+  non-persistent subscription to app events (`source: "<app>"`) or lophn events
+  (`source: "lophn"`). Returns an unsubscribe disposer. Events missed while
+  stopped are not replayed; query current state with `tool()` after restart.
+  The lophn names are in the "lophn events" section of the `@lophn/declaration`
+  guide except `call.settled` and `data.changed`; any other name fails the
+  subscribe with `invalid_input`. Not received: workspaces the flow cannot reach, sessions the person did not open,
+  its own instance's `workflow.*`. Known limit: `workflow.*` events reach flows
+  and jobs only for instances the person started; others go to apps and waits
+  (`lophn monitor`) only.
 - `report({ step, text, refs?, data?, next? })`:
# flow guide
@@ -7,3 +7,3 @@
 
-workflow의 `flow.ts`가 사람, agent, sub-workflow, 앱 tool, 앱·session event와 닿는
+workflow의 `flow.ts`가 사람, agent, sub-workflow, 앱 tool, 앱·`lophn` event와 닿는
 통합 durable 실행 길이다. 모든 호출은 core를 거쳐 checkpoint·관측·redaction을 남긴다.
@@ -44,3 +44,3 @@ import {
 - `tool<T = unknown>({ app, tool, input?, key?, signal? })` — `Promise<Outcome<T>>`. 앱 command를 부르고 2단계 checkpoint로 기록한다. 그 앱의 skill이 flow의 agent(`workflow.yaml`의 `agent`, 없으면 lophn)에게 그 workspace에서 어느 층(전역, 그 workspace, 그 agent)으로든 닿아 있고 꺼져 있지 않아야 하며(flow는 사람에게 물을 수 없다) public command만 부른다.
-- `onEvent({ source, event, workspace? }, handler)` — `() => void`. 실행 중 앱 event(앱 slug/id)나 session event(`source: "lophn"`)를 비영속 구독한다. 반환된 disposer를 부르면 구독을 해제한다.
+- `onEvent({ source, event, workspace? }, handler)` — `() => void`. 실행 중 앱 event(앱 slug/id)나 `lophn` event(`source: "lophn"`)를 비영속 구독한다. 반환된 disposer를 부르면 구독을 해제한다. `lophn` 이름은 `@lophn/declaration` guide의 "lophn이 내는 event" 가운데 `call.settled`와 `data.changed`를 뺀 것이고, 그 밖의 이름은 subscribe가 `invalid_input`으로 실패한다(flow log에 한 줄). 닿지 못하는 workspace의 일, 사람이 열지 않은 session의 일, 자기 instance의 `workflow.*` event는 받지 않는다. `workflow.*` event는 사람이 시작한 instance의 것만 온다: job, 상위 workflow, agent가 시작한 instance의 event는 앱과 기다림(`lophn monitor`)만 받는다.
 - `report({ step, text, refs?, data?, next? })` — `Promise<Outcome<void>>`. 진행과 명시적 산출물 경로(`refs`), 선택적 구조화 값(`data`)을 남긴다. `next: "end"`는 instance를 `ended`로 닫는다.
```
