# at-mention

- 목표: 입력칸에서 `@`나 `+`로 붙일 것을 골라 글 속 칩으로 넣는다. file과 폴더, 그 CLI의 항목, 기계가 가진 plugin의 첨부 source까지 연다.
- 재료: `project-docs/products/roadmap/at-mention.md`(정한 것 1~14, 모양 1~5, "지금 코드", "먼저 확인할 것"), `project-docs/architecture/{agent-chat,harness-gui,acp,plugin,ui-surface}.md`, 이슈 `gui-composer-lacks-at-mention`.
- 범위 밖: 앱이 가진 source(roadmap 단계 4. 계획 `app-declaration`이 앱의 plugin 칸을 이은 뒤), lophn의 다른 것(session, artifact 등)을 source로, lophn agent의 MCP resource, 폰 입력칸의 `@`, 줄 범위, 인자를 받는 source.
- 단위: `mention`.

## 정한 것

roadmap의 "정한 것"을 따른다. 이 계획에서 더 정한 것:

- 계약은 한 번에 고정한다: `text.mentions`, 후보를 묻는 읽기와 capability, CLI 항목을 묻는 harness 메시지, plugin의 첨부 source 기여와 backend의 찾기·풀기 메시지를 wave 1의 한 task가 낸다. `text.mentions`가 ACP 메시지 schema에 들어 plugin 계약의 hash가 바뀌므로 계약 판을 한 번만 올린다.
- 붙인 file도 글 속 칩이 된다(`+`, 끌어다 놓기). 그림은 지금처럼 글 위 줄에 선다(글 속에 설 이름이 없다).
- 한글 IME 확인은 계획 밖 spike로 먼저 한다(planner가 띄운다). 막히면 입력칸 task를 다시 쓴다.
- adapter가 file 언급을 CLI의 `@` 꼴로 보내는 것은 녹화로 확인한 CLI만 한다. 2026-11-30에 Claude(`@"경로"`), omp(`@경로`), OpenCode(`files`의 `mention`)를 확인했다(아래 "녹화로 확인한 것"). Codex는 `mention` item, agy와 plugin harness는 경로 글 그대로다.

## 순서

| wave | task | 선행 | 하는 일 |
|---|---|---|---|
| 1 | `mention-contract` | 없음 | 계약 전부를 한 번에: `text.mentions`(content block, 저장 본문, ACP, SDK 사본, redaction에서 빼기), `mentions/search` route, capability `mention_items`, harness 물음 `harness.mention_items`, plugin 기여 `attachment_source`와 backend 메시지·route 둘·slot, 계약 판·`@lophn/agent` 판과 메모, 화면 쪽 type(`AgentTabSource.mentions`, source 등록 type) |
| 2 | `mention-composer` | contract | 입력칸을 CodeMirror로(줄 선 말 고치기 칸도), caret의 `@` menu와 `+` menu, 칩 widget, draft의 범위, source 등록과 내장 source(file, cli), 보낼 block 짓기, 붙인 file을 글 속 칩으로 |
| 2 | `mention-file-search` | contract | core의 file·폴더 이름 찾기(session 폴더, harness 탭 cwd, 새 대화의 workspace), 순위·한도·앞선 요청 버리기, `mentions/search` handler(wiring), lophn agent가 file 언급을 받는 줄 |
| 2 | `mention-bubbles` | contract | 보낸 말풍선과 다시 연 lophn 대화에 범위로 칩 그리기, 줄 선 말의 범위, 내용 첨부 미리보기 dialog, 폰 말풍선의 칩 |
| 2 | `mention-adapters` | contract | adapter 다섯이 file 언급을 범위로 읽어 자기 꼴로 보내고(녹화로 확인한 꼴만), `resource`를 data 머리 줄을 붙인 글로 보내고, 다시 연 대화에서 transcript가 허락하는 만큼 범위를 되찾기 |
| 3 | `mention-cli-items` | adapters, file-search | adapter가 그 CLI의 항목(Claude agent·MCP resource, Codex skill·app, OpenCode agent)을 답하고 보내기, `harness.mention_items` 두 끝과 plugin harness 쪽, `mentions/search`의 `cli` 갈래 |
| 3 | `mention-plugin-source` | composer, bubbles, file-search | core가 backend에 찾기·풀기를 묻는 route handler, 기한·한도·실패 기록, 창이 plugin source를 등록, lophn agent에 `<lophn-attachment>` data tag, 입력칸 칩의 미리보기, 가짜 source plugin fixture, `write-plugin` skill |

진짜 병렬이다: wave 2에 넷, wave 3에 둘이 소유 path가 겹치지 않고 나란히 돈다. wave 1은 하나다(계약 판과 hash를 한 번만 바꾼다).

### 뼈대를 쓰며 정한 것

- 폰은 언급을 칩으로 그리지 않고 이름을 글 그대로 보인다(범위 자리의 글이 곧 이름이다). 내용 첨부는 글 위의 첨부 줄에 선다. 칩을 그리려면 폰 kit의 말풍선이 글 말고 다른 것을 받게 고쳐 kit 판을 올려야 해서 쓰임이 보일 때 연다. (planner)

- Home 대화에는 file 후보가 없다(Home에는 폴더가 없다). menu에 그 까닭을 한 줄로 보이고 `+`의 file 고르기는 그대로 된다. (planner)
- 입력칸 task는 `ui-design` skill대로 wireframe(menu, 칩, `+` menu)을 먼저 그린다. (planner)

- 계약의 모양(정본은 `tasks/mention-contract.md`의 "내놓는 것")
  - 범위 자리의 글은 언급의 `name` 그대로이고 lophn은 글에 `@`를 넣지 않는다: CLI마다 sigil(`@`, `$`, `@agent-`)이 달라 adapter가 붙인다. (agent)
  - 언급 한 줄은 `{start, end, source, id, name, kind?, uri?, truncated?}`다. roadmap 모양 1에 `kind`와 `truncated`를 더했다: 다시 연 대화가 icon과 "잘림"을 그리려면 범위에 있어야 한다. 위치는 UTF-16 code unit이다(글이 JS string이다). (agent)
  - schema가 범위를 검사하고(글 밖, 순서, 겹침, 범위 글 ≠ `name`이면 `invalid_input`), redaction은 맞지 않게 된 언급만 빼고 글은 둔다(roadmap 모양 1). (agent)
  - 내용 첨부는 `resource` block 하나이고 언급은 같은 `uri`로 가리킨다: block 번호로 가리키면 block 순서를 바꾸는 곳마다 언급이 깨진다. (agent)
  - source id는 `file`(file과 폴더), `cli`(그 CLI의 항목), `plugin.<plugin>.<기여 id>`다. `cli` 항목의 `id`는 낸 adapter만 읽는다. (agent)
  - file 언급의 `id`는 절대 경로, `uri`는 `file://<절대 경로>`, `name`은 찾은 폴더 기준 상대 경로(폴더는 `/`로 끝난다)다. OS에서 붙인 file(`+`의 file 고르기, 끌어다 놓기, 붙여넣기)은 `name`도 절대 경로다: 입력칸은 session의 폴더를 모른다. (agent)
  - capability는 `mention_items` 하나이고 선택 칸이다(없으면 false): file 후보는 core가 모든 session에 답해 칸이 필요 없고, 선택 칸이라야 계약 1.0으로 쓴 plugin harness의 `session_changed`가 그대로 지난다(계약은 minor). 같은 까닭으로 `harness.register`의 `mention_items`도 선택 칸이다. (agent)
  - 후보를 묻는 route는 둘이다: session의 file·CLI 항목은 그 session의 컴퓨터가 답하는 `mentions/search`, plugin source는 사람이 앉은 컴퓨터의 `plugins/attachment_search`·`plugins/attachment_resolve`(기기 자격은 `forbidden`). 답하는 컴퓨터가 다르고(roadmap 모양 4) plugin route는 기기 자격을 거절해야 한다(`plugin.md` 경계). (agent)
  - `mentions/search`는 session이 아직 없는 새 lophn 대화도 `workspace`로 받는다(`acp/draft`와 같은 길): 첫 말을 보내기 전에도 `@`가 file을 찾는다. (agent)
  - plugin source는 slot `conversation.attachment_source`(list, 더하는 자리)에 내장 `file`·`cli`와 같이 등록한다: roadmap 모양 2 "한 등록에 선다", 더하는 자리라 plugin이 내장 위에 서지 못한다. (agent)
  - plugin 실패 갈래는 `architecture/plugin.md`를 따른다: 기한 넘김 `contract`/`timeout`, 꼴이 틀린 답 `contract`/`result_invalid`, handler가 던짐 `plugin`/`handler_threw`. 자리는 `attachment:<기여 id>`다. (agent)
- 순서와 소유
  - 계약 판과 `@lophn/agent` 판은 wave 1이 한 번 올린다. wave 3의 `write-plugin` 바뀜은 같은 판의 plugin 메모에 `## Instruction diff`로 덧붙인다: 계획이 끝에 한 번 land하므로 아직 낸 판이 아니다. (agent)
  - 계획 중간에 land하지 않는다: data root 모양이 바뀌지 않는다(저장 본문에 선택 칸 하나, ledger step 없음). (agent)
  - 칩은 입력칸(CodeMirror widget의 DOM)과 말풍선(React)이 따로 그리고 `data-mention-source`·`data-mention-kind` 속성과 design token으로 모양을 맞춘다: 같은 wave의 두 task가 한 file을 나눠 쓰지 않는다. (agent)
  - 내용 첨부의 미리보기 dialog는 bubbles가 짓고(보낸 말풍선), 입력칸 칩에서 여는 것은 plugin-source가 그 dialog를 잇는다. (agent)
  - 등록 file(`packages/protocol/registry.ts`의 `ROUTES`, `packages/protocol/remote/allowlist.ts`의 `REMOTE_ALLOWED_ROUTES`, `packages/core/main/daemon/assembly.ts`의 `WIRINGS`)은 handler를 다는 task가 "등록할 것"으로 내고 lead가 합친다. `mentions/search`는 다른 컴퓨터의 창이 부르므로 allowlist에 오른다. plugin route 둘은 오르지 않는다. (agent)
- 화면
  - `+`로 고르거나 끌어다 놓은 file도 언급이다: `Attachment`의 `file` 갈래가 없어지고 그림만 글 위 줄에 남는다(README "정한 것"). 옛 메시지의 `resource_link`는 지금처럼 글 위 줄로 그린다. (agent)
  - 입력 history(↑↓, Ctrl+R)는 글만 되돌리고 칩은 되살리지 않는다: CLI history도 글이다. (agent)
  - shell mode(`!`)에서는 `@` menu와 `+` menu가 열리지 않는다(`agent-chat.md` 31의 첨부 끄기와 같다). (agent)
  - 폰은 칩을 그리기만 하고 눌러 미리 보지 않는다(roadmap 모양 1 "폰은 받은 범위를 칩으로 그린다"). (agent)
  - 아직 wireframe이 없다. 입력칸 task가 gallery의 대화 page(fake source)에 menu와 칩 상태를 세우고 lead가 merge 전에 찍어 본다. (agent)
- adapter
  - `@` 꼴로 보내는 것은 녹화로 확인한 CLI뿐이다(README "정한 것"). wave 2에서는 Codex의 `mention` item과 OpenCode의 `files`(지금 보내는 꼴)를 범위에서 짓고, Claude·omp·agy는 지금 보내는 경로 글을 그대로 둔다. Claude·omp의 `@"경로"`는 사람이 녹화를 돌린 뒤 따로 한 줄 고친다. (agent)
  - CLI 항목(wave 3)도 같다: 녹화나 그 CLI의 공개 type으로 확인한 항목만 답하고 보내며, 확인 못 한 것은 "알려진 미완 동작"으로 남긴다. (agent)

## 다른 계획과

- 계획 `app-declaration`과 같은 file을 고친다: 대화의 메시지 줄(`message-list/`, `thread-layout.ts`, `agent-tab-source.ts`), harness adapter(`core/harness-gui/`), `acp-build.ts`, `packages/sdk/agent/acp-types.ts`, plugin 계약(`packages/protocol/plugins/`), 폰 대화(`mobile/src/screens/session/thread.tsx`). 고치는 줄은 다르다. `status.py ready`가 도는 task와 겹치면 내지 않으니, 둘을 같이 돌리면 서로 기다리는 때가 있다.
- plugin 계약 판과 `@lophn/agent` 판을 두 계획이 다 올린다. 먼저 main에 올라간 쪽 다음 판을 쓴다(이 계획은 칸 더하기라 minor, `app-declaration`은 칸 빼기라 major).

## 사람이 정할 것

없다.

## 한글 IME 확인 결과 (2026-11-30, planner가 worker로 돌렸다)

spike(`spike/composer-codemirror`, 마지막 commit `f87925995`)를 화면 없이 띄우고 Chromium의 조합 입력 통로(CDP `Input.imeSetComposition`, `Input.insertText`, keyCode 229의 key)로 한글을 넣어 보았다. 고친 뒤 기준으로 **칩 앞뒤의 조합, 조합 중 `@`, 조합 중 Enter 모두 통과했다.** 글자가 겹치거나 사라지거나 caret이 칩 안으로 들어가는 일이 없었다. 입력칸을 CodeMirror로 바꾸는 길 그대로 간다.

고치기 전에 떨어진 것이 여섯이고, 입력칸 task는 아래를 지킨다(spike의 `cm-input.tsx`와 `keybinding-service.ts`가 본보기다. 그대로 옮기지는 않는다).

1. `@` 판정은 caret 앞의 마지막 칩 끝부터만 본다. 칩의 글에도 이름이 들어 있어, 그대로 보면 고른 직후나 칩 옆 조합을 취소한 뒤 menu가 다시 열린다.
2. `@`는 한글 바로 뒤에서도 연다("안@"). 막는 것은 ASCII 글자·숫자 바로 뒤뿐이다(email `a@b`). (planner)
3. 조합 중에는 menu를 새로 열지도, 열린 menu를 닫지도 않는다. 거르기는 조합이 끝난 뒤에 한다(조합 중의 글 `ㅎ`, `호`는 이름과 맞지 않아 음절마다 깜박인다). 조합 중에는 Enter·Tab·↑↓로 고르지 않는다.
4. 조합 중에 오는 keyCode 13의 Enter는 `contentDOM`의 원본 keydown listener에서 막는다. CodeMirror는 조합 중의 key를 keymap에 넘기지 않아, 막지 않으면 줄바꿈이 둘 들어간다.
5. 창의 key service는 `isComposing`뿐 아니라 `keyCode === 229`도 입력기의 key로 보고 넘긴다. 조합 없이 온 229의 Enter가 보내기로 샜다.
6. 새 대화의 첫 보내기 때 입력칸이 다시 mount되며 focus를 잃는다(이슈 `composer-loses-focus-on-first-send`. textarea인 지금도 그렇다). 입력칸 task가 같이 고친다.

한계: 이것은 Chromium 수준의 확인이다. 실제 입력기(ibus, fcitx, macOS)는 Enter가 229로 오는지 13으로 오는지와 commit의 앞뒤가 플랫폼마다 달라, 알려진 순서 둘을 흉내 냈을 뿐이다. 후보창의 자리, 조합 중 click, 재변환은 보지 못했다. 입력칸 task가 끝난 뒤 실제 입력기로 한 번 쳐 보는 것은 끝남 기준에 그대로 둔다.

다시 돌리기: 그 worktree에서 `spike/ime-check/launch.sh` 뒤 `node spike/ime-check/run.mjs`.

## 녹화로 확인한 것 (2026-11-30, 사람의 허락 아래 planner가 돌렸다)

- **Claude는 SDK 입력의 `@"경로"`를 펼친다.** `@"src/alpha.ts"`를 글에 넣어 보내면 CLI가 file을 읽어 넣고(답 `42`), 폴더 `@src/`는 목록을 넣는다. 사람 메시지의 글은 `@"…"` 그대로 남고, transcript에는 바로 뒤에 `attachment {type: "file", filename, displayPath, content}` 줄이 선다. `getSessionMessages`가 돌려주는 사람 글도 `@"…"` 그대로다. 그래서 Claude adapter는 file 언급을 `@"경로"`로 보내고, 다시 열 때 글의 `@` 꼴에서 범위를 되찾는다.
- Claude의 `file_suggestions` 요청은 답한다(`{suggestions: [{path}], cwd}`). 빈 query에는 맨 위 폴더의 것을 `.git/`과 gitignore된 file까지 내고, `alp`·`src/`·`doc`에는 빈 목록을 냈다. file 후보를 lophn이 찾기로 한 것(roadmap 정한 것 5)과 맞는다.
- `supportedAgents()`는 `{name, description, model?}` 목록을 낸다(project의 `.claude/agents/`에 둔 agent 포함). `mcpServerStatus()`는 MCP server가 없으면 빈 목록이다.
- 녹화 file(`/tmp/claude-1000/rec-mention/at_mention.jsonl`)에는 사람의 email과 system prompt가 들어 있다. fixture로 쓸 때는 필요한 줄만 추려 싣는다.
- **omp는 RPC 입력 글의 `@경로`를 펼친다.** `@src/alpha.ts`를 글에 넣어 `prompt`로 보내면 사람 메시지 바로 뒤에 role이 `fileMention`인 메시지(`{files: [{path, content, lineCount}]}`)가 따로 서고(event `message_end`, `agent_end`의 목록, session file 모두) 답이 맞게 나왔다. 폴더 `@src/`는 목록을 넣는다. 사람 글은 `@…` 그대로 남는다. 공백이 든 경로는 `@"a b"`로 쓴다(omp source의 정규식). 그래서 omp adapter는 file 언급을 `@경로`로 보내고, 새로 오는 `fileMention` 메시지를 대화 줄로 그리지 않게 받아야 하며, 다시 열 때 글의 `@` 꼴과 뒤따르는 `fileMention`의 `path`로 범위를 되찾는다. omp의 RPC에는 file 후보를 묻는 명령이 없다.
- **OpenCode server는 `files[].mention`을 받고 돌려준다.** `POST /api/session/:id/prompt`에 `text`(글 속 `@src/alpha.ts`)와 `files: [{uri: file://…, name, mention: {start, end, text}}]`를 보내면 server가 file을 읽어 model에 주고(답이 맞게 나왔다), `GET …/message`가 사람 메시지의 `files`를 `{data(base64), mime, source: {type: "uri", uri}, name, mention: {start, end, text}}`로 돌려준다. `start`·`end`는 글의 문자열 index다. 그래서 OpenCode adapter는 범위를 `mention`으로 그대로 보내고 다시 열 때 그대로 되찾는다. `GET /api/fs/find`(file 이름 찾기)도 있으나 쓰지 않는다(roadmap 정한 것 5).
- 장면은 branch `chore/mention-recorder-scenarios`(commit `6bc0cc74a`, worktree `.claude/worktrees/agent-a9c79a46e7ee7a279`)에 있다: 두 recorder의 `at_mention`과 낡은 사용법 주석 고침. `mention-adapters`가 그 commit을 가져다 쓴다. 녹화 원본은 `/tmp/claude-1000/rec-mention{,-omp,-opencode}/at_mention.jsonl`이고 repo에 넣지 않았다(Claude 것에는 사람의 email이 있다). fixture는 필요한 줄만 추려 싣는다.
- Codex는 지금 보내는 `mention` item을 그대로 둔다(따로 녹화하지 않았다).
- **Claude는 SDK 입력의 `@agent-<이름>`으로 subagent를 부른다.** `@agent-reviewer Review src/alpha.ts.`와 `@"reviewer (agent)" Review src/alpha.ts.` 둘 다 transcript에 `attachment {type: "agent_mention", agentType: "reviewer"}`가 서고 CLI가 그 subagent로 `Agent` tool을 불렀다. 사람 글은 그대로 남는다. 그래서 Claude adapter는 agent 언급을 `@agent-<이름>`으로 보내고, 다시 열 때 글의 그 꼴에서 범위를 되찾는다. `supportedAgents()`가 후보를 준다(project의 `.claude/agents/` 포함).
- **OpenCode server는 `agents[].mention`을 받고 돌려준다.** `agents: [{name, mention: {start, end, text}}]`를 보내면 사람 메시지의 `agents`가 범위와 함께 그대로 돌아온다. 언급은 model에게 그 agent를 쓰라고 알릴 뿐이고 session의 agent는 바뀌지 않는다(답은 session의 agent가 했다). 후보는 `GET /api/agent`의 숨기지 않은 agent다.
- agent 장면(`at_mention_agent`)은 같은 branch의 commit `d465510a4`에 있다. 녹화 원본은 `/tmp/claude-1000/rec-agent{,-opencode}/at_mention_agent.jsonl`이다.

## lead가 할 일

- merge 때마다 `project-docs/flows/`(route, IPC, 내장 skill), 등록 file.
- 끝났을 때: `architecture/agent-chat.md`(입력칸, 언급), `acp.md`(`text.mentions`), `harness-gui.md`(adapter가 언급을 보내고 되찾는 길), `plugin.md`(첨부 source, "열린 것"에서 빼기). `sdk-note`(SDK 판, plugin 계약 판, `write-plugin` skill). change-log 항목. 이슈 `gui-composer-lacks-at-mention`을 닫는다.
