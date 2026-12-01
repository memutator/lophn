---
name: lophn-terminal
description: Use when you need an interactive terminal program (vim, psql, gdb, a REPL, a TUI) driven in a lophn terminal tab, or when the person should continue work in another coding agent's TUI.
---

# lophn terminal tabs

```
lophn tab open --terminal --command "vim file.txt"
lophn terminal snapshot tab_xxx
lophn terminal act tab_xxx press --keys Escape
lophn terminal act tab_xxx type --text ":wq"
lophn terminal act tab_xxx press --keys Enter --wait-idle 250
lophn terminal wait tab_xxx --exit
```

- Use regular shell execution for non-interactive commands. Use `lophn tab open --terminal` and `lophn terminal read|snapshot|act|wait|resize` only for interactive programs that draw a screen and wait for keys, or for a terminal tab the person handed to you. Apps have no terminal (`invalid_input`).
- `--command` goes through shell approval; omitting `--command` opens an interactive shell and always asks approval. Defaults to `120x36` and `--as work` (folded), and works even without an open window. `--as` says what the tab is to you, see `lophn-browser`.
- When a terminal asks for a password or 2FA code, never type it yourself: run `lophn tab show tab_xxx` and ask the person to type it directly. If the person takes control (or types into the tab), `act` and `resize` return `conflict` until they hand it back; `read`, `snapshot` and `wait` still work.
- To be woken when the program exits or shows a line, set a wait (`lophn monitor --terminal <tab> [--match <regex>]`, see `lophn-agent-protocol`) instead of polling.
- A tab you hold can go to a child of yours with `lophn tab give` (see `lophn-browser`).

## Hand work to the person in another coding agent

Work for another coding agent splits by whether a person will continue it. For work the person will pick up or debug together, open that agent's TUI in a new terminal tab of this project:

```
lophn tab open --coding <harness> --handoff "<text>"
```

Write the handoff like a note for an agent that knows nothing yet: the goal, what is known so far, the next steps. It is saved to a file; only that file's path is typed into the terminal. This works from a project workspace only, and the harness must be a coding agent the person marked as a favorite in Settings > Coding agents and that is detected on this computer; the error lists the ones you can use. If none can be opened, tell the person to mark an installed coding agent as a favorite there, or to check that it is detected. For one-off work that needs no person, `spawn` it (`lophn-team`).
