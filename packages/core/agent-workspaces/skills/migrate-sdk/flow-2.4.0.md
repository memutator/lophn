# @lophn/flow 2.4.0

Previous: 2.3.0
Breaking: no.

`agent()` takes two new optional fields, `credential` and `harness_account`. They pin the provider account and the Claude Code or Codex account that the new session uses, by id, id prefix, label or email. A value that matches more than one account is refused (`invalid_input`). Without them a new session takes the account in use at that moment and keeps it for its whole life. `workflow.yaml` steps and participants take the same two fields.

```ts
// before: every session used the account active at the time
await agent({ agent: "reviewer", prompt });
// after: spread work over accounts the person registered
await agent({ agent: "reviewer", prompt, credential: "work" });
await agent({ agent: "claude", prompt, harness_account: "me@example.com" });
```

```yaml
participants:
  implementer: { agent: claude, harness_account: team-2 }
steps:
  review: { by: reviewer, prompt: "...", credential: personal }
```

Nothing is required of an existing flow. Use these when the person wants a workflow to rotate or split work across accounts; lophn never switches accounts on its own. `lophn provider list` and `lophn harness account list` show what you can name.

## Instruction diff

lophn changed the instruction text for agents that write workflows in this version. When the person asks a workflow to use particular accounts, set `credential` / `harness_account` on the participant or step (or in `agent()`), never ask the person to switch accounts by hand between steps.

```diff
# write-workflow skill
@@ -45,12 +45,19 @@ does not read it or call it wrong.
 - `agent`: for a folder with `flow.ts`, the agent whose received app skills
   decide which apps `tool` calls reach. It is an agent handle; when left out it
   is `lophn`.
-- `participants`: a map from a key you choose to `{ agent, workspace?, on?, open? }`
+- `participants`: a map from a key you choose to `{ agent, workspace?, on?, open?, credential?, harness_account? }`
   or `{ kind: human }`.
   - `agent` is the agent's handle. `workspace` is `{project: <name>}` or
     `{app: <slug>}`; when left out it is this instance's project, not home.
   - `open`: optional `"tab"` or `"background"` default for this participant's
     sessions in this workflow.
+  - `credential` (provider account) and `harness_account` (Claude Code or Codex
+    account): pin the account a new session of this participant uses, by id,
+    id prefix, label or email (`lophn provider list`, `lophn harness account
+    list`). A step's own `credential`/`harness_account` wins. Without them a new
+    session takes the account in use then and keeps it. Use these when the
+    person wants a workflow to spread work over several accounts; lophn never
+    switches accounts by itself.
   - `on: <computer>` hands that participant's steps to the agent on another
     computer of the person (a name or id from `lophn machine computers`). The
     project must exist there under the same cross-computer id; `workspace`
@@ -65,4 +72,4 @@ does not read it or call it wrong.
     there. A `human` participant has no `on`, and a private project does not
     hand steps to another computer.
-- `steps`: a map from a step name to `{ by, with?, prompt, in?, out?, next?, open? }`.
+- `steps`: a map from a step name to `{ by, with?, prompt, in?, out?, next?, open?, worktree?, credential?, harness_account? }`.
   Required (non-empty) when there is no `flow.ts` (YAML shorthand); optional
@@ -188,7 +195,7 @@ if (!draft.ok) {
 }
 ```
 
-`@lophn/flow` (v2.3.0) exports:
+`@lophn/flow` (v2.4.0) exports:
 
 - `input: string`: the start text.
 - `inputs: Readonly<Record<string, unknown>>`: frozen validated values from
@@ -199,14 +206,17 @@ if (!draft.ok) {
   `fn`. Sequential primitives inside `step` get deterministic sub-keys
   (`${key}/${kind}#${n}`, isolated across `Promise.all` via `AsyncLocalStorage`).
   Wrap each `Promise.all` branch in its own `step(key, ...)` or pass an explicit `key`.
-- `agent({ agent, prompt, input?, schema?, key?, mode?, session?, open?, step?, on?, signal? })`:
+- `agent({ agent, prompt, input?, schema?, key?, mode?, session?, open?, credential?, harness_account?, step?, on?, signal? })`:
   calls an agent and returns `Outcome<SoftOutput>`. `mode` is `"turn"` (default;
   waits for turn completion and open outgoing `agent_calls` to settle, returning
   `stalled` if calls settle with no follow-up turn) or `"report"` (waits for
   `workflow.report`). `session` is `"new"`, `"same"`, or a session id. `open`
   is `"tab"` (open a visible interactive tab in the workflow desk — GUI terminal
   tab for project harness agents, Agent tab for `lophn`/`custom`) or
-  `"background"` (run quietly without opening a tab). `signal` cancels the
+  `"background"` (run quietly without opening a tab). `credential` and
+  `harness_account` pin the new session's provider account and Claude Code or
+  Codex account (id, id prefix, label or email); without them the declared
+  `step`'s and then the participant's apply. `signal` cancels the
   running turn.
 - `human({ with, prompt, input?, step?, key?, session?, open?, signal? })`:
   starts a human-agent conversation (`human_turn`) and waits for `workflow.report`.
# flow guide
@@ -31,11 +31,12 @@ import {
 - `inputs: Readonly<Record<string, unknown>>` — `workflow.yaml`에 선언한 `inputs`로 받은 구조화 입력이다(선언이 없거나 값이 없으면 `{}`). 시작 시 core가 검증·기본값 적용·redaction을 끝낸 읽기 전용(frozen) 객체다.
 - `instance: string` — instance id다.
 - `step<T>(key, fn)` — durable checkpoint 단위다. `key`(비어 있지 않은 고유 문자열)는 **필수**다. 이미 `completed`로 저장된 `key`는 재시작·재개 replay 때 `fn`을 다시 돌리지 않고 저장된 값을 바로 돌려준다. `step` 안에서 순차 호출하는 primitive는 `AsyncLocalStorage`로 격리된 순번(`${key}/${kind}#${n}`)을 자동 부여받는다. `Promise.all` 병렬 분기는 각 항목을 고유 `step(key, ...)`로 감싸거나 명시적 `key`를 준다.
-- `agent({ agent, prompt, input?, schema?, key?, mode?, session?, open?, worktree?, step?, on?, signal? })` — `Promise<Outcome<SoftOutput>>`.
+- `agent({ agent, prompt, input?, schema?, key?, mode?, session?, open?, worktree?, credential?, harness_account?, step?, on?, signal? })` — `Promise<Outcome<SoftOutput>>`.
   - `mode`: `"turn"`(기본, turn 끝 + 열린 `agent_calls` 0개일 때 완료; 열린 call이 모두 닫혔는데 후속 turn이 없으면 `stalled`) 또는 `"report"`(세션이 `workflow.report`를 낼 때 완료).
   - `session`: `"new"`(기본), `"same"`, 또는 session id.
   - `open`: `"tab"`(보이는 탭으로 열어 사람이 진행을 지켜보거나 승인·개입할 수 있게 함; project의 harness agent는 GUI 터미널 탭, lophn/custom은 workflow desk의 Agent 탭) 또는 `"background"`(탭을 자동으로 열지 않고 뒤에서 실행). 생략하면 agent 정의의 `open` 설정과 기본 규칙(내장 coding agent는 `tab`, 그 밖은 `background`)을 따른다.
   - `worktree`: `"new"`(project에 새 git worktree를 만들어 그 session에 고정; 브랜치 이름은 instance 제목 slug 기반 `wt/<slug>-<4hex>`) 또는 `"inherit"`(앞 step session의 worktree를 그대로 물려받음). 생략하면 원본 폴더에서 연다. instance가 끝나거나 멈춰도 worktree는 자동으로 지우지 않는다.
+  - `credential`·`harness_account`: 새 session이 쓸 provider 계정과 Claude Code·Codex 계정(id, id 앞머리, 이름, 이메일). 생략하면 `step`으로 선언한 step의 것, 그다음 참가자의 것이고, 그것도 없으면 그때 쓰는 계정이다. session은 처음 정한 계정을 끝까지 쓴다. 계정을 돌려쓰는 정책은 flow가 짠다(lophn은 계정을 스스로 바꾸지 않는다).
   - `on`: 다른 컴퓨터의 이름 또는 id.
   - `signal`: `AbortSignal`. 취소되면 core가 turn을 멈추고 `cancelled`를 돌려준다.
 - `human({ with, prompt, input?, step?, key?, session?, open?, signal? })` — `Promise<Outcome<SoftOutput>>`. `with`(agent 주소 또는 handle) 세션에 `human_turn`으로 입력을 넣고 사람이 논의해 `workflow.report`로 완료할 때까지 기다린다. `open`을 생략하면 기본은 `"tab"`이다. core가 켜져 있는 동안 process를 유지하며 stall 판정에서 제외된다.
```
