# plugin contract 4.0.0

Previous: 3.1.0
Breaking: yes. Plugins on earlier versions stay off until migrated and approved again.

A harness declaration's `terminal.skill_dir` is replaced by `terminal.skills`. Where lophn puts skill copies now depends on the scope (the person's home or a project folder) and on the account, so one path is not enough.

Before

```json
"skill_dir": null
```

or, for a CLI that reads skills from a folder under the person's home:

```json
"skill_dir": ".my-cli/skills"
```

After

```json
"skills": null
```

or

```json
"skills": { "user": ".my-cli/skills", "project": ".my-cli/skills", "account_home": null }
```

- `user` is relative to the person's home and `project` is relative to a project folder. Both end in `skills`. Use the CLI's own folder. Use a folder that other CLIs also read (such as `.agents/skills`) only when the CLI has none of its own.
- `project` is `null` when the CLI cannot read skills from a project folder.
- `account_home` is the name of the environment variable that moves the CLI's home, for example `MY_CLI_HOME`. Set it only when the CLI then reads `$MY_CLI_HOME/skills` instead of the `user` folder. Otherwise use `null`.
- Paths stay inside the folder: no absolute path and no `..`. A harness that breaks this does not load.
- Use `"skills": null` if the CLI has no skill folder or you do not want lophn to place skills for it. Every `terminal` key is still required.

After migrating the declaration, set `"contract": "4.0.0"` in `plugin.json`. Reload the plugin and ask the person to approve its updated folder in Settings > Plugins.

## Instruction diff

Use these authoring instructions when updating the plugin.

````diff
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@ If the plugin is not for a Home session to test (a harness, a hook), say what th
-  "contract": "3.0.0",
+  "contract": "4.0.0",
--- a/packages/core/agent-workspaces/skills/write-plugin/harness.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/harness.md
@@ -29 +29 @@ Try depth 2 first: it is only a declaration. Go deeper only for something the st
-    "skill_dir": null,
+    "skills": null,
@@ -49 +49 @@ This is a working plugin: the declaration of a stand-in CLI that answers over AC
-  - `skill_dir`: null.
+  - `skills`: null, or where lophn puts skill copies for this CLI: `{ "user": ".my-cli/skills", "project": ".my-cli/skills" | null, "account_home": "MY_CLI_HOME" | null }`. `user` is relative to the person's home and `project` to a project folder; both end in `skills`. Use the CLI's own folder, not a shared one (`.agents/skills`) that other CLIs read too. `account_home` is the env var that moves the CLI's home; set it only when the CLI then reads `$MY_CLI_HOME/skills` instead of the `user` folder, else null. Paths stay inside the folder: no absolute path, no `..`.
````
