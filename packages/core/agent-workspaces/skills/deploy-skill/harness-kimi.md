# Kimi Code

Checked 2026-12-01 against the docs. Kimi Code is not installed here.

## Format

Agent Skills with extensions. A flat `<name>.md` directly in a skills folder also registers a skill (the folder form wins on a clash). Invoked as `/skill:<name>`. The folder form requires `name` (case-insensitive) and `description` or parsing fails. Optional: `type` (prompt, inline or flow), `whenToUse`, `disableModelInvocation` (kebab and snake spellings), `arguments`. Body placeholders: `$ARGUMENTS`, `$0`, `$name`, `${KIMI_SKILL_DIR}`. Skill invocations may nest three levels.

## Names and limits

No name character or size limits are stated (a flat skill's description falls back to 240 characters). Keep the portable ones.

## Supporting files

Allowed.

## When a new skill is noticed

The catalog reloads when files change. The docs' own example says to start a new session before using a newly created skill, so tell the person.

## Scopes and accounts

User and project are supported (project: the nearest git root). Priority: project, user, extra, built-in. The user folder follows `KIMI_CODE_HOME`, so each account can have its own. Extra folders come from `extra_skill_dirs` in its `config.toml`.

## Other folders it reads

Kimi Code also reads the shared `.agents` folders, user and project. Do not confuse it with the older Kimi CLI, a different product that reads another folder and Claude Code's.
