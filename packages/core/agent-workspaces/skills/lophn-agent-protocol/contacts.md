# Agent contacts

## This computer

Reading this guide with `skill.read` returns the current workspace's agents and
the contacts the person added to it. In a coding harness, run `lophn agent list`
for the same lists. Entries under `contacts` include the current handle, the
workspace to pass to `--workspace`, and any label or note the person saved.
Use both the handle and workspace when spawning a contact. The person manages
these entries in Agents › Contacts.

## Another computer

Run `lophn machine computers` to get its name or machine id. The receiving
computer must grant the sending computer **Allow controlling this computer**
in Settings › My computers before it shares agent contacts or starts a new
agent session. If it refuses the read, ask the person who controls that
computer to grant access. Pairing alone does not grant it.

```sh
lophn agent list --on <computer> --workspace '{"home":true}'
lophn agent card <handle> --on <computer> --workspace '{"home":true}'
lophn spawn <handle> --on <computer> --workspace '{"home":true}' --body "<work>"
```

Omit `--workspace` to use the equivalent of your current workspace there. For
another project use `{"project":"<pri_ id>"}`. For an app use
`{"app":"<slug>"}`. Each remote list entry gives the `spawn` address, with
`agent`, `on`, and `workspace`. Use the same address to read the card and
spawn the agent. Use `lophn session list` for live sessions you can message.

The other computer must be online to return contacts. If you already have the
address, a spawn can queue while the other computer is offline. The receiving
computer checks permission when the call arrives and again before starting a
held call. Replies and cancellation of existing calls keep working. A child
started across computers is a leaf and cannot delegate to a third computer.
