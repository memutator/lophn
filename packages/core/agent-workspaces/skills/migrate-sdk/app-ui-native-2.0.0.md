# @lophn/app-ui-native 2.0.0

Previous: 1.12.5
Breaking: yes. Move together with declaration 7.0.0 and make a new release.

Use `phone_screens` for native entries. The shared `Place` type now has `component` in place of `card`. Your native screen still receives `phone` from `usePlace()`.

Before:

```ts
screens: [{ key: "home", label: "Home", path: "/screens/home/index.html", places: ["phone"] }],
```

After:

```ts
phone_screens: [{ key: "home", label: "Home", path: "/screens/home/index.html" }],
```

## Instruction diff

Update your app’s instructions for declaring native phone screens.

````diff
--- a/packages/sdk/app-ui-native/guide.md
+++ b/packages/sdk/app-ui-native/guide.md
@@ -5 +5 @@
-앱의 폰 화면(`src/screens/<key>/phone.tsx`, 선언의 `places: ["phone"]`)이 앱 bridge(`lophnApp`)를 쓰는
+앱의 폰 화면(`src/screens/<key>/phone.tsx`, 선언의 `phone_screens`)이 앱 bridge(`lophnApp`)를 쓰는
````
