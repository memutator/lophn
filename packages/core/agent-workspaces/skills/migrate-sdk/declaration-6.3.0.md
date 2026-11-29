# @lophn/declaration 6.3.0

Previous: 6.2.0
Breaking: no. Move together with `@lophn/app-ui` 2.28.3 or `@lophn/app-ui-native` 1.12.5 (they depend on this exact version).

An app can now subscribe to many more events from lophn. Before, `{ source: "lophn", event }` accepted only `session.started|running|waiting|idle|ended`, `worktree.changed`, `call.settled` and `data.changed`. Now it accepts the whole list in the new guide section "lophn이 내는 event": conversation events (`turn.ended`, `message.received`, `tool_call.*`, `permission.*`, `question.*`, `compact.*`), app and release events, job, workflow and project command events, window and presence events, and events from outside (other computers, received files, mail, handoffs, accounts). The declaration itself did not change; a `lophn` subscription whose name is not in the list is refused when the release is prepared (`invalid_input`, listing the names).

```ts
// lophn.ts
subscriptions: [{ source: "lophn", event: "turn.ended" }],
// app process (@lophn/cap-tool)
subscribe("lophn", "turn.ended", async (payload) => {
  // payload: { session, turn, outcome: "completed" | "failed" | "interrupted", workspace }
});
```

What you get: an event only reaches an app whose workspace can reach the event's workspace under the call policy; an app in a private workspace gets nothing from Home (windows, connections, accounts, new lophn versions). Payloads carry ids and kinds, never titles, message text, tool input, command lines or file names; read those with the read you are allowed. An event is told once and not stored: on start, read the current state once and fix it with events. Conversation events come only from lophn and harness sessions; a coding agent in a terminal tab gives `session.*` only. lophn does not cut loops for these events: do not make a handler cause the event it listens to.

```json
// package.json, before
"@lophn/declaration": "file:.lophn/sdk/declaration/6.2.0",
// after
"@lophn/declaration": "file:.lophn/sdk/declaration/6.3.0",
```

Change the same version in `lophn.ts` (`sdk_dependencies`), and move `@lophn/app-ui` to 2.28.3 (phone screens: `@lophn/app-ui-native` to 1.12.5).

Nothing is required of an existing app: existing declarations validate as before and keep their hash. Add a subscription only when the app must react to one of these events, and read the guide section first.

## Instruction diff

The SDK guide now lists every event `lophn` publishes, with its payload and where it is visible. There is nothing to change in the app's `AGENTS.md` except the guide path example (`6.3.0`). When you add a `lophn` subscription, read the section "lophn이 내는 event" in `.lophn/sdk/declaration/6.3.0/guide.md` for the name, the payload and the visibility rule, and read the current state once at start.

```diff
# declaration guide
@@ -110,5 +110,3 @@ import { defineApp, validateDeclaration } from "@lophn/declaration";
 - `subscriptions` — 이 앱이 듣는 event 목록이다. 항목은 `{source, event, machine?}`다. `source`는 event를 낸 앱의 slug이거나
-  lophn이 내는 event의 `"lophn"`이다(lophn이 내는 event는 session lifecycle의 `session.started|running|waiting|idle|ended`(`@lophn/agent` guide)와
-  `data.changed`다. `data.changed`는 폰이나 사람의 다른 컴퓨터에서 온 변경을 lophn이 이 앱의 DB에 적용한 뒤 이 앱에만 한 번 가고
-  payload는 `{}`다. 무엇이 바뀌었는지는 싣지 않으니 화면과 앱 process는 받으면 보이는 data를 다시 읽는다). 사람 허락은 없다. 받는 handler 이름은 `on.<source>.<event>`로 정해지고
+  lophn이 내는 event의 `"lophn"`이다(lophn이 내는 event의 이름과 payload는 아래 절 "lophn이 내는 event"다. 목록에 없는 이름은 release 준비가 거절한다). 사람 허락은 없다. 받는 handler 이름은 `on.<source>.<event>`로 정해지고
   operation·command와 같은 handler 이름 공간을 쓴다(64자 안, 겹치면 선언 오류). 앱 process가 `@lophn/cap-tool`의
@@ -210,2 +208,85 @@ import { defineApp, validateDeclaration } from "@lophn/declaration";
 
+## lophn이 내는 event
+
+`subscriptions`에 `{source: "lophn", event}`로 들을 수 있는 event다. 이 절이 이름과 payload를 적는 한 곳이다(다른 guide와 skill은 여기를 가리킨다).
+이름이 이 목록에 없으면 release 준비가 `subscription lophn/<이름> is not an event lophn publishes: <목록>`으로 거절한다.
+같은 목록을 event로 도는 job(`lophn job create`의 trigger), 기다림(`lophn monitor --event`), flow의 `onEvent`도 쓴다(`call.settled`와 `data.changed`는 앱 하나에만 가서 그 셋에는 없다).
+
+약속은 앱 event와 같다: 선언한 구독만 받고, 한 번 전달되고, 저장되지 않으며, 다른 컴퓨터와 폰에는 가지 않는다. 받는 앱 process는 `subscribe("lophn", "turn.ended", async (payload) => …)`(`@lophn/cap-tool`)으로,
+화면은 `useEvent`로 받는다. 화면만 듣는 앱은 process handler가 없어도 된다.
+
+- **보이는 범위.** event마다 일어난 workspace가 있고(payload의 `workspace`, `null`은 Home이다. 기계 전체의 일도 Home이다. `worktree.changed`는 `projectId`의 project다),
+  앱은 그 앱 workspace에 사는 agent가 call 정책으로 닿을 수 있는 workspace의 일만 받는다(같은 workspace는 늘 닿는다). private workspace의 앱은 Home의 일(창, 연결, 계정, lophn의 판)도 받지 못한다.
+  `call.settled`와 `data.changed`는 그 앱 하나에만 간다.
+- **payload는 id와 종류, 작은 수뿐이다.** 제목, 메시지 글, tool 입력, 명령 줄, 터미널 출력, file 이름은 싣지 않는다. 필요하면 받은 id로 허락된 read(`sessions.list`, `worktrees()`, `lophn app`·`lophn job`·`lophn workflow`의 읽기 명령)를 한다.
+- **대화 event**(`turn`, `message`, `tool_call`, `permission`, `question`, `compact`)는 lophn과 harness session만 낸다. 사람 터미널 탭의 coding agent는 `session.*`만 낸다.
+- **놓치면 다시 오지 않는다.** 켜질 때와 core가 다시 뜬 뒤에는 지금 상태를 read로 한 번 읽고(session은 `sessions.list()`, worktree는 `worktrees()`) 그 뒤 event로 고친다. timer로 계속 읽지 않는다.
+- **고리는 앱이 끊는다.** lophn은 `lophn` event를 낳은 앱을 따라가지 않는다. handler가 자기가 듣는 event를 다시 일으키지 않게 한다(예: `message.received`를 듣고 같은 session에 메시지를 보내지 않는다).
+  job과 flow는 사람이 연 session과 사람이 시작한 workflow의 일만 받고 기다림은 자기 session의 일을 받지 않지만, 앱은 닿는 일을 모두 받는다.
+
+payload의 `workspace`는 `{kind: "project" | "app", id}` 또는 `null`이다. 아래 목록은 이 칸을 줄인다(`worktree.changed`, `call.settled`, `data.changed`를 뺀 모든 payload가 싣는다. `session.*`는 `SessionInfo`의 `workspace`다).
+
+**session**(`@lophn/agent` guide의 `SessionInfo`가 payload다)
+- `session.started`, `session.running`, `session.waiting`, `session.idle`, `session.ended` — session의 상태가 바뀐 순간. 사람 터미널 탭의 session도 낸다.
+- `worktree.changed` — `{projectId, projectIdentity, worktreeId | null, reason: "created"|"removed"|"updated"|"status"|"branch", at}`. project의 worktree 목록이나 git 상태가 바뀜(status는 150ms로 묶는다. `worktrees()`로 다시 읽는다).
+
+**한 앱에만**
+- `call.settled` — `{call, state: "done"|"failed"|"cancelled", fail_reason}`. 이 앱이 보낸 call이 끝남.
+- `data.changed` — `{}`. 폰이나 다른 컴퓨터에서 온 변경이 이 앱 DB에 적용됨. 무엇이 바뀌었는지 싣지 않으니 다시 읽는다.
+
+**대화**(`session`은 `ses_` id)
+- `turn.started` — `{session, turn}`.
+- `turn.ended` — `{session, turn, outcome: "completed"|"failed"|"interrupted"}`.
+- `message.received` — `{session, message, from: "human"|"agent"|"app"|"program"|"remote", call | null, steer}`. session이 메시지를 받음. `steer`는 도는 turn에 끼워 넣은 것.
+- `tool_call.started` — `{session, turn, tool_call, tool}`. `tool`은 tool 이름.
+- `tool_call.ended` — `{session, turn, tool_call, tool, outcome: "ok"|"error"|"denied"|"cancelled"}`.
+- `permission.requested` — `{session, turn, request, tool_call, subject, to_parent}`. `subject`는 허락을 묻는 대상의 이름이고 `to_parent`는 부모 agent에게 간 물음.
+- `permission.resolved` — `{session, request, outcome: "allow"|"reject"|"cancelled"}`.
+- `question.asked` — `{session, turn, question, tool_call, to_parent}`.
+- `question.resolved` — `{session, question, outcome: "submitted"|"cancelled"|"human_message"|"parent_reply"}`.
+- `compact.started` — `{session, turn | null}`. `compact.ended` — `{session, ok}`.
+
+**앱과 release**(`app`은 `app_` id)
+- `app.created`, `app.archived`, `app.deleted` — `{app}`.
+- `app.started`, `app.stopped` — `{app, release, mode: "live"|"preview"}`. 앱 process가 떠서 쓸 수 있음, 멈춤.
+- `app.unavailable` — `{app, release | null, reason}`. 앱이 쓸 수 없게 됨(시작 실패, 반복 crash, 복원 실패). `reason`은 이유 code.
+- `release.prepared` — `{app, release | null, ok}`. release 준비가 끝남(`ok: false`면 실패).
+- `release.activated`, `release.activation_failed` — `{app, release}`.
+- `preview.started`, `preview.ended` — `{app}`. 앱 preview.
+- `app.rewound` — `{app, rewind}`. `rewind`는 되돌림의 id.
+- `activation.consent_requested` — `{app, release}`. 사람의 activation 동의를 기다리기 시작함.
+- `activation.consent_closed` — `{app, release, outcome: "allow"|"reject"|"cancelled"}`.
+- `notice.posted` — `{notice, app | null, kind}`. Inbox에 줄이 올라옴. `kind`는 줄의 종류다.
+- `lophn.updated` — `{from | null, to}`. 새 판으로 lophn이 떴다(Home. `from`은 전 판을 모를 때 null).
+
+**일**(`job`, `job_run`, `instance`, `project`는 id, `command`·`workflow`·`step`은 이름)
+- `job.run_started` — `{job, job_run, action: "agent_run"|"tool_run"|"workflow_start", session | null, instance | null}`.
+- `job.run_ended` — `{job, job_run, state: "done"|"failed"|"cancelled"}`.
+- `job.run_held` — `{job, job_run}`. 놓친 차례가 사람의 결정을 기다림.
+- workflow event는 모두 `{instance, workflow, project, started_by: "user"|"job"|"workflow"|"agent"}`를 싣고 `workspace`는 그 project다.
+  - `workflow.started`, `workflow.escalated`(`+ step | null`), `workflow.human_answered`(`+ step | null`), `workflow.reported`(`+ step`).
+  - `workflow.step_handed` — `+ {step, to: "agent"|"human", session | null}`. step을 agent나 사람에게 넘김.
+  - `workflow.ended` — `+ {outcome: "completed"|"stopped"}`.
+- `project.created`, `project.archived` — `{project}`. project는 지울 수 없어 보관한다.
+- `project_command.changed` — `{project, command | null, change: "added"|"updated"|"removed"|"reordered"|"imported"|"settings"}`. project command 정의의 바뀜.
+- `project_command.started` — `{project, command, run, worktree | null}`.
+- `project_command.ended` — `{project, command, run, status: "succeeded"|"failed"|"stopped"|"timed_out", exit_code | null, ended_by: "process"|"user"|"agent"|"timeout"|"shutdown" | null}`.
+
+**이 컴퓨터의 창**(Home. `workspace.viewed`와 `tab.*`는 그 workspace)
+- `window.opened`, `window.closed`, `window.focused` — `{window}`.
+- `workspace.viewed` — `{window, workspace}`. 창이 보는 workspace가 바뀜.
+- `tab.opened`, `tab.closed` — `{window, tab, kind}`.
+- `presence.away` — `{}`. 앞에 있는 사람의 기기가 하나도 없게 됨. `presence.back` — `{host: "desktop"|"phone"|"computer"}`. 다시 생김.
+  lophn이 막 뜬 뒤 35초 동안은 판정하지 않는다.
+
+**밖**(Home. `machine`은 `mch_` id)
+- `machine.connected`, `machine.disconnected` — `{machine}`. 다른 컴퓨터가 붙고 끊김.
+- `file.received` — `{machine, transfer, files}`. 다른 컴퓨터가 보낸 file이 다 내려옴(`files`는 개수). 이름과 경로는 싣지 않는다.
+- `mail.received` — `{machine, mail, kind: "call"|"reply", session | null}`. 다른 컴퓨터의 agent가 보낸 call이나 답을 받음. `workspace`는 받은 session의 workspace이고 session이 없으면 Home이다.
+- `handoff.received` — `{machine, handoff}`. 다른 컴퓨터가 쓴 handoff 메모가 도착함(`handoff`는 그 session의 이름). `workspace`는 그 폴더를 가진 project이고 없으면 Home이다.
+- `account.state_changed` — `{provider, credential, state: "available"|"rejected"|"usage_wait"|"revoked", reason: "authentication"|"quota"|"plan_access"|"refresh_revoked" | null, until | null}`. 계정의 상태가 바뀜(`until`은 다시 쓸 수 있는 때).
+- `account.activated` — `{kind: "provider"|"harness", provider | null, harness | null, account | null}`. 쓸 계정이 바뀜(`account` null은 사람의 기본 로그인).
+
+아직 내지 않는 것: agent 정의, skill, MCP의 바뀜과 artifact의 생성과 고침. 화면 신호와 쏟아지는 것(쓰는 중인 model 글, 터미널 출력)은 event로 열지 않는다.
+
 ## 요구 permission
```
