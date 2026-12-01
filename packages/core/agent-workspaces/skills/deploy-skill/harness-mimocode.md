# MiMo Code

Checked 2026-12-01 against mimo.xiaomi.com docs and the GitHub README (Xiaomi's OpenCode fork; npm `@mimo-ai/cli`, command `mimo`). MiMo Code is not installed here.

## Format

`SKILL.md` anywhere below the skills folder (`**/SKILL.md`; a singular `skill/` folder also works). `name` and `description` are required and `hidden` is optional; other fields are ignored. The name comes from the frontmatter, not the folder. The agent matches skills to a task by exact name, alias and BM25; in the TUI `/<skill>` runs one directly.

## Names and limits

No format is enforced (lowercase with single hyphens is only recommended) and no description limit is stated. On a duplicate name the last one loaded wins, with a warning. Supporting-file rules and size limits are unconfirmed.

## Supporting files

Not documented.

## When a new skill is noticed

The docs are silent on reload. Check by running `mimo` with a temporary `MIMOCODE_HOME`.

## Scopes and accounts

User and project are supported (project: from the working directory up to the workspace root). `skills.paths` and `skills.urls` in config add sources. `MIMOCODE_HOME` (absolute) is one root for config, data, state and cache, and `MIMOCODE_CONFIG_DIR` points at a config folder shaped like a project one; how they interact, and whether the skills folder follows `MIMOCODE_HOME`, is undocumented, so there is no account folder.

## Other folders it reads

Which foreign folders it reads is in dispute: one docs page says the shared `.agents`, Claude Code, Codex and OpenCode folders are scanned (project and home); the README says the shared one is on by default and the others are opt-in through `MIMOCODE_ENABLE_*_SKILLS` (the shared one is switched off with `MIMOCODE_DISABLE_AGENTS_SKILLS`). Assume the shared folder is read.
