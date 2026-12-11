# Choose workflow participant runtimes at Start

Breaking: no
Areas: workflow, project, agent

List the handles a playbook calls directly under `agents` in `workflow.yaml`.
An agent selected through a visible `type: agent` field is also available for
runtime selection. When there are multiple runtimes, leave the Start field on
**Let coordinator choose** or pick a runtime for this run. A choice made by
the person takes precedence when the workflow team opens that agent in the
workflow project. Otherwise the coordinator can read the agent card and pass
`--harness-choice <key>` to a local `lophn spawn`.

## Instruction diff

When adding runtime selection to an existing playbook, declare its fixed
participant handles in `workflow.yaml`. Use `lophn agent card` to read runtime
options when the person leaves the choice to the coordinator.

```diff
@@ -40,2 +40,3 @@ startable.
 coordinator: claude
+agents: [reviewer]
 inputs:
@@ -60,2 +61,9 @@ inputs:
   call agents: only its shell can run `lophn spawn` from a script.
+- `agents`: optional list of handles the playbook uses directly. The Start
+  form offers a runtime choice for each listed agent and each agent selected
+  in an `agent` input that has multiple runtimes. A runtime picked by the
+  person takes precedence for local `lophn spawn` calls from the workflow
+  team in the workflow project. Otherwise the coordinator reads
+  `lophn agent card <agent>` and can pass a registered key to
+  `lophn spawn <agent> --harness-choice <key> --body <text>`.
 - `inputs`: optional map from key (1-63 chars) to a form field
```
