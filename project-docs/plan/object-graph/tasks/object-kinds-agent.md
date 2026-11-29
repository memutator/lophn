# object-kinds-agent

agent 정의 지우기를 그래프로 옮긴다: `agentRemnantsEraser`와 그 안의 중복 둘(session을 지우는 순서 `eraseSessionDirectly`, agent의 job 지우기 `eraseJobsOfAgent`)을 지우고 session·job 쪽 선언에 기대며, agent를 가리키는 참조를 선언하고, 지우기 확인 창의 agent 갈래를 preview로 바꾸고, 지운 agent의 열린 session 탭과 알림 기록이 먹통이 되는 이슈를 `ObjectRemoved`로 고친다.

- 단위: object-kinds (wave 1)
- 선행: object-kinds-session, object-kinds-job-artifact, agent-memory-entries. session kind의 지우기와 job → agent 참조에 기대고, `cascade.ts`·`workspace-reader.ts`(job-artifact)와 `agents/commands.ts`(memory)를 이어 고친다.
- 소유(이 task만 고친다):
  - `packages/core/main/daemon/wiring/agent-delete.ts`
  - `packages/core/lophn-agent/agents/{commands.ts,commands_test.ts,ports.ts,objects.ts}`
  - `packages/core/main/daemon/wiring/cascade.ts` (`createDeleteCascadeWriter`의 agent 갈래. 지운 job 목록을 그래프 결과에서)
  - `packages/core/main/daemon/wiring/workspace-reader.ts` (`scanImpact`의 agent 갈래)
  - `packages/shell/renderer/workspace/workspace-window.tsx` (지운 session·agent의 열린 탭과 저장된 배치)
  - `packages/shell/renderer/desktop/connection/waiting/history.ts` (알림 기록의 지운 agent·session)
- 읽을 것:
  - architecture: `project-docs/architecture/agent-definition.md`, `workspace-session.md`, `workspace-layout.md`, `attention.md`
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "정리 목록이 함수 아홉에" 표의 `eraseAgentRemnants`와 그 중복 둘, "같은 일이 두 번 적힌 곳"
  - 이슈: `project-docs/issues/deleted-agent-leaves-open-sessions-broken.yaml`(fix 1 추천)
  - boundary·module: `boundary-catalog.yaml`의 `agents`, `agent-sessions`, `jobs`, `shell`, `module-catalog.yaml`의 `packages/core/lophn-agent`, `packages/shell/renderer`
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴, `object-graph-run`의 실행, `object-kinds-session`의 session kind `erase`, `object-kinds-job-artifact`의 job → agent 참조, `agent-memory-entries`의 `memory_entry` → agent 참조, wave 0이 만든 `packages/core/lophn-agent/agents/objects.ts`.
  - 내놓는 것: agent kind와 agent를 가리키는 참조의 선언, `agentRemnantsEraser`가 없어진 `agent.delete`, renderer가 `ObjectRemoved`(kind `session`·`agent`)를 받아 탭을 닫는 것. commit 뒤 MCP secret 정리(`mcp.<agt>.*`, `mcp-oauth.<agt>.*`)는 `ctx.objects.cleanup` 등록이 된다.
- 등록할 것(lead가 고친다): `assembly.ts`·`team-modules.ts`(`createAgentDeleteRegistration`가 없어지면), `packages/core/main/daemon/object-declarations.ts`, `project-docs/flows/`.

## 할 일

지금 `agent.delete`는 handler가 port `agentRemnantsEraser`로 `wiring/agent-delete.ts`의 `eraseAgentRemnants`(줄 183-199)를 부른다: agent의 session을 `tx.call(deleteSession)`으로 지우고 agent 자격이면 사본 `eraseSessionDirectly`(줄 70-100)로 지우며, job은 사본 `eraseJobsOfAgent`(줄 135-170)로 지우고, commit 뒤 topic `agents.deleted-cleanup`을 writer 앞 처리기가 받아 session file과 MCP secret을 치운다. 이 task가 끝나면 handler는 검사 뒤 그래프 하나를 부르고, session·job·memory는 그 kind의 선언이, file과 secret은 정리 등록이 한다. 무엇이 지워지고 남는지는 바꾸지 않는다(README 정한 것). 바뀌는 것은 이슈 `deleted-agent-leaves-open-sessions-broken`의 화면 쪽 하나다.

1. agent를 가리키는 선언이 지금 목록을 다 덮는지 먼저 맞춘다. `eraseAgentRemnants`와 handler가 지우는 것 ↔ 선언:
   - 그 agent의 session 전부(보관 포함) ↔ `lophn-agent.sessions.agent`(cascade, `object-kinds-session`), session마다 session kind의 `erase`(같은 순서).
   - 그 agent가 만들었거나 `agent_run`으로 부르는 job과 job run ↔ `jobs.jobs.creator_agent`·`jobs.jobs.action.$.agent`(cascade, `object-kinds-job-artifact`).
   - memory ↔ `memory_entry` → agent 참조(`agent-memory-entries`).
   - 정의 file과 옛 avatar 이미지 ↔ agent kind의 `erase`(2).
   - commit 뒤 session의 tool-results·되돌리기 저장소 ↔ session kind의 정리 등록(wave 0, `object-kinds-session` 6). MCP secret ↔ 4의 정리 등록.
   빠진 것이 있으면 선언을 고치지 말고 보고한다(그 file은 다른 task의 것이다). 근거: roadmap "정리 목록이 함수 아홉에" 표의 `eraseAgentRemnants`.
2. agent kind를 `packages/core/lophn-agent/agents/objects.ts`에서 마친다(wave 0이 kind와 앱 범위 agent → 앱 참조를 만들었다). `lives: "file"`, `lifecycle: ["delete"]`, `label`은 정의의 `<이름> (@<handle>)`(file이 없으면 null). `erase(tx, id)`는 지금 handler가 하던 file 일: 정의 file(`store.remove(slot)`)과 옛 avatar 이미지(`removeStaleImages`). wave 0이 만든 factory `agentObjects({ directory })`가 file reader를 닫고 있으므로(`label`·`erase`가 정의 file을 읽고 지운다) 그 길을 그대로 쓴다. file kind는 이렇게 factory로 내서 `label`·`status`가 ledger `Query`만 받는 계약을 바꾸지 않는다. lophn과 내장 coding agent는 handler가 막으므로 erase는 막지 않는다(앱의 lophn은 앱과 함께 이 erase로 지워진다). 근거: `agent-definition.md`, `workspace-session.md` 모델("정의는 파일이라 DB tx에 묶을 수 없다").
3. `agents/commands.ts`의 `delete` handler를 검사 뒤 그래프로 부르게 바꾼다. lophn·내장 coding agent 거절, `callerDeleteScope`, `loadAgent`, workspace 범위, hash 비교는 그대로 두고, 그 뒤의 `remnantsEraserOf`·`eraser.erase`·`store.remove`·`removeStaleImages`를 `tx.port(objectGraph).remove({ kind: "agent", id: input.agent })` 하나로 바꾼다. memory file 지우기는 `agent-memory-entries`가 이미 지웠다(남아 있으면 같이 지운다). 결과는 `{ agent, hash, follow_ups: [], handoff_session: null }`이고 `erased_jobs`는 5의 cascade writer가 단다. `dispatchable: true`와 그 주석을 지운다(앱 지우기는 wave 0부터 그래프로 agent를 지운다). 근거: declare 정한 것("지우는 command가 자기 검사 뒤 부른다"), boundary `agents`.
   - `agents/ports.ts`의 `AgentRemnantsEraser`·`agentRemnantsEraser`를 지운다.
   - 넘길 줄: `packages/core/lophn-agent/session/commands.ts`의 `deleteSession` 정의에서 `dispatchable: true`와 그 주석을 지운다(`tx.call(deleteSession)`을 부르던 마지막 곳이 4에서 없어진다. 소유 task `object-kinds-session`은 선행으로 끝났다). `grep -rn "tx.call(" packages/core | grep -n deleteSession`으로 남은 호출이 없는지 본다.
4. `wiring/agent-delete.ts`를 정리 등록 하나로 줄인다. 지운다: `AGENT_DELETED_CLEANUP_TOPIC`, `CleanupPayload`, `hasTable`, `agentSessions`, `eraseSessionDirectly`, `summarizeJob`, `eraseJobsOfAgent`, `pushCleanupAfterCommit`, `eraseAgentRemnants`, `createCoreRegistration`, writer 앞 처리기, session file 지우기(`eraseToolResults`·`removeSession`, session kind의 정리가 한다). 남긴다: `agentDeleteWiring`의 `build`가 `ctx.objects.cleanup({ kind: "agent", name: "agents.mcp-secrets", on: "removed", run, preview })`를 등록한다. `run(id)`은 지금 `cleanSecrets`(이름이 `mcp.<id>.`·`mcp-oauth.<id>.`로 시작하는 secret만 지운다. 되풀이해도 같다), `preview(id)`는 그 이름 수(`{ label: "MCP secrets", count }`, 0이면 null). 앱 지우기가 앱 범위 agent를 cascade로 지울 때도 이 정리가 돈다(지금도 앱 지우기의 commit 뒤에 topic으로 돈다). 근거: 이 task의 계약("commit 뒤 MCP secret 정리는 `ctx.objects.cleanup` 등록이 된다"), declare 정한 것(다시 하기는 그래프가 한다. 지금의 `replayed` 검사가 필요 없다).
5. `wiring/cascade.ts`의 `createDeleteCascadeWriter` agent 갈래: 지우기 앞에 지금처럼 `scanTargetImpact`를 읽고, 같은 snapshot에서 `jobsReferencing(sql, { kind: "agent", id })`(`object-kinds-job-artifact`)로 지워질 job 명세를 읽는다. command가 성공하고 replay가 아니면 그 목록을 `erasedJobs`로 `runDeleteCascade`에 넘기고 결과의 `erased_jobs`에 단다(앱 갈래와 같은 자리). `orig.erased_jobs`를 읽던 줄을 지운다. 근거: 이 task의 소유 설명("지운 job 목록을 그래프 결과에서"), job-artifact 정한 것(commit 뒤에는 job 행이 없다).
6. `wiring/workspace-reader.ts`의 `scanImpact` agent 갈래(줄 1055-1251): `immediate`를 `preview(q, { kind: "agent", id }, "delete")`에서 만든다. 첫 줄은 지금 글 `Agent definition and memory (@<handle>)`, 그 뒤 `outcome`이 `removed`인 group마다 `"<count> <reference>"`(session은 보관한 것까지 센다. 지금 `open session`만 세던 어긋남이 풀린다), 정리 등록의 preview(MCP secrets)도 같은 꼴로. 직접 세던 `openSessions`·`agentJobs`·`mcpSecrets`를 지운다. `declared`·`mentioned`(job 할 일, workflow 참가자, skill 글 등, `hand_off`)는 그대로 둔다. wave 0·job-artifact가 앱·artifact 갈래에 쓴 길(preview를 deps로)을 따른다. 근거: declare 정한 것(`impact.read`의 `immediate`), roadmap 모양 2 "미리 보기".
7. 열린 탭을 닫는다(이슈 fix 1). `packages/shell/renderer/workspace/workspace-window.tsx`가 `ObjectRemoved`를 구독한다(`data.events.subscribe({ types: ["ObjectRemoved"] }, …)`, 이 창이 보는 컴퓨터의 event).
   - `payload.kind === "session"`: 이 창의 layout(모든 desk의 탭, detached 탭, 이 창의 floats)에서 `kind === "agent"`이고 `sessionOf(tab) === subject`인 탭을 닫는다. 닫는 길은 사람이 탭을 닫는 길과 같은 함수를 쓴다(detached면 `props.detached.close`). Agent 탭은 layout file에 저장되지 않으므로(`workspace-session.md` 지키는 것 3) 다른 workspace는 그 창이 열려 있을 때 그 창이 같은 구독으로 닫는다.
   - `payload.kind === "agent"`: 그 agent를 여는 탭(agent 정의·설정 탭이 있으면)을 같이 닫는다. agent의 session 탭은 session마다 오는 `ObjectRemoved`가 닫는다(cascade로 같이 지운 것도 하나씩 온다, declare 신호).
   - 지금 `SessionEnded` 구독(`announceHanded`)은 그대로 둔다.
   근거: 이슈 fix 1, `workspace-layout.md`, declare 신호 2.
8. 알림 기록의 지운 대상(이슈 fix 1의 둘째). `packages/shell/renderer/desktop/connection/waiting/history.ts`의 `useHistory`가 각 source의 client로 `ObjectRemoved`(kind `session`·`agent`)를 구독해 그 기계의 지운 id 집합을 쥐고, 줄의 notice가 가리키는 session·agent가 그 집합에 있으면 줄을 남기되 이동(jump)을 뺀 꼴로 낸다(줄을 지우지 않는다. roadmap 정한 것 8 "기록은 남기고 지워진 대상으로 보인다"). 구독 전에 지워져 집합에 없는 대상으로 이동하다 `not_found`를 받으면 그 줄을 같은 꼴로 바꾼다. notice-action 쪽 고칠 곳이 있으면 넘길 줄로 최소로 맞춘다. 잃는 것: 지운 agent의 지난 알림에서 대화로 바로 갈 수 없다(이슈가 받아들인 것). 근거: 이슈 fix 1, `attention.md`.
9. 위험 test 둘(아래 끝남). `packages/core/lophn-agent/agents/commands_test.ts`의 옛 구조를 지키는 test 둘("agent.delete는 P12 범위 … agentRemnantsEraser 결과를 반환한다"(줄 478), "agent-delete wiring은 agent의 job·MCP secret·session 디스크 흔적을 결정적으로 지운다"(줄 622))을 지우고 그 자리에 새로 쓴다. 범위 검사(Home은 전체, workspace agent는 자기 범위)를 지키던 단정은 새 test 첫째에 그대로 옮긴다(`write-test`: 지우는 test가 지키던 권한 경계 검사까지 없애지 않는다).
10. `project-docs/flows/`(`flows` skill):
    - `areas/agents.yaml`의 `agent-delete`: 넷째 step을 "검사 뒤 object graph로 agent를 지운다. 그 agent의 session(보관 포함)은 session.delete와 같은 순서로, 그 agent가 만들었거나 부르는 job과 job run, 그 agent만 가리키는 memory 항목을 같은 tx에서 지우고, agent kind가 정의 file과 옛 avatar를 지운다. commit 뒤 MCP secret(`mcp.<agt>.*`, `mcp-oauth.<agt>.*`)과 session file을 정리 등록이 지우고 지운 object마다 `ObjectRemoved`를 낸다. 열린 창은 그 session의 Agent 탭을 닫고 알림 기록의 줄은 이동 없이 남는다"로 바꾸고 `dispatchable` 문구를 지운다. `deleted`의 observe에 `ledger:sessions`, `ledger:jobs`, `ledger:job_runs`, `event:ObjectRemoved`, `screen:`(탭이 닫힌 창. `node tools/flows.ts frames`로 맞는 frame이 없으면 빼고 `unclear`에 한 줄)을 더하고 `code`에 `packages/core/lophn-agent/agents/objects.ts`, `packages/core/main/daemon/wiring/agent-delete.ts`, `packages/shell/renderer/workspace/workspace-window.tsx`.
    - `areas/app-runtime.yaml`의 `app-delete`의 `uses`에 있는 `agent-delete:deleted`는 그대로 둔다.
    - `tests/lophn-agent.yaml`의 `agents/commands_test.ts` 줄: `covers`에 `agent-delete:deleted`를 더하고 `note`를 새 test에 맞춘다.

### 정한 것

- 알림 기록의 줄은 지우지 않고 이동만 뺀다: 정한 것 8(기록은 남는다)과 같고, 이슈 fix 1이 받아들인 잃는 것("지난 알림에서 대화로 바로 점프할 수 없다") 안이다.
- 지운 job 명세는 지우기 앞에 같은 snapshot에서 읽는다: commit 뒤에는 job 행이 없고 그래프 결과는 id뿐이다(job-artifact 정한 것).
- agent의 `erase`는 lophn을 막지 않는다: 막는 것은 사람의 `agent.delete` 검사이고, 앱을 지울 때 앱의 lophn 정의 file은 같이 지워져야 한다(`workspace-session.md` 모델).

## 끝남

- `npm run check`가 통과한다.
- 위험 test 첫째(`agents/commands_test.ts`, core 경계: writer에 그래프와 session·job·memory 선언을 올린 준비 하나에 경우를 표로): "사람이나 같은 workspace의 agent가 agent를 지우면 그 agent의 session(보관한 것 포함)과 그 기록, 그 agent가 만들었거나 부르는 job과 job run, 정의 file이 지워지고, 다른 agent의 session·job과 정의는 남으며, 범위 밖 workspace의 agent 자격은 `forbidden`으로 아무것도 지우지 않는다." 입력(`agents/delete` command)부터 session kind의 `erase`까지 이어 본다.
- 위험 test 둘째(secret 경계, 같은 file): "agent를 지운 뒤의 정리는 이름이 `mcp.<그 agent>.`·`mcp-oauth.<그 agent>.`로 시작하는 secret만 지우고 다른 agent의 MCP secret과 `provider.*` secret은 남기며, 두 번 돌아도 결과가 같다." 정리 등록의 `run`을 가짜 secret 저장소로 돈다.
- 남지 않음: `grep -rn "agentRemnantsEraser\|AgentRemnantsEraser\|eraseAgentRemnants\|eraseSessionDirectly\|eraseJobsOfAgent\|AGENT_DELETED_CLEANUP_TOPIC\|agents.deleted-cleanup\|createAgentDeleteRegistration\|remnantsEraserOf" packages tests`가 0줄이다(`createAgentDeleteRegistration`은 lead가 `assembly.ts`를 고친 뒤). `grep -rn "dispatchable" packages/core/lophn-agent/session/commands.ts packages/core/lophn-agent/agents/commands.ts`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/core/main/daemon/assembly.ts`의 `createAgentDeleteRegistration` import와 `TEAMS` 줄, `packages/core/main/daemon/team-modules.ts`의 `agentDelete`(writer Worker가 이 module을 더 읽지 않으면), `WIRINGS`의 `agentDeleteWiring`은 남는다(정리 등록). `packages/core/main/daemon/object-declarations.ts`(agents `objects.ts`가 wave 0에서 이미 있으면 없음), `project-docs/flows/`
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것. 1에서 빠진 것을 찾았으면 그것
- 넘길 줄: `lophn-agent/session/commands.ts`(`dispatchable`), notice-action 쪽을 고쳤으면 그 곳
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 창이 닫혀 있던 동안 지운 session의 Agent 탭은 저장되지 않으므로 남지 않지만, global float(`shell/global-floats`)에 띄운 Agent 탭은 이 task 소유 밖이라 닫히지 않으면 적는다. 다른 컴퓨터의 창이 이 컴퓨터의 `ObjectRemoved`를 받는지(remote allowlist, lead 등록) 확인한 결과. 그 밖에 없으면 "없음"

## lead가 더함

- `object-kinds-job-artifact`가 `jobs/commands.ts`의 `eraseJobsOfAgent`를 지우고 job → agent 참조 둘(`jobs.jobs.creator_agent`, `jobs.jobs.action.$.agent`, cascade)과 `jobsReferencing(q, target)`(`jobs/mod.ts`)을 냈다. `wiring/agent-delete.ts`에 남은 자기 `eraseJobsOfAgent`와 `summarizeJob`은 그래프와 `jobsReferencing`으로 바꿔 지운다.
- wave 0 독립 review에서(lead가 더함):
  - `agentDelete` 안의 cascade(session, job, memory, image, secret)를 그래프의 참조로 꺼낸다. 그 전에는 `blockedBy`와 미리 보기가 그것을 못 보고 `removed`·`ObjectRemoved`에서 빠진다.
  - kind의 `erase`는 부른 쪽 actor에 기대지 않는다: `tx.call(agentDelete)`는 dispatch `admit()`을 다시 돌려 그래프의 core 안 자격(`machine:object-graph`)으로 닿으면 `forbidden`이다. 같은 함수를 직접 부른다.
  - agent 정의 file, image, memory file은 tx 안에서 지우면 뒤 참조의 실패로 tx가 되돌아가도 사라진다(이슈 `app-delete-fails-with-grants`의 impact). 이 kind의 file 지우기는 commit 뒤 정리(`ObjectCleanup`, kind `agent`)로 옮긴다. 지워지는 것은 그대로다.
  - `withEraseWindow`를 같은 표에 겹쳐 열지 않는다(insert-or-ignore 뒤 `finally`에서 지워 안쪽 창이 바깥 창을 먼저 닫는다).
  - `objects.remove`(`wiring/object-graph.ts`)는 `lives: "file"`인 kind를 받는데 지금 그 kind는 agent뿐이다. 그 길로 앱의 lophn이나 `lophn_home`을 부르면 `agents/objects.ts`의 `erase`가 `isLophn(id)`로 정의 file을 지운다(`agent.delete` route가 막는 file). 보통 `agt_` agent는 `tx.call(agentDelete)`의 actor 검사로 `forbidden`이다. 앱에서 cascade로 닿을 때만 lophn을 지우고, 그래프의 core 안 자격이 agent 하나를 바로 지우는 길은 사람의 `agent.delete`와 같은 보호를 지킨다. flow `object-remove`의 문구(`core-platform.yaml`)는 fix `og-wave0-review`가 고친다.
