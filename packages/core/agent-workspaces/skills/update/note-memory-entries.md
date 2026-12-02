# Memory is a list of notes with ids

Breaking: no
Areas: agent, project, home

Agent memory is no longer a `memory.md` file. Each memory (global, one per
project or app workspace, one per agent a person made) is a list of notes kept
by lophn, and the old files were moved into notes and removed.

## What changed

- **`agent.memory` edits one note by id.** It takes `action` (`add`, `update`,
  `remove`), `entry` (the note id) and `text`. The old `old_string` /
  `new_string` exact-text edit is gone.
- **The memory block shows ids.** Each note is shown as `[mem_…] text`, and
  every app, project or agent id in the text is followed by its current name
  (or that it was deleted). Update or remove a note by the id you see there.
- **Notes follow what they point at.** A note that names only one app, project
  or agent is deleted with it and hidden while it is archived. A note that also
  names something else stays and shows the deleted one as deleted. A note can
  only name ids that exist.
- **The limit is per memory**: 8 KiB of note text in total. A person sees and
  edits the notes in the Agents tab, and reads one memory with
  `lophn agent memory`.

## How to adopt

Nothing is required for the memory itself. Look only at text the person or
agents wrote that still talks about the file: agent definitions, workspace
skills, `LOPHN.md` and workflow prompts that say to read or edit `memory.md` or
to replace an exact string in memory. Hand those to the workspace that owns
them to say "add, update or remove a note with `agent.memory`" instead. For
`LOPHN.md`, propose the change; the person owns it.
