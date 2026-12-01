# @lophn/agent 3.0.0

Previous: 2.1.0
Breaking: yes. The session list changed shape: `kind` is `"lophn" | "coding"` (no `"harness"` or `"terminal"`), `session` is always a `ses_...` id (no `term:<tab>`), `agent` is never null, and `terminal` and `harness_session` changed. An app on 2.x that branches on `kind === "terminal"` or reads `terminal.cli_session` finds nothing on a lophn that serves this version. Move the app's `@lophn/agent` pin together with the lophn it runs on.

One conversation is one row. A coding agent conversation (Claude Code, Codex, ...) is a session like any other: the same `ses_...` id whether a person uses it in a terminal tab or it runs in the background, and `useAgentSession({session})` attaches to it and sends messages to it (the same call policy as any other agent). Before, a conversation in a terminal tab had a different id (`term:<tab>`), could not be attached to, and showed twice.

Changes in `SessionInfo` (`sessions.list`, `useSessions`, the `session.*` events):

- `kind`: `"lophn"` or `"coding"`. Before: `"lophn"`, `"harness"` (a headless run) and `"terminal"` (a tab).
- `session`: always `ses_...`.
- `agent`: never null. A coding conversation has its coding agent.
- `harness`: the harness of a coding conversation (`claude`, `codex`, ...), else null.
- `harness_session` (new): the harness's own session id for a coding conversation, null when unknown. It replaces `terminal.cli_session`.
- `terminal`: `{tab, shell_pid}` when the conversation sits in a terminal tab now, else null. `terminal.harness` and `terminal.cli_session` are gone.
- A conversation that leaves its tab stays in the list with `terminal: null`; `session.ended` marks the tab dropping it.

A process of a conversation is found by its environment: `LOPHN_SESSION_ID=<session>` for a lophn agent's `shell.run` and a headless run, and `LOPHN_TERMINAL=<terminal.tab>` for everything in a terminal tab. A terminal tab's processes no longer have `LOPHN_SESSION_ID`.

```ts
// before
const tag = row.kind === "terminal" ? row.session /* term:<tab> */ : row.session;
const want = `LOPHN_SESSION_ID=${tag}`;
const cli = row.terminal?.cli_session;
// after
const want =
  row.terminal === null ? `LOPHN_SESSION_ID=${row.session}` : `LOPHN_TERMINAL=${row.terminal.tab}`;
const cli = row.harness_session;
```

A message sent to a coding conversation that sits in a tab showing its terminal view waits in line (the tab shows "N waiting") and goes in when the person switches the tab to the chat view. `state` of `useAgentSession` for such a conversation holds what went through the record (messages, calls), not what the person typed in the terminal screen.

Nothing else is required of an existing app: `useAgentSession`, `calls` and `sessions.stop` keep their shapes.

## Instruction diff

lophn changed the instruction text it gives app agents in this version. Change your habits to match:

- A conversation is one row with a `ses_...` id. Do not branch on `kind === "terminal"` or expect `term:...` ids; read `terminal` (null or the tab) and `harness_session` instead.
- Join a process to a session by `LOPHN_SESSION_ID=<session>` when `terminal` is null and by `LOPHN_TERMINAL=<terminal.tab>` when the row sits in a tab. Keep `terminal.shell_pid` as the fallback.
- `useAgentSession({session})` also attaches to a coding agent conversation.

```diff
diff --git a/packages/core/agent-workspaces/skills/design-app/SKILL.md b/packages/core/agent-workspaces/skills/design-app/SKILL.md
index cc1bcfc76..325e63e58 100644
--- a/packages/core/agent-workspaces/skills/design-app/SKILL.md
+++ b/packages/core/agent-workspaces/skills/design-app/SKILL.md
@@ -353,10 +353,13 @@ yourself. lophn gives no process list, no git information and no process kill.
 
-- A session you may see has `cwd`, `folders` and, for a coding agent in a terminal
-  tab, `terminal.shell_pid` (the PTY shell, not the CLI itself).
-- Join a process to its session by the environment first. These all have
-  `LOPHN_SESSION_ID=<session id>`: a command a lophn agent runs with `shell.run`,
-  a headless harness CLI (Claude Code, Codex, OpenCode) with every process it
-  starts, and, in a terminal tab, the tab's shell with everything started in it
-  (the value is the row's `session`, `term:<tab>`). The CLI that `claude gui` or
-  `codex gui` starts for a tab carries the same tag, but it is a child of lophn's
+- A session you may see has `cwd`, `folders` and, for a coding agent conversation
+  that sits in a terminal tab, `terminal: {tab, shell_pid}` (`shell_pid` is the PTY
+  shell, not the CLI itself). A conversation is always one row whose `session` is
+  `ses_...`.
+- Join a process to its session by the environment first. A command a lophn agent
+  runs with `shell.run`, and a headless harness CLI (Claude Code, Codex, OpenCode)
+  with every process it starts, have `LOPHN_SESSION_ID=<session id>`. In a terminal
+  tab the tab's shell with everything started in it has `LOPHN_TERMINAL=<tab>` (the
+  row's `terminal.tab`) and no `LOPHN_SESSION_ID`, because the conversation in a tab
+  can change (`/clear`, resume) while the tab stays. The CLI that `claude gui` or
+  `codex gui` starts for a tab carries the same tab tag, but it is a child of lophn's
   shell process, not of the tab's shell, so `shell_pid` cannot find it. An agent
@@ -399,5 +402,6 @@ export function treeOf(root: number): number[] {
 
-// PIDs carrying LOPHN_SESSION_ID=<session> (ses_... or term:...).
-export function processesOf(session: string): number[] {
-  const want = `LOPHN_SESSION_ID=${session}`;
+// PIDs of a session row: LOPHN_SESSION_ID=<session> (a lophn agent or a headless run),
+// or LOPHN_TERMINAL=<terminal.tab> when the row sits in a terminal tab.
+export function processesOf(row: { session: string; terminal: { tab: string } | null }): number[] {
+  const want = row.terminal === null ? `LOPHN_SESSION_ID=${row.session}` : `LOPHN_TERMINAL=${row.terminal.tab}`;
   return [...parents().keys()].filter((pid) => {
diff --git a/packages/sdk/agent/guide.md b/packages/sdk/agent/guide.md
index 75d326e50..45e758255 100644
--- a/packages/sdk/agent/guide.md
+++ b/packages/sdk/agent/guide.md
@@ -30,5 +30,8 @@ import { contextBlock, useAgentSession } from "@lophn/agent";
   - `session`은 기존 session에 **다시 붙는다**. 이 앱이 볼 수 있는 session이면 어느 것이든 된다
-    (이 앱 workspace의 것, call 정책이 허락한 다른 workspace의 lophn·harness session. 터미널 탭 `term:…`은 아니다).
+    (이 앱 workspace의 것, call 정책이 허락한 다른 workspace의 lophn 대화와 coding agent 대화).
     주면 바로 snapshot을 읽어 `state`를 채우고 `send`도 거기로 간다(진행 중이던 turn의 답도 이어서 받는다).
     볼 수 없거나 없으면 `error`가 `forbidden: …`이다.
+    coding agent 대화(`kind: "coding"`)에도 붙는다. 사람이 터미널 탭에서 쓰는 대화도 기록 하나(`ses_…`)라 같은 id로 붙고, 메시지는 그 기록의 줄로
+    간다(다른 agent와 같은 call 정책). 그 대화가 TUI로 보이는 탭에 있으면 메시지는 줄에 서서 기다리고 탭에 "기다리는 메시지"로 보이며, 사람이
+    GUI로 바꾸면 전달된다. `state`는 그 기록으로 오간 메시지와 call의 것이고, 사람이 TUI 화면에서 나눈 말은 담지 않는다.
     `agent`나 `session`이 바뀌면 session을 바꾼다. id는 앱이 저장한다(예: 판 기록에
@@ -113,3 +116,3 @@ import { contextBlock, useAgentSession } from "@lophn/agent";
 lophn만 아는 것(어떤 session이 있고 무슨 상태인가)을 앱이 읽고 멈춘다. 폴더의 git 상태, process 목록, process 죽이기는 주지 않는다. 그것은 앱이 session의
-환경 표지 `LOPHN_SESSION_ID`와 shell pid·cwd로 직접 한다(`design-app` skill의 예).
+환경 표지(`LOPHN_SESSION_ID`, `LOPHN_TERMINAL`)와 shell pid·cwd로 직접 한다(`design-app` skill의 예).
 
@@ -119,14 +122,16 @@ lophn만 아는 것(어떤 session이 있고 무슨 상태인가)을 앱이 읽
 - **앱 process**는 `@lophn/agent/process`의 `sessions`(`list`·`status`·`stop`, React 없이)를 쓴다. 부모 invocation이 돌고 있지 않아도 된다(시작 code, timer).
-  - `sessions.list(filter?)` → `{ok, value: {sessions}}`. session 한 줄은 `{session, kind("lophn"|"harness"|"terminal"), agent, harness, workspace, title,
-    state("running"|"waiting"|"idle"|"unknown"), waiting_for("approval"|"question"|null), last_active_at, spawned_by, cwd, folders, terminal, workflow}`이다.
-    `terminal`은 터미널 탭의 coding agent일 때 `{harness, cli_session, tab, shell_pid}`다(`shell_pid`는 PTY shell이고 CLI 자신이 아니다).
+  - `sessions.list(filter?)` → `{ok, value: {sessions}}`. 대화 하나가 한 줄이고 `session`은 늘 기록 id(`ses_…`)다. 한 줄은 `{session, kind("lophn"|"coding"), agent,
+    harness, harness_session, workspace, title, state("running"|"waiting"|"idle"|"unknown"), waiting_for("approval"|"question"|null), last_active_at, spawned_by, cwd,
+    folders, terminal, workflow}`이다. `kind: "coding"`은 coding agent(harness) CLI의 대화이고 `harness`(`claude`, `codex`, …)와 지금 harness session id
+    (`harness_session`)가 찬다. 터미널 탭에서 사람이 쓰는 대화든 background로 도는 대화든 같다. `terminal`은 그 대화가 지금 묶인 탭 `{tab, shell_pid}`이고 묶인 탭이
+    없으면 `null`이다(`shell_pid`는 PTY shell이고 CLI 자신이 아니다). 탭에 묶인 대화의 `state`와 `title`은 그 탭이 아는 값이다.
     `workflow`는 workflow step이 넘겼거나 그 세션이 `spawn`으로 연 자식 세션일 때 `{project, workflow, instance, step}`이고 아니면 `null`이다.
-    탭이 GUI view(`claude gui`·`codex gui`)이면 `title`, `state`, `terminal.cli_session`은 GUI가 아는 값(제목, turn 단계)이며 `terminal` 세션으로 나타나므로 `workflow`는 `null`이다.
   - **process를 session에 잇는 법.** 환경 표지를 먼저 본다. lophn agent의 `shell.run`과 그 아래 process, headless harness CLI와 그 아래 process는
-    `LOPHN_SESSION_ID=<session>`(`ses_…`)이고, 터미널 탭의 shell과 그 안에서 뜬 모든 process(TUI CLI)는 `LOPHN_SESSION_ID=term:<탭>`이다. 목록 한 줄의
-    `session`과 같은 값이다. GUI view가 띄운 CLI도 같은 값을 받지만 그 CLI는 탭의 shell이 아니라 lophn shell의 자식이라 `shell_pid` 아래에서 찾을 수 없다.
-    `shell_pid`는 환경 표지가 없는 때(표지가 생기기 전에 연 탭, 환경을 비우고 띄운 process)의 대안이다.
-  - `sessions.status(session)` → token, 비용, context 점유(lophn·harness session만).
+    `LOPHN_SESSION_ID=<session>`(`ses_…`)이다. 터미널 탭의 shell과 그 안에서 뜬 모든 process(TUI CLI, GUI view가 띄운 CLI)는 `LOPHN_TERMINAL=<탭>`이고
+    `LOPHN_SESSION_ID`는 없다. 탭의 대화가 `/clear`나 resume으로 바뀌어도 탭 표지는 같으므로 목록 한 줄의 `terminal.tab`과 견준다. GUI view가 띄운 CLI도 같은 표지를 받지만
+    그 CLI는 탭의 shell이 아니라 lophn shell의 자식이라 `shell_pid` 아래에서 찾을 수 없다. `shell_pid`는 환경 표지가 없는 때(표지가 생기기 전에 연 탭, 환경을 비우고
+    띄운 process)의 대안이다.
+  - `sessions.status(session)` → token, 비용, context 점유(lophn 대화와 background로 도는 coding 대화).
   - `sessions.stop(session)` → `{stopped}`. 도는 turn을 멈추고 그 turn에 딸린 process를 정리한다. 앱이 멈춘 것은 사람이 볼 수 있게 기록된다(Inbox History와 앱 상세
-    Activity). 터미널 session은 그 CLI의 끊기 key를 보내고, key가 없는 harness는 `unavailable`이다.
+    Activity). 탭에 묶인 coding 대화는 그 CLI의 끊기 key를 보내고, key가 없는 harness는 `unavailable`이다.
 - **상태가 바뀔 때**를 받으려면 선언의 `subscriptions`에 `{source: "lophn", event: "session.running"}`을 적고 앱 process에서
@@ -134,3 +139,3 @@ lophn만 아는 것(어떤 session이 있고 무슨 상태인가)을 앱이 읽
   **켤 때 `sessions.list()`를 한 번 읽고** event로 고친다. timer로 목록을 계속 다시 읽지 않는다.
-  session 안의 일(turn 끝, 받은 메시지, tool call, 권한 물음, 질문, compact)도 같은 길로 받는다: 이름과 payload는 `@lophn/declaration` guide의 "lophn이 내는 event"를 읽는다. 사람 터미널 탭의 coding agent는 `session.*`만 낸다.
+  session 안의 일(turn 끝, 받은 메시지, tool call, 권한 물음, 질문, compact)도 같은 길로 받는다: 이름과 payload는 `@lophn/declaration` guide의 "lophn이 내는 event"를 읽는다. 사람 터미널 탭의 coding agent 대화는 `session.*`만 낸다(탭이 대화를 놓으면 `session.ended`가 오고, 기록은 남아 목록에 `terminal: null`로 있다).
 - **시작 code의 첫 호출은 한 번 더 시도한다.** 프로세스를 먼저 띄우고 release를 active로 잇는 사이에 시작 code가 `publish`, `net`·`secret`·`notify`를 부르면
```
