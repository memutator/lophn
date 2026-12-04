---
name: write-workflow
description: "Write, run one-off, override per-instance, save, or update project workflows using @lophn/flow (flow.ts + declarative workflow.yaml header + workflow.md), structured inputs/outputs (including project), worktree isolation, flow_sdk check, workflow run/override-code/save/rename/delete, and cross-computer steps."
---

# Workflow

A workflow composes people, agents, app tools, sub-workflows, and events into a
durable, inspectable playbook. Author workflows as **`flow.ts` + declarative
metadata in `workflow.yaml` + plain-language `workflow.md`**. You can also run a
one-off workflow or a per-instance override without changing disk (`one-off.md`).

lophn checkpoints durable steps, records reports/artifacts, and hands work to
sessions. It never imposes domain pass/fail rules or auto-reruns an interrupted
in-flight `agent` or `tool`.

## Folder layout

A permanent workflow is one folder, `<Workflows folder>/<name>/`:

```
<Workflows folder>/release-prep/
├── flow.ts           durable @lophn/flow program (primary execution)
├── workflow.yaml     declarative header: inputs, outputs, participants, agent, open
├── workflow.md       playbook description rendered on the workflow page
└── artifacts/        optional
    ├── static/index.html     static overview
    └── instance/index.html   live view of one instance
```

`<Workflows folder>` is the absolute path on the `Workflows folder:` line of
your workspace information. Always write with that absolute path and `file.write`
(relative paths land in the project repo, which is wrong). `<name>` is a
lowercase slug (`release-prep`).

Always write `flow.ts`, `workflow.yaml`, and `workflow.md` together, then run
`lophn workflow check <project>/<name>` to verify types/erasable syntax and
stamp `flow_sdk` in `workflow.yaml`. (Legacy folders without `flow.ts` still run
via the legacy step interpreter, but all new workflows use `flow.ts`.)

## Declarative header (`workflow.yaml`)

Keep orchestration logic and prompts in `flow.ts`, and put declarative metadata
in `workflow.yaml`:

- `agent`: agent handle whose deployed app skills decide which apps `tool()` may
  call (defaults to `lophn`).
- `open`: optional `"tab"` or `"background"` run-level session open default.
- `inputs`: optional map from input key (1-63 chars) to a start-time form field:
  `{ type, label?, description?, required?, default?, placeholder?, when?, options?, min?, max?, kind? }`.
  - `type`: `string`, `text`, `number` (`min?`, `max?`), `boolean`, `select`
    (`options`: non-empty list of strings or `{ value, label? }`), `multiselect`
    (`options`), `agent` (callable agents on the workspace), `path`
    (`kind?: file | dir | any`), or `project` (project name or `prj_...` id).
  - `when`: conditional visibility & validation (`{ field, equals }`,
    `{ field, in: [...] }`, `{ field, truthy: true | false }`, or an AND array).
    Hidden fields are omitted from validated `inputs`.
  - When `inputs` are declared, the free-form start task/context note is optional.
- `outputs`: optional map from output key to
  `{ type?: string | number | boolean | json | path | refs, description?, required? }`.
- `participants`: optional map from role key to
  `{ agent, workspace?, on?, open?, worktree?, credential?, harness_account?, harness_choice? }`
  or `{ kind: human }`.
  - `workspace`: `{ project: <name> }` or `{ app: <slug> }` (defaults to this
    instance's project).
  - `open`: `"tab"` or `"background"` default for this participant's sessions.
  - `worktree`: `"new"` (creates a fresh git worktree `wt/<slug>-<4hex>` for the
    session) or `"inherit"` (reuses the preceding step session's worktree). Omit
    to run in the main checkout. Worktrees are kept after the run finishes.
  - `credential` (provider account) and `harness_account` (Claude Code / Codex
    account): pin the account a new session uses by id, prefix, label, or email
    (`lophn provider list`, `lophn harness account list`).
  - `harness_choice`: named runtime choice from a local harness agent profile.
  - `on: <computer>`: hands work to that participant's agent on another paired
    computer (`lophn machine computers`; same cross-computer project id).
- `steps`: optional display map `{ <step>: { by, with? } }` so the UI attributes
  `step("<step>", ...)` cards to declared participants (and inherits their
  `worktree`, `open`, `credential`, `harness_account`, `harness_choice` when
  `agent({ step: "<step>", ... })` targets the same agent). Leave out `by` for
  pure computation/`tool()` steps (shown as Program).

```yaml
inputs:
  target_project:
    type: project
    label: Target project
    required: true
  mode:
    type: select
    label: Mode
    options: [quick, full]
    default: quick
  repeats:
    type: number
    min: 1
    max: 10
    default: 3
    when: { field: mode, equals: full }
outputs:
  report_path: { type: path, description: "Generated summary path" }
participants:
  me: { kind: human }
  builder: { agent: builder, worktree: new, open: tab }
  reviewer: { agent: reviewer, worktree: inherit, open: background }
steps:
  implement: { by: builder }
  verify: { by: reviewer }
  approve: { by: me, with: reviewer }
```

## Playbook description (`workflow.md`)

Write `workflow.md` in concise Markdown explaining what the workflow does, when
to run it, what inputs it expects, and what outputs/side effects it produces.
lophn renders `workflow.md` directly at the top of the workflow page above the
Start form and `[Inspect workflow]` code viewer.

## Durable program (`flow.ts`)

At start, lophn snapshots the workflow folder's source files and runs `flow.ts`
in a durable Node process. `flow.ts` may import sibling `.ts` files in the same
folder and `node:` built-ins. Avoid non-erasable TypeScript (`enum`, `namespace`).

```ts
import {
  agent,
  human,
  input,
  inputs,
  report,
  step,
  withFallback,
} from "@lophn/flow";

const mode = typeof inputs.mode === "string" ? inputs.mode : "quick";

const built = await step("implement", async () => {
  const first = await agent({
    agent: { agent: "builder" },
    step: "implement",
    worktree: "new",
    prompt: `Implement the requested change (${mode} mode).`,
    input: { note: input, inputs },
  });
  return withFallback(first, {
    fallbackAgent: { agent: "lophn" },
    context: { mode },
    retry: () =>
      agent({
        agent: { agent: "builder" },
        step: "implement",
        session: "same",
        prompt: "Finish implementing the requested change.",
      }),
  });
});

if (!built.ok) {
  throw new Error(`implement failed: ${built.message}`);
}

const verified = await step("verify", () =>
  agent({
    agent: { agent: "reviewer" },
    step: "verify",
    worktree: "inherit",
    open: "background",
    prompt: "Run checks in the inherited worktree and summarize findings.",
    input: built.result.summary,
  }),
);
if (!verified.ok) {
  throw new Error(`verify failed: ${verified.message}`);
}

const approved = await step("approve", () =>
  human({
    with: { agent: "reviewer" },
    step: "approve",
    prompt: `Review verification summary and confirm:\n\n${verified.result.summary}`,
  }),
);
if (approved.ok) {
  await report({
    step: "approve",
    text: approved.result.summary,
    refs: approved.result.refs,
    next: "end",
  });
}
```

`@lophn/flow` (v2.9.0) exports:

- `input: string` — start context note (may be `""` when `inputs` are declared).
- `inputs: Readonly<Record<string, unknown>>` — frozen validated `inputs` values.
- `instance: string` — `wfi_...` instance id.
- `worktree: string | null` — run-level default `wkt_...` worktree id if started in a worktree, else `null`.
- `createWorktree({ branch?, base?, label?, key? })` — creates a managed git worktree with a durable checkpoint and returns `Outcome<{ id, branch, path, label }>` for assigning to parallel tracks.
- `step(key, fn)` — mandatory unique checkpoint key. Completed steps return
  saved output on replay without re-running `fn`. Wrap each `Promise.all`
  parallel branch in its own `step(key, ...)`.
- `agent({ agent, prompt, input?, schema?, key?, mode?, session?, open?, worktree?, credential?, harness_account?, harness_choice?, step?, on?, signal? })` —
  returns `Outcome<SoftOutput>`. `mode`: `"turn"` (default) or `"report"`.
  `session`: `"new"` (default), `"same"`, or session id. `open`: `"tab"` or
  `"background"`. `worktree`: `"new"`, `"inherit"`, or a `wkt_...` worktree id (defaults to the run's `worktree` when omitted).
- `human({ with, prompt, input?, step?, key?, session?, open?, worktree?, signal? })` —
  opens a human-agent conversation (`open` defaults to `"tab"`, `worktree` defaults to the run's `worktree`) and settles when
  the session calls `lophn result` and finishes its turn.
- `workflow({ workflow, input?, inputs?, key?, signal? })` — calls a sibling
  workflow in the same project (max depth 5).
- `tool({ app, tool, input?, key?, signal? })` — calls a public app command
  (requires that app's skill to reach `workflow.yaml`'s `agent`, default `lophn`;
  deploy with `deploy-skill` first).
- `onEvent({ source, event, workspace? }, handler)` — non-persistent event
  subscription (`source: "<app>"` or `"lophn"`). Query state via `tool()` after
  restart.
- `report({ step, text, refs?, data?, next? })` — records progress, output file
  `refs`, structured `data`; `next: "end"` closes the instance as `ended`.
- `escalate({ step, reason })` — marks the instance `needs_you`.
- `withFallback(outcome, { fallbackAgent, context?, retry?, step?, key?, signal? })` —
  caught/handled failures inside `flow.ts` show as neutral `Handled` on the run
  screen rather than blocking the run.

All primitives return `Outcome<T>` (`{ ok: true, result }` or
`{ ok: false, reason, message, session? }`). Calling `agent`, `human`,
`workflow`, or `tool` outside `step(key, fn)` without `key` throws immediately.

## Tab vs background (`open`) and worktrees (`worktree`)

- **`open: "tab"`**: interactive design/planning, coding steps the person
  watches, or `human()` steps. Opens a GUI terminal tab for project harness
  agents or an Agent tab for `lophn`/custom agents.
- **`open: "background"`**: quiet checks, parallel fan-out workers, synthesis,
  or unattended scheduled jobs.
- **`worktree: "new"`**: isolates a coding step on its own branch/worktree so
  concurrent runs never collide in the main checkout. Pair downstream review/fix
  steps with **`worktree: "inherit"`** to work in the exact same worktree.

## Recovery, Verification & Lifecycle

- On restart, in-flight `agent`/`tool` calls settle to `reason: "interrupted"`
  (never auto-rerun); idle `human()` waits re-attach seamlessly.
- Unhandled errors or stalled sessions pause the run as `blocked`. The person
  recovers with **`[Continue]`** (or **`[Continue with updated code]`** when
  `flow.ts` on disk changed since start).
- Always run `lophn workflow check <project>/<name>` and `lophn workflow list`
  after writing or editing files. Use `lophn workflow rename` and
  `lophn workflow delete` so jobs and desk layouts stay in sync.

## Optional HTML artifacts

Create `artifacts/static/index.html` or `artifacts/instance/index.html` only
when a custom visual helps. Instance artifacts fetch `"data/_instance.json"`
(`{ instance, derived_status, tasks, last_reports, lines, sessions, refs, children }`)
and can draw graphs with `/_lophn/kit.css` + `LophnKit.renderGraph` (see `kit.md`
in `write-artifact`).

## One-off runs and per-instance overrides

Read `one-off.md` in this skill folder for `lophn workflow run`,
`lophn workflow override-code`, and `lophn workflow save`. Never attempt to
start or override workflows from unattended turns or team child sessions.
