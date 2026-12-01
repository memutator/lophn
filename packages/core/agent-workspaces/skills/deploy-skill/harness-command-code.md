# Command Code

Checked 2026-12-01 against the commandcode.ai docs. Command Code is not installed here.

## Format

A folder with `SKILL.md`. `name` and `description` are required. Standard optional fields: `license`, `compatibility`, `metadata`, `allowed-tools` (experimental). Its own: `argument-hint`, `when_to_use`, `disable-model-invocation`, `user-invocable`, `disallowed-tools`, `arguments`, `model`, `effort`.

## Names and limits

`name`: lowercase letters, digits and hyphens, at most 64, no leading, trailing or doubled hyphen, and equal to the folder name. `description`: at most 1024 characters; a missing or empty one blocks loading. `compatibility` at most 500; `SKILL.md` under 500 lines (a recommendation). A skill that breaks a rule is skipped with a warning.

## Supporting files

`scripts/`, `references/` and `assets/`. A skill's own subfolders are not scanned for more skills.

## When a new skill is noticed

A startup scan reads name, description and path. The docs say edits are immediate with no restart; a folder added mid-session is not mentioned.

## Scopes and accounts

User and project are supported (project: found up through 10 parent folders). Precedence: project own folder, project shared folder, user own folder, user shared folder, extra paths (`--skill` flag, then the `skills` array in its settings), bundled. `--no-skills` turns discovery off. No home variable is documented, so there is no account folder.

## Other folders it reads

Command Code also reads the shared `.agents` folders, user and project, and the project one outranks its own user folder. A copy for Codex therefore reaches it.
