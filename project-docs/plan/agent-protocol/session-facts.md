# Session source: code facts (read-only investigation)

Branch plan/agent-protocol, worktree .claude/worktrees/plan-agent-protocol. Nothing was edited or run (no check/test/build). The only "run" was a read-only node import of HARNESS_ADAPTERS and a read-only (mode=ro) aggregate count query on the person's ~/.lophn/lophn.db (counts only, no content).
Paths are relative to the worktree root. Line numbers are from this branch's HEAD (99de90261).

Goal under study (decided by the person): one id and one owner for an agent session. The id is the harness's own CLI session id; harness is a card field; lophn metadata (team, workflow origin, queue, turn credentials, agent_calls) hangs on that id; lophn's own agents keep `ses_`.

---------------------------------------------------------------------------------------------------

## 0. The headline findings (read these first)

1. Today a coding-agent conversation is **six** different keys, not four. In addition to the four in the brief there are two more shell-side forms: the Recent / sidebar row key `${harness}:${external_session}` (`shell/renderer/workspace/sidebar/use-panel-terminals.ts:67,102,106`) and the thread-bookmark key `<harness>:<cli_session>` (`shell/main/thread-bookmarks/store.ts:3`). Both are already "harness is a card field" in spirit.
2. There are **two classes** of ledger rows that carry `sessions.harness`: member rows (`harness_gui=1`, a hidden twin of a terminal tab) and background harness rows (`harness_gui=0`, a lophn custom-harness agent run headless from Home/App/Job, or a `spawn`ed harness child without a tab). The brief and roadmap talk about the first; the second is not decided (open question Q1).
3. TUI-only conversations have **no ledger row at all today**. Their only record is tracker memory (`Entry.session`) plus the session-store JSON (Recent). So "TUI is a team member" = a new materialization point, not a rename.
4. The ACP id (`guiSessionId`) is a **view address** (the tab's `trm_` ULID, stable across toggle and across CLI-session changes). The harness id is a **conversation id that changes inside one tab** (fork, `/new`, `/clear`, session switch). They cannot be the same key without re-addressing ACP by tab (`trm_`). This matches roadmap "the tab is called only by trm_".
5. Team identity currently **follows the tab across harness-id changes** (`member.sync` -> `bind(session, cli)` overwrites `sessions.harness_session`). Keying team metadata on the harness id turns every fork / `/new` into an identity event (Q2).
6. `spawn` mints `ses_` **before** a harness id exists (`directory.ts:325` `member?.id ?? tx.newId("ses")`, output `{session: ses_, call}` in `protocol/lophn-agent/a2a.ts:99`). Only Claude can be given an id up front (`--session-id`, see claude.ts `sessionId: uuidOf(ids)`); Codex/OpenCode/omp/Antigravity learn it after start. So a "pending" state or an alias is unavoidable for lophn-opened conversations (Q3).
7. `agent_calls` finished rows are immutable by trigger (`agent_calls_finished_stays`, `core/router/schema.ts`) and `sessions` has `sessions_identity_immutable` (id cannot be updated). Any re-key of member ids must drop and recreate those triggers inside a `foreignKeys: "off"` rebuild step (precedent: `lophn-agent.sessions.gui-member` and `.open-harness` rebuilds).

---------------------------------------------------------------------------------------------------

## 1. Every place a coding-conversation id is minted, stored, looked up

### 1.1 Id forms in play

| form | where minted | where it lives | notes |
|---|---|---|---|
| `trm_<ULID>` | PTY host when a terminal opens (`core/terminals/host/main.ts`) | tracker maps, `TerminalRuntime`, credential file name (`terminal-agents/credential-file.ts:22`), layout JSON tab key | the place; stays |
| `term:trm_…` | `terminalSessionId()` `protocol/lophn-agent/session-tag.ts:9` | env `LOPHN_SESSION_ID` of the tab shell and every child (`terminals/host/main.ts:222`, GUI-launched CLI `terminal-agents/gui.ts:304`), `SessionInfo.session` for kind `terminal` (`lophn-agent/session/lifecycle.ts:153`), attention/unseen keys (`attention/triggers.ts:160`), notice IPC regex (`shell/ipc/notice.ts:11`), phone push target (`mobile/src/push/target.ts:7`), jobs "person-driven" test (`jobs/ports.ts:193`, `wiring/jobs.ts:310`, `jobs-registration.ts:142`), CLI roster guard (`cli/main.ts:364`) |
| `ses_<tab ULID>` (ACP / GUI id) | `guiSessionId()` `session-tag.ts:18` (strips `trm_`, prepends `ses_`) | `CodingSession.session` (`protocol/coding-agent/relay.ts` `codingSessionSchema.session = idSchema("ses")`), every `acp/*` route (`protocol/acp/routes.ts` 8 `idSchema("ses")`, `acp/input.ts`, `acp/mentions.ts`), `AcpUpdated` event subject, phone `coding_sessions` rows, `member.ts:604,643` (ACP `send`/`remove_queued`), `open.ts:282`, `coding-sessions.ts:146,164,202`, `cli/commands/ui.ts:29`. Reverse mapping is duplicated: `terminalOf = trm_${session.slice(4)}` in `coding-sessions.ts:83`, `wiring/ui-surfaces.ts:38`, `shell/renderer/workspace/workspace-window.tsx:1628`. No ledger row. |
| member `ses_` (ledger) | `members.ensure` (`wiring/harness.ts:388-429`, `ids.newId("ses")` at 410) when the GUI handle first reports a CLI session id; `openForAgent` (431-457, custom harness agent profile tab, `external_session_id: null`); `spawn` via Router `directory.open` (`lophn-agent/workspaces/directory.ts:325`) | `sessions` row `harness_gui=1`; `agent_calls.from_session/receiver_session`; `messages/turns.session`; `sessions.spawned_by`; `workflow_tasks.handle_ref`; credential actor `agent:<ses_>` | the "team member" identity |
| `harness_session` / `external_session` / `cli_session` | the harness itself (hook payload `session_id` etc., GUI adapter `session_changed`) | `sessions.harness_session` column (45 lines refer to `harness_gui`, 28 to `harness_session`), session-store JSON `external_session`, `ACP AcpSessionMeta.cli_session`, `TerminalSessionReport.cli_session`, `TerminalAgent.session` (tracker `Entry.session`), `terminalsOpen.resume.external_session`, `terminalGuiPayload.resume` | 113 `cli_session` lines in 40 files, 54 `external_session` lines in 16 files |
| `${harness}:${external}` | shell | sidebar Recent row key (`use-panel-terminals.ts`), `thread-bookmarks.json` key, `hidden-recent` localStorage key (`lophn.recent.hidden.<project>`) | already a composite card key |

### 1.2 Per file (non-test unless noted)

**`packages/core/terminal-agents/tracker.ts` (986 lines)**
- `Entry.session` (line ~130): harness session id learned from hook (`signal.external_session`, lines 748-768: any signal with a different id replaces it; clears title/name/pinned, keeps `subagentParent`), from process argv (`deps.sessionOfProcess`, 571; `expectResume` 264 `expectedResumes`), or `seeded`.
- `deps.sessionSeen` (92, called 881) -> `service.ts:220` -> session-store `note`. `deps.lookupSession` (100, `hydrate` 333) -> `service.ts:245` reads saved title/name/pinned.
- Antigravity subagent filter (`isAntigravitySubagent`, lines 563-730) so child conversation ids never become `entry.session`.
- Signals consumed: SessionStarted, TurnStarted, TurnEnded, PermissionRequested/Resolved, SessionEnded, SessionNamed, ChildStarted/Ended (`AgentSignal` lines 12-47).

**`packages/core/terminal-agents/coding-sessions.ts` (487)**
- `reports()` (96-143) builds `TerminalSessionReport[]` from tracker `runtime.agent` plus GUI `gui.tabSessions()`; `cli_session` = GUI handle's (`tab.cli_session`) or tracker's `agent.session` (precedence flips with `guided`).
- `row()` (152-176): `session: guiSessionId(report.terminal_ref)`; `reportOf(session)` (145) matches by recomputing `guiSessionId`; `handleOf(session)` = `gui.current(terminalOf(session))`.
- `attached` map and `inputKeys` keyed by the `ses_<tab>` id. Everything memory only, no ledger.

**`packages/core/terminal-agents/session-store.ts` (209)** (Recent)
- `<data>/terminal-agents/sessions/<project>.json` (`sessionsFolder`), record `{harness, external_session, project, folder_ref, cwd, title, name, pinned, started_at, last_at, harness_account}`, cap `MAX_SESSIONS = 50` per project, key `(harness, external_session)`. API `list/accountOf/note/rename`. Written from three places in `service.ts` (230 hook `sessionSeen`, 494 antigravity external name, 534 GUI `noteFromState`), `renameSaved` (677), `savedSessions` (656, filters Antigravity subagents), `sessions-move.ts` (moves records between projects).
- On this machine: 6 files, 165 records.

**`packages/core/terminal-agents/member.ts` (1049)** (GUI tab <-> ledger member)
- `HarnessMembers` port (lines 79-186): `ensure` (find/open ledger member by `(harness, project, worktree_id, cli_session)`), `openForAgent`, `bind(session, cliSession)`, `next/start/credential/record/finish/failCall/describe/background/forget/holding/failQueued/end/onQueued/onTurnClosed/personTurn*`.
- `createGuiMembers` (233+): `byTerminal: Map<trm_, Member>`; `Member.session` is the ledger `ses_`, `Member.cli` the harness id; `sync()` (491-531) reacts to ACP `session_changed|session_reset`: if `member.session === null` -> `ensure` (reuse an open member row with same cli id unless `taken`), else `bind`. `expect(terminal, session, project)` (975) pre-binds a core-opened tab. `sessionOf(terminal)` (986) is the lookup used by `service.ts:321`, `ui-surfaces.ts:73/110`, `coding` agentOf/workflowOriginOf.
- `deliver()` (533-650): one queued input -> `members.start` (ledger turn + credential) -> `handle.input({type:"send", session: guiSessionId(terminal), …})`; `waitForTurn` 30 s; `endInjected` (722) writes last agent text + `finish` + `failCall`; `personTurn` (686) issues a credential with a turn id that has **no ledger turn**.
- `openFor` (324): input for a member with no tab -> opens a terminal with `<cli> --gui [--resume <cli session>]`, `OPEN_WAIT_MS` 60 s, `OPENED_PER_PROJECT` 8, `OPEN_QUEUE_WAIT_MS` 30 min.

**`packages/core/terminal-agents/gui.ts` (678)**
- `terminalOf()` (~286-320) builds the CLI env for a GUI-launched CLI: hook env, account env, `LOPHN_SESSION_ID = term:<trm_>` (304), and `LOPHN_AGENT_CREDENTIAL_FILE` only when `deps.member(...)` returns a credentialFile (project tabs only; set in `service.ts:321-329`; Home/app tabs get none).
- `toggle` (473-530): TUI->GUI requires `tui.session` (tracker id) else `no_session`; passes it as resume. GUI->TUI uses the adapter's `tuiCommand` (claude.ts:4185: `--session-id|--resume <cliSession>` + carried flags; **no credential env**).
- `tabSessions()` (~540-590): per-tab `cli_session`, `stickyTitle`, `handoff`.

**`packages/core/terminal-agents/open.ts` (377)** `CLI_SESSION = /^[A-Za-z0-9._-]{1,200}$/` (line 16, no `:`, differs from the `[A-Za-z0-9._:-]` forms below). `resumable()` (104-157) resumes a **ledger** harness session by `row.cli_session`; `send()` opens a GUI tab (`ses_<tab>` returned at 282); `member()` (297) opens a tab for a member; `newSession` (wiring `terminal-agents.ts:932`) pre-mints a `ses_` for plugin hook `session.opening`.

**`packages/core/terminal-agents/background.ts` (988)**: headless ACP runner for harness rows with no tab. Keyed by ledger `ses_`; credential file keyed by `ses_` (`files.pathOf(session)`, lines 782-794), env `LOPHN_SESSION_ID = ses_`, `bind(runner.session, cli)` at 237-242, resume with `info.cli_session` (799).

**`packages/core/terminal-agents/service.ts` (770)**: wiring of tracker + store + gui + members + background + coding; `member:` callback (321) is the **only** place deciding who gets a credential file env (`project(ref).startsWith("prj_")`). `dismiss` uses `terminalSessionId` (215). Hook entry `tracker.hook(...)` at 639.

**`packages/core/terminal-agents/hold.ts`**: `terminalRef -> ledger ses_` hold so background does not start a second process on the same CLI session; heartbeat to `ctx.harnessHold`.

**`packages/core/terminal-agents/credential-file.ts` / `protocol/coding-agent/credential-env.ts`**: `LOPHN_AGENT_CREDENTIAL_FILE`, `PERSON_SHELL_ENV` (empty value for the person's `!` shell), `PERSON_SHELL_PREFIX`.

**`packages/core/main/daemon/wiring/harness.ts` (913)** the ledger/queue port
- `createQueue()` (line ~145): in-memory harness queue keyed by ledger `ses_`.
- `harnessSession(session)` (166): loads row, `harnessOf` (forbidden if `row.harness === null`), `forkedHarnessSession`.
- `ctx.provide("harnessHold")` (194): TUI open of a **background** row: rejects `harness_gui`, non-project workspace, `harness_session === null` (conflict "has not run yet").
- `members` object 385-805: SQL on `sessions where harness_gui = 1 and lifecycle='open' and harness=? and project=? and worktree_id is ? and harness_session=?` (392-394 `ensure`, 748-750 `forget`); `describe` (547-575), `background` (588-612) read `harness_session` as `cli_session`.
- `isMember` (810) + `memberOf` cache -> `hidingSessions` bus filter (`core.ts:532`, `remote.ts:955`).
- `unstartedHumanMessages` replay (869-889): after restart only **human** messages are re-queued; call/reply inputs are not (callers get `lophn_restarted`).
- TurnEnded subscriber (894-905) ends the credential and clears queue running flag.

**`packages/core/main/daemon/wiring/harness-credential.ts` (77)**: `createHarnessCredentials.issue/lease` -> `registry.issue({actor: "agent:<ses_>", principal, scope: {operations: harnessOperations(workspace.kind), targets: {session, turn}}, conditions: agentConditions({session, turn, process: "harness", workspace})})` then `deps.record` to the ledger; `end(turn)` = `registry.endBy("turn", turn)`; ends on TurnEnded.

**`packages/core/main/daemon/wiring/terminal-agents.ts` (1193)**: 398 credential files (`run.dir/credentials`), 408 `members: () => ctx.peek.harnessMembers`, 937-957 `openAgentSession` + `bindTerminal`, 1084-1115 `a2aSessionList` read is wrapped so member rows show the live tab state/title (`memberLook` via `agents.members.live(session)`), `terminalsSavedSessions` read (1117+).

**`packages/core/main/daemon/wiring/ui-surfaces.ts`**: `terminalOf` duplicate (38); `allowed()` (73) compares `members.sessionOf(terminalOf(session)) === caller.id`; `appCatalogs` (110) falls back to member row.

**Other wiring that tests `harness_gui` (hidden twin rule)**: `wiring/attention.ts:45`, `session-snapshots.ts:118`, `router.ts:408,450`, `host-queue.ts:943`, `core/lophn-agent/session/{lifecycle.ts:143,191,233, reads.ts:101}`, `core/workflows/{store.ts:69,678-715, reads.ts:182,196,295}`, `protocol/workflows/instances.ts:455`, `shell/renderer/workspace/{source.ts:168, kinds/workflow.tsx:289}`. 45 lines in 20 files.

### 1.3 Ledger sessions table (`packages/core/lophn-agent/session/`)

Schema steps that define the columns (immutable once released, `schema-steps.lock.json` at `packages/core/storage/migration/schema-steps.lock.json`):
- `model.ts:180` step `lophn-agent.sessions.harness`: `harness`, `harness_session` (check: not null needs `harness not null` and length > 0), `sessions_harness_immutable` trigger.
- `gui-member-schema.ts`: rebuild adding `harness_gui` (check `harness_gui = 0 or harness is not null`), harness enum widened (rebuild with `foreignKeys: "off"`).
- `open-harness-schema.ts`: rebuild, `harness` = text length 1..200; columns now `id, agent, project, app, workspace_kind, workspace_id, title, lifecycle, forked_from_session, forked_from_through_seq, model_selection, compaction_*, skip, created_seq, state_seq, harness, harness_session, called_from_kind/id, spawned_by, opened_by_app, harness_gui, opened_by_machine, runs_on, workflow_origin (json), permission_mode, worktree_id, opener, credentials (json), harness_account`; indexes `sessions_agent`, `sessions_workflow_instance`; triggers `sessions_harness_immutable` (harness, harness_gui), `called_from`, `spawned_by`, `sessions_identity_immutable` (id, agent, project, app, workspace_*, forked_from_*, created_seq), `opened_by_app`.
- `harness.ts` `createHarnessCommands.bind` (`bindHarnessSession`, machine only): overwrites `harness_session`, bumps `state_seq`. `forkedHarnessSession` (97-122): a forked harness row with no id inherits the source's id only if fork point == source's last message and same harness.
- `commands.ts:204` `memberOpen` (`openHarnessMember`): `startSession(... tab: true)`; then sets `harness_session` if `external_session_id !== null`. Conflict only on duplicate `id`; **there is no uniqueness on `(harness, harness_session)`** (the dedupe is the SELECT in `ensure`, run on a single serial chain `member.ts chain`).
- `directory.ts:113` `transport = row.harness === null ? "lophn" : "harness"`.

### 1.4 Tables with a session reference (all must be re-keyed if member ids change)

Columns (from the schema steps): `acp_items.session` (FK, cascade), `agent_calls.from_session`, `receiver_session`, `remote_session` (+ JSON column `"to"` holding `CallTarget` with a session), `checkpoints.session`, `memory_entries.session`, `memory_entry_changes.session`, `messages.session` and `messages.from_ref` (FK restrict), `model_calls.session`, `reverts.session`, `rewinds` (rewind/schema.ts 2 FKs), `session_compact_requests.session`, `session_waits.session`, `sessions.forked_from_session`, `sessions.spawned_by`, `turns.session`, `ui_surfaces.session` (FK cascade), `job_runs.session` (`core/jobs/schema.ts:35`), `workflow_tasks.handle_ref` (`workflows/tasks-schema.ts:29`, indexed), `workflow_lines.data` JSON (`$.session`, `$.receiver`), `share_requests.session` (retired), follow-ups `fup` `session` (`protocol/base/follow-ups.ts:42`), `events.subject/actor/payload` (append-only; `events_no_update` trigger; 0 rows for member subjects on this machine), tool_calls/usage tables via turn.
Non-ledger refs: shell layout JSON tab `owner` (`shell/main/workspace/schema.ts:37`, `idOf("ses", owner)`) and tab `fields.session` (`shell/renderer/workspace/agent/tab-fields.ts:4`, `SESSION_ID = /^ses_ULID$/`), `thread-bookmarks.json`, `hidden-recent` localStorage, session-store JSON.

### 1.5 Validators that would receive a harness id (`idSchema("ses")` and friends)

`idSchema("ses")` = `^ses_[0-7][0-9a-hjkmnp-tv-z]{25}$` (`protocol/base/ids.ts:67`). A UUID (Claude, Codex, omp, Antigravity) fails it; an OpenCode `ses_…` id usually fails it too (different alphabet and first char) and may accidentally pass for no reason, so shape cannot tell kinds apart.
- Counts: 231 `idSchema("ses")` uses in 79 non-test files; `Id<"ses">` 349 uses in 74 files.
- Biggest: `protocol/lophn-agent/sessions.ts` (24), `workflows/instances.ts` (11), `reverts.ts` (11), `calls.ts` (11), `agent-sessions.ts` (10), `host-queue.ts` (9), `acp/routes.ts` (8), `core/router/commands.ts` (8), `messages.ts` (7), `coding-agent/relay.ts` (7), `workflows/commands.ts` (6), `a2a.ts` (6), `session-lifecycle.ts` (5), `mail.ts` (5), `inputs.ts` (5), `runs/runs.ts` (4), `traces.ts`, `harness-host.ts` (4).
- Identity/actor: `protocol/base/actor.ts:14` `agentIdSchema = union(idSchema("ses"), idSchema("asg"))`; `actorSchema = prefixed("agent", agentIdSchema)`; `parseActor` is what every handler uses to get `actor.id` (`router/reads.ts:39`, etc.). `protocol/server/identity.ts` (1), `follow-ups.ts` (1), `jobs/jobs.ts` (2), `apps/*` (about 12), `remote-client/connection.ts`.
- Shell: `shell/ipc/annotation.ts:10`, `shell/ipc/notice.ts:8` (ses regex) and 11 (`term:` regex), `shell/ipc/artifact.ts:83`, `shell/ipc/harness-widget.ts:19`, `shell/main/workspace/schema.ts:37`, `shell/renderer/workspace/agent/tab-fields.ts:4`.
- Already-polymorphic refs (the shape to extend): `protocol/lophn-agent/session-lifecycle.ts:28` `sessionRefSchema = union(idSchema("ses"), /^term:.+$/)`, `SessionInfo.kind: "lophn"|"harness"|"terminal"`, `terminal.cli_session`.
- Existing harness-id charsets: `protocol/coding-agent/terminals.ts:140-143` `externalSessionSchema` (`1..200`, `[A-Za-z0-9._:-]`), `terminal-hook.ts:45` resume regex `^[A-Za-z0-9._:-]{1,200}$`, `harness-process.ts:6` `^[A-Za-z0-9_][A-Za-z0-9._:-]{0,199}$`, `shell tab-fields TAB_KEY`, `open.ts:16` `[A-Za-z0-9._-]{1,200}` (no colon), `harness-host.ts` `external_session_id` = string 1..256, ledger check `length(harness_session) > 0`.

### 1.6 Router addressing, `session list`, phone, sidebar

- Router (`core/router/router.ts`): `addressingOf(to)` (`router/model.ts:101`): `{session}` | `{agent, workspace?}` | `{agent, session, fallback}`; `resolve()` (386-470) `directory.find(sesId(addressing.session))` -> `TargetSession` (needs a **sessions row**: `transport`, `accepting`, `spawned_by`, `virtual_parent`, `runs_on`, `opened_by_machine`). `reachRelation(sender, receiver)` (`model.ts:115`) computes parent/child/sibling from `spawned_by`, `editor`, `virtual_parent` (person root siblings, workflow root siblings). A TUI conversation with no row cannot send or be sent to.
- Remote (other computers): mail carries `ses_` (`protocol/lophn-agent/mail.ts` `from.session`, `spawn: {session}`), `agent_calls.remote_session`, `runs_on`; `spawn --on` lets the origin machine mint the member id (`RouteInput.member`, `router/ports.ts:138`).
- `lophn session list` = `a2aSessionList` (`protocol/lophn-agent/a2a.ts:180`, handler `core/router/reads.ts:29-89`): iterates `directory.listAround(me)`; each entry is a ledger row with `relation`, `state` (working/idle/dead), `last_answer`; output `session: idSchema("ses")`. Wrapped at `wiring/terminal-agents.ts:1084-1115` to overlay live tab state and title for member rows. Shows only reachable (parent/child/sibling, 30 person-root siblings max). Terminal (TUI-only) conversations never appear.
- `app_sessions.list` (`session-lifecycle.ts`, `core/lophn-agent/session/lifecycle.ts:189-196`): union of `sessions where harness_gui = 0 and runs_on is null` (kind lophn/harness) and `terminals` map (kind `terminal`, id `term:<tab>`, `terminalInfo` 133). `find()` (214) branches on `TERMINAL_SESSION_PREFIX`. Members are excluded because the terminal row already exists.
- Phone: `coding_sessions/{list,switch_plan,switch,open,cli_sessions,…}` (`protocol/coding-agent/relay.ts`), `packages/mobile/src/data/coding.ts` uses `session` as the ACP id; terminals open as `term:<terminal>` (`mobile/src/screens/session/new-session.tsx:186`, `screens/terminal/index.tsx:70`), push target `term:` (`mobile/src/push/target.ts:7`). `packages/mobile` is outside the root workspace/check (AGENTS.md).
- Sidebar (`shell/renderer/shell/left-sidebar-model.ts`): `SidebarSession.kind: session | draft | terminal | workflow | member`; terminal rows (`left-sidebar-workspaces.ts:381-475`) come from `PanelTerminal` (`use-panel-terminals.ts`): live rows from tab store `agent` (`isLiveAgent`), Recent rows from `terminals/saved_sessions` (session-store), merged by `${harness}:${external_session}`; remote machines' terminals from their `coding_sessions/list` (`remote:{machine,terminal,tab,harness}`). Rename of a Recent row -> `terminals/rename_saved`; remove -> `hidden-recent` (localStorage) + `coding_sessions/forget` (`forgetSaved`, archives the member). `kind: member` is a **different thing** (a team member running on another computer, `runs_on`).

---------------------------------------------------------------------------------------------------

## 2. Who owns which data, who writes it, where it is duplicated

| fact | places that hold it | writer(s) |
|---|---|---|
| conversation id (harness) | tracker `Entry.session`; GUI `AcpSessionMeta.cli_session` (handle state) + `Tab.stickyTitle.cli_session`; `Member.cli` (member.ts); `sessions.harness_session`; session-store `external_session`; `TerminalSessionReport.cli_session`; `CodingSession.cli_session`; background runner `runner.cli` | hook `external_session` (tracker); ACP `session_changed`/`session_reset` (member.sync -> `bindHarnessSession`); `members.ensure`/`openForAgent`; session-store `note` (3 callers in service.ts); background.ts 237 |
| title (first prompt / harness title) | tracker `Entry.title`; ACP `session.title` + `stickyTitle`; session-store `title`; ledger `sessions.title` (member: set from the first call text, `ai-title`, `rename`); `TerminalAgent.title/name` in runtime | tracker TurnStarted prompt; ACP; `store.note` (old non-null title never overwritten); `SetSessionAiTitle`, `RenameSession` |
| name (harness-given / pinned by person) | tracker `Entry.name/pinned`; session-store `name/pinned`; `guiSaved` map in service.ts (hydrate) | hook `SessionNamed`; `terminals/rename_saved` (`renameSaved` -> `store.rename` + `tracker.renameSession`); antigravity summary DB |
| account (Claude Code / Codex login folder) | ledger `sessions.harness_account`; session-store `harness_account` (first note wins); `harnessAccounts.terminalAccount(terminalRef)` (tab binding, memory) | `openHarnessMember` (`bound.account` from the tab); `store.note`; tab open (`terminals/open`) |
| state (running/waiting/idle/unknown) | tracker (TUI: hook-driven), GUI `handle.state().turn.phase`, `members.live()` (member.ts 995), ledger-derived `sessionStateOf` (turns table), `TerminalSessionReport.state`; workflow reads override member rows to `unknown` when idle (`workflows/reads.ts:182,196`) | tracker; ACP; Router reads |
| team relation (parent/child/sibling) | ledger `sessions.spawned_by`, `opener`, `called_from_*`, `opened_by_app/machine`, `runs_on`; derived `virtual_parent`, `editor` | `directory.open` at spawn (immutable by trigger) |
| message queue | in-memory `createQueue()` (`wiring/harness.ts`), ledger `messages` (+ `agent_calls.consumed`), ACP handle `state.queued` (injected inputs), tab-less `Pending/OpenWait` in member.ts | Router `HarnessInputTransport.deliver` -> `HARNESS_QUEUE_PUT_TOPIC` -> `QUEUE_PUT_TOPIC`; `members.next/start`; `queue.take` |
| turn credential | registry (actor `agent:<ses_>`, targets {session, turn}) + ledger credential record + credential file `credentials/<trm_>` (GUI) or `credentials/<ses_>` (background) | `createHarnessCredentials` (harness wiring); `member.ts writeFile/clearFile`; `background.ts` 782/851 |
| call rows | `agent_calls` (`from_session` for calls the member sends, `receiver_session` for calls it receives), `workflow_tasks.handle_ref` | Router; `failHarnessMemberCall` |
| workflow origin | ledger `sessions.workflow_origin` JSON (+ index `sessions_workflow_instance`); `describe().workflow_origin`; `coding.workflowOriginOf(terminal)` (memory, via `members.sessionOf`); shell tab placement (desk/group) | Router `directory.setWorkflowOrigin` at open |
| worktree | ledger `sessions.worktree_id` (immutable); `TerminalRuntime.worktree_id`; tab layout `worktree` field | `startSession`; `terminals/open` |
| harness / runtime | ledger `sessions.harness` (`claude-code`, `codex`, … runtime names) vs card/tab `harness` id (`claude`); mapping `harnessOfRuntime/runtimeOfHarness` (`protocol/coding-agent/harness-adapter.ts`) | static |
| folder / cwd / project | session-store `folder_ref`, `cwd`, `project`; ledger `workspace_id`, `agent`; `TerminalRuntime` | `store.note` (first note wins for the folder), `startSession` |
| time (started/last) | session-store `started_at`, `last_at`; ledger `created_seq`, `LAST_ACTIVE` subquery | `store.note`; ledger |
| Recent visibility | shell `hidden-recent` (localStorage per project) + `coding_sessions/forget` (archives member) | sidebar remove handler |

Duplicated facts (same fact, more than one owner): conversation id (x6 above), title (x4), name (x3), account (x3), state (x4 derivations), workflow origin (ledger + memory map + tab layout), hidden/forget (localStorage + ledger archive), member<->tab binding (`Member.session`, `pending`, `bindTerminal/expect`, `memberOf`).

---------------------------------------------------------------------------------------------------

## 3. Turn credentials

**Where issued today**
- GUI member input turns: `member.deliver` -> `members.start(session, message)` (`wiring/harness.ts:490`) -> `beginTurn` (issues `turnCredentials.issue({session, turn, workspace})`, ledger `StartTurn` with `input_message`, then `queue.take` + `setRunning`). Credential token written to `credentials/<trm_>` when the ACP turn that took the input starts (`bindInjected` -> `writeFile`, member.ts 654-684).
- Person-typed GUI turn: `update()` on ACP `turn_started` with no injected turn -> `personTurn` -> `members.credential(session)` (`wiring/harness.ts:506`): `turn = newId("trn")` and a credential, **no ledger turn row**. Ended by `endTyped` (member.ts 703) on `turn_ended`.
- Background: `background.ts` 607 (`members.start`) and 851 (credential file keyed by the ses_).
- Extension tool calls: `lease/release` for single-call credentials.
- Scope: `harnessOperations(workspace.kind)` (`core/agent-workspaces/credentials.ts:86`) derived from `commandsForWorkspace(kind)`. A new CLI command is authorized automatically if `workspaces` lists the kind. `ask.secret` model: `who.conditions.session/turn` (`wiring/input-request.ts:244-275`).
- Credential ends on TurnEnded (`wiring/harness.ts` bus subscriber) and on `members.end(turn)`.

**Why TUI and GUI->TUI conversations get none**
1. The env is decided once when the CLI is spawned: `gui.ts terminalOf()` adds `LOPHN_AGENT_CREDENTIAL_FILE` for a GUI-launched CLI only. The tab shell (where the person types `claude`) has `LOPHN_SESSION_ID=term:<trm_>` and the hook env but no credential env (`terminals/host/main.ts:216-222`).
2. `adapter.tuiCommand()` (claude.ts:4185-4220 and the other adapters) returns executable, args and (optionally) env of the TUI process; no credential env.
3. No code path writes a credential file for a TUI turn: `tracker.hook` handles TurnStarted/TurnEnded for the tab state only (`tracker.ts:776-850`); nothing in `service.ts` calls `members.credential` from a hook. `member.ts` only reacts to ACP handle updates.
4. The CLI refuses roster-changing commands in `term:` tabs (`cli/main.ts:362-371`, `ROSTER_CHANGING_COMMANDS`) because the tab shell is the person's token. Without a credential file the CLI uses the person's token; `spawn/message/resume/session/agent` need an agent actor so they fail (`unauthorized`/`forbidden`).
5. Home and app tabs: `service.ts:321` returns null unless `project(ref).startsWith("prj_")`.
6. No ledger row for a TUI-only conversation (no `agent:<ses>` actor can exist).

**What a credential needs**: `(session, turn)` + workspace kind for operations; actor `agent:<ref>`; `directory.find(ref)` must find a row for any team command; `turn` need not be a ledger turn (person-typed turns prove it), but handlers that look at the turn row (`modeOf(turn)` in `ask.secret`, `memory` `traceOf`) need care.

**How hooks report turn boundaries for TUI** (`protocol/coding-agent/hook-signal.ts`, `hookSignalOf` 150-170; per-harness `events` map in `protocol/coding-agent/harness-adapter.ts`)
- `HookSignal.type` in {SessionStarted, TurnStarted, TurnEnded (outcome, message, children), PermissionRequested/Resolved, SessionEnded, SessionNamed, ChildStarted/Ended}; `external_session` is read from **any** event via `adapter.session.id` paths.
- Generic `commandHookSignal` covers claude-shaped hooks; special handlers `opencodeSignal` (opencode/kilo/mimocode: `session.status` busy|retry -> TurnStarted, idle -> TurnEnded carrying `lophn_outcome`/`lophn_message`), `piSignal`, `ompSignal`, `ampSignal`.
- Read-only survey of `HARNESS_ADAPTERS` (25 adapters): hook format present for 24 (only `prime-agent` has none). `session.id` hook paths: 23 of 25 give an id (`session_id` for most; `properties.sessionID` for opencode/kilo/mimocode; `conversation_id` cursor; `conversationId` antigravity; `taskId` cline); **`command-code` and `prime-agent` give none** (`id: []`). `session.resume` is null for pi, amp, muse, codebuddy, command-code, prime-agent, mimocode (they cannot be reopened by id).
- TurnStarted subtleties already handled in `signalOf`: letta slash commands, subagent payloads (`isSubagent`, per harness), `PostCompact manual` becomes a synthetic interrupted end, `StopCancelled`, Antigravity needs `fullyIdle`.
- Not every harness reports a start: claude, codex, kimi, … yes; opencode via `session.status`. Antigravity TurnEnded only when `fullyIdle`.
- Therefore the hook-driven TUI turn is: TurnStarted -> issue credential (like `personTurn`) -> write file `credentials/<trm_>` -> TurnEnded/SessionEnded -> end + remove. Needs: the TUI process to have the env (see Q4), and a record for the conversation id.

---------------------------------------------------------------------------------------------------

## 4. Message delivery

- Router -> `HarnessInputTransport.deliver` (`core/lophn-agent/session/harness.ts`): `put()` writes the ledger message (for non-human kinds via `deps.record`) and pushes `HARNESS_QUEUE_PUT_TOPIC` after commit. `harnessWiring.writer` maps it to `QUEUE_PUT_TOPIC`, `createQueueApplier` puts into the in-memory queue and then notifies `queued` listeners (`wiring/harness.ts` ~847-866).
- GUI tab member: `member.ts listenQueue` -> `deliver(member)` (only if tab `idle`: handle state exists, turn null/ended, ACP `queued` empty, nothing `injected`/`typed`/`finishing`). Steps: `members.next` (head of queue, wraps with `inputParts` and `messageBody` read), `members.start` (ledger turn + credential), plugin hook `turn.starting` (deny -> failed turn + `failCall`), then `handle.input({type:"send", delivery:"next_turn", key: "lophn:<msg>"})`. `INJECT_WAIT_MS` 30 s waits for the adapter to open the turn (removes the queued message otherwise). One input = one turn. Result: last agent text recorded on the ledger turn, `finish`, and core's auto-reply (`wiring/turn-result.ts`) sends the result call back; no text -> `failCall(receiver_ended)`.
- Member with no tab: `openFor` opens a terminal (`<cli> --gui --resume <cli id>` or fresh) after `session.opening` hook, 8 per project, 60 s to stand up, otherwise `failQueued` (calls fail, queue cleared).
- Background runner (`terminal-agents/background.ts`): `onQueued` + startup sweep + 1 s sweep (`BACKGROUND_SWEEP_MS`), up to 8 concurrent, per session ACP handle with `terminal: null`, auto-rejects approvals/questions (`approve` uses permission_mode, else rejects), idles out after 15 s unless held.
- Tab shows TUI: **restart** harnesses (Claude Code, omp, Antigravity): the GUI handle is closed, `member.handle === null` so `idle()` is false and delivery waits (docs say "restart tab on TUI waits"); no tab is reopened (the member still exists). **shared** harnesses (Codex, OpenCode): handle and server stay, so delivery continues and the TUI client sees the turn. A background row opened in TUI is held (`harnessHold`), its queue is not drained (`wiring/harness.ts` 477, 495). `harnessHold.open` rejects `harness_gui` rows.
- A never-materialized TUI conversation: no row, no queue; Router cannot address it (`directory.find` fails -> `not_found`).
- Restart durability: queue is memory; only unstarted **human** messages are replayed; call/step/run inputs are not (`workspace-session.md` decision).

---------------------------------------------------------------------------------------------------

## 5. Harness session id properties

| harness | how the id reaches lophn | when | changes | format observed / known |
|---|---|---|---|---|
| Claude Code (GUI) | adapter has it before start: for a fresh tab `open({sessionId: uuidOf(ids)})` mints a uuid; `system init` message `session_id` confirms (`claude.ts:2656`, `changed({cli_session})`) | immediately; `forkable` start publishes `cli_session: null` until init (claude.ts:3272) | `/clear` (`clear()` 3883, new `sessionId`), `openSession(target)` (3892, switch), fork (new id), `reopen` | uuid 36 chars (69 member rows here) |
| Claude Code (TUI) | hook `session_id` on any event | SessionStart/first hook; argv `--resume` for seeding | same causes | uuid |
| Codex (GUI) | `useThread(opened)` -> `change({cli_session: threadId})` after `thread/start|resume` (codex.ts:3271); meta published with null first (1468) | after thread open | `/new`, `session_reset`, fork | uuid-like thread id (4 member rows) |
| Codex (TUI) | hook `session_id` | first hook | same | same |
| OpenCode (GUI) | `publishMeta({cli_session: id})` after `api.get(id)` (opencode.ts:2717); `session_changed` emitted 1103 | after server session created/opened | `session_reset` 2776, fork/new | `ses_` + base62-like (shape differs from lophn ULID; **starts with `ses_`**) |
| OpenCode (TUI) | plugin payload `properties.sessionID` | first `session.status`; no SessionStart mapping | same | same; child (subagent) ids also `ses_…`, plugin tags them `lophn_child` |
| omp (GUI) | `meta().cli_session` (omp.ts:1593), `session_changed` 1647; reset 2780 | after rpc session | new/switch | uuid (3 rows) |
| Antigravity (GUI) | ACP session id = TUI conversation id (`agy --conversation <id>`) | after ACP new session | | uuid (135 member rows) |
| Antigravity (TUI) | hook `conversationId`; subagent conversations filtered via parent/root ids or summary DB (`isAntigravitySubagent`) | | `lastUserInput` rule: new conversationId starts new tracking | |
| pi, amp, muse, codebuddy, hermes, cursor, copilot, kimi, kiro, grok, droid, devin, qwen, qoder, cline, letta, kilo, mimocode | hook only | see `harness-adapter.ts` `session.id` | | uuid / vendor strings; cline `taskId`; cursor `conversation_id` |
| command-code, prime-agent | no id in hooks | never | | not addressable by id |

Facts for the design:
- **Uniqueness**: on this machine (211 member rows with an id) all `(harness, harness_session)` are distinct and the id alone is also distinct (zero duplicates across harnesses). No code enforces it (no unique index on `harness_session`; `ensure` = SELECT, serialized by `chain`).
- **Format class**: 36-char uuid for all stored values here. OpenCode is the only known `ses_` prefix; any harness may use other strings (`taskId`).
- **Charset**: existing contracts allow `[A-Za-z0-9._:-]` up to 200 (`externalSessionSchema`, hook `resume`); `harness-host.ts` allows 256; `open.ts CLI_SESSION` forbids `:`; `harness-process.ts` requires a first char `[A-Za-z0-9_]`. Needs one shared definition.
- **Changes inside a tab**: fork, `/new`, `/clear`, session switch (`open_session`), rewind-with-fork (docs: "shared 대화의 CLI session id가 바뀌면 (fork, /new, fork하는 rewind) 붙은 TUI client만 끄고 새 id로 다시 붙인다"). Today `bind` overwrites; team identity (ses_) is stable.
- **Resume keeps the id**: code assumes it (`reopen`: `cliSession = from.sessionId ?? from.resume ?? cliSession`; `terminalsOpen.resume`). Not verified against a real CLI in this investigation.
- **Empty session**: Claude cannot `--resume` an id with no messages (`--session-id` instead, claude.ts:4191); a fresh GUI conversation has an id before any file exists. Recent only records after hook/GUI note (title may be null).
- **Child/subagent ids** (Claude `agent_id`, OpenCode `lophn_child`, Antigravity child conversations) must never become records; tracker/hook-signal already separate them.
- **Same conversation on two computers**: possible when a transcript is copied; today `runs_on`/machine make ids machine-local. A harness-id index per computer is fine; across computers the `ses_`-only mail contract (`mail.ts`) needs the ref type.

---------------------------------------------------------------------------------------------------

## 6. Migration surface (this machine, read-only counts; use as order of magnitude, not as the real fleet)

`~/.lophn/lophn.db`:
- `sessions`: 544 total. `harness_gui=1`: **215** (open 182; with `harness_session` 211; 4 without an id and all 4 closed). By harness: antigravity 135, claude-code 71, omp 5, codex 4. `harness_gui=0 and harness not null` (background): **6** (antigravity, all open). Plain lophn rows: 323.
- Duplicate `(harness, harness_session)`: 0. Rows whose `harness_session` starts with `ses_`: 0. All 217 stored ids are 36-char uuid shapes.
- References to member ids: `messages` 278, `turns` 196, `agent_calls` (from or receiver) 85, `sessions.spawned_by = member` 80 (81 members are themselves children), `sessions.workflow_origin` on members 104, `events` rows with member subject 0 (47016 events total in the log), `session_waits` 0.
- Session-store: 6 JSON files, 165 records.
- Not counted (code only): `ui_surfaces`, `memory_entries`, `job_runs`, `workflow_tasks.handle_ref`, `workflow_lines.data`, `agent_calls."to"` JSON, `acp_items`, `model_calls`, layout `owner`/`fields.session`, `thread-bookmarks.json` keys, `hidden-recent`.

Surfaces that must move in one release:
1. **Ledger**: new schema step (new id) appended to `schemaStepsAfterTeams` of the last wiring in `WIRINGS` (`core/main/daemon/assembly.ts`) and `{id, sha256}` appended to `packages/core/storage/migration/schema-steps.lock.json`. Precedents with the same shape: `lophn-agent.sessions.gui-member` and `lophn-agent.sessions.open-harness` (table rebuild, `foreignKeys: "off"`, triggers recreated). The rebuild must also drop and recreate `agent_calls_finished_stays` and `sessions_identity_immutable` if ids are rewritten, rewrite every column in 1.4, and the JSON columns (`agent_calls."to"`, `workflow_lines.data`).
2. **Data root files** (not ledger): session-store JSON (`terminal-agents/sessions/*.json`) become rows or stay and are read by the owner; `data-migrations.json` tracks data steps via `dataSteps` of the owning wiring.
3. **Shell data**: workspace layout files (`owner`, `fields.session` tab values for Agent tabs), `thread-bookmarks.json` keys (`<harness>:<cli>` -> bare id; `ses_<member>` -> harness id), `hidden-recent` localStorage (key `${harness}:${external}`; renderer-only, tolerable to drop).
4. **Settings**: none reference session ids in the files I checked (`codingAgentsSetting` is by harness id). Plugins/apps can hold `ses_` refs (`protocol/apps/*`, 12 uses of `idSchema("ses")` in apps) and are handed `app_sessions` rows with `term:` ids.
5. **Skills/instructions**: `packages/coding-agent/skills/lophn-agent.ts` mentions `LOPHN_AGENT_CREDENTIAL_FILE`, the tab GUI rule, and `lophn ui` requirement; `cli/commands/ui.ts` (`NO_CONVERSATION`, term->gui mapping) - instruction change means a `migrate-sdk` note per AGENTS.md (`sdk-note` skill).
6. **Tests that touch the ids**: 7 test files mention `harness_gui`, 6 `harness_session`, 11 `external_session`, 16 `cli_session`, 1 `guiSessionId|terminalSessionId` (at `packages/**`; `tests/e2e` has none). Flows catalog: `project-docs/flows/areas/{sessions,harness,cli,app-surface}.yaml` mention these ids.
7. **Docs** to fix with the change (AGENTS.md rule): `architecture/{terminal-agent,harness-gui,workspace-session,agent-call,coding-agent}.md`.

---------------------------------------------------------------------------------------------------

## 7. Proposal

### (a) Single session record shape and owner

Owner module: new `packages/core/agent-sessions/` (names: `AgentSessions` port, `SessionIndex`). Today the owner is nobody: ledger `lophn-agent/session/*` owns the row, `terminal-agents/member.ts` owns the tab binding, `session-store.ts` owns Recent, tracker owns live state. The new module owns the table and the only functions that mint, bind, re-key and resolve ids. Everything else gets a record through its port. Ledger remains the store (commands in `core/lophn-agent/session/commands` stay the writer, called by the owner).

Record (one row in `sessions`, evolved in place; `id` is the public ref):

```
id            text pk       -- lophn: ses_<ULID>; coding conversation: the harness's own id (charset [A-Za-z0-9._:-]{1,200})
kind          'lophn' | 'coding'   -- replaces "harness is null" and harness_gui; set at creation, immutable (the owner resolves kind by lookup, never by shape)
harness       text null     -- card field; null for lophn; today's runtime name for background custom-harness agents? (Q1)
-- identity / placement (immutable)
agent, workspace_kind, workspace_id, worktree_id, opener, spawned_by, called_from_*, opened_by_app, opened_by_machine, runs_on, workflow_origin (json)
-- Recent card (moves in from session-store.ts)
cwd, folder_ref, title, name, pinned, started_at, last_at, harness_account
-- lifecycle (unchanged)
lifecycle, created_seq, state_seq
```

Removed: `harness_session` (id is the harness id), `harness_gui` (view/tab binding is runtime state: terminal ref bound to ref; shown/hidden is a UI property, not a row property). Members' hidden-twin rule (`hidingSessions`, 20 files of `harness_gui` tests) becomes "the sidebar row is the record".

Not in the row (stay runtime, owned by their runtime module): tab binding `ref -> trm_` (member.ts `byTerminal`), live state (tracker / ACP), harness queue (memory), credential files, ACP handle.

Materialization rule (to decide with Q2/Q5): a coding conversation row is created by the owner (i) on first hook that carries an id in a lophn terminal (SessionStarted, TurnStarted, any signal with `external_session`), (ii) on the first GUI `session_changed`, (iii) when lophn opens one (`spawn`, `coding_sessions/open`, `openForAgent`) as `pending`. Recent = rows where `kind='coding'` for a project, capped at 50 per project by the owner. The id changes (fork, `/new`) create a new row; the old row stays as ended; team columns are copied only on a lineage event (Q2).

Pending (lophn-opened, harness id not yet known): row keyed by a provisional `ses_` plus `session_alias(provisional -> canonical)` written when the id arrives; `rekey(old,new)` is a single owner function that rewrites all columns listed in section 1.4 inside one tx. The same function serves the data migration. `resolve(ref)` is the only lookup (alias aware); Router, credentials, queue see canonical ids.

Alternative with lower cost and weaker "one id": keep the ledger `ses_` row as the internal key, add `UNIQUE(harness, harness_session)` and let every boundary accept the harness id and resolve to `ses_` in the owner. This avoids re-keying 20+ tables but keeps two ids per conversation internally (the exact thing the person wants gone). Not recommended; listed so the lead can compare.

### (b) One reference type in protocol for `ses_` and harness ids

New `packages/protocol/base/session-ref.ts`:
- `sessionRefSchema`: `z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/)` (the superset of `ses_<ULID>` and every harness id seen; also admits `harness-process.ts`'s `_` first char if needed); `type SessionRef = string` (not branded, so the existing `Id<"ses">` values stay assignable).
- No kind sniffing. Kind comes from the record: `SessionInfo.kind` (`lophn | coding`) and `harness`. `idSchema("ses")` stays for places that are lophn-only by construction (run-loop, tool_calls, model_calls, rewinds, waits, provider/usage, `a2aSessionEnd` descendants maybe).
- Replace in: `actor.ts` `agentIdSchema` (`agent:<ref>`), `calls.ts`, `a2a.ts`, `messages.ts`, `inputs.ts`, `mail.ts`, `host-queue.ts`, `agent-sessions.ts`, `sessions.ts`, `session-lifecycle.ts` (`sessionRefSchema` becomes the shared one; drop `term:`), `workflows/instances.ts|commands.ts|routes.ts|flow-wire.ts|values.ts`, `jobs/jobs.ts`, `base/follow-ups.ts`, `server/identity.ts`, `apps/*` where the session is a conversation, `remote-client/connection.ts`, `shell/ipc/{annotation,notice,artifact,harness-widget}.ts`, `shell/renderer/workspace/agent/tab-fields.ts`, `shell/main/workspace/schema.ts`. Rough size: about 50 of the 79 files.
- ACP routes (`acp/routes.ts`, `acp/input.ts`, `acp/mentions.ts`, `events` `AcpUpdated`) address the **view**, not the conversation: `terminal: trm_` for tab handles and `session: SessionRef` for background (`bg:`) runs. Remove `guiSessionId`, `terminalSessionId`, `TERMINAL_SESSION_PREFIX`, and the `trm_${slice(4)}` copies (3 places). `coding_sessions/*` rows become `{terminal, session: SessionRef|null, harness, ...}` (session null until the id is known).
- Env: replace `LOPHN_SESSION_ID=term:<trm_>` for tab shells by a terminal-place variable (name to decide, e.g. `LOPHN_TERMINAL=<trm_>`), keep `LOPHN_SESSION_ID=ses_…` only for lophn-agent shells and background coding runs (those are lophn-opened, ses_ rows). CLI `main.ts:364` and `ui.ts:27-33` switch to the new variable; the conversation id comes from the credential (`conditions.session`).
- A single charset constant replaces the five regex copies (terminals.ts, terminal-hook.ts, harness-process.ts, open.ts, tab-fields TAB_KEY).

### (c) Task split (max 5; files non-overlapping within a wave)

Wave 1 (parallel):
1. **`sid-protocol`**: `packages/protocol/**` (new `base/session-ref.ts`, `ids.ts`, `actor.ts`, the ~50 swaps in `lophn-agent/*`, `workflows/*`, `apps/*`, `jobs`, `server`), `protocol/coding-agent/{relay,terminals,terminal-hook,harness-process,credential-env}.ts`, `protocol/acp/{routes,input,mentions,state}.ts`, `protocol/lophn-agent/{session-tag,session-lifecycle,harness-host}.ts`, `packages/cli/{main.ts,commands/ui.ts,commands/a2a.ts,commands/tab.ts,commands/run.ts}`, `packages/remote-client/connection.ts`, `packages/shell/ipc/*`. Widening only (superset schemas), so it compiles against unchanged core; the lead merges it first.
2. **`sid-store` (ledger + data migration + owner module, the one migration task)**: new `packages/core/agent-sessions/**`; `packages/core/lophn-agent/session/**` (drop `harness_session|harness_gui` use, `kind`, alias table, `rekey`, `ensure/bind`), `packages/core/lophn-agent/workspaces/{directory,lifecycle}.ts`, `packages/core/router/{schema.ts,store.ts,model.ts,reads.ts,…}` (`agent_calls` rewrite and triggers), `packages/core/workflows/{store,reads,tasks-schema}.ts`, `core/jobs` `job_runs.session`, wiring `{harness.ts, session-lifecycle.ts, session-snapshots.ts, attention.ts, router.ts, host-queue.ts}`, `core/terminal-agents/session-store*.ts` (absorbed), the new schema step + `schema-steps.lock.json`, data steps for session-store JSON, shell data files (`layout owner`, `thread-bookmarks.json`) if the lead wants main-process steps here, and the flows/test updates for these files.

Wave 2 (after wave 1):
3. **`sid-runtime` (tab, hooks, credentials, delivery)**: `packages/core/terminal-agents/{tracker,coding-sessions,member,gui,open,service,background,hold,credential-file,coding-connection}.ts`, `packages/core/main/daemon/wiring/{terminal-agents,harness-credential,ui-surfaces,jobs,jobs-registration}.ts`, `packages/core/{attention,jobs}/**` `term:` rules, `packages/core/harness-gui/**` (only the `session_changed` hook-up, ACP key by tab), `packages/core/terminals/host/main.ts` + `shell-launcher.ts` (env), TUI credential issue/end from hook TurnStarted/TurnEnded, TUI queue hold + tab mark, `tuiCommand` env.
4. **`sid-shell`**: `packages/shell/{renderer,main}/**` (sidebar rows from the one list: `use-panel-terminals.ts`, `left-sidebar-workspaces.ts`, `workspace-left-sidebar.tsx`, `terminal-gui.tsx`, `terminal-tab.tsx`, `notice` stores, `waiting-store`, `finished.ts`, `hooks.tsx`, `workspace-window.tsx:1628`, thread-bookmarks migration, hidden-recent) and `packages/mobile/src/**` (coding data, terminal screen, push target). Needs the new `coding_sessions` shape from task 1/3.

Wave 3:
5. **`sid-docs-skill`**: architecture docs (`terminal-agent`, `harness-gui`, `workspace-session`, `agent-call`, `coding-agent`), `project-docs/flows/**`, deleting obsolete tests, `packages/coding-agent/skills/lophn-agent.ts` text, `migrate-sdk` note, e2e. (Per AGENTS.md each task also fixes its own docs; this task is the cross-cutting remainder.)

Compile coupling: 1 and 2 land together (lead merges 1 then 2). 3 depends on 2's port. 4 depends on 3's `coding_sessions` payload. The only data migration is in task 2.

### (d) Open product questions

Q1. **Which coding conversations get the harness id?** (a) terminal-tab conversations only (TUI or GUI, plus Recent) and `spawn`ed project coding agents that run in a tab; (b) also background harness agents (Home/App/Job custom-harness agents, 6 rows here). Recommendation: (b), one rule for everything with `harness`. If the person wants lophn-defined agents to keep `ses_` even when their runtime is a harness, then the Recent/sidebar card and the lophn agent session show up twice for the same CLI conversation when the person later opens the same CLI id in a tab (hold exists for this today).
Q2. **When the harness id changes in a tab (fork, `/new`, `/clear`, switch), does the team position follow?** Today it does (member row is stable). Options: follow only on fork and `/new` of a conversation that has team metadata (recommended: child that `/clear`s stays a child; switch to a different existing id does not move metadata); or never follow (a `/clear` child drops out of the team and in-flight calls fail `receiver_ended`).
Q3. **`spawn` of a coding agent returns before a harness id exists** (Claude can be handed one; Codex/OpenCode/omp/Antigravity cannot). Options: (recommended) the call id and a provisional `ses_` are returned and a permanent alias resolves to the harness id once known (parents keep using what they saw); or `spawn` waits up to 60 s for the id and returns it (slower, changes the contract); or `spawn` returns only the call and the session appears in `session list` later.
Q4. **Credential env for a TUI the person typed in a shell tab.** To let `claude` in the tab call `lophn spawn`, the tab shell needs `LOPHN_AGENT_CREDENTIAL_FILE` (empty outside a turn). The person's own `lophn …` typed in that shell during a turn would then run as the agent (and between turns as `unauthorized`, because the CLI does not fall back to the person's token). Choose: (recommended) put the env on the tab shell and keep `PERSON_SHELL` rules for GUI `!`, accepting that typing `lophn` yourself in a coding-agent tab is agent-scoped while a turn runs; or issue it only to the CLI process via a launcher shim/wrapper (more moving parts, not possible for a CLI the person started before the tab hooks); or do not give TUI credentials and make TUI conversations addressable-by-others only.
Q5. **Materialization**: record on first hook (every TUI conversation ever typed becomes a row, up to the Recent cap) vs lazily on first team use (first message to it, first `lophn` call from it). Cost is row count and migration size; benefit of eager is `session list`/sidebar one source immediately. Recommendation: eager for rows that Recent already keeps (the 50-per-project cap), lazy for everything else is not needed because Recent already is that set.
Q6. **Messages to a conversation shown as TUI** (roadmap "정할 것 2"): queue and mark the tab (recommended), or type into the TUI. Today: restart harnesses wait; shared harnesses (Codex, OpenCode) deliver into the shared server anyway. The new rule has to say what the person sees on a restart harness with a call waiting (tab badge, timeout of the sender's call: today a queued call has no 30 s limit while the tab shows TUI; only `INJECT_WAIT_MS` after the input is taken).
Q7. **Recent cap and deletion** now become ledger rows: keep the 50-per-project cap (drops old team metadata with the row?) or keep the row when it has team/call history and only cap the pure Recent ones. `coding_sessions/forget` today archives the member and removes the Recent row; the person's "x" must mean one thing.
Q8. **Harnesses with no id** (`command-code`, `prime-agent`) and no resume (`pi`, `amp`, `muse`, `codebuddy`, `mimocode`): can they be team members? Without an id they cannot be keyed; with an id and no resume they exist but cannot be reopened after the tab closes (delivery impossible). Recommendation: not team members (no credential, no row); say so in the sidebar.
Q9. **Same harness id on two computers / copied transcripts**: the index is per computer; mail refs are `(machine, ref)`; confirm that is enough, since the roadmap says "same id on two harnesses -> error" which is silent about two machines.
Q10. **`harness_account`** (login folder) is stored three times today and "first note wins". A record is the natural owner; confirm that account is fixed at the first lophn note of a conversation (as now), including conversations first seen in a TUI with no lophn account binding (today `terminalAccount(ref)` may be null = default login).
Q11. **Cross-computer teams** (`spawn --on`): the origin machine mints the member `ses_` today. With harness ids the remote machine learns the id later; the origin keeps a provisional + alias (same as Q3) and the mail contract (`mail.ts spawn:{session}`) changes shape. Confirm this is in scope for the same plan.
