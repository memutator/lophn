# Plugins

Breaking: no
Areas: home

A person can now extend lophn itself with a plugin: a folder in the data root
(`plugins/<id>/plugin.json`) that adds to lophn's screens, listens to lophn
events, checks work before it happens (hooks) and attaches a coding agent CLI
lophn does not know. Apps still hold the person's domain; plugins change lophn.

## What changed

- **Home writes plugins.** A Home agent can write inside the Plugins folder
  (shown in workspace info). Read the built-in skill `write-plugin` before
  making or fixing one: declaration, places (`lophn plugin slots`), the reload
  loop, failures and logs.
- **Nothing runs until the person approves.** The person approves the folder's
  current content in Settings > Plugins (or `lophn plugin trust <id>`). Any
  edit changes the hash, so after editing run `lophn plugin reload <id>` and ask
  the person to approve again. An agent cannot approve. A plugin that is off
  loads nothing.
- **Reading state.** `lophn plugin list|status|failures|logs|slots` show what
  stands, what fell back to built-in and why (`contract | plugin | host`).
  `lophn plugin disable <id>` and `enable <id>` let you check whether a problem
  goes away without the plugin.
- **Not for agent tools.** A plugin gives agents no tool or skill; use an app's
  commands, local tools or MCP for that.

## What to do

Nothing is required. When the person asks to change how lophn looks or acts
(a sidebar panel, a session badge, a conversation row, a file viewer, a hook,
a new coding agent CLI), make a plugin with the `write-plugin` skill instead of
an app.
