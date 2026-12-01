// turn이 끝난 이유(code)를 사람의 말로 옮긴다. 원시 이유("configuration unavailable")는 무엇을 하라는지 말하지 못한다.
// DOM이 없어 폰의 오류 줄도 import한다.
import { type MessageKey, t } from "@lophn/i18n";

import type {
  TurnFailure,
  TurnFailureClass,
} from "../../../../protocol/lophn-agent/turn-failure.ts";
import { TURN_FAILED_REASONS } from "../../../../protocol/lophn-agent/turn-values.ts";

type FailedReason = (typeof TURN_FAILED_REASONS)[number];

// 이유마다 문구 하나. 이유가 늘면 type이 이 표를 채우게 한다.
const FAILED_TEXT = {
  model_error: "conversation.error.turn-model-error",
  tool_error: "conversation.error.turn-tool-error",
  context_limit: "conversation.error.turn-context-limit",
  model_attempt_limit: "conversation.error.turn-model-attempt-limit",
  stall_limit: "conversation.error.turn-stall-limit",
  active_limit: "conversation.error.turn-active-limit",
  repeated_tool_failure: "conversation.error.turn-repeated-tool-failure",
  effect_unknown: "conversation.error.turn-effect-unknown",
  clock_uncertain: "conversation.error.turn-clock-uncertain",
  configuration_unavailable:
    "conversation.error.turn-configuration-unavailable",
  model_required: "conversation.error.turn-model-required",
  target_unavailable: "conversation.error.turn-target-unavailable",
  no_answer: "conversation.error.turn-no-answer",
  internal: "conversation.error.turn-internal",
} as const satisfies Record<FailedReason, MessageKey>;

// 원인의 분류마다 문구 하나. 표에 없는 분류는 core가 확정한 원인의 글(`failure.message`)이다.
const CLASS_TEXT: Partial<Record<TurnFailureClass, MessageKey>> = {
  usage_limit: "conversation.error.turn-usage-limit",
  sign_in: "conversation.error.turn-sign-in-rejected",
  rate_limit: "conversation.error.turn-rate-limited",
  context_limit: "conversation.error.turn-context-limit",
  response: "conversation.error.turn-response-unread",
  connection: "conversation.error.turn-connection-failed",
};

/** 실패한 turn의 글. 원인이 있으면 원인의 분류로 고르고, 없으면 turn이 끝난 이유의 문구, 그것도 모르는 code면 core가 준 글(`message`)이다. */
export function failedText(
  code: string,
  failure: TurnFailure | null | undefined,
  message: string,
): string {
  if (failure != null) {
    const key = CLASS_TEXT[failure.class];
    return key === undefined ? failure.message : t(key);
  }
  return code in FAILED_TEXT ? t(FAILED_TEXT[code as FailedReason]) : message;
}

/** 원인의 원본 code와 HTTP status 한 줄. 둘 다 없으면 null이다. */
export function failureFacts(
  failure: TurnFailure | null | undefined,
): string | null {
  if (failure == null) return null;
  const facts = [
    ...(failure.code === null ? [] : [failure.code]),
    ...(failure.http_status === null ? [] : [`HTTP ${failure.http_status}`]),
  ];
  return facts.length === 0
    ? null
    : t("conversation.error.failure-facts", { facts: facts.join(" · ") });
}
