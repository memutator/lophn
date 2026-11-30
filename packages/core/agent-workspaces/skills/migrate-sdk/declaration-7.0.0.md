# @lophn/declaration 7.0.0

Previous: 6.3.0
Breaking: yes. Releases sealed with declaration 6.x stop opening until you make a new release. Move together with app-ui 3.0.0 and app-ui-native 2.0.0 if pinned.

Remove `screens` and `keys` from `lophn.ts`. Keep one desktop entry. If you had several desktop screens, move them into that entry and use `screen.params` and `usePlace()` to select the part to show.

Before:

```ts
screens: [
  { key: "home", label: "Orders", path: "/screens/home/index.html", places: ["tab", "panel"] },
  { key: "summary", label: "Summary", path: "/screens/summary/index.html", places: ["card"] },
  { key: "sidebar", label: "Inbox", path: "/screens/inbox/index.html", places: ["sidebar"] },
  { key: "tray", label: "Status", path: "/screens/status/index.html", places: ["tray"] },
  { key: "mobile", label: "Orders", path: "/screens/mobile/index.html", places: ["phone"] },
],
keys: [{ id: "refresh", title: "Refresh", key: { other: "F5" } }],
```

After:

```ts
screen: {
  path: "/screens/home/index.html",
  params: { type: "object", properties: { section: { type: "string", enum: ["inbox", "status"] } } },
},
phone_screens: [{ key: "mobile", label: "Orders", path: "/screens/mobile/index.html" }],
components: [{ name: "summary", description: "Summary", path: "/screens/summary/index.html" }],
plugin: {
  contributes: [
    { kind: "sidebar_panel", id: "sidebar", title: "Inbox", workspaces: ["project", "home", "app"], body: { app_screen: { args: { section: "inbox" } } } },
    { kind: "tray", id: "tray", title: "Status", app_screen: { args: { section: "status" } } },
    { kind: "command", id: "refresh", title: "Refresh", key: { other: "F5" }, run: { app_page: true } },
  ],
},
```

Keep the old card screen key as the component name so earlier conversations can render it. Move its `params` schema to `props` and use a separate folder for the component. Keep old sidebar, tray and shortcut IDs as contribution IDs to carry over the person's choices. If a legacy ID violates current contribution naming rules, ask before changing it, since the person's choice may need to be reapplied. Move tray sizing to `app_screen.size`.

Keep desktop and component sources in `src/screens/<dir>/main.tsx` and `index.html`. Keep each phone screen in `src/screens/<key>/phone.tsx`. Remove superseded source folders so the build only produces declared entries. Update both SDK pins and release the app again. The sealed release stays unchanged.

## Instruction diff

Update the lophn-managed part of your app’s AGENTS.md and use these rules for new screens and contributions.

````diff
--- a/packages/core/agent-workspaces/skills/design-app/SKILL.md
+++ b/packages/core/agent-workspaces/skills/design-app/SKILL.md
@@ -119 +119 @@ kit does the job, and style it with the token variables.
-  sidebar, tray and chat card. Put the screen's view tabs, status and main
+  sidebar, tray and conversation component. Put the screen's view tabs, status and main
@@ -134,53 +134,21 @@ kit does the job, and style it with the token variables.
-Each screen declares `places`. They decide where people can open it:
-
-- `tab`: the app workspace and the app window, with the app's own navigation.
-  The first `tab` screen is the entry of the app.
-- `panel`: a tab in a project window (docked in a pane or floating) and the
-  global float, next to the person's work. People pick "App · Screen" from a
-  list (the screen's `label` is the second half), and can pin it to the
-  project's activity bar to open it with one click.
-- `card`: inside an agent conversation, when an agent shows the screen.
-- `sidebar`: the right sidebar. Shown there as soon as the app declares it; the
-  person can turn it off in Settings.
-- `tray`: the taskbar tray popup. Shown as soon as the app declares it; the
-  person can turn it off in Settings. A `tray` screen is a glanceable status,
-  so keep the screen itself compact. lophn's popup head shows only the
-  `useTabHead` actions, as icon buttons (no status, crumbs, tabs or menu): give
-  the one or two actions that matter at a glance, such as refresh, an `icon`
-  and put them first. The popup is 360 x 480 px by default. Set its size on
-  the screen with `tray: { width, height }` in px, head included (width
-  120-720, height 80-720, either optional). Each side is a number (fixed)
-  or `{ min?, max? }`, which fits the popup to the content inside that
-  range. Prefer a range on both sides: `{ max: 480 }` wraps a small table
-  and keeps a short list short. To fit, do not give html, body or the root
-  element `height: 100%`, `100vh`, `width: 100vw` or a fixed width. lophn
-  shrinks it to fit a small window.
-- `phone`: the lophn phone app. It stands alone: a screen with `phone` has no
-  other place. It is written in React Native, not as a desktop screen; see
-  "Phone screens".
-
-`params` is the schema of the input a screen receives (root type object; none
-means the screen takes no input). To use a part of one screen on its own, make
-it its own screen instead of splitting by `params`.
-
-Panels are where an app is used most often, so design them on purpose:
-
-- When one task is worth keeping beside the work (look up one session, add one
-  entry, watch one number), make it its own screen with `places: ["panel"]` or
-  `["panel", "tab"]` instead of asking people to open the whole app. Give it a
-  task-like `label` such as "Session lookup"; that label is what people pick
-  and pin.
-- Leave `panel` out of screens that only work wide, such as a dashboard with
-  many columns. People then see that it opens only in the app window.
-- A panel tab can be narrow or as wide as a pane. Lay out by
-  `useContainerSpace()` from `@lophn/ui/layout` (`card` under 320px, `panel`
-  under 640px, `full` above), not by the window size.
-- A panel reloads when it is moved to another window. Keep its last input
-  (the picked item, the typed id, the filter) in `localStorage` so it comes
-  back as it was.
-- An app may declare `icon`: a lucide icon name such as `"lucide:folder-kanban"`
-  (pick one that fits the app; no file needed, and it follows the theme color),
-  or an image in the source such as `"/assets/icon.svg"` (see the
-  `@lophn/declaration` guide). Prefer the lucide name; do not hand-write an SVG
-  for a plain glyph. lophn shows it on tabs, the activity bar and app lists. A
-  person can also upload one in App details; theirs wins.
+Declare one desktop `screen` in `lophn.ts`. The app tab, app window, dock and
+floats open that screen. Use `usePlace()` for the opening place and validated
+`params` to choose a part of the app. Make the panel useful at a narrow width
+with `useContainerSpace()`. Keep the last input in `localStorage` so it returns
+when a panel reloads in another window.
+
+- Add `plugin.contributes` entries for a sidebar panel or tray popup. Pass
+  `app_screen.args` to open a specific part of the screen. Keep tray content
+  compact. Its head shows `useTabHead` actions as icon buttons. Put the one
+  or two actions that matter at a glance first and give them an `icon`.
+  Set `app_screen.size` in px for a custom popup size (width 120–720,
+  height 80–720, head included). A range such as `{ max: 480 }` fits
+  content. Give the root a natural size so that lophn can measure it.
+- Declare reusable conversation UI in `components`. Give each component its
+  own source folder and a `props` schema. Read the validated props with
+  `usePlace()`. Use `useSurfaceAction()` to send a person's answer back to the
+  conversation.
+- Declare native phone screens in `phone_screens` and follow the steps below.
+- Use a lucide name such as `lucide:folder-kanban` for an app icon when it fits.
+  lophn shows it on tabs, the activity bar and app lists. A person's icon
+  uploaded in App details takes precedence.
@@ -192 +160 @@ with the phone kit `@lophn/ui-native`. Make one only when the person asks to
-use the app on their phone. One app has desktop screens and phone screens
+use the app on their phone. An app can have a desktop screen and phone screens
@@ -204,3 +172,2 @@ responsive for both.
-2. Declare the screen in `lophn.ts`, alone in `places`:
-   `{ key: "orders", label: "Orders", path: "/screens/orders/index.html",
-   places: ["phone"] }`. The source is `src/screens/orders/phone.tsx`, which
+2. Add `{ key: "orders", label: "Orders", path: "/screens/orders/index.html" }`
+   to `phone_screens` in `lophn.ts`. The source is `src/screens/orders/phone.tsx`, which
@@ -209,2 +176,2 @@ responsive for both.
-   phone screen itself (`npm run build` skips it). A desktop twin is a second
-   screen with another key.
+   phone screen itself (`npm run build` skips it). Use a separate folder for
+   the app’s desktop `screen`.
@@ -282 +249 @@ Check it on the desktop:
-   that opens by itself is the first `tab` screen, so a phone-only app gets
+   that opens by itself is the app’s desktop `screen`, so a phone-only app gets
@@ -284 +251 @@ Check it on the desktop:
-2. `lophn tab open --preview <app> --screen <key>` opens the screen in a frame
+2. `lophn tab open --preview <app> --screen <key>` opens a `phone_screens` key in a frame
--- a/packages/core/agent-workspaces/skills/design-app/phone-apps.md
+++ b/packages/core/agent-workspaces/skills/design-app/phone-apps.md
@@ -91,0 +92,2 @@ no network.
+Declare native screens in `phone_screens` in `lophn.ts`.
+
--- a/packages/core/agent-workspaces/skills/design-app/phone-check.md
+++ b/packages/core/agent-workspaces/skills/design-app/phone-check.md
@@ -20 +20 @@ what depends on those, when the person is at the phone to open the preview.
-   `--screen` opens only while the phone shows that screen; without it the tab
+   `--screen` takes a key from `phone_screens` and opens only while the phone shows that screen; without it the tab
--- a/packages/core/agent-workspaces/skills/design-app/phone-features.md
+++ b/packages/core/agent-workspaces/skills/design-app/phone-features.md
@@ -14 +14 @@ screen: it cannot take input, show an image or draw a chart.
-   this app whose `places` is `["phone"]`; a tap on the widget opens it (with no
+   this app listed in `phone_screens`; a tap on the widget opens it (with no
--- a/packages/core/agent-workspaces/skills/migrate-sdk/SKILL.md
+++ b/packages/core/agent-workspaces/skills/migrate-sdk/SKILL.md
@@ -127 +127 @@ they answer in the waiting list, `failed`: read `failure`, fix, prepare again).
-After a lophn update an old release may not start (`start_failed`, `crash_loop`
+After a lophn update an old release may not start (`release_outdated`, `start_failed`, `crash_loop`
--- a/packages/core/apps/packages/template/app/AGENTS.md.tmpl
+++ b/packages/core/apps/packages/template/app/AGENTS.md.tmpl
@@ -33 +33 @@ Package를 쓴다.
-  단축키는 `lophn.ts`의 `keys`에 선언하고 같은 `id`로 `useCommand`를 건다. 화면이 맞추지 않은 단축키는 shell이 돈다.
+  단축키는 `lophn.ts`의 `plugin.contributes`에 command 기여로 선언하고 `run: { app_page: true }`이면 같은 `id`로 `useCommand`를 건다. 화면이 맞추지 않은 단축키는 shell이 돈다.
@@ -68,4 +68,5 @@ Package를 쓴다.
-- 화면의 `places`가 여는 자리다: `tab`은 앱 workspace와 앱 창(첫 `tab` 화면이 입구),
-  `panel`은 project의 dock·float와 전역 float(사람이 activity bar에 고정해 쓴다),
-  `card`는 agent 대화 안, `sidebar`는 오른쪽 sidebar, `tray`는 작업 표시줄 tray popup이다.
-  `phone`은 폰 앱이 그리는 React Native 화면이고 혼자만 쓴다(소스는 `src/screens/<key>/phone.tsx`).
+- desktop 화면 하나를 `screen`에 선언한다. 앱 tab·창, dock·float는 같은 화면을 열고
+  `usePlace()`가 `tab` 또는 `panel`과 선언이 검사한 인자를 준다. 화면의 부분은
+  `params`로 골라 열 수 있게 한다. sidebar·tray는 `plugin.contributes`에서 이 화면을
+  인자와 함께 열 수 있게 한다. 대화에 올릴 부품은 `components`에 따로 선언한다.
+  폰 화면은 `phone_screens`에 선언하고 `src/screens/<key>/phone.tsx`에 둔다.
@@ -124,2 +125,2 @@ Package를 쓴다.
-- `src/screens/<key>/`: React 화면(`index.html`, `main.tsx`. 폰 화면은 `phone.tsx` 하나). 선언의
-  `screens`에 같은 key로 선언한다. root는 `AppErrorBoundary`로 감싼다. 화면
+- `src/screens/<dir>/`: desktop 화면과 부품(`index.html`, `main.tsx`). 각 폴더를
+  선언의 `screen.path` 또는 `components[].path`로 가리킨다. 폰 화면의 dir은 `phone_screens`의 key다. root는 `AppErrorBoundary`로 감싼다. 화면
--- a/packages/core/apps/packages/template/app/lophn.ts.tmpl
+++ b/packages/core/apps/packages/template/app/lophn.ts.tmpl
@@ -4 +4 @@ import { defineApp } from "@lophn/declaration";
-// 사람에게 보이는 이름·설명은 문장이고, operation·command 이름과 screen의 key는 문장과 별개의 식별자다.
+// 사람에게 보이는 이름·설명은 문장이고, operation·command 이름과 화면 폴더 이름은 문장과 별개의 식별자다.
@@ -8 +8 @@ export default defineApp({
-  // 화면, operation, command, key(단축키), event·subscription(앱 사이의 알림)은 필요할 때 더한다. 화면은 src/screens/<key>/, handler는 src/handlers.ts에 둔다.
+  // 화면과 부품은 src/screens/<dir>/, handler는 src/handlers.ts에 둔다. 단축키와 sidebar·tray는 plugin.contributes에 선언한다.
@@ -10,10 +10,2 @@ export default defineApp({
-  // 폰 화면은 `{ key: "orders", label: "Orders", path: "/screens/orders/index.html", places: ["phone"] }`처럼 `phone` 하나만 둔다(`design-app` skill의 Phone screens).
-  screens: [
-    {
-      key: "home",
-      label: "{{TITLE}}",
-      path: "/screens/home/index.html",
-      places: ["tab", "panel", "card"],
-    },
-  ],
-  // 폰에서도 돌릴 앱은 `runs_on: ["computer", "phone"]`, 폰에서만 돌 앱은 `["phone"]`을 더한다. 없으면 컴퓨터에서만 돈다. 규칙은 `design-app` skill의 "Apps that run on the phone"이다.
+  // 폰 화면은 `phone_screens: [{ key: "orders", label: "Orders", path: "/screens/orders/index.html" }]`처럼 선언한다. 대화에 올릴 부품은 components에 둔다.
+  screen: { path: "/screens/home/index.html" },
--- a/packages/sdk/declaration/guide.md
+++ b/packages/sdk/declaration/guide.md
@@ -19 +19 @@ import { defineApp, validateDeclaration } from "@lophn/declaration";
-- type: `AppDeclaration`, `ScreenDeclaration`, `OperationDeclaration`,
+- type: `AppDeclaration`, `AppScreenDeclaration`, `PhoneScreenDeclaration`, `ComponentDeclaration`, `AppPluginDeclaration`, `OperationDeclaration`,
@@ -21 +21 @@ import { defineApp, validateDeclaration } from "@lophn/declaration";
-  `SkillDeclaration`, `AppKeyDeclaration`, `EventDeclaration`, `SubscriptionDeclaration`, `WidgetDeclaration`, `RunsOn`, `SyncConflictStrategy`, `SyncTablePolicy`, `SyncDeclaration`, `SDKDependency`, `TraySide`, `TraySize`, `ValidationResult`, `ValidationError`
+  `SkillDeclaration`, `EventDeclaration`, `SubscriptionDeclaration`, `WidgetDeclaration`, `RunsOn`, `SyncConflictStrategy`, `SyncTablePolicy`, `SyncDeclaration`, `SDKDependency`, `TraySide`, `TraySize`, `ValidationResult`, `ValidationError`
@@ -25,40 +25,27 @@ import { defineApp, validateDeclaration } from "@lophn/declaration";
-`name`, `description`, `screens`, `operations`, `commands`, `permissions`,
-`app_connections`, `sdk_dependencies`와 선택 칸 `icon`, `skills`, `keys`, `events`, `subscriptions`, `widgets`, `runs_on`, `sync`만 있다. 알 수 없는 칸은 거절한다.
-
-- `screens` — 화면 목록이다. 항목은 `{key, label, path, places, params?, tray?}`다. `places`는
-  화면을 열 수 있는 자리이고 비지 않고 겹치지 않는다.
-  - `tab` — 앱 workspace와 앱 창이다. 첫 `tab` 화면이 앱의 입구다.
-  - `panel` — project의 dock·float와 전역 float다. 사람이 "앱 · 화면 label"을 골라
-    열고 activity bar에 고정한다. 한 가지 일만 하는 화면을 `panel`로 따로 두면 사람이
-    앱 전체를 열지 않고 그 일만 옆에 띄운다. 넓어야만 쓸 수 있는 화면에는 `panel`을 뺀다.
-  - `card` — agent 대화 안의 카드다.
-  - `sidebar` — 오른쪽 sidebar다.
-  - `tray` — 작업 표시줄 tray popup이다.
-  - `phone` — 폰 앱이 그리는 React Native 화면이다. 혼자 서는 자리라 `places`에 다른 자리와 같이 쓰면 선언 오류다
-    (desktop 짝이 필요하면 key가 다른 화면을 하나 더 둔다). `path`는 `/screens/<key>/index.html`이고 소스는
-    `src/screens/<key>/phone.tsx`다(default export가 component이고, 그 dir에 `main.tsx`·`index.html`을 두지 않는다).
-    의존, 폰 규칙, 확인은 `design-app` skill의 Phone screens와 `@lophn/ui-native` guide를 읽는다.
-  - `tray` 칸 — tray popup의 크기다. `{width?, height?}`이고 단위는 px다. 둘 중 하나는
-    있어야 하고 없는 쪽은 기본값(너비 360, 높이 480)이다. 각 쪽은 둘 중 하나다.
-    - 숫자: 그 크기로 고정한다.
-    - `{min?, max?}`: popup이 화면 내용에 꼭 맞게 그 범위 안에서 늘고 준다. 빈 끝은 아래 한계다
-      (`{max: 480}`의 min은 가장 작은 값).
-      - 높이는 내용 높이를 따른다(목록이 짧으면 짧고, max를 넘으면 popup 안에서 스크롤한다).
-      - 너비는 내용이 줄을 바꾸지 않고 다 보이는 너비(max-content)를 따른다. 작은 표는 표만큼
-        좁아지고, 긴 글은 max까지 넓어진 뒤 줄을 바꾼다.
-      - 맞추려면 html·body·root 요소에 `height: 100%`·`100vh`나 `width: 100vw`·고정 너비를
-        두지 않는다(그러면 내용 크기를 잴 수 없어 그 크기에 머문다).
-
-    popup 전체(화면 이름과 pin이 있는 머리 줄 약 36px 포함)의 크기다. 너비는 120~720, 높이는
-    80~720의 정수이고 min은 max보다 클 수 없다. `places`에 `tray`가 없는 화면에 두면 선언
-    오류다. 창이 더 작으면 lophn이 창 안으로 줄인다. 크기는 release에 고정되므로 바꾸려면 다시
-    release한다.
-
-    ```ts
-    // 두세 줄짜리 요약 표: 표 크기에 꼭 맞는다
-    { key: "status", label: "Status", path: "/status", places: ["tray"],
-      tray: { width: { max: 480 }, height: { max: 480 } } }
-    ```
-  - `params` — 화면이 받는 인자의 schema다. 없으면 인자가 없는 화면이다. root type은
-    object이고 command `inputSchema`와 같은 schema 규칙이다. 한 화면 안의 부분을
-    따로 쓰고 싶으면 인자로 가르지 말고 화면으로 나눈다.
+필수 칸은 `name`, `description`, `operations`, `commands`, `permissions`,
+`app_connections`, `sdk_dependencies`다. 아래 선택 칸을 필요한 만큼 쓴다.
+
+- `screen: { path, params? }` — 앱의 desktop 화면 하나다. 앱 tab과 창, project dock과 float,
+  sidebar와 tray에서 같은 화면을 연다. `path`는 `/screens/<dir>/index.html`이고
+  소스는 `src/screens/<dir>/main.tsx`와 `index.html`이다. 화면 안의 부분은
+  `params`(command `inputSchema`와 같은 object schema)로 고르고, 화면에서 `usePlace()`로 자리와 인자를 읽는다.
+- `phone_screens: [{ key, label, path, params? }]` — React Native 화면 목록이다.
+  `path`는 `/screens/<key>/index.html`이고 `src/screens/<key>/phone.tsx`가 component를
+  default export한다. 그 폴더에는 `main.tsx`와 `index.html`을 두지 않는다.
+- `components: [{ name, description, path, props? }]` — agent가 대화 surface에 올리는 앱 부품이다.
+  부품마다 별도의 desktop 화면 폴더를 쓰고, `props`는 object schema다.
+  부품은 `usePlace()`의 `params`로 검사된 props를 읽는다.
+- `plugin: { contributes: [...] }` — 앱이 shell에 내는 기여다. 기여마다 소문자로 시작하는
+  id(소문자·숫자·`-`, 64자까지)와 한 줄 `title`을 둔다. id는 기여 사이에서 겹칠 수 없다.
+  - `sidebar_panel`은 `workspaces`(`project`, `home`, `app`)와 `body: { app_screen: { args? } }`로
+    오른쪽 sidebar에서 앱 화면을 연다.
+  - `tray`는 `app_screen: { args?, size? }`로 tray popup에서 앱 화면을 연다.
+    `size: { width?, height? }`는 popup 전체의 px 크기다. 너비 120~720, 높이 80~720 안에서
+    정수로 고정하거나 `{ min?, max? }`로 내용에 맞춘다. 생략하면 360 × 480이다.
+  - `command`는 `run: { app_page: true }`로 화면의 `useCommand(id, ...)`를 부르거나
+    `run: { app_command: "name" }`으로 인자가 없는 앱 command를 부른다.
+    `key: { other, mac? }`로 기본 단축키(예 `"Ctrl+KeyS"`, `"Cmd+KeyS"`, `"F5"`)를
+    줄 수 있고, 사람은 Settings에서 바꿀 수 있다.
+  - `file_viewer`는 `match: { extensions?, names? }`와 `body: { app_screen: { args? } }`로 등록한다.
+  - `value`는 `place`에 표시할 자리를 선언한다. 앱 process는 `@lophn/cap-notify`의
+    `setValue({ contribution, surface })`로 화면 값을 보낸다. `on_action: { app_command: "name" }`을 줄 수 있다.
@@ -87,10 +73,0 @@ import { defineApp, validateDeclaration } from "@lophn/declaration";
-- `keys` — 앱이 내는 key(단축키) 목록이다. 항목은 `{id, title, key: {mac?, other}, context?}`다.
-  - `id`는 이 앱 안의 이름이다(영문·숫자·`_ - .`, 1~64자, 겹치지 못한다). Settings › Keyboard에는
-    `app.<앱 id>.<id>` command의 줄로 보이고 사람이 바꿀 수 있다. `title`은 그 줄의 이름이다(한 줄).
-  - `key.other`는 Linux·Windows의 key, `key.mac`은 macOS의 key다. `mac`이 없으면 `other`와 같다.
-    key는 홑 타 하나이고 modifier(`Ctrl`·`Cmd`·`Alt`·`Shift`)가 있거나 F1~F12여야 한다(글 입력을 삼키지 않게).
-    예 `"Ctrl+KeyS"`, `"Cmd+KeyS"`, `"F5"`. 두 타 key(`"Ctrl+KeyX Ctrl+KeyE"`)는 선언할 수 없다.
-  - `context`는 Settings 줄에 쓰는 context 이름이다. 빼면 `app:<앱 id>`다. 보통 빼 둔다.
-  - key는 화면이 `@lophn/app-ui`의 `useCommand`로 같은 `id`에 handler를 건 동안만 돈다. handler가 없으면 줄만 보이고
-    아무 일도 없다. 앱 안에서 맞은 key는 앱이 가져가고, 앱이 맞추지 않은 shell key(탭 이동, palette 등)는 shell이 돈다.
-    `main`이 먼저 받는 key(탭 닫기 Ctrl+W 등)는 앱에 닿기 전에 shell이 가져가므로 앱 key로 주지 않는다.
@@ -308 +284,0 @@ const declaration = defineApp({
-  screens: [],
````
