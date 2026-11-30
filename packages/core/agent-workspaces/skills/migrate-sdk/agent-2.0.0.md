# @lophn/agent 2.0.0

Previous: 1.25.0
Breaking: yes for source that reads ACP message cards or handles the removed permission category. The runtime support floor is unchanged.

Drop the ACP message `cards` field and render through conversation surfaces. Remove the obsolete shell extension permission branch from denial handlers.

Before:

```ts
renderCards(message.cards);
```

After:

```ts
renderSurfaces(message.surfaces ?? []);
```

If your app does neither, update the two pins when you next migrate and release.

## Instruction diff

Use message surfaces when your app reads conversation UI.

````diff
--- a/packages/sdk/agent/guide.md
+++ b/packages/sdk/agent/guide.md
@@ -39 +39,2 @@ import { contextBlock, useAgentSession } from "@lophn/agent";
-    줄(`message`, `tool`, `approval`, `notice`, `hidden`)이고 순서가 `seq`다. 앱 화면이 보낸 사람 메시지
+    줄(`message`, `tool`, `approval`, `notice`, `hidden`)이고 순서가 `seq`다.
+    메시지의 대화 UI는 `item.surfaces`에서 읽는다. 앱 화면이 보낸 사람 메시지
````
