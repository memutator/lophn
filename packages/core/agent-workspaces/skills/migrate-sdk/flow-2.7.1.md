# @lophn/flow 2.7.1

Previous: 2.7.0
Breaking: no

Workspace contacts can include agents from other workspaces on the same computer. Use the full spawn command printed for the contact, including its workspace.

Nothing is required of an existing flow. Its current pin still works.

## Instruction diff

When a contact lists a source workspace, keep that workspace argument in the call.

```diff
@@ -90 +90 @@ lophn agent card reviewer
-Where lophn works in a folder (a project folder, a lophn worktree, an app's source), it keeps a file `.lophn/contacts.md` there. It lists the lophn agents and coding agents you can call from that place: handle, name, what it does, and the `lophn spawn` line to call it. Read it to pick a handle without running `agent list`. lophn writes it and rewrites it when agents change: do not edit it, and do not commit your own changes to it. It lists agents, not sessions: live sessions are in `lophn session list`. A handle that is not in your workspace, or is not on this computer, answers `not_found`.
+Where lophn works in a folder (a project folder, a lophn worktree, an app's source), it keeps a file `.lophn/contacts.md` there. It lists the lophn agents and coding agents you can call from that place: handle, name, what it does, and the `lophn spawn` line to call it. Read it to pick a handle without running `agent list`. lophn writes it and rewrites it when agents change: do not edit it, and do not commit your own changes to it. It lists agents, not sessions: live sessions are in `lophn session list`. For contacts imported from another workspace on this computer, use the full spawn line including its `--workspace` argument. The call follows the usual workspace call policy.
@@ -207 +207 @@ if (!draft.ok) {
-`@lophn/flow` (v2.7.0) exports:
+`@lophn/flow` (v2.7.1) exports:
```
