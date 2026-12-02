# @lophn/flow 2.8.0

Previous: 2.7.1
Breaking: no

Use `harness_choice` to open a new session with a named runtime configured on a local harness agent profile.

Before:

```ts
await agent({ agent: "reviewer", prompt: "Review the change" });
```

After:

```ts
await agent({ agent: "reviewer", prompt: "Review the change", harness_choice: "deep" });
```

Existing flows can keep their current pin.

## Instruction diff

When a flow needs a specific harness or model for a role, use a named runtime from that role's agent profile.

```diff
@@ -207 +207,3 @@ if (!draft.ok) {
-`@lophn/flow` (v2.7.1) exports:
+A local harness participant or step can select a named runtime from its agent profile with `harness_choice`. Flow code can pass the same field to `agent()` for a new session.
+
+`@lophn/flow` (v2.8.0) exports:
@@ -34 +34 @@ import {
-- `agent({ agent, prompt, input?, schema?, key?, mode?, session?, open?, worktree?, credential?, harness_account?, step?, on?, signal? })` — `Promise<Outcome<SoftOutput>>`.
+- `agent({ agent, prompt, input?, schema?, key?, mode?, session?, open?, worktree?, credential?, harness_account?, harness_choice?, step?, on?, signal? })` — `Promise<Outcome<SoftOutput>>`.
@@ -39,0 +40 @@ import {
+  - `harness_choice`: 로컬 harness agent profile의 실행 설정 이름. 호출 → workflow step → 참가자 → profile 기본값 순으로 고른다. 예: `agent({ agent: "reviewer", prompt: "Review the change", harness_choice: "deep" })`. 기존 session을 이어갈 때는 그 session이 쓰던 설정을 따른다. 다른 설정을 지정하려면 새 session을 연다.
```
