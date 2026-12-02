import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../../base/mod.ts";
import {
  type CallModel,
  modelOutcomeSchema,
} from "../../../protocol/lophn-agent/mod.ts";
import type { AuthTransport } from "./adapters/auth-transport.ts";
import { createInvokeModelCall } from "./invoke.ts";
import type { ModelCallInput } from "./work.ts";

function input(protocol: CallModel["protocol"]): ModelCallInput {
  return {
    callId: "mcl_1",
    turn: null,
    session: null,
    purpose: "judgment",
    model: { protocol } as CallModel,
    endpoint: "https://provider.test/v1",
    inputHash: "h",
    contextBasisHash: "h",
    body: {},
    usageRevision: "r1",
  };
}

function invoker(response: {
  status: number;
  headers: Record<string, string>;
  stream?: string | ReadableStream<Uint8Array>;
  json?: string;
}) {
  const transport: AuthTransport = {
    send: () =>
      Promise.resolve(
        ok({
          status: response.status,
          headers: new Headers(response.headers),
          stream:
            typeof response.stream === "string"
              ? new Response(response.stream).body
              : (response.stream ?? null),
          json: response.json ?? null,
        }),
      ),
  };
  return createInvokeModelCall({
    transport,
    nowMs: () => 0,
    at: (ms) => new Date(ms).toISOString(),
  });
}

// secret 경계: 기록에 남는 것은 allow-list header 값과 판정 길뿐이다. 인증 header와 오류 본문은 남지 않는다.
test("실패한 호출의 기록에는 allow-list header 값만 있고 본문과 secret이 없다", async () => {
  const invoke = invoker({
    status: 401,
    headers: {
      authorization: "Bearer sk-header-secret",
      "set-cookie": "session=cookie-secret",
      "x-api-key": "sk-api-key-secret",
      "content-type": "application/json; charset=utf-8",
      "x-request-id": "req_abc123",
    },
    json: JSON.stringify({
      error: {
        code: "invalid_api_key",
        message: "Incorrect API key provided: sk-body-secret",
      },
    }),
  });
  const result = await invoke(
    input("openai-responses"),
    new AbortController().signal,
  );
  assert.ok(result.ok);
  assert.deepEqual(result.value.outcome.evidence, {
    verdict_path: "http_status",
    content_type: "application/json",
    request_id: "req_abc123",
    unknown_events: [],
  });
  assert.doesNotMatch(
    JSON.stringify(result.value.outcome),
    /secret|Bearer|cookie/,
  );
});

// Responses의 최상위 error event는 모르는 event가 아니라 stream 실패다.
test("Responses의 최상위 error event는 code를 단 실패다", async () => {
  const invoke = invoker({
    status: 200,
    headers: { "x-oai-request-id": "req_stream" },
    stream:
      'data: {"type":"error","code":"server_error","message":"boom"}\n\n' +
      'data: {"type":"response.something_new"}\n\n',
  });
  const result = await invoke(
    input("openai-responses"),
    new AbortController().signal,
  );
  assert.ok(result.ok);
  const outcome = result.value.outcome;
  assert.equal(outcome.kind, "failed");
  assert.equal(outcome.provider_code, "server_error");
  assert.equal(outcome.evidence?.request_id, "req_stream");
  assert.deepEqual(outcome.evidence?.unknown_events, [
    "response.something_new",
  ]);
});

test("긴 SSE 줄은 chunk에 나뉘어도 끝까지 읽힌다", async () => {
  const text = "한".repeat(100_000);
  const data = JSON.stringify({
    type: "response.output_text.delta",
    delta: text,
  });
  const bytes = new TextEncoder().encode(
    "data: " + data + '\n\ndata: {"type":"response.completed"}\n\n',
  );
  for (const size of [bytes.length, 8192]) {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let offset = 0; offset < bytes.length; offset += size) {
          controller.enqueue(bytes.subarray(offset, offset + size));
        }
        controller.close();
      },
    });
    const result = await invoker({ status: 200, headers: {}, stream })(
      input("openai-responses"),
      new AbortController().signal,
    );
    assert.ok(result.ok);
    assert.equal(result.value.outcome.kind, "complete");
    assert.equal(result.value.text, text);
  }
});

test("partial SSE 기록은 읽기 오류, 미완성 frame과 parser 한도를 원문 없이 구분한다", async () => {
  const prefix = 'data: {"type":"response.created"}\n\n';
  const brokenRead = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(prefix));
    },
    pull(controller) {
      controller.error(new Error("provider payload secret"));
    },
  });
  const incompleteFrame = prefix + 'data: {"type":"response.completed"}\n';
  const eventLimit = 2 * 1024 * 1024;
  const oversizedFrame =
    prefix + "data: " + "한".repeat(Math.ceil(eventLimit / 3));
  for (const [stream, path, bytes, limit] of [
    [prefix, "stream_eof_without_completion", prefix.length, undefined],
    [
      incompleteFrame,
      "stream_eof_pending_frame",
      incompleteFrame.length,
      undefined,
    ],
    [brokenRead, "stream_read_error", prefix.length, undefined],
    [
      oversizedFrame,
      "stream_event_limit",
      Buffer.byteLength(oversizedFrame),
      eventLimit,
    ],
  ] as const) {
    const invoke = invoker({ status: 200, headers: {}, stream });
    const result = await invoke(
      input("openai-responses"),
      new AbortController().signal,
    );
    assert.ok(result.ok);
    const outcome = modelOutcomeSchema.parse(result.value.outcome);
    assert.equal(outcome.kind, "partial");
    assert.equal(outcome.evidence?.verdict_path, path);
    assert.equal(outcome.evidence?.stream_received_bytes, bytes);
    assert.equal(outcome.evidence?.stream_limit_bytes, limit);
    assert.doesNotMatch(JSON.stringify(outcome), /provider payload secret/);
  }
});

test("cf-ray header와 cloud-code 모르는 frame은 원문 본문 없이 evidence에 남는다", async () => {
  const invoke = invoker({
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "cf-ray": "8c1234567890abcd-ICN",
    },
    stream: 'data: ["unexpected"]\n\ndata: {"response":{"unknown":true}}\n\n',
  });
  const result = await invoke(
    input("cloud-code-assist"),
    new AbortController().signal,
  );
  assert.ok(result.ok);
  const outcome = modelOutcomeSchema.parse(result.value.outcome);
  assert.equal(outcome.kind, "partial");
  assert.equal(outcome.evidence?.request_id, "8c1234567890abcd-ICN");
  assert.deepStrictEqual(outcome.evidence?.unknown_events, [
    "non_object_frame",
    "empty_frame",
  ]);
});
