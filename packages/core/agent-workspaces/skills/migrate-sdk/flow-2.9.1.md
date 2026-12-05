# @lophn/flow 2.9.1

Previous: 2.9.0
Breaking: no

Read workspace contacts from `.lophn/generated/contacts.md`. Git ignores the generated contacts. Existing flows can keep their current SDK pin.

## Instruction diff

Use the generated contacts path when looking up agents in a workspace.

```diff
@@ -90 +90 @@ lophn agent card reviewer
-Where lophn works in a folder (a project folder, a lophn worktree, an app's source), it keeps a file `.lophn/contacts.md` there. It lists the lophn agents and coding agents you can call from that place: handle, name, what it does, and the `lophn spawn` line to call it. Read it to pick a handle without running `agent list`. lophn writes it and rewrites it when agents change: do not edit it, and do not commit your own changes to it. It lists agents, not sessions: live sessions are in `lophn session list`. For contacts imported from another workspace on this computer, use the full spawn line including its `--workspace` argument. The call follows the usual workspace call policy.
+Where lophn works in a folder (a project folder, a lophn worktree, an app's source), it keeps a file `.lophn/generated/contacts.md` there. It lists the lophn agents and coding agents you can call from that place: handle, name, what it does, and the `lophn spawn` line to call it. Read it to pick a handle without running `agent list`. lophn writes it and rewrites it when agents change: do not edit it, and do not commit your own changes to it. It lists agents, not sessions: live sessions are in `lophn session list`. For contacts imported from another workspace on this computer, use the full spawn line including its `--workspace` argument. The call follows the usual workspace call policy.
@@ -193 +193 @@ if (approved.ok) {
-`@lophn/flow` (v2.9.0) exports:
+`@lophn/flow` (v2.9.1) exports:
```
