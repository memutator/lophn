# More lophn events to listen to

Breaking: no
Areas: app, workflow, agent, project, home

lophn now publishes many more events under the `lophn` source, and every
listener uses the same list: an app's declared subscriptions and `useEvent`,
an event job's trigger, `lophn monitor --event`, and a flow's `onEvent`.
Before, jobs, monitors and flows could only use the five `session.*` events.

## What changed

- **The list.** Sessions (`session.*`), turns (`turn.started|ended`), received
  messages, tool calls, permission requests and questions (asked and
  resolved), compaction, apps (created, archived, deleted, started, stopped,
  unavailable, rewound), releases (prepared, activated, activation failed) and
  previews, activation consent, notices, a new lophn version, job runs
  (started, ended, held), workflows (started, step handed, escalated, human
  answered, reported, ended), projects (created, archived) and project
  commands, worktrees, windows and tabs a person opened, the viewed workspace,
  away and back, other computers connecting and disconnecting, received
  files, mail and handoffs, and account state and the active account. An
  unknown name is refused with the list in the error. Coding agents in
  terminal tabs still publish only `session.*`.
- **Payloads carry ids and kinds only.** No conversation text, tool input,
  command line or terminal output; read those through the allowed reads.
  Every new payload has `workspace` (null for Home and machine-wide events).
- **Who sees what.** A listener sees an event only if its workspace reaches
  the event's workspace by the call policy; private workspaces stay hidden.
  Window, presence, computer and account events are Home events.
- **Loops are cut by kind.** Jobs and flows get `workflow.*` only for
  instances a person started (never their own instance), `job.*` never from
  the job itself, and other session events only from sessions a person
  opened.
- **Still notices only.** Events are not stored or replayed; nothing is
  delivered while lophn is off, and nothing is published when no one listens.

## How to adopt

Nothing is required. Where a workspace polls or asks the person to tell it
that something happened, offer an event job instead: for example a Home job
on `window.opened` that reports the day's schedule, a project job on
`project_command.ended` that looks at a failed build, or an app that reacts to
`turn.ended` in its own workspace. Keep the person's one-time approval of the
job.
