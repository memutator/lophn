# Claude Code

Checked 2026-12-01 against the docs and Claude Code 2.1.332.

## Format

A folder with `SKILL.md` and frontmatter. Beyond the Agent Skills fields it reads `when_to_use`, `argument-hint`, `arguments`, `disable-model-invocation`, `user-invocable`, `allowed-tools`, `disallowed-tools`, `model`, `effort`, `context`, `agent`, `background`, `hooks`, `paths`, `shell`. Unknown fields are ignored. If the YAML does not parse, the skill still loads with no fields set.

## Names and limits

`name` defaults to the folder name. The doc states no length limit, so keep the portable ones. It refuses control, zero-width, bidi and private-use characters, double blanks, and `<` and `>`. `description` plus `when_to_use` is cut at 1,536 characters in the listing. After compaction each invoked skill keeps its first 5,000 tokens (25,000 in total), so put the point first.

## Supporting files

Allowed. `${CLAUDE_SKILL_DIR}` in the body points at the skill folder.

## When a new skill is noticed

Live: a watcher on the user and project skill folders applies adds, edits and removals inside the session. A skills folder created mid-session may need `/reload-skills`. The watcher is off in `--bare` mode.

## Scopes and accounts

User and project are supported. A project copy is found from the start directory up through every parent to the repo root, and nested folders load when a file under them is touched. The user folder follows `CLAUDE_CONFIG_DIR`, so each account has its own. Enterprise, plugin and claude.ai synced skills are other layers that lophn does not write.

## Other folders it reads

Claude Code does not read the shared `.agents` folders. The opposite is common: OpenCode, Cursor, Grok, Amp, Devin, Muse and Kilo read Claude Code's user folder, and Copilot, Cline, Omp and others read its project folder. A copy placed here also shows up in those, and may appear twice when a skill is also deployed to their own folder.
