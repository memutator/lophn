# Hermes

Checked 2026-12-01 against the docs and Hermes Agent 0.21.6 (installed, source read).

## Format

Agent Skills, agentskills.io compatible. `name` and `description` are required. Optional: `version`, `platforms`, `metadata.hermes.*` (tags, category, `requires_toolsets`, `requires_tools`, `fallback_for_*`, `config`) and `required_environment_variables`. A local folder may nest category folders; a flat skill folder works.

## Names and limits

`name`: pattern `^[a-z0-9][a-z0-9._-]*$`, at most 64 characters (dots and underscores are allowed). `description`: at most 1024. `SKILL.md` at most 100,000 characters. The lint warns above about 24,000 characters of body or more than 60 reference files.

## Supporting files

`references/`, `templates/`, `scripts/`, `assets/` and `examples/`. Each file at most 1 MiB. The agent's own `skill_manage` tool writes only into the first four.

## When a new skill is noticed

The skill index in the system prompt is fixed for prompt caching. A skill added mid-conversation gets a short note in the next message and enters the index at the next compaction. `/reload skills` refreshes slash commands only. Project skills are checked when Hermes starts inside a git checkout, and scan results are cached.

## Scopes and accounts

User and project are supported, but a project copy loads only after the person runs `hermes skills trust` for that folder (stored in `skills.trusted_project_dirs`), and `skills.project_discovery: false` turns project discovery off. Without trust a deployed project copy is silently unused. The user folder follows `HERMES_HOME`; each profile has its own home and skills.

## Other folders it reads

Project scope also reads the shared project `.agents` folder (same trust gate). The shared user folder is not read. Precedence: project, then local, then the create dir, then external dirs (`skills.external_dirs` in its config).
