# a2ui-harness-widget

agy GUI가 답 글의 `<agent-embed src="file:///…/widget.html">`를 agy처럼 대화 안에 그린다: adapter가 tag를 message 항목의 `widgets`로 바꾸고, desktop 대화가 그 file을 artifact와 같은 봉한 view(폴더 밖 읽기와 바깥 network를 막음)로 높이 450px(넓은 창 800px)까지 끼우며, 더 크면 [Open]이 artifact 탭(file source)으로 연다. A2UI surface가 아니라 보기만 하고 누른 것은 agent에게 돌아가지 않는다. 폰은 webview가 없어 한 줄로 둔다. `packages/mobile`은 `npm run check` 밖이라 끝남에 `cd packages/mobile && npm ci && npm run typecheck && npm test`가 든다.

- 단위: a2ui-harness (wave 4)
- 선행: a2ui-harness-blocks, a2ui-web-conversation, a2ui-phone-conversation
- 소유(이 task만 고친다):
  - `packages/core/harness-gui/agent-embed.ts`(새 file: tag 찾기, 그 agy 대화의 artifact 폴더 안인지 보기), `packages/core/harness-gui/acp-client/projector.ts`
  - widget file을 읽는 core 쪽(그 폴더 안만): `packages/protocol/acp/routes.ts`, `packages/core/main/daemon/wiring/acp-widgets.ts`(새 file)
  - 봉한 view: `packages/shell/main/harness-widget/`(새 폴더: view, 품은 Tailwind file 하나, 테마 변수 짝과 `themechange`)
  - 대화 줄: `packages/shell/renderer/conversation/message-list/{message-body.tsx,harness-widget.tsx}`(`harness-widget.tsx`는 새 file)
  - 폰 한 줄: `packages/mobile/src/screens/session/thread.tsx`
  - shell 통로(새 file): `packages/shell/ipc/harness-widget.ts`, `packages/shell/preload/harness-widget.ts`, `packages/shell/preload/harness-widget-api.ts`, `packages/shell/main/desktop/wiring/harness-widget.ts`
  - Tailwind 복사: `packages/shell/renderer/build.ts`
  - [Open]의 artifact 탭: `packages/shell/main/artifact/{serve.ts,electron-session.ts,theme-css.ts}`
  - gallery: `tools/wireframes/pages/screens/harness-gui.tsx`, `packages/shell/renderer/conversation/agent-tab-fake-source.ts`(wave 3의 a2ui-web-conversation 뒤에 고친다)
- 읽을 것:
  - 재료: `project-docs/products/roadmap/a2ui.md`의 "harness 자신의 화면 기능: agy의 generative UI"(tag 꼴, 높이, Tailwind URL, 테마 변수, 읽는 file의 범위)
  - 계약: `project-docs/plan/a2ui/tasks/a2ui-contract.md`의 "ACP"(`widgets`)
  - architecture: `harness-gui.md`, `artifact.md`(봉한 view와 file source), `agent-chat.md`(지키는 것 16·17), `acp.md`("ledger 밖의 ACP")
  - boundary·module: `boundary-catalog.yaml`의 `harness-host-core`, `shell`, `acp`, `module-catalog.yaml`의 `packages/core/harness-gui`, `packages/shell/main`
  - 본보기: `packages/shell/main/artifact/`(봉한 view와 navigation 막기), `packages/shell/main/app-frame/overlay-security.ts`
  - skill: `.claude/skills/harness-gui/SKILL.md`
- 계약:
  - 쓰는 것: ACP message 항목의 `widgets?: [{path, title}]`(계약 task가 고정), `SurfaceView`가 선 대화 줄(a2ui-web-conversation)
  - 내놓는 것: 대화 줄 종류 하나(harness widget 줄). 계획 `plugin`의 대화 재조립과 `plugin-harness-registry`가 이 줄과 adapter 조각을 넘겨받는다.

## 정한 것

- 이 일은 README의 `a2ui-harness-blocks`에서 떼어 wave 4에 둔다: A2UI와 다른 길(봉한 webview, 품은 Tailwind, core의 file 읽기)이라 한 session에 블록 일과 같이 끝나지 않고, agy adapter와 대화 줄·폰 줄을 wave 3의 세 task와 같이 고친다.
- Tailwind는 정확히 고정한 npm package의 browser build file 하나를 품고 run 중에는 아무것도 받지 않는다(planner가 정함). 판은 이 task가 agy의 skill이 기대는 Tailwind 판을 보고 고르고, package 이름·판·file의 sha256을 이 절에 적는다.
- widget은 artifact와 다른 봉한 partition(`persist:lophn-harness-widget`)에 둔다: Tailwind URL 하나를 품은 file로 답하려면 그 partition의 `https` 요청을 받아야 하는데, artifact partition에 걸면 모든 artifact의 규칙이 바뀐다. 봉하는 일(권한 거절, download 취소, 죽은 proxy와 probe)은 `packages/shell/main/artifact/`의 것을 import해 쓰고 베끼지 않는다.
- widget file은 shell main이 디스크에서 직접 읽지 않고 core route로 받는다: 그 대화의 artifact 폴더는 GUI handle이 사는 core 컴퓨터에 있고, 폴더 검사를 handle의 상태(그 대화가 낸 `widgets`)와 같은 곳에서 한다.
- 읽는 file은 그 대화가 실제로 낸 `widgets`의 path이고 realpath가 그 agy 대화의 artifact 폴더(`~/.gemini/antigravity-cli/brain/<대화>/`) 안인 일반 file, 4 MiB 이하만이다: 화면이 아무 path나 물어 읽지 못하게 하고(roadmap "읽는 file의 범위"), 크기 상한은 artifact scheme(`artifact.md` 지키는 것 5)과 같다.
- 넓은 창은 widget 줄이 놓인 대화 칸 폭이 960px 이상인 때다: 상한(450px / 800px)을 창이 아니라 줄이 놓인 칸이 정해 좁은 pane에서도 맞는다.
- [Open]은 줄 오른쪽 끝에 늘 두고, 내용이 상한보다 길면 줄 안은 상한에서 scroll한다: 단추 자리를 내용 길이에 따라 옮기지 않는다(`ui-design` "모든 화면의 규칙").

## 할 일

1. 먼저 agy의 꼴을 확인한다(읽기만): 사람의 `agy` 실행 파일 안의 내장 skill `generative_ui` 글을 `python3 -I`의 `mmap`·`find`로 찾아(`harness-gui` skill "조사 먼저") `<agent-embed>`의 속성(제목 칸이 있는지), Tailwind 판과 host가 넣는 설정, host가 넣는 CSS 변수 이름 전부, `themechange` event를 어디에 어떻게 보내는지, 크기를 어떻게 정하는지를 정한 것에 적는다. 실행하지 않는다. 근거: roadmap "harness 자신의 화면 기능: agy의 generative UI".
2. `packages/core/harness-gui/agent-embed.ts`(새 file, 순수): `brainFolder(home, conversation)`, `takeEmbeds(text, folder) → {text, widgets: {path, title}[]}`(`src`의 `file://` URL을 풀어 절대 path가 `folder` 안이고 `..` 마디가 없고 `.html`이면 widget으로 빼고 글에서 지운다. 밖이면 글로 둔다. `title`은 1에서 본 속성, 없으면 null). 근거: roadmap "읽는 file은 그 agy 대화의 artifact 폴더 안만이다".
3. `packages/core/harness-gui/acp-client/projector.ts`: agent 글을 저장하는 곳(`closeStream`과 replay. a2ui-harness-blocks가 `takeBlocks`를 둔 같은 자리)에서 `takeEmbeds`를 거쳐 `body.widgets`를 채운다. 폴더의 `home`은 agy를 띄운 env의 home, `conversation`은 ACP session id(= agy conversation id, `harness-gui.md` "Antigravity")다. 근거: 계약 "ACP"(`widgets`).
4. route `acp/widget_read {session, path}`(`packages/protocol/acp/routes.ts`, `defineFile`, actors `user`, errors는 옆 route의 `codingErrors`)와 handler `packages/core/main/daemon/wiring/acp-widgets.ts`(새 wiring): `ctx.peek.terminalAgents`로 그 session의 handle을 찾고, harness가 `antigravity`이며 `path`가 `handle.state().items`의 어느 message `widgets`에 있고 `brainFolder(home, state.session.cli_session)` 안인지 realpath로 다시 보고, symlink를 따르지 않고 열어 일반 file이며 4 MiB 이하일 때만 `text/html` bytes로 준다. 그 밖은 모두 `not_found`, handle이 없으면 `not_found`, 준비 전이면 `unavailable`. 근거: 정한 것, 본보기 `acpImageRead`와 `terminal-agents/gui.ts`의 `readImage`.
5. 봉한 view `packages/shell/main/harness-widget/`(근거: `artifact.md` 지키는 것 5·7·11·12·13, 본보기 `packages/shell/main/artifact/`, `app-frame/overlay-security.ts`):
   - `session.ts`: partition `persist:lophn-harness-widget`을 artifact와 같은 방법으로 봉한다(정한 것). scheme `lophn-widget://w-<path sha256 앞 24자>/widget.html?mount=<n>`.
   - `serve.ts`(순수 handler, fs·core 읽기는 인자): 등록된 host의 `widget.html` GET·HEAD만 core에서 받은 bytes로 답하고, `https` 요청은 정한 Tailwind URL(`https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js`) 하나만 품은 file로 답하며 나머지는 모두 거절한다. CSP는 `default-src 'none'`, `script-src 'self' 'unsafe-inline' <그 URL>`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob:`, `font-src 'self' data:`, `connect-src 'none'`, `form-action 'none'`, `base-uri 'none'`.
   - `theme.ts`: agy 변수 이름(1에서 본 전부, `--background`, `--card`, `--foreground`, `--primary`, `--chart-1`…`6` 등)을 lophn token 변수에 짝짓는 `AGY_THEME_VARS`와, 문서 head에 넣을 CSS(token 정의 + 지금 appearance + 짝, `artifact/theme-css.ts`의 `artifactDocumentCss` 꼴). appearance가 바뀌면 열린 widget 문서의 CSS를 바꾸고 1에서 본 꼴로 `themechange`를 보낸다.
   - `view.ts`: 창이 연 요청(`session`, `path`, 탭의 `machine`)을 받아 caller를 검사하고(`desktop/ipc-guard.ts`), 그 컴퓨터의 core에서 `acp/widget_read`로 bytes를 받아(`desktop/viewer/machine-route.ts`의 규칙) host를 등록하고 `src`를 돌려준다. guest 붙이기는 그 src 한 번만, partition·preload는 main이 정한 값으로(artifact 지키는 것 13). navigation은 `artifact/navigation.ts`의 판단을 쓴다(같은 host만, `http`·`https`는 입력 직후면 renderer에 알려 browser 탭, `window.open`은 거절).
   - Tailwind file: 고른 package를 root `package.json`에 정확한 판으로 두고(등록할 것), `packages/shell/renderer/build.ts`가 그 file을 renderer dist의 `harness-widget/`로 복사하며, main은 artifact kit처럼 `ctx.rendererDist()`에서 읽는다(`desktop/wiring/artifact.ts`의 `kit`). 없으면 그 요청은 404다. root `package.json`의 의존 줄은 lead가 단다(등록할 것).
   - 통로(새 file): IPC channel `packages/shell/ipc/harness-widget.ts`(`shell:harness-widget-open`과 schema, open-link event), guest preload `packages/shell/preload/harness-widget.ts`(내용 높이를 `sendToHost`로 올리는 것뿐. `ipc/app-content-size.ts`의 `readContentSize` 꼴), shell preload api `packages/shell/preload/harness-widget-api.ts`, desktop wiring `packages/shell/main/desktop/wiring/harness-widget.ts`.
6. 대화 줄 `packages/shell/renderer/conversation/message-list/harness-widget.tsx`(새 file)와 `message-body.tsx`의 갈래: `BodyPart`의 `harness_widget` part(계약 task가 둔다)마다 줄 하나. desktop 창(`useDesktopParts()`가 있음)이면 제목(없으면 file 이름)과 줄 오른쪽 끝 [Open], 아래 `app-frame/webview-host.tsx`로 그린 guest다. 높이는 guest가 알린 내용 높이와 상한(정한 것의 450px / 800px) 가운데 작은 것이다. [Open]은 그 file을 artifact 탭의 file source로 연다(`AgentViewHost.openFile`과 같은 길, `.html`은 artifact 탭. 이 컴퓨터의 탭일 때만). 그 artifact 탭도 줄 안 view와 같게 그린다(할 일 6-1). desktop 창이 아니면 한 줄 글. 문구는 `packages/design/i18n/catalog/conversation.ts`의 새 key. 근거: 계약 "ACP"(`widgets`), `agent-chat.md` 지키는 것 16·17, roadmap 높이 규칙.
   - 6-1. [Open]으로 연 artifact 탭(planner가 정함, 근거 `artifact.md` 지키는 것 5·7): `electron-session.ts`가 artifact partition의 `https` 요청 가운데 고정한 Tailwind URL 하나만 품은 file(5의 것과 같은 bytes)로 답하고 나머지는 지금처럼 죽은 proxy로 막는다. `serve.ts`는 file source이고 root가 agy 대화의 artifact 폴더(`brainFolder`와 같은 규칙, shell main 쪽 사본) 안인 응답에만 CSP `script-src`에 그 URL을 더하고, `theme-css.ts`의 문서 CSS에 `AGY_THEME_VARS` 짝을 그 응답에만 붙인다. 다른 artifact의 CSP, root 밖 읽기 금지, 크기 상한, 다른 바깥 URL 금지는 그대로다.
   - `BodyPart`의 `harness_widget` part와 `message-body.tsx`의 `null` 갈래는 계약 task가 둔다. 이 task는 그 갈래를 채운다. `partsOf`가 `item.widgets`를 그 part로 옮기지 않았으면 고치지 말고 보고에 적는다.
7. 폰 한 줄 `packages/mobile/src/screens/session/thread.tsx`의 `Body`: widget part는 `Line` 한 줄(제목과 "컴퓨터에서 연다"는 뜻의 글, `packages/design/i18n/catalog/mobile-session.ts`의 `mobile.session.label.*` 새 key). 근거: 이 brief 머리("폰은 webview가 없어 한 줄"), `remote.md`.
8. gallery: harness GUI 대화에 widget 줄이 있는 page 하나(`harness-gui-widget`)를 `tools/wireframes/pages/screens/harness-gui.tsx`에, 그 장면을 `agent-tab-fake-source.ts`에 더한다. gallery에는 `<webview>`가 없어 빈 자리가 그려진다(`ui-design` skill "함정"). 근거: `ui-design` skill.
9. `project-docs/flows/`(`flows` skill): `areas/harness.yaml`에 `route:acp/widget_read`의 flow(outcome `read`, `not_found`(목록에 없는 path, 폴더 밖, 일반 file 아님, 상한 초과, handle 없음), `unavailable`, `risk: [sandbox]`)와 `ipc:shell:harness-widget-open`의 flow(봉한 view를 연다. outcome `opened`, `forbidden`(caller), `not_found`), `harness-gui-publish`에 "agy 답의 폴더 안 `<agent-embed>`는 `widgets`, 밖은 글" step. `areas/projects.yaml`의 `artifact-open`에 "agy 대화 폴더의 file source는 품은 Tailwind와 테마 변수로 그린다" step. `tests/core-rest.yaml`·`tests/shell.yaml`에 새 test file과 `covers`. `tests/mobile.yaml`은 test를 더하지 않으면 그대로다.

## 끝남

- `npm run check`가 통과한다.
- `node packages/shell/renderer/build.ts`가 서고 dist의 `harness-widget/`에 Tailwind file이 있다.
- `cd packages/mobile && npm ci && npm run typecheck && npm test`가 통과한다.
- 위험 test: "widget은 그 agy 대화가 낸 `widgets`에 있고 그 대화의 artifact 폴더 안인 일반 file만 읽고, `..`·밖을 가리키는 symlink·다른 대화의 폴더·목록에 없는 path는 `not_found`다."(`acp-widgets_test.ts`, 임시 폴더 하나)
- 위험 test: "widget view는 자기 `widget.html`과 고정한 Tailwind URL 하나에만 답하고 다른 `https` 요청과 scheme path는 모두 거절한다."(`harness-widget/serve_test.ts`, 순수 handler. 바깥 network를 죽은 proxy로 막는 것은 artifact 봉하기의 probe가 본다)
- 위험 test: "artifact partition은 고정한 Tailwind URL 하나에만 답하고, 그 URL은 agy 대화 폴더 안의 file source 응답 CSP에만 들며, 다른 artifact의 CSP와 다른 바깥 URL 거절은 그대로다."(`packages/shell/main/artifact/serve_test.ts`, 순수 handler)
- (화면) `npm run wireframes`가 되고, gallery의 `harness-gui-widget`이 widget 줄(제목, [Open], guest 자리)로 그려진다.
- 남지 않음: `grep -rln "gstatic" packages --include=*.ts --include=*.tsx`가 `packages/shell/main/harness-widget/`(Tailwind URL 상수 한 곳)와 그것을 import하는 `packages/shell/main/artifact/` 밖에서 0줄이다.

## 보고

- 바꾼 file
- 통과한 check. 무엇으로 확인했는지(test, gallery)와 실제 agy turn에서는 못 봤다는 것(roadmap: `agy acp`에서 skill이 붙는지 확인하지 못했다), 사람이 해 볼 것(무엇을 치고 무엇이 보여야 하는지)
- 등록할 것: preload·IPC channel 목록(`packages/shell/preload/shell.ts`의 api, main build의 preload entry, `packages/shell/main/desktop/main.ts`의 wiring), `packages/core/main/daemon/assembly.ts`(`acp-widgets` wiring), `package.json`(고른 Tailwind package와 정확한 판), i18n catalog `packages/design/i18n/catalog/{conversation.ts,mobile-session.ts}`의 새 key, `project-docs/flows/`(위 할 일 9)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것(1에서 본 agy의 꼴, Tailwind package·판·sha256)
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
