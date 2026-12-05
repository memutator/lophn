// Settings › My computers (sync, app policies, transfers, staged settings, and folders).
export const settingsSync = {
  "settings-sync.label.tab": "My computers",
  "settings-sync.intro":
    "How your apps' files reach your other computers. lophn picks the way by itself: a direct connection, your hub, your phone carrying them, or a folder your computers all see.",
  "settings-sync.heading.folders": "Sync folders",
  "settings-sync.heading.computers": "Computers",
  "settings-sync.heading.apps": "App data sync",
  "settings-sync.heading.available": "Available from other computers",
  "settings-sync.heading.transfers": "Received & sent files",
  "settings-sync.heading.staged": "Staged settings & workflows",
  "settings-sync.label.shared": "Folder all my computers see",
  "settings-sync.note.shared-empty":
    "Not set. Pick a folder that Google Drive or Syncthing moves between your computers, or a disk both systems of a dual boot see. You can also ask lophn to set one up.",
  "settings-sync.note.shared-set":
    "Each computer puts the files it carries here and takes in the others' after checking their signatures.",
  "settings-sync.note.named-empty":
    "No named folders. An app can keep its data in one so other tools can move it.",
  "settings-sync.button.choose": "Choose…",
  "settings-sync.button.edit": "Edit",
  "settings-sync.button.remove": "Remove",
  "settings-sync.button.add": "Add a folder",
  "settings-sync.button.open-remote": "Open My computers",
  "settings-sync.button.open-inbox": "Open inbox",
  "settings-sync.button.clear-transfer": "Clear",
  "settings-sync.button.apply-held": "Apply held",
  "settings-sync.button.discard-held": "Discard held",
  "settings-sync.button.staged-apply": "Apply",
  "settings-sync.button.staged-dismiss": "Dismiss",
  "settings-sync.label.folder-name": "Name",
  "settings-sync.label.folder-path": "Folder",
  "settings-sync.state.missing": "Folder not found",
  "settings-sync.state.not-writable": "Can't write to this folder",
  "settings-sync.warning.plain":
    "lophn writes your apps' data into this folder as plain files. If a tool such as Google Drive uploads it, the files go up unencrypted.",
  "settings-sync.warning.duplicate-machine":
    "Sync is paused for this computer because two entries in your devices share its machine ID. Remove the duplicate in Settings › My computers.",
  "settings-sync.warning.held-changes":
    "{count, plural, one {# held change} other {# held changes}}",
  "settings-sync.warning.staged-permissions":
    "Includes permission rules or locked settings",
  "settings-sync.error.load-failed": "Couldn't read the sync settings.",
  "settings-sync.error.held-failed":
    "Couldn't resolve held changes. Try again.",
  "settings-sync.error.staged-confirm-required":
    "Confirm the permission rules checkbox before applying.",
  "settings-sync.error.staged-failed":
    "Couldn't update the staged settings. Try again.",
  "settings-sync.label.this-computer": "This computer",
  "settings-sync.note.no-other-computers":
    "No other computers yet. Add one above.",
  "settings-sync.note.remote-off":
    "Turn on connections above to connect your computers.",
  "settings-sync.note.received":
    "Last files received {via, select, link {over the connection} phone {via your phone} other {via the shared folder}}, {time}",
  "settings-sync.label.destination-computers": "all my computers",
  "settings-sync.label.policy-computers": "My computers",
  "settings-sync.label.policy-local": "This computer only",
  "settings-sync.label.policy-mixed": "Mixed",
  "settings-sync.label.override-default": "Default",
  "settings-sync.label.override-computers": "My computers",
  "settings-sync.label.override-local": "This computer only",
  "settings-sync.label.override-label": "Sync policy for {app}",
  "settings-sync.note.conflict-keep-both": "Conflicts: Keep both",
  "settings-sync.note.syncs-to": "Syncs to {folder}",
  "settings-sync.note.synced": "Last synced {time}",
  "settings-sync.note.never-synced": "Never synced",
  "settings-sync.note.apps-empty": "No apps installed on this computer yet.",
  "settings-sync.note.available-empty":
    "Nothing to install. An app shows up here when another computer shares it and it is not on this computer yet.",
  "settings-sync.note.available-from": "From {machine}",
  "settings-sync.note.transfers-empty":
    "No file transfers yet. Send files with lophn send or attach them to a handoff.",
  "settings-sync.label.transfer-from": "From {computer}",
  "settings-sync.label.transfer-to": "To {computer}",
  "settings-sync.state.transfer-queued": "Waiting to deliver",
  "settings-sync.state.transfer-held": "Target offline · @{hub} picks it up",
  "settings-sync.state.transfer-held-generic":
    "Target offline · a hub picks it up",
  "settings-sync.state.transfer-at-hub-all":
    "All {total} files at @{hub} · safe to turn this computer off",
  "settings-sync.state.transfer-at-hub-partial":
    "@{hub} has {held} of {total} files · keep this computer on",
  "settings-sync.state.transfer-delivered": "Delivered",
  "settings-sync.state.transfer-expired": "Expired",
  "settings-sync.state.transfer-failed": "Failed",
  "settings-sync.note.executable-stripped": "Executable bit stripped",
  "settings-sync.note.staged-empty":
    "No staged settings or workflows waiting to be reviewed.",
  "settings-sync.label.staged-from": "From {computer} · {time}",
  "settings-sync.label.staged-kind-agent": "Agent",
  "settings-sync.label.staged-kind-skill": "Skill",
  "settings-sync.label.staged-kind-project_command": "Project command",
  "settings-sync.label.staged-kind-permission_rules": "Permission rules",
  "settings-sync.label.staged-kind-workflow": "Workflow",
  "settings-sync.label.staged-files":
    "{count, plural, one {# file} other {# files}}",
  "settings-sync.label.staged-confirm-permissions":
    "I reviewed the permission rules and locked settings and want to apply them on this computer",
  "settings-sync.label.staged-overwrite":
    "Overwrite existing items with the same name",
  "settings-sync.note.staged-applied":
    "Applied {applied, plural, one {# item} other {# items}}.",
  "settings-sync.note.staged-applied-conflicts":
    "Applied {applied, number}, skipped {skipped, number} existing. Check overwrite to replace.",
  "settings-sync.label.attachments-count":
    "{count, plural, one {# file attached} other {# files attached}}",
  "settings-sync.label.attachment-inbox": "inbox/{transfer}/{path}",
  "settings-sync.button.open-transfers-modal": "Send or review transfers…",
  "settings-sync.button.place-in-project": "Place in project…",
  "settings-sync.button.place-confirm": "Place files",
  "settings-sync.heading.advanced": "Advanced network & sync folders",
  "settings-sync.note.advanced-summary":
    "Custom port, fallback relay URL, terminal clipboard, manual addresses, and named sync folders",
  "settings-sync.state.custodian-ready-hub":
    "Held at Hub @{name} ({held}/{total}) · safe to turn this computer off",
  "settings-sync.state.custodian-partial-hub":
    "Hub @{name} has {held} of {total} files · keep this computer on",
  "settings-sync.state.custodian-ready-phone":
    "Held on phone {name} ({held}/{total}) · safe to turn off or reboot",
  "settings-sync.state.custodian-partial-phone":
    "Phone {name} has {held} of {total} files · keep this computer on",
  "settings-sync.state.custodian-ready-folder":
    "Mirrored in shared folder {name} ({held}/{total}) · safe to turn off or reboot",
  "settings-sync.state.custodian-partial-folder":
    "Shared folder {name} has {held} of {total} files",
  "transfers.nav.button": "Transfers",
  "transfers.modal.title": "Transfers",
  "transfers.tab.send": "Send",
  "transfers.tab.received": "Received",
  "transfers.tab.received-count": "Received ({count, number})",
  "transfers.tab.sent": "Sent",
  "transfers.field.to-computer": "To",
  "transfers.field.what": "What to send",
  "transfers.mode.files": "Files",
  "transfers.mode.setup": "Agents & workflows",
  "transfers.field.target-project": "Suggested project",
  "transfers.field.target-project-none": "None (keep in inbox)",
  "transfers.field.suggested-path": "Subfolder",
  "transfers.placeholder.suggested-path": "docs/incoming",
  "transfers.field.note": "Note (optional)",
  "transfers.placeholder.note": "Context for the receiving computer…",
  "transfers.files.drop-hint": "Drop files here",
  "transfers.files.pick-files": "Choose files…",
  "transfers.files.pick-folder": "Choose folder…",
  "transfers.files.remove": "Remove {name}",
  "transfers.files.where-show": "Suggest where it goes…",
  "transfers.button.send-files":
    "{count, plural, =0 {Send} one {Send # file} other {Send # files}}",
  "transfers.button.send-setup":
    "{count, plural, =0 {Share} one {Share # item} other {Share # items}}",
  "transfers.setup.project-scope": "From project",
  "transfers.setup.project-none": "No project (agents & skills only)",
  "transfers.setup.nothing": "Nothing to share on this computer yet.",
  "transfers.setup.auto-included": "Needed by a workflow",
  "transfers.setup.auto-summary": "Included automatically: {names}",
  "transfers.status.sent-files":
    "Queued {count, plural, one {# file} other {# files}} for {computer}.",
  "transfers.status.sent-setup":
    "Queued {count, plural, one {# item} other {# items}} for {computer}. Apply them from Transfers › Received there.",
  "transfers.error.file-path-unavailable":
    "Could not read where that file is on disk. Use Choose files… instead.",
  "transfers.error.send-failed": "Could not send: {message}",
  "transfers.received.empty":
    "Nothing received yet. Files and settings other computers send here show up in this list.",
  "transfers.received.files-from":
    "{count, plural, one {# file} other {# files}} from {computer}",
  "transfers.received.setup-from":
    "{count, plural, one {# item} other {# items}} from {computer}",
  "transfers.received.suggested": "Suggested place: {where}",
  "transfers.sent.empty": "Nothing sent yet.",
  "transfers.sent.to":
    "{count, plural, one {# file} other {# files}} to {computer}",
  "transfers.button.go-send": "Send something",
  "transfers.button.open-folder": "Open folder",
  "transfers.button.clear": "Clear {name}",
  "transfers.place.project": "Project",
  "transfers.place.subdir": "Subfolder (optional)",
  "transfers.place.overwrite": "Overwrite existing files",
  "transfers.place.move": "Remove from inbox after placing",
  "transfers.place.done":
    "Placed {count, plural, one {# file} other {# files}} into {dir}.",
  "transfers.place.conflict":
    "A file already exists there. Check Overwrite to replace it.",
  "transfers.place.failed": "Could not place files: {message}",
  "transfers.hint.target-project": "Suggested project: {project}",
  "transfers.hint.suggested-path": "Suggested path: {path}",
  "transfers.card.heading": "File transfer to {computer}",
  "transfers.card.sending": "Sending files…",
  "transfers.card.open-modal": "Open Transfers",
} as const;
