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
  - `packages/core/harness-gui/fixtures/omp/record.ts` (`at_mention` 장면을 더한다. 돌리는 것은 사람이다)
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

지금 보내는 꼴을 범위에서 짓는다: Codex는 file 언급마다 `mention{name, path}` item, OpenCode는 `files: [{uri, name}]`, Claude는 지금처럼 `file://` 경로 글, omp와 agy는 맨 경로 글이다(README "정한 것": `@` 꼴은 녹화로 확인한 CLI만. Claude·omp의 `@"경로"`는 사람이 녹화를 돌린 뒤의 일이다). 글은 범위째 그대로 가므로 `name`이 이미 글 안에 있다. 그림(`resource_link` 그림)과 옛 `resource_link` file은 지금 길을 둔다. `resource` block은 다섯 모두 지금 글로 넘기므로(code: claude·codex·opencode·omp·projector가 `resource`의 `text`를 싣는다), 내용 첨부에 해당하는 것만 공용 함수의 머리 줄로 감싸고 앱 context(`resource`이지만 언급이 가리키지 않는 것)는 지금 그대로 둔다. GUI에 바로 보이는 사람 메시지(`message_added`)는 보낸 content 그대로라 범위가 실린다. 다시 열기: Codex의 `mention`, OpenCode의 `files`는 그 file의 `name`(또는 경로)이 글 안에 있으면 그 자리를 범위로 되찾고 없으면 지금처럼 `resource_link`로 둔다. Claude·omp·agy는 글만 남아 되찾지 않는다(roadmap 모양 5). omp recorder에 `at_mention` 장면(글 속 `@경로`가 펼쳐지는지와 transcript에 남는 꼴)을 Claude의 장면을 본떠 더한다. 실제 provider는 부르지 않는다(녹화 재생 test만). 위험 test 후보: 내용 첨부는 다섯 adapter 모두에 머리 줄을 붙인 글로 가고 그 글 안의 머리·끝 줄 흉내는 무력화된다, Codex·OpenCode는 범위의 file 언급을 자기 item으로 보낸다(녹화 재생 또는 기존 fixture).

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것(머리 줄의 글, 되찾기 규칙의 세부)
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: Claude·omp의 `@"경로"`(녹화 뒤), OpenCode server가 `files`의 범위를 돌려주는지(미확인)
