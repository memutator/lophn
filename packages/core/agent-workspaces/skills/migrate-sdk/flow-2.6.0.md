# @lophn/flow 2.6.0

Previous: 2.5.0
Breaking: no.

A workflow step now reaches its agent as an ordinary call, and the agent finishes it with its final message of the turn. The command `lophn workflow report` is gone; the agent attaches output files, data and the next step with the new `lophn result [--refs <path>...] [--data <json>] [--next <steps>]` before it ends the turn. This changes how `agent({ mode: "report" })` and `human()` complete; the SDK calls themselves are the same.

- `agent({ mode: "report" })` completes when the session's turn ends normally: its last message is the `summary`, and `--refs` and `--data` given to `lophn result` become `refs` and `data`. A turn that ends in failure or is stopped makes the call `stalled` (before, any turn that ended without `lophn workflow report` did).
- A workflow task that ends without `lophn result --next` stops as stalled unless its step is the last one (it lists only `end`).
- `human()` completes when the session runs `lophn result` and ends its turn. A turn without `lophn result` is only conversation and keeps waiting.
- A flow has no next step to choose in a result: it decides in code. `lophn result --next` is for YAML workflows only (invalid_input for a flow run).

```ts
// before: the agent finished its task with a command the prompt taught it
//   lophn workflow report <instance> <task> "<summary>" --refs out.md
const out = await agent({ agent: "writer", prompt: "Draft it and finish with lophn workflow report", mode: "report" });

// after: the final message is the result; files and data go in with lophn result
const out2 = await agent({ agent: "writer", prompt: "Draft it. Run `lophn result --refs <path>` for the file, then answer with a short summary.", mode: "report" });
// out2.ok ? out2.result.summary : ... ; out2.result.refs holds the paths
```

Nothing is required of an existing flow's code. A prompt that tells the agent to run `lophn workflow report` must change: that command no longer exists, and the agent already gets the right instruction in the call it receives. Use `lophn result` only when the flow needs `refs` or `data` from the agent.

## Instruction diff

lophn changed the instruction text for agents that write workflows: the task is finished by the final message, the next step is chosen with `lophn result --next`, and `human()` needs `lophn result`. Do not write `lophn workflow report` in a flow prompt or a workflow description again; replace it with the lines below.

```diff
# flow guide
@@ -34,3 +34,3 @@
-  - `mode`: `"turn"`(기본, ...) 또는 `"report"`(세션이 `workflow.report`를 낼 때 완료).
+  - `mode`: `"turn"`(기본, ...) 또는 `"report"`(세션이 받은 일의 결과를 낼 때 완료: 정상으로 끝난 turn의 마지막 글이 결과이고 `lophn result`가 적은 `--refs`·`--data`가 같이 온다. 실패하거나 멈춘 turn은 `stalled`다).
@@ -41,3 +41,3 @@
-- `human({ ... })` — ... 사람이 논의해 `workflow.report`로 완료할 때까지 기다린다. ...
+- `human({ ... })` — ... 사람이 논의한 뒤 session이 `lophn result`를 부르고 turn을 끝내면 그 turn의 마지막 글이 결과가 되어 완료한다(`lophn result`를 부르지 않은 turn은 결과가 아니다). ...
# write-workflow skill
@@ -312,9 +312,8 @@
-- **Finish a task**: `lophn workflow report <instance> <task> "<summary>" --next <step>`.
-  `--next` adds the next task(s) with their defaults, each after the finished
-  one: one step, comma-separated steps that run in parallel, or `end` (add
-  nothing). Without `--next` the report is a progress note and the task keeps
-  running.
+- **Finish a task**: end your turn; your final message is its result. Before
+  that, `lophn result --next <step>` chooses what runs next: one step,
+  comma-separated steps that run in parallel, or `end` (without it a middle
+  step stalls). It says at once what would start, or that a step does
+  not exist. `--session same` reuses your session for the next task;
+  `--refs`, `--data` attach files and data.
```
