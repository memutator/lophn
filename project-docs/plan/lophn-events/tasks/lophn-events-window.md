# lophn-events-window

창이 아는 일(창의 열림·닫힘·focus, focus를 가진 창이 보는 workspace의 바뀜, 탭의 열림과 닫힘)을 shell이 `/host-link`로 core에 알리고 core가 `lophn` event로 낸다. 사람이 자리를 비움과 돌아옴은 core의 presence 표(`architecture/attention.md`)에서 낸다.

- 단위: lophn-events (wave 2)
- 선행: lophn-events-names. 이름 목록과 `ctx.lophnEvents`를 쓴다.
- 소유(이 task만 고친다):
  - `packages/protocol/host-link/frames.ts`
  - `packages/core/server/host-link.ts`
  - `packages/core/main/daemon/wiring/window-events.ts`
  - `packages/core/attention/{presence,mod}.ts`
  - `packages/core/main/daemon/wiring/attention.ts`
  - `packages/shell/main/desktop/core/host-link.ts`
  - `packages/shell/main/desktop/wiring/{desktop-window,surface}.ts`
  - `packages/shell/ipc/surface.ts`
  - `packages/shell/renderer/workspace/{use-surface-requests.ts,workspace-window.tsx}`
- 읽을 것:
  - architecture: `project-docs/architecture/attention.md`(presence, "앞에 있다"), `project-docs/architecture/event.md`(지키는 것 11·33), `project-docs/architecture/workspace-layout.md`(창, workspace, 탭), `project-docs/architecture/browser-tab.md`(host link의 탭 상태)
  - 제품 결정: `project-docs/products/roadmap/plugin.md` 모양 3 "듣기"의 "새로 내는 것의 첫째는 창이 열렸다는 event"와 사람의 예("창이 열리면 Home에서 agent가 일정을 보고한다"), 이 계획의 `README.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `host-queue-interface`, `attention`, `shell`. `project-docs/module-catalog.yaml`의 `packages/core/host-queue`, `packages/core/attention`, `packages/shell`
  - 본보기(code): `packages/protocol/host-link/frames.ts`의 `hello`·`visible`·`report`, `packages/core/server/host-link.ts`의 `onFrame`·`onOpen`·`onClose`, `packages/shell/main/notice/presence.ts`(desktop의 presence 보고)
- 계약:
  - 쓰는 것: `packages/protocol/events/lophn.ts`의 `window.opened`, `window.closed`, `window.focused`, `workspace.viewed`, `tab.opened`, `tab.closed`, `presence.away`, `presence.back`(payload는 `lophn-events-names` brief의 "event 목록"), port `ctx.lophnEvents`, `ctx.hostLink`
  - 내놓는 것: host link의 새 frame(host가 올리는 창·탭 알림. 모양은 이 task가 정하고 `frames.ts`에 적는다)과 위 여덟 event. 지킬 동작: 앱을 켜서 첫 창이 뜰 때 `window.opened`가 한 번 난다. core만 다시 떠서 shell이 다시 붙을 때(`hello`)는 열린 창마다 `window.opened`를 다시 내지 않는다. page host(display 없는 기계)는 창이 없어 창 event를 내지 않는다.

## 할 일

길은 둘이다. 창·보는 workspace·탭은 shell main이 아는 사실을 host link의 새 frame 셋으로 core에 올리고, core의 wiring `window-events`가 받아 `ctx.lophnEvents.publish`로 낸다. 자리를 비움과 돌아옴은 shell이 새로 알리지 않고 core가 presence 표의 "앞에 있는 host가 있나"가 바뀌는 순간을 보고 낸다(`attention.md` "앞에 있다"). 모든 event는 이 계획의 `README.md` "정한 것"대로 알림일 뿐이다: core는 이 event를 듣고 일하지 않고 저장하지 않는다.

1. **frame 셋** (`packages/protocol/host-link/frames.ts`). host → core frame 셋을 `hostFrameSchema` union에 더한다. 근거: `platform.md` "shell main과 core의 연결"의 host → core 목록, 이 brief의 "내놓는 것".

   ```ts
   // shell main이 정한 창 id(`ctx.windowRef`: `window-<BrowserWindow.id>`). shell process가 사는 동안만 하나다.
   const windowRefSchema = z.string().regex(/^window-[1-9][0-9]{0,9}$/);
   // 창이 열렸다·닫혔다·focus를 받았다. detached 탭 창은 보내지 않는다. page host는 창이 없어 보내지 않는다.
   const windowFrameSchema = z.strictObject({
     type: z.literal("window"),
     window: windowRefSchema,
     change: z.enum(["opened", "closed", "focused"]),
   });
   // focus를 가진 창이 보는 workspace가 바뀌었다(그 창이 workspace를 바꿨거나, 다른 workspace를 보는 창이 focus를 받았다).
   const viewedFrameSchema = z.strictObject({
     type: z.literal("viewed"),
     window: windowRefSchema,
     workspace: hostWorkspaceSchema,
   });
   // 창이 보는 workspace의 layout에 탭이 생겼다·빠졌다. tab은 layout key가 아니라 shell main이 탭마다 준 id다(key에 file 경로가 든다).
   const tabFrameSchema = z.strictObject({
     type: z.literal("tab"),
     window: windowRefSchema,
     workspace: hostWorkspaceSchema,
     tab: z.string().regex(/^wtab-[1-9][0-9]{0,9}$/),
     kind: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/),
     change: z.enum(["opened", "closed"]),
   });
   ```

   - 보내는 쪽은 shell main 하나다(아래 5~7). host link는 사람 자격만 붙으므로(`platform.md`) agent나 앱이 이 frame을 지어 보내지 못한다.
   - 파일 머리 주석의 "page를 드는 쪽이 있어야 하는 일만 다룬다"에 "창이 아는 일의 알림(창, 보는 workspace, 탭)"을 더한다.

2. **core 쪽 연결** (`packages/core/server/host-link.ts`). 고치지 않는다: 새 frame은 `OwnFrameType`에 없으므로 `RelayedFrameType`이 되어 `onFrame`으로 간다. `hello` 전에 온 frame은 지금처럼 1008로 닫는다. 머리 주석의 "그 밖의 frame(page frame과 상태)"만 "(page frame과 상태, 창 알림)"으로 고친다.

3. **wiring `window-events`** (새 file `packages/core/main/daemon/wiring/window-events.ts`). `build(ctx)`에서 `ctx.hostLink.onFrame`을 셋 건다. 근거: 계약의 `ctx.hostLink`·`ctx.lophnEvents`, `event.md` 지키는 것 11(내기 실패로 아무것도 실패하지 않는다. `publish`가 이미 지킨다).
   - `"window"` → `change`로 갈라 `window.opened`·`window.closed`·`window.focused` 가운데 하나를 `ctx.lophnEvents.publish(<이름>, {window: frame.window, workspace: null})`로 낸다(이름을 글로 붙여 만들지 않고 셋을 따로 적어 type이 맞게 한다).
   - `"viewed"` → `publish("workspace.viewed", {window: frame.window, workspace: toWorkspace(frame.workspace)})`.
   - `"tab"` → `publish(frame.change === "opened" ? "tab.opened" : "tab.closed", {window, tab, kind, workspace: toWorkspace(frame.workspace)})`.
   - `toWorkspace`: `hostWorkspaceSchema`의 `{kind: "home"}`은 null, `project`·`app`은 `{kind, id}` 그대로다(`lophn-events-names`의 "새 payload의 workspace", null은 Home).
   - 이 wiring은 상태를 들지 않는다. "한 번만"은 shell main이 지킨다(아래 5). core는 다시 떠도 지난 창을 모르고 알 필요가 없다.
   - `ok({})`를 돌려주고 route를 내지 않는다.

4. **자리를 비움과 돌아옴** (`packages/core/attention/presence.ts`, `packages/core/attention/mod.ts`, `packages/core/main/daemon/wiring/attention.ts`). 근거: `attention.md` 모델의 "presence"와 "앞에 있다"(desktop은 focus와 idle 2분, 폰은 앞에 보임, 90초 넘게 보고가 없으면 앞에 없다), 이 계획의 결정 "presence 표에서 파생한다".
   - `presence.ts`에 `anyPresent(table, now)`(어느 보고든 `isPresent`)를 더한다. `anyDesktopPresent`와 나란히 둔다.
   - `createPresence(clock, deviceKind, changed?)`의 셋째 인자 `changed(change: {present: false} | {present: true; host: "desktop" | "phone" | "computer"})`를 받고, 안에 `last: boolean | null`(null은 아직 기준이 없다)과 `startedAt = clock.nowMs()`를 든다. `check()`를 내놓는다:
     - `now - startedAt < PRESENCE_SETTLE_MS`(35초)면 아무것도 하지 않는다.
     - `present = anyPresent(table, now)`. `last === null`이면 `last = present`로 기준만 세우고 내지 않는다.
     - `present !== last`면 `last = present`로 두고 `changed`를 부른다. `present`이면 host는 지금 앞에 있는 보고 하나의 reporter로 정한다: `deviceKind(reporter)`가 `phone`이면 phone, `computer`면 computer, null(shell main의 사람 자격)이면 desktop이다. 없던 host가 생기는 것은 보고가 올 때뿐이라 그 reporter가 늘 그 하나다.
   - `report`와 `forget`이 표를 고친 뒤 `check()`를 부른다. 시간만 지나 앞에 없게 되는 것(90초 TTL)은 보고가 없어 알 수 없으므로 wiring이 tick으로 부른다.
   - `mod.ts`: `createAttention`의 deps에 `presenceChanged?(change)`를 더해 `createPresence(deps.clock, deps.deviceKind, deps.presenceChanged)`로 넘기고, 돌려주는 객체에 `checkPresence: presence.check`를 더한다. 두 줄이다.
   - `wiring/attention.ts`: `createAttention`에 `presenceChanged: (change) => change.present ? ctx.lophnEvents.publish("presence.back", {host: change.host, workspace: null}) : ctx.lophnEvents.publish("presence.away", {workspace: null})`를 준다. `build`에서 `setInterval(() => attention.checkPresence(), 10_000)`을 걸고 `unref`하고 `closeIntake`에서 지운다.
   - `decide.ts`, `unseen.ts`, `PresenceReport`의 모양은 바꾸지 않는다(`decide_test.ts`가 그 모양으로 보고를 짓는다).

5. **"한 번만"을 shell main이 든다** (`packages/shell/main/desktop/core/host-link.ts`). 사람의 첫 쓰임(창을 열면 그날 일정을 보고하는 event job)이 기대는 규칙이다. 근거: 이 brief의 "지킬 동작", `plugin.md` "새로 내는 것의 첫째는 창이 열렸다는 event다".
   - `HostLink`에 둘을 더한다:
     - `windowOpened(window: string): void`: 연결이 열려 있으면 `{type: "window", window, change: "opened"}`을 보내고 그 창을 `told`에 넣는다. 닫혀 있으면 `pendingOpen`에 넣는다.
     - `windowClosed(window: string): void`: `pendingOpen`에 있으면(core가 그 창을 모른다) 빼기만 하고 아무것도 보내지 않는다. `told`에 있으면 빼고 closed를 보낸다. 보내지 못했으면 `pendingClosed`에 넣는다.
   - `onOpen`(`hello`를 보낸 바로 뒤, 다른 open 처리기보다 앞)에서 `pendingOpen`의 창마다 opened를 보내 `told`로 옮기고 `pendingClosed`의 창마다 closed를 보낸 뒤 둘 다 비운다. `told`는 비우지 않는다.
   - 그래서: 앱을 켜서 core가 아직 준비되지 않은 사이 뜬 첫 창은 `pendingOpen`에 있다가 첫 `hello` 뒤 한 번 간다. core만 다시 떠 shell이 다시 붙으면 열린 창은 모두 `told`라 다시 가지 않는다. shell이 다시 뜨면(앱을 다시 켜면) `told`가 비어 새 창이 다시 간다.
   - focus, 보는 workspace, 탭은 들고 있지 않는다: 연결이 닫혀 있으면 지금의 `send`처럼 버린다(그때의 사실은 붙은 뒤에 뜻이 없다).
   - 머리 주석에 이 규칙 한 줄을 더한다.

6. **창의 열림·닫힘·focus** (`packages/shell/main/desktop/wiring/desktop-window.ts`의 `openDesktopWindow`). 근거: `workspace-layout.md`(detached 창은 탭 하나의 자리이고 workspace를 하나 더 만드는 것이 아니다), 이 brief의 "지킬 동작", 사람의 결정(아래 "정한 것": 사람이 연 창만 알린다).
   - 누가 열었나를 shell이 표시한다. `create` 안에서 `announced`를 정한다: `start === undefined`(일반 창)이거나 `start.detached === false`(앱 전용 창)이고, `options.inactive !== true`다. `options.inactive`는 core의 요청으로 사람 없이 여는 창이다(`openInactiveWindow`: agent의 browser page를 둘 창, 폰이 연 project 터미널, `--agent-window` 시작). detached 탭 창도 알리지 않는다. 값은 `create` 안에서 정한다(`ctx.detached`는 `openDesktopWindow`가 돌아온 뒤에 채워져 created hook에서는 모른다).
   - `announced`이면 `windows.add(window)` 뒤 `ctx.hostLink.windowOpened(ref)`, 이미 있는 `window.on("closed")`에서 `ctx.hostLink.windowClosed(ref)`, 이미 있는 `window.on("focus")`에서 `ctx.hostLink.send({type: "window", window: ref, change: "focused"})`. `ref`는 이미 있는 `ctx.windowRef(window)`다.
   - 알리지 않은 창은 끝까지 알리지 않는다: 사람이 나중에 그 창에 focus를 주거나 닫아도 window frame을 보내지 않는다(core가 열림을 모르는 창의 focus·닫힘은 내지 않는다).
   - `HostLink`(5)에 `announced(window: string): boolean`(`told`나 `pendingOpen`에 있다)을 더해 surface(7)가 같은 표시를 본다.

7. **보는 workspace와 탭** (`packages/shell/main/desktop/wiring/surface.ts`). 근거: `workspace-layout.md`(창 하나는 한 번에 workspace 하나를 보고, 그 workspace의 desk들이 탭을 통째로 가진다), 이미 있는 `shown`(창의 webContents id → 보이는 workspace).
   - **viewed.** `lastViewed: string | null`(마지막으로 보낸 workspace의 key)을 든다. `syncViewed()`: `BrowserWindow.getFocusedWindow()`가 없거나 destroyed이거나 `ctx.hostLink.announced(ctx.windowRef(창))`가 false면(detached 창, 사람 없이 연 창) 그대로 둔다. 그 창의 `shown`이 없으면 그대로 둔다. 있고 그 workspace key가 `lastViewed`와 다르면 `ctx.hostLink.send({type: "viewed", window: ctx.windowRef(창), workspace})`를 보내고 `lastViewed`를 바꾼다. 부르는 곳: `SURFACE_WORKSPACE_CHANNEL` 처리기(그 창이 workspace를 바꿨다), `windowHooks.created`에서 거는 `window.on("focus", syncViewed)`. 같은 workspace를 보는 다른 창으로 focus가 옮겨도 workspace가 같으면 내지 않는다("focus를 가진 창이 보는 workspace가 바뀌었다", 창이 바뀐 것은 `window.focused`가 알린다).
   - **탭.** 창마다 `{workspace: key, tabs: Map<layout key, {id, kind}>}`를 든다(`tabsOf: Map<webContents id, …>`). id는 main이 처음 본 탭에 `wtab-<n>`(main process가 사는 동안 올리는 수)을 준다. `SURFACE_WORKSPACE_CHANNEL` 입력에 `tabs`가 오면:
     - 그 창의 항목이 없거나 workspace key가 다르면 기준만 새로 세우고 보내지 않는다. layout에서 되살린 탭과 다른 workspace에서 돌아온 탭은 "열린" 것이 아니다.
     - 같으면 새 key마다 `{type: "tab", …, change: "opened"}`, 빠진 key마다 `change: "closed"`를 보낸다. 알리지 않은 창(`announced`가 false)이면 보내지 않는다.
     - `windowHooks.closed`에서 그 창의 항목을 지운다. 창이 닫혀도 layout에 남는 탭은 닫힌 것이 아니므로 closed를 보내지 않는다(창의 닫힘은 `window.closed`가 알린다).
   - `stop`에서 걸어 둔 것을 거둔다.

8. **renderer가 탭 목록을 같이 보낸다** (`packages/shell/ipc/surface.ts`, `packages/shell/renderer/workspace/{use-surface-requests.ts,workspace-window.tsx}`). shell main은 탭이 열리고 닫히는 것을 모른다: layout 저장(`wiring/layout.ts`의 `workspace-layout/save`)에는 lophn session을 보이는 Agent 탭이 들지 않는다(`workspace-layout.md` "Agent 탭은 저장하지 않는다"). 그래서 layout 저장을 비교하는 길은 쓰지 않는다.
   - `packages/shell/ipc/surface.ts`: `surfaceWorkspaceSchema`에 `tabs: z.array(z.strictObject({key: z.string().min(1).max(4096), kind: z.string().min(1).max(64)})).max(256).optional()`를 더한다. 새 IPC channel이 아니다(같은 `shell:surface-workspace`).
   - `packages/shell/renderer/workspace/use-surface-requests.ts`: `Args`에 `tabs: readonly {key: string; kind: string}[]`을 더하고, 이미 있는 "보이는 workspace를 알린다" effect 옆에 effect를 하나 더 둔다: `ready`이면 key·kind 목록이 바뀔 때마다 `surface.workspace({workspace, tabs})`를 보낸다(cleanup에서 null을 보내지 않는다. 있는 effect가 그 일을 한다).
   - `packages/shell/renderer/workspace/workspace-window.tsx`의 `useSurfaceRequests({...})` 부름에 `tabs: allTabs(layout).map(({key, kind}) => ({key, kind}))`를 넘긴다. 바뀌었는지는 hook 안에서 JSON key로 본다.

9. **flows** (lead가 merge 때 고친다. worker는 아래 줄을 보고에 그대로 싣는다). 새 IPC channel, route, CLI는 없다. 입구가 없는 동작이라 check가 잡지 못한다.
   - `project-docs/flows/areas/shell-desktop.yaml`에 새 flow:
     ```yaml
     - id: window-events
       title: "창의 열림·닫힘·focus, focus를 가진 창이 보는 workspace, 탭의 열림·닫힘을 shell main이 /host-link로 알리고 core가 lophn event로 낸다"
       actor: system
       entries: [system:window-events]
       uses: [host-link:open]
       boundary: [shell, host-queue-interface, events]
       code: [packages/shell/main/desktop/core/host-link.ts, packages/shell/main/desktop/wiring/desktop-window.ts, packages/shell/main/desktop/wiring/surface.ts, packages/protocol/host-link/frames.ts, packages/core/main/daemon/wiring/window-events.ts]
       steps:
         - "사람이 연 일반 창과 앱 전용 창이 열리면 shell main이 window frame(opened)을 보낸다. detached 탭 창과 core의 요청으로 사람 없이 연 창(agent의 browser page 창, 폰이 연 터미널 창)은 열림·닫힘·focus·viewed·tab을 모두 보내지 않는다. 연결이 닫혀 있으면 들고 있다가 다음 hello 바로 뒤에 보낸다. 이미 보낸 창은 core가 다시 떠 shell이 다시 붙어도 다시 보내지 않는다. 보내기 전에 닫힌 창은 열림도 닫힘도 보내지 않는다"
         - "창이 닫히면 closed, focus를 받으면 focused를 보낸다. focus를 가진 창이 보는 workspace가 마지막으로 보낸 것과 다르면 viewed를 보낸다"
         - "renderer가 보이는 workspace와 함께 그 layout의 탭 목록(key, kind)을 보내면 그 창의 앞 목록과 비교해 생긴 탭은 tab opened, 빠진 탭은 tab closed로 보낸다. 창의 첫 목록과 workspace를 바꾼 뒤의 첫 목록은 기준이고 보내지 않는다. 탭 id는 main이 준 wtab-<n>이고 layout key가 아니다"
         - "focus, viewed, tab은 연결이 닫혀 있으면 버린다"
         - "core의 window-events wiring이 frame을 받아 window.opened|closed|focused, workspace.viewed, tab.opened|closed를 발행자 lophn으로 낸다. workspace의 Home은 null이다. 보이는 범위는 workspace가 call 정책으로 닿는 구독자다(창 event는 Home)"
       outcomes:
         - id: published
           when: "연결이 열려 있고 듣는 쪽이 있다"
           observe: ["event:AppEventPublished", "ledger:app_event_publications"]
         - id: held
           when: "창이 열린 때 연결이 닫혀 있었다. 다음 hello 뒤 한 번 간다"
           observe: []
         - id: dropped
           when: "focus, viewed, tab을 보낼 때 연결이 닫혀 있었다"
           observe: []
       crosses_process: true
       docs: [architecture/platform.md, architecture/workspace-layout.md, architecture/event.md]
     ```
   - `project-docs/flows/areas/sessions.yaml`에 새 flow:
     ```yaml
     - id: presence-events
       title: "core가 presence 표에서 앞에 있는 host가 없어지고 생기는 순간을 presence.away·presence.back으로 낸다"
       actor: system
       entries: [system:presence-events]
       uses: [route:presence/report]
       boundary: [attention, events]
       code: [packages/core/attention/presence.ts, packages/core/attention/mod.ts, packages/core/main/daemon/wiring/attention.ts]
       steps:
         - "보고가 오거나 기기의 보고를 잊을 때와 10초마다 앞에 있는 host가 하나라도 있는지 다시 본다(앞에 있다: 폰은 앞에 보임, desktop은 focus와 idle 2분 아래, 90초 넘게 보고가 없으면 아니다)"
         - "core가 뜬 뒤 35초 동안은 보지 않고, 그 뒤 첫 판정은 기준으로만 둔다(다시 뜬 core는 사람이 떠났다 왔는지 모른다)"
         - "있다가 없어지면 presence.away, 없다가 생기면 presence.back(host: 그 보고의 기기 kind, 사람 자격의 shell main은 desktop)을 Home 범위로 낸다"
       outcomes:
         - id: away
           observe: ["event:AppEventPublished"]
         - id: back
           observe: ["event:AppEventPublished"]
         - id: settling
           when: "core가 뜬 지 35초 안이거나 첫 판정이다. 내지 않는다"
           observe: []
       crosses_process: false
       docs: [architecture/attention.md, architecture/event.md]
     ```
   - `project-docs/flows/areas/harness.yaml`의 `host-link` flow steps에 한 줄: `"host는 창이 아는 일의 알림(window, viewed, tab frame)도 올린다. core는 그것을 window-events wiring에 넘긴다(window-events)"`.

10. **문서** (lead가 고친다. 보고에 적는다). `platform.md`의 host → core 목록에 window·viewed·tab frame과 "창 열림은 shell이 한 번만 보낸다", `attention.md` 모델에 presence에서 낸 `presence.away`·`presence.back`과 35초 기준. `event.md`는 `lophn-events-guide`가 고친다.

### 정한 것

- 창 event는 detached 탭 창을 세지 않고 일반 창과 앱 전용 창을 센다: detached 창은 탭 하나의 자리다(`workspace-layout.md`).
- `window.opened`는 사람이 연 창(앱을 켤 때의 첫 창, 사람이 연 창)에만 난다. core의 요청으로 사람 없이 연 창(`openInactiveWindow`)은 알리지 않고, 알리지 않은 창은 닫힘·focus·보는 workspace·탭도 알리지 않는다: 첫 쓰임이 사람이 lophn을 열 때 그날 일정을 보고하는 job이라 agent가 browser page를 둘 창을 연 것으로 돌면 안 된다(사람, planner 결정).
- "한 번만"은 shell main이 "이 창의 열림을 core에 보냈나"를 들어 지킨다: 다시 뜬 core는 앞 창을 모르고, `hello`에 창 목록을 실어 core가 기준으로 삼으면 core가 늦게 뜬 앱 시작 때 첫 창의 열림이 기준에 묻힌다.
- 연결이 닫힌 사이의 focus·viewed·탭은 들고 있지 않는다: 붙은 뒤에는 지난 사실이고 창 열림과 달리 기다리는 쓰임이 없다.
- 탭 id는 main이 준 `wtab-<n>`이다: layout key에 file 경로가 들어(`artifact-file:<path>`) "id와 종류만"을 어긴다.
- 탭은 renderer가 보이는 workspace와 같이 보내는 목록으로 본다: Agent 탭은 layout 저장에 없어 저장을 비교하면 놓친다.
- 창이 닫혀도 layout에 남는 탭의 closed는 내지 않는다: 그 탭은 다시 열면 그대로 있다.
- presence는 core가 뜬 뒤 35초(desktop 보고 주기 30초보다 길다) 뒤 첫 판정을 기준으로 한다: 다시 뜬 core에 shell과 폰이 다시 보고할 때 `presence.back`이 나지 않게 한다. 대가: core가 뜬 직후 35초 안에 온 사람은 back이 없다(앱을 켜 창이 뜨면 `window.opened`가 난다).
- TTL로 앞에 없게 되는 것은 10초 tick으로 본다: 보고가 없어 다른 계기가 없고, 늦어도 10초다.

## 끝남

- `npm run check`가 통과한다(바꾼 package: protocol, core, shell).
- 위험 test: 없음. 이 task는 data를 쓰지 않고 권한 경계를 새로 긋지 않는다. 보이는 범위는 `lophn-events-names`의 `publish`가 보고, host link의 사람 자격 검사는 그대로다.
- 남지 않음: 없음(이름을 바꾸거나 지우지 않는다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고"를 따른다. 등록할 것: `packages/core/main/daemon/assembly.ts`의 `WIRINGS`에 `window-events` wiring(`hostLink`을 내는 host-queue wiring과 `lophn-events` wiring 뒤). renderer가 탭을 알려야 하면 고친 renderer file을 "넘길 줄"에 적는다.

- 바꾼 file
- 통과한 check
- 등록할 것: 위 `WIRINGS` 한 줄. `lophn-events` wiring이 `attention` wiring보다 앞에 있어야 한다(attention이 `ctx.lophnEvents`를 쓴다).
- 안 쓰게 된 export: 없을 것이다. 있으면 적는다.
- 정한 것: 위 "정한 것" 밖에 정한 것
- 넘길 줄: 할 일 9의 flows 줄과 10의 문서 줄. 소유 밖 file을 고쳤으면 그 자리
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 했으면 적는다
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 예: core의 요청으로 연 창을 사람이 그대로 쓰기 시작해도 그 창은 끝까지 창 event를 내지 않는다. 앱을 끄는 동안 host link가 먼저 닫히면 마지막 창의 `window.closed`가 가지 않는다. mount 전에 agent가 연 browser 탭(`takePending`)이 첫 목록에 들면 기준에 묻혀 `tab.opened`가 나지 않는다. 그 밖에 본 것
