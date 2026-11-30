# @lophn/agent 2.1.0

Previous: 2.0.0
Breaking: no

Text content blocks (`ContentBlock` with `type: "text"`) now carry an optional `mentions` array of UTF-16 code unit ranges (`{ start, end, source, id, name, kind?, uri?, truncated? }`) marking attached files, CLI items, or plugin content. `AcpCapabilities` also gains an optional `mention_items` boolean indicating whether the session answers CLI mention searches.

```ts
for (const block of message.content) {
  if (block.type === "text" && block.mentions) {
    for (const mention of block.mentions) {
      // mention.name matches block.text.slice(mention.start, mention.end)
    }
  }
}
```

Nothing is required of an existing app. Apps reading `useAgentSession` state can ignore both fields; nothing breaks if you leave existing code unchanged.
