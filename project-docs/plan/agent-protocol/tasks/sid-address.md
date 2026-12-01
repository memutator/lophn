# sid-address

화면·앱·폰이 대화를 부르는 주소를 기록 하나로 맞춘다. 대화는 늘 `ses_`(주인 module의 기록), 탭 view는 `trm_`이다. 가짜 `ses_<탭>`(`guiSessionId`)과 `term:`(`terminalSessionId`, 탭 shell의 `LOPHN_SESSION_ID=term:`)을 지우고, core·shell·mobile·앱 SDK를 한 번에 옮긴다. session 목록은 모두 주인 module(`packages/core/agent-sessions/`)에서 읽는다.

- 단위: sid (wave 6)
- 선행: sid-runtime. 탭 ↔ 기록 묶음을 읽는 길과 TUI 메시지 대기 표시 칸 위에 선다.
- 소유(이 task만 고친다):
  - `packages/protocol/lophn-agent/{session-tag.ts,session-lifecycle.ts}`, `packages/protocol/acp/**`, `packages/protocol/coding-agent/relay.ts`, `packages/protocol/events/**` 가운데 ACP·session 주소 칸
  - `packages/core/lophn-agent/session/{lifecycle.ts,reads.ts}`, `packages/core/terminal-agents/coding-sessions.ts`, `packages/core/main/daemon/wiring/{ui-surfaces.ts,attention.ts,jobs.ts,jobs-registration.ts,session-lifecycle.ts,session-snapshots.ts,router.ts,host-queue.ts,acp*.ts}`, `packages/core/{attention,jobs}/**`의 `term:` 규칙, `packages/core/harness-gui/**`의 ACP 주소, `packages/core/workflows/{store.ts,reads.ts}`·`packages/protocol/workflows/instances.ts`의 `harness_gui` 규칙
  - `packages/core/terminals/host/main.ts`의 `LOPHN_SESSION_ID` 줄(sid-runtime이 탭 표지를 둔 뒤)
  - `packages/cli/{main.ts,commands/ui.ts}`의 `term:` 판정
  - `packages/shell/**` (사이드바 `use-panel-terminals.ts`·`left-sidebar-*`·`workspace-left-sidebar.tsx`, `terminal-gui.tsx`, `workspace-window.tsx`, notice·waiting·finished store, `ipc/{notice,annotation,artifact,harness-widget}.ts`, `main/thread-bookmarks/**`, `renderer/workspace/agent/tab-fields.ts`), `packages/design/i18n/catalog/**`
  - `packages/mobile/src/**` (coding data, terminal 화면, push target)
  - `packages/sdk/agent/**`, `packages/core/agent-workspaces/skills/migrate-sdk/agent-*.md`, 앱 template의 pin
  - `project-docs/flows/**` 해당 줄, `project-docs/architecture/{workspace-session.md,harness-gui.md,agent-call.md,acp.md}`
- 읽을 것:
  - 계획: `README.md`의 "session 원천" 절 전부(사람이 정한 것 넷), `session-facts.md` 1.1·1.4·1.5·1.6
  - `sid-runtime` 보고(이 brief 끝의 "(lead가 더함)")
  - architecture: `workspace-session.md`(process를 session에 잇는 법, 앱이 보는 목록), `harness-gui.md`(화면 route), `acp.md`
  - SDK: `packages/sdk/agent/{guide.md,session-types.ts}`, skill `sdk-note`
- 계약(사람이 정한 것):
  - session 목록 한 줄(`SessionInfo`, `sessions.list`, `useSessions`, `app_sessions/list`): `session`은 늘 `ses_`, `kind: "lophn" | "coding"`, `harness`, `harness_session`(지금 고리, coding만), `terminal: {tab, shell_pid} | null`(지금 묶인 탭). `term:` id는 없다. 목록은 주인 module의 기록에서 읽는다(지금 ledger 행 + 터미널 map을 합치던 길을 지운다).
  - ACP route와 `AcpUpdated`의 주소: 탭 handle은 `terminal: trm_`, background run은 `session: ses_`. `guiSessionId`·`terminalSessionId`·`TERMINAL_SESSION_PREFIX`와 `trm_${slice(4)}` 사본 셋을 지운다.
  - `coding_sessions/*` row: `{terminal, session: ses_ | null, harness, harness_session, …}`.
  - 탭 shell env: `LOPHN_SESSION_ID`를 싣지 않고 탭 표지(sid-runtime이 둔 이름)만. `LOPHN_SESSION_ID`는 `ses_` process(lophn agent shell, background run)에만.
  - 앱 SDK: `useAgentSession({session})`이 coding 대화에도 붙고 메시지는 그 기록의 줄로 간다(다른 agent와 같은 call 정책). `@lophn/agent` 큰 판, 메모와 Instruction diff.

## 할 일

1. protocol의 주소·목록 모양을 위 계약으로 바꾸고, 쓰는 곳을 core·shell·mobile·SDK에서 같은 변경으로 고친다(AGENTS.md "protocol을 바꾸면 쓰는 쪽을 같은 변경에서").
2. `core/lophn-agent/session/lifecycle.ts`의 목록과 `find`를 주인 module 기록으로. `harness_gui`로 숨은 쌍둥이를 거르던 규칙(`session-facts.md` 1.2 "Other wiring that tests `harness_gui`", 20 file)을 기록 하나 기준으로 지운다. `harness_gui` 칸이 "탭 / background" 뜻으로만 남으면 이름을 그 뜻으로 바꾸는 ledger step을 둔다(필요 없으면 지운다).
3. 사이드바: live 줄과 Recent 줄이 같은 기록 하나에서 온다(`${harness}:${external}` 합치기 key를 지운다). Recent X는 `coding_sessions/forget` 하나(localStorage `hidden-recent`를 지운다). GUI가 없는 harness의 X도 같은 길로 된다. TUI로 보이는 탭의 "기다리는 메시지 N" 표시를 그린다.
4. shell data: `thread-bookmarks.json`의 `<harness>:<cli>` key와 layout tab `owner`·`fields.session`의 가짜 `ses_<탭>`를 기록 `ses_`로 옮기는 data step(shell main의 data step 길).
5. 폰: coding data·terminal 화면·push target(`term:`)을 새 주소로. `cd packages/mobile && npm ci && npm run typecheck && npm test`.
6. 앱 SDK: `session-types.ts`, guide의 session lifecycle 절, `useAgentSession`. 메모 `agent-<큰 판>.md`와 template pin.
7. 문서: `workspace-session.md`(process를 session에 잇는 법, 앱 목록), `harness-gui.md`(화면 route 주소), `agent-call.md`, `acp.md`.

## 끝남

- `npm run check:full`이 통과한다. `boot.sh`로 core가 두 번 뜬다. mobile typecheck·test가 통과한다. `npm run wireframes`가 된다.
- 위험 test:
  - "앱 `sessions.list`는 lophn·coding 대화를 기록 하나씩으로 내고, 탭에 묶인 coding 대화는 `terminal.tab`이 그 탭이다. 보이지 않는 workspace의 대화는 없다(not_found)"
  - "shell data step은 bookmark와 layout의 옛 주소를 기록 `ses_`로 옮기고, 못 찾는 것은 지우지 않고 남긴다. 비었으면 아무것도 하지 않는다"
- 남지 않음: `grep -rn "guiSessionId\|terminalSessionId\|TERMINAL_SESSION_PREFIX\|term:" packages tools tests`가 이미 낸 step·메모의 인용 밖에 0줄이다(보고에 남은 줄).

## 보고

brief-template "보고" 꼴. 특히: 바뀐 route·event·SDK 모양, data step id, mobile check 결과, `@lophn/agent` 판.

## (lead가 더함)

`sid-runtime` 보고에서:
- 탭 → 기록: `ctx.terminalAgents.recordOf(trm_) -> ses_ | null`. 탭 shell env에는 `LOPHN_AGENT_CREDENTIAL_FILE`과 `LOPHN_SHELL_PID`(`TAB_SHELL_PID_ENV`, `protocol/coding-agent/credential-env.ts`)가 있다. 탭 표지로 쓸 env가 따로 없으면 이 task가 `LOPHN_TERMINAL=<trm_>` 같은 이름 하나를 정해 탭 shell에 싣고 `LOPHN_SESSION_ID=term:`를 지운다.
- TUI 메시지 대기 수: `TerminalAgent.waiting_messages?: number`(`protocol/coding-agent/terminals.ts`). 사이드바·탭에 그린다. 큐가 비거나 거둬질 때 늦게 갱신될 수 있다: 큐 변화마다 갱신되게 고친다(`run-loop/queue.ts`에 수 읽기를 더하고 `wiring/harness.ts`의 `countedQueue` 사본을 지운다. 두 file을 이 task가 고쳐도 된다).
- `harness_gui`와 숨은 쌍둥이 규칙(`hidingSessions`, `isMember`)이 남은 곳: `wiring/{attention,session-snapshots,router,host-queue,harness}.ts`, `lophn-agent/session/{lifecycle,reads,commands}.ts`, `core/workflows/{store,reads}.ts`, `protocol/workflows/instances.ts`, `shell/renderer/workspace/source.ts`, `terminal-agents/{member,open}.ts`. 할 일 2대로 정리한다(이 file들을 이 task가 고쳐도 된다).
- Windows: 탭 env에 자격을 싣지 않는 막음(`wiring/terminal-agents.ts`의 `process.platform !== "win32"`)이 있다. 이유는 Windows의 `lophn`이 `lophn.cmd`(cmd.exe)를 거쳐 `process.ppid`가 탭 shell이 아니기 때문이다. `packages/cli/connection/client/token.ts`의 `agentCredential`이 win32에서는 부모의 부모까지 보고(cmd.exe면 한 단계 위) 탭 shell pid와 비교하게 고친다. 막음은 실제 Windows에서 확인하기 전까지 둔다(lead가 `WINDOWS-CHECKLIST.md`에 항목을 더한다).
- `project-docs/boundary-catalog.yaml` 450줄의 `harness/bind_session`을 `harness/link_session`으로(이 task가 고쳐도 된다).
