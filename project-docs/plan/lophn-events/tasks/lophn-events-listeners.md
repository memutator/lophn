# lophn-events-listeners

듣는 쪽(event로 도는 job, `lophn monitor --event`, flow `onEvent`, 앱 선언의 구독)이 `lophn` source에서 session 5개만 받던 것을 목록 하나(`packages/protocol/events/lophn.ts`)로 바꾼다. 보이는 범위는 event의 scope로 보고, 고리를 끊는 규칙을 workflow event와 job event에도 건다.

- 단위: lophn-events (wave 2)
- 선행: lophn-events-names. 이름 목록, `LISTENABLE_LOPHN_EVENTS`, `lophnEventScope`를 쓴다.
- 소유(이 task만 고친다):
  - `packages/core/events/event-policy.ts`
  - `packages/core/jobs/{events,commands,events_test,commands_test}.ts`
  - `packages/core/main/daemon/wiring/{jobs,jobs_test,waits,waits_test}.ts`
  - `packages/core/workflows/{event-subscriptions,event-subscriptions_test}.ts`
  - `packages/core/main/flow-host/host.ts`
  - `packages/core/lophn-agent/waits/commands.ts`
  - `packages/core/apps/releases/prepare/flow.ts`
  - `packages/cli/commands/{job,wait}.ts`
- 읽을 것:
  - architecture: `project-docs/architecture/job.md`("event로 도는 job"의 때, 보는 범위, 고리), `project-docs/architecture/workflow.md`(`onEvent`, 32·33), `project-docs/architecture/agent-call.md`("기다림" 28a), `project-docs/architecture/event.md`("앱 event"의 안 구독자, 지키는 것 29·32·33)
  - 제품 결정: `project-docs/products/roadmap/plugin.md` 모양 3 "듣기"의 "목록은 하나"와 workflow의 고리 규칙, 이 계획의 `README.md` "정한 것"
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `jobs`, `workflows`, `events`, `app-spi`, `sdk-api`. `project-docs/module-catalog.yaml`의 `packages/core/jobs`, `packages/core/workflows`, `packages/core/events`, `packages/core/main`, `packages/cli`
  - 본보기(code): `allowSessionEvent`·`allowAppEvent`(event-policy), `consider`(jobs/events.ts), `resolveTrigger`(jobs/commands.ts의 `SESSION_EVENTS` 검사), `resolveSpec`(waits/commands.ts), wiring/jobs.ts와 wiring/waits.ts의 `addInternal`, flow-host의 `handleSubscribe`, declaration/value.ts의 구독 검사
- 계약:
  - 쓰는 것: `packages/protocol/events/lophn.ts`의 `LOPHN_EVENTS`, `isLophnEvent`, `LISTENABLE_LOPHN_EVENTS`, `lophnEventScope`, `packages/protocol/lophn-agent/call-policy.ts`의 `mayReachWorkspace`, `jobFireEvent`의 입력 모양(바꾸지 않는다. 새 event의 scope는 payload에서 읽는다)
  - 내놓는 것:
    - job의 때와 monitor의 기다림: `lophn` source는 `LISTENABLE_LOPHN_EVENTS`의 이름만 받고 아니면 `invalid_input`(목록을 글에 싣는다). `to: "app"`인 `call.settled`·`data.changed`는 지금처럼 때가 아니다.
    - flow `onEvent`: `lophn` source의 이름을 같은 목록으로 검사하고(지금은 검사하지 않는다) session이 없는 event도 넘긴다.
    - 앱 선언: `subscriptions[]`의 source가 `lophn`이면 event가 `LOPHN_EVENTS`의 이름이어야 한다(`to: "app"` 포함). 아니면 release 검사에서 거절한다.
    - 보이는 범위: 모든 `lophn` event를 구독자의 workspace(job은 만든 workspace, wait는 그 session의 workspace, flow는 그 project)에서 `mayReachWorkspace(구독자, lophnEventScope(event, payload))`로 본다.
    - 고리: payload에 `session`이 있으면 지금 session event 규칙(사람이 연 session만, job run이 연 session 제외, wait는 자기 session 제외). workflow event는 사람이 연 instance(`started_by`가 `user`)의 것만 job과 flow에 가고, flow는 자기 instance와 그 인과 사슬의 것을 받지 않는다(`workflow.md` 33을 이 event에 건다). job event는 그 job 자신의 것을 받지 않는다. 그 밖에는 지금처럼 최소 간격과 `busy`가 막는다.
    - CLI 도움말(`lophn job`, `lophn monitor`)이 session 다섯 대신 목록을 가리킨다.

## 할 일

1. `packages/core/events/event-policy.ts`: `allowSessionEvent`와 `SessionEventPolicyInput`을 지우고 `allowLophnEvent(input: LophnEventPolicyInput): boolean`을 둔다. 근거: 계약 "보이는 범위"와 "고리", `job.md` "event로 도는 job"의 보는 범위와 고리, `workflow.md` 33, `plugin.md` 모양 3의 workflow 단락.
   - 입력: `subscriberWorkspace`, `event`, `payload`, `session: { id, driven? } | null`(payload의 `session`), `reaches`, `isDrivenSession?`, `excludedInstance?`(flow의 instance), `excludedJob?`(job 자신).
   - 판정 순서: (1) `reaches(subscriberWorkspace, lophnEventScope(event, payload))`가 false면 거절. (2) `workflow.`로 시작하면 `payload.started_by === "user"`이고 `payload.instance !== excludedInstance`일 때만 넘긴다. (3) `job.`으로 시작하면 `payload.job !== excludedJob`일 때만 넘긴다. (4) 그 밖에 `session`이 있으면 지금 `allowSessionEvent`의 driven 검사(`driven`, `isDrivenSession`)를 그대로 건다. (5) 넘긴다.
   - `allowAppEvent`는 그대로 둔다.
2. `packages/core/jobs/commands.ts`의 `resolveTrigger`: `SESSION_EVENTS` 검사를 `LISTENABLE_LOPHN_EVENTS`로 바꾸고 글을 `lophn events a job can use: ${LISTENABLE_LOPHN_EVENTS.join(", ")}`로 한다. `SESSION_EVENTS` import와 위 주석의 "session event만"을 고친다. 근거: 계약 "job의 때와 monitor의 기다림".
3. `packages/core/jobs/events.ts`의 `consider`: `trigger.app === null` 갈래가 `allowLophnEvent`를 부른다(`event: event.event`, `payload: event.payload`, `session`은 `input.session`의 id, `excludedJob: job.id`, `isDrivenSession`은 지금 것 그대로). scope는 payload에서 읽고 `input.session.workspace`는 쓰지 않는다. `jobFireEvent`의 입력 모양은 바꾸지 않는다.
4. `packages/core/main/daemon/wiring/jobs.ts`의 `addInternal`: `registry.hasSessionSubscribers()`를 `hasLophnSubscribers()`로, `dispatchSessionEvent`를 `dispatchLophnEvent`로 바꾼다. payload에서 `session`을 뽑는 지금 코드는 그대로 둔다(session이 없는 event는 `session: null`).
5. `packages/core/workflows/event-subscriptions.ts`: `FlowEventSource`의 `{ kind: "session" }`을 `{ kind: "lophn"; workspace? }`로, `hasSessionSubscribers`를 `hasLophnSubscribers`로, `dispatchSessionEvent`·`FlowSessionEventInput`을 `dispatchLophnEvent`·`FlowLophnEventInput`으로 바꾼다. 판정은 `allowLophnEvent`(`subscriberWorkspace`는 `{ kind: "project", id: entry.project }`, `excludedInstance: entry.instance`)이고, 구독의 `workspace` 거르기(`matchesSessionWorkspace`)는 session의 workspace가 아니라 `lophnEventScope(event, payload)`에 건다. 근거: 계약 "flow `onEvent`", `workflow.md` 32·33.
6. `packages/core/main/flow-host/host.ts`의 `handleSubscribe`: source가 `lophn`이면 `request.event`가 `LISTENABLE_LOPHN_EVENTS`에 없을 때 `failure("invalid_input", "lophn events a flow can use: …")`로 돌려준다(지금은 검사하지 않는다). 구독 source는 `{ kind: "lophn", … }`이다.
7. `packages/core/lophn-agent/waits/commands.ts`의 `resolveSpec`: `SESSION_EVENTS` 검사를 `LISTENABLE_LOPHN_EVENTS`로 바꾸고 글을 `lophn events you can wait for: …`로 한다. 근거: `agent-call.md` 28a(보이는 범위는 job의 규칙과 같다).
8. `packages/core/main/daemon/wiring/waits.ts`의 `addInternal` deliver: `lophn` 갈래의 `mayReachWorkspace` 대상을 `line.workspace`에서 `lophnEventScope(event.event, event.payload)`로 바꾼다. 자기 session 빼기(`line.session === wait.session`)는 그대로다. workflow·job 규칙은 걸지 않는다(계약은 그 둘을 job과 flow에만 건다).
9. 앱 선언의 `lophn` 구독 검사는 release 준비에 둔다: `packages/core/apps/releases/prepare/flow.ts`에서 선언을 읽은 뒤(icon 검사 옆) `subscriptions[]` 가운데 `source`가 `lophn`인데 `isLophnEvent(event)`가 false인 것이 있으면 `fail("subscription lophn/<event> is not an event lophn publishes: <LOPHN_EVENT_NAMES>")`로 거절한다. 이 file은 소유 밖이라 이 한 자리만 고치고 "넘길 줄"에 적는다. `packages/protocol/apps/declaration/{value,validate_test}.ts`는 고치지 않는다(아래 정한 것). 근거: 계약 "앱 선언".
10. CLI 도움말: `packages/cli/commands/job.ts`의 trigger 글에서 `(session.started, …, session.ended; session events are only for sessions this workspace may call)`를 `LISTENABLE_LOPHN_EVENTS.join(", ")`로 만든 목록과 보이는 범위 한 마디(이 workspace가 call로 닿는 workspace의 것, 컴퓨터 전체의 일은 Home)로 바꾸고, 끝 문장 "does not fire again for the sessions it opens itself"에 자기 job event와 사람이 시작하지 않은 workflow instance의 event도 열지 않는다는 것을 더한다. `packages/cli/commands/wait.ts`의 `--event` 글("or a lophn session event such as lophn/session.ended")도 같은 목록을 가리킨다. 근거: 계약 "CLI 도움말".
11. test: `packages/core/jobs/events_test.ts`와 `packages/core/workflows/event-subscriptions_test.ts`의 있는 test를 새 이름과 판정에 맞춘다(`fire` helper가 payload를 받게 하고 session event의 payload에 `workspace`를 싣는다). 아래 "끝남"의 위험 test를 있는 test의 표에 더한다. 새 test file은 만들지 않는다. `commands_test.ts`, `wiring/jobs_test.ts`, `wiring/waits_test.ts`는 깨질 때만 고친다.

`project-docs/flows/`: route, CLI 명령, tool, test file을 더하거나 지우지 않는다. 바뀐 갈래는 보고에 적고 lead가 고친다.

정한 것:

- 고리 규칙은 event 이름의 갈래로 먼저 가른다(`workflow.*`, `job.*`, 그 밖에 session이 있는 것): `job.run_started`와 `workflow.step_handed`의 `session`은 늘 job과 workflow가 연 session이라 session 규칙을 먼저 걸면 그 event가 job과 flow에 영영 가지 않는다.
- 보이는 범위는 session event를 포함한 모든 `lophn` event에서 payload의 scope(`lophnEventScope`)로 본다: 계약의 "새 event의 scope는 payload에서 읽는다"를 지금 다섯에도 걸어 규칙을 하나로 둔다(`sessionInfoSchema`의 `workspace`가 지금 쓰는 값과 같다).
- 앱 선언의 이름 검사는 `value.ts`가 아니라 release 준비에서 한다: `value.ts`는 zod 없는 선언 정본이라 목록 file을 import하지 못하고(`tools/deps-declaration.ts`의 `declaration-pure`), `@lophn/declaration` 설치 사본에 vendor되어 고치면 SDK bytes와 봉인한 release의 다시 검사(`extract-child.ts`)가 바뀐다.
- CLI 도움말의 목록은 `LISTENABLE_LOPHN_EVENTS`를 이어 붙여 만든다: 목록 file과 어긋나지 않는다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test(있는 test의 표에 더한다):
  - `events_test.ts`: "job은 닿지 못하는 workspace의 `lophn` event, 자기의 `job.*` event, 사람이 시작하지 않은 instance의 `workflow.*` event, 사람이 열지 않은 session의 `turn.*` event로 열리지 않고, 사람이 연 session, 사람이 시작한 instance, 다른 job의 event로는 열린다"(고리가 새면 job이 사람 없이 agent를 끝없이 부르고, 범위가 새면 private workspace의 일이 다른 workspace의 job에 간다).
  - `events_test.ts`의 때 검사 test: "event 때는 `LISTENABLE_LOPHN_EVENTS`의 이름만 받고 `call.settled`와 목록에 없는 이름은 `invalid_input`이다".
  - `event-subscriptions_test.ts`: "flow는 자기 instance와 사람이 시작하지 않은 instance의 `workflow.*` event, 닿지 못하는 workspace의 `lophn` event를 받지 않는다".
- 남지 않음: `grep -rn "allowSessionEvent\|SessionEventPolicyInput\|hasSessionSubscribers\|dispatchSessionEvent\|FlowSessionEventInput" packages tools tests`가 0줄이다. `grep -rn "SESSION_EVENTS" packages/core packages/cli tests`가 0줄이다(protocol의 정의와 `@lophn/agent`의 것은 남는다). `grep -rn 'kind: "session"' packages/core/workflows packages/core/main/flow-host packages/core/main/daemon/wiring/jobs.ts`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고"를 따른다. job의 실패 갈래와 오류 글이 바뀌므로 lead가 `project-docs/flows/`를 고친다(보고에 바뀐 갈래를 적는다).

- 바꾼 file
- 통과한 check와 돌려 본 test file
- 등록할 것: `packages/core/events/mod.ts`의 export(`allowSessionEvent`·`SessionEventPolicyInput`을 빼고 `allowLophnEvent`·`LophnEventPolicyInput`을 더한다)
- 안 쓰게 된 export
- 정한 것
- 넘길 줄
- 바뀐 flow 갈래: `automation.yaml`의 `job-create`(lophn trigger의 이름 검사와 오류 글), `job-event-fire`(받는 이름, scope, 고리), `agents.yaml`의 `wait-create`(lophn 이름 검사), `app-release.yaml`의 `release-prepare`(lophn 구독 이름의 거절), flow `onEvent`의 subscribe 거절(이 갈래를 가진 flow가 없으면 그렇다고 적는다)
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 없으면 "없음"
