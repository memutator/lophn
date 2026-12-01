# Kiro CLI

Checked 2026-12-01 against the docs and the installed kiro-cli 2.35.1 (binary strings).

## Format

Agent Skills for the IDE and the CLI. Steering files are a separate rules mechanism that lophn does not use. `name` and `description` are required. Optional: `license`, `compatibility`, `metadata`. The CLI substitutes `$ARGUMENTS` and `${N}`; the IDE does not.

## Names and limits

`name`: equal to the folder, lowercase letters, digits and hyphens, at most 64 characters. `description`: at most 1024. A skill of 30,000 characters or more is loaded in full when there is room (IDE 1.4.178 and later).

## Supporting files

`scripts/`, `references/` and `assets/`.

## When a new skill is noticed

Only name and description load at startup; the body loads when a request matches. Whether a new skill needs a restart is unconfirmed.

## Scopes and accounts

User and project are supported (the workspace overrides the user folder). The user folder follows `KIRO_HOME` when it is an absolute path; relative paths, `/`, `$HOME` and its ancestors are ignored and fall back to the default (CLI 2.3.0 and later). The project folder does not move. Custom agents: the docs disagree on whether they inherit skills or need `skill://` entries in their `resources`, so a deployed skill may not reach a custom agent.

## Other folders it reads

The docs say CLI 3.7.1 and later also read the shared `.agents` folders (user and project), with Kiro's own folder winning inside a scope. The installed CLI reports 2.35.1, and its binary has no shared-folder strings, so the version numbering does not line up and lophn uses Kiro's own folder, which works either way. Devin also reads Kiro's folders.
