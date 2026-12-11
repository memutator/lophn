---
name: write-workflow
description: "Write or change a project workflow: a folder with a playbook (workflow.md) that a coordinator agent follows, a start form (inputs in workflow.yaml), and optional scripts that call agents with lophn spawn --wait."
---

# Workflow

A workflow is a playbook that one agent, the **coordinator**, follows. lophn
does not run steps: when the person starts the workflow, lophn opens a
conversation with the coordinator and gives it the playbook and the form
values. The coordinator decides how to do the work, hands parts to other agents
with the team commands (`lophn-team`), and tells the person what is going on in
that conversation.

Write the playbook for an agent that can think. Say what must come out and what
must not happen; leave the order of small moves to the coordinator.

## Folder layout

One folder, `<Workflows folder>/<name>/`:

```
<Workflows folder>/release-prep/
├── workflow.yaml     coordinator and the start form
├── workflow.md       the playbook the coordinator receives
└── *.ts, *.sh, ...   optional scripts and files the coordinator uses
```

`<Workflows folder>` is the absolute path on the `Workflows folder:` line of
your workspace information. Always write with that absolute path (relative
paths land in the project repo, which is wrong). `<name>` is a lowercase slug.

After writing, run `lophn workflow list`: each workflow shows `startable`, and
a broken folder shows its `problem` (reason and message). Fix it until it is
startable.

## `workflow.yaml`

```yaml
coordinator: claude
agents: [reviewer]
inputs:
  target_project:
    type: project
    label: Target project
    required: true
  mode:
    type: select
    options: [quick, full]
    default: quick
  repeats:
    type: number
    min: 1
    max: 10
    default: 3
    when: { field: mode, equals: full }
```

- `coordinator`: handle of the agent that coordinates (`lophn agent list`).
  Pick a coding agent (Claude Code, Codex) when the playbook uses scripts that
  call agents: only its shell can run `lophn spawn` from a script.
- `agents`: optional list of handles the playbook uses directly. The Start
  form offers a runtime choice for each listed agent and each agent selected
  in an `agent` input that has multiple runtimes. A runtime picked by the
  person takes precedence for local `lophn spawn` calls from the workflow
  team in the workflow project. Otherwise the coordinator reads
  `lophn agent card <agent>` and can pass a registered key to
  `lophn spawn <agent> --harness-choice <key> --body <text>`.
- `inputs`: optional map from key (1-63 chars) to a form field
  `{ type, label?, description?, required?, default?, placeholder?, when?, options?, min?, max?, kind? }`.
  - `type`: `string`, `text`, `number` (`min?`, `max?`), `boolean`, `select`
    (`options`: strings or `{ value, label? }`), `multiselect`, `agent`,
    `path` (`kind?: file | dir | any`), or `project`.
  - `when`: show and validate the field only when another field matches
    (`{ field, equals }`, `{ field, in: [...] }`, `{ field, truthy }`, or an
    array of them). Hidden fields are left out of the values.

Do not write `steps`, `participants` or `flow.ts`: a folder with `coordinator`
ignores them.

## `workflow.md` (the playbook)

The whole file goes to the coordinator as its first message, followed by the
form values as JSON, the folder path, and anything the person typed. It is also
shown to the person above the Start form, so open with one or two lines on
what the workflow does and when to run it.

Then write, in plain language:

- **Goal and done**: what exists when the work is finished, and how the
  coordinator can tell.
- **Inputs**: what each form value means for the work.
- **Who does what**: which agents to hand which parts to (handles, and
  `--worktree new` for parallel code changes), and what each must return.
- **Checks**: what the coordinator verifies before accepting a result.
- **When it goes wrong**: what to retry, and when to stop and tell the person.
  The same failure twice is a reason to stop and look, not to repeat.
- **Report**: what to tell the person at the end, and where results are.

What the coordinator can rely on:

- A child's final message comes back as new input by itself. The coordinator
  ends its turn to wait; it does not poll.
- To look in on quiet children, it sets `lophn wake --in 15m` and, when woken,
  reads `lophn session list` (state and last answer of each child).
- A question a child asks comes to the coordinator; a question the coordinator
  asks goes to the person in the conversation. A point where the person must
  decide is just a line in the playbook: "ask the person before ...".
- It ends a child it no longer needs with `lophn session end`.
- A team is limited (by default 8 open sessions under the coordinator, 2
  levels deep). More than that at the same time answers `conflict`.

## Many small pieces: a script

For work that is many similar pieces (hundreds of files to translate, a list
of checks), a coordinator calling agents one by one is slow and costly. Put a
script in the folder and let the playbook tell the coordinator to run it. The
script calls one agent per piece:

```
lophn spawn <agent> --body "<the piece>" --wait --timeout 10m --idempotency-key <piece id>
```

`--wait` blocks until that agent's turn ends, prints its final message, and
ends it. The result does not become input of the coordinator, the child has no
tab, and nobody answers its questions, so the body must be complete.

Rules for such a script:

- It works only while the coordinator's turn that started it is running. Keep
  one run to a few minutes: do a bounded number of pieces, print how many are
  left, and exit. The playbook tells the coordinator to run it again until
  nothing is left, and to read the output each time.
- Record finished pieces in a file and skip them on the next run. Running the
  script twice must be safe.
- Stop on trouble instead of going on: exit with the error when a few pieces
  fail in a row, so the coordinator sees it and decides.
- Keep at most a handful of calls at once (waited children count toward the
  team limit).

## Starting

The person starts a workflow from its page in the Workflows tab (form and
Start). Its runs are listed there, each with the coordinator's state and its
open children. You cannot start one yourself; tell the person it is ready.
