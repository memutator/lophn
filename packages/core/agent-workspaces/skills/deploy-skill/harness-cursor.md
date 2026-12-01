# Cursor

Checked 2026-12-01 from forum posts and a search summary of the docs. The Cursor docs URLs redirected to another product's docs that day, so the CLI facts are weak. Cursor is not installed here. Re-check before relying on it.

## Format

`SKILL.md` with YAML frontmatter. `name` and `description` are required. Optional: `paths` (a glob list; legacy `globs`), `disable-model-invocation`, `icon`, `color`, `metadata`. Rules (`.cursor/rules`, `AGENTS.md`) are the older mechanism; `/migrate-to-skills` converts them. lophn writes skills only.

## Names and limits

`name`: lowercase letters, digits and hyphens, and it must equal the folder name. No length limits are stated.

## Supporting files

`scripts/`, `references/` and `assets/`.

## When a new skill is noticed

Skills are found at startup. The CLI has no file watcher, so restart it after adding one. Skills with `paths` appear only once a matching file is touched.

## Scopes and accounts

User and project are supported; nested folders in a repo scope to that folder (IDE). `CURSOR_CONFIG_DIR` is documented for the CLI's config file only. Whether skills follow it is unconfirmed, so there is no account folder here. Starting the IDE with its own `--user-data-dir` loses the global skills (forum report).

## Other folders it reads

The IDE also reads the shared `.agents`, Claude Code and Codex folders, user and project. The CLI loader reliably reads its own folder; for the shared user folder it loads the skill into the agent context but not the slash menu (a fix was promised in March 2026 and still reported in May). So deploy to Cursor's own folder, which is what lophn does. Duplicates across roots can appear.
