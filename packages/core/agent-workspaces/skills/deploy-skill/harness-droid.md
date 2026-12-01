# Droid

Checked 2026-12-01 against the Factory docs. Droid is not installed here.

## Format

`SKILL.md` with YAML frontmatter (not `skill.mdx`). `name` and `description` are required. Optional: `allowed-tools`, `enabled` (default true), `user-invocable`, `disable-model-invocation`, `license`, `compatibility`, `metadata`, `version`; `tools` is deprecated. The search is recursive and the first folder holding a `SKILL.md` is the skill.

## Names and limits

`name`: lowercase letters, digits and hyphens. No description limit is stated. A duplicate name inside one source is ignored and `/diagnostics` reports it.

## Supporting files

Allowed, but they are not loaded automatically: `SKILL.md` must mention them. A skill can be turned off with `enabled: false` or `disabledSkills` in the settings file.

## When a new skill is noticed

Start a new session if the skill is not visible; `/skills` shows status.

## Scopes and accounts

User and project are supported. Precedence: folder or project, project plugin, personal, user plugin, built-in; an organization plugin layer outranks all. No environment variable or flag that relocates the home is documented, so there is no account folder (`FACTORY_DIR` appears only in a third-party tool: unconfirmed).

## Other folders it reads

Droid also reads the shared `.agents` and `.agent` folders, user and project.
