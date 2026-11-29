# plugin-events

기계가 가진 plugin의 backend가 `lophn` event를 듣는 길을 단다: 선언한 `subscription`마다 그 event를 backend의 `event` 메시지로 한 번 넘긴다. 전달 약속은 앱 event와 같다(선언한 구독, 한 번 전달, 저장 없음, 놓치면 read로 맞춘다). plugin의 구독도 "듣는 쪽"으로 세어 듣는 쪽이 없는 event는 core가 내지 않는다. 계획 `lophn-events`의 wave 1(`lophn-events-names`: 밖에 내는 이름 목록과 듣는 쪽이 같이 쓰는 목록)이 main에 올라간 뒤에 연다.

- 단위: plugin (wave 3)
- 선행: plugin-body
- 소유(이 task만 고친다):
  - `packages/core/plugins/events/`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `subscription` 기여, backend 메시지 `event`, 실패 place `event:<name>`; `lophn-events-names`가 낸 이름 목록과 payload schema(`packages/protocol/events/`)
  - 계획: `project-docs/plan/lophn-events/README.md`("기계가 가진 plugin이 듣는 길은 계획 `plugin`이 이 목록 위에 단다")
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 3 "듣기"(목록은 하나, payload는 id와 종류만, 보이는 범위), 모양 7의 event 쪽(발행 기록의 닿은 수·못 닿은 수), 정한 것 8·13
  - architecture: `project-docs/architecture/event.md`("앱 event", 지키는 것: 듣는 쪽이 없는 event는 내지 않는다, 비목표: 저장·cursor·replay), `agent-call.md`(event를 듣고 session을 여는 길은 열지 않는다)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `event-stream`, `core`; `project-docs/module-catalog.yaml`의 `packages/core/events`, `packages/core/apps`
  - 본보기(코드): 앱 event 전달 `packages/core/apps/events/publish.ts`, `lophn monitor --event`의 받기 `packages/core/lophn-agent/waits/commands.ts`, job의 때 `packages/core/jobs/commands.ts`
- 계약:
  - 쓰는 것: `PluginHost.list()`·`subscribe`, `PluginBackends.send`, `PluginFailures.record`(`plugin-body`), `lophn-events-names`가 낸 듣는 쪽 등록 길.
  - 내놓는 것: 기계가 가진 plugin이 다섯째 듣는 쪽으로 오른다. 받을 수 없는 이름을 구독한 선언은 그 기여만 `contract`/`declaration_invalid`로 남기고 나머지는 선다.

## 정한 것

- "듣는 쪽 등록 길"은 지금 있는 안 구독자 길 `EventDelivery.addInternal({wantsSource, deliver})`(`packages/core/apps/events/publish.ts`)이다. `lophn-events-names`는 이름 목록과 내는 port만 새로 두고 듣는 쪽 등록은 바꾸지 않는다(그 brief의 "쓰는 것": `EventDelivery`를 바꾸지 않는다). job과 `lophn monitor --event`(`wiring/jobs.ts`, `wiring/waits.ts`)가 쓰는 것과 같은 자리다.
- 받을 수 있는 이름은 `LISTENABLE_LOPHN_EVENTS`(`to: "reach"`)다. `to: "app"`인 `call.settled`·`data.changed`는 앱 하나에만 가는 event라 plugin의 때가 아니다(job·monitor와 같다). source는 `lophn`뿐이다(`subscription` 기여의 칸이 `lophn` event 이름이다).
- 보이는 범위: 기계가 가진 plugin은 workspace가 없으므로 Home에서 본다. `mayReachWorkspace(policy, null, lophnEventScope(event, payload))`가 true일 때만 넘긴다: roadmap 모양 3 "보이는 범위는 지금 `session.*`와 같다(private은 안 보인다)"를 다른 듣는 쪽과 같은 규칙으로 채운다.
- 다른 컴퓨터에서 온 event(`machine`이 있는 것)는 넘기지 않는다: `lophn` event는 컴퓨터를 건너지 않는다(`lophn-events-names` 정한 것, `event.md` 36).
- backend가 돌지 않으면 그 event는 버린다(`PluginBackends.send`가 false). 실패 한 줄도 남기지 않는다: 켜져 있는 동안만 받는다는 약속이고(`event.md` "앱 event"), process가 죽은 일은 `plugin-body`가 이미 남긴다.
- 발행 기록의 닿은 수·못 닿은 수는 바꾸지 않는다: 안 구독자(job, wait)도 세지 않는다(`event.md` "앱 event"의 안 구독자). roadmap 모양 7의 event 쪽은 지금 있는 발행 기록과, 구독 handler가 던진 것(`fail` 메시지 → `plugin`/`handler_threw`, place `event:<name>`, `plugin-body`가 남긴다)으로 채운다.

## 할 일

1. 열기 전에 본다. 계획 `lophn-events`의 wave 1(`lophn-events-names`)이 main에 있는지 본다: `packages/protocol/events/lophn.ts`의 `LOPHN_EVENTS`, `isLophnEvent`, `LISTENABLE_LOPHN_EVENTS`, `lophnEventScope`. 없으면 시작하지 않고 보고한다(이 계획 README "순서", `project-docs/plan/lophn-events/README.md` "다른 계획과"). `plugin-body`(`PluginHost.list()`·`subscribe`, `PluginBackends.send`, `PluginFailures.record`)도 main에 있어야 한다.
2. `packages/core/plugins/events/deliver.ts`(순수 함수, 근거 정한 것, `event.md` 지키는 것 33):
   - `pluginSubscriptions(entries)`: `on`인 plugin의 `subscription` 기여를 `{plugin, sha256, contribution, event}`로 모은다. `event`가 `LISTENABLE_LOPHN_EVENTS`에 없으면 받는 표에 넣지 않고 `invalid`로 따로 낸다.
   - `deliverable(event: EventToDeliver, policy)`: `publisher`와 `source`가 `lophn`이고 `machine`이 없고 이름이 받을 수 있는 것이고 Home에서 보이면 true.
   - `targets(table, event)`: 그 이름을 구독한 `{plugin, contribution}` 목록.
3. `packages/core/plugins/events/mod.ts`: `createPluginEvents({host, backends, failures, delivery: Pick<EventDelivery, "addInternal">, policy: () => CallPolicy, clock})` → `{stop()}`.
   - `host.subscribe`로 목록이 바뀔 때마다 표를 다시 만든다. `invalid`인 구독은 `(plugin, sha256, contribution)`마다 한 번 `failures.record`(`contract`/`declaration_invalid`, place `event:<name>`, message에 받을 수 있는 이름은 목록 `LISTENABLE_LOPHN_EVENTS`라고 적는다)한다. `plugin-body`의 `plugins/status`가 이 실패로 그 기여를 `off`로 보인다. 나머지 기여는 그대로 선다.
   - `delivery.addInternal`: `wantsSource(source)`는 `source === "lophn"`이고 표가 비지 않았을 때 true(plugin의 구독도 듣는 쪽으로 센다: 하나도 없으면 core가 `lophn` event를 내지 않는다). `deliver(event)`는 `deliverable`이 true일 때 대상마다 `backends.send(plugin, {type: "event", subscription: contribution, name: event.event, payload: event.payload, at: clock.now()})`. 기다리지 않고 던지지 않는다(`deliverInternal`이 안 구독자의 오류를 삼키지만 여기서도 막는다).
   - `stop()`은 `addInternal`이 돌려준 푸는 함수와 `host.subscribe`의 푸는 함수를 부른다.
4. 넘길 줄: `packages/core/main/daemon/wiring/plugins.ts`(`plugin-body`의 것)의 start에 `createPluginEvents({host: pluginHost, backends: pluginBackends, failures: pluginFailures, delivery: ctx.eventDelivery, policy: () => ctx.settings.get(callPolicySetting) ?? DEFAULT_CALL_POLICY, clock: ctx.clock})`, `closeIntake`에 `stop()`. call 정책 읽기는 `wiring/waits.ts`와 같다. plugins wiring이 `eventDelivery`를 내는 apps wiring 뒤에 있는지 `assembly.ts`에서 보고, 아니면 보고에 적는다.
5. 위험 test 하나: `packages/core/plugins/events/deliver_test.ts`(`write-test`: 보이는 범위는 권한 경계다. 순수 함수라 subprocess가 없다). 표로 본다: private workspace scope의 event, `to: "app"` 이름(`call.settled`), 다른 컴퓨터에서 온 event, 앱이 낸 event는 넘기지 않고, Home·private 아닌 project의 `session.started`·`turn.ended`는 넘긴다. 받을 수 없는 이름을 구독한 기여는 `invalid`로 나오고 같은 plugin의 다른 구독은 표에 남는다.
6. `project-docs/flows/`를 고친다(`flows` skill: 입구가 없는 동작은 손으로 쓴다).
   - `areas/plugins.yaml`에 flow `plugin-event-deliver`(actor system, `entries: [system:plugin-event-deliver]`; boundary `event-stream`, `core`; code `packages/core/plugins/events/`, `packages/core/apps/events/publish.ts`; steps: 목록이 바뀌면 구독 표를 다시 만든다, 받을 수 없는 이름은 그 기여만 실패로 남긴다, core가 `lophn` event를 내면 보이는 것만 backend에 `event` 메시지로 한 번 넘긴다; outcome `delivered`(observe `process:plugin-backend`), `not-visible`(private·`to: app`·다른 컴퓨터: 넘기지 않음, observe `process:plugin-backend`), `backend-down`(버림), `subscription-invalid`(observe `log:plugins`); `crosses_process: true`; risk `permission`; docs `architecture/event.md`, `products/roadmap/plugin.md`).
   - `areas/plugins.yaml`이 `entries`로 `packages/core/plugins/`를 가지므로 새 entry는 없다. `node tools/flows.ts check`가 `system:` id를 받는지 보고, area의 `owns`에 "plugin event 전달"이 있는지 본다(`plugin-contract`가 둔다).
   - `tests/core-rest.yaml`에 `packages/core/plugins/events/deliver_test.ts`와 `covers: [plugin-event-deliver:delivered, plugin-event-deliver:not-visible, plugin-event-deliver:subscription-invalid]`.
   - `node tools/flows.ts check`.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "기계가 가진 plugin은 private workspace의 event, 앱 하나에만 가는 event, 다른 컴퓨터에서 온 event, 앱이 낸 event를 받지 않고, 받을 수 없는 이름을 구독한 기여만 빠지며 같은 plugin의 다른 구독은 선다."
- `node tools/flows.ts check`가 통과한다.
- 남지 않음: 없음(새 module이다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/core/main/daemon/wiring/plugins.ts`에 구독을 끼우는 줄(넘길 줄), `lophn-events`가 둔 듣는 쪽 목록 file(그 계획의 등록 file이다. 이 task는 목록을 읽기만 하고 고치지 않는다. 고칠 일이 생기면 적는다).
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에 worker가 정한 것
- 넘길 줄: 할 일 4의 줄
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 적어도 이것을 적는다. backend가 다시 뜨는 사이의 event는 잃는다(정한 것, 놓친 것은 read로 맞춘다). event로 session을 여는 길은 열지 않는다(`agent-call.md`): plugin backend는 이 판에서 lophn route를 부르지 못한다.
