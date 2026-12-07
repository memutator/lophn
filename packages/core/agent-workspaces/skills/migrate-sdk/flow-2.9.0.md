# @lophn/flow 2.9.0

Previous: 2.8.0
Breaking: no

Assign explicit git worktrees (`wkt_...`) in `agent()` and `human()`, read the run's default `worktree`, and create durable worktrees with `createWorktree()`.

Before:

```ts
await agent({ agent: "implement", prompt: "Implement feature", worktree: "new" });
```

After:

```ts
import { agent, createWorktree, step } from "@lophn/flow";

await step("track-a", async () => {
  const wt = await createWorktree({ branch: "feat/track-a", base: "main" });
  if (!wt.ok) throw new Error(wt.message);
  return await agent({
    agent: "implement",
    prompt: "Implement Track A",
    worktree: wt.result.id,
  });
});
```

Existing flows can keep their current pin.

## Instruction diff

Flows can read the run's default `worktree`, create durable worktrees with `createWorktree()`, and pass concrete `wkt_...` IDs to `agent()` and `human()`.

```diff
@@ -15,0 +16 @@ import {
+  createWorktree,
@@ -26,0 +28 @@ import {
+  worktree,
@@ -32,0 +35,2 @@ import {
+- `worktree: string | null` — run 시작 시 생성·연결된 기본 worktree id(`wkt_...`)다. main checkout에서 시작했으면 `null`이다.
+- `createWorktree({ branch?, base?, label?, key? })` — `Promise<Outcome<CreatedWorktree>>`. project에 새 managed git worktree를 만들고 `{ id, branch, path, label }`을 돌려준다.
@@ -38 +42 @@ import {
-- `worktree`: `"new"` 또는 `"inherit"`.
+- `worktree`: `"new"`, `"inherit"`, 또는 구체적인 worktree id(`wkt_...`). 생략하면 run 기본 worktree를 따른다.
@@ -43 +47 @@ import {
-- `human({ with, prompt, input?, step?, key?, session?, open?, signal? })`
+- `human({ with, prompt, input?, step?, key?, session?, open?, worktree?, signal? })`
```
