# pi

Checked 2026-12-01 against the docs (`@earendil-works/pi-coding-agent`). pi is not installed here.

## Format

Agent Skills: `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools` (experimental), `disable-model-invocation`. `/skill:name` force-loads a skill. A `SKILL.md` without a description, or a malformed one, is skipped. A standalone `.md` is accepted, but the folder form is preferred. Any folder holding a `SKILL.md` is found, recursively.

## Names and limits

`name`: lowercase letters, digits and hyphens, no leading, trailing or doubled hyphen, at most 64 characters. `description`: at most 1024. Most invalid fields only warn. The name need not equal the folder, but equal is portable. On a name clash the first skill found wins and a warning is shown.

## Supporting files

Allowed.

## When a new skill is noticed

Scanned at startup. `/reload` picks up edits. There is no watcher. Project folders load only after the person grants project trust; whether the shared project folder is also gated is unconfirmed.

## Scopes and accounts

User and project are supported. The user folder follows `PI_CODING_AGENT_DIR` (skills live in `<agent dir>/skills`), so each account can have its own. The shared user folder does not move. Oh My Pi reads its agent dir from the same variable name, so one value would move both if both run in one environment.

## Other folders it reads

pi also reads the shared `.agents` folders (user, and project from the working directory up to the repo root). A skill deployed for Codex, whose only folder is the shared one, shows up in pi too; if the same skill is also in pi's own folder, pi warns about the clash. Earlier lophn versions wrote pi's copy to the shared folder; it now uses pi's own folder.
