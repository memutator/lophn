# Antigravity

Checked 2026-12-01 against the docs and agy 1.5.20 (binary strings).

## Format

Agent Skills. Workflows are legacy and migrate into skills. A `skills.json` manifest can point at shared skill sources. `description` is required; `name` is optional (lowercase, hyphens) and the folder name is used when it is missing.

## Names and limits

Length limits and duplicate-name handling are not stated. Keep the portable ones.

## Supporting files

Allowed (standard skill layout; unconfirmed).

## When a new skill is noticed

The agent sees the name and description list on every turn. In the CLI a skill added mid-session needs `/skills reload` or a new conversation. The app and IDE behaviour is not stated.

## Scopes and accounts

User is supported through one global folder shared by the app, CLI and IDE (the CLI also reads a few older folders under the same home, and the IDE one legacy folder). Project has no folder of its own: the only project folder is the shared `.agents` one, found from the workspace up to the repo root, with the legacy singular `.agent` still read. So the project value in the registry is the shared folder. No environment variable that relocates the config folder is documented or present in the binary, so there is no account folder.

## Other folders it reads

A project copy lands in the shared `.agents` folder that Codex, pi, Oh My Pi, OpenCode and others read too.
