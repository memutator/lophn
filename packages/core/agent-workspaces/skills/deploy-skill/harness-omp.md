# Oh My Pi

Checked 2026-12-01 against the installed omp 18.8.7 source. No web docs were read, so this is true of that version only.

## Format

Agent Skills folder. `name` falls back to the folder name, and a name containing `/` or `\` is skipped. `description` is optional in most providers. `enabled: false` hides a skill; `disable-model-invocation` and `hide` make it non-advertised; `alwaysApply` is also read.

## Names and limits

No name or description limits were found in the discovery code (unconfirmed). Keep the portable ones.

## Supporting files

Allowed.

## When a new skill is noticed

Scanned at session start. `/reload-plugins` and `/skills install` refresh. No file watcher was found.

## Scopes and accounts

User and project are supported (project: from the working directory up to the repo root). The user folder follows `PI_CODING_AGENT_DIR` (the agent dir). `PI_CONFIG_DIR` (the config folder name under home) and `OMP_PROFILE` also relocate it. pi reads the same `PI_CODING_AGENT_DIR` name, so one value would move both. A managed folder for auto-learned skills exists and has the lowest priority.

## Other folders it reads

Oh My Pi reads the shared `.agents` and `.agent` folders by default, user and project. User folders of other tools (Claude Code, Codex, Cursor, Gemini, OpenCode, Windsurf, GitHub) are opt-in, with the Claude Code one turned on automatically when `CLAUDE_CONFIG_DIR` is set; their project folders always load. A project copy for Claude Code or Cursor therefore shows up here, a user copy does not.
