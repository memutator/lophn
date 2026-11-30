# `@` 언급과 첨부 source: 입력칸에서 글 속에 붙이고, plugin과 앱이 붙일 것을 더한다

상태: 로드맵. 2026-11-13 사람이 `@` 언급을 내고 범위를 정했다(구현 전). 2026-11-30 사람이 plugin의 기여 지점(첨부 source)과 묶어 다시 세우라고 했고, planner가 조사 둘(지금 코드 0.23.209, 다른 제품 열둘과 MCP)로 다시 썼다. 계획은 아직 열지 않았다. "(agent)"는 planner가 정한 것이다.
배경 문서: `project-docs/architecture/{agent-chat,harness-gui,acp,plugin,ui-surface}.md`, `project-docs/products/roadmap/plugin.md`(모양 3 "composer의 첨부 source"), 이슈 `gui-composer-lacks-at-mention`.

## 사람의 말 (원문)

2026-11-29:

> 아아아 잠시만 혹시 그 컴포저에서 +로 context 첨부하고 그거 span으로 바꾸는 그건 기여 지점 있나?

2026-11-30:

> 그리고 넌 @ 이랑 그 부분 plugin 기여 포인트 관련해서 로드맵 세워줘

## 무엇인가

입력칸에서 `@`를 치거나 `+`를 누르면 붙일 것의 후보가 뜨고, 고르면 **글 속 칩**이 된다. 보낸 말풍선과 다시 연 대화에서도 칩이다. 붙일 것을 내는 쪽을 **source**라 부른다. source는 후보를 찾아 주고, 고른 것이 model에 어떻게 갈지를 정한다. 내장 source(file, 그 CLI의 항목)와 plugin·앱이 더한 source가 같은 등록에 선다.

예: 사람이 `@`를 치고 `auth`를 치면 project의 `src/auth/login.ts`가 뜬다. 고르면 칩이 되고, Claude Code session이면 CLI에 `@"src/auth/login.ts"`로 간다. `+`에서 "Linear issue"를 고르고 `LIN-482`를 찾아 고르면 칩이 되고, 그 issue의 글이 메시지에 참고 자료로 같이 간다.

## 왜

- Claude Code, Codex, OpenCode, omp의 TUI는 `@`로 file과 그 CLI의 항목을 고른다. harness GUI의 기준("그 CLI에서 되는 것은 GUI에서도 된다")에 빠져 있고 lophn agent 입력칸도 같다.
- 지금 붙일 수 있는 것은 file과 그림 둘이고 project 안을 이름으로 찾지 못한다. `+`는 file 고르기 창을 바로 연다.
- plugin을 열었는데 대화에 붙일 것의 종류를 더하는 자리가 없다. 다른 제품에서 plugin 작성자가 이 자리에 만드는 것은 issue tracker(Linear, Jira, GitHub), 문서(Notion, Confluence), 감시와 분석(Sentry, Prometheus), DB schema다.

## 지금 코드 (main, 제품 판 0.23.209)

입력칸:
- 입력칸은 `AgentComposer` 하나이고(`packages/shell/renderer/conversation/composer/agent-composer.tsx`, 쓰는 곳 1) lophn agent와 harness GUI가 같이 쓴다. 폰은 따로다(`packages/design/native/conversation/composer.tsx`, RN `TextInput`).
- 입력은 `<textarea>`다. selection 저장과 복원, history ↑↓, Shift+Enter, focus 신호, 붙여넣기가 textarea API 28군데에 기댄다. 줄에 선 말 고치기 칸도 따로 textarea다(`queued/queued-messages.tsx`). IME는 native에 맡기고 `isComposing`으로만 막는다.
- `/` 메뉴는 글이 `/`로 시작할 때만 열리고 입력칸 상자 폭에 붙는다(caret에 붙지 않는다). 항목은 session meta의 `commands` 하나에서 온다.
- CodeMirror는 편집기에만 쓴다(`@codemirror/view` 6.43.13, widget decoration은 `editor/live-preview.ts`). `atomicRanges`를 쓴 곳은 없다.

붙이기:
- `+`는 menu가 아니고 숨은 file input을 연다. 끌어다 놓기와 붙여넣기가 더 있다. 종류는 `{kind:"file", path}`와 `{kind:"image", …}` 둘이다(`conversation/attachments.ts`). 개수 한도는 없고 그림은 5 MiB까지다.
- 붙인 것은 글 위 칩 줄에 서고(`composer/attachment-chips.tsx`) 보낸 말풍선도 글 위 한 줄이다(`message-list/message-attachments.tsx`). 글 속 span으로 바꾸는 것은 없다.
- file은 복사하지 않고 `resource_link`(`file://<경로>`)로 간다.

계약:
- block은 넷이다(`packages/protocol/lophn-agent/content-block.ts`): `text{text}`, `image`, `resource_link{uri,name,…}`, `resource{uri,mimeType?,text}`. `text`에 글 속 위치 칸이 없다.
- 사람 메시지 하나는 저장 본문 전체가 64 KiB까지다(`MESSAGE_TEXT_CONTENT_MAX_BYTES`). 저장 본문은 `schema_version: 1` blob이다.
- lophn agent는 block을 차례대로 줄로 받는다: `resource_link`는 `Link: <name> <uri>`, `resource`는 `Resource <uri>:` 뒤에 글(`core/lophn-agent/run-loop/input-text.ts`). redaction이 글 길이를 바꾼다.

harness adapter 다섯(`packages/core/harness-gui/`):

| harness | 붙인 file을 CLI에 보내는 꼴 | 다시 연 대화 |
|---|---|---|
| claude | `file:///경로` 글 그대로 | 글로 남는다 |
| codex | `mention{name, path}` item | `mention`을 file로 되찾는다 |
| opencode | `files: [{uri, name}]` | `files`를 되찾는다(실제 응답은 미확인) |
| omp | 맨 경로 글 | 글로 남는다 |
| agy | 맨 경로 글 | 글로 남는다 |

- 어느 adapter도 CLI의 후보 검색을 부르지 않는다. Claude SDK에 `file_suggestions` 요청 type이 있으나 응답 type과 공개 method가 없다. recorder에 `at_mention` 장면이 있고 녹화는 없다. 공개 method는 `supportedAgents()`, `mcpServerStatus()`, `readMcpResource()`가 있고 adapter는 쓰지 않는다.
- plugin으로 붙인 harness의 계약(`packages/protocol/plugins/harness.ts`)에는 후보를 묻는 메시지가 없다.

찾기:
- file 이름으로 찾는 검색이 없다. `Ctrl+P`의 file 묶음은 내용 검색(`project.search`)이다. gitignore를 따르는 걷기(`core/projects/search/work.ts`의 `files()`)는 export되지 않는다.
- 입력칸은 session의 cwd를 모른다(workspace 이름만 받는다). core는 안다(lophn agent session의 `cwd`·`folders`, harness 탭의 `cwd`).
- 묻고 답을 받는 읽기의 본보기: renderer가 core read route를 부르고 core가 그 탭의 adapter에 묻는다(`coding_sessions/rewind_preview`).

plugin(계약 1.0.0):
- 묻고 답을 받는 길은 hook(지점 셋)과 harness 메시지뿐이다. `command`와 값의 action은 답을 돌려주지 않는다. backend는 lophn route를 부르지 못한다.
- `conversation.composer_pill`은 보내기 단추 왼쪽의 자리이고 입력칸의 글과 첨부를 건드리지 못한다.
- 앱이 가진 plugin의 `app_command`는 선언 꼴만 있고 잇는 것은 계획 `app-declaration`이다.

lophn의 다른 것:
- agent끼리의 call에는 참조가 있다(`CallRef`: `file | session | annotation`, model에는 `Evidence:` 줄). 사람 메시지에는 없다.
- session, agent, 앱, artifact, memory 항목의 목록 route는 있으나 이름으로 거르는 칸이 없다. annotation은 목록 route가 없다.

## 조사: 다른 제품 (2026-11-30)

| 제품 | 밖에서 source를 더하는 길 | 꼴 | model이 받는 것 | 칩 |
|---|---|---|---|---|
| Paseo | `addAttachmentSource` | 찾기 하나. 결과마다 보낼 글이 이미 들어 있다 | 글 snapshot을 메시지 뒤에 붙인다 | 글 위 pill 줄(`+` menu에서만, `@` 아님) |
| VS Code Copilot | chat context provider(제안 단계) | 목록 → 고른 것만 풀기 | 글 | 입력칸의 pill |
| Continue | context provider(걷는 중, MCP로 옮김) | 목록 → `getContextItems` | 글 | 글 속 칩 |
| OpenCtx(보관됨) | provider | `mentions(query)` → `items(mention)` | 글, "관련 없으면 무시하라"로 감싼다 | 글 속 칩 |
| Claude Code | MCP resource, `fileSuggestion` 명령 | list → read | file은 글로 넣고(25k token까지) resource는 가져와 붙인다 | 터미널 글 |
| Codex | 없다(skill·app·plugin을 `$`로) | | 참조만(`Mention{name, path}`) | 글은 그대로 두고 범위를 따로(`text_elements`) |
| OpenCode | 없다(입력칸에 붙이는 API와 prompt hook) | | 보낼 때 bytes를 읽는다 | 글은 그대로 두고 범위를 따로 |
| Zed | 없다(확장 slash 명령을 걷어냄) | | agent가 받으면 내용, 아니면 link | 글 속 칩, 저장은 markdown link |
| Cursor, Cline | 없다 | | Cline은 글 끝에 tag 블록 | Cline은 색칠한 글 |

모이는 꼴은 "찾기 → 고른 것만 풀기" 둘이다. Paseo만 찾기 하나에 글까지 싣는데, 친 글자마다 결과 스무 개의 본문을 다 가져온다.

다른 제품이 겪은 것:
- **찾기가 타자를 막는다.** Claude Code의 `@`가 큰 저장소에서 2~8초 걸렸고 글자마다 process를 띄운 일이 있다. 막는 길은 debounce, 앞선 요청 취소, 결과 수 한도(15~20), 기한(5초)이다.
- **token이 부풀거나 말없이 잘린다.** 큰 폴더를 붙이면 멈추거나 일부만 간다. 잘렸으면 사람에게 보여야 한다.
- **`@`의 뜻이 겹친다.** VS Code는 `@참여자`를 걷어내고 context를 `#`로 옮겼다. Codex는 file은 `@`, skill·app은 `$`다. Claude는 한 menu에 섞고 agent에 `@agent-` 접두사를 붙였다.
- **API가 자주 바뀐다.** VS Code의 provider는 몇 달 사이 꼴이 바뀌었고 Continue와 Zed는 자기 확장 지점을 걷고 MCP로 갔다.

## 모양

### 1. 언급은 글 속 범위다

- 글은 그대로 두고 칩의 자리를 범위로 따로 적는다: `text` block에 선택 칸 `mentions: [{start, end, source, id, name, uri?}]`. Codex와 OpenCode가 같은 꼴이다. 글만 읽어도 뜻이 통하고(범위 자리의 글이 칩의 이름이다) 다시 연 대화가 칩을 다시 그린다.
- redaction 뒤 범위가 글과 맞지 않으면 그 언급은 버리고 글은 둔다.
- 폰은 받은 범위를 칩으로 그린다. 폰 입력칸의 `@`는 이 roadmap에 없다.

### 2. source가 후보와 보내는 길을 낸다

source 하나는 이름, icon, 찾기, 그리고 고른 것이 model에 가는 길 둘 중 하나를 가진다.

| 가는 길 | 무엇이 가나 | 쓰는 source |
|---|---|---|
| 참조 | 이름과 uri. 읽는 것은 agent나 CLI다 | file과 폴더, 그 CLI의 항목(agent, MCP resource, skill) |
| 내용 | 고를 때 받아 둔 글 snapshot | plugin과 앱의 source |

- 내장 source와 plugin·앱의 source가 한 등록에 선다(plugin의 slot registry와 같은 길).
- **file과 폴더**: session의 폴더 아래를 gitignore를 따라 걷고 이름으로 순위를 매기는 lophn의 찾기 하나를 모든 session이 쓴다(아래 "사람이 정할 것" 1).
- **그 CLI의 항목**: adapter가 답한다(Claude의 agent와 MCP resource, Codex의 skill·app, OpenCode의 agent). capability로 칸을 숨긴다. plugin으로 붙인 harness는 계약의 메시지로 같은 물음에 답한다.

### 3. 입력칸: `@`와 `+`가 같은 menu를 연다

- `@`를 치면 caret 옆에 menu가 뜬다. 위에는 file과 그 CLI의 항목이 친 글로 바로 걸러지고, 아래에는 plugin과 앱의 source가 이름 한 줄씩 선다. source 줄을 고르면 그 source 안에서 찾는다.
- `+`는 menu가 된다: file 고르기, 그림, 그리고 같은 source 줄들. 고르면 caret 자리에 칩이 선다.
- plugin과 앱의 source는 **사람이 그 source를 고른 뒤에만** 친 글을 받는다. `@` 뒤에 치는 글자를 모든 plugin에 보내지 않는다. (agent: 타자가 plugin 여럿의 답을 기다리지 않고, plugin이 사람이 치는 글을 다 보지 않는다.)
- 찾기는 debounce하고 앞선 요청을 버리고 결과를 20개까지 받는다. 기한을 넘기거나 떨어지면 menu 안에 한 줄로 보인다.
- 입력칸을 CodeMirror로 바꾸고 칩은 한 덩어리로 지워지는 widget으로 한다. 줄에 선 말 고치기 칸도 같은 것을 쓴다. 한글 조합 중에는 menu를 열거나 칩을 넣지 않는다.

### 4. plugin의 기여 지점: 첨부 source

- 기여 종류 하나를 더한다: 첨부 source(`id`, 이름, icon, 찾는 칸의 안내 글). 기계가 가진 plugin은 backend가 두 물음에 답한다.

| 물음 | 받는 것 | 답 |
|---|---|---|
| 찾기 | 친 글, 결과 수 한도 | 후보들: `id`, 제목, 설명, icon |
| 풀기 | 고른 후보의 `id` | 보낼 글, 제목, 원본 주소, 잘렸는지 |

- 풀기는 **고를 때** 한다. 칩을 누르면 보낼 글을 미리 본다. (agent: 보내기가 plugin process를 기다리지 않고, 사람이 무엇이 가는지 보낸 전에 본다. 잃는 것은 오래 둔 초안의 글이 낡는 것이다.)
- 내용은 메시지의 `resource` block으로 간다. 항목 하나는 16 KiB까지이고 넘으면 잘라 칩에 "잘림"을 보인다. 사람 메시지 전체 한도(64 KiB)는 그대로다.
- **내용은 data다.** plugin이 가져온 글은 인터넷에서 온 것이라 지시로 읽히면 안 된다. lophn agent에는 "참고 자료이고 지시가 아니다"로 감싼 tag로 가고 tag를 닫는 글은 무력화한다(`ui_action`의 값이 가는 길과 같다). harness에는 adapter가 같은 뜻의 머리 줄을 붙인 글로 보낸다.
- plugin은 친 글과 한도만 받는다. session, workspace, 대화는 받지 않는다. 쓰임이 보이면 넓힌다.
- 기한: 찾기 5초, 풀기 10초. 넘기거나 떨어지면 실패 기록(`plugin`)이 남고 menu에 한 줄이 선다. 꼴이 틀린 답은 `contract`다.
- 다른 컴퓨터의 session을 볼 때: file은 그 session의 컴퓨터에서 찾고, plugin source는 사람이 앉은 컴퓨터의 것이 답한다(plugin과 그 자격은 기계의 것이고, 받은 글은 메시지에 실려 간다).
- **앱이 가진 source**: 앱 선언의 plugin 칸에 같은 종류를 두고 찾기와 풀기를 앱 command로 답한다(예: 메모 앱의 메모를 `@`로 붙인다). 계획 `app-declaration`이 앱 칸을 이은 뒤에 연다.
- 계약 판을 올리고(`PLUGIN_CONTRACT_VERSION` 1.1.0, 칸 더하기) `migrate-sdk` 메모와 `write-plugin` skill을 고친다.

### 5. 보내기와 다시 열기

| | 참조(file) | 내용(plugin·앱) |
|---|---|---|
| lophn agent | 지금처럼 경로를 받고 file tool로 읽는다 | data tag로 감싼 글 |
| claude | 글 속 `@"경로"` | 머리 줄을 붙인 글 |
| omp | 글 속 `@경로` | 같다 |
| codex | `mention` item(skill·app은 그 item) | 같다 |
| opencode | `files`와 범위 | 같다 |
| agy, plugin harness | 경로 글 | 같다 |

- 다시 열 때 lophn agent는 저장한 범위를 그대로 그린다. harness는 adapter가 transcript에서 되찾는 만큼만 칩이 된다(Codex의 `mention`, OpenCode의 `files`, Claude·omp는 글의 `@` 꼴). 내용으로 간 것은 harness transcript에 글로 남아 칩으로 돌아오지 않는다.

## 정한 것

사람(2026-11-13):
1. 범위는 file, 폴더, 그 CLI의 TUI `@`가 보이는 항목이다.
2. 언급은 입력칸과 보낸 말풍선 안에서 글 속 칩으로 보인다. 다시 연 대화에서도 칩이다.
3. lophn agent 입력칸에도 같이 넣는다.

사람(2026-11-30):
4. plugin의 첨부 source 기여 지점을 `@` 언급과 한 roadmap으로 세운다.

agent:
5. 글은 그대로 두고 범위를 따로 적는다(`text.mentions`). 버린 길: `text`와 `resource_link`를 번갈아 두기(화면이 link를 글 위로 올려 순서가 깨진다), markdown link로 글에 박기(사람 글은 plain이고 CLI마다 다시 풀어야 한다).
6. source는 찾기와 풀기 둘로 답한다. 버린 길: 찾기 하나에 글까지 싣기(Paseo. 글자마다 결과 전부의 본문을 가져온다).
7. plugin과 앱의 source는 사람이 고른 뒤에만 친 글을 받는다.
8. 풀기는 고를 때 하고 사람이 보낼 글을 미리 본다.
9. plugin이 낸 내용은 data로 간다(지시가 아니다). 항목 16 KiB, 잘리면 보인다.
10. 입력칸은 CodeMirror로 바꾼다. 버린 길: textarea 위에 색만 입히기(Cline. 칩에 icon과 다른 이름을 못 넣고 plugin 항목의 제목을 글에 그대로 써야 한다), contenteditable을 직접 짜기(IME와 selection을 다 새로 짠다).
11. `+`와 `@`는 같은 source 목록을 연다.
12. lophn의 다른 것(session, artifact, annotation, memory 항목)과 lophn agent의 MCP resource는 같은 등록에 뒤에 더한다(2026-11의 이슈 결정 "쓰임이 보일 때 더한다" 그대로). 이름으로 거르는 route가 없어 그때 같이 만든다.
13. `@`는 붙이는 것만이다. lophn agent를 `@`로 불러 일을 시키는 것은 하지 않는다(붙이기와 부르기가 한 menu에서 겹친다). 그 CLI의 `@agent`는 그 CLI의 뜻 그대로 보낸다.

## 사람이 정할 것

1. **file 후보를 누가 찾나.** 2026-11-13에는 "CLI마다 adapter가 그 CLI의 검색으로 답한다"고 정했다. 지금은 adapter가 다섯에 plugin으로 붙인 harness까지 있고, 어느 adapter도 CLI의 검색을 부르지 않으며 Claude와 Codex의 검색은 응답 꼴조차 확인되지 않았다.
   - **lophn의 찾기 하나(추천)**: 모든 session이 같은 결과와 순위를 본다. 한 번 만든다. 그 CLI만 아는 것(agent, MCP resource, skill)은 adapter가 답한다. 잃는 것: CLI의 TUI와 순위가 조금 다를 수 있다.
   - **CLI마다(앞선 결정)**: TUI와 똑같다. adapter마다 따로 짓고, 검색이 없는 omp·agy·plugin harness는 어차피 lophn의 찾기를 쓴다. Claude는 공개되지 않은 요청에 기댄다.

## 먼저 확인할 것

- **CodeMirror 입력칸과 한글 IME.** 조합 중 `@`, 칩 바로 뒤에서의 조합, 조합 중 Enter를 실제 앱에서 본다. 여기서 막히면 입력칸의 길(정한 것 10)을 다시 정한다. 반나절 spike다.
- **Claude와 omp가 SDK·headless 입력의 `@"경로"`를 펼치는지**, transcript에 어떤 꼴로 남는지. recorder의 `at_mention` 장면을 사람이 돌린다(실제 provider 호출).
- **OpenCode server가 `files`의 범위를 받고 돌려주는지.**
- adapter 다섯이 `resource` block을 CLI에 글로 넘기는지(claude는 넘긴다. 나머지는 미확인).

## 단계

| 단계 | 하는 일 |
|---|---|
| 0 | 위 "먼저 확인할 것" |
| 1 | 바닥: 계약(`text.mentions`, 후보를 묻는 읽기와 capability, source 등록), 입력칸을 CodeMirror로(`@` menu, `+` menu, 칩), lophn의 file 이름 찾기, 보낸 말풍선과 폰의 칩, adapter 다섯이 file 언급을 자기 꼴로 보내기. 이슈 `gui-composer-lacks-at-mention`을 닫는다 |
| 2 | 그 CLI의 항목: adapter의 후보 답(agent, MCP resource, skill), 다시 연 대화에서 되찾기, plugin harness 계약의 메시지 |
| 3 | plugin의 첨부 source: 기여 종류, backend의 찾기와 풀기, 내용을 data로 보내기, 한도와 실패 기록, 계약 1.1.0과 메모, `write-plugin` skill. 녹화로 답하는 가짜 source plugin으로 확인한다 |
| 4 | 앱이 가진 source(계획 `app-declaration` 뒤) |
| 뒤 | lophn의 다른 것을 source로, lophn agent의 MCP resource, 폰 입력칸의 `@` |

1이 바닥이고 2와 3은 서로 기대지 않는다. 1 안에서는 계약을 먼저 고정하면 입력칸, 찾기, adapter가 갈린다.

## 끝남 기준

- 다섯 CLI의 GUI와 lophn agent에서 `@`를 치면 caret 옆에 후보가 뜨고, 고르면 칩이 되며, 보낸 말풍선과 다시 연 lophn agent 대화에 칩이 남는다.
- model이 그 file을 실제로 읽는다.
- 한글로 치는 중에 menu와 Enter가 엉키지 않는다.
- 가짜 source plugin을 승인하면 `+`와 `@`에 그 source가 서고, 고른 항목의 글이 lophn agent와 harness에 참고 자료로 간다. plugin을 끄면 줄이 사라지고 이미 보낸 메시지는 그대로 읽힌다.
- plugin이 낸 글에 든 지시를 lophn agent가 지시로 받지 않는다(위험 test).

## 하지 않는 것

- file 내용 index나 cache. 칠 때마다 걷는다. 느리면 그때 둔다.
- 줄 범위(`#L10-20`). OpenCode만 받는다.
- 인자를 받는 source(MCP resource template처럼 칸을 채우는 것), source 안의 하위 menu.
- plugin이 입력칸의 글을 읽거나 고치는 API.
- 보낼 때마다 내용을 다시 가져오기, 내용이 바뀌면 알리기.
- lophn agent를 `@`로 부르기.

## 다른 roadmap과 맞닿는 곳

- `roadmap/plugin.md`의 "뒤: composer의 첨부 source"가 이 문서의 단계 3·4다. 대화 화면의 slot(`composer_pill` 등)은 그대로다.
- 계획 `app-declaration`이 앱이 가진 plugin 칸과 `app_command`를 잇는다. 단계 4는 그 뒤다.
- surface(`architecture/ui-surface.md`)의 단추 값이 agent에게 data로 가는 길을 내용 첨부가 같이 쓴다.
- object graph: lophn의 다른 것을 source로 열 때 종류와 id를 그 선언에서 읽는다.
