# Cline

Checked 2026-12-01 against the Cline docs and the installed Cline 3.0.74 (native binary: strings and `--help`).

## Format

A folder with `SKILL.md`. `name` (equal to the folder, kebab-case) and `description` are required; no other fields are documented. Skills are enabled when found, can be toggled in a Skills menu, and `/` invokes one. `cline skill add|list|remove` forwards to `npx skills` with `--agent cline`.

## Names and limits

`description` at most 1024 characters. `SKILL.md` should stay under about 5,000 tokens.

## Supporting files

Extra material goes in `docs/`, `templates/` or `scripts/`. Scripts run and only their output enters the context.

## When a new skill is noticed

The docs say skill folders are detected automatically. Mid-session pickup is unconfirmed. The docs name the activation tool differently on two pages.

## Scopes and accounts

User and project are supported. A global skill overrides a project skill of the same name (the opposite of Claude Code). The user folder follows `CLINE_DIR` (also `--config <dir>`), so each account can have its own; `CLINE_DATA_DIR` moves only data, and a different `HOME` moves everything. A managed layer might exist (the binary has managed-settings strings; not verified for skills).

## Other folders it reads

Cline also reads, in a project, the `.clinerules/skills`, Claude Code and (from the binary only, not the docs) shared `.agents` folders, and the shared `.agents` user folder. Precedence among the project folders is undocumented.
