# @lophn/agent 4.0.0

Previous: 3.1.0
Breaking: yes. A session line no longer has `workflow`; code that reads it does not typecheck and gets `undefined` at run time.

lophn no longer runs workflow steps. A workflow is now a playbook that one coordinator agent follows, so a session does not belong to a workflow step any more. The `workflow` field (`{project, workflow, instance, step}`) is gone from the lines of `sessions.list`, `sessions.status`, `useSessions()` and `lophnApp.sessions`.

Find `.workflow` on a session line and remove the code that depends on it.

Before:

```ts
const lines = (await sessions.list()).value.sessions;
const ofStep = lines.filter((line) => line.workflow?.step === "review");
```

After:

```ts
const lines = (await sessions.list()).value.sessions;
// Group by who opened the session instead: `spawned_by` is the parent session.
const children = lines.filter((line) => line.spawned_by === parent);
```

An app that never read `workflow` only needs the new version in `lophn.ts` (`sdk_dependencies`) and `package.json`.

## Instruction diff

In the session list part of the guide, drop the `workflow` field from what a line carries.

```diff
-    folders, terminal, workflow}`이다.
+    folders, terminal}`이다.
-    `workflow`는 workflow step이 넘겼거나 그 세션이 `spawn`으로 연 자식 세션일 때 `{project, workflow, instance, step}`이고 아니면 `null`이다.
```
