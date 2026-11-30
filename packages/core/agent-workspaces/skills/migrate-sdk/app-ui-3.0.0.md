# @lophn/app-ui 3.0.0

Previous: 2.28.3
Breaking: yes. Move together with declaration 7.0.0 and make a new release.

Replace `place === "card"` with `place === "component"` in conversation component code. Read the component's validated props as `usePlace().params`. Register page shortcut handlers against command contribution IDs with `useCommand`.

Before:

```tsx
const { place } = usePlace();
if (place === "card") return <Summary />;
```

After (in the declared component):

```tsx
const { place } = usePlace();
const send = useSurfaceAction();
if (place === "component") return <Summary onAccept={() => send("accept", { item: "order" })} />;
```

`useSurfaceAction` is optional. Use it for a person's response to the conversation. Outside a component its callback has no effect.

## Instruction diff

Update your app’s AGENTS.md guidance for desktop places, component actions and shortcut handlers.

````diff
--- a/packages/sdk/app-ui/guide.md
+++ b/packages/sdk/app-ui/guide.md
@@ -82 +82 @@ import {
-- `useCommand(id, handler, options?)` — 선언의 key `id`(`declaration`의 `keys`)에 handler를 건다. 화면이
+- `useCommand(id, handler, options?)` — `plugin.contributes`에 `run: { app_page: true }`로 선언한 command 기여의 `id`에 handler를 건다. 화면이
@@ -92,3 +92,3 @@ import {
-  - `place`는 `tab`·`panel`·`card`·`sidebar`·`tray`다. 앱 view 밖이거나 lophn이
-    준 값이 틀리면 `null`이다. 선언에 적은 자리(`places`)에서만 열린다.
-  - `params`는 화면 선언의 `params` schema를 lophn이 이미 검사한 인자다. 인자 없이
+  - `place`는 `tab`·`panel`·`component`·`sidebar`·`tray`·`phone`다. 앱 view 밖이거나 lophn이
+    준 값이 틀리면 `null`이다. tab과 panel에서 같은 `screen`이 열리고, sidebar와 tray는 기여가 그 화면을 연다.
+  - `params`는 화면 선언의 `params` schema를 lophn이 이미 검사한 인자다. 부품에서는 선언의 `props`로 검사한 값이다. 인자 없이
@@ -249 +249 @@ function Orders() {
-  // card는 요약 한 줄, 나머지는 표.
+  // component는 요약 한 줄, 나머지는 표.
@@ -252 +252 @@ function Orders() {
-      {place === "card" ? <Summary status={status} /> : <Table status={status} />}
+      {place === "component" ? <Summary status={status} /> : <Table status={status} />}
@@ -369,0 +370,7 @@ function ServerUsage() {
+
+## 앱 부품
+
+앱 선언의 `components`에 이름, 설명, page 경로, `props` schema를 적으면 agent가 대화 surface에 그 부품을 쓸 수 있다.
+부품 page는 `usePlace()`에서 `place: "component"`와 검사된 `params`를 받는다.
+`useSurfaceAction()`이 돌려주는 함수에 action 이름과 JSON context를 주면 사람이 그 부품에서 고른 답이 대화에 간다.
+다른 자리에서는 함수가 아무것도 보내지 않는다.
````
