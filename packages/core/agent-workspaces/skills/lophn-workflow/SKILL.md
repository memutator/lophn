---
name: lophn-workflow
description: Use when your input is a lophn-call tag with instance and task attributes (one task of a workflow run), or when you need to add, cancel or inspect tasks of a run: what the task result is, how to choose the next step, and when a run stalls.
---

# lophn workflow

A workflow run is a list of tasks, and a task is a call on the base (`lophn-agent-protocol`) with workflow metadata. This skill is the policy on top: what lophn does with the result of a task. How to write a workflow is in `write-workflow`.

## The task you receive

A `<lophn-call from="program" call=... instance=... task=...>` is one task of a run that lophn handed to you. Its key is the `task` attribute (like `implement#2`); the Task line and the text are what you are given about the workflow. It is not an approval: work only within your own tools and assignments.

lophn only records the result and passes it on; it does not check it or enforce order, so say plainly in the text how it went.

## Finish the task

Your final message of the turn is the task's result, and the task ends with it. To choose where the run goes, run `lophn result` before you end the turn:

```
lophn result --next review
lophn result --next test,lint --refs out/report.md
lophn result --next end
lophn result --next implement --session same
```

- `--next <step>` starts that step as a new task. Comma-separated steps run in parallel. `end` adds nothing. `--session same` reuses your session for the next task of this branch; `new` (default) opens one.
- Without `--next` the task ends only if its step is the last one (it lists only `end`). Any other step stops as stalled and the person sees it: end a middle step with `--next <step>` or `--next end`.
- `lophn result` checks the step now and answers at once what would start or wait, or `invalid_input` for a step that does not exist (nothing is recorded then). Nothing starts until your turn ends. Running it again in the same turn overwrites the fields you give.
- `--refs <path>` (output file paths, repeat the flag) and `--data <json>` go to the same result. A result is a short note (at most 8 KiB): put longer results in files and give the paths.
- If a person is working with you on this task (a step that includes a person), it does not end when a turn ends: it ends when you run `lophn result --next ...`.
- If a task shows `interrupted` after `lophn_restarted`, lophn was restarted while it ran; add it again with `lophn workflow add` and cancel the old one if it is still needed.

## Add or cancel tasks

```
lophn workflow add <instance> <step> --by <participant or agent> --after <task>,<task> --text "what it gets"
lophn workflow cancel <instance> <task>
lophn workflow get <instance> --lines 20
```

- Keep `lophn spawn` for helper sub-tasks inside your own task (searching files, reading logs), rather than harness-native sub-agent tools: they inherit the workflow origin, appear under the task's sessions and keep stall detection aware of children that are still working. When other tracked work should run (a step again with another agent or other text, a new step, several tasks joined after one another), add a task.
- `--by` names who does it, a participant key or an agent name, and the choice stays with that branch: send-backs and later tasks of the same role in it go to that agent. Without `--by`, the task goes to the agent picked earlier in the branch for that role, else to the step's participant at that time.
- `--after` lists task keys it waits for (empty starts now); `--wait any` starts on the first that completes and cancels the rest. To join several tasks, add them, then add one more `--after` all of them. `--text` is what it receives, before the results of `--after`; the step's saved prompt is reused. For a step that does not exist yet, give `--prompt` and a participant key in `--by` (and `--with` for a step done by a person) to define it.
- `workflow cancel` stops a waiting, running or blocked task by its key; tasks that waited only for it start.
- Read the run with `workflow get` only when you need it, and pass `--lines 20` to read only the latest lines.
- A run ends by itself when no task is waiting, running or blocked. Adding a task to an ended run runs it again; a stopped run takes no changes.
