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

The queue in `AcpState.queued` now lists every input waiting for the next turn, not only the person's: messages from other agents, child results, app calls and lophn notices. An entry from someone other than the person has `sender` (the same shape as a message item's `sender`), and `call` or `reply_to` when it is a call or its answer. `AcpState.held` is true while the person has stopped the session and its line waits; the `hold_changed` update sets it.

```ts
const others = state.queued.filter((entry) => entry.sender !== undefined);
if (state.held === true) showContinueHint(others.length);
```

Nothing is required of an existing app. Use `failure.class` when a screen shows a different action per cause, instead of matching on `message` text. A screen that drew `queued` as the person's own messages should label entries with a `sender`.
