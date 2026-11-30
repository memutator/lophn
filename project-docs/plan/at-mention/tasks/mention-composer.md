# mention-composer

입력칸을 CodeMirror로 바꾸고 `@`·`+`로 붙일 것을 골라 글 속 칩으로 넣는다. lophn agent와 harness GUI가 같이 쓰는 `AgentComposer`와 줄에 선 말 고치기 칸이 대상이다.

- 단위: mention (wave 2)
- 선행: `mention-contract`. 한글 IME spike(README "정한 것", planner가 띄운다)가 통과했어야 한다. 막혔으면 이 brief를 다시 쓴다.
- 소유(이 task만 고친다):
  - `packages/shell/renderer/conversation/composer/`
  - `packages/shell/renderer/commands/keybinding-service.ts` (keyCode 229를 입력기의 key로 보고 넘긴다. README "한글 IME 확인 결과" 5)
  - `packages/shell/renderer/conversation/{attachments,drafts,window-paths,slash-rule}.ts`
  - `packages/shell/renderer/conversation/use-slash-menu.tsx`
  - `packages/shell/renderer/conversation/{delivery-state,delivery-state_test}.ts`
  - `packages/shell/renderer/conversation/slash-menu/`
  - `packages/shell/renderer/conversation/queued/`
  - `packages/shell/renderer/conversation/agent-view.tsx`
  - `packages/shell/renderer/conversation/{agent-tab-core-source,agent-tab-gui-source,agent-tab-fake-source}.ts`
  - `packages/shell/renderer/conversation/agent-tab-core-source-mentions.ts` (새 file)
  - `packages/shell/renderer/conversation/agent-tab-core-source-commands.ts` (`editQueuedMessage`의 범위)
  - `packages/shell/renderer/workspace/kinds/agent.tsx` (`transfer`의 첨부 거르기)
  - `tools/wireframes/mock/drive.ts` (`type`이 CodeMirror에 쓴다)
  - `tools/wireframes/pages/screens/agent-tab/scenes.tsx`
  - `tools/wireframes/pages/screens/agent.tsx` (page 줄)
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

1. 계획 README의 "한글 IME 확인 결과"를 읽는다(2026-11-30: 셋 다 통과, 지킬 것 여섯). 그 여섯은 이 task의 "지키는 것"이다: 아래 걸음에서 `@` 판정, menu, Enter, key service를 지을 때 그대로 지키고, 6번(새 대화의 첫 보내기에서 입력칸이 다시 mount되며 focus를 잃는 것, 이슈 `composer-loses-focus-on-first-send`)은 `agent-view.tsx`의 보내기 길을 고치는 걸음에서 같이 고쳐 이슈를 닫는다. 본보기는 spike branch `spike/composer-codemirror`의 `composer/cm-input.tsx`와 `commands/keybinding-service.ts`, 다시 돌릴 수 있는 확인은 그 worktree의 `spike/ime-check/`다. 근거: README "한글 IME 확인 결과".
2. draft 모양을 바꾼다. `conversation/drafts.ts`의 `Draft`에 `mentions: readonly DraftMention[]`를 더하고 `DraftMention = Mention & { readonly content?: MentionContent }`를 이 file에 둔다(`Mention`은 `content-block.ts`, `MentionContent`는 `conversation/mentions/source.ts`에서 import, 사본을 두지 않는다). `EMPTY_DRAFT`와 `DraftStore.accepted`가 `mentions: []`로 비운다. `conversation/attachments.ts`의 `Attachment`에서 `file` 갈래를 지워 그림만 남기고, `attachmentsOf`는 그림이 아닌 OS file을 `{path}` 목록으로 따로 돌려주며(칩이 된다), `withAttachments`는 그림만 본다. `fileBlock`은 지운다(쓰는 곳은 `agent-view.tsx`뿐이다). `pathOfUri`는 그대로 둔다. 근거: 계약 "내놓는 것"의 `Draft`, README "붙인 file도 글 속 칩이 된다", "`Attachment`의 `file` 갈래가 없어진다".
3. 칩 범위를 쥐는 CodeMirror 상태를 DOM 없이 짓는다(새 file `composer/mention-field.ts`). `@codemirror/state`만 쓰는 `StateField<readonly DraftMention[]>`이고, 바뀜마다 `tr.changes.mapPos`로 범위를 옮기고 옮긴 범위의 글이 `name`과 다르게 된 언급(칩 안을 덮어쓴 붙여넣기 등)은 뺀다. 칩을 넣는 `StateEffect`, 글과 범위로 state를 만드는 함수(draft 되살리기), state에서 `{text, mentions}`를 읽는 함수를 낸다. 그림(`Decoration.replace` widget, `EditorView.decorations`, `EditorView.atomicRanges`)은 view 쪽 extension이 이 field에서 만든다. 근거: roadmap 정한 것 11(칩은 한 덩어리로 지워지는 widget), spike `cm-input.tsx`의 `chipField`(그림과 범위를 한 field에 둬 draft에 범위가 남지 않았다), write-test "순수 함수부터".
4. 보낼 block을 짓는 순수 함수를 둔다(새 file `composer/mention-draft.ts`의 `blocksOfDraft(text, mentions)`): 글 block 하나(`mentions`는 `fitMentions`를 지난 것만, 없으면 칸 없음), 그 뒤 내용 언급(`content`가 있는 것)의 `uri`마다 `resource` block 하나(`{type: "resource", uri, mimeType: "text/plain", text: content.text}`, 같은 `uri`는 한 번). 그림 block은 보낼 때 올려 글 block과 `resource` 사이에 끼운다(9). 위험 test를 이 함수와 3의 field로 쓴다(새 file `composer/mention-draft_test.ts`, 아래 "끝남"). 근거: 계약 "내놓는 것"의 "보낼 block", "내용 첨부"의 `uri` 짝 규칙.
5. 입력칸을 CodeMirror로 바꾼다(새 file `composer/mention-input.tsx`, `AgentComposer`와 줄 선 말 고치기 칸이 같이 쓴다). spike의 `cm-input.tsx`는 꼴만 참고하고 옮기지 않는다(그 branch는 0.23.201에서 갈라졌고 아래 동작을 깼다). 지금 textarea API에 기대는 곳을 하나씩 같은 동작으로 옮긴다:
   - `agent-composer.tsx`: `input` ref(`HTMLTextAreaElement`), 처음 그릴 때의 selection 되돌리기(`setSelectionRange`, `value.length`), `keepSelection`(`onSelect`, `selectionStart/End`), `historyReady`(`document.activeElement`), `onFirstLine`·`onLastLine`(`value.slice(selectionStart/End)`, doc 줄 기준. 줄바꿈 표시 줄이 아니다), `pickHistory`·`closeHistory`의 `focus()`, `newline`(`setRangeText`와 가짜 `input` 사건 → `replaceSelection("\n")`), `ComposerKeys.focused`·`selected`, `focusSignal`의 focus와 caret 끝, `keyDown`의 빈 shell mode Esc·Backspace(`event.target.matches("[data-composer-input]")`), `<textarea>`의 `value`·`rows`·`placeholder`(CM `placeholder`)·`readOnly={locked}`(`EditorView.editable`·`EditorState.readOnly` compartment)·`aria-label`·`data-composer-input`·`data-tab-focus`(`EditorView.contentAttributes`. `focusTabBody`가 `[data-tab-focus]`를 찾는다)·`data-key-context="modal"`(`!` 하나일 때. CM을 감싼 요소에 단다)·`onChange`·`onPaste`(file은 `domEventHandlers.paste`)·입력칸 상자의 `onDragOver`·`onDrop`.
   - `use-slash-menu.tsx`: `onKeyDown`의 `event.target.matches`, `event.nativeEvent.isComposing`, ↑↓·Enter·Esc. React 사건을 받는 `onKeyDown` 대신 key 이름을 받아 처리했는지 돌려주는 함수로 바꾸고 CM의 `Prec.highest` keymap이 부른다(`@` menu도 같은 keymap). 근거: React의 root keydown은 CM이 같은 key로 caret을 옮긴 뒤에 오므로 ↑가 caret을 글 앞으로 보낸다.
   - `queued/queued-messages.tsx`: `editor` ref(`HTMLTextAreaElement`), 고치기 시작 때의 focus와 caret 끝, `rows`·`aria-label`·`value`·`data-key-context="modal"`·`onChange`, `editKeyDown`(조합 중 무시, Esc 취소, Enter 저장, Shift+Enter 줄바꿈).
   - `agent-view.tsx`의 `ComposerKeys` 쓰는 곳: `selectedText`(`selected`), `typing`(`focused`), `agent.send`·`agent.queue`(`send`), `agent.send-now`(`send("steer")`), `agent.newline`, `agent.model-picker`(`togglePicker`·`canPicker`), `agent.cycle-mode`(`slashOpen`. `@` menu가 열려도 false여야 하니 `menuOpen`으로 넓힌다), `agent.clear-input`(`clear`), `agent.history-previous`·`next`(`canHistory*`·`history*`), `agent.history-search`.
   지키는 것(spike에서 잰 사실):
   - CM이 넣는 `<style>`은 shell CSP가 막는다. 만들 때 `adoptHeadStyles`(`editor/adopt-styles.ts`)를 부른다(`markdown-editor.tsx`와 같다). 모양은 `agent-composer.module.css`의 `:global(.cm-…)`로 지금 `.input`과 같게 둔다(`markdown-editor.module.css`가 본보기).
   - `compositionstart` 바로 뒤에는 `view.composing`이 아직 false다(첫 DOM 바뀜 뒤에 true). "조합 중인가"는 `view.compositionStarted`로 본다: `@` menu 열기, 칩 넣기, menu key 처리 모두.
   - CM은 조합 중 key 사건을 버린다(`ignoreDuringComposition`). 조합 중에는 keymap과 `domEventHandlers.keydown`이 서지 않으니 그때 key를 봐야 하면 `contentDOM`에 원본 listener를 단다.
   - extension의 `compositionend` handler 안에서는 `view.composing`이 아직 true일 수 있다(CM의 observer가 뒤에 돈다). menu 판정은 다음 tick(`setTimeout(…, 0)`)에 다시 한다.
   - update listener는 조합 중에도 doc이 바뀔 때마다 돈다. 바깥 글을 미는 effect("`doc.toString() !== props.text`이면 doc 전체를 바꾼다")는 조합 중에는 돌지 않고, draft store가 같은 글을 되돌려 줄 때도 돌지 않는다(바깥에서 민 transaction은 annotation으로 표시해 onChange로 되돌려 보내지 않는다). 바깥 글을 밀 때는 범위도 같이 민다(draft 되살리기, history, 보낸 뒤 비우기).
   - 창 key service(`commands/keybinding-service.ts`)는 capture 단계에서 `agent.send`·`agent.newline`을 받고 `event.isComposing`은 이미 버린다. CM의 기본 Enter(줄 넣기)는 끄고 보내기·줄바꿈은 지금처럼 key service가 한다. `@` menu가 열린 동안은 감싼 요소에 `data-key-context="slashMenu"`를 달아 Enter·화살표·Esc를 입력칸이 가진다(안 그러면 Enter가 보낸다. `commands/window.ts`의 `slashMenu` context).
   - CM의 기본 drop 처리는 끌어 놓은 file을 `FileReader.readAsText`로 읽어 doc에 넣는다(`@codemirror/view` 6.43.13). `domEventHandlers`의 `drop`·`dragover`가 file과 `PATH_DRAG_TYPE`을 맡아 CM의 처리를 막고 상자의 `drop`이 칩으로 붙인다.
   근거: roadmap 정한 것 11, 모양 3 "한글 조합 중에는 menu를 열거나 칩을 넣지 않는다", `agent-chat.md` 지키는 것 20(사람 글은 plain)·31(shell mode)·33(`draft_set`), harness-gui 지키는 것 21(key), spike 사실(lead가 brief에 옮김).
6. source 등록을 짓는다. 새 file `conversation/mentions/registry.ts`: `useSlot(MENTION_SOURCE_SLOT)`(`plugins/slot.tsx`, 창의 `windowSlots`)이 낸 등록을 서는 순서대로 `render`를 `MentionSourceSpec`으로 읽는 함수 `mentionSources(registrations)`와 hook `useMentionSources()`. 새 file `conversation/mentions/builtin.ts`: 내장 `file`(`menu: "inline"`, `way: "reference"`, `available`은 늘 true, `search`가 `ctx.source.mentions?.(ctx.session, {source: "file", query, limit})`)과 `cli`(`menu: "inline"`, `way: "reference"`, `available`이 `ctx.meta?.capabilities.mention_items === true`, `source: "cli"`)를 slot 등록(`owner: {kind: "builtin"}`, contribution `builtin:file`·`builtin:cli`)으로 내는 `MENTION_BUILTIN_REGISTRATIONS`. `plugins/builtins.ts`의 `builtinRegistrations()`에 `...MENTION_BUILTIN_REGISTRATIONS` 한 줄을 더한다. `builtin.ts`는 화면 component를 import하지 않는다(`builtins.ts` 머리 주석의 import 순환). 근거: 계약 "내놓는 것"의 registry·내장 source, roadmap 모양 2 "한 등록에 선다", `plugin.md` "slot registry".
7. `@` menu와 `+` menu와 칩을 짓는다(`composer/` 안 새 file들).
   - `@`: caret 앞 같은 줄이 `(^|\s)@<빈칸 없는 글>`이고 조합 중이 아니고 shell mode가 아니면 caret 옆(`view.coordsAtPos`)에 연다. 위에는 `inline` source(`available`인 것)의 후보가 친 글로 걸러 서고, 아래에는 `picked` source가 이름(icon, `title`) 한 줄씩 선다. `picked` source는 그 줄을 고른 뒤에만 친 글을 받는다(그 전에는 `search`를 부르지 않는다). 근거: roadmap 모양 3, 정한 것 8.
   - 찾기: source마다 debounce하고, 새 글자가 오면 `AbortController`로 앞 요청을 끊고 늦게 온 답은 버리며, `limit`은 `MENTION_SEARCH_LIMIT_MAX`(20)다. `SourceResult`가 실패면(`unavailable` 등) 그 source 자리에 한 줄을 보인다. 근거: roadmap 모양 3 "debounce, 앞선 요청을 버리고 20개", "조사"의 "찾기가 타자를 막는다".
   - Home(`props.workspace === null`)이면 `file` source를 부르지 않고 그 자리에 file이 없는 까닭 한 줄을 보인다. `+`의 file 고르기는 그대로 된다. 근거: README "뼈대를 쓰며 정한 것"(Home).
   - 고르면 `@`와 친 글을 언급의 `name`으로 바꾸고 그 범위에 칩을 넣는다(글에 `@`를 남기지 않는다). file 후보는 `{source: "file", id, name, kind, uri}` 그대로다. `way: "content"` source는 고를 때 `resolve`해 받은 `MentionContent`를 `DraftMention.content`에 두고(`name`은 고른 것의 이름, `uri`는 `content.uri`, 잘렸으면 `truncated: true`) 받는 동안과 실패는 menu 안 한 줄이다. 근거: 계약 "언급"·"source 등록 type", roadmap 정한 것 9.
   - `+`는 Popover menu다: file 고르기(지금의 숨은 file input), 그림(같은 input, `accept`는 그림), 그리고 `picked` source 줄들(고르면 그 source 안 찾기 칸이 menu에 선다). shell mode와 `locked`에는 열리지 않는다. 근거: roadmap 모양 3 "`+`는 menu가 된다", 정한 것 12, `agent-chat.md` 지키는 것 31.
   - 칩 widget DOM: icon(file·폴더는 design `fileIconName`의 그림, cli는 `kind`의 icon, plugin은 등록의 `icon`)과 보이는 이름(file은 basename, 경로는 `title` 속성), 내용 칩은 잘렸으면 "잘림" 표시. `data-mention-source`(source id)와 `data-mention-kind`를 달고 색과 간격은 design token(`var(--…)`)만 쓴다. 근거: README "칩은 따로 그리고 속성과 token으로 맞춘다"(말풍선 쪽은 `mention-bubbles`).
   - 끌어 놓기·붙여넣기·file 고르기로 온 OS file은 caret 자리에 file 칩이 된다: `id`는 절대 경로, `uri`는 `file://<절대 경로>`, `name`도 절대 경로, `kind`는 `file`. 그림은 지금처럼 글 위 줄(`AttachmentChips`, 그림만)이다. 근거: README "OS에서 붙인 file은 `name`도 절대 경로", "그림은 글 위 줄에 선다".
8. gallery에 상태를 세운다. `agent-tab-fake-source.ts`에 `mentions`(고정 후보에서 query로 거른다)를 더하고, 보낸 사람 메시지 하나에 file·폴더·내용 언급과 그 `resource` block을 든 장면을 더한다(`mention-bubbles`가 merge되면 그 칩이 거기 그려진다). 가짜 `picked`·`way: "content"` source 하나(`plugin.fake.issues`, 고정 후보와 고정 `MentionContent`, 하나는 `truncated`)는 장면 쪽에서 `createSlotRegistry`와 `SlotRegistryProvider`로 세운다. 장면 셋: `@` menu가 열린 것(file 후보와 picked 줄), 칩이 든 draft(file·폴더·잘린 내용 칩, 그림 하나), `+` menu가 열린 것. Home 대화의 `@` menu 한 줄 장면을 더한다. `tools/wireframes/mock/drive.ts`의 `type`이 CM `contentDOM`이면 `EditorView.findFromDOM`으로 dispatch하게 고치고(지금 textarea `value` setter로 넣는다), `agent-tab/scenes.tsx`의 `QueuedEditScene`이 찾는 `textarea`를 새 고치기 칸으로 바꾼다. 장면 component는 `agent-tab/scenes.tsx`에 두고(`Scene` 꼴), page 셋을 `tools/wireframes/pages/screens/agent.tsx`의 `pages`에 더한다(id는 `new-agent-mention-menu`, `new-agent-mention-chips`, `new-agent-attach-menu`. 한 번 정하면 바꾸지 않는다). 근거: README "입력칸 task는 wireframe을 먼저 그린다", "gallery의 대화 page에 menu와 칩 상태를 세우고 lead가 찍어 본다", `ui-design` skill(gallery는 renderer component를 fake source로 그린다).
9. source의 `mentions`를 잇는다. 새 file `conversation/agent-tab-core-source-mentions.ts`: `env.read(mentionsSearch, …)`를 session이 있으면 `{session, source, query, limit}`, null이면 `{workspace: env.workspace, source: "file", query, limit}`로 부르고 `candidates`를 돌려준다(`agent-tab-core-source-search.ts` 꼴). `agent-tab-core-source.ts`가 `mentions`로 단다. GUI: `agent-tab-gui-source.ts`의 deps에 `mentions` 하나를 더해 source가 그대로 내고, `terminal/terminal-gui.tsx`가 그 탭 컴퓨터의 `api`(`core.events.core`)로 `readRoute(api, mentionsSearch, {session, …input})`를 넘긴다(`rewindPreview`와 같은 자리). 근거: 계약 "화면 type"의 `AgentTabSource.mentions`, roadmap 모양 4 "file은 그 session의 컴퓨터에서 찾는다".
10. 줄 선 말 고치기에 범위를 싣는다. `editQueued(queued, text, mentions?)`를 core(`agent-tab-core-source.ts`가 `agent-tab-core-source-commands.ts`의 `editQueuedMessage`에 넘긴다), GUI(`agent-tab-gui-source.ts`), fake(`agent-tab-fake-source.ts`)가 받아 글 block에 `mentions`를 싣는다. 글이 아닌 block은 지금처럼 두되, 고치기 전에 내용 언급이 가리키던 `resource` 가운데 새 범위가 더 가리키지 않는 것은 뺀다(사람이 지운 내용 칩이 model에 가지 않게). core 쪽은 `agent-tab-core-source-commands.ts`의 `editQueuedMessage`에 `mentions?` 인자와 이 걸러내기를 더한다. `queued/queued-messages.tsx`는 5의 입력칸으로 `QueuedView.text`·`mentions`를 칩째 열고 저장하면 `onEdit(id, text, mentions)`를 부른다. 고치기 칸에서는 `@`·`+` menu를 열지 않는다(정한 것으로 보고). 근거: 계약 `editQueued(…, mentions?)`·`QueuedView.mentions`, roadmap 모양 3 "줄에 선 말 고치기 칸도 같은 것을 쓴다".
11. `agent-view.tsx`의 보내기 길을 바꾼다. `send`: `blocksOfDraft(draft.text, draft.mentions)`의 글 block 뒤에 그림을 올린 block을 끼워 `dispatch`한다(그림 하나라도 못 올리면 지금처럼 보내지 않는다). `tooLong`과 `send`의 상한 판정은 보낼 block 전체를 센다: `delivery-state.ts`의 `fitsMessage`를 block 배열을 받아 `contentOfBlocks`의 정규 직렬화(`canonicalize`, `packages/base`) bytes를 `MESSAGE_TEXT_CONTENT_MAX_BYTES`와 견주게 바꾼다(짝 없는 surrogate는 넘은 것으로 센다). 글을 바깥에서 바꾸는 `drafts.save` 자리(`useDraftFill`, `fillShell`, `rewound`, `autoSend`, `runSlash`의 비우기·`/<이름> ` 채우기, `runShell`의 비우기와 되돌리기)는 `mentions: []`를 같이 둔다. `ensureSession`은 새 session draft로 `mentions`도 옮기고 옛 key에서 비운다. 입력 history(↑↓, Ctrl+R)는 글만 되돌리고 칩은 되살리지 않는다. `queue.onEdit`은 `source.editQueued(id, text, mentions)`. `ComposerKeys`의 바뀐 이름(`menuOpen`)을 쓰는 곳을 맞춘다. `workspace/kinds/agent.tsx`의 `transfer`가 `item.kind === "file"`로 거르는 줄은 `Attachment`에 `file`이 없어져 컴파일이 깨진다: 다른 창으로 넘기는 draft는 `attachments: []`로 둔다(그림 Blob은 넘기지 못하고, file은 이제 `mentions`라 `Draft`에 실려 따라간다). 근거: 계약 "보낼 block", "64 KiB 판정이 글과 내용 첨부를 다 센다", README "입력 history는 글만 되돌린다", `agent-chat.md` 지키는 것 33.
12. 화면 문구를 `packages/design/i18n/catalog/conversation.ts`에 key로만 더한다(`conversation.<part>.<name>`): menu 머리·빈 결과·찾는 중·실패 한 줄·기한 넘김, Home 까닭, `+` menu 줄, "잘림", 칩의 지우기·tooltip. 같은 wave의 `mention-bubbles`도 이 file에 key를 더하므로 지금 key를 고치거나 옮기지 않는다. 근거: `ui-design` skill 3(문구는 catalog key), orchestrate review 예외(catalog에 key 더하기).
13. flows: 새 test file을 `project-docs/flows/tests/shell.yaml`에 그 file이 단정하는 outcome으로 올리고, 입구가 없는 사람 동작(`@`·`+` menu로 고르기)을 `project-docs/flows/areas/sessions.yaml`(이미지 첨부와 slash 목록을 맡는 area)에 `ui:` flow 하나로 쓴다(steps: 여는 조건, inline·picked, 고를 때 resolve, Home, 실패 한 줄. outcome은 칩이 섬·실패 줄). `node tools/flows.ts check`. 근거: `flows` skill "test file을 더함", "사람이 화면에서 하는 새 동작".

## 끝남

- `npm run check`가 통과한다. 화면을 바꿨으니 `node packages/shell/renderer/build.ts`도 된다.
- `npm run wireframes`가 되고 gallery의 `new-agent-mention-menu`, `new-agent-mention-chips`, `new-agent-attach-menu`가 renderer의 새 입력칸·menu·칩으로 그려진다. 기존 `/` menu·shell mode·queued edit 장면(`agent-tab/scenes.tsx`, `harness-gui.tsx`)이 그대로 열린다.
- `node tools/flows.ts check`가 통과한다(새 test file 줄, `ui:` flow).
- 위험 test(`composer/mention-draft_test.ts`, 순수 state와 함수, DOM 없음): "draft의 칩 앞·뒤·사이를 고치고 칩 하나를 지우고 draft에서 state를 되살린 뒤에도 보낼 글 block의 범위가 `mentionSchema` 검사(글 안, 순서, 겹침 없음, 범위 글 = `name`)를 지나고, 남은 내용 칩마다 같은 `uri`의 `resource` block이 하나씩 실리며 지운 내용 칩의 글은 실리지 않는다". 준비 한 번에 표로 돈다.
- 위험 test로 쓰지 않는 것: plugin source가 줄을 고르기 전에 친 글을 받지 않는 것(plugin은 사람이 승인한 그 사람의 code이고 이 결정은 타자 지연 때문이라 AGENTS.md "속도"의 경계가 아니다. 화면 상태 논리다), draft store의 저장·복원(값을 그대로 쥐는 Map이다), 상한 판정(core의 `userContentBlocksSchema`가 저장에서 다시 본다).
- 남지 않음(0줄):
  - `grep -rn "fileBlock\|kind: \"file\", path" packages tools tests`
  - `grep -rn "HTMLTextAreaElement\|setSelectionRange\|selectionStart\|setRangeText" packages/shell/renderer/conversation/composer/agent-composer.tsx packages/shell/renderer/conversation/queued packages/shell/renderer/conversation/use-slash-menu.tsx`
  - `grep -rn "find(\"textarea\"" tools/wireframes`
- 손으로 확인한다(실제 앱, `npm run dev`, 한글 입력기): ① 조합 중에 `@`를 치거나 `@` 바로 뒤에서 한글을 조합해도 조합이 깨지지 않고 menu는 조합이 끝난 뒤에 열리거나 걸러진다, ② 칩 바로 앞과 뒤에서 한글을 조합해도 글자가 빠지거나 칩이 깨지지 않는다, ③ 조합 중 Enter는 글자만 확정하고 보내지 않으며(`@` menu가 열려 있으면 고르지도 않는다) 다음 Enter가 보낸다. 셋의 결과를 보고에 적는다.
- 이 task는 `packages/mobile/`을 고치지 않는다.

## 보고

- 바꾼 file
- 통과한 check(`npm run check`, renderer build, `npm run wireframes`, `node tools/flows.ts check`, 손으로 본 IME 셋의 결과)
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`). 이 task는 protocol·core 등록이 없다. gallery page 셋은 소유한 `tools/wireframes/pages/screens/agent.tsx`에 worker가 넣는다(`pages/index.ts`는 그대로)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다): `fileBlock`(지웠다), `Attachment`의 `file` 갈래, spike의 `CmHandle` 같은 이름은 들이지 않았는지
- 정한 것: 문서에 답이 없어 worker가 정한 것(debounce 시간, menu 모양, 칩 뒤 빈칸, 칩 DOM을 그리는 길, `+` menu의 그림 줄, 고치기 칸에서 menu를 열지 않음, OS에서 끌어 온 폴더의 `kind` 등)
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: 내용 칩의 미리보기(wave 3), `cli` 후보는 wave 3 전까지 비어 있다, 진짜 `picked` source는 wave 3 전까지 없다(gallery의 가짜만), file 후보는 `mention-file-search`가 merge되기 전까지 core가 답하지 않는다
