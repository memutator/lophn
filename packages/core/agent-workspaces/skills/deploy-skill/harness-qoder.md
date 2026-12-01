# Qoder CLI

Checked 2026-12-01 against the Qoder docs. Qoder is not installed here.

## Format

A folder with `SKILL.md`. `name` and `description` are required. `qoder skills` (alias `skill`) is the management command. Plugin skills are governed by `skillOverrides` in the settings; a managed policy is the top layer of that setting.

## Names and limits

`name`: lowercase letters, digits and hyphens, at most 64 characters. `description`: at most 1024.

## Supporting files

`REFERENCE.md`, `EXAMPLES.md`, `scripts/` and `templates/`, referenced from `SKILL.md`.

## When a new skill is noticed

Loaded at startup. `/skills reload` refreshes a running session, including after a `SKILL.md` edit.

## Scopes and accounts

User and project are supported. On a name clash the user skill wins over the project one (the opposite of Claude Code and Qwen Code), so a deployed user copy shadows a project skill of the same name. `QODER_CONFIG_DIR` and `--config-dir` set the user configuration folder. The docs imply skills follow it but no page says so; lophn assumes they do. Project settings load only for trusted folders (documented for settings; not confirmed for project skills).

## Other folders it reads

Qoder does not document reading the shared `.agents` or Claude Code folders, so a copy placed for another tool does not reach it.
