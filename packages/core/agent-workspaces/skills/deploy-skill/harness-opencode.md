# OpenCode

Checked 2026-12-01 against the docs and OpenCode 2.1.4 (`debug paths`, `debug config`).

## Format

A folder with `SKILL.md`, loaded on demand through the `skill` tool. Frontmatter is optional at run time, but `description` is needed for the skill to be advertised. `name` is only a display label: the skill ID comes from the path. `metadata.opencode/autoinvoke: false` or `disable-model-invocation: true` hides a skill from the model list. `license` and `compatibility` are accepted and not interpreted.

## Names and limits

Portable ID pattern: lowercase letters and digits with single hyphens, 1 to 64 characters, equal to the folder name (version 2 enforces none of it; IDs are case-sensitive). No description limit. Permissions are checked as action `skill` with the ID as resource: allow, ask or deny.

## Supporting files

Allowed. Scanning stops six levels below each root and ignores hidden paths and `node_modules`.

## When a new skill is noticed

Version 2 rebuilds the skill list at each model step, so a new skill appears without a restart. Version 1 behaviour is unconfirmed.

## Scopes and accounts

User and project are supported (project: also in parent folders, up to the filesystem root). No account folder: the user folder sits under the XDG config home, and `XDG_CONFIG_HOME` moves the whole config tree of every tool, not only OpenCode's. `OPENCODE_CONFIG_DIR` is listed as an extra config source; whether it scans `skills/` is unconfirmed, and the installed CLI has no command that lists skills.

## Other folders it reads

OpenCode also reads Claude Code's and the shared `.agents` folders, user and project. A skill deployed there reaches OpenCode too and can show twice next to its own folder. `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS` turns the Claude Code read off. A system folder and the `skills` array in `opencode.json` (paths or URL catalogs) are other sources.
