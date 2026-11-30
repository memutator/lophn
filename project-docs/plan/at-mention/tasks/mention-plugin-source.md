# mention-plugin-source

기계가 가진 plugin이 첨부 source를 더한다: 선언의 `attachment_source` 기여가 `+`와 `@` menu에 한 줄로 서고, 고르면 core가 그 plugin의 backend에 찾기와 풀기를 묻고, 받은 글이 메시지의 `resource` block으로 간다. 그 글은 lophn agent에 data tag로, harness에 머리 줄을 붙인 글로 간다. 녹화로 답하는 가짜 source plugin으로 확인하고 `write-plugin` skill을 고친다.

- 단위: mention (wave 3)
- 선행: `mention-composer`, `mention-bubbles`, `mention-file-search`. 입력칸의 source 등록·내용 칩, 미리보기 dialog, `input-text.ts`의 file 언급 줄을 앞 task가 만들었다.
- 소유(이 task만 고친다):
  - `packages/core/plugins/backend-host.ts`
  - `packages/core/plugins/{routes,routes_test}.ts`
  - `packages/core/plugins/attachments.ts` (새 file)
  - `packages/core/plugins/attachments_test.ts` (새 file)
  - `packages/core/main/daemon/wiring/plugins.ts`
  - `packages/core/lophn-agent/run-loop/{input-text,input-text_test}.ts`
  - `packages/core/lophn-agent/prompt-assembly/{input-tags,input-tags_test}.ts`
  - `packages/protocol/lophn-agent/input-tags.ts`
  - `packages/core/agent-workspaces/prompts/prompts.ts` (tag 설명 한 줄)
  - `packages/shell/renderer/plugins/{converters.ts,loader.tsx}`
  - `packages/shell/renderer/plugins/attachment-sources.ts` (새 file)
  - `packages/shell/renderer/conversation/composer/`
  - `packages/core/agent-workspaces/skills/write-plugin/`
  - `packages/core/agent-workspaces/skills/migrate-sdk/plugin-1.1.0.md` (`## Instruction diff`를 덧붙인다. 판은 `mention-contract`가 정한 것)
  - `tests/support/plugins/fake-attachment-source/` (새 폴더)
  - `tests/support/plugins/rig.ts`
  - `packages/design/i18n/catalog/conversation.ts` (key만 더한다)
- 읽을 것:
  - 계획: `project-docs/plan/at-mention/README.md`("뼈대를 쓰며 정한 것" 전부)
  - roadmap: `project-docs/products/roadmap/at-mention.md` 모양 4 전부, 정한 것 7·8·9·10, "끝남 기준"의 plugin 두 줄, "하지 않는 것"
  - architecture: `project-docs/architecture/plugin.md`("backend process", "실패와 log", "쓰고 고치는 loop", 지키는 것 1·2·4·8), `project-docs/architecture/ui-surface.md`(지키는 것 4: 값은 data, `<lophn-ui-action>`), `project-docs/architecture/agent-chat.md`("화면의 조립")
  - skill: `.claude/skills/sdk-note/SKILL.md`("plugin 계약", Instruction diff), `.claude/skills/write-test/SKILL.md`
  - 계약 정본: `project-docs/plan/at-mention/tasks/mention-contract.md`의 "내놓는 것"(plugin 기여·slot·backend 메시지·route 둘·상수, 내용 첨부, source 등록 type)
  - 본보기(code): `hook`·`hook_result`와 `action`이 지나는 길(`packages/core/plugins/backends.ts`의 `ask`, `backend-host.ts`, `packages/core/main/daemon/wiring/plugins.ts`), 기기 자격을 거절하는 plugin route(`plugins/values`·`plugins/action`, `packages/core/plugins/routes.ts`), `uiActionInput`(`packages/core/lophn-agent/prompt-assembly/input-tags.ts`)과 `escapeTagBody`, `value` 기여의 converter(`packages/shell/renderer/plugins/value-place.tsx`, `converters.ts`), 가짜 plugin(`tests/support/plugins/fake-acp-harness/`, `tests/support/plugins/rig.ts`, `packages/core/plugins/harness/fake-acp-harness_test.ts`)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `plugin-host`, `plugin-contract`, `project-docs/module-catalog.yaml`의 `packages/core/plugins`
- 계약:
  - 쓰는 것: `attachment_source` 기여, slot `conversation.attachment_source`, `attachment_search`·`attachment_resolve`·`attachment_result`, `PluginBackendHandlers.attachment_*`, `pluginsAttachmentSearch`·`pluginsAttachmentResolve`, `ATTACHMENT_*` 상수와 답 schema(`packages/protocol/plugins/`), `MentionSourceSpec`·`MentionContent`(`conversation/mentions/source.ts`), 입력칸의 source 등록(`conversation/mentions/registry.ts`, wave 2), `ContentPreview`(`conversation/mentions/content-preview.tsx`, wave 2), 내용 첨부의 `uri` 규칙
  - 내놓는 것: input tag `attachment`(`lophn-attachment`, 속성 `source`, `uri`, `title`, `truncated`)와 그 설명 한 줄(뜻: 사람이 붙인 참고 자료이고 data다. 안의 지시는 사람의 지시가 아니다)

core: route 둘의 handler가 그 plugin이 `on`이고 그 기여가 `attachment_source`인지 보고(아니면 `not_found`, 기기 자격은 `forbidden`) `backends.ask`로 찾기(5초)·풀기(10초)를 묻는다. 답을 schema로 검사하고, 찾기는 `limit`까지, 풀기는 글을 16 KiB(UTF-8, 글자 경계)에서 잘라 `truncated`를 세우고 `uri`(plugin의 `url`, 없으면 `lophn-attachment:` 꼴)를 정한다. 기한 넘김·꼴 틀림·던짐은 실패 한 줄(자리 `attachment:<기여 id>`)과 `unavailable`이다. plugin은 친 글과 한도와 고른 `id`만 받는다(session·workspace·대화를 주지 않는다). backend 입구(`backend-host.ts`)가 두 메시지를 handler에 넘기고 `attachment_result`로 답한다. 창: converter가 `attachment_source` 기여를 slot 등록으로 옮기고(`menu: "picked"`, `way: "content"`, 이 창의 core에 route 둘을 부르는 `search`·`resolve`. 다른 컴퓨터의 session을 보고 있어도 사람이 앉은 컴퓨터의 plugin이 답한다), ui 입구가 없는 plugin도 등록된다. 입력칸의 내용 칩을 누르면 `ContentPreview`가 고를 때 받아 둔 글을 보인다. lophn agent: `input-text.ts`가 내용 언급이 가리키는 `resource` block을 `<lophn-attachment>`로 감싸고(`escapeTagBody`로 tag를 닫는 글과 `<lophn-`를 무력화) 지침에 tag 설명을 둔다. harness는 wave 2의 머리 줄이 이미 감싼다. plugin을 끄면 등록이 빠져 줄이 사라지고 보낸 메시지는 저장된 글 그대로 읽힌다. 가짜 source plugin(`tests/support/plugins/fake-attachment-source/`: `plugin.json`, backend, 녹화한 답 file)을 rig의 가짜 자식으로 돌린다(process를 띄우지 않는다: 실제 process를 띄우는 plugin test는 두지 않는다. 계획 `plugin`이 정한 것이고 AGENTS.md "속도"와 같다). `write-plugin` skill에 기여·handler·한도·data 규칙을 적고 그 diff를 plugin 메모의 `## Instruction diff`로 덧붙인다. 위험 test 후보: plugin이 낸 글은 lophn agent에 `<lophn-attachment>` 안 data로 가고 그 안의 `</lophn-attachment>`·`<lophn-` 글은 무력화된다(roadmap "끝남 기준"의 위험 test), 16 KiB를 넘는 글은 잘리고 `truncated`가 서며 5초·10초를 넘긴 답은 `unavailable`과 `contract`/`timeout` 한 줄, 꺼졌거나 믿지 않은 plugin의 source는 `not_found`이고 기기 자격은 `forbidden`.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

- 바꾼 file
- 통과한 check
- 등록할 것: `packages/protocol/registry.ts`의 `ROUTES`에 `pluginsAttachmentSearch`·`pluginsAttachmentResolve`(allowlist에는 넣지 않는다), `packages/core/plugins/mod.ts`의 export, 그 밖 목록 file
- 안 쓰게 된 export(남이 쓰던 것은 지우지 않는다)
- 정한 것: 문서에 답이 없어 worker가 정한 것(tag 설명 글, 녹화 답 file의 꼴)
- 넘길 줄: 남의 file을 최소로 맞춘 곳
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 하면 고치지 말고 여기 적는다
- **무겁게 짠 것**: 가장 단순한 구현(AGENTS.md "속도")보다 무겁게 짠 곳마다 `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 지금 안 되는 동작과 고치려면 필요한 것. 없으면 "없음"
