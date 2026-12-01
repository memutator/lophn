---
name: lophn-memory
description: Use when you learn something a later session needs and cannot read from the files (what the person prefers, a decision and why, a term): write, change and remove memory notes with lophn agent memory.
---

# lophn memory

lophn keeps notes for you: the notes of the workspace you work in, or of the agent you run as. Every later session of it reads them first, in its system prompt from the next session on.

A lophn agent writes memory with its own `agent.memory` tool. This skill is for a coding agent that lophn runs: it writes the same notes with the command line.

```
lophn agent memory
lophn agent memory add "the person wants dates as 2026-12-01, not 12/01"
lophn agent memory update <entry> "new text"
lophn agent memory remove <entry>
```

- `lophn agent memory` lists the notes (id, text, when, session) with the total bytes and the limit. A coding agent that lophn runs writes to the memory of its workspace, or of the agent it runs as, whatever flags you give.
- Write what a later session needs and cannot read from the files: what the person prefers, a decision and why, a term. Keep each note short; the total is limited (see the bytes in the result).
- `update` replaces the whole text of one note and `remove` deletes one; pass the note id from the list.
