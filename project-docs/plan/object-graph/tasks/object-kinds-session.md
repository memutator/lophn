# object-kinds-session

session의 지움과 보관을 그래프로 옮긴다: `session.delete`가 자기 검사 뒤 그래프로 지우고, session을 가리키는 ledger 기록을 선언으로 바꾼다. session에 딸린 process 안 표(기다림, 승인 대기와 session grant, host queue의 탭, 입력 요청이 쥔 값)는 `SessionEnded`의 이유 넷 모두에 풀려야 해(archive 포함) owned 표로 옮기지 않고 `SessionEnded`에 남긴다. 이 task가 만드는 session kind 지우기는 부른 쪽의 자격과 상관없이 같은 순서로 돌아 `object-kinds-agent`의 중복 지우기를 없앨 바닥이 된다.

- 단위: object-kinds (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/lophn-agent/session/{commands.ts,commands_test.ts,objects.ts,lifecycle.ts}`
  - `packages/core/lophn-agent/workspaces/lifecycle.ts` (`endSession`과 `SessionEnded`)
  - `packages/core/main/daemon/wiring/{waits.ts,approvals.ts,host-queue.ts,input-request.ts,runs.ts,lophn-agent-session.ts}` (`SessionEnded`를 듣는 곳)
  - `packages/core/lophn-agent/session/rewind/files.ts` (`withRewindFiles`의 `deleteSession` 갈래 `erasedAfter`)
  - `packages/core/lophn-agent/register.ts` (`deleteSessionRecords`)
  - `packages/core/router/objects.ts` (앱이 보낸 call의 답 글 행 → session 참조. wave 0이 만든 `ROUTER_OBJECTS`에 더한다)
- 읽을 것:
  - architecture: `project-docs/architecture/workspace-session.md`, `run.md`, `approval.md`, `event.md`(agent event `SessionEnded`), `layers.md` 지키는 것 8
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "같은 일이 두 번 적힌 곳"(session을 지우는 순서), "object를 아는 방식이 넷이다", 모양 2 "process 안에 든 상태"
  - change-log `project-docs/products/change-log/0.23/session-lifecycle.yaml`
  - boundary·module: `boundary-catalog.yaml`의 `agent-sessions`, `run-loop`, `router`, `approvals`, `host-queue-core`, `module-catalog.yaml`의 `packages/core/lophn-agent`, `packages/core/host-queue`
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴, `object-graph-run`의 실행(`objectGraph`, `ctx.objects.owned`, `ObjectRemoved`), wave 0이 만든 `packages/core/lophn-agent/session/objects.ts`.
  - 내놓는 것: 부른 자격과 상관없이 도는 session kind의 지우기(`prepare` → 자기 참조 → `erase`. `object-kinds-agent`가 `eraseSessionDirectly`를 지우며 기댄다), session을 가리키는 ledger 참조의 선언. `SessionEnded`는 runtime event로 남는다(declare의 정한 것): 이유 넷 모두에 풀리는 process 안 표는 `SessionEnded`에 남는다.
- 등록할 것(lead가 고친다): `packages/core/main/daemon/object-declarations.ts`, `project-docs/flows/`.

## 할 일

지금 session을 지우는 순서는 두 곳에 있다: `session/commands.ts`의 `delete` handler(줄 409-429, turn 기록은 `lophn-agent/register.ts`의 `deleteSessionRecords`)와 `wiring/agent-delete.ts`의 `eraseSessionDirectly`(줄 70-100, agent 자격이 `tx.call(deleteSession)`에서 `forbidden`을 받을 때 쓰는 사본). 이 task는 그 순서를 session kind의 선언 하나로 모은다: 끝내기는 kind의 `prepare`, session이 가진 기록은 자기 참조, session 행은 `erase`다(`object-graph-run`의 순서: `prepare` → 남의 참조 → 자기 참조(배열 순서) → `erase`). 사본을 지우는 것은 `object-kinds-agent`다. 무엇이 지워지고 남는지는 바꾸지 않는다(README 정한 것, roadmap 모양 6).

1. session kind의 지우기를 지금 순서 그대로 선언한다. wave 0이 만든 `packages/core/lophn-agent/session/objects.ts`의 `SESSION_OBJECTS`에 아래를 적는다(wave 0이 kind의 `erase`에 `tx.call(deleteSession)`이나 다른 꼴로 적었으면 이것으로 바꾼다). 어느 것도 부른 자격을 보지 않는다(검사는 부른 command가 이미 했다). 근거: `workspace-session.md` 지키는 것 5("archive와 지움은 모든 영향을 한 tx에 묶는다"), flow `session-delete`의 steps, roadmap "같은 일이 두 번 적힌 곳", declare 계약 5의 `prepare`.
   - kind의 `prepare(tx, id)`: `loadSession`(없으면 `ok`) → `endSession(tx, SESSION_END_DEPS, row, "deleted")`. 기록이 가기 전에 해야 한다: 도는 turn을 `interrupted`로 닫아야 runtime child에 `turn_stop`이 가고, 받은 열린 call을 `receiver_ended`로 닫아야 보낸 쪽이 안다. `SESSION_END_DEPS`는 `lophn-agent/workspaces/environment.ts`의 값이고 `register.ts`가 `end`로 넘기는 것과 같다.
   - 자기 참조(`from: null`, `to: "session"`, `by: "id"`, `on_delete: "cascade"`, `on_archive: "keep"`, `erase`는 지금 함수). 배열 순서가 지우는 순서다. 되돌리기 기록과 checkpoint가 메시지를 가리키므로 메시지보다 먼저, 본문 blob 참조는 메시지 행보다 먼저, tool call·model call은 turn보다 먼저다(`register.ts`의 `deleteSessionRecords` 주석).
     1. `lophn-agent.reverts.session`: `deleteSessionReverts`(`rewind_apps`·`revert_items`·`rewind_files`·`reverts`·`checkpoints`를 자식부터 한 번에 지운다).
     2. `lophn-agent.checkpoints.session`: 같은 `deleteSessionReverts`(1이 이미 지워 지울 행이 없다. 칸을 선언하려고 둔다).
     3. `lophn-agent.messages.session`: 메시지 본문 blob 참조(`eraseBlobRefs(tx, MESSAGE_BODY_OWNER_KIND, 메시지 id들)`) 뒤 `messages` 행.
     4. `lophn-agent.tool_calls.turn`(그 session의 turn을 거쳐 찾는다): `deleteSessionToolCalls(tx, id, eraseBlobRefs)`.
     5. `lophn-agent.model_calls.session`: `deleteSessionModelCalls(tx, id, eraseBlobRefs)`.
     6. `lophn-agent.turns.session`: `deleteSessionTurns(tx, id, eraseBlobRefs)`.
     7. `router.agent_calls.receiver_session`(앱이 보낸 call의 답 글 행, `from_app is not null`): `deleteAppCallsReceivedBy`. 표가 router의 것이라 `packages/core/router/objects.ts`의 `ROUTER_OBJECTS`에 선언한다(다른 module의 참조라 위 여섯보다 먼저 돈다. 아래 정한 것).
     8. `lophn-agent.session_compact_requests.session`: 그 행.
     `find`는 각 표에서 그 session의 행(`label`은 id)이다.
   - kind의 `erase(tx, id)`: `sessions` 행.
   - kind의 나머지 칸: `lives: "ledger"`, `lifecycle: ["archive", "restore", "delete"]`(되살림은 agent의 `resume`이다, `workspace-session.md` 결정 2026-11-29), `label`은 session 제목(없으면 id, 행이 없으면 null), `status`는 `lifecycle`이 `open`이면 `active`, `archived`면 `archived`.
   - 순서가 지금과 다른 곳은 본문 blob 참조가 되돌리기 기록 뒤로 가는 것 하나다(둘은 서로의 행을 읽지 않는다).
2. `session/commands.ts`의 `delete` handler를 자기 검사 뒤 그래프로 부르게 바꾼다. `requireUser`, `loadSession`(없으면 `sessionNotFound`), `state_seq` 비교는 그대로 두고, 그 뒤 기록을 지우던 줄(409-429)을 `tx.port(objectGraph).remove({ kind: "session", id: session.id })`로 바꾼다. 실패는 그대로 돌려준다(지금 `endSession`의 충돌이 그대로 올라오던 것과 같다). 결과는 지금처럼 `{ id, deleted_at: tx.now() }`. 근거: declare 정한 것("실행은 tx port 하나다. 지우는 command가 자기 검사 뒤 부른다"), boundary `agent-sessions`.
   - `ConversationDeps`의 `deleteSessionRecords`를 지운다. `eraseBlobRefs`는 fork 등 다른 쓰는 곳이 남으면 둔다.
   - `dispatchable: true`는 남긴다: `wiring/agent-delete.ts`의 `eraseAgentRemnants`가 아직 `tx.call(deleteSession)`을 부른다. `object-kinds-agent`가 그 호출을 지우며 이 줄도 지운다.
   - `packages/core/lophn-agent/register.ts`의 `deleteSessionRecords` 함수와 `createConversationCommands`에 넘기던 줄을 지운다. 이 file에는 `agent-memory-entries`의 memory command 등록이 lead 손으로 들어온다(그 brief의 등록할 것): 지우는 줄만 고쳐 겹치지 않게 한다.
3. `archive` handler가 자기 일 뒤 그래프에 알린다. `lifecycle = 'archived'` update와 `endSession(..., "archived")`는 그대로 두고 그 뒤에 `tx.port(objectGraph).archive({ kind: "session", id: row.id })`를 부른다. 이미 보관한 session의 이전 결과 갈래는 부르지 않는다. session의 보관에 걸린 정리 등록은 지금 없으므로 보이는 동작은 같다. 근거: 이 task의 요약("session의 지움과 보관을 그래프로 옮긴다"), declare `ObjectGraphTx.archive`.
4. session을 가리키는 참조와 session이 가리키는 참조를 `session/objects.ts`에 선언한다. 정책은 지금 하는 일 그대로다.
   - `lophn-agent.sessions.agent`: `from: "session"`, `to: "agent"`, `by: "id"`, `table: "sessions"`, `column: "agent"`, `on_delete: "cascade"`, `on_archive: "keep"`. `find`는 `select id, title from sessions where agent = ? order by created_seq`(보관한 session 포함. 지금 `agentSessions`와 같다). `object-kinds-agent`가 이것으로 agent의 session을 지운다. 근거: `agent-delete.ts`의 `agentSessions`·`eraseAgentRemnants`.
   - `lophn-agent.sessions.spawned_by`: `from: "session"`, `to: "session"`, `on_delete: "keep"`, `on_archive: "keep"`. 근거: `workspaces/lifecycle.ts`의 `checkSpawnSlot` 주석("부모가 지워져 끊긴 사슬은 남은 가장 위가 root다").
   - `lophn-agent.sessions.forked_from_session`: `from: "session"`, `to: "session"`, `on_delete: "keep"`, `on_archive: "keep"`. 지금 fork 사본은 출처를 지워도 남는다(`workspace-session.md` 지키는 것 10).
   - session에서 다른 kind로 가는 나머지(앱 workspace는 wave 0, 계정 고정은 `object-kinds-accounts`, workflow origin은 `object-kinds-workflow`, `opened_by_app`은 `object-graph-holes`)는 적지 않는다.
5. `SessionEnded`를 듣는 여섯 곳은 owned 표로 옮기지 않고 `SessionEnded`에 남긴다(고치지 않는다). 모두 이유 넷 가운데 archive에도 풀어야 하는 것이라 지움에만 뜻이 있는 표가 아니다. 이 task가 만드는 지우기가 `endSession`을 거치므로 지울 때도 `SessionEnded(deleted)`가 그대로 나는지만 본다. 근거: 이 task의 계약(끝남의 이유 넷에 뜻이 있는 것은 `SessionEnded`에 남는다), `workspace-session.md` 지키는 것 5·7, decision 2026-11-25(이번 대화 허락은 session이 끝나면 비운다).
   - `wiring/waits.ts`: 끝난 session의 기다림에 `stopped`를 보낸다. archive에도 해야 한다.
   - `wiring/approvals.ts`: 대기 turn request 취소(`session_closed`), `sessionGrants.clear`, 질문 기다림 취소. archive에도 해야 한다(flow `session-archive`).
   - `wiring/host-queue.ts`의 `handlers.ended`: 그 session이 쥔 탭을 준 쪽이나 사람에게 되돌린다. archive에도 한다("되돌려 준 탭도 그대로").
   - `wiring/input-request.ts`의 `held`(session id를 key로 둔 once 값): 끝나면 secret을 놓는다. archive에도 해야 한다.
   - `wiring/runs.ts`: `archived`·`deleted`에만 `sessionEnded`를 부른다. 이유를 가린다.
   - `session/lifecycle.ts`의 `known`: 끝나면 `session.ended`를 앱에 낸다. archive도 끝남이다.
6. 지운 session의 file 정리가 한 곳에서 돌게 한다. wave 0이 `wiring/lophn-agent-session.ts`에 session kind의 commit 뒤 정리(tool-results 폴더 `eraseToolResults`, 되돌리기 저장소 `eraseSessionStore`)를 `ctx.objects.cleanup`으로 등록했는지 본다. 없으면 그 file에 `{ kind: "session", name: "lophn-agent.session-files", on: "removed", run }`으로 등록한다(되풀이해도 같은 결과다: 두 함수 다 없는 폴더를 성공으로 본다). 그 정리가 `session.delete`로 지운 session에도 돌므로 `packages/core/lophn-agent/session/rewind/files.ts`의 `withRewindFiles` 안 `deleteSession` 갈래(`erasedAfter`)를 지운다(`agent-memory-entries`는 `rewind/{record,restore,effects}.ts`만 고친다). 근거: `rewind/erase.ts` 주석, declare 정한 것("commit 뒤 정리는 main thread에서 `ctx.objects`로 등록한다").
7. 위험 test를 `session/commands_test.ts`에 쓴다(아래 끝남). 준비는 그 file의 다른 test처럼 ledger 하나에 schema step을 올리고, `objectGraph` port는 wave 0이 둔 test 길(`object-graph-run`의 test helper나 팀 등록)로 단다. 없으면 보고한다.
8. `project-docs/flows/`(`flows` skill "동작 순서·조건이 바뀜", "test file을 더함"):
   - `areas/sessions.yaml`의 `session-delete`: steps의 넷째 줄을 "자기 검사 뒤 object graph로 지운다. session kind의 지우기는 끝내기 → 본문 blob 참조 → 되돌리기 기록과 checkpoint → 메시지 → tool call·model call·turn → 앱이 남긴 답 글 행 → compact 요청 → session 행 순이고, app·agent 지우기가 같은 지우기를 탄다"로 바꾸고, commit 뒤 줄에 "지운 session마다 `ObjectRemoved`(kind `session`)를 내고 등록된 정리가 tool-results와 되돌리기 저장소를 지운다"를 더한다. `ok`의 observe에 `event:ObjectRemoved`, `disk:tool-results/<session>`을 더하고 `code`에 `packages/core/lophn-agent/session/objects.ts`를 더한다.
   - 같은 file의 `session-archive`: 끝내기 뒤 그래프의 보관을 부른다는 한 줄.
   - `tests/lophn-agent.yaml`의 `packages/core/lophn-agent/session/commands_test.ts` 줄의 `covers`에 `session-delete:ok`를 더한다.

### 정한 것

- session이 가진 기록은 자기 참조로 선언하고 끝내기는 `prepare`에 둔다: 빠진 선언을 잡는 check(`object-graph-holes`)가 `session` 칸을 가진 표를 선언으로 보고, 끝내기는 기록이 가기 전이어야 한다.
- 앱이 보낸 call의 답 글 행(`router.agent_calls.receiver_session`)은 표를 가진 router의 선언 file(`router/objects.ts`)에 둔다: 참조는 표를 가진 module이 선언한다. 다른 module의 참조는 자기 참조보다 먼저 돌아 지금 차례(turn 뒤)보다 앞선다. 시작할 때 `agent_calls`의 그 행을 가리키는 FK가 없는지 확인하고, 있으면 멈추고 보고한다.
- `SessionEnded`를 듣는 여섯 곳은 옮기지 않는다: 모두 archive에서도 풀어야 하는 것이라 지움에만 뜻이 있는 표가 아니다. owned 표로 옮기면 archive가 그것들을 풀지 않게 된다.
- `resume`의 되살림(`lophn-agent/workspaces/directory.ts`)은 그래프의 `restore`를 지나지 않는다: 소유 밖이고, session의 되살림에 걸린 정리 등록이 없어 잃는 것이 없다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test(`session/commands_test.ts`, 한 file에서 준비를 한 번 하고 두 경우를 표로 돈다): "session 하나를 지우면 그 session의 메시지·본문 blob 참조·turn·tool call·model call·되돌리기 기록·compact 요청과 행이 사라지고 같은 agent의 다른 session의 기록은 남으며, 사람 자격의 `session.delete`와 machine 자격에서 그래프의 `remove({kind: "session"})`가 같은 결과를 낸다." 판정은 표의 행 수로 한다.
- 남지 않음: `grep -rn "deleteSessionRecords" packages tests`가 0줄이다. `grep -rn "erasedAfter" packages/core/lophn-agent/session/rewind`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/core/main/daemon/object-declarations.ts`(session `objects.ts`가 wave 0에서 이미 목록에 있으면 없음), `project-docs/flows/`(위 8을 lead가 합칠 때 겹치면)
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것
- 넘길 줄: 소유 밖에서 맞춘 곳이 있으면
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: agent 자격의 `agent.delete`는 `object-kinds-agent`가 끝날 때까지 `eraseSessionDirectly`(같은 순서의 사본)를 쓴다. `resume`은 그래프의 `restore`를 부르지 않는다. 그 밖에 없으면 "없음"
