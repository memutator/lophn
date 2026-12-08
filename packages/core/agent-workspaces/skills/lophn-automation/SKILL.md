---
name: lophn-automation
description: Use when something should run at set times or on an event: create and manage jobs and wait for a job. Also says what a workflow is and who starts one.
---

# lophn automation

A **job** runs work without the person: a schedule or an event starts one action. A **workflow** is not run by lophn: see the end of this skill.

## Jobs

```
lophn job create "Morning digest" --every 1d --at 08:00 --action '{"kind":"agent_run","agent":{"agent":"lophn"},"prompt":"..."}'
lophn job create "On session end" --trigger '{"source":"lophn","event":"session.ended"}' --action '{"kind":"agent_run","agent":{"agent":"lophn"},"prompt":"..."}'
lophn job list
lophn job update <job> --every 12h
lophn job delete <job>
```

- Create a job in the workspace the work belongs to. Give exactly one of a schedule (`--every` with m, h or d; `--at` is this computer's local HH:MM, for `d` only) or a trigger (`{source, event}`: an app's declared event, or a `lophn` event). The action is `agent_run` (opens a new session; `agent` is `{agent, workspace?}`, no workspace means home) or `tool_run` (calls one app command); `lophn job create --help` has the fields and the event names.
- A new job runs only after the person approves it in the waiting list; tell them so in their words. Do not make a job that watches for a change the person already knows about; do that work when they ask.
- A job runs unattended: its prompt arrives as `<lophn-run from="job:<id>">` and no person is watching. The action cannot be changed later: delete the job and create a new one.
- You can change or delete only jobs you created in this workspace. `job list` shows the next due time and, for an event job, how many events fired and were skipped.
- To be woken when a job's next run ends: `lophn monitor --job <job>` (see `lophn-agent-protocol`).

## Workflows

- A workflow is a folder in a project: a playbook (`workflow.md`) that one coordinator agent follows, a start form (`inputs` in `workflow.yaml`) and optional scripts. lophn does not run it step by step. The person starts it from the project's Workflows tab; that opens one ordinary session of the coordinator agent, which hands work out with the team commands (`lophn-team`).
- There is no command that starts a workflow, and a job cannot start one. To run something on a schedule or an event, use an `agent_run` job and put what to do in its prompt.
- Writing or changing a workflow is `write-workflow`, in a conversation at that project.
