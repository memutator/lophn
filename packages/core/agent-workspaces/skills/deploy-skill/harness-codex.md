# Codex

Checked 2026-12-01 against the docs and codex-cli 0.172.0.

## Format

Agent Skills: `name` and `description` are required. An optional `agents/openai.yaml` holds UI metadata (`interface`), `policy.allow_implicit_invocation` (default true) and `dependencies.tools`.

## Names and limits

The docs give no name or description limit, so keep the portable ones. The skills list in the first prompt uses at most 2% of the context window (8,000 characters when unknown); over budget Codex shortens descriptions first, then leaves skills out with a warning, so keep descriptions short.

## Supporting files

`scripts/`, `references/` and `assets/` are supported.

## When a new skill is noticed

Changes are detected automatically. Restart if a skill does not appear. `config.toml` changes need a restart.

## Scopes and accounts

User and project are supported (project: from the working directory up to the repo root). Codex has no non-deprecated folder of its own: the official user and repo folders are the shared `.agents` ones, so that is what lophn uses. They live under the real home, not under `CODEX_HOME`, so a Codex account does not get its own skills: there is no account folder. The deprecated `CODEX_HOME` skills folder is still scanned in 0.172 and the bundled skill-creator still writes there, but lophn does not.

## Other folders it reads

The shared folders are also read by pi, Oh My Pi, OpenCode, Cursor, Copilot, Kimi, Kiro (CLI 3.7.1+), Grok, Droid, Amp, Devin, Qwen Code, Muse, Command Code, Prime Agent, MiMo Code, Cline, Kilo, and Letta and Antigravity (project only). A copy deployed for Codex reaches all of them, so choosing Codex alone is not possible. Codex does not dedupe against its deprecated folder: a skill in both shows twice.

## Cautions

A community thread reports Codex Desktop on macOS not finding the shared user folder after an upgrade. There was no official answer on 2026-12-01.
