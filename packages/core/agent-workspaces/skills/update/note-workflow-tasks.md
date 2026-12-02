# Workflow runs are lists of tasks

Breaking: yes
Areas: workflow, project

A workflow run is now a list of tasks. A step in `workflow.yaml` is a kind of
work; a task is one time it runs, with who did it (recorded when it started),
what it waits for (`after`), its state and its result. `workflow.yaml` files
are unchanged and old runs were moved over.

## What changed

- **Two verbs.** Finish a task with your final message of the turn, and choose
  what runs next with `lophn result --next <step>[,<step>]|end` before you end
  the turn (the task is the `task` attribute of the call you were given, like
  `implement#2`; without `--next` a task that is not on the last step stops as stalled).
  Add work with `lophn workflow add <instance> <step> [--by <participant or
  agent>] [--after <task>,<task>] [--wait all|any] [--text ...]`; a step that
  does not exist yet takes `--prompt` and a participant key in `--by`. Stop a
  task with `lophn workflow cancel <instance> <task>`. The old
  `report --next-steps / --insert-steps / --then-step / --join` and
  `edit add_step / insert_steps / hand_now / end` are gone.
- **No hidden waits.** A task waits only for its `after` or a declared
  `needs`. Reports and adds say, for every task, whether it started or what it
  waits for. A run ends by itself when no task is waiting, running or blocked.
- **Who.** An agent picked with `--by` stays with its branch (send-backs and
  later tasks of the same role). Otherwise a task goes to the step's
  participant at the time, so `edit --op set_participant` applies from the
  next task on. Task keys are `<step>#<n>` from `#1`; `--after`, `cancel` and
  `retry` take keys.
- **Instance artifacts (`artifacts/instance/index.html`).** `data/_instance.json`
  no longer has `instance.current` or `checkpoints`. It has `tasks`: every task
  in the order added, `{ key, step, assignee: { role, participant: { agent },
  human } | null, after, wait, state, output: { summary, refs?, data? } | null,
  error, handle_ref, started_at, finished_at }` with `state` one of
  `pending | started | completed | failed | interrupted | cancelled`. What runs
  now is the tasks with `state: "started"`. `last_reports` is unchanged.

## How to migrate

Hand each project that has a workflow with an instance artifact to that
project's lophn: replace reads of `instance.current` with the tasks in state
`started` (`tasks.filter((t) => t.state === "started")`), and reads of
`checkpoints` with `tasks`. The `write-workflow` skill shows a current
example. Step prompts need no change unless they name the removed flags.

## Instruction diff

Remove notes that tell agents to use `--insert-steps`, `--then-step`,
`--join`, `--next-steps`, `hand_now` or `edit end`, or to swap a participant
with `set_participant` to run a step with another agent:

- Edit agent-owned `memory.md` (`agent.memory`) and generated project skills
  directly and report what was removed or updated.
- Update project-scoped `runtime: custom` agents with `agent.update` if their
  instructions name the old flags.
- For person-owned `LOPHN.md`, propose edits only; never edit it directly.
