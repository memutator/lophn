# plugin contract 4.1.0

Previous: 4.0.0
Breaking: no. Existing 4.0.0 plugins keep running without changes.

`app_tool` approval payloads in conversation timeline slots now include an optional `machine` field (`mch_*` machine ID) when an agent calls an app command on another paired computer.

Before

```ts
if (asked.kind === "app_tool") {
  const { app, tool } = asked;
}
```

After

```ts
if (asked.kind === "app_tool") {
  const { app, tool, machine } = asked;
}
```

Nothing is required of an existing plugin. Read `asked.machine` if your plugin renders or inspects app-tool approval items and wants to distinguish remote-computer app calls from local ones.
