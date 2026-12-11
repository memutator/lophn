# @lophn/agent 4.1.0

Previous: 4.0.0
Breaking: no. Existing apps keep their current bridge and session APIs.

Use the new `@lophn/agent/plugin-ui` subpath for a desktop machine plugin using contract 5.2.0. The host supplies only metadata for the session passed to the component's slot.

```tsx
import { useSlotSessionMetadata } from "@lophn/agent/plugin-ui";

export function SessionCaption() {
  const metadata = useSlotSessionMetadata();
  return metadata?.title ? <span>{metadata.title}</span> : null;
}
```

The ACP session view clears the previous title when the harness changes session IDs before sending the new title. Nothing is required of an existing app. Use `useSessions()` for the app's session list.

## Instruction diff

Follow the new desktop plugin UI instructions for plugin components. Keep app session reads on the existing app API.

```diff
diff --git a/packages/sdk/agent/guide.md b/packages/sdk/agent/guide.md
index 82c61fca0..418e1784b 100644
--- a/packages/sdk/agent/guide.md
+++ b/packages/sdk/agent/guide.md
@@ -113,0 +114,15 @@ import { contextBlock, useAgentSession } from "@lophn/agent";
+### 데스크톱 machine plugin UI
+
+plugin 계약 5.2.0부터 `@lophn/agent/plugin-ui`에서 `useSlotSessionMetadata()`를 import한다. 데스크톱 plugin UI의 bundler가 이 입구를 연결한다.
+
+```tsx
+import { useSlotSessionMetadata } from "@lophn/agent/plugin-ui";
+
+export function SessionCaption() {
+  const metadata = useSlotSessionMetadata();
+  return metadata?.title ? <span>{metadata.title}</span> : null;
+}
+```
+
+`SlotSessionMetadata`는 `SessionInfo`의 `title`·`kind`·`harness`를 읽기 전용으로 제공한다. Hook은 component가 실제로 받은 슬롯 session의 제목 변경과 전환을 따라간다. 제목이 없으면 `title: null`이고, 세션이 없는 슬롯이나 앱에서는 hook이 `null`을 돌려준다. 인자 없이 component render에서 호출한다. 앱은 아래 session lifecycle API를 쓴다.
+
```
