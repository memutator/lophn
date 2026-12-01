# Qwen Code

Checked 2026-12-01 against the Qwen Code docs. Qwen Code is not installed here.

## Format

A folder with `SKILL.md`. `name` and `description` are required. Optional: `priority`, `user-invocable`, `disable-model-invocation`, `paths` (globs), `hooks`, `allowedTools` (an `allowed-tools` field is ignored). Extension skills are registered as `<ext>:<name>`.

## Names and limits

`name` must match `/^[\p{L}\p{N}_:.-]+$/u`. No length limits are stated.

## Supporting files

`scripts/`, `templates/` and reference docs linked relatively. Symlinked skill folders are followed.

## When a new skill is noticed

In a normal session a watcher refreshes the list after a short delay. In bare mode, restart.

## Scopes and accounts

User and project are supported; Qwen's own project folder wins over the shared one. Precedence: project, personal, extension, bundled. The user folder follows `QWEN_HOME`, which also holds credentials, settings and memory; the project folder does not move. `skills.directories` adds custom folders (needs a restart, one level deep, ignored in bare and safe mode).

## Other folders it reads

Qwen Code also reads the shared `.agents` folders, user and project, and the shared user folder does not follow `QWEN_HOME`.
