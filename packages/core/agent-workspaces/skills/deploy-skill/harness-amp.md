# Amp

Checked 2026-12-01 against the Amp docs. Amp is not installed here.

## Format

A folder with `SKILL.md`. `name` and `description` are the key fields, and the folder name must equal `name` for skills edited in a repository. An optional `mcpServers` entry in the frontmatter can start MCP servers for the skill (a sibling `mcp.json` is ignored when both exist; `AMP_SKILL_DIR` is set for them).

## Names and limits

No limits are stated for local skills (hosted repositories have their own: 200 skills, 200 files per skill, 10 MiB per file, 25 MiB per skill, text only).

## Supporting files

Scripts and references may sit beside `SKILL.md`. The local search goes five levels below each root.

## When a new skill is noticed

The scan time is not documented. The `reload_skills` tool rescans live; `amp skills list` in a shell does not reload a running session.

## Scopes and accounts

User and project are supported. The user value is Amp's own config folder, which ranks below the folder `amp skill add --global` writes to (a shared agents folder under the config home that has top precedence), so a same-named skill there masks lophn's copy. Amp has no project folder of its own: it reads only the shared `.agents` and Claude Code project folders (also in parents) and the `amp.skills.path` setting, so the project value is the shared folder. No home variable is documented (`--settings-file` moves only the settings file), so there is no account folder.

## Other folders it reads

Amp also reads Claude Code's user folder and the shared `.agents` user folder, plus both `.agents` and `.claude` in projects. `amp.skills.disableClaudeCodeSkills` and `amp.skills.disableGlobalAgentsSkills` switch parts off. Local skills mask hosted ones of the same name.
