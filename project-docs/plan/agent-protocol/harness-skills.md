# Harness skills research (25 lophn harnesses)

Date researched: 2026-12-01. Sources: official docs and GitHub repos fetched that day, plus read-only local files, `--help`, and installed docs/binary strings where the CLI is installed (claude 2.1.332, codex 0.172.0, opencode 2.1.4, hermes 0.21.6, omp 18.8.7, kiro-cli 2.35.1, agy 1.5.20, grok 1.0.70, devin 3000.11.205, cline 3.0.74). Not installed: pi, cursor-agent, copilot (shim only), kimi, droid, amp, qwen, qoder, muse, codebuddy, command-code, prime-agent, mimo, letta, kilo. Anything marked UNCONFIRMED could not be verified.

## Cross-cutting findings

- All 25 harnesses support SKILL.md (Agent Skills style) skills in some form: 25 of 25 at both user-global and project layers. None is rules-only. (Format details for muse, mimocode, prime-agent, letta are thinner; see sections.)
- `~/.agents/skills` (global) and `<project>/.agents/skills` (project) are the common denominator. Read by: codex, opencode, pi, omp, hermes (project only, trust-gated), cursor, copilot, kimi, kiro (CLI 3.7.1+ per docs), antigravity (project only; global is `~/.gemini/config/skills`), grok, droid, amp, devin, qwen, muse, command-code, prime-agent, mimocode, cline, letta (project), kilo. NOT read by: claude, qoder, codebuddy (not documented).
- `~/.claude/skills` is read in addition to native dirs by: opencode, cursor, grok, amp, devin, muse, kilo (and omp/project-only, cline project `.claude/skills`, copilot project). Writing the same skill to several roots can duplicate or shadow it in these harnesses (devin prefixes duplicates by source; codex does not dedupe).
- Account/home env var that moves the native skill dir: CLAUDE_CONFIG_DIR, CODEX_HOME, HERMES_HOME, PI_CODING_AGENT_DIR (pi, omp), XDG_CONFIG_HOME (opencode, muse, kilo), COPILOT_HOME, KIMI_CODE_HOME, KIRO_HOME, GROK_HOME, QWEN_HOME, QODER_CONFIG_DIR, PRIME_AGENT_CODING_AGENT_DIR, MIMOCODE_HOME, CLINE_DIR, LETTA_CONFIG_DIR, KILO_CONFIG_DIR. None documented: antigravity, droid, amp, devin, codebuddy, command-code. Shared `~/.agents/skills` never moves with these (it is under real $HOME).
- Skills ship with the safest-common name rule: lowercase letters, digits, single hyphens, <=64 chars, folder name == `name`, `description` <=1024 chars, SKILL.md <500 lines, supporting files in `scripts/`, `references/`, `assets/`.
- Live discovery documented for: claude (watcher), grok (watcher), qwen (watcher), kimi (catalog reload), command-code ("no restart"), opencode V2 (per model step). Restart/new session or reload command for the rest; many UNCONFIRMED.

## Summary table

harness id | supports skills? | global path | project path | account env | discovery | confidence
---|---|---|---|---|---|---
claude | YES (Agent Skills plus extra fields) | `~/.claude/skills/<name>/SKILL.md` | `<proj>/.claude/skills/<name>/SKILL.md` (also every ancestor up to repo root, nested subdirs lazily, `--add-dir`) | `CLAUDE_CONFIG_DIR` (skills follow, doc-confirmed) | LIVE: watcher on `~/.claude/skills`, project `.claude/skills` and add-dir skills. `/reload-skills` if missing. The watcher is off in `--bare` mode. | high
codex | YES | `~/.agents/skills/<name>/SKILL.md` (official). `$CODEX_HOME/skills` (default `~/.codex/skills`) is a deprecated root, still scanned in 0.172. | `<proj>/.agents/skills/<name>/SKILL.md`, scanned from cwd up to repo root | `CODEX_HOME` moves `~/.codex` incl. `$CODEX_HOME/skills`, but NOT `~/.agents/skills` | Auto-detected per docs. Restart if it does not appear. | high for paths, medium for the deprecated root
opencode | YES | `~/.config/opencode/skills/<name>/SKILL.md`. Also reads `~/.claude/skills` and `~/.agents/skills`. | `<proj>/.opencode/skills/`, plus ancestors. Also `.claude/skills` and `.agents/skills`. | `XDG_CONFIG_HOME` (tested, moves the config dir). `OPENCODE_CONFIG_DIR` adds an extra config dir. | Skill list rebuilt at each model step (V2 doc). V1 UNCONFIRMED. | medium-high
pi | YES (Agent Skills spec) | `~/.pi/agent/skills/<name>/SKILL.md` and `~/.agents/skills/` | `<proj>/.pi/skills/`, and `<proj>/.agents/skills/` from cwd up to repo root | `PI_CODING_AGENT_DIR` (doc-confirmed). Skills follow `<agent-dir>/skills`. `~/.agents` does not move. | Scanned at startup. `/reload` in session. Project dirs load only after project trust. | high (docs), pi CLI not installed locally
omp | YES | `~/.omp/agent/skills/<name>/SKILL.md` (native) and `~/.agents/skills/` (+`~/.agent/skills`), both on by default | `<proj>/.omp/skills/` and `<proj>/.agents/skills/` (+`.agent/skills`), walking up to repo root | `PI_CODING_AGENT_DIR`, `PI_CONFIG_DIR` (name under home, default `.omp`), `OMP_PROFILE`. Native skills follow, `~/.agents` does not. | At session start. Refreshed by `/reload-plugins` and `/skills install`. No file watcher found. | medium-high (read from installed 18.8.7 source, no web docs)
hermes | YES (agentskills.io compatible) | `~/.hermes/skills/<name>/SKILL.md` (category subfolders also work) | `<proj>/.hermes/skills/` and `<proj>/.agents/skills/`, only after `hermes skills trust` | `HERMES_HOME` (also profiles, `HERMES_DATA_DIR_SUFFIX`). Skills follow. | A mid-session add is announced in the next message. The system prompt updates at the next compaction. Project skills are checked at launch. | medium-high
cursor | yes (SKILL.md) | `~/.cursor/skills/<n>/SKILL.md`; also `~/.agents/skills`, `~/.claude/skills`, `~/.codex/skills` (the CLI loader does not reliably read `~/.agents/skills`) | `<proj>/.cursor/skills/<n>/SKILL.md`; also `.agents/skills`, `.claude/skills`, `.codex/skills` | `CURSOR_CONFIG_DIR` (CLI config; whether skills follow it is UNCONFIRMED) | CLI has no file watcher, so restart after adding; IDE scans at startup | medium-low
copilot | yes | `~/.copilot/skills/<n>/SKILL.md`, `~/.agents/skills/` | `<proj>/.github/skills/`, `.claude/skills/`, `.agents/skills/` | `COPILOT_HOME` (relocates `~/.copilot`, so `skills/` follows) | new skill: `/skills reload` or new session; edits UNCONFIRMED | high
kimi | yes (also flat `<n>.md`) | `$KIMI_CODE_HOME/skills/` (default `~/.kimi-code/skills/`), `~/.agents/skills/` | `<root>/.kimi-code/skills/`, `<root>/.agents/skills/` (root = nearest `.git`) | `KIMI_CODE_HOME` (Kimi dir follows; `~/.agents/skills` stays under real home) | live reload of the catalog; new session before first use | high (docs only, not installed)
kiro | yes | `~/.kiro/skills/<n>/SKILL.md`; CLI 3.7.1+ also `~/.agents/skills/` | `<proj>/.kiro/skills/`; CLI 3.7.1+ also `.agents/skills/` | `KIRO_HOME` (skills follow; Kiro CLI 2.3.0+) | name+description at startup, body on match; live-reload behavior UNCONFIRMED | high (docs), version mismatch noted
antigravity | yes | `~/.gemini/config/skills/<n>/SKILL.md` (CLI also `~/.gemini/antigravity-cli/skills/`, `~/.gemini/skills/`, `~/.gemini/config/plugins/<p>/skills/`; IDE legacy `~/.gemini/antigravity/skills/`) | `<ws>/.agents/skills/<n>/SKILL.md` (walks parents to repo root); `.agent/skills` legacy | none documented (UNCONFIRMED) | list shown every turn; CLI: `/skills reload` or new conversation | medium-high
grok | yes | `$GROK_HOME/skills/` (default `~/.grok/skills/`), `~/.agents/skills/`, `~/.claude/skills/`, `~/.cursor/skills/` | `<proj>/.grok/skills/`, `.agents/skills/`, `.claude/skills/`, `.cursor/skills/` | `GROK_HOME` (`~/.grok` follows; `~/.agents`, `~/.claude`, `~/.cursor` do not) | live: reloads within seconds of file change | high (local docs, grok 1.0.70)
droid | yes (SKILL.md, name+description) | `~/.factory/skills/<n>/SKILL.md`; also reads `~/.agents/skills/` and `~/.agent/skills/` | `<repo>/.factory/skills/<n>/SKILL.md`; also `<repo>/.agents/skills/` and `<repo>/.agent/skills/` | none documented (`FACTORY_DIR` appears only in a third-party tool: UNCONFIRMED) | new session; `/skills` lists | high (paths), low (env)
amp | yes | `~/.config/agents/skills/` (top precedence), `~/.agents/skills/`, `~/.config/amp/skills/`, `~/.claude/skills/` | `.agents/skills/` and `.claude/skills/` (also in parent dirs), plus dirs in `amp.skills.path` | none documented; `--settings-file` moves only the user settings file | scan at start (timing UNCONFIRMED); the `reload_skills` tool rescans live | high (paths), low (discovery, env)
devin | yes (SKILL.md) | `~/.config/devin/skills/<n>/SKILL.md`; also `~/.agents/skills/`, `~/.kiro/skills/`, `~/.codeium/<channel>/skills/`, `~/.claude/skills/` | `.devin/skills/`, `.agents/skills/`, `.windsurf/skills/`, `.kiro/skills/`; also reads `.claude/skills/`, `.github/skills/`, `.codex/skills/` | none documented; `--config <PATH>` moves only the config file; XDG is UNCONFIRMED | UNCONFIRMED | medium
qwen | yes | `~/.qwen/skills/<n>/SKILL.md` and `~/.agents/skills/` (plus `skills.directories`) | `.qwen/skills/` and `.agents/skills/` | `QWEN_HOME` (default `~/.qwen`); skills under it follow, `~/.agents` does not | live watcher, short delay; restart in bare mode | high
qoder | yes | `~/.qoder/skills/<n>/SKILL.md` | `.qoder/skills/<n>/SKILL.md` | `QODER_CONFIG_DIR`, or the `--config-dir` flag (default `~/.qoder`) | at startup; `/skills reload` live | high (paths), medium (skills follow the relocated dir)
muse | yes (Meta Muse Code); format and frontmatter undocumented | `$XDG_CONFIG_HOME/muse/skills`, `~/.agents/skills`, `~/.claude/skills`, `$CODEX_HOME/skills` (fallback `~/.codex/skills`) | `<repo>/.agents/skills/<id>/SKILL.md`; also `.codex/skills`, `.claude/skills` | `XDG_CONFIG_HOME` (documented for the skills path; settings and auth.json are unclear); `CODEX_HOME` for the foreign root | UNCONFIRMED; project skills only after workspace trust; `muse skills import` exists | medium
codebuddy | yes | `~/.codebuddy/skills/<n>/SKILL.md` | `.codebuddy/skills/<n>/SKILL.md` | none documented (`CODEBUDDY_CONFIG_DIR` not found: UNCONFIRMED) | UNCONFIRMED; appears to scan at startup | medium
command-code | yes (SKILL.md, name+description, on demand) | `~/.commandcode/skills/<name>/SKILL.md`; also `~/.agents/skills/` | `<project>/.commandcode/skills/<name>/SKILL.md`; also `<project>/.agents/skills/` (walks up 10 parents) | none documented (home override not mentioned) | startup scan of name/description/path; "edits immediate, no restart"; new folders mid-session not stated | high for paths and rules, medium for env and new-folder timing
prime-agent | yes (SKILL.md, plus optional Python skill packages) | `~/.prime/agent/skills/<name>/SKILL.md`; also `~/.agents/skills/` | `<project>/.prime/agent/skills/<name>/SKILL.md`; also `.agents/skills/` in ancestor dirs | `PRIME_AGENT_CODING_AGENT_DIR` (moves `~/.prime/agent`, so user skills follow; project skills do not) | UNCONFIRMED (read at session start in the source; no docs) | medium (from Rust source, no docs page)
mimocode | yes (SKILL.md, name+description) | `~/.config/mimocode/skills/**/SKILL.md`; also `~/.agents/skills/` | `<project>/.mimocode/skills/**/SKILL.md`; also `.agents/skills/` | `MIMOCODE_HOME` (absolute; moves config, data, state and cache); `MIMOCODE_CONFIG_DIR` | UNCONFIRMED (docs silent on reload) | medium
cline | yes (SKILL.md, name+description) | `~/.cline/skills/<name>/SKILL.md`; also `~/.agents/skills` | `<project>/.cline/skills/` (recommended); also `.clinerules/skills/`, `.claude/skills/`, `.agents/skills/` | `CLINE_DIR` (default `~/.cline`; skills follow), also `--config <dir>`; `CLINE_DATA_DIR` moves only data | skills in those dirs are found automatically; name/description load at startup; mid-session pickup UNCONFIRMED | high (docs plus local binary strings)
letta | yes (SKILL.md, name+description) | `~/.letta/skills/<id>/SKILL.md`; agent-scoped skills under `~/.letta/agents/<agentId>/memory/skills/` | `<project>/.agents/skills/`; `.skills/` is the source default and the docs treat it as legacy | `LETTA_CONFIG_DIR` (absolute); legacy `LETTA_HOME`; skills follow | UNCONFIRMED (re-scanned on each `discoverSkills` call; the UI trigger was not found) | medium-high
kilo | yes (SKILL.md, name+description) | `~/.kilo/skills/<name>/SKILL.md` (docs); also `~/.config/kilo/skills/`, `~/.agents/skills/`, `~/.claude/skills/` (Claude Code compatibility, on by default in source, shown opt-in in docs) | `<project>/.kilo/skills/`; also `.kilocode/skills/`, `.agents/skills/`, `.claude/skills/` | `KILO_CONFIG_DIR` (skills dir under it is scanned); `XDG_CONFIG_HOME` moves `~/.config/kilo`; `~/.kilo` is not moved by any of them | scanned at session start (`kilo run` or new session); `/reload` picks up changes live | medium-high

## Group A: claude, codex, opencode, pi, omp, hermes
### claude (Claude Code 2.1.332 installed)
- Format: Agent Skills folder with SKILL.md and frontmatter. Beyond the spec it adds `when_to_use`, `argument-hint`, `arguments`, `disable-model-invocation`, `user-invocable`, `allowed-tools`, `disallowed-tools`, `model`, `effort`, `context`, `agent`, `background`, `hooks`, `paths`, `shell`. It accepts `metadata`, `license` and `compatibility`. Unknown fields are ignored. If the YAML fails to parse, the skill still loads with no fields set.
- Layers:
  - Enterprise: `<managed settings dir>/.claude/skills/` (Linux: `/etc/claude-code/.claude/skills/`).
  - Personal: `~/.claude/skills/`.
  - Project: `.claude/skills/`, searched in the start directory and every parent up to the repo root. Nested `<subdir>/.claude/skills` load when a file under it is touched.
  - `--add-dir` directories: `.claude/skills` inside them.
  - Plugin: `<plugin>/skills/`, namespaced as `/plugin:skill`.
  - claude.ai synced: `~/.claude/skills/synced/`. The folder name `synced` is reserved. `.trash/` is also used there.
  - Precedence: enterprise over personal over project.
  - Symlinked skill dirs are allowed. Legacy `.claude/commands/*.md` still works.
- Account: `CLAUDE_CONFIG_DIR` relocates every `~/.claude` path, including skills, and `.claude.json`. The `claude-directory` doc says so explicitly, and the binary contains the string.
- Constraints:
  - `name` defaults to the folder name. No max length is stated in the Claude doc, so use the Agent Skills limits (lowercase, digits, hyphens, at most 64 characters) to stay portable. It refuses control, zero-width, bidi, private-use and double or leading/trailing blank characters, plus `<` and `>`.
  - `description` plus `when_to_use` is truncated at 1,536 characters in the listing.
  - SKILL.md should stay under 500 lines.
  - After compaction each invoked skill keeps its first 5,000 tokens, within a 25,000-token total.
  - Supporting files and scripts are allowed. `${CLAUDE_SKILL_DIR}` points at the skill folder.
  - On claude.ai uploads and the Skills API, only `name`, `description`, `license`, `compatibility`, `metadata` and `allowed-tools` are accepted, and other keys are a hard error.
- Discovery: live. The watcher covers the three skill dirs and applies adds, edits and removals within the session. A new skills dir created mid-session may need `/reload-skills`. Nested skills load on first file touch.
- Does not read `~/.agents/skills`.
- Sources, fetched 2026-12-01: code.claude.com/docs/en/skills, code.claude.com/docs/en/claude-directory.

### codex (codex-cli 0.172.0 installed)
- Format: Agent Skills. Required frontmatter is `name` and `description`. Optional `agents/openai.yaml` holds UI metadata (`interface`), `policy.allow_implicit_invocation` (default true) and `dependencies.tools`. Optional dirs: `scripts/`, `references/`, `assets/`.
- Layers:
  - Repo: `.agents/skills` in cwd, each parent and the repo root.
  - User: `$HOME/.agents/skills`.
  - Admin: `/etc/codex/skills`.
  - System: bundled, in `$CODEX_HOME/skills/.system`.
  - Deprecated: `$CODEX_HOME/skills`. The 0.172 binary still has the roots `codex-home-skills`, `user-agent-skills`, `system-skills` and `.agents/skills`. Locally `~/.codex/skills/session-study` is a user skill and `.system` holds the bundled ones. The bundled skill-creator tells the model to create skills in `$CODEX_HOME/skills`.
  - Skills with the same name are not merged; both show.
- Account: `CODEX_HOME` (default `~/.codex`) moves `config.toml`, hooks, auth and `skills/`. The user-level `~/.agents/skills` is under `$HOME` and does NOT move. `-p/--profile` layers `$CODEX_HOME/<name>.config.toml`, which is config only. Per-skill enable/disable lives in `config.toml`. `[skills]` has `max_context_tokens` (up to 10,000) and `bundled` keys.
- Constraints: the docs give no name or description length limits. The initial skills list uses at most 2% of the context window (8,000 characters if unknown). When over budget Codex shortens descriptions first, then omits skills, with a warning. Use the Agent Skills limits (64 and 1024) to be safe. The binary shows a 64 MiB snapshot cap, which is an internal limit and not documented.
- Discovery: changes are detected automatically. Restart if it does not appear. `config.toml` changes need a restart.
- Caveat: a community thread reports `~/.agents/skills` not being discovered by Codex Desktop on macOS after an upgrade. No official response found. Codex does not dedupe `~/.codex/skills` against `~/.agents`, so putting the same skill in both will show duplicates.
- Sources: developers.openai.com/codex/skills (redirects to learn.chatgpt.com/docs/build-skills, fetched 2026-12-01), upstream commit "Read personal skills from .agents/skills (#10437)", local 0.172.0 binary strings.

### opencode (v2.1.4 installed)
- Format: Agent Skills folder with SKILL.md loaded on demand through the `skill` tool. Frontmatter is optional at runtime.
  - `description` is needed for the skill to be advertised.
  - `name` is only a display label. The skill ID comes from the path.
  - Control fields: `metadata.opencode/autoinvoke: false` or `disable-model-invocation: true` hides the skill from the model list. `license` and `compatibility` are accepted but not interpreted.
- Layers:
  - Project: `.opencode/skills` plus matching dirs in parents up to the filesystem root.
  - Global: `~/.config/opencode/skills`.
  - Claude-compatible: `.claude/skills` and `~/.claude/skills`. `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS` turns this off.
  - Agents-compatible: `.agents/skills` and `~/.agents/skills`.
  - System: `/etc/opencode/skills` (the docs say the system dir loads `agents/`, `commands/`, `skills/`, `plugins/`).
  - Extra: the `skills` array in opencode.json (relative, `~/`, or `http(s)://` catalogs with an `index.json` `version`).
  - Scanning stops six levels below each root. Hidden paths and `node_modules` are ignored.
  - Because opencode reads `~/.claude/skills` and `~/.agents/skills`, a skill placed there reaches opencode as well. That can produce a duplicate with `.config/opencode/skills`.
- Account: global config dir = `$XDG_CONFIG_HOME/opencode`. Tested with `opencode debug paths`: `XDG_CONFIG_HOME=/tmp/x` moved config to `/tmp/x/opencode`. `OPENCODE_CONFIG_DIR` is listed by `opencode debug config` as an extra "directory" source. Whether it scans `skills/` in that dir is UNCONFIRMED. Also `OPENCODE_CONFIG`, `OPENCODE_CONFIG_CONTENT`, `OPENCODE_DISABLE_PROJECT_CONFIG`. Data and state follow XDG data and state separately.
- Constraints:
  - Portable ID pattern is `^[a-z0-9]+(-[a-z0-9]+)*$`, 1-64 characters, matching the directory name. V2 enforces none of it. Case-sensitive IDs.
  - No description limit.
  - Permissions: action `skill` with the ID as resource, last matching rule wins, values allow/ask/deny.
- Discovery (V2 doc): at each model step it lists permitted skills that have a description, so a new skill appears without a restart. The full body loads when the model calls `skill`. V1 behaviour is UNCONFIRMED.
- Sources, fetched 2026-12-01: opencode.ai/docs/skills, opencode.ai/docs/config, local 2.1.4 binary (`opencode debug paths` / `debug config`).

### pi (pi.dev, package `@earendil-works/pi-coding-agent`)
- Format: Agent Skills spec. Fields: `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools` (experimental), `disable-model-invocation`. `/skill:name` force-loads a skill. A SKILL.md without a description, or malformed, is skipped. Standalone `.md` skills are accepted, but the folder form is preferred.
- Layers:
  - Global: `<agent-dir>/skills/` (default `~/.pi/agent/skills/`) and `~/.agents/skills/`.
  - Project: `.pi/skills/` in the working directory, and `.agents/skills/` searched from cwd up through ancestors to the repo root.
  - Extra: the `skills` array in settings.json (user entries relative to the agent dir, project entries relative to `.pi`, supports `~`, `!pattern`, `+path`, `-path`), and Pi Packages.
  - Recursive discovery of any dir that contains SKILL.md.
  - On a name collision the first discovered skill wins and a warning is shown.
- Trust: project config (including `.pi/skills`) "loads after project trust is granted". The docs only say this plainly for `.pi`. Whether `.agents/skills` in the project is also gated is UNCONFIRMED. A newer docs version states the gating and 0.68.0 did not.
- Account: `PI_CODING_AGENT_DIR` (or the SDK `agentDir`) relocates the agent dir. The doc says skills live at `<agent-dir>/skills/`. `~/.agents/skills` does not move. `PI_CODING_AGENT_SESSION_DIR` only moves sessions.
- Constraints: name is lowercase letters, digits and hyphens, no leading, trailing or consecutive hyphen, at most 64 characters. Description at most 1024. Most invalid fields give warnings, not failure. Name does not have to match the folder, but matching is portable. Supporting files are allowed.
- Discovery: startup scan, then `/reload` after edits. No live watcher stated.
- Local: `~/.pi/agent/skills/opentui` and `~/.pi/agent/extensions` exist, but there is no `pi` binary on PATH.
- Sources, fetched 2026-12-01: docs.pi.dev/latest/skills, docs.pi.dev/latest/configuration, docs.pi.dev/latest/settings, unpkg `@earendil-works/pi-coding-agent@1.5.2` docs/skills.md.
- Note: lophn's current `skill_dir` for pi is `.agents/skills`. That is valid and supported, but the native `~/.pi/agent/skills` is also documented on the Configuration page.

### omp (Oh My Pi, omp/18.8.7 installed; findings come from its installed source in `~/.bun/install/global/node_modules/@oh-my-pi/pi-coding-agent`)
- Format: Agent Skills folder `<name>/SKILL.md`. Frontmatter handling:
  - `name` falls back to the folder name. A name containing `/` or `\` is skipped.
  - `description` is optional in most providers.
  - `enabled: false` hides the skill. `disable-model-invocation` and `hide` make it non-advertised. `alwaysApply` is also read.
  - No name or description length limits were found in the discovery code, UNCONFIRMED.
- Layers (the capability registry, with providers):
  - Native: `~/.omp/agent/skills/` and `<proj>/.omp/skills/` walking up from cwd to the repo root.
  - Generic agents provider: `~/.agent/skills`, `~/.agents/skills`, and `.agent/skills` and `.agents/skills` in each ancestor. On by default. The user home is skipped when scanning as project.
  - Managed auto-learn skills: `~/.omp/agent/managed-skills`, lowest priority.
  - Skillshare registry (skills.omp.sh) via `omp skill` and `/skills install`.
  - Foreign provider dirs (`~/.claude`, `~/.codex`, `~/.cursor`, `~/.gemini`, opencode, windsurf, github) have their USER-level dirs OPT-IN via `enabledProviders`, and project-level dirs always load. The `claude` user dir is auto-enabled when `CLAUDE_CONFIG_DIR` is set. So omp does NOT read `~/.claude/skills` by default.
- Account: `PI_CODING_AGENT_DIR` (agent dir, default `~/.omp/agent`), `PI_CONFIG_DIR` (config dir name, default `.omp`), `OMP_PROFILE` (or `PI_PROFILE`) named profiles. Native skills follow the agent dir. `~/.agents/skills` does not.
- CLI flags: `--no-skills`, `--skills=<glob,...>`, `--add-dir`, `--config`.
- Discovery: scanned at session start. `/reload-plugins` and `/skills install` call `refreshSkillState`. No live file watcher found.
- Sources: local source and `omp --help`. No web docs were fetched, so the confidence is limited to this version.

### hermes (Hermes Agent v0.21.6 installed)
- Format: Agent Skills, agentskills.io compatible. Required `name` and `description`. Optional `version`, `platforms`, `metadata.hermes.*` (tags, category, `requires_toolsets`, `requires_tools`, `fallback_for_*`, `config`), `required_environment_variables`. Supporting dirs: `references/`, `templates/`, `scripts/`, `assets/`, `examples/`. The skill_manage tool only writes into `references`, `templates`, `scripts`, `assets`.
- Layers:
  - Primary: `~/.hermes/skills/`. Bundled, hub-installed and agent-created skills all live here. Local layout uses category folders (`research/arxiv/SKILL.md`, with a `DESCRIPTION.md` per category).
  - External: `skills.external_dirs` in `~/.hermes/config.yaml` (supports `~` and `${VAR}`).
  - Project: `<project-root>/.hermes/skills/` and `<project-root>/.agents/skills/`, where the project root is the nearest ancestor with `.git`. They load only after `hermes skills trust`, which is stored in `skills.trusted_project_dirs`. `skills.project_discovery: false` disables them.
  - `skills.create_dir` redirects agent-created skills.
  - Precedence: project, then local, then `create_dir`, then external.
- Account: `HERMES_HOME` overrides the home, and `get_hermes_home() / "skills"` is used (source-confirmed). Profiles each have their own home and skills. `HERMES_DATA_DIR_SUFFIX` changes the default dir name. The `~/.agents/skills` project path stays under the project.
- Constraints (from `tools/skill_manager_tool.py`):
  - name: regex `^[a-z0-9][a-z0-9._-]*$`, at most 64 characters (dots and underscores allowed).
  - description at most 1024. Total SKILL.md content at most 100,000 characters. Each supporting file at most 1 MiB.
  - The lint warns above about 24k characters in the body or more than 60 reference files.
  - Hub installs copy only the supporting files that SKILL.md references.
- Discovery: the system prompt skill index is fixed for prompt caching. A skill added mid-conversation gets a short note in the next message, and the index updates at the next compaction. `/reload skills` refreshes slash commands only. Project skills are checked when Hermes launches inside a git checkout, and scan results are cached in `~/.hermes/cache/project_skill_scans/`.
- Sources, fetched 2026-12-01: hermes-agent.nousresearch.com/docs/user-guide/features/skills, local source in `~/.hermes/hermes-agent`.

## 3. Main uncertainties and notes for the registry
- All six support SKILL.md at both the global and project layers. Right now lophn has `skill_dir` set for claude, codex, pi and opencode, and null for omp and hermes. Both can be filled in:
  - omp: `.omp/agent/skills` native, or `.agents/skills` (already works, shared with codex and pi).
  - hermes: `.hermes/skills`.
- `.agents/skills` is the shared denominator for codex, pi, omp, opencode and hermes (hermes only at project level, with trust). Claude is the only one of the six that cannot read `.agents/skills`. opencode also reads `.claude/skills`, so writing the same skill to both `.claude/skills` and `.agents/skills` would show up twice in opencode. omp does not read `~/.claude/skills` by default.
- Account separation differs by harness:
  - claude (`CLAUDE_CONFIG_DIR`), codex (`CODEX_HOME`), hermes (`HERMES_HOME`), omp and pi (`PI_CODING_AGENT_DIR`) and opencode (`XDG_CONFIG_HOME`) each move their native skill dir.
  - The shared `~/.agents/skills` sits under `$HOME` and follows none of them. A per-account deployment therefore has to write the native dir. For codex that means the deprecated `$CODEX_HOME/skills`, or a per-account `HOME`.
- UNCONFIRMED:
  - whether `OPENCODE_CONFIG_DIR` scans `skills/`;
  - opencode V1 discovery timing;
  - whether pi's project trust also gates `.agents/skills`;
  - omp name and description limits;
  - Codex's removal plan for `$CODEX_HOME/skills`;
  - the Codex Desktop reports of `~/.agents/skills` not loading.
- Local checks: `copilot` is at /usr/bin/copilot but not working, and `pi` is not installed. The other 19 harnesses are outside this group.

## Group B: cursor, copilot, kimi, kiro, antigravity, grok
### cursor (cursor-agent)

- **Mechanism:** Agent Skills (SKILL.md plus YAML frontmatter).
  - Rules (`.cursor/rules`, `AGENTS.md`) are the older mechanism, and `/migrate-to-skills` (Cursor 2.4+) converts rules and commands to skills.
- **Layers and paths:**
  - IDE and agents window: user `~/.cursor/skills/` and `~/.agents/skills/`; project `.cursor/skills/` and `.agents/skills/`.
  - Cursor also reads `.claude/skills` and `.codex/skills` at project and home level (search-result summary of the docs).
  - Nested `.cursor/skills` or `.agents/skills` inside subfolders scope to that directory (IDE).
  - CLI (forum, staff, Mar-May 2026): it uses `~/.cursor/skills` and project `.cursor/skills`.
    - It also scans `~/.cursor/skills-cursor` (built-ins).
    - `~/.agents/skills` is loaded into agent context but not by the `/` slash loader. A fix was promised "in next release" on 2026-03-26, and a May 2026 thread still reports symptoms.
    - Plugin skills are not registered in the CLI.
    - Staff workaround: symlink into `~/.cursor/skills`.
  - Enterprise or managed layers: none seen.
- **Account separation:**
  - `CURSOR_CONFIG_DIR` sets a custom dir for `cli-config.json`, and on Linux `XDG_CONFIG_HOME` gives `$XDG_CONFIG_HOME/cursor/cli-config.json`.
  - The docs snippets do not say whether `skills/` follows. Treat as UNCONFIRMED and assume the skills root stays at `~/.cursor/skills`.
  - IDE `--user-data-dir` loses global skills (forum report).
- **Constraints:**
  - `name` is required, lowercase letters, digits and hyphens, and must match the parent folder name.
  - `description` is required.
  - Optional fields: `paths` (glob list, with legacy `globs`), `disable-model-invocation`, `icon`, `color`, `metadata`.
  - Supporting dirs: `scripts/`, `references/`, `assets/`.
  - No length limits are stated.
- **Discovery:**
  - Skills are discovered at startup. The CLI has no file watcher, so restart after adding a skill.
  - Path-scoped skills appear only when matching files are touched.
- **Sources and caveat:**
  - Cursor docs URLs (`cursor.com/docs/skills`, `/docs/context/skills`, `/docs/cli/reference/configuration`) returned 308 redirects to `docs.grok.com/build/...` on 2026-12-01.
  - The redirected page I could read (`https://docs.grok.com/build/agents-window/skills`) is titled as Grok Build.
  - Treat Cursor-specific CLI facts as forum-derived and re-verify.
  - Other sources: forum.cursor.com threads 155358 and 159218 (Mar-May 2026) and a web-search summary of docs.cursor.com's CLI config page.
- **Locally:** not installed.
- **Confidence:** medium-low.

### copilot (GitHub Copilot CLI)

- **Mechanism:** Agent Skills, also used by VS Code, JetBrains and the cloud agent.
- **Layers and paths:**
  - Personal: `~/.copilot/skills/<name>/SKILL.md` or `~/.agents/skills/`.
  - Project: `.github/skills`, `.claude/skills` or `.agents/skills`. A project skill with the same name beats a personal one.
  - Cloud sessions: personal skills only if they are in `.copilot/skills` in the dotfiles repo.
- **Account separation:**
  - `COPILOT_HOME` replaces `~/.copilot`, which is where `skills/`, `agents/`, `hooks/`, `config.json` and `settings.json` live.
  - Existing settings do not migrate.
  - `~/.agents/skills` is a real-home path and is presumably not moved (inference).
  - `--config-dir` is deprecated. `COPILOT_CACHE_HOME` moves the cache.
- **Constraints:**
  - `name` is required (lowercase, hyphens for spaces) and should match the directory.
  - `description` is required.
  - `license` and `allowed-tools` are optional.
  - Skill file must be named `SKILL.md`, and all files in the skill dir are available.
  - No size or length limits are documented.
- **Discovery:** new skill needs a new session or `/skills reload`. Whether edits to existing skills are picked up is UNCONFIRMED. `copilot skill list|add|remove` and `/skills get` exist.
- **Sources (no dates on the pages):**
  - docs.github.com/en/copilot/concepts/agents/about-agent-skills
  - docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills
  - docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/create-skills
  - docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference
- **Locally:** the `/usr/bin/copilot` shim only prints an install message. `~/.copilot` has just `config.json` and `logs`.
- **Confidence:** high.

### kimi (Kimi Code CLI)

- **Mechanism:** Agent Skills with extensions.
  - A flat `<name>.md` file placed directly in the skills dir also registers a skill. The directory form wins on a name clash.
  - Invoked as `/skill:<name>`.
  - The older Kimi CLI (moonshotai.github.io/kimi-cli) uses `~/.kimi/skills` and `~/.claude/skills`. That is a different product from lophn's `.kimi-code`.
- **Layers and paths:**
  - Priority is Project > User > Extra > Built-in.
  - User: `$KIMI_CODE_HOME/skills/` and `~/.agents/skills/`.
  - Project: `<git root>/.kimi-code/skills/` and `.agents/skills/`.
  - Extra: top-level `extra_skill_dirs` in `config.toml`.
  - Built-ins: `kimi-cli-help`, `skill-creator`.
- **Account separation:** `KIMI_CODE_HOME` moves the Kimi user skills dir. `~/.agents/skills/` stays under the real OS home.
- **Constraints:**
  - Directory form requires `name` (case-insensitive) and `description`, or parsing fails.
  - Optional fields: `type` (prompt|inline|flow), `whenToUse`, `disableModelInvocation` (kebab and snake variants accepted), `arguments`.
  - Body placeholders: `$ARGUMENTS`, `$0`, `$name`, `${KIMI_SKILL_DIR}`.
  - Supporting files are allowed.
  - Invocation nesting is limited to 3 levels.
  - No name-character or size limits are stated, apart from a 240-character fallback for flat-skill descriptions.
- **Discovery:** the catalog auto-reloads when files change. The doc's example workflow says to start a new session before invoking a newly created skill.
- **Sources:** https://www.kimi.com/code/docs/en/kimi-code-cli/customization/skills.html (fetched 2026-12-01, undated).
- **Locally:** not installed.
- **Confidence:** high.

### kiro (Kiro CLI)

- **Mechanism:** Agent Skills (Kiro IDE and CLI). Steering files (`.kiro/steering/*.md`) are the separate rules-style mechanism.
- **Layers and paths:**
  - Global: `~/.kiro/skills/` (IDE and CLI only).
  - Workspace: `.kiro/skills/` (IDE, CLI, Web, Mobile). Workspace overrides global.
  - CLI 3.7.1+ also reads `.agents/skills/` and `~/.agents/skills/`; within a scope `.kiro/skills` wins.
  - Custom agents:
    - The skills config-reference page says custom agents inherit default resources (steering, skills, AGENTS.md) unless `chat.disableInheritingDefaultResources` is true.
    - The skills page says custom agents don't load skills by default and need `skill://` URIs in `resources`.
    - These two statements conflict. UNCONFIRMED which is current.
- **Account separation:**
  - `KIRO_HOME` (absolute path, set before launch) relocates global agents, prompts, skills, steering, settings and sessions.
  - Relative paths, `/`, `$HOME` and its ancestors are ignored and fall back to `~/.kiro`.
  - It was added in Kiro CLI 2.3.0 (2026-05-12).
  - Project `.kiro` is not moved.
- **Constraints:**
  - `name` is required, must match the folder, lowercase letters, digits and hyphens only, max 64 characters.
  - `description` is required, max 1024 characters.
  - Optional fields: `license`, `compatibility`, `metadata`.
  - `scripts/`, `references/` and `assets/` are supported.
  - The CLI supports `$ARGUMENTS` and `${N}` substitution (the IDE does not).
  - Skills of 30,000 characters or more load in full when there is room (IDE 1.4.178+).
- **Discovery:** only name and description load at startup, and the body loads when a request matches. Whether a new skill needs a restart is UNCONFIRMED.
- **Sources:**
  - kiro.dev/docs/skills (page updated 2026-11-30)
  - kiro.dev/docs/custom-agents/configuration-reference
  - kiro.dev/changelog/cli/2-3
- **Locally:**
  - `kiro-cli` reports 2.35.1, but the docs cite "CLI 3.7.1+". The version schemes look inconsistent, so it is UNCONFIRMED whether this install reads `.agents/skills`.
  - `~/.kiro/skills/opentui` is a symlink to `../../.agents/skills/opentui` with valid frontmatter. This is the same pattern as the shared `.agents` folder.
  - `~/.kiro/settings/cli.json` exists.
- **Confidence:** high on paths and frontmatter, medium on custom-agent and version behavior.

### antigravity (agy)

- **Mechanism:** Agent Skills. Workflows are legacy and are migrated to skills. A `skills.json` manifest can point at shared skill sources.
- **Layers and paths:**
  - Global (App, CLI, IDE): `~/.gemini/config/skills/<name>/SKILL.md`.
  - Workspace: `<ws>/.agents/skills/<name>/SKILL.md`, found in parent folders up to the repo root.
  - Legacy singular `.agent/skills` is still compatible.
  - CLI also reads `~/.gemini/antigravity-cli/skills/`, `~/.gemini/skills/` and plugin skills at `~/.gemini/config/plugins/<plugin>/skills/`.
  - IDE reads legacy `~/.gemini/antigravity/skills/`.
  - Plugins also live in `<ws>/.agents/plugins/`.
  - The binary text also mentions `<ws>/.agents/skills.json` and a shared `skills.json` path.
  - Local binary strings confirm the migration targets `~/.gemini/config/skills/<name>/SKILL.md` and `<ws>/.agents/skills/<name>/SKILL.md`.
- **Account separation:** no env var or flag for relocating the config dir is documented, and none turned up in `strings`. UNCONFIRMED.
- **Constraints:**
  - `description` is required.
  - `name` is optional (lowercase, hyphens), and the folder name is used if omitted.
  - Length limits and duplicate-name handling are not stated.
  - Supporting files are allowed (UNCONFIRMED, standard skill layout).
- **Discovery:** the agent sees the name and description list every turn. In the CLI, a skill added mid-session needs `/skills reload` or a new conversation. App and IDE behavior is not stated.
- **Sources:**
  - antigravity.google/docs/skills (undated)
  - antigravity.google/docs/settings?app=cli (undated)
  - antigravity.google/docs/cli/plugins (undated)
  - local `agy` 1.5.20 binary text
- **Locally:** `~/.gemini/{config,antigravity-cli,antigravity}` exist and none has a `skills` dir yet. The hook file `~/.gemini/config/hooks.json` matches lophn's adapter. The settings file is `~/.gemini/antigravity-cli/settings.json`.
- **Confidence:** medium-high.

### grok (Grok Build CLI)

- **Mechanism:** Agent Skills plus legacy `commands/*.md` slash commands. `AGENTS.md` and `.grok/rules` are the rules mechanism.
- **Layers and paths:**
  - Priority: local CWD, then repo root, then user.
  - `.grok/skills` and `.agents/skills` are scanned at each tier, walking from CWD up to the repo root.
  - Home: `~/.grok/skills`, `~/.agents/skills`, plus Claude compat `~/.claude/skills` and Cursor compat `~/.cursor/skills`.
  - Project compat dirs `.claude/skills` and `.cursor/skills` are also scanned.
  - Also: `[skills] paths` in `config.toml`, plugin skills, and bundled skills in `~/.grok/bundled/skills` (never written into `~/.grok/skills`).
  - Same-named skills dedupe by priority.
  - Project skills are skipped in untrusted folders.
  - Gitignore is not applied.
  - Managed workspaces also have a server skill store.
- **Account separation:**
  - `GROK_HOME` relocates `~/.grok` (config, auth, sessions, skills, plugins).
  - `~/.agents`, `~/.claude` and `~/.cursor` stay under the real home.
  - Compat scans can be disabled with `GROK_CLAUDE_SKILLS_ENABLED=false` or `GROK_CURSOR_SKILLS_ENABLED=false`.
  - Deployment caution: a skill placed in `~/.claude/skills` is also picked up by grok.
- **Constraints:**
  - `name`: lowercase letters, digits and hyphens, up to 64 characters (2-64 per `/create-skill`). Spaces and underscores are normalized. It defaults to the dir name.
  - `description`: it defaults to the first body paragraph if omitted.
  - Optional fields: `when-to-use`, `allowed-tools`, `argument-hint`, `user-invocable`, `disable-model-invocation`, `model`, `effort`, `license`, `compatibility`, `metadata`.
  - Supporting files: `scripts/`, `references/`.
  - The body is inlined up to 25,000 tokens.
  - `grok inspect [--json]` lists discovered skills.
- **Discovery:** live. Skills reload when files change on disk, and the slash menu updates within a few seconds.
- **Sources:**
  - local `~/.grok/docs/user-guide/08-skills.md`, `05-configuration.md` and `12-project-rules.md` (shipped with grok 1.0.70)
  - docs.grok.com/build/settings/reference
- **Confidence:** high.

### Group uncertainties
- Cursor: the official docs now redirect to docs.grok.com, and the CLI loader differs from the IDE in the forum reports. `CURSOR_CONFIG_DIR` and skills-follow-dir are unverified.
- Kiro: version-number mismatch (doc "3.7.1" vs local 2.35.1), and conflicting statements on whether custom agents load skills.
- Antigravity: no relocation env var documented, and no doc dates.
- Copilot: whether edits to an existing skill are picked up live is unstated.

## Group C: droid, amp, devin, qwen, qoder, muse, codebuddy
### droid (Factory Droid)
- **Skills:** Yes. `SKILL.md` has YAML frontmatter. The doc says not to name it `skill.mdx`.
- **Layers:**
  - Folder-specific: `<repo>/<area>/.factory/skills/`.
  - Mission: `{missionDir}/skills/`.
  - Automation: `~/.factory/automations/<automation>/skills/`.
  - Plugin and organization plugin skills (the org layer outranks everything).
  - Built-in skills.
  - Search is recursive, and the first directory containing `SKILL.md` is the skill.
  - Precedence: folder and project, then project plugin, then personal, then user plugin, then built-in.
- **Frontmatter:**
  - Required: `name`, `description`.
  - Optional: `allowed-tools`, `enabled` (default true), `user-invocable`, `disable-model-invocation`, `license`, `compatibility`, `metadata`, `version`.
  - `tools` is deprecated.
- **Constraints:**
  - `name` uses lowercase letters, digits and hyphens.
  - No description limit is stated.
  - A duplicate name within one source is ignored, and `/diagnostics` reports it.
  - Supporting files are allowed but are not loaded automatically, so `SKILL.md` must mention them.
  - Skills can be disabled with `enabled: false` or `disabledSkills` in `settings.json`.
- **Account env:** Neither the settings page nor the skills page documents a home-relocating env var or flag. User settings are at `~/.factory/settings.json`.
- **Discovery:** "Start a new Droid session if the skill is not already visible." `/skills` shows status.
- **Local:** `~/.factory` holds only `settings.json`, and no droid binary is installed.
- **Sources:** docs.factory.com/cli/configuration/skills and docs.factory.com/cli/configuration/settings, fetched 2026-12-01. No page version was shown.

### amp
- **Skills:** Yes. A skill is a directory with `SKILL.md`. Optional `mcpServers` in the frontmatter, and a sibling `mcp.json` is ignored if both exist.
- **Layers:**
  - Global: `~/.config/agents/skills/`, `~/.agents/skills/`, `~/.config/amp/skills/`, `~/.claude/skills/`, `~/.claude/plugins/cache/`. `amp skill add --global` writes to `~/.config/agents/skills/`.
  - Project: `.agents/skills/` and `.claude/skills/`, searched in the project and its parent directories, plus `amp.skills.path`.
  - Hosted personal and workspace skill repositories (a separate layer, not local paths).
  - Managed settings: `/etc/ampcode/managed-settings.json` on Linux. This is a settings file, not a skills path.
  - Precedence runs in the order listed, with local skills masking hosted ones of the same name.
  - Two settings turn off parts of the search: `amp.skills.disableClaudeCodeSkills` and `amp.skills.disableGlobalAgentsSkills`.
- **Constraints:**
  - `name` and `description` are the key fields. The directory name must match `name` for skills edited in a repository.
  - No length limits are stated for local skills.
  - Hosted repositories allow 200 skills, 200 files per skill, 10 MiB per file and 25 MiB per skill, text files only.
  - Scripts and references may sit beside `SKILL.md`.
  - Local search goes up to 5 levels below each root.
  - `AMP_SKILL_DIR` is set for the skill's MCP servers.
- **Account env:**
  - No `AMP_HOME` is documented. `AMP_SETTINGS_FILE` appears only on a third-party page.
  - `--settings-file` moves only the user settings.
  - Personal guidance lives at `$HOME/.config/amp/AGENTS.md`, and `AMP_IGNORE_GUIDANCE_FILES` skips it.
  - Skills therefore follow `$HOME`, not an Amp-specific var.
- **Discovery:** The `reload_skills` tool rescans local directories. A shell `amp skills list` does not reload a live session. New threads pick up hosted skills. When the first local scan runs is not documented (UNCONFIRMED).
- **Local:** not installed.
- **Sources:** ampcode.com/docs/customize/skills, /docs/customize/global-plugins-and-skills, /docs/cli/settings, fetched 2026-12-01.

### devin (Devin for Terminal, 3000.11.205 installed)
- **Skills:** Yes, `<name>/SKILL.md`, invoked as `/name` or by the model.
- **Layers:**
  - Global: `~/.config/devin/skills/`, `~/.agents/skills/`, `~/.kiro/skills/`, `~/.codeium/{windsurf,windsurf-next,windsurf-insiders}/skills/`.
  - Project: `.agents/skills/`, `.devin/skills/`, `.windsurf/skills/`, `.kiro/skills/`.
  - It also imports `.claude/skills`, `.github/skills` and `.codex/skills` ("such as", so the list may be incomplete). These imports can be turned off through configuration import.
  - Windows global path is `%APPDATA%\devin\skills\`.
- **Frontmatter:**
  - `name`, `description`, `allowed-tools`, `permissions` (allow/deny/ask), `triggers` (user/model), `subagent`, `agent`, and a model override.
  - Name rules, description limits, supporting files and conflict resolution are not documented (UNCONFIRMED).
- **Account env:**
  - `devin --help` shows `--config <PATH>`, "Override the default user config file (~/.config/devin/config.json)". Only the env vars `DEVIN_PERMISSION_MODE`, `DEVIN_SANDBOX`, `DEVIN_MODEL` and `DEVIN_VERBOSITY` are listed.
  - The binary contains an `XDG_CONFIG_HOME` string, but I did not verify that skills follow it (UNCONFIRMED).
- **Local verification:**
  - `devin skills list` (read-only) showed skills from `~/.agents/skills` (shown as `/agents:<name>`), `~/.claude/skills` (`/claude:<name>`) and `~/.config/devin/skills`. So these roots are read, and a same-named skill in two roots is prefixed by source instead of colliding.
  - `devin skills paths` also exists and prints the exact roots. I did not run it, and it is the best source for the registry.
  - `~/.config/devin/skills/opentui` exists.
- **Discovery:** not documented (UNCONFIRMED).
- **Sources:** docs.devin.ai/cli/extensibility/skills (redirected from cli.devin.ai), fetched 2026-12-01, plus the local binary.

### qwen (Qwen Code)
- **Skills:** Yes.
- **Layers:**
  - Personal: `~/.qwen/skills/` and `~/.agents/skills/`.
  - Project: `.qwen/skills/` and `.agents/skills/`. `.qwen` wins over `.agents`.
  - Custom: `skills.directories` loads as personal skills. It needs a restart, is ignored in bare and safe mode, and scans one level deep.
  - Extension skills are registered as `<ext>:<name>`. Bundled skills also exist.
  - Precedence: project, personal, extension, bundled.
  - System settings file: `/etc/qwen-code/settings.json` on Linux, overridable with `QWEN_CODE_SYSTEM_SETTINGS_PATH`. This is a settings layer, not skills.
- **Frontmatter:**
  - `name` is required and must match `/^[\p{L}\p{N}_:.-]+$/u`.
  - `description` is required.
  - Optional: `priority`, `user-invocable`, `disable-model-invocation`, `paths` (globs), `hooks`, `allowedTools` (an `allowed-tools` field is ignored).
  - No length limits are stated.
  - Allowed supporting files: `scripts/`, `templates/`, reference docs, linked relatively. Symlinked skill folders are followed.
- **Account env:** `QWEN_HOME` is documented. The doc says it stores "credentials, settings, memory, skills", and project `.qwen/` is unaffected. `~/.agents/skills` does not follow it. `QWEN_RUNTIME_DIR` is a separate setting for runtime data.
- **Discovery:** In a normal session a watcher refreshes the list after a short delay. In bare mode, restart.
- **Local:** `~/.qwen/skills/opentui` exists.
- **Sources:** qwenlm.github.io/qwen-code-docs/en/users/features/skills/ and the raw `docs/users/configuration/settings.md` from the QwenLM/qwen-code GitHub repo (main), both fetched 2026-12-01.

### qoder (Qoder CLI)
- **Skills:** Yes.
- **Layers:**
  - User `~/.qoder/skills/` and project `.qoder/skills/`.
  - On a name conflict, the user-level skill overrides the project-level one. This is the opposite of Claude and qwen.
  - Plugin skills exist and are governed by `skillOverrides` (settings, `QODER_FEATURE_PLUGIN_SKILL_OVERRIDES`).
  - Managed policy is the highest `skillOverrides` layer. No managed path is documented.
- **Constraints:**
  - `name` and `description` are required.
  - `name` is lowercase letters, digits and hyphens, max 64 characters. `description` max is 1024 characters.
  - Optional files: `REFERENCE.md`, `EXAMPLES.md`, `scripts/`, `templates/`, referenced from `SKILL.md`.
  - `qoder skills` (alias `skill`) is the management subcommand.
- **Account env:** `QODER_CONFIG_DIR` and `--config-dir` override the User Configuration Directory (default `~/.qoder`). Skills sit under `~/.qoder`, so the docs imply they follow, but no page states it (medium). Project settings load only for trusted directories (the trust gating is documented for settings, and I did not confirm it for project skills).
- **Discovery:** loaded at startup. `/skills reload` refreshes a running session, including after a `SKILL.md` edit.
- **Local:** `~/.qoder/skills/opentui` exists.
- **Sources:** docs.qoder.com/cli/Skills, /cli/settings-reference, /cli/cli-reference, fetched 2026-12-01.

### muse
- **Identity:** Meta's Muse Code CLI, in beta since Aug 2026.
  - It is installed from `https://dev.meta.ai/install.sh` as the `muse` launcher plus `~/.local/bin/muse-bin-<version>`. That matches lophn's `versioned: ["muse-bin-"]`.
  - Not to be confused with PyPI `code-muse`, `muse-cli` (muse.ai) or `nanomuse`.
  - Not installed locally.
- **Skills:** Yes.
  - Global: `$XDG_CONFIG_HOME/muse/skills`, `~/.agents/skills`, and by default `~/.claude/skills` and `$CODEX_HOME/skills` (fallback `~/.codex/skills`). A user preference and a rollout gate can disable the two foreign roots.
  - Project: `<repo>/.agents/skills/<skill-id>/SKILL.md`, plus repo-local `.codex/skills` and `.claude/skills`.
  - Also built-in skills and plugin bundle skills.
  - `muse skills` has list, inspect, enable, disable, import (`--from claude|codex`) and validate.
- **Constraints:**
  - Frontmatter fields, name rules and size limits are not documented (UNCONFIRMED).
  - Skills, rules and hooks load only after workspace trust (`--trust-workspace`, remembered in `~/.config/muse/trust.json`).
  - The sandbox keeps `.agents`, `.git` and `.muse` read-only to the agent.
- **Account env:**
  - `XDG_CONFIG_HOME` is documented for the skills path.
  - The configuration page does not mention `XDG_CONFIG_HOME` and gives `~/.config/muse/settings.json` as the settings path.
  - A third-party guide says `auth.json` honors `XDG_CONFIG_HOME`. So the user settings location is unclear.
  - Use the effective config dir rather than assuming `~/.config`.
- **Discovery:** the scan time is not documented. A background skill-recall observer can surface project skills mid-session. Hooks are read at session start.
- **Sources:**
  - Official: dev.meta.ai/docs/muse-code/extending and /configuration, fetched 2026-12-01.
  - Third-party: codersera.com ("How to Install and Use Muse Code CLI (2026)"), digitalapplied.com (Aug 2026 deep dive).

### codebuddy (CodeBuddy Code, Tencent)
- **Skills:** Yes.
  - User `~/.codebuddy/skills/<n>/SKILL.md` and project `.codebuddy/skills/<n>/SKILL.md`. Project wins on a name collision.
  - Plugin skills appear in `/skills` and are not affected by `skillOverrides`. Built-in skills exist, with no path given.
  - The docs mention no `.claude/skills` or `.agents/skills` read.
- **Frontmatter:** all optional.
  - `name` (falls back to the directory name), `description`.
  - `allowed-tools`, `disable-model-invocation`, `user-invocable`.
  - `context: fork`, `agent`, `model`, `hooks`. Hooks in non-built-in skills need `allowUntrustedFrontmatterHooks` in `~/.codebuddy/settings.json`.
  - No name rules or description limits are stated.
  - Supporting files are referenced through `${CODEBUDDY_SKILL_DIR}/scripts/...`.
- **Account env:**
  - The docs name no `CODEBUDDY_CONFIG_DIR` or similar variable, and their Environment Variables page was not readable (UNCONFIRMED).
  - The config dir page gives only `~/.codebuddy/`.
- **Discovery:** the docs do not state it. A third-party post says it scans at startup and reads only name and description. `/skills` lists loaded skills.
- **Local:** `~/.codebuddy/skills/opentui` exists.
- **Sources:** workbuddy.ai/docs/cli/skills and /docs/cli/codebuddy-dir, fetched 2026-12-01. This is a mirror domain, and the official domain was not confirmed. The Tencent Cloud docs are an alternative.

### Group uncertainties
- Account relocation env var: droid, devin and codebuddy have none documented.
- Muse (official docs, Aug 2026 beta): skill frontmatter, discovery timing and whether the user settings dir follows `XDG_CONFIG_HOME`.
- Discovery timing: devin and codebuddy are undocumented. amp's initial scan time is undocumented.
- Qoder: whether skills follow `QODER_CONFIG_DIR` is inferred, not stated.
- Amp and droid also read `~/.agents/skills` and project `.agents/skills`, and amp also reads `.claude/skills`. Muse also reads the `~/.claude`, `~/.codex`, `.claude/skills` and `.codex/skills` roots, and devin also reads the Claude, Codex and Kiro roots. Writing the same skill to several roots can therefore duplicate or shadow it. Devin prefixes duplicates by source locally.

## Group D: command-code, prime-agent, mimocode, cline, letta, kilo
### command-code
- **Product:** Command Code (`cmd`, CommandCode.ai). The CLI is not installed locally, so there was no `--help` check.
- **Precedence, highest first:** project `.commandcode/skills`, project `.agents/skills`, `~/.commandcode/skills`, `~/.agents/skills`, extra paths, bundled. Extra paths come from the `--skill <path>` flag, then the `skills` array in `~/.commandcode/settings.json`, `.commandcode/settings.json` or `.commandcode/settings.local.json`. `--no-skills` turns discovery off.
- **Install:** `cmd skills add owner/repo` writes to the project; `--global` (`-g`) writes to `~/.commandcode/skills/`.
- **Frontmatter:**
  - Required: `name` and `description`.
  - Standard optional: `license`, `compatibility`, `metadata`, `allowed-tools` (experimental).
  - Command Code extensions: `argument-hint`, `when_to_use`, `disable-model-invocation`, `user-invocable`, `disallowed-tools`, `arguments`, `model`, `effort`.
- **Name rules:**
  - Lowercase letters, digits and hyphens, at most 64 characters.
  - No leading, trailing or double hyphens.
  - The directory name must equal `name`.
- **Limits:** `description` up to 1024 characters, `compatibility` up to 500, SKILL.md under 500 lines (a recommendation only).
- **Supporting files:** `scripts/`, `references/`, `assets/`.
- **Invalid skills:** a rule-breaking skill is skipped with a warning. A missing or empty description always blocks loading.
- **Discovery:** discovery is recursive, and a skill's own subfolders are not scanned.
- **Env var:** no home-override variable is documented.
- **Enterprise or managed layer:** none documented.
- **Sources:**
  - https://commandcode.ai/docs/skills
  - https://commandcode.ai/docs/skills/manage

### prime-agent
- **Product:** Prime Agent (Prime Intellect), a Rust CLI. The public command is `prime-agent`, and the sources call it a pi derivative. The repo is https://github.com/PrimeIntellect-ai/prime-agent. It is not installed locally.
- **Docs gap:** the README and docs folder have no skills page. The facts below come from the Rust source: `crates/pa-core/src/skills/loader.rs`, `discovery.rs`, `mod.rs`, `crates/pa-core/src/packages/resolve/auto.rs`, `crates/pa-types/src/platform/dirs.rs`.
- **Locations:**
  - User skills: `<agent_dir>/skills`, where agent_dir is `$PRIME_AGENT_CODING_AGENT_DIR` or `~/.prime/agent`.
  - Project skills: `<cwd>/.prime/agent/skills`.
  - Also `~/.agents/skills` and ancestor `.agents/skills` directories (auto resolver).
  - Extra paths come from settings or `--skill`.
- **Discovery within a directory:** a directory with SKILL.md is a skill root. Direct `.md` files in a skills root also count as skills. `.gitignore`, `.ignore` and `.fdignore` are honored.
- **Constraints:**
  - Name: Agent Skills spec, lowercase a-z, 0-9 and hyphens, at most 64 characters, must match the parent directory, no leading, trailing or double hyphens.
  - Description: required, at most 1024 characters.
  - A missing `name` falls back to the directory name.
  - Name collisions: first wins, with a diagnostic.
- **Python skills:** a skill with `src/<import_name>/__init__.py` runs inside the Python kernel. The README says "Python skills in your user configuration are imported into the kernel", while repo skills are Markdown only. Deploying a skill into `~/.prime/agent/skills` with Python inside would execute code.
- **Account separation:** `PRIME_AGENT_CODING_AGENT_DIR` moves the agent dir, which also holds sessions. `PRIME_AGENT_SESSION_DIR` moves only sessions.
- **UNCONFIRMED:** discovery timing, and whether Windows or macOS use a different dir.

### mimocode
- **Product:** MiMo Code (Xiaomi MiMo team), an MIT-licensed OpenCode fork. It is installed with npm as `@mimo-ai/cli` and the command is `mimo`. It is not installed locally.
- **Locations (docs):**
  - Global `~/.config/mimocode/skills/**/SKILL.md`; project `.mimocode/skills/**/SKILL.md` (singular `skill/` also works), searched from cwd up to the workspace root.
  - Compatibility roots `.claude`, `.agents`, `.codex` and `.opencode` skills, in both project and home. One docs page lists all four as scanned.
  - A GitHub README page says `.agents` is on by default (disable with `MIMOCODE_DISABLE_AGENTS_SKILLS`) and `.claude`, `.codex` and `.opencode` are opt-in via `MIMOCODE_ENABLE_*_SKILLS`. The two pages conflict.
  - Extra sources: `skills.paths` and `skills.urls` in config.
- **Frontmatter:**
  - `name` and `description` are required.
  - `hidden` (boolean) is optional.
  - Other fields are ignored.
  - The name comes from frontmatter, not the folder name.
  - No format is enforced; lowercase with single hyphens is only recommended.
  - No description length limit is stated.
  - Duplicate names: the last one loaded wins, with a warning.
- **Matching:** the agent matches skills per task by exact name, alias and BM25. In the TUI, `/<skill>` runs one directly.
- **Account separation:** `MIMOCODE_HOME` (absolute) sets one root holding config, data, state and cache. `MIMOCODE_CONFIG_DIR` points at a config dir shaped like `.mimocode/`. Their interaction is not documented.
- **UNCONFIRMED:** reload timing, supporting-file rules, size limits. Run `mimo` with a temporary `MIMOCODE_HOME` to check.
- **Sources:**
  - https://mimo.xiaomi.com/mimocode/skills
  - https://mimo.xiaomi.com/mimocode/env-vars
  - https://github.com/XiaomiMiMo/MiMo-Code

### cline
- **Version:** local Cline CLI 3.0.74, a native binary, so facts below are from its embedded strings plus the docs.
- **Local confirmation:**
  - The strings show project dirs `<workspace>/{.clinerules,.cline,.claude,.agents}/skills`.
  - Global dirs are `$CLINE_DIR/skills` (default `~/.cline/skills`) and `~/.agents/skills`.
  - `cline --help` shows `--config <path>` (default `~/.cline`), `--data-dir`, `--hooks-dir`, and `cline skill add|list|remove` (forwards to `npx skills`, defaulting to `--agent cline`).
  - `CLINE_DIR` and `CLINE_DATA_DIR` appear in the binary. HOME resolves from `$HOME`, so relocating HOME also moves everything.
- **Documented layers:** `.cline/skills/` is the recommended project path. `.clinerules/skills/` and `.claude/skills/` are also listed. `.agents/skills/` appears only in the binary, not in the docs page.
- **Precedence:** docs say a global skill overrides a project skill of the same name, which is the opposite of Claude Code. Precedence among the project paths is not documented.
- **Frontmatter and limits:**
  - `name` (must equal the directory, kebab-case) and `description` (at most 1024 characters), both required. No other fields are documented.
  - SKILL.md under about 5k tokens; extras go in `docs/`, `templates/` or `scripts/`.
  - Scripts run and only their output enters context.
- **UI:** skills are enabled on discovery and can be toggled in a Skills menu. `/` invokes one.
- **Discovery:** docs say skill dirs you create are "detected automatically". The Cline docs name the activation tool differently on two pages (a skills tool versus `use_skill`). Mid-session pickup is UNCONFIRMED.
- **Enterprise or managed layer:** UNCONFIRMED. The binary has Claude-Code-style managed-settings strings, and I did not verify whether any apply to Cline skills.
- **Sources:**
  - https://docs.cline.bot/customization/skills
  - https://docs.cline.bot/features/skills

### letta
- **Product:** Letta Code (`letta`, `@letta-ai/letta-code`). Not installed locally.
- **Docs layers:** project `.agents/skills/` (not managed by Letta), computer `~/.letta/skills/`, agent `<memory dir>/skills/` (git-backed memory; `~/.letta/agents/<id>/memory/skills`), and bundled. The docs recommend `.agents/skills/` for new project skills. The source default is `.skills`, which the docs describe as a legacy fallback that still loads. I did not find a project `.letta/skills` directory anywhere.
- **Precedence:** project over agent over global over bundled (later sources overwrite earlier ones).
- **Home and account separation:**
  - `LETTA_CONFIG_DIR` (must be absolute) replaces `~/.letta`, and global skills live at `<it>/skills`.
  - `LETTA_HOME` is a legacy override, ignored when `LETTA_CONFIG_DIR` is set.
  - Otherwise `$HOME/.letta`.
- **Frontmatter and parsing:**
  - The creating-skills guide says `name` (must equal the directory) and `description` are required.
  - The parser enforces nothing: id falls back to `name`, then the relative path, and the description falls back to the first body paragraph.
  - Optional fields it reads: `when_to_use`, `disable-model-invocation`, `user-invocable`, `argument-hint`, `category`, `tags`.
  - No length limits found in `src/agent/skills.ts`.
- **Supporting files:** `scripts/`, `references/`, `assets/` are used by the bundled guide.
- **Discovery:** every `discoverSkills` call re-reads the filesystem and nothing is cached or watched in that file. Whether it re-runs per turn or only on startup or `/skills` is UNCONFIRMED.
- **Install:** `letta skills install <repo or SKILL.md URL>` takes an agent id.
- **Sources:**
  - https://docs.letta.com/letta-code/skills
  - https://github.com/letta-ai/letta-code (`src/agent/skills.ts`, `src/utils/settings-path.ts`, `src/skills/builtin/creating-skills/SKILL.md`)

### kilo
- **Product:** Kilo Code CLI (`kilo`), an OpenCode fork. Not installed locally.
- **Docs paths:** global `~/.kilo/skills/`, project `.kilo/skills/`, plus `~/.agents/skills` and `.agents/skills` by default. The docs list `.claude/skills` as opt-in via Claude Code compatibility.
- **Source adds paths (`packages/opencode/src/skill/index.ts`, `config/paths.ts`):**
  - Config dirs are scanned with `{skill,skills}/**/SKILL.md`. Those dirs are `~/.config/kilo`, project `.kilocode` and `.kilo` found by walking up, `~/.kilo` and `~/.kilocode`, and `$KILO_CONFIG_DIR`.
  - So `.kilocode/skills` and `~/.config/kilo/skills` also work.
  - The `.claude` and `.agents` skills dirs (global and project) are scanned by default, and Claude skills can be turned off with a flag.
- **Precedence:** project over global; the code logs a warning on a duplicate name.
- **Trust:**
  - Global and `KILO_CONFIG_DIR` skills are trusted and may run embedded shell commands. `KILO_DISABLE_SKILL_SHELL` disables that.
  - Project skills cannot read env or files outside the project.
  - `skills.paths` entries declared only in project config are untrusted.
- **Account separation:**
  - `KILO_CONFIG_DIR` moves config only; credentials in `auth.json` stay shared unless `XDG_DATA_HOME` is set too.
  - `XDG_CONFIG_HOME` moves `~/.config/kilo`.
  - `~/.kilo/skills` is not moved by any of these (this is the blog's implication and my inference, not tested). Use `KILO_CONFIG_DIR/skills` for account-specific skills.
  - `kilo debug paths` prints the real paths.
- **Frontmatter:**
  - `name` and `description` are required.
  - Optional: `license`, `compatibility`, `metadata`.
  - The name is at most 64 characters, lowercase, digits and hyphens, with no leading or trailing hyphen.
  - The name-must-match-directory rule conflicts inside the docs, so naming the folder to equal the name is safe.
  - Description at most 1024 characters. The source only types `name` and `description`.
- **Supporting files:** `scripts/` and similar are allowed.
- **Discovery:** metadata is read at session start (`kilo run` or a new session), and `/reload` refreshes without a new session.
- **Docs conflict:** some third-party docs say `.kilocode/skills`. The code supports it as a config dir, so it is likely a legacy path, not an error.
- **Sources:**
  - https://kilo.ai/docs/customize/skills
  - https://blog.kilo.ai/p/run-a-second-isolated-kilo-code-without
  - https://github.com/Kilo-Org/kilocode

### Group uncertainties
- Live-reload behavior is documented only for command-code ("no restart") and kilo (`/reload`). The other four are UNCONFIRMED.
- No tag or date was pinned for any GitHub source, and none of the other five CLIs is installed locally.
- Prime-agent has no skills documentation, so its paths come from the source alone.
- Letta's project directory is `.agents/skills` in the docs but `.skills` in the source default.
- Kilo's global path is `~/.kilo/skills` in the docs, and the code also scans `~/.config/kilo/skills`.
- Mimocode's docs disagree on which compatibility roots are on by default.
