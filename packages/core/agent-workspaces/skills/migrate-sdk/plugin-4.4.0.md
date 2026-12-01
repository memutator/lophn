# plugin contract 4.4.0

Previous: 4.3.0
Breaking: no. A 4.3 plugin loads as it is.

A failed turn can now say why it failed. The `error` of a `turn_ended` update, and the `error` notice a harness chat shows, take an optional `failure`: `{ source, class, code, http_status, message }`.

- `source`: `"provider"`, `"harness"`, `"transport"` or `"lophn"`.
- `class`: `"usage_limit"`, `"rate_limit"`, `"sign_in"`, `"model_unavailable"`, `"context_limit"`, `"rejected"`, `"response"`, `"connection"`, `"runtime"`, `"configuration"`, `"internal"` or `"unknown"`.
- `code`: the raw code the CLI reported (`usage_limit_reached`), letters, digits and `_.:-` only, at most 80 characters, or null.
- `http_status`: the HTTP status the CLI reported, or null.
- `message`: one line for the person, at most 500 characters. No stderr dump, no credential.

lophn keeps the cause on the session and passes it to a parent agent that waited for this chat. Without `failure`, lophn records the failure as a harness `runtime` failure with your `error.code` and `error.message`.

```js
// before
publish({ type: "turn_ended", turn, at, outcome: "failed", active_ms, error: { code: "internal", message }, messages, seq });
// after, when the CLI said why
publish({
  type: "turn_ended", turn, at, outcome: "failed", active_ms, messages, seq,
  error: {
    code: "internal",
    message,
    failure: { source: "provider", class: "usage_limit", code: "usage_limit_reached", http_status: 429, message: "Usage limit reached" },
  },
});
```

Nothing is required of an existing plugin.

## Instruction diff

Declare contract 4.4.0 in a new plugin.

```diff
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -47 +47 @@
-  "contract": "4.3.0",
+  "contract": "4.4.0",
```
