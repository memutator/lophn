# Muse

Checked 2026-12-01 against dev.meta.ai docs (Meta's Muse Code CLI, beta since August 2026) and two third-party write-ups. Muse is not installed here.

## Format

Skills are supported, but the docs give no frontmatter fields, name rules or size limits (unconfirmed). Keep to the portable layout. `muse skills` has `list`, `inspect`, `enable`, `disable`, `import --from claude|codex` and `validate`: run `validate` after a deploy. The id of a skill is its folder name. This is Meta's CLI, installed as a `muse` launcher plus `muse-bin-<version>`; do not confuse it with the PyPI `code-muse`.

## Names and limits

Not documented. Keep the portable limits.

## Supporting files

Not documented.

## When a new skill is noticed

Not documented. A background skill-recall observer can bring up project skills mid-session. Skills, rules and hooks load only after workspace trust (`--trust-workspace`, remembered in its trust file), so a project copy is unused until the person trusts the folder. The sandbox keeps `.agents`, `.git` and `.muse` read-only to the agent.

## Scopes and accounts

User and project are supported. The user folder is under the XDG config home. The docs document `XDG_CONFIG_HOME` for the skills path, but where settings and `auth.json` go is unclear and moving it moves every tool's config, so there is no account folder. Muse has no project folder of its own in the docs: its project skills are in the shared `.agents` folder, so the project value is the shared one.

## Other folders it reads

Muse also reads, by default, the shared user folder, Claude Code's user folder and Codex's user folder (a user preference and a rollout gate can switch the two foreign ones off), and in a repo the `.codex` and `.claude` project folders. A copy for those tools reaches Muse and can show twice.
