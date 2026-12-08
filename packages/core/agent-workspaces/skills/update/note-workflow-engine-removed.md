# Workflows are playbooks for a coordinator agent

Breaking: yes
Areas: workflow, project, home, agent

lophn no longer runs workflows. The workflow engine is gone: no instances,
tasks, steps, participants, `flow.ts` code or `@lophn/flow` SDK. A workflow is
now a folder with a playbook (`workflow.md`) that one coordinator agent
follows, a start form (`inputs` in `workflow.yaml`) and optional scripts. The
person starts it from the project's Workflows tab; that opens one ordinary
session of the coordinator agent, which hands work out with the team commands
(`lophn spawn`, `lophn message`, `lophn session end`, `lophn spawn --wait` from
scripts). Earlier notes about workflow tasks, `flow.ts` and `flow_sdk` no
longer apply.

## What changed

- **Removed commands.** The whole `lophn workflow ...` group is gone (`list`,
  `start`, `run`, `get`, `stop`, `resume`, `retry`, `save`, `edit`, `add`,
  `cancel`, `check`, `rename`, `delete`, `override-code`), and so is
  `lophn result --next` as a way to pass work on. No command starts a workflow.
- **Removed job action.** A job cannot start a workflow (`workflow_start`).
  Jobs with that action were deleted. Use an `agent_run` job whose prompt says
  what to do.
- **Old runs are gone.** Past workflow runs (instances, tasks, lines) were
  deleted. The conversations those runs opened are still there.
- **Old workflow folders are not converted.** A folder written for the engine
  (`steps`, `participants`, `flow.ts`) stays on disk and shows in the Workflows
  tab as not startable until it is rewritten.
- **Removed settings and skills.** Per-participant permission modes for
  workflows, the `flow_sdk` stamp in `workflow.yaml`, the skill
  `lophn-workflow`, workflow graph artifacts and the instance view of an
  artifact are gone. `lophn update status` returns no workflows.

## How to migrate

Hand each project that has workflows to that project's lophn:

1. For every workflow folder, read the old `workflow.yaml` (and `flow.ts`
   when there is one) and rewrite it as the `write-workflow` skill says:
   `coordinator: <agent handle>` and `inputs` in `workflow.yaml`, and a
   `workflow.md` playbook that says what must come out, who to hand parts to
   and when to stop and tell the person. Keep the existing `inputs`.
2. Move loops over many items into a script in the folder that calls agents
   with `lophn spawn --wait`, and let the playbook tell the coordinator to run
   it.
3. Delete `flow.ts`, the `steps`, `participants` and `flow_sdk` keys and files
   only the engine used.
4. If a schedule used to start the workflow, tell the person it was removed and
   offer an `agent_run` job in its place (the person approves a new job).
5. Run `lophn workflow list` and check that the workflow is `startable` (a
   `problem` says what is wrong). Then tell the person it is ready to start
   from the Workflows tab.

A workflow the person no longer wants can stay as it is or be deleted from the
Workflows tab.

## Instruction diff

Remove notes that tell agents to use `lophn workflow ...`, `lophn result
--next`, `--session same`, workflow tasks (`instance` and `task` attributes,
`<lophn-call from="program">`), `flow.ts`, `@lophn/flow`, `flow_sdk`,
`[Resume with updated code]` or a `workflow_start` job:

- Edit agent-owned memory (`agent.memory`) and generated project skills
  directly and report what was removed or updated.
- Update `runtime: custom` agents with `agent.update` if their instructions
  name any of these or the skill `lophn-workflow`.
- For person-owned `LOPHN.md`, propose edits only; never edit it directly.
