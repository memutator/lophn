# Read contacts from the agent protocol skill

Breaking: yes
Areas: agent, project

Open the protocol skill's `contacts.md` or run `lophn agent list` in a coding
harness to see actionable contacts. lophn stops writing generated project
contact files. Existing contact labels and notes carry over.

Update lophn on both computers. In Settings › My computers on the receiving
computer, enable **Allow controlling this computer** for the sender before
looking up its agents or spawning a session there.

## Instruction diff

Replace any workspace instructions that point to the old generated file with
the protocol skill's contacts guide. The `lophn-computers` skill also documents
the required receiver grant.

```diff
@@ -47,3 +47,3 @@
 
-- `spawn <agent>` opens a new session of that agent as your child and gives it the work (`--body`, repeat `--image <path>`). The handle comes from `lophn agent list` or the contacts file below. `--workspace '{"project":"name"}'` (or `{"app":"slug"}`, `{"home":true}`) opens it somewhere else; without it, in your own workspace.
+- `spawn <agent>` opens a new session of that agent as your child and gives it the work (`--body`, repeat `--image <path>`). The handle comes from `lophn agent list` or the Contacts guide below. `--workspace '{"project":"name"}'` (or `{"app":"slug"}`, `{"home":true}`) opens it somewhere else; without it, in your own workspace.
 - `message <session>` talks to a live session you can reach. To your child, its final message of that turn comes back to you by itself. To your parent or a sibling, no answer comes back by itself; say so in the body if you want one.
@@ -86,5 +86,5 @@
 
-## The contacts file
+## Contacts and other computers
 
-Where lophn works in a folder (a project folder, a lophn worktree, an app's source), it keeps a file `.lophn/generated/contacts.md` there. It lists the lophn agents and coding agents you can call from that place: handle, name, what it does, and the `lophn spawn` line to call it. Read it to pick a handle without running `agent list`. lophn writes it and rewrites it when agents change: do not edit it, and do not commit your own changes to it. It lists agents, not sessions: live sessions are in `lophn session list`. For contacts imported from another workspace on this computer, use the full spawn line including its `--workspace` argument. The call follows the usual workspace call policy.
+Before picking an agent from your contacts or handing work to another computer, read `skill.read({ name: "lophn-agent-protocol", path: "contacts.md" })`. In a coding harness, open `contacts.md` next to this file and run the commands there. The guide covers how to list and call agents on another computer and which permission the receiving computer checks.
 
```
