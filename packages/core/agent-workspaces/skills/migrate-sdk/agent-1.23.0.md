# @lophn/agent 1.23.0

Previous: 1.22.0
Breaking: no

ACP message items can now carry what an agent drew in the conversation. `AcpMessageItem` has optional `surfaces` (A2UI surfaces: each `{surface_id, revision, messages}`, where `messages` is one `createSurface` holding the whole surface), `ui_action` (set on the human message that answers a surface: `{surface, revision, component, action}`) and `widgets` (`{path, title}` for HTML widgets a harness embedded in its answer). `AcpQueued` has the same optional `ui_action`, and the `message_recorded` body has optional `surfaces`. `AcpInput` `send` accepts an optional `ui_action` (`{surface, revision, component, action, context}`); its `content` stays the visible text.

```ts
// A message item may now look like this; absent fields are simply absent.
const item: AcpMessageItem = {
  /* ... */
  surfaces: [{ surface_id: "pick", revision: 1, messages: [/* one createSurface */] }],
};
```

Nothing is required of an existing app. A screen that draws the conversation may ignore the new fields; they are optional, and items without them are unchanged.
