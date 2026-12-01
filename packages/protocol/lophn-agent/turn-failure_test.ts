import assert from "node:assert/strict";
import { test } from "node:test";
import type { ModelOutcome } from "./model-call-values.ts";
import { failureOfModelOutcome } from "./turn-failure.ts";

// 사용량 한도와 lophn의 응답 처리 실패는 다음 조치가 다르다(2026-12-01 사건: 둘 다 부모에게 receiver_ended만 갔다).
test("사용량 한도는 provider의 usage_limit이고, stream 줄 한도로 잘린 응답은 HTTP 200이어도 lophn의 응답 처리 실패다", () => {
  const outcome = (fields: Partial<ModelOutcome>): ModelOutcome => ({
    kind: "failed",
    code: null,
    retry_at: null,
    finish_reason: null,
    http_status: null,
    provider_code: null,
    ...fields,
  });
  assert.deepEqual(
    failureOfModelOutcome(
      outcome({
        code: "credential_unavailable",
        http_status: 429,
        provider_code: "usage_limit_reached",
      }),
    ),
    {
      source: "provider",
      class: "usage_limit",
      code: "usage_limit_reached",
      http_status: 429,
      message:
        "The account's usage limit is reached (usage_limit_reached, HTTP 429)",
    },
  );
  const cut = failureOfModelOutcome(
    outcome({
      kind: "partial",
      http_status: 200,
      evidence: {
        verdict_path: "stream_line_limit",
        content_type: null,
        request_id: null,
        unknown_events: [],
      },
    }),
  );
  assert.equal(cut?.source, "lophn");
  assert.equal(cut?.class, "response");
  assert.equal(cut?.code, "stream_line_limit");
  assert.equal(failureOfModelOutcome(outcome({ kind: "complete" })), null);
});
