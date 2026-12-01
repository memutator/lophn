# One-off workflows and per-instance overrides

You do not need to create a permanent workflow folder for a one-time job or a
single-run tweak:

1. **One-off workflow (`lophn workflow run`)**:
   - Omit `--workflow`. Pass `--text` plus either:
     - YAML shorthand: `--participants '<json>'` and `--steps '<json array>'`
     - Programmatic flow: `--files '{"flow.ts": "..."}'` (plus optional helper
       files, `--agent`, `--steps` display list)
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
     - `participants`: `{ "<key>": { agent, ... } | { kind: "human" } | null }`
       (add, replace, or remove with `null`)
     - `patch_steps`: `{ "<step>": { by?, with?, prompt?, in?, out?, next?, open? } }`
     - `add_steps`: `[{ step: { name, by, prompt, ... }, after? }]`
     - `remove_steps`: `["<step>", ...]`
     - `steps`: full replacement step array (cannot combine with patch/add/remove)
     - `files`: `{ "flow.ts": "...", "helper.ts": "...", "old.ts": null }`
       (merged onto the base workflow folder's files and type-checked before approval)
     - `agent`: override the flow's app-tool creator agent handle

3. **Live instance overrides (without changing the base workflow)**:
   - YAML instance: `lophn workflow add` / `lophn workflow cancel` for tasks, and
     `lophn workflow edit <instance> --op update_step|remove_step|set_participant|remove_participant ...`
     for step definitions and default participants
   - Flow instance (running/blocked, no in-flight `agent`/`tool` step):
     `lophn workflow override-code <instance> --files '{"flow.ts": "..."}' [--agent <handle>] [--resume true|false]`
     Patches only that instance's `code_snapshot` (type-checked and approved by the
     person first) and resumes from saved checkpoints.

4. **Promote a one-off or overridden instance to a permanent workflow (`lophn workflow save`)**:
   - When the person asks to keep a one-off or overridden run as a reusable
     workflow, run `lophn workflow save <instance> <name> [--overwrite]`.
   - Materializes the instance's definition (and `code_snapshot` for flows) into
     `<Workflows folder>/<name>/` without copying per-run permission modes.
