# plugin-conversation-frame

대화 화면의 틀 쪽 자리를 slot으로 다시 조립한다: 머리 단추(`conversation.header_button`), 입력창 위 dock의 card(`conversation.dock_card`), composer의 pill(`conversation.composer_pill`), 아래 상태 줄의 항목(`conversation.status_item`). 넷 다 list이고, 두 주인의 값(surface)과 기계가 가진 plugin의 component가 내장 항목 옆에 선다. 머리·dock·composer·상태 줄의 틀 자체는 내장 single 조립 slot이고 plugin에 열지 않는다. 계획 `a2ui`의 wave 3이 main에 올라간 뒤 연다(같은 file을 고친다).

- 단위: plugin-conversation (wave 4)
- 선행: plugin-registry, plugin-places-session-row. 값 자리는 `plugin-places-session-row`의 `<ValuePlace>`를 쓴다.
- 소유(이 task만 고친다):
  - `packages/shell/renderer/conversation/header/`
  - `packages/shell/renderer/conversation/dock/`
  - `packages/shell/renderer/conversation/composer/`
  - `packages/shell/renderer/conversation/status-view/`
  - `packages/shell/renderer/conversation/agent-view.tsx`
  - `packages/shell/renderer/conversation/agent-view.module.css`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `value` 기여(`place: header_button | dock_card | composer_pill | status_item`, `on_action`), `component` 기여(같은 slot), 자리마다 허락하는 부품, 받는 값 `{session: SlotSession}`, route `plugins/values`·`plugins/action`
  - 계획: `project-docs/plan/a2ui/README.md`
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 3 "항목 자리"(창 머리 단추는 열지 않는다: 대화 화면 머리의 단추와 다르다), "대화 화면", 모양 4 "어디까지 여나"의 "바꾼다", "실제 쓰임 조사"의 머리·발 항목 줄, 정한 것 3·25, "다른 roadmap과 맞닿는 곳" 2. composer의 첨부 source는 이 계획에서 하지 않는다(README "정한 것")
  - architecture: `project-docs/architecture/agent-chat.md`("화면이 그리는 것": dock의 card 순서, session 기능), `harness-gui.md`("화면": capability가 없는 칸은 숨긴다)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`, `acp`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`
  - 본보기(코드): `packages/shell/renderer/conversation/agent-view.tsx`(`AgentHeader`, `ComposerDock`, `StatusFooter`를 놓는 곳), `header/agent-header.tsx`, `dock/composer-dock.tsx`(`DockCardId`), `status-view/status-footer.tsx`
- 계약:
  - 쓰는 것: `packages/shell/renderer/plugins/`의 `SlotRegistry`, `<Slot>`, `pluginExport`(`plugin-registry`), `usePluginValues`·`<ValuePlace>`(`plugin-places-session-row`).
  - 내놓는 것: 내장 항목의 등록 이름(지금 머리 단추, dock card 넷 Goal·Todo·Running·Queue, 상태 줄 항목)과 그 priority. 앱이 가진 plugin의 값은 `app-declaration`이 같은 자리에 올린다.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다. 등록할 것: i18n catalog(`packages/design/i18n/`), gallery `tools/wireframes/pages/screens/conversation.tsx`가 옮긴 component로 그려지는지.
