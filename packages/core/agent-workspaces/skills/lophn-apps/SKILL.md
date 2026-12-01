---
name: lophn-apps
description: Use when you need to find, read or call an app's commands, check whether an app runs, bring an app from another computer, or try your own app's prepared release in a preview.
---

# lophn apps

An app is software the person has lophn run: it has commands other agents can call, data in its own database and screens. You reach it only through lophn.

```
lophn app tools
lophn app tools budget
lophn app read budget
lophn app status budget
lophn app logs budget --limit 50
lophn budget log-expense --amount 12
```

- `app tools` lists the apps with their commands (name, description, effect and whether it is public). Give an app to see one command's `inputSchema`. Commands of another app show only when that app made them public; private commands and an app's operations (what its screens call) never appear.
- Call a command as `lophn <app slug> <command>`; its flags follow the command's input, and `lophn <app slug> <command> --help` shows them. If you have no skill deployed for that app, the person is asked to allow the call first; a deployed app skill (`deploy-skill`) lets you call its public commands without asking.
- Never open an app's database directly. Use the app's commands for its data.
- `app read` shows an app's name, status, active release and source folder; `app status` whether it runs; `app logs` its output, reported problems and exceptions; `app invocations` its calls.
- An app another of the person's computers shares is installed here with `lophn app take-in <slug>` (a slug or an `app_` id; `--from <computer>` when several offer it). Nothing runs until the app is activated here, and activation asks the person at the app (`lophn-computers` has the cross-computer rules).
- An app's public skill, if it has one, is the app's own guide; it reaches you when it is deployed (`deploy-skill`).

## Your own app's preview

Building an app is `new-app` and `design-app`. To try a prepared release without touching live data:

```
lophn release prepare <app>
lophn preview start <release>
lophn preview call <app> command <name> --args '{"a":1}'
lophn preview stop <app>
```

`preview start` runs the sealed bundle with fixture data and stand-ins for network and secrets, and opens the preview as the app's one tab, which you own (`lophn tab open --preview <app>` and `--phone <app>` in `lophn-browser`). `preview call` calls an operation (what the app's screens call) or a command (what agents and other apps call) of the running preview; nothing is recorded and live data is never touched.
