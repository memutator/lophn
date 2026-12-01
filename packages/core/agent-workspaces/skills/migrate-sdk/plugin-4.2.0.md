# plugin contract 4.2.0

Previous: 4.1.0
Breaking: no. A 4.1 plugin loads as it is.

The input objects lophn gives a harness chat (`send`, `stop`, `retry`, `answer`, approval decisions, and the rest) no longer carry a `session` field. A harness chat is one terminal tab and the `run` of the message already names it, so there is nothing for the plugin to look up. A plugin that read `input.session` finds `undefined`: drop that read and use the `run` you were given. Nothing else about the objects changed.

```js
// before
host.on("harness.input", ({ run, input }) => handle(runs.get(run), input, input.session));
// after
host.on("harness.input", ({ run, input }) => handle(runs.get(run), input));
```

The `env` lophn adds to a harness run no longer has `LOPHN_SESSION_ID=term:<tab>`. A terminal tab's processes carry `LOPHN_TERMINAL=<tab>` instead. Pass `env` on to the CLI as before.

## Instruction diff

Declare contract 4.2.0 in a new plugin. Do not read `input.session` of a harness input.

```diff
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -46,3 +46,3 @@
   "description": "Counts finished turns per session and blocks one shell command.",
-  "contract": "4.1.0",
+  "contract": "4.2.0",
--- a/packages/core/agent-workspaces/skills/write-plugin/harness.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/harness.md
@@ -110 +110 @@
-... and input objects (`send`, `stop`, `retry`, `answer`, approval decisions). ...
+... and input objects (`send`, `stop`, `retry`, `answer`, approval decisions; they carry no session, the `run` names the tab). ...
```
