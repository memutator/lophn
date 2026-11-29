// 대화 화면의 틀 slot 넷의 내장 등록. 내장 항목의 그림(`render: null`)은 자리(머리, dock, composer)가 그리고 이 등록은 순서만 정한다:
// plugin 기본 priority(100)가 머리 단추 · composer pill · 상태 줄에서는 내장 항목 앞(왼쪽)에, dock에서는 Waiting과 Queue 사이에 선다.
import type { SlotRegistration } from "../../../protocol/plugins/mod.ts";

export const FRAME_BUILTIN = {
  stepsDetail: "builtin:steps-detail",
  goal: "builtin:goal",
  todo: "builtin:todo",
  running: "builtin:running",
  waiting: "builtin:waiting",
  queue: "builtin:queue",
  model: "builtin:model",
  account: "builtin:account",
  toggles: "builtin:toggles",
  mode: "builtin:mode",
  usage: "builtin:usage",
} as const;

const builtin = (
  slot:
    | "conversation.header_button"
    | "conversation.dock_card"
    | "conversation.composer_pill"
    | "conversation.status_item",
  contribution: string,
  priority = 0,
): SlotRegistration => ({
  slot,
  owner: { kind: "builtin" },
  contribution,
  priority,
  render: null,
});

// 같은 priority는 목록 순서로 서므로 composer pill은 지금 그리는 순서다.
export const FRAME_BUILTIN_REGISTRATIONS: SlotRegistration[] = [
  builtin("conversation.header_button", FRAME_BUILTIN.stepsDetail),
  builtin("conversation.dock_card", FRAME_BUILTIN.goal, 500),
  builtin("conversation.dock_card", FRAME_BUILTIN.todo, 400),
  builtin("conversation.dock_card", FRAME_BUILTIN.running, 300),
  builtin("conversation.dock_card", FRAME_BUILTIN.waiting, 200),
  builtin("conversation.dock_card", FRAME_BUILTIN.queue),
  builtin("conversation.composer_pill", FRAME_BUILTIN.model),
  builtin("conversation.composer_pill", FRAME_BUILTIN.account),
  builtin("conversation.composer_pill", FRAME_BUILTIN.toggles),
  builtin("conversation.composer_pill", FRAME_BUILTIN.mode),
  builtin("conversation.status_item", FRAME_BUILTIN.usage),
];
