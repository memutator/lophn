# @lophn/declaration 7.2.0

Previous: 7.1.0
Breaking: no

Register an attachment source to expose app records in the composer. The commands named in `search` and `resolve` must declare the read effect. Existing apps can keep their current pins. To use an attachment source, upgrade the exact pins together with `@lophn/app-ui` 3.0.3 or `@lophn/app-ui-native` 2.0.2 if used.

```ts
{
  kind: "attachment_source",
  id: "notes",
  title: "Notes",
  icon: "notebook",
  search: { app_command: "search-notes" },
  resolve: { app_command: "read-note" },
}
```

## Instruction diff

Declare the source and its two read commands when exposing app records in the chat composer. Update the exact pins in `package.json` and `lophn.ts`, and point the managed guide link in `AGENTS.md` to the new version.

```diff
diff --git a/packages/core/apps/packages/template/app/AGENTS.md.tmpl b/packages/core/apps/packages/template/app/AGENTS.md.tmpl
index add436d49..b74120785 100644
--- a/packages/core/apps/packages/template/app/AGENTS.md.tmpl
+++ b/packages/core/apps/packages/template/app/AGENTS.md.tmpl
@@ -26 +26 @@ Package를 쓴다.
-  `.lophn/sdk/declaration/7.1.0/guide.md`)를 읽는다. 새 SDK Package나 의존이
+  `.lophn/sdk/declaration/7.2.0/guide.md`)를 읽는다. 새 SDK Package나 의존이
diff --git a/packages/sdk/declaration/guide.md b/packages/sdk/declaration/guide.md
index 529f5ac17..de8a70c00 100644
--- a/packages/sdk/declaration/guide.md
+++ b/packages/sdk/declaration/guide.md
@@ -52,0 +53,8 @@ import { defineApp, validateDeclaration } from "@lophn/declaration";
+  - `attachment_source`는 채팅의 `@` 탭과 `+` menu에 앱 항목을 제공한다.
+    `search: { app_command: "search-notes" }`와 `resolve: { app_command: "read-note" }`는 앱의 read command를 가리킨다.
+    검색은 `{ query, limit }`를 받아 `{ items: [{ id, title, description?, icon? }] }`을 돌려주고,
+    선택한 항목은 `{ id }`를 받아 `{ title, text, url?, truncated? }`을 돌려준다.
+    Desktop sidebar 화면에서 항목을 끌어 붙이려면 요소에 `draggable`,
+    `data-lophn-attachment-source="<기여 id>"`, `data-lophn-attachment-id="<항목 id>"`,
+    `data-lophn-attachment-title="<항목 제목>"`을 붙인다. 놓은 뒤 같은 resolve command가 돈다.
+
@@ -289 +297 @@ const declaration = defineApp({
-  sdk_dependencies: [{ name: "@lophn/declaration", version: "7.1.0" }],
+  sdk_dependencies: [{ name: "@lophn/declaration", version: "7.2.0" }],
```
