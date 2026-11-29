# plugin-registry

shell renderer에 slot registry를 세운다: 꼴 다섯(single, list, keyed, chain, wrap)과 priority, 등록마다 error boundary와 내장으로 돌아가기, 경계의 값을 두 방향으로 검사하기, 켜진 plugin의 ui 입구를 창에 싣고 plugin 하나만 바꿔 끼우기, 창에서 잡은 실패·console을 core에 올리기. shell main은 묶은 ui를 `lophn-shell://desktop/plugins/…`로 내준다. 자리(panel, 탭, 대화 화면)를 registry로 옮기는 일은 wave 3·4다.

- 단위: plugin (wave 2)
- 선행: plugin-contract
- 소유(이 task만 고친다):
  - `packages/shell/renderer/plugins/`
  - `packages/shell/renderer/desktop/main.tsx`
  - `packages/shell/main/desktop/shell-protocol.ts`
  - `packages/shell/main/desktop/wiring/desktop.ts`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `slots.ts`(꼴, `SLOTS`, 등록 꼴, 받는 값 schema), `failures.ts`, `routes.ts`(`plugins/list`, `plugins/bundle`, `plugins/report`), ui 입구 module의 꼴과 `globalThis.__lophnPluginHost`
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 4("slot", "넘어지면 내장으로", "plugin 하나만 바꿔 끼운다", "격리가 없다"), 모양 7(경계의 값을 두 방향 다 검사, 갈래는 잡은 자리가 정한다)
  - architecture: `project-docs/architecture/workspace-layout.md`("창 틀(shell)", "`<webview>` 그릇과 층 순서": 열지 않는 것), `observability.md`(trace), `layers.md`("package 사이": shell은 core를 import하지 않는다)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`, `packages/shell/main`
  - 본보기(코드): 지금 등록 셋 `packages/shell/renderer/workspace/kinds/registry.ts`(`registerTabKind`의 Disposable), `packages/shell/renderer/commands/registry.ts`(같은 id는 나중 것이 이기고 dispose하면 앞이 산다), desktop 창만의 조각 `packages/shell/renderer/conversation/desktop-parts.ts`, 창 보안 `packages/shell/main/desktop/security.ts`와 `shell-protocol.ts`(`SHELL_CSP`, `safeJoin`), renderer 묶기 `packages/shell/renderer/build.ts`
  - 모양 참고(code는 옮기지 않는다): `../harness-lab/_report/desktop-extensibility/dsh.md`(slot registry, cardinality, error boundary + fallback)
- 계약:
  - 쓰는 것: `packages/protocol/plugins/`(slot 표와 schema, route), core route `plugins/list`·`plugins/bundle`·`plugins/report`, StateChanged `plugins`.
  - 내놓는 것(wave 3·4가 기댄다), `packages/shell/renderer/plugins/`에서:
    - `SlotRegistry`: `register(registration) → Disposable`, `replacePlugin(plugin, registrations)`(그 plugin의 등록만 갈아 끼운다), `resolve(slot, {key?, props?})`(꼴대로 선 등록들), `subscribe(listener)`
    - `SlotRegistryProvider`, `useSlot(slot, {key?})`, `<Slot name props key? />`(꼴대로 그리고 등록마다 boundary를 두며 넘어지면 다음 등록을 그린다), `usePluginSettings(plugin)`
    - `reportFailure(failure)`, `reportLog(line)`(창 → `plugins/report`, 묶어서 보낸다)
    - 켜진 plugin의 ui module을 `PluginEntry.ui.url`에서 import하고 기여의 export를 찾아 주는 loader(`pluginExport(plugin, name)`)
    - 실패 갈래: plugin 등록이 던지면 `plugin`/`render_threw`, 내장 등록이 던지면 `host`/`render_threw`, 받는 값이 schema와 안 맞으면 `host`/`props_invalid`, plugin이 준 결과가 안 맞으면 `contract`/`result_invalid`

## 정한 것

- 창 하나의 registry는 `plugins/registry.ts`의 module 값 `windowSlots` 하나다. renderer realm 하나가 창 하나이고, React 밖에서 읽는 곳(`tabKindOf`를 부르는 `shell/layout-source.ts`·`shell/global-floats/`, 창 command 표)이 이름과 꼴을 그대로 둔 채 읽어야 한다(`plugin-places-panels` 계약). 지금 탭 kind 표도 module 값이다. 실패·log를 모으는 reporter(`plugins/report.ts`)도 창 하나에 하나인 module 값이다. planner가 창 하나에 하나인 module 상태로 받았다(AGENTS.md의 "전역 mutable 상태를 두지 않는다"의 예외). test와 gallery는 `createSlotRegistry()`로 따로 만든다.
- 내장 등록은 `plugins/builtins.ts`의 목록 하나(`BUILTIN_REGISTRATIONS`)에서 오른다. `windowSlots`는 처음 쓰일 때(`register`·`resolve`를 처음 부를 때) 이 목록을 한 번 올린다. module을 읽을 때 올리지 않는 까닭: 목록이 가리키는 자리 module(탭 kind, panel)이 `windowSlots`를 import해서 순환이 생긴다. 이 task가 낼 때 목록은 비어 있다. 자리 task가 낸 목록은 넘길 줄로 오고, lead가 한 줄씩 합친다.
- 기여를 등록으로 옮기는 일은 loader 한 곳이 한다. 기여 종류(`kind`)마다 converter 하나가 `builtins.ts` 옆의 목록 file `plugins/converters.ts`의 `CONVERTERS`에 오른다. loader는 plugin 하나의 기여를 모두 converter에 넣어 나온 등록을 `replacePlugin(plugin, registrations)`에 한 번에 준다. 자리마다 따로 올리면 `replacePlugin`이 서로의 등록을 지운다. 이 task는 `component` converter(기여의 `slot`·`key`·`when`·`priority`를 그대로)만 낸다. `sidebar_panel`·`tab_kind`·`command`(모든 `where`)는 `plugin-places-panels`, `file_viewer`는 `plugin-places-files`, `sidebar_view`는 `plugin-places-sidebar-view`가 converter를 낸다. 목록 줄은 넘길 줄로 오고 lead가 합친다. converter가 없는 종류(`value`, `subscription`, `hook`, `harness`, `setting`)는 창의 slot에 서지 않는다(core와 값 자리의 일이다).
  - converter 꼴: `(contribution, ctx: {plugin, name, sha256, exportOf(name): unknown}) → SlotRegistration[]`. 
  - plugin 등록의 `render`는 `PluginRender = {plugin, name, sha256, contribution, value}`다(`value`는 찾은 export, `contribution`은 선언 그대로). 이름은 `SlotRegistration.title`에 싣는다. 내장 등록의 `render`는 그 자리가 정한 값이다.
- "더하는 자리"(`SLOTS`의 자리가 더함인 slot)의 plugin 등록은 `register`가 priority를 0으로 둔다. 같은 priority면 내장이 앞이라 plugin이 내장 위에 서지 못한다. 내장이 가진 key로 온 plugin 등록은 받지 않고 `contract`/`declaration_invalid`로 올린다. 사람이 고르는 keyed slot(`shell.file_viewer`)은 같은 key에 여럿이 서는 자리라 이 거절이 없다. 이렇게 정한 것 25를 등록하는 한 곳에서 지킨다.
- loader는 "켜진 plugin을 모두 실었다"는 상태를 낸다: `pluginsLoaded()`와 `subscribe`, React에서는 `usePluginsLoaded()`. `plugins/list`의 첫 읽기 뒤 `state: "on"`이고 `ui`가 있는 plugin마다 import와 `replacePlugin`이 끝났거나(실패도 끝이다) 읽기가 실패했으면 true다. 목록이 바뀌어 새로 실을 plugin이 생기면 다시 false가 된다. 저장한 선택(고른 보기, 고른 viewer)이 사라졌다고 정하기 전에 기다릴 때 쓴다: 창을 띄운 직후에는 아직 싣지 않은 plugin의 등록이 없다.
- 사람이 고르는 keyed slot의 `resolve(slot, {key})`는 그 key의 등록을 내장까지 모두 돌려준다. 고르는 것은 그 자리(`plugin-places-files`)의 일이다.
- 내장 등록이 그리다 던지면 `host`/`render_threw`를 올리고 그 boundary만 비운다. 등록을 빼지는 않는다. 돌아갈 다음 등록이 없고, 창 전체가 넘어지지 않게 하려는 것이다.
- 실패 한 줄은 창 하나에서 (plugin sha256, contribution, code)마다 한 번만 올린다. 같은 값으로 다시 그릴 때 같은 실패가 쌓이지 않게 하려는 것이다.
- 창의 console을 plugin log로 올리는 길: `console.log|warn|error`를 한 번 감싼다. 부른 stack에 `lophn-shell://desktop/plugins/<id>/`가 있으면 그 plugin의 `ui` log 줄로 올린다. 창의 `error`·`unhandledrejection`도 stack이 plugin 주소면 `error` 줄로 올린다. 계약의 host 객체(`{react, jsxRuntime}`)를 넓히지 않고 누구의 줄인지 가리는 길이다.
- `plugins/report`의 `window`는 `Desktop`이 IdSource로 한 번 만든 id이고, 시각은 Clock으로 받는다(AGENTS.md "코드").
- shell main은 plugin 주소의 content type을 file 이름으로 정한다(`ui.js`는 `text/javascript`, `ui.css`는 `text/css`). core가 준 글을 다른 종류로 내지 않기 위해서다. 꼴이 맞지 않는 `desktop/plugins/…` 주소는 dist에서 찾지 않고 404다.
- 함수를 내는 기여(command handler, `sidebar_view`)를 부르는 길 `runPluginFunction`을 같이 낸다. 들어가는 값과 나오는 값을 검사하고 던짐의 갈래를 정하는 일을 한 곳에서 한다.

## 할 일

1. `packages/shell/renderer/plugins/registry.ts`(React를 모른다): `createSlotRegistry({report, builtins?})`와 `windowSlots`. `SlotRegistry`는 아래를 갖는다(근거: 계약 `slots.ts`의 꼴 다섯과 등록 꼴, roadmap 모양 4 "slot"·"넘어지면 내장으로", 정한 것 25).
   - `register(registration) → Disposable`. `SLOTS`에 없는 slot은 받지 않고 `contract`/`unknown_slot`을 올린다. 더하는 자리의 규칙은 위 "정한 것"대로다.
   - `replacePlugin(plugin, registrations)`: 그 plugin의 등록과 넘어진 표시를 지우고 새 등록을 한 번에 올린다. listener는 한 번만 부른다. 다른 plugin과 내장은 그대로다.
   - `resolve(slot, {key?, props?})`: 넘어진 등록을 뺀 꼴대로의 순서다. 앞의 것이 서고, 뒤의 것이 앞이 넘어질 때 그다음이다.
     - list: priority 높은 순. 같으면 내장, 그다음 plugin id, 그다음 선언 순이다.
     - keyed: 그 key의 등록 뒤에 `*` 등록. 사람이 고르는 slot이면 그 key의 모든 등록이다.
     - chain: `when.role`이 `props.item.role`에 맞는 것만 priority 순이고, 내장이 끝이다.
     - wrap: 바깥부터 감싸는 등록, 그 뒤에 내장이다.
     - single: priority 순이다.
   - `fail(registration, failure)`: plugin 등록이면 넘어진 표시를 달아 `resolve`에서 뺀다. 내장이면 표시하지 않는다. 어느 쪽이든 `report`로 올린다.
   - `subscribe(listener)`와 `version()`: React의 `useSyncExternalStore`가 읽는다. `states(plugin)`은 `[{slot, contribution, state: "on" | "fallback"}]`이다(`plugins/report`의 `registrations`).
2. `plugins/report.ts`(근거: 계약 `failures.ts`, route `plugins/report`, roadmap 모양 7, `observability.md`).
   - `reportFailure(failure)`와 `reportLog(line)`은 창의 queue에 넣는다.
   - `startPluginReports({core, window, now})`가 1초마다, 50줄이 모이면, 그리고 `pagehide`에 `plugins/report {window, failures, logs, registrations?, rendered?}`로 묶어 보낸다. 보내지 못한 묶음은 버린다(창의 메모리에 쌓지 않는다).
   - message는 2000자, log 글은 300자로 자른다.
   - 같은 실패는 한 번만 보내고, console을 감싸는 것은 위 "정한 것"대로다.
3. `plugins/call.ts`(근거: roadmap 모양 7 "경계의 값을 두 방향 다 검사한다", 계약 "갈래는 잡은 자리가 정한다").
   - `checkProps(slot, props)`: `SLOTS[slot]`의 받는 값 schema로 본다. 틀리면 `host`/`props_invalid`다.
   - `runPluginFunction({registry, registration, input, inputSchema, resultSchema?}) → Result<unknown>`. 갈래는 셋이다.
     - 입력이 틀리면 `host`/`props_invalid`이고 plugin을 부르지 않는다.
     - 던지거나 reject하면 `plugin`/`handler_threw`다.
     - 결과가 틀리면 `contract`/`result_invalid`다.
     - 셋 다 `registry.fail`을 거친다.
4. `plugins/slot.tsx`.
   - `SlotRegistryProvider`: 기본값은 `windowSlots`다.
   - `useSlot(slot, {key?, props?})`: `resolve`를 `version`으로 구독한다.
   - `<SlotItem slot registration props next? children? />`: 주어진 등록 하나를 등록마다의 error boundary(class component) 안에 그린다.
     - plugin 등록이면 `checkProps`를 지난 뒤 props에 `settings`(`usePluginSettings`)를 더해 `render.value`를 그린다.
     - 내장 등록이면 `render`를 component로 그린다.
     - 던지면 `registry.fail`(plugin은 `plugin`/`render_threw`, 내장은 `host`/`render_threw`)을 부르고 아무것도 그리지 않는다.
   - `<Slot name props key? fallback? />`: 꼴대로 그린다.
     - list: 모두를 `<SlotItem>`으로 그린다.
     - keyed·single·chain: 첫 등록을 그리고, `next`는 같은 props로 `resolve`의 다음을 그리는 component다.
     - wrap: 바깥부터 `children`으로 감싼다.
     - 아무것도 서지 않으면 `fallback`이다.
   - render가 component가 아닌 자리(탭 kind 정의, panel 정의, command 정의)는 `resolve`로 읽고 plugin 등록만 `<SlotItem>`으로 그린다. 이것을 file 머리 주석에 쓴다.
5. 목록 file 둘을 만든다. `plugins/builtins.ts`에는 `BUILTIN_REGISTRATIONS`(빈 목록)를, `plugins/converters.ts`에는 `CONVERTERS`(`component` 하나)와 converter type을 둔다. 꼴은 위 "정한 것"이다. 뒤에 오는 줄은 자리 task의 넘길 줄이다.
6. `plugins/loader.tsx`(근거: roadmap 모양 4 "plugin 하나만 바꿔 끼운다", 계약의 ui 입구 module 꼴, route `plugins/list`·`plugins/reload`의 `render`).
   - module을 처음 읽을 때 `globalThis.__lophnPluginHost = {react, jsxRuntime}`(창의 `react`, `react/jsx-runtime`)를 둔다.
   - `<PluginLoader core window now />`는 `plugins/list`를 `useFollowedRead`로 읽는다. `plugins`와 `settings`가 바뀌면 다시 읽는다(설정 값이 `PluginEntry.settings`로 온다).
   - 기계가 가진 plugin 가운데 `state: "on"`이고 `ui`가 있는 것은 `ui.url`이 바뀌었을 때만 아래를 한다. url이 같으면(설정만 바뀌었으면) 등록을 그대로 두고 설정 context만 바꾼다.
     - `import(url)`로 module을 읽는다.
     - 같은 자리의 `ui.css`를 `<link rel="stylesheet">` 하나로 바꿔 단다.
     - 기여를 `CONVERTERS`로 옮겨 `windowSlots.replacePlugin`에 준다.
   - 사라지거나 꺼지거나 `ui`가 없어진 plugin은 `replacePlugin(plugin, [])`를 부르고 link를 뗀다. 다른 plugin은 건드리지 않는다.
   - import가 실패하면 `plugin`/`bundle_failed`(place `bundle`)를 올리고 그 plugin의 등록을 두지 않는다. 선언한 export가 없거나 꼴이 틀리면 그 기여만 `contract`/`declaration_invalid`(place는 slot 이름)를 올린다.
   - 갈아 끼운 뒤 다음 frame까지 그 plugin의 실패가 없으면 `rendered: {plugin, sha256, ok: true}`, 있으면 `ok: false`를 보낸다. `states`가 바뀌면 `registrations`를 보낸다.
   - `pluginsLoaded()`·`usePluginsLoaded()`는 위 "정한 것"대로다.
   - `pluginExport(plugin, name)`: 실은 module의 named export다. `usePluginSettings(plugin)`: 그 plugin의 `PluginEntry.settings`다.
7. `desktop/main.tsx`: `Desktop`을 `SlotRegistryProvider registry={windowSlots}`로 감싼다. 그 안에 `<PluginLoader>`를 한 번 둔다(root 범위의 core, 이 컴퓨터의 plugin만). window id(`crypto.randomUUID()`를 IdSource로)와 Clock은 여기서 만든다. 근거: 정한 것 10, AGENTS.md "코드".
8. `packages/shell/main/desktop/shell-protocol.ts`: `createShellHandler`의 option에 `pluginBundle?(input: {plugin, sha256, file}) → Promise<string | null>`을 더한다.
   - host `desktop`의 path가 `/plugins/`로 시작하면 dist를 보지 않는다. 대신 `/plugins/<id>/<sha256>/<file>` 꼴인지 본다: 정확히 세 조각, id는 계약 `pluginIdSchema`, sha256은 소문자 hex 64자, file은 `ui.js | ui.css`다.
   - 꼴이 맞을 때만 `pluginBundle`을 부른다. null이거나 꼴이 틀리면 404다.
   - header는 지금 `headers()` 그대로(CSP, nosniff)이고, HEAD는 body가 없다.
   - `wiring/desktop.ts`: `pluginBundle`을 `ctx.coreInternal("read", "plugins", "bundle", input)`으로 채운다. ok면 `value.text`, 아니면 null이다.
   - 근거: 계약 정한 것(묶은 ui는 core가 hash를 본 뒤 내주고 shell main이 같은 origin에 세운다, CSP를 넓히지 않는다). `security.ts`의 격리 기본값은 고치지 않는다(격리를 더하지 않는다: roadmap 모양 4 "격리가 없다").
9. 위험 test를 쓴다. `plugins/registry_test.ts`(registry·call은 React 없이)와 `packages/shell/main/desktop/shell-protocol_test.ts`(가짜 fs와 가짜 `pluginBundle`)이고, 무엇을 보는지는 "끝남"에 있다.
10. `project-docs/flows/`.
    - `areas/shell-desktop.yaml`의 `# ---------- extension ----------` 묶음에 flow `plugin-ui-load`를 더한다.
      - `entries: [system:plugin-ui-load]`, `actor: shell`, `uses: [route:plugins/list, route:plugins/bundle, route:plugins/report]`
      - `code`: `packages/shell/renderer/plugins/`, `packages/shell/main/desktop/shell-protocol.ts`, `crosses_process: true`
      - steps: 위 6·8의 줄
      - outcomes:
        - `loaded`(observe `request:core`: `rendered.ok`가 true인 `plugins/report`)
        - `bundle-failed`(`disk:<data root>/logs/plugins/<id>.failures.jsonl`)
        - `fallback`(plugin 등록이 던졌거나 받는 값이 틀려 다음 등록이 섰다. 같은 disk)
        - `bundle-refused`(꼴이 틀린 주소, `response` 404)
    - `tests/shell.yaml`에 test file 둘을 이 outcome으로 올린다.
    - `node tools/flows.ts check --file project-docs/flows/areas/shell-desktop.yaml`로 확인한다.

## 끝남

- `npm run check`가 통과한다. `node packages/shell/renderer/build.ts`가 된다.
- 위험 test:
  - "넘어진 plugin 등록은 resolve에서 빠지고 다음 등록이 서며(keyed·chain의 끝은 내장), 그 plugin을 다시 실으면 다시 선다"
  - "더하는 자리에서 plugin 등록은 priority를 높여도 내장 뒤에 서고, 내장의 key로 오면 받지 않고 `contract`/`declaration_invalid`가 남는다"
  - "lophn이 준 값이 schema와 안 맞으면 plugin을 부르지 않고 `host`/`props_invalid`, plugin이 준 결과가 안 맞으면 `contract`/`result_invalid`, 던지면 `plugin`/`handler_threw`가 남는다"
  - "`lophn-shell://desktop/plugins/…`는 꼴이 맞을 때만 core가 준 글을 내주고, `..`·다른 file·틀린 hash·조각 수가 다른 주소는 404이며 dist의 file도 내주지 않는다"
- 남지 않음: 없음(새 module이다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/shell/main/desktop/core/allowlist.ts`의 `RENDERER_MEMORY_ROUTES`에 `memory:plugins/report`를 더한다. 이 task가 더한 i18n key가 있으면 그 목록(`packages/design/i18n/catalog/`)을 적는다.
- 안 쓰게 된 export
- 정한 것
- 넘길 줄
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 없으면 "없음"
