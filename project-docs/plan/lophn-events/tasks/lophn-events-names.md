# lophn-events-names

계약 task다. 밖에 내는 `lophn` event의 이름 목록과 payload schema를 한 file에 고정하고, route 정의에 "commit되면 이 event를 낸다"는 `emits` 칸을 `changes` 옆에 더하고, core가 그 선언과 route 밖의 내기를 commit 뒤 앱 event 전달 길로 내는 바닥(모으기, 보이는 범위, 내는 port)을 만든다. wave 2의 내는 task는 이 바닥 위에 선언과 호출만 더한다.

- 단위: lophn-events (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/protocol/events/lophn.ts`
  - `packages/protocol/base/route.ts`
  - `packages/core/storage/ledger/{after-commit,after-commit_test}.ts`
  - `packages/core/server/{dispatch,server}.ts`
  - `packages/core/main/daemon/core.ts`
  - `packages/core/main/daemon/wiring/lophn-events.ts`
  - `tools/check-events.ts`
- 읽을 것:
  - architecture: `project-docs/architecture/event.md`(모델의 "앱 event", 지키는 것 8·17·18·27~38, 결정의 2026-11-14 `changes` 선언), `project-docs/architecture/job.md`("event로 도는 job"의 보는 범위와 고리), `project-docs/architecture/workflow.md`(32·33), `project-docs/architecture/agent-call.md`("기다림" 28a)
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 3 "듣기"와 정한 것 13, 이 계획의 `README.md` "정한 것"
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `core-api`, `app-spi`, `events`, `apps`, `storage`, `server`. `project-docs/module-catalog.yaml`의 `packages/protocol`(`protocol`), `packages/core/storage`, `packages/core/server`, `packages/core/main`
  - 본보기(code): route의 `changes`(`packages/protocol/events/changes.ts`의 `RouteChange`·`resolveChanges`), commit 뒤 모으기(`packages/core/storage/ledger/after-commit.ts`의 `declared`, `STATE_CHANGED_TOPIC`), memory route의 내기(`packages/core/server/dispatch.ts`의 `changed`), core event 내기(`packages/core/main/daemon/wiring/session-lifecycle.ts`의 `emit`, `packages/core/apps/events/publish.ts`의 `createEventDelivery`), 보이는 범위(`packages/protocol/lophn-agent/call-policy.ts`의 `mayReachWorkspace`), check 본보기(`tools/check-reads.ts`)
- 계약:
  - 쓰는 것: `packages/core/apps/events/publish.ts`의 `EventDelivery.publish`·`hasSubscribers`(바꾸지 않는다), `packages/protocol/lophn-agent/call-policy.ts`의 `mayReachWorkspace`, `packages/protocol/lophn-agent/workspaces.ts`의 `workspaceOutputSchema`, 지금 있는 core event의 이름과 schema(`SESSION_EVENTS`·`sessionInfoSchema`는 `packages/protocol/lophn-agent/session-lifecycle.ts`, `WORKTREE_CHANGED_EVENT`·`worktreeChangedPayloadSchema`·`APP_DATA_CHANGED_EVENT`·`dataChangedPayloadSchema`는 `packages/protocol/apps/events.ts`, `APP_CALL_SETTLED_EVENT`·`callSettledPayloadSchema`는 `packages/protocol/lophn-agent/app-calls.ts`)
  - 내놓는 것: 아래 "목록 file", "route 칸", "core의 내는 길", "check", "event 목록". 다른 task는 이 모양에 기댄다. 고쳐야 하면 고치지 말고 보고의 "계약 바꾸기 요청"에 적는다.

### 목록 file: `packages/protocol/events/lophn.ts`

듣는 쪽 다섯(앱 선언의 구독, 앱 화면 `useEvent`, event로 도는 job, `lophn monitor --event`, flow `onEvent`, 그리고 뒤에 계획 `plugin`의 기계가 가진 plugin)이 검사에 쓰는 목록은 이 file 하나다.

```ts
type LophnEventSpec = {
  payload: z.ZodType;          // 새 event는 z.strictObject
  // reach: 그 event의 workspace에 call 정책으로 닿는 구독자 모두(session.*와 같다).
  // app: 한 앱에만 간다(call.settled, data.changed). job·monitor·flow의 때가 아니다.
  to: "reach" | "app";
  // route: 어느 route 정의의 `emits`가 낸다(check가 본다). core: route 밖에서 core가 낸다.
  from: "route" | "core";
  // 보이는 범위를 정하는 workspace. 없으면 payload.workspace다. null은 Home(기계 전체의 일도 Home으로 본다).
  scope?: (payload: never) => Workspace | null;
};
export const LOPHN_EVENTS = { "<name>": {...}, ... } satisfies Record<string, LophnEventSpec>;
export type LophnEventName = keyof typeof LOPHN_EVENTS;
export const LOPHN_EVENT_NAMES: readonly LophnEventName[];
export type LophnEventPayload<E extends LophnEventName> = z.infer<(typeof LOPHN_EVENTS)[E]["payload"]>;
export function isLophnEvent(name: string): name is LophnEventName;
// to가 reach인 event의 보이는 범위. 구독자(job·wait·flow·앱)의 workspace에서 mayReachWorkspace로 본다.
export function lophnEventScope(event: LophnEventName, payload: unknown): Workspace | null;
// job·monitor·flow가 때로 받을 수 있는 이름(to가 reach인 것). 오류 글에 목록으로 싣는다.
export const LISTENABLE_LOPHN_EVENTS: readonly LophnEventName[];
export type RouteEmit<I = unknown, O = unknown> = {
  [E in LophnEventName]: { event: E; payload(input: I, output: O): LophnEventPayload<E> | null };
}[LophnEventName];
```

새 event의 payload에는 늘 `workspace: workspaceOutputSchema.nullable()`이 있다(`{kind: "project" | "app", id}`, null은 Home이거나 기계 전체의 일). 아래 목록의 `workspace`는 이것이다.

### route 칸

- `packages/protocol/base/route.ts`의 `RouteBase`에 `emits?: readonly RouteEmit[]`를 더한다. `defineCommand`, `defineMemory`, `defineUpload`의 option이 `emits?: readonly RouteEmit<z.output<I>, z.output<O>>[]`를 받는다(`changes`의 `Changes<I, O>`와 같은 꼴). `defineRead`와 `defineFile`은 받지 않는다(상태를 바꾸지 않는다).
- `payload(input, output)`가 null이면 이번에는 내지 않는다. 한 route가 결과에 따라 다른 event를 내거나(예: `ApplyWorkflowChange`의 change 종류) 내지 않을 수 있게 한다.
- `route.ts`는 `RouteEmit`을 `import type`으로만 가져온다(지금 `changes.ts`를 type으로 가져오는 것과 같다).

### core의 내는 길

- command: `createAfterCommitCollector`의 `declared`가 handler 성공 때 `changes`와 같이 `emits`를 입력·결과로 풀어 topic `LOPHN_EVENT_TOPIC`(`"ledger.lophn-event"`, data `{event, payload}`)으로 쌓는다. null은 쌓지 않는다. `tx.call`로 돈 command의 것도 쌓이고, 되돌아간 tx와 replay된 결과는 싣지 않는다(지키는 것 8·17과 같다).
- command 안에서 route 입력·결과로 모르는 것을 내야 할 때: `lophnEvent(tx, event, payload)`(같은 file, 같은 topic). 예: job의 놓친 차례(`packages/core/jobs/ports.ts`의 `jobHeld`), notice(`packages/core/apps/notices/commands.ts`).
- memory·upload route: `dispatch.ts`가 handler 성공 뒤 `changed`와 같은 자리에서 `emits`를 풀어 낸다.
- main thread: wiring `lophn-events`가 commit된 결과의 `LOPHN_EVENT_TOPIC`을 받아 내고, route 밖(Bus의 agent event, host link, presence, 연결 상태, process 끝)에서 내는 곳에 port `ctx.lophnEvents`를 준다.

```ts
export type LophnEvents = {
  // 기다리지 않는다. 실패는 log 한 줄이다(지키는 것 11: 내기 실패로 command가 실패하지 않는다).
  publish<E extends LophnEventName>(event: E, payload: LophnEventPayload<E>): void;
};
```

- `publish`는 (1) `ctx.eventDelivery.hasSubscribers("lophn")`가 false면 아무것도 하지 않는다(지키는 것 33: 듣는 쪽이 없으면 내지도 기록하지도 않는다), (2) payload가 목록의 schema에 맞지 않으면 내지 않고 warn log(`lophn_event_invalid`, event 이름만)를 남긴다, (3) `eventDelivery.publish({publisher: "lophn", release: null, source: "lophn", event, payload, chain: [], parent: null, audience})`로 낸다. `audience`는 `to: "reach"`면 `(app) => mayReachWorkspace(policy, {kind: "app", id: app}, lophnEventScope(event, payload))`다(지금 `session.*`의 `visibleTo`와 같은 규칙). `to: "app"`인 event는 이 port로 내지 않는다(지금 내는 곳이 그 앱 하나를 audience로 준다).
- 안 구독자(job, wait, flow)는 지금처럼 audience와 상관없이 모든 event를 받고 보이는 범위는 받는 쪽이 `lophnEventScope`로 본다(`lophn-events-listeners`).

### check: `tools/check-events.ts`

- `from: "route"`인 이름마다 그것을 `emits`에 적은 route가 protocol에 하나 이상 있어야 한다(`tools/check-reads.ts`처럼 protocol의 route를 모아 본다). 없으면 실패하고 이름을 낸다.
- wave 2가 끝나기 전에는 실패한다. `tools/check.ts`에 거는 것은 lead가 wave 2가 다 merge된 뒤 한다.

### event 목록

이름은 `<대상>.<일어난 일>`이고 소문자, 칸 안은 `_`다. 각 줄은 이름, payload, `from`이다. 보이는 범위는 따로 적지 않으면 `to: "reach"`, scope는 payload의 `workspace`다.

지금 있는 것(이름과 payload를 바꾸지 않고 목록에 올린다):

- `session.started|running|waiting|idle|ended`: `sessionInfoSchema`, core. scope는 `workspace`.
- `worktree.changed`: `worktreeChangedPayloadSchema`, core. scope는 `{kind: "project", id: projectId}`.
- `call.settled`: `callSettledPayloadSchema`, core, `to: "app"`.
- `data.changed`: `dataChangedPayloadSchema`, core, `to: "app"`.

`lophn-events-conversation`이 낸다(lophn·harness runtime의 session. 모두 core: Bus의 agent event를 옮긴다):

- `turn.started`: `{session: ses, turn: trn, workspace}`
- `turn.ended`: `{session, turn, outcome: "completed" | "failed" | "interrupted", workspace}`
- `message.received`: `{session, message: msg, from: "human" | "agent" | "app" | "program" | "remote", call: cal | null, steer: boolean, workspace}`
- `tool_call.started`: `{session, turn, tool_call: tcl, tool: string, workspace}`. `tool`은 tool 이름이다(입력은 싣지 않는다).
- `tool_call.ended`: `{session, turn, tool_call, tool: string, outcome: "ok" | "error" | "denied" | "cancelled", workspace}`
- `permission.requested`: `{session, turn, request: apr, tool_call, subject: string, to_parent: boolean, workspace}`. `subject`는 `turnRequestSchema`의 `subject.kind`다.
- `permission.resolved`: `{session, request, outcome: "allow" | "reject" | "cancelled", workspace}`
- `question.asked`: `{session, turn, question: qgr, tool_call, to_parent: boolean, workspace}`
- `question.resolved`: `{session, question, outcome: "submitted" | "cancelled" | "human_message" | "parent_reply", workspace}`
- `compact.started`: `{session, turn: trn | null, workspace}`
- `compact.ended`: `{session, ok: boolean, workspace}`

`lophn-events-apps`가 낸다(앱 event의 workspace는 `{kind: "app", id: app}`):

- `app.created`: `{app, workspace}`, route `app.create`
- `app.archived`: `{app, workspace}`, route `app.archive`
- `app.deleted`: `{app, workspace}`, route `app.delete`
- `app.started`: `{app, release: rel, mode: "live" | "preview", workspace}`, core(`app.record_started` handler가 기록 event를 남기는 갈래에서 `lophnEvent`. 같은 관측의 재전송은 내지 않는다)
- `app.stopped`: `{app, release, mode, workspace}`, core(`app.record_stopped` handler, 위와 같다)
- `app.unavailable`: `{app, release: rel | null, reason: string, workspace}`, core(`app.record_unavailable` handler, 위와 같다). `reason`은 입력 `reason`의 code다(글은 싣지 않는다).
- `release.prepared`: `{app, release: rel | null, ok: boolean, workspace}`, route `release.prepare`(결과 `status`가 `prepared`면 true. `failed`면 release id가 없어 `release`는 null)
- `release.activated`: `{app, release, workspace}`, core(`activation.complete` handler가 새로 확정하는 갈래에서 `lophnEvent`. 입력·결과에 app이 없고 재전송도 성공한다)
- `release.activation_failed`: `{app, release, workspace}`, core(`activation.fail` handler, 위와 같다)
- `preview.started`: `{app, workspace}`, route `app.record_preview`(ready)
- `preview.ended`: `{app, workspace}`, route `app.record_preview`(끝)
- `app.rewound`: `{app, rewind: rwd, workspace}`, route `app.rewind`
- `activation.consent_requested`: `{app, release, workspace}`, core(`pushConsentEvent`에서 `lophnEvent`)
- `activation.consent_closed`: `{app, release, outcome: "allow" | "reject" | "cancelled", workspace}`, core(`pushConsentEvent`에서 `lophnEvent`. `cancelled`는 `activation.start`가 닫는 대기 줄마다다)
- `notice.posted`: `{notice: ntc, app: app | null, kind: string, workspace}`, core(`lophnEvent`). `kind`는 notice의 종류 code다. 앱 notice는 그 앱 workspace, core notice는 null.
- `lophn.updated`: `{from: string | null, to: string, workspace: null}`, route `notices.observe_version`(결과 `changed`일 때)

`lophn-events-work`가 낸다:

- `job.run_started`: `{job, job_run: jbr, action: "agent_run" | "tool_run" | "workflow_start", session: ses | null, instance: wfi | null, workspace}`, core(`job_run.started` handler에서 `lophnEvent`. 결과에 action과 job의 workspace가 없다). workspace는 job을 만든 workspace다(Home이면 null).
- `job.run_ended`: `{job, job_run, state: "done" | "failed" | "cancelled", workspace}`, core(`job_run.ended` handler에서 `lophnEvent`)
- `job.run_held`: `{job, job_run, workspace}`, core(`jobHeld`에서 `lophnEvent`)
- `workflow.started`: `{instance: wfi, workflow: string, project: prj, started_by: "user" | "job" | "workflow" | "agent", workspace}`, route `CreateWorkflowInstance`. workspace는 `{kind: "project", id: project}`. `workflow`는 정의 이름(slug)이다.
- `workflow.step_handed`: `{instance, workflow, project, step: string, to: "agent" | "human", session: ses | null, started_by, workspace}`, core(workflow command의 넘기기마다 `lophnEvent`. 한 command가 여럿을 넘긴다)
- `workflow.escalated`: `{instance, workflow, project, step: string | null, started_by, workspace}`, route `ApplyWorkflowChange`(change `escalated`)
- `workflow.human_answered`: `{instance, workflow, project, step: string | null, started_by, workspace}`, core(사람 task가 완료된 때 `lophnEvent`: YAML `assignee.human` task의 report, flow `human()` checkpoint의 완료)
- `workflow.reported`: `{instance, workflow, project, step: string, started_by, workspace}`, route `ApplyWorkflowChange`(change `report`)
- `workflow.ended`: `{instance, workflow, project, outcome: "completed" | "stopped", started_by, workspace}`, core(저장 상태가 `running → ended`(completed)나 `stopped`로 바뀐 command에서 `lophnEvent`. 앞 상태는 입력·결과에 없다)
- `project.created`: `{project, workspace}`, route `project.create`. `project.add`와 `project.clone`은 core 안에서 이 command를 부르므로 따로 내지 않는다
- `project.archived`: `{project, workspace}`, route `project.archive`
- `project_command.changed`: `{project, command: string | null, change: "added" | "updated" | "removed" | "reordered" | "imported" | "settings", workspace}`, route(`ProjectCommands*`의 add·update·remove·reorder·import·set_settings)
- `project_command.started`: `{project, command: string, run: pcr, worktree: wkt | null, workspace}`, core(project command runtime이 터미널을 연 뒤. `wait: true`면 route가 실행 끝 뒤에 답한다)
- `project_command.ended`: `{project, command, run, status: "succeeded" | "failed" | "stopped" | "timed_out", exit_code: number | null, ended_by: "process" | "user" | "agent" | "timeout" | "shutdown" | null, workspace}`, core(같은 runtime이 실행을 끝 상태로 바꾼 뒤)
- 내는 곳만 옮기는 것: `worktree.changed`(위, 보이는 범위가 scope 규칙을 따른다)

`lophn-events-window`가 낸다(모두 core, 이 컴퓨터의 창):

- `window.opened`: `{window: string, workspace: null}`. `window`는 shell이 정한 창 id다.
- `window.closed`: `{window, workspace: null}`
- `window.focused`: `{window, workspace: null}`
- `workspace.viewed`: `{window, workspace}`. focus를 가진 창이 보는 workspace가 바뀌었다. workspace가 보는 곳이고 scope다(Home이면 null).
- `tab.opened`: `{window, tab: string, kind: string, workspace}`. `kind`는 탭 kind 이름이다.
- `tab.closed`: `{window, tab, kind, workspace}`
- `presence.away`: `{workspace: null}`. 앞에 있는 host가 하나도 없게 되었다(`architecture/attention.md`의 "앞에 있다").
- `presence.back`: `{host: "desktop" | "phone" | "computer", workspace: null}`. 앞에 있는 host가 없다가 생겼다.

`lophn-events-outside`가 낸다:

- `machine.connected`: `{machine: mch, workspace: null}`, core
- `machine.disconnected`: `{machine, workspace: null}`, core
- `file.received`: `{machine, transfer: trf, files: number, workspace: null}`, core. `machine`은 보낸 컴퓨터, `files`는 file 수다(이름과 note는 싣지 않는다).
- `mail.received`: `{machine, mail: mal, kind: "call" | "reply", session: ses | null, workspace}`, core. workspace는 받은 session의 workspace(없으면 null).
- `handoff.received`: `{machine, handoff: string, workspace}`, core. workspace는 그 handoff가 가리키는 project(없으면 null).
- `account.state_changed`: `{provider: string, credential: crd, state: "available" | "rejected" | "usage_wait" | "revoked", reason: "authentication" | "quota" | "plan_access" | "refresh_revoked" | null, until: string | null, workspace: null}`, route(`RecordProviderAvailability` 등 credential 상태를 바꾸는 command)
- `account.activated`: `{kind: "provider" | "harness", provider: string | null, harness: string | null, account: string | null, workspace: null}`, route `ActivateProviderCredential`·`UseHarnessAccount`. `account`는 `crd_`나 `hac_`이고 null은 사람의 기본 로그인이다.

### 정한 것

- 이름은 `session.started`와 같은 꼴(점으로 가른 소문자, 칸 안은 `_`)로 한다: 지금 이름과 같은 꼴이고 `toolNameSchema`와 handler 이름 `on.lophn.<event>`에 그대로 맞는다.
- 새 payload마다 `workspace`를 싣는다: 보이는 범위를 듣는 쪽 다섯이 조회 없이 같은 규칙(`mayReachWorkspace`)으로 본다. 기계 전체의 일(창, 연결, 계정, 판)은 Home으로 둔다: private workspace는 Home에 닿지 못하므로 `session.*`처럼 private에서는 안 보인다.
- payload는 id, 종류 enum, 작은 수(`exit_code`, `files`, `ok`)만 싣고 strictObject다: roadmap의 "id와 종류만"이고, 제목·메시지·tool 입력·명령 줄·터미널 출력·file 이름·note는 허락된 read로 읽는다.
- 지금 있는 네 갈래(`session.*`, `worktree.changed`, `call.settled`, `data.changed`)는 이름과 payload를 그대로 둔다: 앱과 SDK(`useSessions`, `useWorktrees`, `useCalls`)가 기대고 있고 roadmap은 이것을 바꾸라고 하지 않는다. `worktree.changed`의 보이는 범위만 scope 규칙을 따르게 한다(지금은 모든 앱에 간다).
- route 선언 칸 이름은 `emits`이고 항목이 `{event, payload(input, output) | null}`이다: `changes`와 같은 꼴이라 commit 뒤 모으는 자리를 같이 쓰고, null로 한 route가 종류마다 내거나 건너뛴다.
- 목록 항목에 `from`을 둔다: route 선언이 빠진 것을 check가 잡게 하면서 wave 2가 공유 목록 file을 고치지 않게 한다.
- `call.settled`·`data.changed`는 `to: "app"`이다: 지금처럼 한 앱에만 가는 event라 job·monitor·flow의 때가 아니다(`job.md`가 `call.settled`를 이미 거절한다).
- 새 event는 다른 컴퓨터와 폰에 가지 않는다: `event.md` 36이 core event를 내주지 않고, 기기 목록(`REMOTE_ALLOWED_EVENTS`)과 컴퓨터 목록(`REMOTE_COMPUTER_EVENTS`)을 넓힐 요구가 없다.
- 대화 event는 ledger의 session(lophn, harness runtime)만 낸다. 터미널 탭의 coding agent는 지금처럼 `session.*`만 낸다: hook 신호에 turn·tool call id가 없고 `session.running|waiting|idle`이 이미 그 시작과 끝을 알린다.
- 열지 않는 것: 화면 신호(`StateChanged`, `AcpUpdated`, `AppViewChanged`, `AppViewEvent`, `AppSyncChanged`, `AppEventPublished`, `TerminalScreenChanged`, `PageViewChanged`, `TabShowRequested`, `TerminalRuntimeChanged`), 쏟아지는 것(`ModelOutputStreamed`, `TerminalOutputAppended`), 글을 싣거나 화면용인 agent event(`MessageRecorded`, `MessageSteered`, `MessageRemoved`, `ShellRan`, `TurnResumed`, `PermissionDenied`): roadmap의 세 규칙과 "열 갈래"에 없는 것이다.
- project의 "지움"은 `project.archived`다: project에는 지우는 route가 없고 보관이 지금의 지움이다. 앱의 지움은 route 이름대로 `app.deleted`다.
- "lophn의 새 판"은 `lophn.updated`(core가 새 판으로 켜졌다)다: core가 아는 것은 `notices.observe_version`의 판 바뀜뿐이고 새 판이 나왔는지 묻는 길은 없다.
- 받은 mail은 `call`과 `reply`만 낸다: `cancel`·`state`는 이미 있는 call의 진행이라 그 call 쪽이 안다.
- workflow event에 `started_by`를 싣는다: 고리를 끊는 규칙(`lophn-events-listeners`)이 조회 없이 "사람이 연 instance인가"를 본다.

## 할 일

1. `packages/protocol/events/lophn.ts`를 새로 만든다. 근거: 이 brief의 "목록 file"과 "event 목록", `plugin.md` 모양 3 "듣기"의 세 규칙, `event.md` 지키는 것 33.
   - 위 "목록 file"의 code block에 있는 것(`LophnEventSpec`, `LOPHN_EVENTS`, `LophnEventName`, `LOPHN_EVENT_NAMES`, `LophnEventPayload`, `isLophnEvent`, `lophnEventScope`, `LISTENABLE_LOPHN_EVENTS`, `RouteEmit`)과 "core의 내는 길"의 `LophnEvents` type을 그 모양 그대로 export한다.
   - `LOPHN_EVENTS`에 "event 목록"의 줄을 하나도 빼지 않고 싣는다. 지금 있는 넷은 "쓰는 것"의 schema를 import해 쓴다: `SESSION_EVENTS` 다섯은 `sessionInfoSchema`, `WORKTREE_CHANGED_EVENT`는 `scope: (p) => ({ kind: "project", id: p.projectId })`, `APP_CALL_SETTLED_EVENT`와 `APP_DATA_CHANGED_EVENT`는 `to: "app"`. 넷 모두 `from: "core"`다.
   - 새 event의 payload는 `z.strictObject`다. id 칸은 `idSchema("<prefix>")`(`packages/protocol/base/ids.ts`. 목록이 쓰는 prefix는 모두 `ID_PREFIXES`에 있다), `workspace`는 `workspaceOutputSchema.nullable()`, 이름·종류 code 칸(`tool`, `subject`, `reason`, `kind`, `step`, `workflow`, `command`, `window`, `tab`, `handoff`, `provider`, `harness`, 판의 `from`·`to`)은 `z.string().min(1)`, enum은 목록에 적힌 값 그대로다. `exit_code`·`files`는 정수다.
   - `isLophnEvent`는 `Object.hasOwn(LOPHN_EVENTS, name)`이다. `LISTENABLE_LOPHN_EVENTS`는 `to: "reach"`인 이름이다. `lophnEventScope`는 `to: "app"`이면 null, `scope`가 있으면 그 값, 없으면 `payload.workspace`다(payload는 내기 전에 schema를 지난 값이다).
   - 같은 file에 `resolveEmits(emits, input, output): { event, payload }[]`를 둔다. 항목마다 `payload(input, output)`를 부르고 null은 뺀다(`changes.ts`의 `resolveChanges`와 같은 자리다).
2. `packages/protocol/base/route.ts`: `RouteBase`에 `emits?: readonly RouteEmit[]`, `Changes`와 같은 꼴의 `Emits<I, O> = readonly RouteEmit<z.output<I>, z.output<O>>[]`를 두고 `defineCommand`·`defineMemory`·`defineUpload`의 option에 `emits?: Emits<I, O>`를 더한다. `defineRead`·`defineFile`은 받지 않는다. `RouteEmit`은 `import type`으로만 가져온다. 근거: "route 칸", `event.md` 결정의 2026-11-14 선언.
3. `packages/core/storage/ledger/after-commit.ts`: 근거 "core의 내는 길" 첫 두 줄, `event.md` 지키는 것 8·17.
   - `export const LOPHN_EVENT_TOPIC = "ledger.lophn-event"`와 `export function lophnEvent<E extends LophnEventName>(tx: Pick<Tx, "port">, event: E, payload: LophnEventPayload<E>): void`(`tx.port(afterCommit).push(LOPHN_EVENT_TOPIC, { event, payload })`).
   - `declared()`는 `changes`와 `emits`가 둘 다 비었을 때만 정의를 그대로 돌려준다. handler가 성공하면 `changes`가 있을 때 지금처럼 `STATE_CHANGED_TOPIC`을, `resolveEmits`가 낸 항목마다 `LOPHN_EVENT_TOPIC`을 쌓는다. 되돌아간 tx와 replay는 `run()`이 지금처럼 버린다.
4. `packages/core/server/dispatch.ts`: `DispatchDeps`에 `lophnEvents?: Pick<LophnEvents, "publish">`를 더하고, `changed()` 옆에 `emitted(deps, route, input, output)`를 두어 `resolveEmits`의 항목마다 `deps.lophnEvents.publish`를 부른다. `upload()`와 `memory()`에서 `changed()`를 부르는 두 자리 바로 뒤에서 부른다. 근거: "core의 내는 길" 셋째 줄, `event.md` 17의 "memory route와 upload는 입구가 handler 성공 뒤에 낸다".
5. `packages/core/server/server.ts`: `startApiServer`의 option에 `lophnEvents?`를 더하고 `bus`를 `DispatchDeps`로 넘기는 두 자리에서 같이 넘긴다.
6. `packages/core/main/daemon/core.ts`: `startApiServer({...})`에 `lophnEvents: { publish: (event, payload) => ctx.peek.lophnEvents?.publish(event, payload) }`를 넘긴다.
7. `packages/core/main/daemon/wiring/lophn-events.ts`를 새로 만든다: `export const lophnEventsWiring: WiringFactory`, 이름 `lophn-events`. 근거: "core의 내는 길"의 `publish` 세 규칙, `event.md` 11·33, 본보기 `session-lifecycle.ts`의 `emit`과 `state-changes.ts`.
   - build에서 `LophnEvents`를 만든다. `publish(event, payload)`는 (1) `ctx.eventDelivery.hasSubscribers("lophn")`가 false면 돌아가고, (2) `LOPHN_EVENTS[event].payload.safeParse`가 실패하면 warn `lophn_event_invalid`(fields는 event 이름만)를 남기고 돌아가고, (3) 계약의 입력으로 `ctx.eventDelivery.publish`를 부르고 기다리지 않는다. `to: "reach"`의 audience는 `(app) => mayReachWorkspace(policy(), { kind: "app", id: app }, lophnEventScope(event, payload))`이고 `policy`는 `ctx.settings.get(callPolicySetting) ?? DEFAULT_CALL_POLICY`다. publish 결과가 실패면 warn `lophn_event_publish_failed`(event 이름과 오류 code)다.
   - `ctx.provide("lophnEvents", events)`를 하고 `writer: (inner) => withAfterCommit(inner, apply, ctx.telemetry.logger)`를 돌려준다. `apply`는 `LOPHN_EVENT_TOPIC`인 action마다 `events.publish(data.event, data.payload)`다.
8. `tools/check-events.ts`를 새로 만든다(본보기 `tools/check-reads.ts`의 route 모으기). protocol의 모든 route에서 `emits`의 `event`를 모으고, `LOPHN_EVENTS`에서 `from: "route"`인데 모은 것에 없는 이름마다 `<name>: from route but no route emits it`을 찍고 exit 1, 없으면 `events: <n> route events ok`를 찍는다. `tools/check.ts`에는 걸지 않는다. 근거: "check".
9. `packages/core/storage/ledger/after-commit_test.ts`: 있는 두 test를 넓힌다. `inner` route에 `emits`(payload가 null을 내는 갈래 하나 포함)를 더하고, 첫 test는 `tx.call`로 돈 command의 `LOPHN_EVENT_TOPIC`이 실리고 null 항목은 없음을, 둘째 test는 되돌아간 tx의 것이 다음 commit에 없음을 본다. 새 test file은 만들지 않는다.

`project-docs/flows/`: route, CLI 명령, tool, test file을 더하거나 지우지 않으므로 고칠 줄이 없다.

정한 것:

- `resolveEmits`와 `LophnEvents` type을 protocol의 목록 file에 둔다: writer Worker(after-commit), `core/server`(dispatch), lead의 `context.ts`가 한 정의를 쓰고 `core/server`가 `core/main`을 import하지 않는다.
- core.ts는 server에 `ctx.peek.lophnEvents`를 부를 때 읽는 wrapper를 넘긴다: lead가 `WIRINGS`에 `lophn-events`를 걸기 전에도 core가 뜨고(`ctx.lophnEvents`는 없으면 던진다) 기동 순서에 기대지 않는다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "되돌아간 tx에서 돈 command(`tx.call` 안에서 돈 것 포함)의 `emits`는 commit 결과에 실리지 않는다"(`after-commit_test.ts`의 있는 test에 더한다. 실리면 없던 일로 event job이 돌아 agent를 부른다).
- 남지 않음: 없음(이름을 바꾸거나 지우지 않는다).
- `node tools/check-events.ts`가 exit 1로 끝나고 `from: "route"`인 이름을 모두, 그리고 그것만 찍는다(wave 2 전이라 맞다).
- `grep -rln "emits" packages/protocol --include=*.ts`가 `base/route.ts`와 `events/lophn.ts`만 낸다(route의 선언은 wave 2의 일이다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고"를 따른다. 등록할 것(lead의 file이다. 돌려 보려고 한 줄을 더했으면 그대로 적는다): `packages/protocol/events/mod.ts`에 `lophn.ts` export, `packages/core/storage/ledger/mod.ts`에 `LOPHN_EVENT_TOPIC`·`lophnEvent` export, `packages/core/main/daemon/wiring/context.ts`에 port `lophnEvents`, `packages/core/main/daemon/assembly.ts`의 `WIRINGS`에 `lophn-events` wiring(`eventDelivery`를 내는 apps wiring 뒤), `tools/check.ts`에 `check-events`(wave 2 뒤).

- 바꾼 file
- 통과한 check(`npm run check`, 돌려 본 test file, `node tools/check-events.ts`의 출력 줄 수)
- 등록할 것: 위 목록. `project-docs/flows/tests/core-rest.yaml`의 `after-commit_test.ts` 줄이 새 outcome을 덮게 되면 그 outcome id
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 worker가 정한 것(payload 칸의 type을 목록에서 읽지 못해 고른 것 포함)
- 넘길 줄
- 계약 바꾸기 요청: 목록의 payload가 지금 code의 값(enum, id prefix)과 맞지 않는 곳
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 없으면 "없음"
