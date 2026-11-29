# plugin-places-files

file을 여는 화면을 등록으로 바꾼다: 내장 viewer(md 편집기, text 편집기, 그림, pdf)가 slot `shell.file_viewer`에 확장자·file 이름으로 서고, 기계가 가진 plugin의 component가 같은 slot에 더한다. 같은 file을 여는 것이 여럿이면 탭에서 사람이 고르고 고른 것을 확장자마다 기억한다. 내장 viewer는 늘 선택지에 남고 고르기 전에는 내장이 연다.

- 단위: plugin-places (wave 3)
- 선행: plugin-registry
- 소유(이 task만 고친다):
  - `packages/shell/renderer/editor/document-view.tsx`
  - `packages/shell/renderer/editor/model.ts`
  - `packages/shell/renderer/editor/media-file-view.tsx`
  - `packages/shell/renderer/editor/text-file-view.tsx`
  - `packages/shell/renderer/editor/view-bar.tsx`
  - `packages/shell/renderer/editor/view-bar.module.css`
  - `packages/shell/renderer/editor/viewers/`
  - `packages/shell/renderer/workspace/kinds/document-editor.tsx`
  - `packages/core/config/shell-settings.ts`
  - `tools/wireframes/pages/screens/project-files/viewer-choice.tsx`
  - `tools/wireframes/pages/screens/project-workspace.tsx`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `file_viewer` 기여(`match`, `body`), slot `shell.file_viewer`(keyed, 사람이 고름, 더하는 자리), 받는 값 `{path, readOnly, file: {read, write?, watch}, settings}`
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 3 "file을 여는 화면"(읽고 쓰는 것은 지금 권한 그대로: component는 창이 file을 여는 길로), "실제 쓰임 조사"의 file 화면 줄, 정한 것 24·25
  - architecture: `project-docs/architecture/workspace-layout.md`("탭 안에서 연 것의 자리"), `appearance.md`(설정 값 꼴은 볼 것만)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`, `packages/core/config`
  - 본보기(코드): `packages/shell/renderer/editor/model.ts`(`fileKindOf`), `editor/document-view.tsx`(`DocumentView`), `editor/sessions.ts`(창의 file 읽기·쓰기·watch 통로), `workspace/kinds/document-editor.tsx`, 설정 선언 `packages/core/config/shell-settings.ts`
- 계약:
  - 쓰는 것: `packages/shell/renderer/plugins/`의 `SlotRegistry`, `<Slot>`, `pluginExport`(`plugin-registry`), editor의 `EditorSessions.files`.
  - 내놓는 것: 설정 `shell.file_viewers`(확장자 → 고른 viewer의 contribution id, 이 기계의 것), 내장 viewer 등록 이름 `builtin:markdown`·`builtin:text`·`builtin:image`·`builtin:pdf`. 앱이 가진 plugin의 `file_viewer`(app_screen body, 인자 `path`)는 같은 slot에 `app-declaration`이 올린다.

## 정한 것

- 내장 등록의 `render`는 이름(`markdown`·`text`·`image`·`pdf`)이고 `DocumentView`가 지금 component(`TextFileView`, `MediaFileView`)로 직접 그린다: 내장 viewer는 저장 session과 `FileFrame`이 필요해 plugin이 받는 값(`{path, readOnly, file, settings}`)으로 줄일 수 없다.
- plugin·앱 등록은 `title`(기여의 `title`)을 칸으로 들고 `render`는 받는 값을 받는 component다: 고르기 menu의 글은 `SlotRegistration.title`이다.
- `shell.file_viewers`의 값은 `{[key]: viewer id}`이고 항목 200개까지다. key는 점 없는 소문자 확장자, 확장자가 없으면 file 이름이다. viewer id는 `builtin:<이름>`, `plugin.<plugin>.<id>`, `app.<app>.<id>`다: command id·탭 kind 이름과 같은 꼴이라 이름 규칙을 따로 두지 않는다. 기억한 id가 지금 후보에 없으면 내장이 열고 값은 지우지 않는다.
- 고르기는 후보가 둘 이상일 때만 선다: plugin viewer가 없는 사람에게 화면이 바뀌지 않는다.
- 고르기는 `view-bar.tsx`의 context(`ViewerChoiceContext`)를 `FileActions`가 읽어 그린다: `editor/file-frame.tsx`는 이 task의 소유가 아니고 내장 viewer 셋이 모두 `FileActions`를 거친다.
- plugin viewer 탭의 머리에는 고르기만 있고 Info·Delete·저장 상태는 없다: `FileFrame`이 내장 편집기의 저장 session에 묶여 있고 문서에 요구가 없다.
- viewer를 바꾸기 전에 `sessions.leave(path)`로 마지막 고침을 내보내고, 사람이 남기기를 고르면 바꾸지 않는다: 탭 닫기와 같은 길이라 저장 안 된 고침이 다른 viewer 뒤로 숨지 않는다.
- plugin viewer가 넘어지면 그 탭은 내장 viewer로 그리고 기억한 것은 그대로 둔다: plugin을 고쳐 다시 실으면 같은 viewer로 돌아온다(roadmap 모양 4 "넘어지면 내장으로").
- gallery page는 Drafts가 아니라 Screens에 바로 둔다: 고르기가 서는 곳이 이미 Screens가 그리는 renderer component(`FileActions`) 안이라 Drafts에 그리면 그 component를 베껴야 한다(`ui-design`: gallery는 그림을 따로 그리지 않는다).

## 할 일

1. 기댈 것을 연다. `packages/protocol/plugins/`의 `file_viewer` 기여(`match`, `body`), `slots.ts`의 `shell.file_viewer` 받는 값 schema(특히 `file.read`·`file.write`·`file.watch`의 꼴)와 `SlotRegistration.title`. `packages/shell/renderer/plugins/`에서 `resolve`·`useSlot`(사람이 고르는 slot에서는 그 key의 등록을 모두 준다), 고른 등록 하나를 boundary 안에 그리는 component, 기여 종류마다 converter를 거는 loader의 자리, 내장 등록을 싣는 `builtins` 목록 file, `pluginExport`·`usePluginSettings`·`reportFailure`. 계약이 말한 것이 없으면 고치지 말고 멈춰 보고의 "계약 바꾸기 요청"에 적는다. 근거: `plugin-contract`의 "slot과 등록", `plugin-registry`의 계약.
2. gallery를 먼저 그린다. `editor/view-bar.tsx`에 `ViewerChoiceContext`(`{candidates: [{id, title, source}], chosen, onChoose(id)}`)와 `ViewerChoice`(작은 ghost 단추에 지금 viewer 이름, 누르면 design `Menu`로 후보를 보이고 고른 것에 `shellIcons.current`)를 더하고, `FileActions`가 context가 있으면 맨 앞에 `ViewerChoice`를 그린다. 모양은 `view-bar.module.css`. gallery는 새 file `tools/wireframes/pages/screens/project-files/viewer-choice.tsx`에 가짜 registry(내장 Markdown과 가짜 plugin "Slides" 하나)로 그리고 `tools/wireframes/pages/screens/project-workspace.tsx`에 page 둘을 더한다: `new-viewer-choice`(md file, 고르기 menu를 `useDrive`로 연 상태), `new-viewer-plugin`(가짜 plugin component가 그린 본문, 머리에 고르기). 가짜 registry는 6단계에서 창의 registry와 `shell.file_viewers`로 바뀐다. 근거: `ui-design` skill, `brief-template.md`의 화면 task 규칙.
3. 내장 viewer를 등록으로 바꾼다. 새 file `editor/viewers/registry.ts`에 `BUILTIN_FILE_VIEWERS`(slot `shell.file_viewer`, owner builtin, priority 0, `builtin:markdown`은 key `md`·`markdown`, `builtin:image`는 `png`·`jpg`·`jpeg`·`gif`·`webp`·`svg`, `builtin:pdf`는 `pdf`, `builtin:text`는 `*`), `viewerKeyOf(path)`, `viewerIdOf(registration)`, `viewerCandidates(path, registrations)`(그 file에 맞는 내장 하나와 key가 맞는 plugin·앱 등록, 내장이 맨 앞)를 둔다. 확장자 목록은 `editor/model.ts`의 표 하나로 옮겨 `fileKindOf`와 등록이 같이 쓴다(`fileKindOf`는 `openFile`의 html 갈래가 그대로 쓴다). 내장 넷은 `plugin-registry`의 `builtins` 목록 file에 한 줄로 싣는다(그 task의 file이라 넘길 줄이다). 근거: 이 brief의 "내놓는 것", roadmap 모양 3 "file을 여는 화면", 정한 것 24.
4. plugin 기여를 등록으로 바꾸는 converter를 낸다. `editor/viewers/registry.ts`의 `fileViewerRegistrations(entry: PluginEntry)`: `file_viewer` 기여마다 `match.extensions`와 `match.names`의 key 하나에 등록 하나(owner `{kind: "plugin", plugin, sha256}`, contribution은 기여 id, `title`, priority 100, render `pluginExport(plugin, body.component)`). `plugin-registry` 폴더의 converter 목록 file에 `file_viewer` 종류로 거는 한 줄은 lead에게 넘길 줄이다. 켜진 plugin을 고르고 `replacePlugin`으로 갈아 끼우는 것은 loader가 한다. 이 task는 `plugins/list`를 읽지 않는다. 근거: 계약의 기여 표 `file_viewer` 줄, "더하는 자리"의 규칙.
5. 고른 것을 기억할 설정을 낸다. `packages/core/config/shell-settings.ts`에 `fileViewersSetting`(key `shell.file_viewers`, 위 정한 것의 값 꼴, 기본 `{}`, locked 아님, 영어 description)을 `diffViewSetting` 옆에 두고 `shellSettings`에 더한다(config wiring이 이 목록을 싣는다). 창 쪽은 새 file `editor/viewers/viewer-choice.ts`의 `useViewerChoice(core)`: `workspace/source-control/diff-setting.ts`와 같은 꼴(`settings/list`로 읽고 `useStateChanged(["settings"], …, useMachineEventClient(null))`로 다시 읽고 `settings/update`로 record 전체를 쓴다). `core`는 `workspace/kinds/document-editor.tsx`에서 `host.machineData(null).core`(이 컴퓨터)다. 근거: `architecture/settings.md` "shell의 사본"(창이 그리는 설정), `appearance.md`(설정 값은 볼 것만).
6. `DocumentView`가 등록에서 고른다. `editor/document-view.tsx`: `fileKindOf` 갈래를 지우고 `useSlot("shell.file_viewer", {key: viewerKeyOf(path)})`와 `BUILTIN_FILE_VIEWERS`로 후보를 만들고, 기억한 id가 후보에 있으면 그것, 없으면 내장을 그린다. 내장은 이름으로 `TextFileView`·`MediaFileView`, 나머지는 7단계의 `PluginFileView`다. 후보가 둘 이상이면 `ViewerChoiceContext`를 내리고 `onChoose`는 `sessions.leave(path)`가 true일 때만 설정에 쓴다. `DocumentViewProps`에 `viewerChoice`(5단계 hook의 값)를 더하고 `document-editor.tsx`의 `FileTab`이 넘긴다. registry provider가 없는 곳(gallery의 옛 page)에서는 내장만 선다. 근거: roadmap 모양 3 "여럿이면 탭에서 사람이 고르고 확장자마다 기억한다, 내장 viewer는 늘 선택지에 남는다", 정한 것 25(내장은 고치거나 갈아 끼우지 않는다).
7. plugin viewer의 틀. 새 file `editor/viewers/plugin-file-view.tsx`(와 `plugin-file-view.module.css`): card 안이면 `useCardHead({actions: <ViewerChoice />})`, 밖이면 `parts/view-bar`의 `ViewBar`에 `ViewerChoice`를 그리고, 본문은 고른 등록을 registry가 낸 boundary component 안에서 받는 값 `{path, readOnly, file, settings: usePluginSettings(plugin)}`으로 그린다. 넘어지면 registry가 `plugin`/`render_threw`(place `shell.file_viewer`)를 남기고, 이 탭은 그 file의 내장 viewer를 그린다(boundary의 넘어진 뒤 그림으로 내장을 준다). 본문 바탕은 탭 본문과 같다(`ui-design` 규칙). 근거: `plugin-registry` 계약의 실패 갈래, roadmap 모양 7.
8. plugin이 file을 받는 길. 새 file `editor/viewers/plugin-file.ts`의 `pluginFileAccess({path, readOnly, sessions})`가 계약의 `file`을 만든다: 읽기는 `sessions.files.read({path})`(계약이 bytes를 받으면 `readBytes`), 쓰기는 `readOnly`가 아닐 때만 두고 `sessions.files.write({path, base_hash, text})`로 보낸다(계약의 `write`가 hash를 받지 않으면 이 객체가 마지막으로 읽은 hash를 base로 든다), watch는 `sessions.watch(path, listener)`를 쓴다. `files.watch`를 직접 부르지 않는다(창의 watch 목록 전체를 바꾼다). 다른 기계의 file이면 그 탭의 기계 `EditorSessions`를 쓰는 것은 지금 `editorOf`가 이미 한다. 앱 화면 viewer(`body.app_screen`, 인자 `path`)는 `app-declaration`이 같은 slot에 올리므로 이 task는 owner가 plugin이라고 기대는 곳을 두지 않는다(`settings`는 owner가 plugin일 때만 읽는다). 근거: roadmap 모양 3 "읽고 쓰는 것은 지금 권한 그대로, component는 창이 file을 여는 길로", `packages/shell/ipc/files.ts`(`base_hash`, `FILE_WATCH_CHANNEL`).
9. 위험 test. `editor/viewers/plugin-file_test.ts`에 가짜 `EditorFiles`로 "끝남"의 두 줄을 본다. 계약의 `write`가 plugin이 넘긴 hash를 그대로 보내는 꼴이면 첫 줄은 `packages/shell/main/editor/file-adapter_test.ts`가 이미 보므로 쓰지 않는다. 근거: `write-test` skill(사용자 data, 권한 경계).
10. 주석을 맞춘다. `document-view.tsx`·`document-editor.tsx` 머리 주석의 "확장자로 viewer를 고른다"를 등록과 고르기로 고친다.
11. flows를 고친다. `project-docs/flows/areas/projects.yaml`의 `editor-open` steps에 "viewer는 `shell.file_viewers`가 기억한 등록, 없으면 내장이다. plugin viewer는 같은 file IPC로 읽고 쓴다"를 더하고, 새 flow `file-viewer-choose`(entries `[ui:file-viewer-choose]`, boundary `[shell]`, code `editor/document-view.tsx`·`editor/viewers/`·`editor/view-bar.tsx`, uses `[route:settings/update, ipc:shell:file-read, ipc:shell:file-write, ipc:shell:file-watch]`, outcomes `chosen`(`disk:<data>/settings.json`, `screen:new-viewer-choice`), `kept`(남기기를 골라 바꾸지 않음), `plugin-fallback`(plugin viewer가 던져 내장으로, `disk:<data>/logs/plugins/<id>.failures.jsonl`, `screen:new-viewer-plugin`), `write-conflict`(code `conflict`), `read-only`(쓰는 길 없음))를 그 옆에 쓴다. `project-docs/flows/tests/shell.yaml`에 `packages/shell/renderer/editor/viewers/plugin-file_test.ts`(covers `file-viewer-choose:write-conflict`, `file-viewer-choose:read-only`)를 올린다. 근거: `flows` skill "입구를 더함", "test file을 더하거나 지움".
12. `node packages/shell/renderer/build.ts`, `npm run wireframes`, `npm run check`를 돌린다.

## 끝남

- `npm run check`가 통과한다.
- 위험 test:
  - "plugin viewer가 읽은 뒤 디스크가 바뀐 file에 쓰면 `conflict`이고 디스크는 그대로다"(할 일 9의 조건일 때만)
  - "읽기 전용으로 연 file을 받은 plugin viewer에게는 쓰는 길이 없다"
- 남지 않음: `grep -n "fileKindOf" packages/shell/renderer/editor/document-view.tsx`가 0줄이다.
- (화면) `npm run wireframes`가 되고, gallery의 `new-viewer-choice`·`new-viewer-plugin`이 renderer의 `ViewerChoice`·`PluginFileView`로 그려진다. `node packages/shell/renderer/build.ts`가 선다.

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: i18n catalog `packages/design/i18n/catalog/project.ts`의 새 key(`document.button.viewer`, `document.label.viewer-builtin`, 내장 넷의 이름. type 검사가 key를 보므로 이 task가 더하고 lead가 merge 때 두 쪽을 남긴다), `packages/core/main/daemon/wiring/setting-declarations.ts`(`shellSettings`로 오르지 않으면), `architecture/settings.md` "shell의 사본"의 창이 그리는 설정 목록에 `shell.file_viewers`
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: `plugin-registry`의 `builtins` 목록 file에 내장 넷을 싣는 한 줄, converter 목록 file에 `file_viewer` converter를 거는 한 줄(lead)
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
