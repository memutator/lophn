# @lophn/flow 2.7.0

Previous: 2.6.0
Breaking: no.

Nothing in the flow SDK changed. What changed is the instructions lophn gives its agents: the one big `lophn-agent` skill that coding agents got is gone, and lophn's own skills are now a base skill, two policy skills and topic skills that lophn agents and coding agents both read from one source. Nothing is required of an existing flow or app.

## Instruction diff

Do not repeat in a flow prompt, a workflow description or an agent definition what these skills now teach; point to them instead.

- `lophn-agent-protocol` is the base: the `<lophn-call>`, `<lophn-reply>` and `<lophn-run>` tags, the result of a call (your final message of the turn; `lophn result --refs --data` attach files and data), `spawn`, `message`, `resume`, asking (`lophn ask question`, the same command for a lophn agent and a coding agent; `lophn ask answer` answers a child), waiting (`wake`, `monitor`), `session list`, and the contacts file `.lophn/contacts.md` that lophn writes in project folders, lophn worktrees and app source folders.
- `lophn-team` (who you can reach, team size and depth, `peer` or `stage`, reuse or new, `session end`, reaching another workspace's lophn) and `lophn-workflow` (the task you receive in a run: `lophn result --next`, `lophn workflow add`, `lophn workflow cancel`) sit on top of the base and do not repeat it. The workspace prompt only says to read them.
- Topic skills: `lophn-computers`, `lophn-browser`, `lophn-terminal`, `lophn-screens`, `lophn-apps`, `lophn-automation`, `lophn-project`, `lophn-memory`. A lophn agent and a coding agent both write memory with `lophn agent memory add|update|remove|list`. The `ask` and `agent.memory` tools are gone: ask with `lophn ask question` and write memory with `lophn agent memory` (a custom agent that listed `ask` or `agent.memory` in its tools loses them from its list; it still has the `lophn` tool). `lophn-screens`, `lophn-apps` and `lophn-memory` are now in the skill list of a lophn agent like the other topic skills.
- Skill support files sit flat next to `SKILL.md`; a skill does not read subfolders.
- `deploy-skill`: a coding agent place is `--to harness:<id>[@user|@project:<name>][#all|#default|#<account>]` (a bare `harness` is gone), with a "Coding agents" section that sends you to the per-harness file `harness-<id>.md` (read it with `skill.read {name: "deploy-skill", path: "harness-<id>.md"}`) and the rules a skill follows to work in most coding agents, and lophn's own skills deploy with the app slug `lophn`. A coding agent whose lophn hook is installed starts with `lophn-agent-protocol` and `lophn-team`.
- `write-workflow` no longer repeats what a task does while a run goes; that is `lophn-workflow`.

```diff
# flow guide
@@ -69,2 +69,4 @@ primitive 자체는 `Outcome<T>`를 돌려주며 실패를 던지지 않는다.
 
+`agent()`가 부른 agent가 일을 받았을 때 따르는 규칙(마지막 글이 결과, `lophn result`의 `--refs`·`--data`, session 열기·메시지 보내기)은 lophn이 그 agent에게 skill `lophn-agent-protocol`로 가르친다. prompt에 그 명령 사용법을 다시 적지 않는다.
+
 같은 폴더의 다른 file을 상대 경로로 import할 수 있다(`.ts` 확장자를 쓴다).
# write-workflow skill
@@ -206,3 +206,3 @@ if (!draft.ok) {
 
-`@lophn/flow` (v2.6.0) exports:
+`@lophn/flow` (v2.7.0) exports:
 
@@ -325,24 +325,8 @@ it waits for; empty means start now), plus its state, result and session.
 
-There are two verbs while a run goes:
-
-- **Finish a task**: end your turn; your final message is its result. Before
-  that, `lophn result --next <step>` chooses what runs next: one step,
-  comma-separated steps that run in parallel, or `end` (without it a middle
-  step stalls). It says at once what would start, or that a step does
-  not exist. `--session same` reuses your session for the next task;
-  `--refs`, `--data` attach files and data.
-- **Add a task**: `lophn workflow add <instance> <step> [--by <participant or agent>] [--after <task>,<task>] [--wait all|any] [--text "<what it gets>"]`.
-  The step's saved prompt is reused. For a step that does not exist yet add
-  `--prompt "<prompt>"` with a participant key in `--by` (and `--with` for a
-  step done by a person) to define it. To join several tasks, add them and
-  then add one more `--after` all of them. `lophn workflow cancel <instance> <task>`
-  stops a task that is no longer needed.
-
-Who does a task: `--by` when given, and that choice stays with its branch: a
-review that sends work back to `implement`, and a later `land` by the same
-participant, go to the agent picked with `--by` in that branch. Without a `--by`
-in the branch, a task goes to the step's participant at the time it is added,
-so `lophn workflow edit --op set_participant` applies from the next task on.
-Tasks that already ran keep who did them. `--session same` reuses the session
-of the same agent in that branch.
+What a task does while a run goes (finish it with `lophn result --next`, add
+and cancel tasks, who does a task) is the skill `lophn-workflow`, which the agent
+that receives a task reads.
+Changing steps or participants of a running instance is `lophn workflow edit
+--op set_participant` (it applies from the next task on; tasks that already ran
+keep who did them).
 
@@ -353,17 +337,5 @@ to an ended run runs it again.
 
-Keep **internal helper work** and **workflow tasks** distinct:
-
-- **Internal helper work (`lophn spawn`)**: When a task delegates helper
-  sub-tasks inside its own turn (e.g., searching files or reading logs), spawn
-  workers with `lophn spawn <handle> --body <text>` rather than
-  harness-native sub-agent tools. They inherit `workflow_origin`, appear under
-  that task's sessions and workflow desk, and keep stall detection aware of
-  children that are still working.
-- **Tracked follow-up work (`lophn workflow add`)**: When work belongs in the
-  run itself (for example, a reviewer wants fixes by another agent before
-  re-review, or a second implementation track by a different coding agent),
-  add tasks. Example: a UI track by another agent that runs beside the usual
-  one: `lophn workflow add <instance> implement --by claude-opus --text "the UI part"`.
-  Its review, the send-back to `implement` and `land` then stay with that
-  agent in that branch.
+Helper sub-agents inside one task are `lophn spawn`; tracked work that belongs in
+the run itself is a task added with `lophn workflow add`. `lophn-workflow` has
+the rules.
# deploy-skill
@@ -38,3 +38,3 @@ every conversation on it.
 | Everyone, everywhere | `global` |
-| The person's coding agents (Claude Code, Codex, OpenCode) | `harness` (the person is always asked) |
+| The person's coding agents (Claude Code, Codex, OpenCode, ...) | `harness:<id>` (the person is always asked; scope and account below) |
 
@@ -44,5 +44,13 @@ every conversation on it.
   own workspace; a person's terminal gets an error that lists the choices.
-- `harness` copies the skill into the skill folder of every coding agent on this
-  computer that has the lophn hook installed. The copy follows the app's active
-  release; it is refreshed when a release is activated.
+- `harness:<id>` copies the skill into the skill folder of that coding agent on
+  this computer when it has the lophn hook installed (`<id>` is the harness id,
+  see "Coding agents" below). The copy follows the app's active release; it is
+  refreshed when a release is activated. After `harness:<id>`:
+  - `@user` (default) is the person's home folder, `@project:<name>` the folders
+    and worktrees of one project;
+  - `#all` (default) is the person's own login folder and every lophn account
+    folder of that agent, `#default` only the person's own login folder,
+    `#<account>` one account (`lophn harness account list`).
+- lophn's own skills deploy the same way with the app slug `lophn` (see
+  "Built-in skills" below).
 
@@ -68,2 +76,15 @@ says so where an agent differs.
 
+## Built-in skills
+
+lophn's own skills for coding agents (`lophn-agent-protocol`, `lophn-team`,
+`lophn-workflow`, `lophn-computers`, `lophn-browser`, `lophn-terminal`,
+`lophn-screens`, `lophn-apps`, `lophn-automation`, `lophn-project`,
+`lophn-memory`) are deployed with the app slug `lophn`, and only to a
+`harness:<id>` place. When a coding agent's lophn hook is first installed it gets
+`lophn-agent-protocol` and `lophn-team` in the user scope for every account; the
+person can turn them off in Settings, and adds the topic skills there or with
+`lophn skill deploy lophn <skill> --to harness:<id>`. The base skill says what
+each topic skill is for, so a coding agent that lacks one can tell the person. The checks under "Before you
+deploy" are for an app's skill; a built-in skill is always there.
+
 ## Before you deploy
@@ -87,3 +108,5 @@ lophn skill deploy budget log-expense --to workspace:Household
 lophn skill deploy budget log-expense --to agent:lophn@home
-lophn skill deploy budget log-expense --to harness
+lophn skill deploy budget log-expense --to harness:claude
+lophn skill deploy budget log-expense --to harness:codex@project:Household#default
+lophn skill deploy lophn lophn-browser --to harness:claude
 lophn skill undeploy budget log-expense --to agent:bookkeeper
@@ -95,4 +118,4 @@ The first two words after `deploy` are the app slug and the skill name. Running
 the same deploy twice changes nothing. `deployments` lists, for each deployed
-skill, the app, the skill and where it goes (`global`, `harness`, a workspace
-or an agent).
+skill, the app, the skill and where it goes (`global`, `harness` as `<harness>@<scope>#<account>`, a
+workspace or an agent).
 
@@ -103,3 +126,3 @@ or an agent).
   without asking.
-- `harness` is different: the skill is written into the person's own coding
+- `harness:<id>` is different: the skill is written into the person's own coding
   agents, which have a shell and no approval step, so the person always gets a
# migrate-sdk skill
@@ -36,3 +36,3 @@ this file.
    `key`, handling `SoftOutput`, and applying any `## Instruction diff` habits).
-   Clean up obsolete workarounds by ownership: edit your memory (`agent.memory`)
+   Clean up obsolete workarounds by ownership: edit your memory (`lophn agent memory`)
    and generated project skills directly and report what changed; propose edits
@@ -147,4 +147,4 @@ change what the app does, first look in your Memory for what the person already
 decided about it. If they settled it, follow that and say only that you did. If
-not, stop and ask the person (`ask`); do not guess. When they answer, write the
-decision in your Memory with `agent.memory`.
+not, stop and ask the person (`lophn ask question`); do not guess. When they answer, write the
+decision in your Memory with `lophn agent memory`.
 
@@ -156,6 +156,6 @@ Do this after the migration is released and working, as a separate change. Each
 item is a proposal the person picked from a short description, not a finished
-spec: confirm what they want in this app's conversation (`ask` for the open
+spec: confirm what they want in this app's conversation (`lophn ask question` for the open
 choices, such as the threshold or whether it is persistent; skip a choice your
 Memory already holds, follow it, and write each new answer there with
-`agent.memory`), design it with the `design-app` skill, read the notes of the
+`lophn agent memory`), design it with the `design-app` skill, read the notes of the
 version that adds it for the exact API, then implement, check, preview and
@@ -167,3 +167,3 @@ keep: it goes in your Memory as above, not in the report.
 When cleaning up stale workarounds from earlier SDK versions: edit your memory
-(`agent.memory`) and generated app skills directly and report what changed;
+(`lophn agent memory`) and generated app skills directly and report what changed;
 update app-scoped `runtime: custom` agents with `agent.update` if needed; for
# lophn-memory skill
@@ -9,4 +9,2 @@ lophn keeps notes for you: the notes of the workspace you work in, or of the age
 
-A lophn agent writes memory with its own `agent.memory` tool. This skill is for a coding agent that lophn runs: it writes the same notes with the command line.
-
 ```
@@ -18,3 +16,3 @@ lophn agent memory remove <entry>
 
-- `lophn agent memory` lists the notes (id, text, when, session) with the total bytes and the limit. A coding agent that lophn runs writes to the memory of its workspace, or of the agent it runs as, whatever flags you give.
+- `lophn agent memory` lists the notes (id, text, when, session) with the total bytes and the limit. An agent that lophn runs writes to the memory of its workspace, or of the agent it runs as, whatever flags you give.
 - Write what a later session needs and cannot read from the files: what the person prefers, a decision and why, a term. Keep each note short; the total is limited (see the bytes in the result).
```
