# Kilo Code CLI

Checked 2026-12-01 against kilo.ai docs, a Kilo blog post and the Kilo source. Kilo is not installed here.

## Format

A folder with `SKILL.md`. `name` and `description` are required. Optional: `license`, `compatibility`, `metadata`. The source types only `name` and `description`. Config folders are scanned with `{skill,skills}/**/SKILL.md`.

## Names and limits

`name`: lowercase letters, digits and hyphens, at most 64, no leading or trailing hyphen. The docs contradict themselves on whether it must equal the folder, so make them equal. `description`: at most 1024.

## Supporting files

`scripts/` and similar are allowed.

## When a new skill is noticed

Metadata is read at session start (`kilo run` or a new session). `/reload` refreshes without a new session.

## Scopes and accounts

User and project are supported (project: found by walking up); the project skill wins over the global one and a duplicate logs a warning. The docs' user folder is not moved by any environment variable (an inference from the blog, untested). `KILO_CONFIG_DIR` adds a scanned config folder and moves config only; `auth.json` stays shared unless `XDG_DATA_HOME` is set too. So there is no account folder. `kilo debug paths` prints the real paths. The source also scans an older Kilo folder and one under the XDG config home.

## Other folders it reads

Kilo also reads the shared `.agents` and Claude Code folders (on by default in the source, shown as opt-in in the docs), user and project, so a copy for Codex or Claude Code reaches it.

## Cautions

Global skills and skills under `KILO_CONFIG_DIR` are trusted and may run embedded shell commands (`KILO_DISABLE_SKILL_SHELL` turns that off). Project skills cannot read the environment or files outside the project. Do not deploy a user-scope skill whose body embeds shell commands you would not run.
