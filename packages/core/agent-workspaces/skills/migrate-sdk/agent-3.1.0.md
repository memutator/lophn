# @lophn/agent 3.1.0

Previous: 3.0.0
Breaking: no.

A failed turn now carries its cause. The `error` notice in `AcpState.items` and the `error` of a `turn_ended` update have an optional `failure` (type `TurnFailure`, exported): `{ source, class, code, http_status, message }`. `class` tells the next step apart: `"usage_limit"` (the account's limit; switch account or wait), `"rate_limit"` (retry soon), `"sign_in"`, `"response"` (the answer could not be read to the end), `"connection"`, `"runtime"` (the coding agent stopped the turn) and others. `code` and `http_status` are what the provider or CLI reported (`usage_limit_reached`, 429). The notice `message` is the cause's line when there is one.

```ts
import type { TurnFailure } from "@lophn/agent";

const failed = state.items.find((item) => item.kind === "notice" && item.notice.type === "error");
const failure: TurnFailure | undefined = failed?.kind === "notice" && failed.notice.type === "error" ? failed.notice.failure : undefined;
if (failure?.class === "usage_limit") showSwitchAccountHint();
```

Nothing is required of an existing app. Use `failure.class` when a screen shows a different action per cause, instead of matching on `message` text.
