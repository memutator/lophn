---
name: lophn-computers
description: Use when work, a question or files have to reach another of the person's computers: --on for agent list, agent card and spawn, lophn send for files, handoff write for a note, what works while the other computer is offline.
---

# lophn on other computers

The person's computers each have their own agents, projects and sessions. The call base (`lophn-agent-protocol`) and the team rules (`lophn-team`) work across them; this skill is what differs. As an agent you pass `--on <computer>` only to the commands below that show it (`spawn`, `agent list`, `agent card`, `send`, `handoff write`, and `monitor --event` for an app event there).

```
lophn machine computers
lophn agent list --on <computer> [--workspace '{"project":"<pri_ id>"}']
lophn agent card reviewer --on <computer>
lophn spawn reviewer --on <computer> --workspace '{"project":"<pri_ id>"}' --body "..."
lophn message ses_xxx --body "..."
lophn send <path...> --on <computer> [--note "what these files are for"]
lophn handoff write --body "where the work stands, what comes next, where to get the code"
```

## Two Promises

| Promise | Needs target online? | What uses it |
| --- | --- | --- |
| **Right now** | Yes | Live reads (`agent list --on`, `agent card --on`), live watching of sessions on that computer, app commands and `preview`, remote terminals, remote explorer |
| **Arrives when online** | No (queued; held by a Hub computer if offline) | `spawn --on` mail and `message` to a child there, files (`lophn send`), exported settings and workflows, app data and phone changes, `handoff write` |

If a live read returns `unavailable` because the target computer is offline, do not assume sending is blocked: `spawn --on`, `message` to a child there, `lophn send` and `handoff write` still queue and deliver when it comes back. The person sets up Hub computers and sync; that is `connect-computers`.

## Spawn and message there

- `machine computers` lists the person's computers: id, name, status. `--on <computer>` takes a name or id from it.
- The workspace there is a project by its cross-computer `pri_` id (from `lophn project identity` on that computer or from `agent list --on`), an app slug or `app_` id (an app slug works even when that app is not installed on this computer), or `{"home":true}`. A project name works only when the same project is also on this computer. Without `--workspace`, `agent list` and `agent card` look in the workspace you run in, and `spawn --on` opens the agent in your own workspace there.
- The receiving computer must enable **Allow controlling this computer** for the sending computer in Settings › My computers. It checks the grant before sharing contacts, when spawn mail arrives, and when starting a held call. See `contacts.md` beside the `lophn-agent-protocol` skill.
- `spawn <handle> --on <computer>` opens a child there: the handle comes from `agent list --on` (read its `agent card --on` first). It returns at once, even when that computer is off; if the child cannot start there (no such agent, the person there skipped it), you are told later. The child counts in your team here and `session list` shows it with its `computer` and `delivery`. It is a leaf: it cannot spawn sessions and reaches only the computer that opened it. Its final message comes back to you and its `ask` comes to you.
- `message` a child you opened there by its session ID, without `--on`. It carries text only. A session on another computer cannot be resumed.
- Which computer and agent to spawn is for your instructions and the person to decide; lophn does not pick one.

## Files

- To hand work that needs files, attach them to the call: `spawn --on <computer> --attach <path>` (repeat `--attach`) instead of a separate `lophn send`. The receiver gets the paths and is woken again when the files arrive.
- `lophn send <path...> --on <computer> [--note "..."]` puts files in that computer's inbox. They are never auto-extracted or executed, and if the computer is offline a Hub computer holds them. For git project code, check whether `git` or `project clone` fits better.
- Received files are under `<data root>/inbox/<trf_...>/`. Read the paths from the message, `lophn send list` or `lophn send status <trf_...>`; do not search the disk. If a call says its files have not arrived yet, end the turn: lophn wakes the session when they arrive.

## Handoff note

`lophn handoff write --body "..."` lets the person continue this session's work on another of their computers. lophn adds this computer, the project's cross-computer id, the git branch and commit and the time, and carries the note there. Writing again replaces this session's note. It works in a project only.

- When to write one is for your instructions and the person to decide; lophn never asks you to.
- If the other computer is on, hand the work over with `lophn spawn --on <computer>` instead.
- The transcript, files and changes you have not committed do not go with the note. Say in it where to get the code: the branch, and whether you pushed it.

An app shared from another computer is installed here with `lophn app take-in <slug>` (`lophn-apps`).
