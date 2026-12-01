---
name: lophn-project
description: Use when you work in a lophn project and need its git worktrees (create, adopt, remove), its saved commands (run a build, start a service, read logs), or to bring a project from a git URL or find its cross-computer id.
---

# lophn projects

A project is a folder (or several) the person registered. lophn can keep several git worktrees of it, and keeps the project's commands.

## Worktrees

```
lophn worktree list
lophn worktree create --label "fix login" [--branch <name>] [--base <ref>]
lophn worktree status <worktree>
lophn worktree adopt <path>
lophn worktree rename <worktree> --label "..."
lophn worktree remove <worktree> [--delete-branch]
```

- `create` makes a managed worktree in the project's worktrees folder with a new branch (`wt/<adjective>-<noun>-<4 hex>`) unless you give `--branch`; `--from-existing --branch <name>` checks out an existing one. Pass `--folder` when the project has several git repositories.
- A session works in one worktree. `lophn spawn --worktree new|inherit|<wkt_id>` picks the child's (`lophn-team`).
- `adopt` registers a linked worktree created outside lophn; lophn never deletes an adopted worktree's files. `remove` removes a managed worktree from disk or detaches an adopted one; it keeps the git branch unless you pass `--delete-branch`. An agent that removes one asks the person or its parent for approval.

## Project commands

```
lophn command list
lophn command detect
lophn command add build "npm run build" --kind action
lophn command run build --wait
lophn command logs <command>
lophn command restart <command>
```

A project command is a saved command line with a kind: an `action` runs once (`--wait` returns the exit code and the output tail), a `service` keeps running (`run` returns once started). It runs in its own PTY. When an agent adds one while write approval is on for the project, the person sees the command text on a card first.

## Projects and computers

- `lophn project clone <url>` clones a repository onto this computer and registers it, with no credential in the URL (this computer's own git sign-in is used). `projects_folder_unset` means the person has to pick the destination folder: ask and pass it as `--parent`. `git_auth` means the person has to sign in: show `details.command` and wait.
- `lophn project identity` reads the cross-computer ID (`pri_...`) that is the same on all of the person's computers; you need it to name this project on another computer (`lophn-computers`).
