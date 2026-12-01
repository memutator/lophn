# GitHub Copilot CLI

Checked 2026-12-01 against the GitHub docs. The `copilot` file on this machine is only an install shim, so nothing was run.

## Format

Agent Skills, shared with VS Code, JetBrains and the cloud agent. `name` is required (lowercase, hyphens for spaces) and should equal the folder name. `description` is required. `license` and `allowed-tools` are optional. The file must be named `SKILL.md`.

## Names and limits

No length limits are documented. Keep the portable ones.

## Supporting files

All files in the skill folder are available to the skill.

## When a new skill is noticed

A new skill needs a new session or `/skills reload`. Whether edits to an existing skill are picked up is unconfirmed. `copilot skill list|add|remove` and `/skills get` exist.

## Scopes and accounts

User and project are supported. A project skill with the same name beats the personal one. The user folder follows `COPILOT_HOME`, which replaces the whole Copilot config folder (existing settings do not migrate). Cloud sessions use personal skills only from a dotfiles repo, which lophn cannot write.

## Other folders it reads

Copilot also reads the shared `.agents` folders (user and project) and, in a project, Claude Code's folder. A copy deployed there reaches Copilot as well, and a same-name skill in two roots can show twice.
