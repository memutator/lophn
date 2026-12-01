# Prime Agent

Checked 2026-12-01 from the Rust source (github.com/PrimeIntellect-ai/prime-agent): there is no skills documentation page. Prime Agent is not installed here.

## Format

A folder with `SKILL.md` is a skill root, and direct `.md` files in a skills root count as skills too. `.gitignore`, `.ignore` and `.fdignore` are honored. It is a pi derivative.

## Names and limits

Agent Skills rules: `name` lowercase letters, digits and hyphens, at most 64, equal to the parent folder, no leading, trailing or doubled hyphen (a missing name falls back to the folder name). `description` is required, at most 1024. On a clash the first wins with a diagnostic.

## Supporting files

Allowed.

## When a new skill is noticed

Unconfirmed; the source reads skills at session start.

## Scopes and accounts

User and project are supported. The user folder follows `PRIME_AGENT_CODING_AGENT_DIR`, which also holds sessions. The project folder does not move. Behaviour on Windows or macOS was not checked.

## Other folders it reads

Prime Agent also reads the shared `.agents` user folder and the `.agents` folders of every ancestor of the working directory.

## Cautions

A skill folder that holds `src/<import_name>/__init__.py` is a Python skill package. The README says Python skills in the user configuration are imported into the Python kernel, so a user copy with Python code is code that runs. Deploy only Markdown-only skills here and never one that carries a Python package.
