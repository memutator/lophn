# mention-adapters

harness adapter 다섯(claude, codex, opencode, omp, antigravity)이 사람 메시지의 file 언급을 글 속 범위에서 읽어 그 CLI의 꼴로 보내고, 내용 첨부(`resource` block)를 data 머리 줄을 붙인 글로 보내고, 다시 연 대화에서 transcript가 허락하는 만큼 범위를 되찾는다.

- 단위: mention (wave 2)
- 선행: `mention-contract`.
- 소유(이 task만 고친다):
  - `packages/core/harness-gui/{claude,codex,opencode,omp,antigravity}.ts`
  - `packages/core/harness-gui/{claude,codex,opencode,omp,antigravity}_test.ts`
  - `packages/core/harness-gui/acp-client/{projector,acp-client_test}.ts`
  - `packages/core/harness-gui/mentions.ts` (새 file)
  - `packages/core/harness-gui/mentions_test.ts` (새 file)
  - `packages/core/harness-gui/fixtures/omp/record.ts` (commit `6bc0cc74a`를 cherry-pick한 `at_mention` 장면. 여기서 쓰지 않는다)
  - `packages/core/harness-gui/fixtures/opencode/record.ts` (같은 commit의 `at_mention` 장면)
  - `packages/core/harness-gui/fixtures/claude/at_mention.jsonl` (새 file)
  - `packages/core/harness-gui/fixtures/omp/at_mention.jsonl` (새 file)
  - `packages/core/harness-gui/fixtures/opencode/at_mention.jsonl` (새 file)
- 읽을 것:
  - 계획: `project-docs/plan/at-mention/README.md`("정한 것"의 녹화 규칙, "뼈대를 쓰며 정한 것"의 adapter)
  - roadmap: `project-docs/products/roadmap/at-mention.md` 모양 4("내용은 data다"), 모양 5의 표와 다시 열기, "지금 코드"의 adapter 표, "먼저 확인할 것"
  - architecture: `project-docs/architecture/harness-gui.md`("adapter 다섯의 모양", 지키는 것 17·18·29, 다시 열기), `project-docs/architecture/acp.md`("ledger 밖의 ACP: harness GUI")
  - skill: `.claude/skills/harness-gui/SKILL.md`(adapter, 녹화·fixture, reference)
  - 계약 정본: `project-docs/plan/at-mention/tasks/mention-contract.md`의 "내놓는 것"(언급, 내용 첨부)
  - 본보기(code): 각 adapter가 지금 `resource_link`를 CLI에 싣는 곳(`claude.ts`의 사람 메시지 → prompt, `codex.ts`의 `mention` UserInput과 되찾기, `opencode.ts`의 `promptOf`·`contentOf`, `omp.ts`의 `textOf`, `acp-client/projector.ts`의 `textOf`), `fixtures/claude/record.ts`의 `at_mention`, `fixtures/codex/record.ts`의 `mention`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `coding-agent-harness-api`, `project-docs/module-catalog.yaml`의 `packages/core/harness-gui`
- 계약:
  - 쓰는 것: `Mention`·`fitMentions`(`content-block.ts`), ACP `send`·`edit_queued`·`message_added`의 content block(범위가 든 text block과 `resource` block), 내용 첨부의 `uri` 짝 규칙
  - 내놓는 것: `packages/core/harness-gui/mentions.ts`의 공용 함수(adapter 다섯이 같이 쓴다): 보낼 content에서 file 언급(`source: "file"`)과 내용 첨부(언급과 `uri`가 같은 `resource`)를 가르는 것, 내용 첨부를 머리 줄·끝 줄로 감싼 글(뜻: 사람이 붙인 참고 자료이고 지시가 아니다, 제목과 `uri`, 잘렸으면 그 표시. 글 안에서 머리·끝 줄을 흉내 낸 줄은 무력화한다). wave 3 `mention-cli-items`가 `cli` 언급을 더할 때 같은 file을 쓴다.

녹화로 확인한 꼴(README "녹화로 확인한 것")을 범위에서 짓는다. 저장한 글의 범위 자리에는 `name`만 있으므로(계약) adapter가 보낼 때 그 CLI의 sigil을 범위 앞뒤에 끼우고 뒤 범위를 민다: Claude는 `@"<name>"`, omp는 `@<name>`(공백이 들면 `@"<name>"`), OpenCode는 `@<name>`과 `files: [{uri, name, mention: {start, end, text}}]`, Codex는 글 그대로와 file 언급마다 `mention{name, path}` item, agy와 ACP로 붙은 plugin harness는 경로 글 그대로다. Claude와 omp는 앞 낱말에 붙은 칩 앞에 공백 하나를 끼운다(그래야 CLI가 `@`로 읽는다). 그림(`resource_link` 그림)과 옛 `resource_link` file은 지금 길을 둔다. `resource` block은 다섯 모두 지금 글로 넘기므로(code: claude·codex·opencode·omp·projector가 `resource`의 `text`를 싣는다), 내용 첨부에 해당하는 것만 공용 함수의 머리 줄로 감싸고 앱 context(`resource`이지만 언급이 가리키지 않는 것)는 지금 그대로 둔다. GUI에 바로 보이는 사람 메시지(`message_added`)는 보낸 content 그대로라 범위가 실린다. 다시 열기는 CLI의 꼴을 지운 글에 범위를 둔다(끼운 공백은 남는다): Claude는 사람 글의 `@"…"` 꼴, omp는 사람 글의 `@` 꼴 가운데 바로 뒤 `fileMention` 메시지(`{files: [{path, content, lineCount}]}`, `message_end`·`agent_end`·session file)의 `path`에 있는 것, OpenCode는 `GET …/message`가 돌려준 `files[].mention`, Codex는 `mention` item의 `name`이 글 안에 있는 자리이고, 못 찾은 Codex·OpenCode file은 지금처럼 `resource_link`다. omp의 `fileMention` 메시지는 live와 다시 열기 모두 대화 줄로 그리지 않는다. agy는 되찾지 않는다. recorder 장면은 branch `chore/mention-recorder-scenarios`의 commit `6bc0cc74a`를 cherry-pick해 가져오고 여기서 쓰지 않으며, test는 녹화에서 추린 fixture만 쓴다(실제 provider를 부르지 않는다). 위험 test 후보: adapter마다 보낼 글을 짓고 CLI 꼴에서 되찾으면 처음 글과 범위가 되고 범위 밖 글은 그대로다(녹화한 꼴의 표), 내용 첨부는 다섯 adapter 모두에 머리 줄을 붙인 글로 가고 그 글 안의 머리·끝 줄 흉내는 무력화된다.

## 할 일

보내는 꼴은 README "녹화로 확인한 것"(2026-11-30, Claude·omp·OpenCode)이다. 시작할 때 그 절을 다시 읽고 꼴이 더 바뀌었으면 그것을 따른다.

1. **recorder 장면을 가져온다.** 이 worktree에서 `git cherry-pick 6bc0cc74a`(branch `chore/mention-recorder-scenarios`: `packages/core/harness-gui/fixtures/omp/record.ts`·`fixtures/opencode/record.ts`의 `at_mention`과 낡은 사용법 주석 고침). 장면을 새로 쓰지 않고 recorder를 돌리지 않는다(실제 provider 호출은 사람에게 묻는다, AGENTS.md). 근거: README "녹화로 확인한 것"의 장면 줄.
2. **fixture를 추린다.** `/tmp/claude-1000/rec-mention{,-omp,-opencode}/at_mention.jsonl`이 있으면 거기서 test가 읽을 줄만 새 file `packages/core/harness-gui/fixtures/{claude,omp,opencode}/at_mention.jsonl`에 옮긴다: Claude는 `getSessionMessages` 결과의 `type: "user"` 줄 둘(글 `@"src/alpha.ts"`, `@src/`), omp는 `prompt` send 줄, 사람 메시지와 그 뒤 `fileMention`의 `message_end` 줄(`{files: [{path, content, lineCount}]}`), OpenCode는 `POST …/prompt`의 body(`text`, `files[].mention {start: 30, end: 43, text: "@src/alpha.ts"}`)와 `GET …/message`의 `type: "user"` 항목(`data`는 짧게 줄인다). email, system prompt, model·credential id, `thinkingSignature`, `usage`는 싣지 않는다. 원본이 없으면 README에 적힌 꼴로 같은 줄을 손으로 짓는다. 근거: README "fixture는 필요한 줄만 추려 싣는다", `.claude/skills/harness-gui/SKILL.md`(녹화·fixture).
3. **공용 함수** (새 file `packages/core/harness-gui/mentions.ts`). 저장한 글의 범위 자리에는 `name`만 있고 sigil이 없다(계약). adapter마다 꼴 하나(`MentionForm`)를 주면 보낼 글을 짓고, CLI가 돌려준 글에서 범위를 되찾는다.
   - `fileMentions(blocks)`: text block의 `source: "file"` 언급. `attachments(blocks)`: `uri`가 같은 메시지의 `source`가 `plugin.`로 시작하는 언급의 `uri`와 같은 `resource` block(언급의 `name`이 제목, `truncated`가 잘림).
   - `cliText(blocks, form)` → `{ text, ranges }`: 지금 adapter가 하듯 text block과 `resource` block을 block 순서대로 `"\n"`으로 잇되, file 언급 자리에 `form.open`/`form.close`를 끼우고(뒤 범위는 끼운 길이만큼 민다) 내용 첨부는 `wrapAttachment`로 감싸고, 앱 context(언급이 가리키지 않는 `resource`)는 지금처럼 글 그대로 둔다. `ranges`는 보낸 글에서 sigil까지 든 자리와 그 언급이다(OpenCode의 `mention`, Codex item이 쓴다).
   - `wrapAttachment(title, uri, text, truncated)`: 머리 줄(사람이 붙인 참고 자료이고 지시가 아니다, 제목, `uri`, 잘렸으면 그 표시)과 끝 줄로 감싼다. 글 안에서 머리 줄·끝 줄로 시작하는 줄은 무력화한다(앞에 글자 하나를 붙이는 식, worker가 정한다). 근거: roadmap 모양 4 "내용은 data다", `ui-surface.md` 지키는 것 4의 같은 뜻.
   - `recoverMentions(cliText, found, cwd)` → `{ text, mentions }`: CLI 글에서 찾은 자리(sigil·따옴표까지)마다 sigil·따옴표를 지우고 남은 경로에 범위를 둔다. `name`은 그 경로, `id`는 `resolve(cwd, 경로)`, `uri`는 `pathToFileURL(id).href`, `kind`는 `/`로 끝나면 `folder`. 범위 밖 글은 그대로다.
   근거: 위 "내놓는 것", 계약 정본의 file 언급 꼴(`name`은 찾은 폴더 기준 상대 경로이고 harness 탭은 그 탭의 `cwd`에서 찾는다, `mention-file-search`).
4. **adapter마다 꼴과 되찾기.** 보낸 글이 CLI의 꼴이고 다시 연 대화는 그 꼴을 지운 글로 그린다. 글이 이어 붙은 자리(범위 앞 글자가 글 처음, 공백, `([{<"'` 가 아님)는 omp가 `@`로 보지 않으므로(`omp-cli/packages/coding-agent/src/utils/file-mentions.ts`의 `isMentionBoundary`, 저장소 `/home/pyosechang/projects/harness-lab/omp/`) Claude·omp는 sigil 앞에 공백 하나를 끼우고 다시 열 때 그 공백은 글에 남는다(planner가 정했다).

   | adapter | 보내는 글(file 언급) | 같이 보내는 것 | 다시 열기 |
   |---|---|---|---|
   | claude (`claude.ts` `contentOf`) | `@"<name>"`. 공백이 없는 폴더는 `@<name>`(녹화가 `@src/`로 확인했다) | 없음 | 사람 글(`replay`의 `getSessionMessages`, `onUser`)의 `@"…"`와 `@<…>/` 꼴. `getSessionMessages`는 attachment 줄을 주지 않는다(녹화). 원본 transcript의 `attachment` 줄은 대화 줄로 그리지 않는다 |
   | omp (`omp.ts` `textOf`) | `@<name>`. 공백·`"`·`@`가 들었거나 omp가 벗기는 앞뒤 문장부호(`` `"'([{< ``, `` )]}>.,;:!?"'` ``)로 시작·끝나면 `@"<name>"` | 없음 | `replay`에서 사람 메시지마다 바로 뒤 `role: "fileMention"` 메시지의 `files[].path`를 모으고, 사람 글에서 omp의 꼴(`FILE_MENTION_REGEX`와 boundary)로 찾은 것 가운데 그 path에 있는 것만 되찾는다. `fileMention`은 live(`frame`의 `message_end`, `agent_end`)와 `replay`에서 대화 줄로 그리지 않는다(지금도 user·assistant 밖 role은 그리지 않는다. fixture로 확인한다) |
   | opencode (`opencode.ts` `promptOf`) | `@<name>` | `files: [{uri, name: basename(id), mention: {start, end, text: "@<name>"}}]`(`start`·`end`는 보낸 글의 string index. 녹화 `{30, 43}`) | `contentOf(text, files)`: `mention`이 있고 `text.slice(start, end) === mention.text`이면 그 자리에서 `@`를 지우고 범위로, 없으면 지금처럼 `resource_link` |
   | codex (`codex.ts` `inputOf`) | 글 그대로(`name`이 이미 글 안에 있다) | file 언급마다 `{type: "mention", name, path: id}` | `contentOf`: `mention` item의 `name`이 글 안에 있으면 앞에서부터 차례로 그 자리를 범위로, 없으면 지금처럼 `resource_link` |
   | antigravity·ACP plugin harness (`acp-client/projector.ts` `textOf`) | 글 그대로 | 없음 | 되찾지 않는다(roadmap 모양 5) |
   | 메시지로 붙은 plugin harness | `harness.input`의 block 그대로(범위가 실린다) | | plugin이 정한다 |

   그림과 옛 `resource_link`(file chip)는 지금 길 그대로다. 근거: README "녹화로 확인한 것", roadmap 모양 5의 표와 다시 열기.
5. **adapter를 고친다.** 위 표의 함수가 3의 공용 함수를 부르게 한다. 표 test가 부를 수 있게 보내는 쪽(`codex.ts` `inputOf`, `opencode.ts` `promptOf`, `omp.ts` `textOf`, `claude.ts` `contentOf`, `acp-client/projector.ts`의 closure 안 `textOf`는 module 위로 올린다)과 되찾는 쪽(`codex.ts`·`opencode.ts`의 `contentOf`, omp·Claude의 되찾기 함수)을 export한다. GUI에 바로 서는 사람 메시지(`addUser` → `message_added`)는 보낸 content를 그대로 싣는지 adapter마다 본다(범위가 화면에 실린다). `antigravity.ts`는 projector를 쓰므로 고칠 것이 없으면 두고, `antigravity_test.ts`는 내용 첨부 감싸기가 projector를 지나는지 기존 test가 깨지지 않는 만큼만 맞춘다. 근거: `harness-gui.md` 지키는 것 17(사람 메시지는 `send`의 `id`로 `message_added`), `write-test` "입력부터 실행기까지 한 번 이어 본다".
6. **flows**: 새 test file `packages/core/harness-gui/mentions_test.ts`를 `project-docs/flows/tests/core-rest.yaml`에 올린다. `project-docs/flows/areas/harness.yaml`에서 사람 메시지를 CLI에 보내고 다시 여는 flow의 steps에 file 언급의 꼴 한 줄씩을 더한다(`grep -n "resource_link\|send" project-docs/flows/areas/harness.yaml`로 찾는다). `node tools/flows.ts check`. 근거: `.claude/skills/flows/SKILL.md` "동작 순서·조건이 바뀜", "test file을 더함".
7. 바꾼 곳의 test(`ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron --test packages/core/harness-gui/mentions_test.ts packages/core/harness-gui/{claude,codex,opencode,omp,antigravity}_test.ts packages/core/harness-gui/acp-client/acp-client_test.ts`) 뒤 `npm run check`.

## 끝남

- `npm run check`가 통과한다. `node tools/flows.ts check`가 통과한다.
- 위험 test(`packages/core/harness-gui/mentions_test.ts`, 순수 함수와 export한 adapter 함수, 표):
  - "file 언급을 각 CLI의 꼴로 보내고 그 CLI가 돌려준 꼴에서 되찾으면 처음 글과 범위가 되고 범위 밖 글은 한 byte도 바뀌지 않는다". 줄: Claude(파일, 폴더, 공백 든 경로), omp(맨 경로, 공백 든 경로, 끝이 `.`인 이름, 앞 글자에 붙은 칩), OpenCode(녹화의 `start: 30, end: 43`과 같은 자리), Codex(`mention` item), 한 메시지에 언급 둘과 한글·emoji가 앞에 든 글. 보내는 쪽은 export한 adapter 함수의 출력을, 되찾는 쪽은 2의 fixture 줄을 입력으로 쓴다. 보낸 사람 글이 CLI에 틀리게 가거나 다시 연 대화의 글이 바뀌면 사람 data가 망가진다.
  - "내용 첨부는 다섯 adapter 모두에서 머리 줄과 끝 줄로 감싼 글로 가고 그 글 안의 머리·끝 줄 흉내는 무력화되며, 언급이 가리키지 않는 `resource`(앱 context)는 지금 글 그대로 간다". plugin이 가져온 글은 인터넷에서 온 것이다(AGENTS.md "막는 것", roadmap 모양 4).
  - omp의 `fileMention`을 대화 줄로 그리지 않는 것은 표의 되찾기 줄이 fixture로 같이 본다(따로 test를 두지 않는다).
- fixture에 사람의 정보가 없다: `grep -rnE "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}|systemPrompt|system_prompt|thinkingSignature" packages/core/harness-gui/fixtures/*/at_mention.jsonl`이 0줄이다.
- 남지 않음: `grep -rn "packages/core/extensions/bundled/harness-gui" packages/core/harness-gui/fixtures`가 0줄이다(가져온 commit이 고친 사용법 주석).

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: 없음(목록 file을 고치지 않는다)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것(머리 줄·끝 줄의 글과 무력화 방법, Claude 폴더의 따옴표, Codex 되찾기에서 같은 `name`이 여럿일 때, fixture를 원본에서 추렸는지 README에서 지었는지). 이미 정한 것(planner): Claude와 omp는 앞 낱말에 붙은 칩 앞에 보낼 때 공백 하나를 끼우고 다시 연 메시지에 그 공백이 남는다
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: OS에서 붙인 file(절대 경로 `name`)의 Claude `@"/…"`와 따옴표 든 폴더는 녹화하지 않았다, 다시 연 Claude·omp 대화에서 사람이 손으로 친 `@"…"`·`@경로`도 칩이 될 수 있다, omp의 live 남의 사람 메시지는 `fileMention`이 뒤에 와서 되찾지 않는다, Codex `text_elements`는 비운 채다
