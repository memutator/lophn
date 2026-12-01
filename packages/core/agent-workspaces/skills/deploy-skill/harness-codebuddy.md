# CodeBuddy Code

Checked 2026-12-01 against workbuddy.ai docs (a mirror domain; the official domain was not confirmed). CodeBuddy is not installed here.

## Format

A folder with `SKILL.md`; every frontmatter field is optional: `name` (falls back to the folder name), `description`, `allowed-tools`, `disable-model-invocation`, `user-invocable`, `context: fork`, `agent`, `model`, `hooks`. Hooks in a non-built-in skill need `allowUntrustedFrontmatterHooks` in its settings.

## Names and limits

No name rules or description limits are stated. Keep the portable ones.

## Supporting files

Reference them from `SKILL.md` through `${CODEBUDDY_SKILL_DIR}/scripts/...`.

## When a new skill is noticed

The docs do not say; a third-party post says it scans at startup and reads only name and description. `/skills` lists what loaded.

## Scopes and accounts

User and project are supported; the project skill wins on a name clash. Plugin skills show in `/skills` and are not touched by `skillOverrides`. No config-home variable is documented (`CODEBUDDY_CONFIG_DIR` was not found, unconfirmed), so there is no account folder.

## Other folders it reads

The docs mention no read of the shared `.agents` or Claude Code folders.
