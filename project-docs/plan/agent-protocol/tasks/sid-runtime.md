# sid-runtime

터미널 탭의 coding agent 대화가 session 기록 하나만 쓴다. tracker(TUI, hook)·GUI 팀원·background가 주인 module(`packages/core/agent-sessions/`)로 기록을 들여오고 잇는다. TUI turn에도 자격을 주고, TUI로 보이는 대화에 온 메시지는 줄에 세워 탭에 표시한다. 화면 주소(가짜 `ses_<탭>`, `term:`)는 이 task에서 바꾸지 않는다(`sid-address`).

- 단위: sid (wave 5)
- 선행: sid-store. 주인 port(`adopt`, `link`, `resolve`, `current`, `card`, `recent`, `rename`, `touch`, `forget`)와 사슬 표 위에 선다.
- 소유(이 task만 고친다):
  - `packages/core/terminal-agents/**` (단 `coding-sessions.ts`의 주소 칸은 `sid-address`가 바꾼다. 이 task는 기록을 읽는 부분만)
  - `packages/core/main/daemon/wiring/{terminal-agents.ts,harness.ts,harness-credential.ts}`와 그 test
  - `packages/core/agent-sessions/**` (port에 더할 것이 있으면)
  - `packages/core/terminals/host/{main.ts,shell-integration.ts}` (탭 shell env, shell 시작 층)
  - `packages/cli/main.ts`, `packages/coding-agent/local/hook.ts` (부모 process 가림)
  - `packages/protocol/coding-agent/{credential-env.ts,terminal-hook.ts,harness-process.ts,hook-signal.ts}`
  - `packages/core/harness-gui/**` 가운데 session id가 바뀌는 까닭(새 대화·fork·resume)을 알리는 곳
  - `project-docs/flows/areas/harness.yaml`, 해당 `project-docs/flows/tests/*.yaml` 줄
  - `project-docs/architecture/{terminal-agent.md,harness-gui.md,coding-agent.md}`
- 읽을 것:
  - 계획: `README.md`의 "session 원천" 절 전부(계약, 사람이 정한 것 셋), `session-facts.md` 1.2·3·4·5
  - `sid-store` 보고(이 brief 끝의 "(lead가 더함)")
  - roadmap: `agent-protocol-skills.md` 정한 것 (사람) 8, 기술 7
  - architecture: `terminal-agent.md`, `harness-gui.md`(팀원, 지키는 것 34·35), `agent-call.md`(닿는 범위), `workspace-session.md`
- 계약:
  - 쓰는 것: 주인 port, 사슬 표. 주소(`coding_sessions` row의 `session`, ACP route 입력, `LOPHN_SESSION_ID=term:`)는 지금 그대로 둔다.
  - 내놓는 것: 탭 ↔ 기록 묶음을 읽는 길 하나(예: `recordOf(trm_) -> ses_ | null`). `sid-address`가 이것으로 주소를 바꾼다. 보고에 이름과 모양.

## 할 일

1. **들여오기와 잇기.**
   - tracker가 hook에서 harness id를 처음 보면 `adopt`로 기록을 얻고 탭을 그 기록에 묶는다(TUI든 GUI든).
   - GUI handle의 `session_changed`·`session_reset`도 같은 길로 간다. `member.ts`의 `ensure`·`bind`가 따로 들던 결정은 이 길 하나로 모은다.
2. **새 대화와 사슬(사람이 정한 것).**
   - 탭에서 harness id가 바뀌면, 까닭이 `/clear`·`/new`면 새 기록이고, fork·rewind·resume이면 같은 기록에 `link`(origin `forked`·`resumed`)한다.
   - 까닭은 harness가 알려 주는 것을 쓴다: Claude hook의 `SessionStart.source`(`startup|resume|clear|compact`), GUI adapter의 reset·fork 알림. 모르면 새 대화로 본다.
   - 탭이 다른 기록의 harness id로 바뀌면(이미 있는 대화를 열었다) 탭을 그 기록에 다시 묶는다. 지금 `conflict`로 log만 남기는 곳을 고친다.
3. **TUI turn 자격(사람이 정한 것 "가").**
   - 탭 shell env에 `LOPHN_AGENT_CREDENTIAL_FILE=<per-run>/credentials/<trm_>`를 둔다. 모든 workspace 종류(home, project, app)다.
   - hook `TurnStarted`가 오면 그 탭에 묶인 기록으로 turn 자격을 내어 file에 쓰고, `TurnEnded`·`SessionEnded`·탭 끝에서 끝내고 비운다. 지금 사람이 친 GUI turn의 자격(`personTurn`, ledger turn 없음)과 같은 모양이다.
   - GUI가 띄운 CLI도 같은 file을 쓴다. GUI→TUI 전환 뒤에도 자격이 끊기지 않는다.
   - 사람이 탭 shell에서 직접 친 `lophn`은 자격 file을 쓰지 않는다. 탭 shell이 시작 층에서 자기 pid를 env(예: `LOPHN_SHELL_PID`)로 내고, CLI는 `process.ppid`가 그 값이면 자격 file 대신 사람 자격(control connect)으로 돈다. bash·zsh·fish·PowerShell 7·5.1 시작 층에 넣는다. Windows에서 `process.ppid`가 탭 shell을 가리키는지 확인하고, 못 하면 보고한다.
   - turn hook이 없거나 session id를 알리지 않는 harness(prime-agent, command-code)는 자격을 받지 못한다. 문서에 적는다.
4. **메시지 줄(정한 것: 줄에 세워 두고 탭에 표시).**
   - 기록으로 온 메시지는 그 기록이 묶인 탭이 GUI면 지금처럼 그 탭이 가져간다.
   - TUI로 보이면 줄에 남기고 탭에 "기다리는 메시지 N" 표시를 낸다(탭 runtime 상태 칸 하나. 화면 그리기는 `sid-address`). GUI로 바꾸면 전달된다.
   - 탭에 묶이지 않은 기록은 지금 `openFor`처럼 탭을 열어 resume한다. resume이 없는 harness는 실패로 돌려준다.
5. **잃지 않기.**
   - 들여온 TUI 기록이 `lophn session list`에서 사람이 연 root의 형제로 보이는 것은 그대로 둔다. 사람이 연 대화이기 때문이다.
   - `harness_gui`는 "탭에서 도는 기록 / background 기록"의 뜻만 남기고, 숨은 쌍둥이 규칙이 필요 없어진 곳을 보고에 적는다. 지우는 것은 `sid-address`가 한다.
6. **글자 규칙.** harness id 글자 규칙 사본(`terminal-hook.ts`, `harness-process.ts`, `terminal-agents/open.ts`)을 `packages/protocol/base/harness-session-id.ts` 하나로 맞춘다.
7. **문서.** `terminal-agent.md`, `harness-gui.md`(팀원·자격·toggle), `coding-agent.md`(`harness_session`·`bind_session`이 남은 줄 71-76, 143, 165-166)를 새 모델로 고친다.

## 끝남

- `npm run check:full`이 통과한다. `boot.sh`로 core가 두 번 뜬다.
- 위험 test:
  - "TUI 탭에서 hook `TurnStarted`가 오면 그 탭의 자격 file에 증명이 써지고, `TurnEnded`면 비고 자격이 끝난다"
  - "사람이 탭 shell에서 직접 부른 `lophn`(부모가 탭 shell)은 자격 file이 있어도 사람 자격으로 돈다"
  - "`/clear`로 바뀐 harness id는 새 기록이 되고 팀 자리는 옛 기록에 남는다. resume·fork로 바뀐 id는 같은 기록에 이어진다"
  - "TUI로 보이는 탭에 묶인 기록으로 온 메시지는 전달되지 않고 줄에 남고, GUI로 바꾸면 전달된다"
- 남지 않음: `grep -rn "bind_session\|harness_session" packages tools tests`가 이미 낸 schema step SQL과 그 test 밖에 0줄이다.

## 보고

brief-template "보고" 꼴. 특히: 탭 ↔ 기록 읽는 길의 이름, 새 env 이름, Windows 확인 결과, `harness_gui`가 남은 곳.

## (lead가 더함)

`sid-store` 보고에서:
- port는 `createAgentSessions(deps)`(`packages/core/agent-sessions/port.ts`), ledger command는 `harness/link_session`·`adopt_session`·`note_session`·`rename_session`. 들여온 기록은 내장 coding agent가 없는 harness도 받게 `insertRecord`로 직접 만든다.
- `members.bind`는 `link`가 되었다. 탭이 다른 기록의 대화로 바뀌면 지금은 `conflict`로 log만 남는다(위 할 일 2에서 고친다).
- `link` origin은 지금 `bind`에서 늘 `adopted`, `ensure`에서 `created`다. member.ts가 fork·new·resume을 가리지 못하기 때문이다(위 할 일 2).
- 들여온 TUI 기록은 사람이 연 root로 열려 `session list`의 형제가 된다.
