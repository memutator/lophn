# Attaching a coding-agent CLI

A `harness` contribution tells lophn about a coding-agent CLI. The attached harness stands next to lophn's own: a terminal tab running its command is recognised (name, icon, state dot, notifications), `<command> --gui` opens the chat screen for it, and it is listed where an agent's runtime is chosen. Its id for lophn is `plugin.<plugin id>.<contribution id>`.

Pick the shallowest depth that does the job:

| Depth | `gui` | Backend | Gives |
|---|---|---|---|
| 1. Terminal only | `null` | no | tab recognition, state and notifications through the CLI's hook |
| 2. Standard ACP | `{ "acp": { "command": [...], "dialect": false } }` | no | the chat screen for a CLI that speaks standard ACP over stdio; lophn runs the ACP side |
| 3. ACP with a dialect | `{ "acp": { "command": [...], "dialect": true } }` | yes, `host.harness.acp` | the same, plus functions that fix what is special about this CLI |
| 4. Own adapter | `{ "adapter": true }` | yes, `host.harness.register` | the whole chat contract written by you, for a CLI that does not speak ACP |

Try depth 2 first: it is only a declaration. Go deeper only for something the standard path gets wrong (tool titles, permission prompts, model lists, launch flags).

## Declaration

```json
{
  "kind": "harness",
  "id": "fake",
  "label": "Fake ACP",
  "icon": "icon.svg",
  "terminal": {
    "commands": ["fake-acp"],
    "process": {},
    "version_probe": null,
    "interrupt_keys": [],
    "skills": null,
    "hook": null,
    "events": {},
    "stdout": {},
    "session": { "id": [], "name": [], "resume": null }
  },
  "gui": { "acp": { "command": ["node", "./fake-acp.mjs"], "dialect": false } },
  "runtime": true
}
```

This is a working plugin: the declaration of a stand-in CLI that answers over ACP. `icon` (optional) is an `.svg` inside the plugin folder.

- `gui.acp.command`: argv that starts the ACP server; an argument that starts with `./` is a file in the plugin folder (as approved). The first element must be a program on the person's PATH (`node`, the CLI itself): files in a plugin have no executable bit.
- `runtime`: true when agents may run through this harness; it relies on a `gui`.
- Every `terminal` key is required (use the empty values above). Fields:
  - `commands`: executable names on PATH; the first is the TUI command (`<commands[0]> --gui` opens the chat).
  - `process`: how to recognise the CLI as the foreground process when its name differs: `names`, `versioned` (prefixes like `qodercli-1.2.3`), `packages` (path pieces of a node/bun script), `code` (a marker in `python -c`).
  - `version_probe`: `{ "argv": ["--version"] }` or null.
  - `interrupt_keys`: keys that cancel a running turn, `escape` and/or `ctrl-c`. Leave empty when the CLI reports interrupts through its hook.
  - `skills`: null, or where lophn puts skill copies for this CLI: `{ "user": ".my-cli/skills", "project": ".my-cli/skills" | null, "account_home": "MY_CLI_HOME" | null }`. `user` is relative to the person's home and `project` to a project folder; both end in `skills`. Use the CLI's own folder, not a shared one (`.agents/skills`) that other CLIs read too. `account_home` is the env var that moves the CLI's home; set it only when the CLI then reads `$MY_CLI_HOME/skills` instead of the `user` folder, else null. Paths stay inside the folder: no absolute path, no `..`.
  - `hook`: null, or where lophn installs its hook into the CLI's config (paths are relative to the person's home): `{ "format": "json", "path", "shape": "nested" | "flat" | "copilot" | "kiro" | "named", "timeout"?, "matchers"? }`, `{ "format": "jsonc", "path" }`, `{ "format": "toml_block", "path", "timeout", "matchers"? }`, `{ "format": "managed_json", "path", "settings", "timeout" }`, `{ "format": "yaml_hooks", "path", "allowlist", "timeout" }`, `{ "format": "script_dir", "path" }` or `{ "format": "plugin_file", "path" }`. With null, lophn still sees the CLI as the foreground process but gets no state.
  - `events`: the CLI's hook event name (exactly as it writes it) to a signal: `SessionStarted`, `TurnStarted`, `TurnEnded`, `PermissionRequested`, `PermissionResolved`, `SessionEnded`, `SessionNamed`, `ChildStarted`, `ChildEnded`. Empty with a null hook.
  - `stdout`: text the hook must print for an event (key `*` is every other event); mostly empty.
  - `session`: `id` and `name` are payload paths (dots for nesting) where the hook payload carries the CLI's session id and name; `resume` is the argv that reopens a session (`{id}` is replaced; null if it cannot), `prompt` the argv that starts the TUI with a first prompt (`{prompt}`).
- Declaration checks: `gui.acp.dialect: true` and `gui.adapter` need a `backend` in `plugin.json`; `gui: null` and `dialect: false` do not.

## Depth 3: dialect

```js
export default {
  activate(host) {
    host.harness.acp("fake", {
      dialect: {
        classifyToolCall(tool, cwd) { /* return the category, title, path, detail */ },
      },
    });
  },
};
```

`id` is the contribution id (not `plugin.<plugin>.<id>`). Calling it for a harness that was not declared with `dialect: true` throws, which is that contribution's failure. `dialect` is a partial override of the standard dialect; give only what you change. Members you can override (the others keep their standard value):

- Plain values: `clientInfo`, `clientCapabilities` (ACP capabilities lophn announces), `resumePreference` (`"resume"` or `"load"`), `loadReplayQuietPeriodMs`, `reactiveWakeups`, `reactiveTimers`, `withheldCommands` (slash commands to hide), `localCommands`, `childPollIntervalMs`.
- `buildLaunchSpec(rawArgs) => { args, env?, tuiRest, parsedFlags: { model?, effort?, mode? } }`: which flags go to the ACP server and which to the TUI.
- `buildTuiCommand({ sessionId, launchSpec, configs, legacyModels, changed }) => { command, args, env?, cwd? } | { reason }`: the launch values for continuing the chat as a TUI, or the reason the TUI cannot open yet.
- `classifySlashCommand(name, availableCommands) => "local" | "maintenance" | "conversational" | "withheld"`.
- `classifyToolCall(tool, cwd) => { category, title, path, detail, outlivesPrompt, subagent? }` with `tool` = `{ toolCallId, name, kind, title, args, locations }`.
- `normalizeToolOutput(tool, rawUpdate, cwd) => { output, diffDetail }`.
- `extractPermissionAction(params, call, cwd)`: turn a permission request into a `question` (options to pick) or an `approval` (subject, options, always-patterns, warnings).
- `isWarningChunk(text)` and `formatWarningText(text)`: lines the CLI mixes into its reply that should show as warnings.
- `parseConfigs(raw)`, `buildModelGroups(configs, legacyModels)`: the CLI's model and option lists.
- `formatMaintenanceOutput(command, context)`, `checkVersionWarning(agentVersion)`, `supportsMidTurnPromptSteer(agentVersion)`.
- Optional: `sessionExists(id)`, `readChildWork(parentId)`, `readChildTranscript(childId)`.

Develop with a recording: run the CLI once through ACP, keep its frames, and test the functions against them before asking the person to approve.

## Depth 4: own adapter

```js
host.harness.register("my-cli", {
  handoff: "restart",        // "restart": the CLI holds a session in one place at a time; "shared": GUI and TUI attach to one server
  catalogScope: "global",    // or "workspace": the model list depends on the folder
  capabilities: { sessions: true },   // sessions() and rewindPreview() exist
  async fetchCatalog({ cwd, spawn, signal }) { return { ok: true, value: { models: [], defaults: { model: null, options: {} } } }; },
  async start({ terminal, cwd, resume, forkFrom, args, carry, launch, member, env, session, spawn, clock, ids }) {
    // start the CLI with spawn(command, args, { cwd, env }); feed the chat with session.publish(update) and
    // read what the person types with session.onInput(listener)
    return { ok: true, value: { stop, tuiCommand, sessionId, running } };
  },
  async exitTui(terminal) {
    terminal.type("\x03"); // This example CLI quits with Ctrl+C.
    return { ok: true, value: undefined };
  },
});
```

- `start` returns a run: `stop()` (resolve when the process ended), `tuiCommand()` (the launch values `{ command, args, env?, cwd? }` or an explanation `{ reason }`), `sessionId()` (the CLI's own id or null), `running()` (`{ turn, tasks }`), and optionally `carry()`, `sessions()` (the CLI's earlier sessions, newest first: `{ id, title, updated_at }`), `rewindPreview(messageId)` (`{ files: [{ path, change: "create" | "update" | "delete" }] }`).
- For picker actions, use contract 4.5.0 or later. Set `capabilities: { sessions: true, sessionActions: true }`. In `sessions()`, include `actions: ["rename", "archive"]` with only the actions supported for each row. Return a `sessionAction(action)` method on the run. The request is `{ type: "rename", session, title }` or `{ type: "archive", session }`, where `session` is the row's CLI ID. Return `{ ok: true, value: null }` after the CLI saves the change. Use the CLI's archive operation and keep the transcript available for restoration. If a rename targets the currently open session, publish its updated title.
- `spawn(command, args, { cwd, env })` gives a process with `write`, `end`, `kill`, `onStdout`, `onStderr`, `onExit`, and an optional `startError` promise that resolves only if the CLI fails to start (`not_found` for missing commands, `unavailable` for execution failures). `terminal` (when present) has `id`, `cwd`, `state()`, `sessionId()`, `type(text)`, `onForegroundExit(listener)`, `writeImage({ name, data })`. Results use `{ ok: true, value }` or `{ ok: false, error: { code, message } }` with lophn's error codes (`invalid_input`, `not_found`, `forbidden`, `unauthorized`, `conflict`, `unavailable`, `internal`).
- Return TUI arguments as separate strings and pass connection credentials in `env`. The launcher adds `env` only to its child and inherits the shell's cwd if `cwd` is omitted. Keep `tuiCommand()` free of side effects. lophn reads it during updates and before and after `stop()`.
- Implement `exitTui` for directly launched TUIs. Use a documented quit input that also leaves the shell open if it arrives after the TUI exits. Ctrl+D can close the shell. lophn waits for foreground exit before launching the next process and manages its own launcher children separately.
- The chat is driven through ACP update objects (message chunks, tool started and ended, approvals and questions opened and closed, session changes, plan, tasks) and input objects (`send`, `stop`, `retry`, `answer`, approval decisions; they carry no session, the `run` names the tab). Those shapes are the same as the ones lophn's own chat uses and are large; they are part of the contract. Use depth 4 only for a CLI that cannot speak ACP, and say so to the person.

## Trying it

1. Write the plugin, `lophn plugin reload <id>`, ask the person to approve.
2. In a terminal tab the person types `<command> --gui` (or runs the CLI and toggles the GUI) to open the chat.
3. Read `lophn plugin failures <id>` and `lophn plugin logs <id>`. Failures of a harness carry `place` `harness:<contribution id>`; a backend that stops detaches the harness, and its open chats show the turn as ended with "plugin <id> stopped".
- The CLI must be installed on this computer. A harness plugin is useful only on computers that have the CLI.
