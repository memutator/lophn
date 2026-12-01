---
name: lophn-team
description: Use when you consider handing work to another lophn agent or coding agent, or you were spawned as part of a team: who you can reach, how big a team can be, peer or stage, reusing or ending a child, and reaching another workspace's lophn.
---

# lophn team

The rules on top of the call base (`lophn-agent-protocol`): who is in your team and when to hand work on. How a call, a result, asking and waiting work is in the base skill; this one does not repeat it.

## Who you can reach

You can reach your parent, your children and your siblings (same parent). You cannot reach cousins or grandchildren: go through the common ancestor. Sessions the person opened are siblings of each other; sessions a workflow engine opened for one instance are siblings. `lophn session list` shows exactly who you can reach, with their state.

## When to spawn

- Do the work yourself unless it splits. When work splits into parts that can run at the same time, spawn one child per part, each with one short body: point to evidence by ID or file path and do not paste your conversation. Hand one piece of work to one receiver.
- Choose the workspace by the project or app the work is about (`--workspace '{"project":"<name>"}'` or `'{"app":"<slug>"}'`; handle `lophn` is the lophn of the workspace you spawn it in).
- The team is limited in size and depth. A full team answers `conflict`: do the work yourself or ask your parent. A child on another computer (`lophn-computers`) counts in your team here.
- `--as peer|stage` says what the child is to you, and the shell places its tab: `peer` (default) is a worker splitting the same job as you; `stage` will itself coordinate more sessions or takes the next step and starts its own group. In a project, `--worktree new|inherit|<wkt_id>` picks its git worktree (default `inherit`).
- `--credential <id|label|email>` picks the provider account and `--account <id|label|email|default>` the Claude Code or Codex account the child uses for its whole life; without them, the account in use now.

## Reuse or new

- Reuse is your call, and the default for follow-up. When the work continues something a live child already did (a fix, a redo, the next step, a question about its result), `message` that child: it keeps its context. `spawn` only for work unrelated to what it holds.
- A dead child of yours that should continue: `resume` it. Your parent, a sibling or a session a person opened answers `forbidden`: spawn a new one. A live session answers `conflict`: `message` it. A session on another computer cannot be resumed. `message` to a dead session answers `conflict`.
- Mid-way notes (progress, a finding the other side needs now) to your parent or a sibling are `message`, not your final message. The final message of a turn you were given is the result and returns to your parent by itself: never spawn or message just to report a result upward.
- A child that does not need to exist any more: `lophn session end <session>` ends a child of yours and everything under it. You can end only your own children, not your parent or siblings.
- A child does the work itself; if it is unsure or needs approval, it uses `lophn ask question`, and the question comes to you (answer with `lophn ask answer`).

## Reaching another workspace's lophn

To give work to, ask, or tell news to the lophn of another workspace, in this order:

1. If the news is about work your parent gave you, put it in your final message (it returns to your parent by itself).
2. Else if a session of that workspace's lophn is in `session list` (your parent, a child or a sibling), `message` it.
3. Only when none is reachable, `spawn lophn --workspace '{"project":"<name>"}'` (or `'{"app":"<slug>"}'`, `'{"home":true}'`): a new piece of work for it.

Never spawn or message just to report a result upward.

## Another coding agent

Work for another coding agent splits by whether a person will continue it. For work the person will pick up or debug together, open that agent's TUI in a terminal tab (`lophn-terminal`, `tab open --coding`). For one-off work that needs no person, `spawn` it, and the result comes back to you. In a project, a coding agent spawned this way opens in its own chat tab there, where the person can watch it.
