export const workflow = {
  "workflow.label.export-added": "Also sent: {names}",
  "workflow.label.export-environment":
    "{count, plural, one {# line depends} other {# lines depend}} on this computer. The agent there will be asked to check {count, plural, one {it} other {them}}.",
  "workflow.label.export-not-found": "Not found on this computer: {names}",
  "workflow.label.export-other-path":
    "Goes another way (apps arrive with their release): {names}",
  "workflow.button.ask-lophn": "Ask lophn for a workflow",
  "workflow.button.delete": "Delete",
  "workflow.button.export": "Export",
  "workflow.button.export-machine": "Export to other machine…",
  "workflow.button.more": "More actions for {name}",
  "workflow.button.rename": "Rename",
  "workflow.dialog.delete-text":
    "This deletes the workflow folder, stops any running runs, and removes jobs that start it.",
  "workflow.dialog.delete-title": "Delete {name}?",
  "workflow.dialog.export-denied":
    "Allow controlling {machine} for this computer (Settings › My computers) to export there.",
  "workflow.dialog.export-done":
    "Exported {name} to {machine} ({count, plural, one {# file} other {# files}}).",
  "workflow.dialog.export-done-staged":
    "Sent {count, plural, one {# item} other {# items}} to {machine}. Review and apply in Settings › My computers there.",
  "workflow.dialog.export-done-held":
    "Sent {count, plural, one {# item} other {# items}} to {machine}. Held at your hub and will arrive when {machine} wakes up.",
  "workflow.dialog.export-empty-machines":
    "No other paired computers are available.",
  "workflow.dialog.export-empty-projects":
    "No active projects on this computer.",
  "workflow.dialog.export-loading-projects": "Loading projects…",
  "workflow.dialog.export-machine-label": "Computer",
  "workflow.dialog.export-machine-online": "{name} · Online (right now)",
  "workflow.dialog.export-machine-offline":
    "{name} · Offline (delivered when awake)",
  "workflow.dialog.export-name-label": "Workflow name",
  "workflow.dialog.export-note-label": "Note (optional)",
  "workflow.dialog.export-note-placeholder":
    "Context for reviewing on the other computer",
  "workflow.dialog.export-staged-note":
    "Sent as staged settings. Review and apply in Settings › My computers on the other computer. Offline computers receive it via your hub when they wake up.",
  "workflow.dialog.export-include-permissions":
    "Also include this computer's permission rules",
  "workflow.dialog.export-extra-label": "Additional items (optional)",
  "workflow.dialog.export-extra-id-placeholder":
    "Item ID (e.g. reviewer, deploy)",
  "workflow.dialog.export-extra-add": "Add",
  "workflow.dialog.export-overwrite-label":
    "Overwrite if a workflow with this name already exists",
  "workflow.dialog.export-project-label": "Project",
  "workflow.dialog.export-title": "Export {name}",
  "workflow.dialog.rename-label": "New name",
  "workflow.dialog.rename-title": "Rename {name}",
  "workflow.error.delete-failed": "{name} wasn't deleted. Try again.",
  "workflow.error.export-conflict":
    "A workflow named {name} already exists on {machine}. Check overwrite to replace it.",
  "workflow.error.export-failed": "Couldn't export {name}. Try again.",
  "workflow.error.export-projects-failed":
    "Couldn't load projects from {machine}.",
  "workflow.error.export-too-large":
    "Couldn't export {name}: it exceeds the size limit.",
  "workflow.error.export-too-many-files":
    "Couldn't export {name}: it has too many files.",
  "workflow.error.rename-conflict": "A workflow named {name} already exists.",
  "workflow.error.rename-failed": "Couldn't rename {name}. Try again.",
  "workflow.error.rename-invalid":
    "Use lowercase letters, numbers, and hyphens, starting with a letter.",
  "workflow.label.this-computer": "{name} (this computer)",
  "workflow.button.open-playbook": "Playbook",
  "workflow.button.refresh": "Refresh",
  "workflow.button.resume": "Resume",
  "workflow.button.resume-latest": "Resume with updated code",
  "workflow.button.retry": "Retry",
  "workflow.heading.runs": "Runs",
  "workflow.heading.progress": "Progress",
  "workflow.label.state-idle": "Idle",
  "workflow.coordinator.runtime-missing":
    "Selected runtime unavailable. Choose another.",
  "workflow.coordinator.start": "Start",
  "workflow.coordinator.label": "Coordinator",
  "workflow.coordinator.choose-runtime": "Let coordinator choose",
  "workflow.coordinator.save-unavailable":
    "Couldn't save the coordinator. Try again.",
  "workflow.coordinator.open": "Open conversation",
  "workflow.coordinator.children": "{count} agents working",
  "workflow.coordinator.note":
    "Starting opens a conversation with {agent}. It coordinates the work and you can talk to it there.",
  "workflow.coordinator.note-label": "Anything to add (optional)",
  "workflow.coordinator.start-failed":
    "Couldn't start the workflow. Try again.",
  "workflow.coordinator.start-not-found":
    "Couldn't start the workflow. Refresh it and check the selected coordinator.",
  "workflow.coordinator.start-conflict":
    "Couldn't start the workflow. Refresh it and check its definition.",
  "workflow.coordinator.start-forbidden":
    "You don't have permission to start this workflow.",
  "workflow.empty.instances":
    "No runs yet. Describe what the first one should work on and start it.",
  "workflow.empty.not-found": "This workflow isn't in the project anymore.",
  "workflow.empty.sidebar":
    "No workflows yet. Ask an agent in this project to write one.",
  "workflow.heading.list": "Workflows",
  "workflow.label.input-required": "{label} *",
  "workflow.label.invalid": "Has errors",
  "workflow.label.kind": "Workflow",
  "workflow.label.list-target": "workflows",
  "workflow.label.new-run": "New run",
  "workflow.label.note-stopped": "Stopped by you",
  "workflow.label.sidebar-tab": "Workflows",
  "workflow.label.started-at": "Started {when}",
  "workflow.label.state-blocked": "Blocked",
  "workflow.label.state-ended": "Ended",
  "workflow.label.state-human": "Your turn",
  "workflow.label.state-running": "Running",
  "workflow.label.target": "this workflow",
  "workflow.note.blocked-resume-hint":
    "Resume to replay from saved checkpoints, or resume with updated code to apply the latest flow changes.",
  "workflow.note.blocked-retry-hint":
    "Retry to continue in the same session, or open the session to guide the agent.",
  "workflow.placeholder.input-agent": "Agent name",
  "workflow.placeholder.input-path-any": "Path to file or folder",
  "workflow.placeholder.input-path-dir": "Path to folder",
  "workflow.placeholder.input-path-file": "Path to file",
  "workflow.placeholder.input-project": "Project name or id",
  "workflow.placeholder.input-select": "Choose an option",
  "workflow.placeholder.input-select-agent": "Choose an agent",
  "workflow.heading.inspect-workflow": "Inspect workflow",
  "workflow.heading.inputs": "Inputs",
  "workflow.heading.participants": "Participants",
  "workflow.label.run-options": "Participants & run options",
  "workflow.label.start-at-step": "Start at step",
  "workflow.title.save-workflow-failed": "Couldn't save {workflow}",
  "workflow.heading.worktrees": "Git worktree",
} as const;
