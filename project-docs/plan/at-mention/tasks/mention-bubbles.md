# mention-bubbles

보낸 말풍선과 다시 연 대화가 글 속 범위(`text.mentions`)를 칩으로 그린다. desktop 대화 화면(lophn agent와 harness GUI가 같이 쓴다)과 폰의 말풍선이 대상이고, 내용 첨부의 글을 보이는 미리보기 dialog도 이 task가 짓는다.

- 단위: mention (wave 2)
- 선행: `mention-contract`.
- 소유(이 task만 고친다):
  - `packages/shell/renderer/conversation/{thread-layout,thread-layout_test}.ts`
  - `packages/shell/renderer/conversation/message-list/{message-body.tsx,message-body.module.css,message-attachments.tsx,artifact-text.tsx}`
  - `packages/shell/renderer/conversation/message-list/mention-text.tsx` (새 file)
  - `packages/shell/renderer/conversation/mentions/content-preview.tsx` (새 file)
  - `packages/mobile/src/screens/session/thread.tsx`
  - `packages/design/i18n/catalog/conversation.ts` (key만 더한다)
  - `packages/design/i18n/catalog/mobile-session.ts` (key만 더한다)
- 읽을 것:
  - 계획: `project-docs/plan/at-mention/README.md`("뼈대를 쓰며 정한 것"의 계약·화면)
  - roadmap: `project-docs/products/roadmap/at-mention.md` 모양 1·5, 정한 것 2·6
  - architecture: `project-docs/architecture/agent-chat.md`(지키는 것 16·17·20·21·35, "화면의 조립"), `project-docs/architecture/acp.md`("항목"의 `message`), `project-docs/architecture/plugin.md`("대화 화면", 메시지 본문 slot은 그대로)
  - 계약 정본: `project-docs/plan/at-mention/tasks/mention-contract.md`의 "내놓는 것"(언급, 내용 첨부, 화면 type)
  - 본보기(code): `packages/shell/renderer/conversation/message-list/message-attachments.tsx`(file chip, `pathOfUri`), `artifact-text.tsx`(사람 글 안의 link), `packages/mobile/src/screens/session/thread.tsx`의 `UserMessage`·`Attached`
  - mobile: `packages/mobile/README.md`(check 밖, `npm ci && npm run typecheck && npm test`)
  - boundary·module: `project-docs/module-catalog.yaml`의 `packages/shell/renderer`, `packages/mobile`
- 계약:
  - 쓰는 것: `Mention`·`fitMentions`·`blocksTextWithMentions`(`content-block.ts`), `BodyPart` text의 `mentions`·`QueuedView.mentions`(`agent-tab-source.ts`), `MENTION_SOURCE_SLOT`·`MentionSourceSpec`(`conversation/mentions/source.ts`. source의 title과 icon을 등록에서 읽는다), `windowSlots`, `pathOfUri`(`attachments.ts`, 이름 그대로 남는다)
  - 내놓는 것:
    - `partsOfContent`(`thread-layout.ts`)가 text block의 `mentions`를 `BodyPart`에 싣고, 줄 선 말(`QueuedView`)은 `blocksTextWithMentions`로 `text`와 `mentions`를 같이 낸다(입력칸 task의 고치기 칸이 읽는다). 폰도 이 함수를 쓴다.
    - `ContentPreview`(`conversation/mentions/content-preview.tsx`): 내용 첨부 하나(제목, `uri`, 글, 잘렸는지)를 보이는 dialog. wave 3 `mention-plugin-source`가 입력칸 칩에서 같은 것을 연다.

사람 글(plain, `ArtifactText`)을 범위로 잘라 칩과 글을 번갈아 그린다. 칩은 source에 맞는 icon(file은 `FileIcon`, 폴더, CLI 항목의 `kind`, plugin은 등록의 icon이고 등록이 없으면 일반 첨부 icon)과 이름(file은 basename, 경로는 tooltip)이고 `data-mention-source`·`data-mention-kind`를 단다(입력칸의 칩과 같은 속성. README "칩은 따로 그린다"). 범위가 글과 맞지 않는 언급은 그리지 않고 글 그대로 둔다(`fitMentions`). file 칩을 누르면 지금 file chip처럼 연다(`onOpenFile`). 내용 언급의 칩을 누르면 같은 메시지의 `uri`가 같은 `resource` block으로 `ContentPreview`를 열고 그 `resource` block은 본문에 따로 그리지 않는다. 옛 메시지의 `resource_link`는 지금처럼 글 위 줄이다. 다시 연 lophn 대화는 저장 본문의 범위가 그대로 오므로 같은 그림이다. 폰은 칩을 그리지 않는다: 말풍선 글은 이름이 든 글 그대로 두고, plugin 언급이 가리키는 `resource`만 글 위의 첨부 줄에 지금 있는 chip으로 보인다(README "폰은 언급을 칩으로 그리지 않고"). design 부품(`packages/design`)은 고치지 않는다. 위험 test: 없음(화면이다).

## 할 일

1. 폰은 언급을 칩으로 그리지 않는다(planner가 정했다. 위 단락의 "폰은 … 칩(중첩 `Text`)과 글로 그리고"를 이것이 바꾼다). `packages/design/native/`(폰 kit, SDK 부품)와 `UserBubble`은 고치지 않는다: `UserBubble`은 `children: string`이라 칩을 넣으려면 kit 판과 메모가 필요한데, 범위 자리의 글이 곧 언급의 `name`이라 글 그대로도 읽힌다. 근거: planner 결정(2026-11-30), 계약 "언급"(범위 글 = `name`), 이 brief "design 부품은 고치지 않는다".
2. `conversation/thread-layout.ts`를 고친다. `partsOfContent`가 text block의 `mentions`가 있으면 `BodyPart` text에 그대로 싣는다(없으면 칸을 두지 않는다. snapshot과 갱신을 접은 상태가 같은 줄을 내야 한다). 줄 선 말(`layoutOf`의 `queued`)은 `blocksText` 대신 `blocksTextWithMentions(queued.content)`로 `text`와 `mentions`를 같이 낸다(`mentions`가 없으면 칸을 두지 않는다). 폰도 이 함수를 쓴다. 근거: 계약 "화면 type"(`BodyPart` text의 `mentions`, `QueuedView.mentions`), 이 brief "내놓는 것", `agent-chat.md` 지키는 것 21(snapshot에서 왔든 갱신으로 접었든 줄이 같다).
3. 사람 글을 범위로 잘라 그리는 component를 짓는다(새 file `message-list/mention-text.tsx`의 `MentionText`). 받은 `text`와 `mentions`를 `fitMentions`로 먼저 거르고(맞지 않는 언급은 그리지 않고 그 자리 글이 그대로 남는다), 범위 밖 조각은 지금 `ArtifactText`처럼 artifact path link를 그리며(`artifact-text.tsx`의 `artifactPieces`를 조각마다 부르거나 `ArtifactText`에 `mentions`를 받게 한다. 같은 `<p className={styles.text}>` 하나다), 범위는 칩이다:
   - icon: `source: "file"`의 `kind: "file"`은 `FileIcon`(`@lophn/ui/primitives`, basename), `kind: "folder"`는 `FileIcon folder`, `source: "cli"`는 `kind`(agent·resource·skill·app)마다 renderer `icons/*.ts` 묶음의 icon, `plugin.<plugin>.<기여 id>`는 그 등록의 `icon`(`pluginIconOf`), 등록이 없으면(plugin을 껐거나 다른 컴퓨터에서 보낸 것) 일반 첨부 icon(`conversationIcons.attach`).
   - 이름: file은 basename이고 경로 전체(`name`)는 `Tooltip`. 그 밖은 `name` 그대로.
   - 속성: `data-mention-source`(source id), `data-mention-kind`(`kind`가 없으면 달지 않는다). 모양은 `message-body.module.css`의 design token만 쓴다. 입력칸의 칩과 같은 속성·token으로 맞춘다(README "칩은 따로 그린다").
   - 등록은 `useSlot(MENTION_SOURCE_SLOT)`(`plugins/slot.tsx`)이 낸 등록의 `render`를 `MentionSourceSpec`으로 읽어 `id`가 언급의 `source`인 것을 찾는다. 같은 wave의 `conversation/mentions/registry.ts`(입력칸 task)는 아직 없으니 import하지 않고, `MentionSourceSpec` type 사본도 두지 않는다.
   근거: 이 brief의 일 단락, 계약 "언급"(source마다의 `kind`·`id`·`name`), `agent-chat.md` 지키는 것 20(사람 글은 plain. 칩 말고는 모양으로 바꾸지 않는다), `ui-design` skill(file과 폴더는 종류 icon).
4. `message-list/message-body.tsx`를 고친다. `plain`인 text part에 `mentions`가 있으면 `MentionText`로 그린다(agent 글의 markdown 길은 그대로다). 한 메시지 안에서 plugin 언급(`source`가 `plugin.`로 시작)이 가리키는 `uri`의 집합을 한 번 셈하고, 그 `uri`의 `resource` part는 본문에 따로 그리지 않는다(앱 context처럼 언급이 가리키지 않는 `resource`는 지금처럼 그린다). file 칩을 누르면 `pathOfUri(uri)`로 지금 file chip처럼 `onOpenFile`을 부른다. 내용 칩을 누르면 같은 메시지에서 `uri`가 같은 `resource` part로 `ContentPreview`를 연다(제목은 언급의 `name`, 잘렸는지는 언급의 `truncated`). `resource_link` part(옛 메시지와 그림 link)는 지금처럼 `MessageAttachments`의 글 위 줄이다. 근거: 이 brief의 일 단락, README "옛 메시지의 `resource_link`는 지금처럼 글 위 줄", 계약 "내용 첨부"(언급과 `resource`는 `uri`로 짝).
5. 내용 미리보기 dialog를 짓는다(새 file `conversation/mentions/content-preview.tsx`의 `ContentPreview`). props는 `content: { title: string; uri: string; text: string; truncated: boolean } | null`과 `onClose`이고 null이면 닫혀 있다(wave 3의 입력칸 칩이 고를 때 받은 `MentionContent`를 그대로 넘긴다). design `Dialog`(`@lophn/ui/overlay`)에 제목, `uri`(글로만. 누르는 link로 그리지 않는다), 잘렸으면 그 표시, 본문은 고정폭이 아닌 plain 글(markdown·link·그림으로 읽지 않는다, 줄바꿈은 지킨다)과 닫기 단추. 근거: 이 brief "내놓는 것"(`ContentPreview`), roadmap 모양 4 "내용은 data다"(인터넷에서 온 글이라 지시로도 모양으로도 읽지 않는다), `agent-chat.md` 지키는 것 16·17(바깥 자원을 불러오지 않는다), `ui-design` 규칙(닫기 단추는 글자뿐).
6. 폰 말풍선(`packages/mobile/src/screens/session/thread.tsx`). 말풍선 글(`UserMessage`·`OutgoingMessage`의 `textOfParts`)은 지금 그대로 둔다: 언급의 이름이 글 안에 plain으로 남는다. 내용 첨부는 글 위 첨부 줄에 선다: `Attached`는 지금도 `resource` part를 `FileChip`으로 그리는데 이름이 `uri`의 끝 마디라, 같은 메시지의 plugin 언급(`source`가 `plugin.`로 시작)이 그 `uri`를 가리키면 그 언급의 `name`(제목)을 `FileChip`의 이름으로 쓴다. 누르거나 미리 보지 않는다. 새 component를 만들지 않고 있는 `FileChip`을 쓴다. 근거: planner 결정(폰은 이름을 글로 두고 내용 첨부는 있는 첨부 chip으로), README "폰은 그리기만 하고 눌러 미리 보지 않는다".
7. 화면 문구를 `packages/design/i18n/catalog/conversation.ts`에 key로만 더한다: 미리보기 dialog 제목·잘림 표시·닫기, 칩 tooltip, 등록이 없는 source의 이름. 같은 wave의 `mention-composer`도 이 file에 key를 더하므로 있는 key를 고치거나 옮기지 않는다. 근거: `ui-design` skill 3, orchestrate review 예외(catalog에 key 더하기).
8. gallery: 이 task는 gallery file을 갖지 않는다. 보낸 사람 메시지에 file·폴더·내용 언급을 든 장면은 같은 wave의 `mention-composer`가 fake source(`agent-tab-fake-source.ts`)에 넣는다. 둘이 merge된 뒤 lead가 그 장면에서 칩과 미리보기를 찍어 본다. 근거: README "gallery의 대화 page(fake source)에 menu와 칩 상태를 세우고 lead가 찍어 본다", 이 brief의 소유.

## 끝남

- `npm run check`가 통과한다. `node packages/shell/renderer/build.ts`가 된다.
- `cd packages/mobile && npm ci && npm run typecheck && npm test`가 통과한다.
- `npm run wireframes`가 된다(대화 page가 깨지지 않는다).
- 위험 test: 없음(화면이다. 범위 검사와 `fitMentions`는 `mention-contract`의 test가 본다).
- 남지 않음: 없음(이름을 지우거나 바꾸지 않는다).
- flows: 입구와 test file을 더하거나 지우지 않으므로 고칠 줄이 없다. `node tools/flows.ts check`가 통과한다.

## 보고

- 바꾼 file
- 통과한 check(`npm run check`, renderer build, `npm run wireframes`, `cd packages/mobile && npm ci && npm run typecheck && npm test`)
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`). 이 task는 없다
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것(cli kind마다의 icon, 칩 tooltip 글, 미리보기 dialog의 크기)
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음". 기대되는 것: harness 대화를 다시 열면 adapter가 되찾은 만큼만 칩이다(`mention-adapters`), 폰은 언급을 칩으로 그리지 않는다(이름이 글로 남는다. planner 결정)
