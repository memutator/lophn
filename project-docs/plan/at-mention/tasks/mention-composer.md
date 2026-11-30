# mention-composer

입력칸을 CodeMirror로 바꾸고 `@`·`+`로 붙일 것을 골라 글 속 칩으로 넣는다. lophn agent와 harness GUI가 같이 쓰는 `AgentComposer`와 줄에 선 말 고치기 칸이 대상이다.

- 단위: mention (wave 2)
- 선행: `mention-contract`. 한글 IME spike(README "정한 것", planner가 띄운다)가 통과했어야 한다. 막혔으면 이 brief를 다시 쓴다.
- 소유(이 task만 고친다):
  - `packages/shell/renderer/conversation/composer/`
  - `packages/shell/renderer/conversation/{attachments,drafts,window-paths,slash-rule}.ts`
  - `packages/shell/renderer/conversation/use-slash-menu.tsx`
  - `packages/shell/renderer/conversation/{delivery-state,delivery-state_test}.ts`
  - `packages/shell/renderer/conversation/slash-menu/`
  - `packages/shell/renderer/conversation/queued/`
  - `packages/shell/renderer/conversation/agent-view.tsx`
  - `packages/shell/renderer/conversation/{agent-tab-core-source,agent-tab-gui-source,agent-tab-fake-source}.ts`
  - `packages/shell/renderer/conversation/agent-tab-core-source-mentions.ts` (새 file)
  - `packages/shell/renderer/conversation/mentions/{registry,builtin}.ts` (새 file)
  - `packages/shell/renderer/plugins/builtins.ts` (내장 source 등록 한 줄)
  - `packages/shell/renderer/terminal/terminal-gui.tsx` (GUI source의 `mentions` 길)
  - `tools/wireframes/pages/screens/conversation.tsx`
  - `packages/design/i18n/catalog/conversation.ts` (key만 더한다)
- 읽을 것:
  - 계획: `project-docs/plan/at-mention/README.md`("정한 것", "뼈대를 쓰며 정한 것"의 계약·화면), IME spike 보고
  - roadmap: `project-docs/products/roadmap/at-mention.md` 모양 2·3·5, 정한 것 8·9·11·12, "지금 코드"의 입력칸·붙이기
  - architecture: `project-docs/architecture/agent-chat.md`(지키는 것 20·22·23·24·31·33, 보낸 말의 전달 상태), `project-docs/architecture/harness-gui.md`(지키는 것 21 key, 16 이미지), `project-docs/architecture/plugin.md`("slot registry")
  - 계약 정본: `project-docs/plan/at-mention/tasks/mention-contract.md`의 "내놓는 것"
  - 본보기(code): `packages/shell/renderer/editor/live-preview.ts`(CodeMirror widget decoration), `packages/shell/renderer/conversation/use-slash-menu.tsx`·`slash-menu/`(menu의 순위와 key), `packages/shell/renderer/conversation/agent-tab-core-source-search.ts`(core source의 read 한 겹), `packages/shell/renderer/plugins/builtins.ts`·`registry.ts`(내장 등록)
  - boundary·module: `project-docs/module-catalog.yaml`의 `packages/shell/renderer`
- 계약:
  - 쓰는 것: `Mention`·`mentionSchema`·`fitMentions`·`blocksTextWithMentions`(`packages/protocol/lophn-agent/content-block.ts`), `MentionCandidate`·`mentionsSearch`·`MENTION_SEARCH_LIMIT_MAX`(`packages/protocol/acp/mentions.ts`), capability `mention_items`, `AgentTabSource.mentions`·`editQueued(…, mentions?)`·`QueuedView.mentions`(`agent-tab-source.ts`), `MentionSourceSpec`·`MentionSourceContext`·`MentionChoice`·`MentionContent`·`MENTION_SOURCE_SLOT`(`conversation/mentions/source.ts`), slot `conversation.attachment_source`, `windowSlots`(`plugins/window-slots.ts`), `MESSAGE_TEXT_CONTENT_MAX_BYTES`·`contentOfBlocks`(`message-content.ts`)
  - 내놓는 것:
    - `conversation/mentions/registry.ts`: 창의 `windowSlots`에서 `MENTION_SOURCE_SLOT` 등록을 서는 순서대로 읽어 `MentionSourceSpec` 목록을 내는 함수와 hook(plugin 등록이 바뀌면 다시 읽는다). wave 3의 plugin source가 같은 slot에 등록하면 menu에 그대로 선다.
    - 내장 source 둘(`conversation/mentions/builtin.ts`): `file`(menu `inline`, way `reference`, `ctx.source.mentions(session, {source: "file", …})`), `cli`(menu `inline`, way `reference`, `meta.capabilities.mention_items`가 true일 때만 `available`). 등록 contribution은 `builtin:file`·`builtin:cli`.
    - `Draft`(`drafts.ts`): `mentions: readonly DraftMention[]`(draft 글의 범위. 내용 언급은 고를 때 받은 `MentionContent`를 같이 든다). `Attachment`의 `file` 갈래는 없어진다(file은 언급이다). `pathOfUri`는 남긴다(말풍선이 쓴다).
    - 보낼 block: 글 block 하나(`mentions`가 글과 맞는 범위) 뒤에 그림 block, 그 뒤에 내용 언급마다 `resource` block(`uri`가 언급의 `uri`). 그림만 글 위 줄에 선다.
    - 같은 wave의 `mention-bubbles`가 `QueuedView.mentions`를 채운다. 비어 있으면 고치기 칸은 글만 고친다(칩 없이). 서로의 file은 고치지 않는다.

`<textarea>`를 CodeMirror(`@codemirror/view`·`state`, 이미 있는 판)로 바꾸고 칩은 `atomicRanges`로 한 덩어리로 지워지는 widget으로 한다. 지금 textarea API에 기대는 곳(selection 저장·복원, ↑↓ history 판정, Shift+Enter, focus 신호, 붙여넣기, `ComposerKeys`의 판정, shell mode의 Esc·Backspace, `draft_set` 채우기)을 같은 동작으로 옮기고, 줄에 선 말 고치기 칸(`queued/queued-messages.tsx`)도 같은 입력칸을 쓴다(`editQueued`에 범위를 싣는다). `@`를 치면 caret 옆에 menu가 뜬다: 위에는 `inline` source(file, cli)가 친 글로 바로 걸러지고 아래에는 `picked` source가 이름 한 줄씩 선다. source 줄을 고르면 그 source 안에서 찾는다(plugin은 사람이 고른 뒤에만 친 글을 받는다, 정한 것 8). `+`는 menu가 된다: file 고르기(지금의 file input), 그림, 같은 source 줄들. 찾기는 debounce하고 앞선 요청의 답을 버리고 20개까지 받으며 실패나 기한 넘김은 menu 안에 한 줄로 보인다. 한글 조합 중에는 menu를 열거나 칩을 넣지 않는다. 끌어다 놓기·붙여넣기·`+`로 고른 file은 caret 자리에 file 칩으로 선다. 내용 source(way `content`)를 고르면 그때 `resolve`해 draft에 받아 두고 칩에 "잘림"을 보인다(칩을 눌러 미리 보는 것은 wave 3 `mention-plugin-source`가 잇는다). 보낼 block과 64 KiB 판정(`fitsMessage`)이 글과 내용 첨부를 다 센다. core source는 `mentions/search`를 session으로(새 대화면 `workspace`로), GUI source는 그 탭 컴퓨터의 core(`terminal-gui.tsx`의 `api`)로 부른다. gallery의 대화 page에 menu가 열린 상태와 칩이 든 draft를 fake source로 세운다. 위험 test 후보: draft(글과 범위)에서 보낼 block을 짓는 순수 함수가 칩 앞·뒤·사이를 고치고 칩을 지운 뒤에도 schema를 지나는 범위를 내고, 내용 칩마다 같은 `uri`의 `resource` block을 하나씩 싣는다.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다): `fileBlock` 등
- 정한 것: 문서에 답이 없어 worker가 정한 것(debounce 시간, menu 모양, 칩 뒤 빈칸 등)
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: 내용 칩의 미리보기(wave 3), `cli` 후보는 wave 3 전까지 비어 있다
