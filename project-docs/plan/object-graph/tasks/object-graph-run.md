# object-graph-run

`object-graph-declare`가 고정한 선언을 돌리는 실행을 만든다: 지우기와 보관의 tx 안 처리(정책대로 cascade, 막기, 떼기), commit 뒤 정리와 다시 하기, process 안 표에서 key 빼기, `ObjectRemoved` 내기, 미리 보기.

- 단위: object-graph (wave 0)
- 선행: object-graph-declare. 선언의 꼴과 port 위에 선다. 같은 worker가 이어서 한다.
- 소유(이 task만 고친다):
  - `packages/core/object-graph/` (declare가 만든 `declare.ts`·`ports.ts` 밖의 실행 file과 test: registry, tx 안 실행, commit 뒤 실행, preview, state)
  - `packages/protocol/objects/owned.ts` (`createOwnedTables` 구현)
  - `packages/core/main/daemon/assembly.ts` (`TEAMS`의 object graph 등록 줄과 `WIRINGS`의 `objectGraphWiring` 줄. `stateChangesWiring` 바로 뒤), `packages/core/main/daemon/team-modules.ts` (object graph wiring file 한 줄)
  - `packages/core/main/daemon/wiring/object-graph.ts` (새 file. tx port 등록 `createCoreRegistration`, `objects.remove` handler, main thread wiring: `ctx.objects`를 채우고 `OBJECTS_CHANGED_TOPIC`을 받아 설정 참조·정리·owned 표·신호를 돌린다)
- 추가 소유(lead가 더함. wave 0은 한 줄이라 등록 줄을 이 task가 handler와 같이 고친다): `packages/protocol/events/transient.ts`의 `ObjectRemoved` 정의와 union 줄, `packages/protocol/remote/allowlist.ts`의 `"ObjectRemoved"`, `packages/protocol/registry.ts`의 `OBJECT_ROUTES` 줄, `project-docs/flows/areas/core-platform.yaml`의 flow `object-remove`(lead가 handler 없이 먼저 썼다. `code`, `removed`의 `event:ObjectRemoved`, `unclear`, test `covers`를 실제에 맞춘다).
- 읽을 것:
  - architecture: `project-docs/architecture/layers.md`(port·wiring, 지키는 것 2·8), `event.md`(남지 않는 event와 Bus), `app-call.md` "보관한 앱과 지우기"
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "모양" 2(지우기와 보관, 미리 보기, 신호 하나, process 안에 든 상태), 정한 것 3·5
  - boundary·module: `boundary-catalog.yaml`의 `object-graph`(declare가 더한다), `storage`, `events`, `module-catalog.yaml`의 `packages/core/main`
  - 본보기: `packages/core/storage/ledger/after-commit.ts`(`withAfterCommit`, replay에는 할 일이 없다), `packages/core/storage/ledger/tx-ports.ts`, `packages/core/main/daemon/wiring/agent-delete.ts`(commit 뒤 topic을 writer 앞 처리기가 받는 꼴), `wiring/cascade.ts`의 `CASCADE_DELIVERY_CONTEXT`(core 안 자격)
- 계약:
  - 쓰는 것: `object-graph-declare`의 `packages/protocol/objects/{kinds.ts,owned.ts,routes.ts}`, `packages/core/object-graph/{declare.ts,ports.ts}`, `packages/core/main/daemon/object-declarations.ts`의 `OBJECT_DECLARATIONS`, `wiring/context.ts`의 `objects` 칸, `packages/core/storage/ledger/mod.ts`의 `afterCommit`·`defineTxPort`.
  - 내놓는 것: `objectGraph`·`objectGraphRead` port의 구현(writer Worker의 팀 등록), `ctx.objects`(`ObjectGraphMain`)의 구현, `objects.remove` command의 handler, commit 뒤 `ObjectRemoved` 내기. 꼴은 declare의 것이고 바꾸지 않는다(바꿔야 하면 "계약 바꾸기 요청").
- 등록할 것(lead가 고친다): `project-docs/flows/`(`objects.remove` route의 flow).

## 할 일

`OBJECT_DECLARATIONS`는 아직 비어 있다. 이 task가 끝나도 지금 동작은 바뀌지 않는다(선언을 내는 첫 사용자는 `object-graph-app-delete`다). 아래 file 이름은 이 task가 정한다(정한 것 1).

1. `packages/core/object-graph/registry.ts`: `createObjectRegistry(declarations: readonly ObjectDeclarations[]): Result<ObjectRegistry>`. 근거: 계약 5, roadmap 모양 2 "빠진 선언".
   - 검사(틀리면 `internal`과 틀린 이름을 담은 message): kind는 한 번만 선언된다. `LedgerReference`·`FileReference`·`SettingsReference`의 `name`은 전체에서 하나다. `FileReference`의 `from` kind는 선언돼 있다. `by: "name"`이면 `on_rename`이 있다. `on_delete: "cascade"`이고 `from`이 null이면 `erase`가, `from`이 kind면 그 kind의 선언이 있다. `on_delete: "detach"`면 `detach`가, `on_rename: "follow"`면 `rename`이 있다. `to`의 kind가 선언되지 않은 참조는 받는다(대상이 다음 wave에 선언된다. 지울 수 없는 대상이라 돌 일이 없다).
   - 색인: kind마다 선언과 그 kind를 가리키는 참조를 둘로 나눠 둔다. **남의 참조**는 그 kind를 선언하지 않은 `ObjectDeclarations`의 것이고 `declarations` 순서대로, **자기 참조**는 그 kind를 선언한 `ObjectDeclarations`의 것이다. 한 `ObjectDeclarations` 안에서는 `references` 다음 `files`의 배열 순서다(계약 5). 아래에서 "참조"는 ledger 참조와 file 참조를 함께 말한다. 설정 참조는 `to`마다 선언 순서대로다.
2. `packages/core/object-graph/remove.ts`: `createObjectGraphTx(tx: Tx, registry: ObjectRegistry): ObjectGraphTx`. 근거: roadmap 모양 2 "지우기와 보관", 계약 5의 정책 뜻, 6의 `ObjectGraphTx`, `storage/ledger/after-commit.ts`.
   - `remove(ref)`: kind 선언이 없거나 `lifecycle`에 `"delete"`가 없으면 `invalid_input`, `label(tx.sql, id)`가 null이면 `not_found`. 그다음 두 걸음이다.
     - **걷기**(쓰지 않는다): ref에서 시작해 `on_delete: "block"`인 참조와 `from`이 kind인 `cascade` 참조의 `find`만 부르며 닫힌 집합을 걷는다(본 object는 `kind:id`로 한 번만). `block` 참조의 `find`가 하나라도 내면 그 참조 `name`을 모은다. 모은 것이 있으면 아무것도 쓰지 않고 `conflict`(`details: { reason: "blocked", by: [names] }`)로 끝난다(정한 것 3).
     - **지우기**: object마다 kind의 `prepare`가 있으면 먼저 부르고, 남의 참조 → 자기 참조 순서로 참조를 돌고(정한 것 2) 마지막에 kind의 `erase`를 부른다. cascade로 지우는 자식 object도 자기 차례에 같은 순서(`prepare` → 참조 → `erase`)를 탄다. `cascade`이고 `from`이 kind면 그때 `find`를 다시 불러 아직 지우지 않은 것마다 같은 걸음으로 지운다. `cascade`이고 `from`이 null이면 `erase(tx, id)`, `detach`면 `detach(tx, id)`, `keep`과 `hand_off`는 쓰지 않는다. 실패(`!x.ok`)는 그대로 돌려준다(command가 실패하고 tx가 통째로 되돌아간다). 지운 object를 지운 순서대로(자식 먼저, ref가 마지막) 모은다.
     - 끝에 `tx.port(afterCommit).push(OBJECTS_CHANGED_TOPIC, { removed, archived: [], restored: [], renamed: [] })`를 하고 `ok({ removed })`.
   - `archive(ref)`·`restore(ref)`: `lifecycle`에 그 동작이 없으면 `invalid_input`, label이 null이면 `not_found`. tx 안에서 쓰는 것은 없다(상태를 바꾸는 것은 부른 command다). `ObjectsChanged`의 `archived`·`restored`에 싣고 push한다.
   - `rename(ref, change)`: `lifecycle`에 `"rename"`이 없으면 `invalid_input`, label이 null이면 `not_found`. `on_rename: "follow"`인 참조마다 `rename(tx, id, change)`, `hand_off`는 쓰지 않는다. `ObjectsChanged`의 `renamed`에 `{ ref, change }`를 싣고 push한다. 설정 참조는 commit 뒤 main thread가 바꾼다(6).
3. `packages/core/object-graph/state.ts`: `createObjectGraphRead(q: Query, registry): ObjectGraphRead`. kind 선언이 없거나 label이 null이면 `"missing"`, `status`가 있으면 그 값, 없으면 `"active"`. 근거: 계약 6.
4. `packages/core/object-graph/preview.ts`: `previewObject(deps: { q, registry, settings: SettingsReader, cleanups }, ref, action): Promise<Result<ObjectPreview>>`. label이 null이면 `not_found`. 근거: roadmap 모양 2 "미리 보기", 계약 6의 `ObjectPreview`.
   - `"delete"`: `remove`의 걷기와 같은 닫힌 집합을 쓰되 모든 참조(ledger와 file)의 `find`를 부른다. group은 참조 `name`마다 하나이고 `outcome`은 정책에서(`cascade`→`removed`, `block`→`blocked`, `detach`→`detached`, `keep`→`kept`, `hand_off`→`handed_off`), `kind`는 `from`, `count`는 합, `examples`는 앞 5개다. 집합의 object마다 설정 참조의 `find(settings, id)`가 0보다 크면 group(`kind: null`, `examples: [{ id: key, label: key }]`, `cascade`→`removed`, `keep`→`kept`). 등록된 정리 가운데 `on: "removed"`이고 `preview`가 있는 것은 결과가 null이 아니고 `count`가 0보다 크면 group(`kind: null`, `examples: [{ id: name, label }]`, `removed`). count가 0인 group은 싣지 않는다.
   - `"archive"`: 대상을 바로 가리키는 참조만 본다(`pause`→`paused`, `keep`→`kept`)와 `on: "archived"` 정리의 preview.
   - `"rename"`: 대상을 바로 가리키는 참조(ledger와 file) 가운데 `on_rename: "hand_off"`인 것(`handed_off`. agent에게 넘길 곳)과, 설정 참조 가운데 `on_rename: "follow"`이고 `find(settings, id)`가 0보다 큰 것(`followed`, `kind: null`, `examples: [{ id: key, label: key }]`). ledger의 `follow` 참조는 싣지 않는다(program이 고쳐 사람이 할 일이 없다). 새 이름은 받지 않는다(무엇이 영향받는지는 옛 이름으로 정해진다). 쓰는 곳은 뒤의 `object-accounts-impact`다.
5. `packages/protocol/objects/owned.ts`: `createOwnedTables()`를 채운다. kind마다 표 목록을 쥔다. `table(kind, { drop })`는 `objectKindSchema`로 kind를 검사하고 `Map`을 감싼 `OwnedTable`을 만든다. `removed(ref)`는 그 kind의 표마다 key가 있으면 빼고 `drop(id, value)`를 부른다. drop 하나가 던져도 나머지 표는 돈다(던진 것은 삼킨다. protocol에는 logger가 없다). 근거: 계약 3, roadmap 모양 2 "process 안에 든 상태".
6. `packages/core/object-graph/main.ts`: `createObjectGraphMain(deps)`가 `{ main: ObjectGraphMain; writer(inner: Writer): Writer; close(): void }`를 낸다. deps: `registry`, `settings: SettingsReader`, `settingsUpdate`(`SettingsStore["update"]`의 꼴), `publish(event)`(Bus), `clock: Clock`, `newKey: () => string`(idempotency key), `context: AuthenticatedContext`, `writer: () => Writer`, `log(event, fields)`, `schedule(delayMs, run): () => void`(timer. 정한 것 6). 근거: 계약 6의 `ObjectGraphMain`, `wiring/agent-delete.ts`(commit 뒤 topic을 writer 앞 처리기가 받는 꼴), roadmap 모양 2 "신호 하나".
   - `cleanup(entry)`: `name`이 겹치거나 kind가 선언되지 않았으면 던진다(build의 실수다). kind와 `on`마다 등록 순서대로 쥔다.
   - `owned(kind, options)`: 이 process의 `createOwnedTables()` 하나에서 낸다.
   - `remove(ref)`: `deps.writer().command(deps.context, { command: objectRemove.name, input: ref, idempotency_key: deps.newKey(), compare: {}, prepared: [] })`의 결과에서 `removed`를 낸다. `deps.context`는 7의 `OBJECT_GRAPH_CONTEXT`다(core/object-graph는 core main을 import하지 않는다).
   - `preview(q, ref, action)`: 4를 부른다.
   - `writer(inner)`: `const done = await inner.command(auth, envelope)`. `!done.ok || done.value.replayed`면 그대로 돌려준다. `done.value.after_commit`에서 topic이 `OBJECTS_CHANGED_TOPIC`인 것을 순서대로 합친다. 없으면 그대로 돌려준다. 있으면 응답 앞에 아래를 기다린다(정한 것 4):
     1. 지운 object마다 지운 순서대로: owned 표 `removed(ref)` → 그 kind의 `on: "removed"` 정리를 등록 순서대로 하나씩 기다린다(`run`이 err를 내거나 던지면 log `cleanup_failed`(name, id, code)를 남기고 다시 하기에 올린다) → 그 kind를 가리키는 설정 참조마다 `remove(deps.settings, id)`를 모아 그 object에 한 번 `settingsUpdate`(빈 목록이면 부르지 않는다. 거절되거나 실패하면 log `settings_not_cleaned`).
     2. 보관·되살림이면 `on: "archived"`·`"restored"` 정리를 같은 꼴로 돈다. 설정과 신호는 없다.
     2'. 이름 바꿈(`renamed`)이면 그 kind를 가리키는 설정 참조 가운데 `on_rename: "follow"`이고 `rename`이 있는 것마다 `rename(deps.settings, id, change)`를 모아 그 object에 한 번 `settingsUpdate`(실패는 log `settings_not_renamed`). `hand_off`는 쓰지 않는다(follow-up은 cascade가 한다).
     3. 지운 object마다 `publish({ type: "ObjectRemoved", subject: id, at: deps.clock.now(), payload: { kind } })`. 정리가 실패해도 낸다(지금 `AppRemoved`와 같다).
   - 다시 하기: 실패한 정리 하나를 `RETRY_DELAYS_MS = [5_000, 60_000, 600_000]`로 `deps.schedule`에 올려 다시 부른다. 셋 다 실패하면 log `cleanup_gave_up`(남은 것은 `object-graph-holes`의 고아 찾기가 걷는다). `close()`는 올린 timer를 모두 끈다. 근거: 이 계획의 정한 것(새 표 없이 process 안에서), roadmap 모양 2 "고아 찾기".
7. `packages/core/main/daemon/wiring/object-graph.ts`를 새로 만든다. 근거: 계약 "내놓는 것", 본보기 `wiring/apps-usage.ts`(core와 reader 등록을 한 file에), `lophn-agent/session/rewind/files.ts`의 `REWIND_MACHINE_CONTEXT`와 `wiring/cascade.ts`의 `CASCADE_DELIVERY_CONTEXT`(core 안 자격을 상수로 두고 wiring의 `records`로 기록한다).
   - 모듈 맨 위에서 `createObjectRegistry(OBJECT_DECLARATIONS)`를 한 번 만든다. 실패면 `createCoreRegistration`과 `createReaderRegistration`이 던지고 wiring의 build가 `err`를 돌려 기동이 멈춘다(정한 것 5).
   - `export const OBJECT_GRAPH_PRINCIPAL = "machine:object-graph"`, `export const OBJECT_GRAPH_CONTEXT: AuthenticatedContext = { principal: OBJECT_GRAPH_PRINCIPAL, actor: "machine", scope: { operations: [objectRemove.name], targets: {} }, conditions: {}, credential_ref: OBJECT_GRAPH_PRINCIPAL }`. `CASCADE_DELIVERY_CONTEXT`는 `actor: "user"`라 `actors: ["machine"]`인 이 route에 맞지 않고, machine 자격의 꼴은 `REWIND_MACHINE_CONTEXT`다(확인한 것).
   - `createCoreRegistration()`: `ports: [defineTxPort(objectGraph, (tx) => createObjectGraphTx(tx, registry)), defineTxPort(objectGraphRead, (tx) => createObjectGraphRead(tx.sql, registry))]`, `commands: [objectRemoveCommand]`.
   - `objectRemoveCommand`(`CommandDefinition<typeof objectRemove>`): actor가 machine이고 `ctx.principal === OBJECT_GRAPH_PRINCIPAL`이 아니면 `forbidden`(route의 `actors` 밖이라도 handler가 다시 본다: machine 자격은 여럿이다). kind 선언의 `lives`가 `"file"`이 아니면 `invalid_input`(ledger kind는 자기 command가 자기 검사 뒤 tx port로 지운다). 그 뒤 `tx.port(objectGraph).remove(input)`.
   - `createReaderRegistration()`: `{ reads: [], ports: new Map([[objectGraphRead, snapshotPort((s) => createObjectGraphRead(s.sql, registry))]]) }`(layers "경계와 계약": reader Worker는 reader 등록을 내는 file만 싣는다).
   - `objectGraphWiring: WiringFactory`(name `object-graph`): `records: () => [OBJECT_GRAPH_CONTEXT]`. build에서 `createObjectGraphMain`을 deps(`ctx.settings`·`ctx.settingsUpdate`·`ctx.writer`는 부를 때 읽는 getter, `ctx.bus.publish`, `ctx.clock`, `newKey: () => crypto.randomUUID()`(cascade의 배달과 같은 key), `ctx.telemetry.logger`, `setTimeout`·`clearTimeout`을 감싼 `schedule`, `OBJECT_GRAPH_CONTEXT`)로 만들고 `ctx.provide("objects", built.main)`, `writer: built.writer`를 돌려준다. `closeWork`에서 `built.close()`.
8. test 셋(정한 것 7, `write-test`). 준비는 `node:sqlite`의 `:memory:`와 `createSql`(`packages/core/storage/ledger/sqlite.ts`), `PRAGMA foreign_keys = ON`, 작은 표 몇 개와 그것을 지우는 test 선언이다. `afterCommit`은 push를 모으는 가짜다.
   - `packages/core/object-graph/remove_test.ts`
     - "지우기는 남의 참조, 자기 참조, 자기 행 순서로 돌아 FK 자식이 있는 표도 지우고, 대상에 걸린 행만 지우며 다른 대상의 행은 남긴다": 대상 kind의 행, 그것을 FK로 가리키는 자식 표(자기 참조, `from` null), 다른 module의 kind(남의 참조, `from`이 kind)와 그 kind를 FK로 가리키는 표, `detach` 참조 하나. 대상 둘 가운데 하나를 지운다. 판정: 지운 대상의 행이 모두 없고, 남은 대상의 행은 그대로이며, detach 칸은 null이고 행은 남고, `removed`가 자식 먼저 대상 마지막이다.
     - "block 참조가 하나라도 있으면 remove는 conflict이고 어떤 행도 지우지 않는다": 같은 준비에 block 참조를 더한다(닫힌 집합 안 자식 kind에 건다). 판정: `details.reason === "blocked"`, `by`에 그 이름, 모든 표의 행 수가 그대로, push가 없다.
   - `packages/core/main/daemon/wiring/object-graph_test.ts`
     - "objects.remove는 object graph의 core 안 자격만 받고 그 밖의 자격과 file에 살지 않는 kind는 아무것도 지우지 않는다": `lives: "file"` kind 하나와 `"ledger"` kind 하나를 가진 registry로 handler를 표로 돌린다(사람, agent, 다른 machine principal → `forbidden`. 맞는 자격과 ledger kind → `invalid_input`. 맞는 자격과 file kind → 지워짐). 판정은 행이 남았는가다.
   - test file 둘은 `project-docs/flows/tests/core-rest.yaml`에 올린다(orchestrate의 예외: 자기 task가 더한 test file의 flows 줄). `covers`는 lead가 flow를 만든 뒤 잇는다(보고에 적는다).
9. 조립에 건다. 근거: `assembly.ts` 머리 주석(쓰기 앞 처리기는 앞이 안쪽, hook은 목록 순서), layers "경계와 계약"(reader Worker가 싣는 등록 file).
   - `packages/core/main/daemon/assembly.ts`: `import { createCoreRegistration as createObjectGraphRegistration, objectGraphWiring } from "./wiring/object-graph.ts"`. `TEAMS`에 `{ createCoreRegistration: createObjectGraphRegistration }`. `WIRINGS`에 `objectGraphWiring`을 `stateChangesWiring` 바로 뒤에 둔다(주석: build에서 `ctx.objects`를 내므로 정리와 owned 표를 build에서 등록하는 wiring(`approvalsWiring`, `routerWiring`, `harnessAccountsWiring`, `appsDeleteWiring` 등)보다 앞이고, 쓰기 앞 처리기로는 지우기 처리기들보다 안쪽이다).
   - `packages/core/main/daemon/team-modules.ts`: `import * as objectGraph from "./wiring/object-graph.ts"`와 `BUNDLED_TEAM_MODULES`의 줄(writer는 tx port와 command를, reader는 `objectGraphRead`를 싣는다).

정한 것:

1. 실행 file은 `registry.ts`, `remove.ts`, `state.ts`, `preview.ts`, `main.ts`로 나눈다: writer Worker가 싣는 것(앞 셋)과 main thread만 쓰는 것(뒤 둘. 설정과 timer)을 가른다.
2. object 하나는 `prepare` → 남의 참조(`OBJECT_DECLARATIONS` 순서) → 자기 참조(배열 순서) → kind의 `erase` 순서로 돈다(`prepare`는 계약 5: 기록이 가기 전에 끝낼 일. wave 0에는 쓰는 kind가 없고 `object-kinds-session`이 session에 쓴다): 지금 앱 지우기가 다른 module의 기록(`eraseRemnants`)을 앱의 기록(`eraseApp`)보다 먼저, 앱 행을 마지막에 지우고, FK 자식과 blob 참조가 소유 행보다 먼저여야 한다. 앞의 것이 뒤의 행을 읽는다(할당 정리가 앱 행을 읽는다).
3. 지우기 앞에 걸어서 block을 먼저 본다: agent 정의 file처럼 tx 안에서 지워 되돌아가지 않는 것이 있어, 막힐 지우기는 하나도 시작하지 않는다. 걷기는 block과 kind cascade의 `find`만 불러 큰 표(invocation)를 두 번 읽지 않는다.
4. commit 뒤 정리의 첫 시도는 응답 앞에 기다린다: 지금 `cleanFiles`를 기다린 뒤 답하고, 바깥의 cascade(follow-up)가 그 뒤에 돈다. replay된 결과에는 `after_commit`이 없고(`createAfterCommitCollector.run`) wrapper도 `replayed`를 보므로 정리가 다시 돌지 않는다.
5. registry가 틀리면 기동을 멈춘다: 선언의 실수를 첫 지우기에서야 알지 않게 한다.
6. 다시 하기는 실패한 정리만 세 번 더, 간격은 주입한 timer다: AGENTS.md "시각은 인자로", 이 계획의 정한 것(새 표 없음).
7. test는 순서·범위(데이터를 잃음), block의 무쓰기(데이터를 잃음), core 안 자격(권한 경계) 셋이다. replay와 되돌아간 tx에서 정리가 안 도는 것은 `after-commit_test.ts`가 이미 본다.
8. 설정 참조는 지운 object마다 한 번 쓴다: 두 object가 같은 key를 고칠 때 앞의 변경을 덮지 않는다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "지우기는 남의 참조, 자기 참조, 자기 행 순서로 돌아 FK 자식이 있는 표도 지우고, 대상에 걸린 행만 지우며 다른 대상의 행은 남긴다", "block 참조가 하나라도 있으면 remove는 conflict이고 어떤 행도 지우지 않는다", "objects.remove는 object graph의 core 안 자격만 받고 그 밖의 자격과 file에 살지 않는 kind는 아무것도 지우지 않는다".
- 남지 않음: `grep -rn "implemented by the object graph runtime" packages`가 0줄이다.
- `grep -rnE 'from "\.\./(apps|jobs|projects|runs|workflows|lophn-agent|agent-workspaces|main)/' packages/core/object-graph`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check(돌린 test file)
- 등록할 것(lead가 고친다):
  - `project-docs/flows/`: `route:objects/remove`의 flow. outcome: `removed`(지움), `forbidden`(core 안 자격이 아님), `not-file-kind`(`invalid_input`: file에 살지 않거나 `lifecycle`에 delete가 없음), `not-found`, `blocked`(`conflict`), `dependency-failed`(참조의 erase가 낸 오류 그대로). `risk: [data-loss]`. test file 둘의 `covers`.
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 worker가 정한 것
- 넘길 줄
- 계약 바꾸기 요청: 꼴을 바꿔야 했던 곳. 없으면 "없음"
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 기동 사이에 끊긴 정리는 다시 하지 않는다(`object-graph-holes`). 그 밖은 "없음"
