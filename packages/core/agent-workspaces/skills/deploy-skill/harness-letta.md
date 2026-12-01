# Letta Code

Checked 2026-12-01 against docs.letta.com and the Letta Code source. Letta Code is not installed here.

## Format

A folder with `SKILL.md`. The creating-skills guide says `name` (equal to the folder) and `description` are required, but the parser enforces nothing: the id falls back to `name`, then the relative path, and the description to the first body paragraph. Optional: `when_to_use`, `disable-model-invocation`, `user-invocable`, `argument-hint`, `category`, `tags`.

## Names and limits

No length limits were found in the source. Keep the portable ones.

## Supporting files

`scripts/`, `references/` and `assets/`.

## When a new skill is noticed

Unconfirmed. Every `discoverSkills` call re-reads the file system and nothing is cached or watched there, but the trigger that calls it was not found.

## Scopes and accounts

User and project are supported; an agent-scoped layer (inside an agent's git-backed memory) also exists and lophn does not write it. Precedence: project, agent, global, bundled. The user folder follows `LETTA_CONFIG_DIR` (absolute path; the legacy `LETTA_HOME` is ignored when it is set), so each account can have its own. Letta has no project folder of its own: the docs recommend the shared project `.agents` folder, and the source default `.skills` is described as a legacy fallback that still loads. The project value is the shared folder.

## Other folders it reads

A project copy lands in the shared `.agents` folder that Codex, pi and others read too.
