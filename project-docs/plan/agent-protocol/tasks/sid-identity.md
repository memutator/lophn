# sid-identity

harness agent가 `lophn`을 부를 때 "어느 대화의 어느 turn인가"를 자격 file이 아니라 자리로 안다. 탭 shell env의 자리 표지와 core가 아는 탭 ↔ 기록 묶음, 그 기록의 turn 상태로 푼다. harness용 turn 자격 file과 그것을 지키려던 장치(부모 process 가림, Windows 막음)를 지운다.

- 단위: sid (wave 7)
- 선행: sid-address. 탭 표지 env와 CLI 진입부를 그 task가 먼저 고친다.
- 소유(이 task만 고친다):
  - `packages/cli/connection/client/**`, `packages/cli/main.ts`
  - `packages/coding-agent/local/hook.ts`
  - `packages/core/terminal-agents/**` (`tui-turns.ts`, `credential-file.ts`, `member.ts`·`background.ts`·`gui.ts`·`service.ts`의 자격 file 쓰기)
  - `packages/core/main/daemon/wiring/{harness-credential.ts,harness.ts,terminal-agents.ts}`와 그 test
  - core의 요청 받는 곳(자리 표지로 actor·조건을 정하는 한 곳. control connect·server 인증 module을 찾아 소유로 보고에 적는다)
  - `packages/core/terminals/host/{main.ts,shell-integration.ts}`, `packages/protocol/coding-agent/credential-env.ts`
  - `packages/coding-agent/skills/**`가 남아 있으면, `packages/core/agent-workspaces/skills/lophn-agent-protocol/**`(자격 설명 글)
  - `project-docs/flows/**` 해당 줄, `project-docs/architecture/{harness-gui.md,terminal-agent.md,coding-agent.md,workspace-session.md,approval.md}`
- 읽을 것:
  - 계획: `README.md`의 "session 원천" 절, 특히 사람이 정한 마지막 것("harness agent의 식별은 자격 file이 아니라 자리다")
  - `session-facts.md` 3("Turn credentials")
  - architecture: `harness-gui.md` 지키는 것 34("turn 자격은 그 turn에만 산다")와 결정 "가두는 것이 아니다", `approval.md`
  - 본보기: Orca `ORCA_TERMINAL_HANDLE`(`../harness-lab/orca/orca-desktopapp/src/main/runtime/terminal/identity/preallocated-terminal-handles.ts:32`, `src/shared/agent-session/lifecycle/launch/agent-session-caller-env.ts`). 읽기만 한다.
- 계약:
  - 탭 shell env: `LOPHN_TERMINAL=<trm_>`(sid-address가 둔 이름을 그대로 쓴다). `LOPHN_AGENT_CREDENTIAL_FILE`과 `LOPHN_SHELL_PID`는 탭 shell과 harness process에서 없앤다.
  - CLI: 사람의 local 연결(control connect의 user 자격)로 붙고, `LOPHN_TERMINAL` 또는 `LOPHN_SESSION_ID`(`ses_`)가 있으면 요청에 자리를 싣는다.
  - core: 자리가 탭이면 `recordOf(trm_)`로 기록을, 기록이 turn 중이면 그 turn을 얻어 actor `agent:<ses_>`, 조건 `{session, turn}`, 허락 범위 `harnessOperations(workspace kind)`로 처리한다. turn 중이 아니거나 묶인 기록이 없으면 사람(user)으로 처리한다. 자리가 `ses_`(background run)면 그 기록의 turn으로 같게 한다.
  - lophn 자체 agent(core 안 sandbox의 `shell.run`)의 turn 자격 file은 그대로다(`LOPHN_AGENT_SHELL`).

## 할 일

1. core에 "자리 → actor·조건" 풀기를 한 곳에 둔다. turn 상태는 GUI handle(turn 단계)과 TUI hook(TurnStarted·TurnEnded)이 이미 알려 주는 것을 쓴다. person turn이 ledger turn 행 없이 도는 것도 그대로 받는다(`ask`·memory의 행 없는 turn 처리는 그대로 맞는다).
2. harness용 자격 발급·file 쓰기·비우기(`harness-credential.ts`의 harness 쪽, `credential-file.ts`, `tui-turns.ts`, member·background의 file 쓰기)를 지운다. 쓰는 곳이 없어진 type·port도 지운다.
3. CLI: `agentCredential`·`LOPHN_SHELL_PID` 판정과 `process.ppid` 가림을 지우고, 자리를 실어 보내는 길로 바꾼다. Windows 막음(`process.platform !== "win32"`)을 지운다. `WINDOWS-CHECKLIST.md`의 "TUI 대화의 lophn 자격" 절을 새 모델의 확인 항목으로 고친다(lead 소유 file이지만 이 task가 고쳐도 된다).
4. 시작 층(bash·zsh·fish·PowerShell 7·5.1)에서 `LOPHN_SHELL_PID` export를 지운다.
5. 문서: `harness-gui.md`(turn 자격 절, 지키는 것 34, 결정), `terminal-agent.md`, `coding-agent.md`, `workspace-session.md`(process를 session에 잇는 법), `approval.md`. `lophn-agent-protocol` skill의 자격 설명("LOPHN_AGENT_CREDENTIAL_FILE이 있으면 lophn agent다")을 새 모델로.

## 끝남

- `npm run check:full`이 통과한다. `boot.sh`로 core가 두 번 뜬다.
- 위험 test:
  - "탭에 묶인 기록이 turn 중일 때 그 탭의 자리로 온 호출은 `agent:<ses_>`·그 turn·agent 범위로 처리되고, agent 범위 밖 명령은 거절된다"
  - "turn 중이 아니면 같은 자리의 호출은 사람(user)으로 처리된다"
  - "background run의 `LOPHN_SESSION_ID`로 온 호출은 그 기록의 turn으로 처리된다"
  - "자리 표지 없이 온 호출은 지금처럼 사람이다"
- 남지 않음: `grep -rn "LOPHN_SHELL_PID\|TAB_SHELL_PID_ENV\|tui-turns\|agentCredential" packages tools tests`가 0줄이다. harness 쪽에서 `LOPHN_AGENT_CREDENTIAL_FILE`을 쓰는 곳이 0줄이다(lophn 자체 agent 쪽은 남는다. 보고에 남은 줄).

## 보고

brief-template "보고" 꼴. 특히: 자리 → actor 풀기의 자리(file, 함수), 요청에 자리를 싣는 꼴, 지운 file 목록.

## (lead가 더함)

`sid-address` 결과:
- 탭 표지 env는 `LOPHN_TERMINAL=<trm_>`(`session-tag.ts`의 `TERMINAL_ENV_NAME`). 탭 shell과 GUI가 띄운 CLI에 있다. 탭 process에는 `LOPHN_SESSION_ID`가 없다.
- `harness_gui`는 ledger step `lophn-agent.sessions.in-tab`으로 `in_tab`이 되었다.
- 문서에 남은 옛 말을 이 task가 같이 고친다(소유로 더함): `harness_gui` → `in_tab`(`coding-agent.md` 58·59·63·64·99·155·213, `terminal-agent.md`, `workflow.md`), `term:` 언급(`terminal-agent.md` 51·148·256, `attention.md` 30, `app-call.md` 224, `remote.md` 69, `phone-home-screen.md` 59).
- 탭 shell의 `LOPHN_AGENT_CREDENTIAL_FILE`·`LOPHN_SHELL_PID`와 `token.ts`·`tui-turns.ts`·win32 막음은 sid-runtime이 둔 그대로다(이 task가 지운다).
