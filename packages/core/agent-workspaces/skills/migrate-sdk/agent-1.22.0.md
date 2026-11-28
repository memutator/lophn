# @lophn/agent 1.22.0

Previous: 1.21.0
Breaking: no

Narrows three output types to what lophn actually sends. An agent no longer chooses a reply mode, so the reply `"conversation"` is gone from `CallRow.reply`, from the `reply` of the ACP `call` tool detail and from `AgentCard.replies`, and `AgentCard.callable` is removed (lophn stopped computing it).

```ts
// Before
type Reply = "none" | "result" | "conversation";
const card: AgentCard = { /* ... */ callable: { home: true, here: true } };
// After
type Reply = "none" | "result";
// AgentCard has no `callable`
```

Nothing is required of an existing app unless it switches over `"conversation"` or reads `AgentCard.callable`: delete those branches (type check points at them). `calls.send` is unchanged: a screen still sends `reply: "none"` or `"result"`.

## Instruction diff

The guide only renames the command that opens a child session. Nothing in your app's own `AGENTS.md` needs to change.

```diff
-    `workflow`는 workflow step이 넘겼거나 그 세션이 `team spawn`으로 연 자식 세션일 때 `{project, workflow, instance, step}`이고 아니면 `null`이다.
+    `workflow`는 workflow step이 넘겼거나 그 세션이 `spawn`으로 연 자식 세션일 때 `{project, workflow, instance, step}`이고 아니면 `null`이다.
```
