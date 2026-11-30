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

사람 글(plain, `ArtifactText`)을 범위로 잘라 칩과 글을 번갈아 그린다. 칩은 source에 맞는 icon(file은 `FileIcon`, 폴더, CLI 항목의 `kind`, plugin은 등록의 icon이고 등록이 없으면 일반 첨부 icon)과 이름(file은 basename, 경로는 tooltip)이고 `data-mention-source`·`data-mention-kind`를 단다(입력칸의 칩과 같은 속성. README "칩은 따로 그린다"). 범위가 글과 맞지 않는 언급은 그리지 않고 글 그대로 둔다(`fitMentions`). file 칩을 누르면 지금 file chip처럼 연다(`onOpenFile`). 내용 언급의 칩을 누르면 같은 메시지의 `uri`가 같은 `resource` block으로 `ContentPreview`를 열고 그 `resource` block은 본문에 따로 그리지 않는다. 옛 메시지의 `resource_link`는 지금처럼 글 위 줄이다. 다시 연 lophn 대화는 저장 본문의 범위가 그대로 오므로 같은 그림이다. 폰은 `UserMessage`의 말풍선 글을 같은 규칙으로 칩(중첩 `Text`)과 글로 그리고 누르지 않는다(README "폰은 그리기만"). design 부품(`packages/design`)은 고치지 않는다. 위험 test: 없음(화면이다).

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

- 바꾼 file
- 통과한 check(`npm run check`, `cd packages/mobile && npm ci && npm run typecheck && npm test`)
- 등록할 것: lead가 고칠 목록 file(`protocol/*/mod.ts`, core 조립 목록, gallery `pages/index.ts`, `package.json`)
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
