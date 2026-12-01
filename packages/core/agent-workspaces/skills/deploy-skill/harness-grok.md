# Grok

Checked 2026-12-01 against the docs shipped with Grok 1.0.70 (installed).

## Format

Agent Skills plus legacy `commands/*.md` slash commands. `name` defaults to the folder name; spaces and underscores are normalized. `description` defaults to the first body paragraph. Optional: `when-to-use`, `allowed-tools`, `argument-hint`, `user-invocable`, `disable-model-invocation`, `model`, `effort`, `license`, `compatibility`, `metadata`. `grok inspect [--json]` lists the skills it found.

## Names and limits

`name`: lowercase letters, digits and hyphens, 2 to 64 characters. The body is inlined up to 25,000 tokens.

## Supporting files

`scripts/` and `references/`.

## When a new skill is noticed

Live: skills reload within seconds of a file change and the slash menu updates.

## Scopes and accounts

User and project are supported (project: from the working directory up to the repo root; nearer wins). Project skills are skipped in folders the person has not trusted. The user folder follows `GROK_HOME`, so each account can have its own. Bundled skills live elsewhere and are never written into the user folder. Gitignore is not applied.

## Other folders it reads

Grok also reads the shared `.agents`, Claude Code and Cursor folders, user and project. Same-named skills are deduped by priority, so duplicates do not show. `GROK_CLAUDE_SKILLS_ENABLED=false` and `GROK_CURSOR_SKILLS_ENABLED=false` turn the compatibility reads off.
