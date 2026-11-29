# plugin-conversation-rows

대화 화면의 줄을 slot으로 다시 조립한다: 메시지 줄(`conversation.message`, chain), 메시지 본문(`conversation.message_body`, wrap), tool 줄(`conversation.tool_row`, tool 이름으로 고르는 keyed), surface 줄(`conversation.surface_row`, 줄 종류로 고르는 keyed). 지금 줄들이 내장 등록으로 서고, 기계가 가진 plugin의 component가 더 앞선 등록으로 그 줄을 바꾸며, 넘어지면 내장 줄로 돌아간다. lophn agent 대화와 harness GUI가 같은 slot을 쓴다. 계획 `a2ui`의 wave 3(`a2ui-web-conversation`, `a2ui-harness-blocks`)이 main에 올라간 뒤 연다(같은 file을 고친다).

- 단위: plugin-conversation (wave 4)
- 선행: plugin-registry
- 소유(이 task만 고친다):
  - `packages/shell/renderer/conversation/message-list/`
  - `packages/shell/renderer/conversation/activity/`
  - `packages/shell/renderer/conversation/thread/`
  - `packages/shell/renderer/conversation/agent-thread.tsx`
  - `packages/shell/renderer/conversation/thread-layout.ts`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `component` 기여(`slot`, `key`, `when`, `priority`), slot 넷의 꼴과 받는 값(`{item: AcpMessageItem | AcpToolItem, session: SlotSession, next | children}`), `conversation.surface_row`의 key와 `item` schema는 이 task가 a2ui의 줄을 보고 같은 판 안에서 채운다(계약 바꾸기 요청으로 올린다)
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 4(대화 화면을 slot으로 다시 조립, component는 정해진 것만 받는다, 폰에는 가지 않는다), 모양 5 끝(plugin harness의 줄도 같은 slot), 정한 것 3·5·18·25, "다른 roadmap과 맞닿는 곳" 3
  - architecture: `project-docs/architecture/agent-chat.md`("화면이 그리는 것": tool 항목 묶기, 가상화), `acp.md`, `harness-gui.md`("화면"), a2ui가 새로 쓴 surface 문서
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`, `acp`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`
  - 본보기(코드): `packages/shell/renderer/conversation/agent-thread.tsx`(줄 고르기), `activity/tool-line.tsx`, `message-list/message-body.tsx`, `thread-layout.ts`, `desktop-parts.ts`
- 계약:
  - 쓰는 것: `packages/shell/renderer/plugins/`의 `SlotRegistry`, `<Slot>`, `pluginExport`, `reportFailure`(`plugin-registry`), `packages/protocol/acp/items.ts`.
  - 내놓는 것: 내장 등록 이름(`builtin:message`, `builtin:message-body`, `builtin:tool-row`(`*`), `builtin:surface-row`)과 줄 종류 key 목록. `agent-view.tsx`와 `agent-view.module.css`는 `plugin-conversation-frame`의 것이라 고치지 않는다(이 폴더들의 css module을 쓴다).

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다. 등록할 것: i18n catalog(`packages/design/i18n/`), gallery `tools/wireframes/pages/screens/conversation.tsx`가 옮긴 component로 그려지는지.
