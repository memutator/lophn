---
name: lophn-automation
description: Use when something should run at set times, on an event, or as a multi-step workflow: create and manage jobs, start, stop and resume workflow runs, and wait for a job.
---

# lophn automation

Two things run work without the person: a **job** (a schedule or an event starts one action) and a **workflow** (a run of tasks over several agents and people). Writing a workflow (a playbook for a coordinator agent) is `write-workflow`. Older workflows still run as tasks handed out by lophn; the task you receive in such a run and the tasks you add are `lophn-workflow`.

## Jobs

```
lophn job create "Morning digest" --every 1d --at 08:00 --action '{"kind":"agent_run","agent":{"agent":"lophn"},"prompt":"..."}'
lophn job create "On session end" --trigger '{"source":"lophn","event":"session.ended"}' --action '{"kind":"workflow_start","workflow":"my-project/review","text":"..."}'
lophn job list
lophn job update <job> --every 12h
lophn job delete <job>
```

- Create a job in the workspace the work belongs to. Give exactly one of a schedule (`--every` with m, h or d; `--at` is this computer's local HH:MM, for `d` only) or a trigger (`{source, event}`: an app's declared event, or a `lophn` event). The action is `agent_run` (opens a new session; `agent` is `{agent, workspace?}`, no workspace means home), `tool_run` (calls one app command) or `workflow_start` (`<project>/<workflow>`); `lophn job create --help` has the fields and the event names.
- A new job runs only after the person approves it in the waiting list; tell them so in their words. Do not make a job that watches for a change the person already knows about; do that work when they ask.
- A job runs unattended: its prompt arrives as `<lophn-run from="job:<id>">` and no person is watching. The action cannot be changed later: delete the job and create a new one.
- You can change or delete only jobs you created in this workspace. `job list` shows the next due time and, for an event job, how many events fired and were skipped.
- To be woken when a job's next run ends: `lophn monitor --job <job>` (see `lophn-agent-protocol`).

## Workflow runs

```
lophn workflow list
lophn workflow start <project>/<name> "what to do" --open background
lophn workflow run "one-off job" --participants '...' --steps '...'
lophn workflow get <instance> --lines 20
lophn workflow stop <instance>
lophn workflow resume <instance> --latest-code
lophn workflow retry <instance> <task>
lophn workflow save <instance> <name>
```

- `workflow list` shows the project's workflows and, for a broken declaration, its `problem`. `workflow start` starts an instance and prints its id; `--open tab|background` says whether its sessions open as visible tabs. `workflow run` starts a one-off run or a per-instance override of an existing workflow; when an agent calls it, the person approves it in an approval card first. `workflow save` makes a one-off run a permanent workflow of the project.
- `workflow get` reads the state, step definitions, tasks and lines of an instance. `stop` stops it, `retry` retries a blocked task, `resume` restarts a blocked flow workflow (`--latest-code` takes the current code).
- `workflow edit` changes a run's step definitions or participants for future tasks; `workflow add` and `workflow cancel` add and stop tasks (`lophn-workflow`).
