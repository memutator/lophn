# sid-store

agent 대화 하나 = session 기록 하나 = 주인 하나를 세운다. 기록은 ledger `sessions` 행(`ses_`)이고, harness session id는 그 안의 사슬이다. 주인 module `packages/core/agent-sessions/`를 만들고, Recent 저장소를 기록으로 합친다.

- 단위: sid (wave 4)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/agent-sessions/**` (새 module)
  - `packages/core/lophn-agent/session/**` (`harness_session`을 쓰는 곳, 새 schema step file)
  - `packages/core/terminal-agents/{session-store.ts,session-store_test.ts,sessions-move.ts,sessions-move_test.ts}`
  - `packages/core/main/daemon/wiring/{harness.ts,agent-memory.ts,terminal-agents.ts}` (`ensure`·`bind`·`forget`·`describe`·`background`의 `harness_session` 읽기·쓰기, saved sessions route, data step 등록, 마지막 wiring의 schema step)
  - `packages/core/storage/migration/schema-steps.lock.json`
  - `packages/protocol/coding-agent/{terminals.ts,relay.ts,harness-host.ts}`의 saved session·카드 schema, `packages/protocol/base/` 아래 새 file 하나(harness id 글자 규칙)
  - `project-docs/flows/areas/{harness.yaml,sessions.yaml}`, 해당 `project-docs/flows/tests/*.yaml` 줄, `project-docs/module-catalog.yaml`은 lead가 넣는다(보고에 줄)
  - `project-docs/architecture/terminal-agent.md` (Recent·기록 절)
- 읽을 것:
  - 계획: `README.md`의 "session 원천" 절(계약), `session-facts.md` 1.2~1.4, 2, 5, 6
  - roadmap: `agent-protocol-skills.md` 정한 것 (사람) 8
  - architecture: `terminal-agent.md`, `harness-gui.md`(팀원), `workspace-session.md`, `agent-call.md`(닿는 범위)
  - 본보기: Orca `AgentSessionRecord`·provider handle chain(`../harness-lab/orca/orca-desktopapp/src/shared/agent-session/lifecycle/{agent-session-record.ts,provider-handles/agent-session-provider-handle.ts}`), Paseo `listByProviderSession`·"already imported"(`../harness-lab/paseo/paseo-cli/packages/server/src/server/agent/{agent-storage.ts,import-sessions.ts}`). 읽기만 한다.
- 계약:
  - 내놓는 것(`sid-runtime`·`sid-shell`이 쓴다): 주인 port. 이름과 모양은 보고에 적는다. 최소한 다음이 있다.
    - `adopt({harness, harness_id, project, worktree_id, cwd, folder_ref, account})` → `ses_`. 이미 그 harness id의 기록이 있으면 그 `ses_`를 돌려준다(유일). 없으면 내장 coding agent(`coding_<harness>`)의 기록을 열고 사슬에 `adopted`를 단다.
    - `link(session, harness_id, origin)`: 사슬에 잇는다. 다른 기록이 이미 그 harness id를 가지면 `conflict`.
    - `resolve(harness, harness_id)` → `ses_ | null`, `current(session)` → 마지막 harness id.
    - `card(session)` / `recent(project)`: 이름, 이름 고정, 제목, 계정, cwd, folder, 마지막 시각, harness, 지금 harness id.
    - `rename(session, name | null)`, `touch(session, at)`, `forget(session)`.
  - ledger: 새 표 `session_harness_ids(session, seq, harness, harness_id, origin, at)`, unique `(harness, harness_id)`. `sessions`에 카드 칸(`name`, `name_pinned`, `cwd`, `folder_ref`, `last_at`)을 더하고 `harness_session`을 지운다(표 다시 짓기는 `lophn-agent.sessions.open-harness` step이 본보기. trigger를 같이 다시 만든다).

## 할 일

1. 주인 module과 port. 쓰기는 지금처럼 ledger command(machine 자격)로 간다. 이 module 밖에서 `session_harness_ids`나 카드 칸을 SQL로 직접 읽거나 쓰지 않는다.
2. ledger step: 사슬 표, 카드 칸, `harness_session`의 값을 사슬 첫 고리(`created`)로 옮기고 칸을 지운다. 마지막 wiring의 `schemaStepsAfterTeams` 끝과 lock file 끝에 더한다.
3. `wiring/harness.ts`의 `members.ensure`(harness·project·worktree·cli로 SELECT하던 것)와 `bind`(덮어쓰기)를 주인 port의 `resolve`·`link`로 바꾼다. `describe`·`background`·`harnessHold`가 읽던 `harness_session`은 `current(session)`로.
4. Recent: `session-store.ts`를 지우고 data step(소유 wiring `terminal-agents`의 `dataSteps`)이 `<data>/terminal-agents/sessions/*.json`의 기록마다 `adopt`(이미 같은 harness id의 member 행이 있으면 그 행에 카드 칸만 채운다)한 뒤 JSON을 지운다. `terminals/saved_sessions`·`terminals/rename_saved`·`coding_sessions/forget`·`sessions-move`는 기록 위에서 같은 출력 모양으로 돈다(shell은 `sid-shell`이 바꾼다). Recent X는 `forget` 하나: 기록을 보관한다.
5. Recent 상한: 팀·call 기록이 없는 기록만 project마다 50개로 자른다(보관). 팀·call 기록이 있는 것은 자르지 않는다.
6. harness id 글자 규칙을 `packages/protocol/base/` 한 곳에 두고(`[A-Za-z0-9._:-]` 1..200), 지금 다섯 사본(`terminals.ts`, `terminal-hook.ts`, `harness-process.ts`, `terminal-agents/open.ts`, shell `tab-fields.ts`) 가운데 소유한 곳은 그것을 쓰게 하고, 소유 밖은 보고의 "넘길 줄"에 적는다.
7. `terminal-agent.md`의 Recent·기록 절을 새 모델로 고친다.

## 끝남

- `npm run check:full`이 통과한다. `boot.sh`로 core가 두 번 뜬다.
- 위험 test:
  - "같은 harness id로 두 번 `adopt`하면 기록은 하나다. 다른 기록에 이미 있는 harness id를 `link`하면 `conflict`"
  - "ledger step 뒤 기존 member 행의 `harness_session`이 사슬 첫 고리로 남고, 그 행을 harness id로 `resolve`한다"
  - "Recent data step은 JSON의 기록을 잃지 않는다: 이미 member 행이 있으면 카드 칸만 채우고, 없으면 기록을 만든다. JSON이 비었거나 없으면 아무것도 지우지 않는다"
- 남지 않음: `grep -rn "harness_session\|session-store\|SessionNote\|AgentSessionStore" packages tools tests`가 이미 낸 schema step의 SQL과 이 task의 step 주석 밖에 0줄이다.

## 보고

brief-template "보고" 꼴. 특히: 주인 port의 이름과 모양, ledger step id, data step id, 등록할 것(module-catalog 줄), 넘길 줄.
