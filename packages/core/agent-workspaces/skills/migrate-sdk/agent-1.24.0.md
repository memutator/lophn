# @lophn/agent 1.24.0

Previous: 1.23.0
Breaking: no

The guide now says that what happens inside a session (a turn ending, a message received, a tool call, a permission or question, a compact) also arrives as `lophn` events, next to the five `session.*` events. The SDK itself did not change: `SESSION_EVENTS` is still the five state names and `SessionInfo` is unchanged. The names and payloads of the other events are in the `@lophn/declaration` guide, section "lophn이 내는 event".

```ts
// lophn.ts
subscriptions: [
  { source: "lophn", event: "session.running" },
  { source: "lophn", event: "turn.ended" },
],
// app process (@lophn/cap-tool)
subscribe("lophn", "turn.ended", async (payload) => { /* payload: { session, turn, outcome, workspace } */ });
```

```json
// package.json, before
"@lophn/agent": "file:.lophn/sdk/agent/1.23.0",
// after
"@lophn/agent": "file:.lophn/sdk/agent/1.24.0",
```

Change the same version in `lophn.ts` (`sdk_dependencies`). Nothing is required of an existing app. Read the `@lophn/declaration` 6.3.0 note when the app wants to react to events inside a session.

## Instruction diff

The guide points to the declaration guide for the names inside a session. In the app's `AGENTS.md`, change the guide path example to `1.24.0`. A coding agent in a terminal tab gives `session.*` only; the conversation events come only from lophn and harness sessions.

```diff
# agent guide
@@ -99,3 +99,3 @@ import { contextBlock, useAgentSession } from "@lophn/agent";
   `filter`는 `{workspace?, state?, harness?, kind?}`다. `stop(session)`은 도는 turn을 멈추고 `end(session)`은 이 앱이 연 session을 끝낸다.
-- `SESSION_EVENTS` — 위 다섯 event 이름이다.
+- `SESSION_EVENTS` — 위 다섯 event 이름이다(session 안의 일은 이 목록에 없다: 아래 "상태가 바뀔 때").
 - `useAgents()` — 이 앱 workspace에서 부를 수 있는 agent들의 명함 `{state, reload}`다(`state.agents`).
@@ -133,2 +133,3 @@ lophn만 아는 것(어떤 session이 있고 무슨 상태인가)을 앱이 읽
   **켤 때 `sessions.list()`를 한 번 읽고** event로 고친다. timer로 목록을 계속 다시 읽지 않는다.
+  session 안의 일(turn 끝, 받은 메시지, tool call, 권한 물음, 질문, compact)도 같은 길로 받는다: 이름과 payload는 `@lophn/declaration` guide의 "lophn이 내는 event"를 읽는다. 사람 터미널 탭의 coding agent는 `session.*`만 낸다.
 - **시작 code의 첫 호출은 한 번 더 시도한다.** 프로세스를 먼저 띄우고 release를 active로 잇는 사이에 시작 code가 `publish`, `net`·`secret`·`notify`를 부르면
```
