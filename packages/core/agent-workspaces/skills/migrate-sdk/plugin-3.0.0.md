# plugin contract 3.0.0

Previous: 2.1.0
Breaking: yes. Plugins on earlier versions stay off until migrated and approved again.

Return a launch value from an adapter's `tuiCommand()` or a dialect's `buildTuiCommand()`. Put each argument in its own array element. Pass connection credentials in `env`, which the launcher applies to the TUI child process. Return `{ reason: "…" }` when there is no TUI to launch. Keep the function free of side effects so the host can read it before stopping a session and again after stopping it.

Before

```js
tuiCommand() {
  return `my-cli --resume '${sessionId}'`;
}
```

After

```js
tuiCommand() {
  if (sessionId === null) return { reason: "Start a conversation before switching to terminal view." };
  return { command: "my-cli", args: ["--resume", sessionId] };
}
```

Use a documented quit input with `terminal.type(...)` in `exitTui` for a directly launched TUI. Choose input that leaves the shell open if it arrives after the TUI exits. For example, use `terminal.type("\x03")` if your CLI quits with Ctrl+C. Ctrl+D can close the shell. The host confirms foreground exit before launching the next process and manages its own launcher children separately. For a backend that sends wire messages directly, put the launch value or reason in `harness.run.tui_command` and use `harness.terminal_type` to send the exit input.

After migrating the harness code, set `"contract": "3.0.0"` in `plugin.json`. Plugins with a standard ACP declaration and plugins without harness code can update the version directly. Reload the plugin and ask the person to approve its updated folder in Settings › Plugins.

## Instruction diff

Use these authoring instructions when updating the plugin.

````diff
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "2.0.0",
+  "contract": "3.0.0",
--- a/packages/core/agent-workspaces/skills/write-plugin/harness.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/harness.md
@@ -74 +74 @@ export default {
-- `buildTuiCommand({ sessionId, launchSpec, configs, legacyModels, changed }) => string`: the line typed in the terminal to continue the chat as a TUI.
+- `buildTuiCommand({ sessionId, launchSpec, configs, legacyModels, changed }) => { command, args, env?, cwd? } | { reason }`: the launch values for continuing the chat as a TUI, or the reason the TUI cannot open yet.
@@ -99 +99,4 @@ host.harness.register("my-cli", {
-  async exitTui(terminal) { return { ok: true, value: undefined }; },
+  async exitTui(terminal) {
+    terminal.type("\x03"); // This example CLI quits with Ctrl+C.
+    return { ok: true, value: undefined };
+  },
@@ -103,2 +106,4 @@ host.harness.register("my-cli", {
-- `start` returns a run: `stop()` (resolve when the process ended), `tuiCommand()` (the terminal line that continues this session), `sessionId()` (the CLI's own id or null), `running()` (`{ turn, tasks }`), and optionally `carry()`, `sessions()` (the CLI's earlier sessions, newest first: `{ id, title, updated_at }`), `rewindPreview(messageId)` (`{ files: [{ path, change: "create" | "update" | "delete" }] }`).
-- `spawn(command, args, { cwd, env })` gives a process with `write`, `end`, `kill`, `onStdout`, `onStderr`, `onExit`. `terminal` (when not null) has `id`, `cwd`, `state()`, `sessionId()`, `type(text)`, `signal(...)`, `onForegroundExit(listener)`, `writeImage({ name, data })`. Results use `{ ok: true, value }` or `{ ok: false, error: { code, message } }` with lophn's error codes (`invalid_input`, `not_found`, `forbidden`, `unauthorized`, `conflict`, `unavailable`, `internal`).
+- `start` returns a run: `stop()` (resolve when the process ended), `tuiCommand()` (the launch values `{ command, args, env?, cwd? }` or an explanation `{ reason }`), `sessionId()` (the CLI's own id or null), `running()` (`{ turn, tasks }`), and optionally `carry()`, `sessions()` (the CLI's earlier sessions, newest first: `{ id, title, updated_at }`), `rewindPreview(messageId)` (`{ files: [{ path, change: "create" | "update" | "delete" }] }`).
+- `spawn(command, args, { cwd, env })` gives a process with `write`, `end`, `kill`, `onStdout`, `onStderr`, `onExit`, and an optional `startError` promise that resolves only if the CLI fails to start (`not_found` for missing commands, `unavailable` for execution failures). `terminal` (when present) has `id`, `cwd`, `state()`, `sessionId()`, `type(text)`, `onForegroundExit(listener)`, `writeImage({ name, data })`. Results use `{ ok: true, value }` or `{ ok: false, error: { code, message } }` with lophn's error codes (`invalid_input`, `not_found`, `forbidden`, `unauthorized`, `conflict`, `unavailable`, `internal`).
+- Return TUI arguments as separate strings and pass connection credentials in `env`. The launcher adds `env` only to its child and inherits the shell's cwd if `cwd` is omitted. Keep `tuiCommand()` free of side effects. lophn reads it during updates and before and after `stop()`.
+- Implement `exitTui` for directly launched TUIs. Use a documented quit input that also leaves the shell open if it arrives after the TUI exits. Ctrl+D can close the shell. lophn waits for foreground exit before launching the next process and manages its own launcher children separately.
````
