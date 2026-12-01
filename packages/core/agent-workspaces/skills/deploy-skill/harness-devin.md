# Devin

Checked 2026-12-01 against the docs and Devin for Terminal 3000.11.205 (`devin skills list` and `devin skills paths`, both read-only).

## Format

A folder with `SKILL.md`, invoked as `/name` or by the model. Frontmatter: `name`, `description`, `allowed-tools`, `permissions` (allow, deny, ask), `triggers` (user, model), `subagent`, `agent` and a model override.

## Names and limits

Name rules, description limits and supporting-file rules are not documented (unconfirmed). Keep the portable ones. When two roots hold the same name, Devin shows them with the source as a prefix (for example `/claude:<name>`), so they do not collide.

## Supporting files

Not documented. Keep to the portable layout.

## When a new skill is noticed

Not documented (unconfirmed).

## Scopes and accounts

User and project are supported. `devin skills paths` prints the exact roots: the user list holds its own config folder, a second folder under the vendor's other name, and the shared `.agents` folder; the project list holds its own project folder, the vendor-name project folder and the shared `.agents` one. `XDG_CONFIG_HOME` moves the user folders (checked with `skills paths`), but it moves the config of every tool, so lophn does not use it as an account folder. `--config` moves only the config file.

## Other folders it reads

Devin also reads Claude Code's, Kiro's and Windsurf's user and project folders, Codex's and GitHub's project folders (the docs list these with "such as", so there may be more). They can be switched off through its configuration import. Duplicates show with the source prefix.
