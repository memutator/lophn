# One-off workflows and per-instance overrides

You do not need to create a permanent workflow folder for a one-time job or a
single-run tweak:

1. **One-off workflow (`lophn workflow run`)**:
   - Omit `--workflow`. Prefer programmatic `flow.ts`:
     - `--text "<context>"` + `--files '{"flow.ts": "..."}'` (plus optional
       helper `.ts` files, `--agent`, `--participants '<json>'`, `--steps` display list)
     - Legacy shorthand (`--participants '<json>'` + `--steps '<json array>'`) is
       also accepted for simple ad-hoc handoffs.
   - Optional `--name <slug>` (default `one-off`), `--title`, `--open tab|background`,
     `--inputs '<json>'`. In a project workspace you may omit `--project`.
   - Core type-checks inline `flow.ts` files first, then shows the person an
     approval card summarizing the workflow; once approved, the instance starts
     immediately without adding a permanent folder to the project's Workflows list.
   - Blocked in `unattended` turns, `team_child` sessions, and `read_only` mode.

2. **Per-instance override at start (`lophn workflow run --workflow <project>/<name> --override '<json>'`)**:
   - Leaves the base workflow folder on disk completely unchanged and applies the
     override only to this instance.
   - `override` fields (all optional):
     - `files`: `{ "flow.ts": "...", "helper.ts": "...", "old.ts": null }`
       (merged onto the base workflow folder's files and type-checked before approval)
     - `agent`: override the flow's app-tool creator agent handle
     - `participants`: `{ "<key>": { agent, worktree?, open?, ... } | { kind: "human" } | null }`
     - `patch_steps` / `add_steps` / `remove_steps` / `steps`: adjust step display or legacy step definitions

3. **Live instance overrides (without changing the base workflow)**:
   - Flow instance (running/blocked, no in-flight `agent`/`tool` step):
     `lophn workflow override-code <instance> --files '{"flow.ts": "..."}' [--agent <handle>] [--resume true|false]`
     Patches only that instance's `code_snapshot` (type-checked and approved by the
     person first) and resumes from saved checkpoints.
   - Legacy step instance: `lophn workflow add` / `lophn workflow cancel` and
     `lophn workflow edit <instance> --op update_step|remove_step|set_participant|remove_participant ...`

4. **Save a one-off or overridden instance to the project (`lophn workflow save`)**:
   - The person can click **`[Save to project]`** directly on the run screen, or ask
     you to run `lophn workflow save <instance> <name> [--overwrite]`.
   - Materializes the instance's definition and `code_snapshot` (`flow.ts` +
     `workflow.yaml`) into `<Workflows folder>/<name>/` without copying per-run
     permission modes.
