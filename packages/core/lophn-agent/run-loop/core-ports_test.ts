import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { err, ok } from "../../../base/mod.ts";
import { routePath } from "../../../protocol/base/mod.ts";
import {
  finishToolCall,
  recordToolRequest,
  TURN_BLOB_PURPOSES,
  turnRead,
} from "../../../protocol/lophn-agent/mod.ts";
import { pluginsHook } from "../../../protocol/plugins/mod.ts";
import { defineTool } from "../tools/define.ts";
import { createCorePorts } from "./core-ports.ts";

test("when StartModelCall fails the steering stays queued and the model is not called", async () => {
  let invoked = 0;
  let settled = 0;
  const ports = createCorePorts({
    seat: { turn: "trn_t1", session: "ses_s1" },
    clock: { now: () => "2026-11-06T00:00:00.000Z", nowMs: () => 0 },
    ids: { newId: (prefix: string) => `${prefix}_x` },
    // StartModelCall만 거절한다.
    machine: () =>
      Promise.resolve(err({ code: "unavailable", message: "no ledger" })),
    blobs: {
      prepare: (_purpose: string, bytes: Uint8Array) =>
        Promise.resolve(ok({ hash: "h".repeat(64), size_bytes: bytes.length })),
    },
    redact: (text: string) => text,
    model: {
      call: {},
      endpoint: "",
      usageRevision: "1",
      invoke: () => {
        invoked += 1;
        return Promise.resolve(
          err({ code: "internal", message: "unreachable" }),
        );
      },
    },
    turnInputs: {
      settled: () => {
        settled += 1;
        return Promise.resolve(ok(undefined));
      },
    },
    tools: { listed: [] },
    events: { publish() {}, output() {} },
  } as never);

  const result = await ports.model.call(
    {
      prompt: {
        basis: {},
        diff: null,
        cache_boundaries: [],
        input_budget: 1,
        measured_tokens: null,
      },
      body: { messages: [] },
      applied: ["msg_steer"],
      kind: "initial",
      retry_of: null,
    } as never,
    new AbortController().signal,
  );
  assert.equal(result.ok, false);
  assert.equal(invoked, 0);
  assert.equal(settled, 0);
});

// tool call 하나를 실제 core-ports로 돌린다. core의 finish route만 `rejectFinish`가 거절할 수 있다.
async function attemptProbe(options: {
  result: unknown;
  failOutputBlob?: boolean;
  effect?: "read" | "write";
  failRequest?: boolean;
  rejectFinish?: (input: Record<string, unknown>) => boolean;
  // `plugins/hook`의 답(`output`). 없으면 core가 그 route를 모르는 것과 같다.
  hook?: Record<string, unknown>;
  callInput?: Record<string, unknown>;
  schema?: z.ZodType;
}) {
  const finishes: { input: Record<string, unknown>; accepted: boolean }[] = [];
  const turnRecord = {
    turn: {
      id: "trn_00000000000000000000000000",
      session: "ses_00000000000000000000000000",
      input_message: "msg_00000000000000000000000000",
      state: "running",
      basis: "a".repeat(64),
      started_at: "2026-11-06T00:00:00.000Z",
      limits: { stall_ms: 300_000 },
      mode: "attended",
      elapsed: { active_ms: 0, stall_ms: 0, checkpoint_at: null },
      finished_at: null,
      outcome: null,
      result: null,
      failure: null,
      state_seq: "1",
    },
    as_of_seq: "1",
    next_cursor: null,
  };
  let ran = 0;
  const handled: unknown[] = [];
  const gated: unknown[] = [];
  const recordedInputs: unknown[] = [];
  const machine = (path: string, body: unknown) => {
    const input = (body as { input: Record<string, unknown> }).input;
    if (path === routePath(pluginsHook) && options.hook !== undefined) {
      return Promise.resolve(ok({ output: options.hook, applied: [] }));
    }
    if (options.failRequest === true && path === routePath(recordToolRequest)) {
      return Promise.resolve(
        err({ code: "unavailable", message: "disk full" }),
      );
    }
    if (path === routePath(turnRead)) return Promise.resolve(ok(turnRecord));
    if (path === routePath(finishToolCall)) {
      const rejected = options.rejectFinish?.(input) === true;
      finishes.push({ input, accepted: !rejected });
      return Promise.resolve(
        rejected
          ? err({ code: "invalid_input", message: "json too deep" })
          : ok({ tool_call: input["tool_call"], outcome: input["outcome"] }),
      );
    }
    // route마다 출력 schema가 달라 command 응답을 그 모양으로 낸다.
    return Promise.resolve(
      ok({
        tool_call: input["tool_call"] ?? input["id"],
        idempotency_key: input["tool_call"],
        decision: "allow",
      }),
    );
  };
  const probe = defineTool({
    name: "probe.read",
    description: "probe",
    effect: options.effect ?? "read",
    input: options.schema ?? z.strictObject({ path: z.string().optional() }),
    routes: [],
    gate: (input: unknown) =>
      ({ kind: "shell", command: JSON.stringify(input) }) as never,
    handler: (input: unknown) => {
      ran += 1;
      handled.push(input);
      return Promise.resolve(ok(options.result as never));
    },
  });
  const ports = createCorePorts({
    seat: {
      turn: "trn_00000000000000000000000000",
      session: "ses_00000000000000000000000000",
    },
    clock: { now: () => "2026-11-06T00:00:00.000Z", nowMs: () => 0 },
    ids: { newId: (prefix: string) => `${prefix}_00000000000000000000000001` },
    machine,
    blobs: {
      prepare: (purpose: string, bytes: Uint8Array) => {
        if (purpose === TURN_BLOB_PURPOSES.tool_call_input) {
          recordedInputs.push(JSON.parse(new TextDecoder().decode(bytes)));
        }
        return options.failOutputBlob === true &&
          purpose === TURN_BLOB_PURPOSES.tool_call_output
          ? Promise.resolve(err({ code: "unavailable", message: "busy" }))
          : Promise.resolve(
              ok({ hash: "h".repeat(64), size_bytes: bytes.length }),
            );
      },
    },
    redact: (text: string) => text,
    model: {},
    tools: {
      listed: [probe],
      context: () =>
        ({
          listed: [probe],
          gate: {
            check: (asked: unknown) => {
              gated.push(asked);
              return Promise.resolve(ok({ kind: "run" }));
            },
          },
          questions: { ask: () => Promise.resolve(ok([])) },
        }) as never,
    },
    events: { publish() {}, output() {} },
  } as never);
  const done = await ports.tools.attempt(
    {
      model_call: "mcl_00000000000000000000000001",
      key: "call_1",
      order: 0,
      name: "probe_read",
      input: options.callInput ?? {},
      attempt: 0,
      retry_of: null,
    },
    new AbortController().signal,
    { begin() {}, end() {} },
  );
  return { done, finishes, ran: () => ran, handled, gated, recordedInputs };
}

const success = (extra: Record<string, unknown> = {}) => ({
  status: "success" as const,
  summary: "ok",
  content: null,
  complete: true,
  source: null,
  continuation: null,
  pending: [],
  ...extra,
});

// 진입한 tool call의 행은 어떤 실패에도 finished로 닫힌다(ledger 정합). 끝나지 않은 행은 ACP 화면에 영원히
// 실행 중으로 남았다.
test("a tool call whose result blob cannot be stored is still finished as uncertain", async () => {
  const { done, finishes } = await attemptProbe({
    result: success(),
    failOutputBlob: true,
  });

  assert.equal(done.status, "uncertain");
  assert.equal(finishes.length, 1);
  assert.deepEqual(finishes[0].input["outcome"], {
    kind: "uncertain",
    code: "uncertain",
  });
});

// image.read(base64 5 MiB), web.fetch(긴 URL summary·256 KiB page), settings.get(깊이 25 schema)의 result는 core의
// finish 본문 한도에 걸려 거절됐고, 같은 입력의 retry도 거절돼 행 둘이 started로 남았다.
test("a result the finish route rejects is recorded in compact form and the call still succeeds", async () => {
  const deep = Array.from({ length: 20 }).reduce<unknown>(
    (inner) => ({ inner }),
    "leaf",
  );
  const { done, finishes } = await attemptProbe({
    result: success({
      summary: `fetched https://example.com/${"a".repeat(500)}`,
      content: {
        image: { media_type: "image/png", data_base64: "AAAA" },
        deep,
      },
    }),
    // 깊이 16과 summary 400자를 넘는 본문은 core가 invalid_input으로 거절한다.
    rejectFinish: (input) => {
      const result = input["result"] as { summary: string; content: unknown };
      return (
        result.summary.length > 400 ||
        JSON.stringify(result.content).includes("leaf")
      );
    },
  });

  assert.equal(done.status, "success");
  assert.equal(finishes.length, 2);
  assert.equal(finishes[1].accepted, true);
  assert.deepEqual(finishes[1].input["outcome"], {
    kind: "success",
    code: "ok",
  });
  const record = finishes[1].input["result"] as {
    summary: string;
    content: unknown;
  };
  assert.ok(record.summary.length <= 400);
  // 이미지는 개수만 남아 context 추정이 그대로다.
  assert.deepEqual(record.content, {
    image: { media_type: "image/png", data_base64: "" },
  });
});

// 기록 없이 돈 쓰기는 rewind 기록도 남지 않는다. 읽기는 기록을 못 해도 돈다.
test("a write tool call whose request cannot be recorded does not run but a read tool does", async () => {
  const write = await attemptProbe({
    result: success(),
    effect: "write",
    failRequest: true,
  });
  assert.equal(write.ran(), 0);
  assert.equal(write.done.status, "not_executed");
  assert.equal(write.done.code, "unrecorded");

  const read = await attemptProbe({ result: success(), failRequest: true });
  assert.equal(read.ran(), 1);
  assert.equal(read.done.status, "success");
});

test("a tool with an unrecordable definition returns an error without running", async () => {
  const attempt = await attemptProbe({
    result: success(),
    effect: "write",
    schema: z.strictObject({ path: z.custom<string>().optional() }),
  });
  assert.equal(attempt.done.status, "not_executed");
  assert.equal(attempt.done.code, "internal");
  assert.equal(attempt.ran(), 0);
});

// plugin hook는 더 막을 수만 있다. 막은 call은 handler도 Gate도 거치지 않고 not_executed로 닫히고, 고친 입력은 기록과 Gate와 실행이 모두 그
// 입력을 쓴다(hook이 허락해도 Gate는 그대로 묻는다).
test("a tool call a plugin hook denies does not run and one it changes reaches the gate and the handler with the changed input", async () => {
  const denied = await attemptProbe({
    result: success(),
    effect: "write",
    hook: { deny: "plugin p가 막았다: no" },
  });
  assert.equal(denied.ran(), 0);
  assert.equal(denied.gated.length, 0);
  assert.equal(denied.done.status, "not_executed");
  assert.equal(denied.done.code, "denied");
  assert.equal(denied.finishes.length, 1);
  assert.deepEqual(denied.finishes[0].input["outcome"], {
    kind: "not_executed",
    code: "denied",
  });

  const changed = await attemptProbe({
    result: success(),
    effect: "write",
    callInput: { path: "a" },
    hook: { input: { path: "b" } },
  });
  assert.equal(changed.done.status, "success");
  assert.deepEqual(changed.handled, [{ path: "b" }]);
  assert.deepEqual(changed.recordedInputs, [{ path: "b" }]);
  // hook 뒤에도 Gate가 그 입력으로 묻는다.
  assert.equal(changed.gated.length, 1);
  assert.match(JSON.stringify(changed.gated[0]), /\\"path\\":\\"b\\"/);
});

test("window 공유 모델 입력·출력·도구 입력 영속 blob에서 이미지·UI·ref를 분리하고 일반 도구는 유지한다", async () => {
  const preparedBlobs: Array<{ purpose: string; text: string }> = [];
  const invokedBodies: unknown[] = [];
  const windowClickTool = defineTool({
    name: "window.click_button",
    effect: "read",
    description: "click button",
    input: z.strictObject({ ref: z.string() }),
    routes: [],
    handler: async () =>
      ok({
        status: "success" as const,
        summary: "clicked",
        content: { invocation: { dispatched: true } },
        complete: true,
        source: null,
        continuation: null,
        pending: [],
      }),
  });
  const regularTool = defineTool({
    name: "demo.echo",
    effect: "read",
    description: "echo",
    input: z.strictObject({ text: z.string() }),
    routes: [],
    handler: async (input) =>
      ok({
        status: "success" as const,
        summary: input.text,
        content: { text: input.text },
        complete: true,
        source: null,
        continuation: null,
        pending: [],
      }),
  });
  const turnRecord = {
    turn: {
      id: "trn_00000000000000000000000000",
      session: "ses_00000000000000000000000000",
      input_message: "msg_00000000000000000000000000",
      state: "running",
      basis: "a".repeat(64),
      started_at: "2026-11-06T00:00:00.000Z",
      limits: { stall_ms: 300_000 },
      mode: "attended",
      elapsed: { active_ms: 0, stall_ms: 0, checkpoint_at: null },
      finished_at: null,
      outcome: null,
      result: null,
      failure: null,
      state_seq: "1",
    },
    as_of_seq: "1",
    next_cursor: null,
  };
  let seq = 0;
  let startedCall: unknown = null;
  let activeShareId: string | null = "nws_1";
  let onPrepareBlob: (() => Promise<void>) | null = null;
  const invokedGuards: Array<
    { allowLiveBody: () => Promise<boolean> } | undefined
  > = [];
  const ports = createCorePorts({
    seat: {
      turn: "trn_00000000000000000000000000",
      session: "ses_00000000000000000000000000",
    },
    agentHash: "a".repeat(64),
    clock: { now: () => "2026-11-06T00:00:00.000Z", nowMs: () => 100 },
    ids: {
      newId: (prefix: string) =>
        `${prefix}_${String((seq += 1)).padStart(26, "0")}`,
    },
    machine: (path: string, body: unknown) => {
      if (path === routePath(turnRead)) return Promise.resolve(ok(turnRecord));
      const input = (body as { input?: Record<string, unknown> })?.input ?? {};
      if (typeof input["call"] === "object" && input["call"] !== null) {
        startedCall = input["call"];
        return Promise.resolve(ok({ call: startedCall }));
      }
      if (typeof input["call"] === "string" && startedCall !== null) {
        return Promise.resolve(ok({ call: startedCall }));
      }
      return Promise.resolve(
        ok({
          tool_call: input["tool_call"] ?? input["id"],
          idempotency_key: input["tool_call"],
          decision: "allow",
        }),
      );
    },
    blobs: {
      prepare: async (purpose: string, bytes: Uint8Array) => {
        if (onPrepareBlob !== null) await onPrepareBlob();
        preparedBlobs.push({
          purpose,
          text: new TextDecoder().decode(bytes),
        });
        return ok({ hash: "a".repeat(64), size_bytes: bytes.length });
      },
    },
    redact: (text: string) => text,
    model: {
      call: {
        provider: "pvd_00000000000000000000000001",
        name: "fake-1",
        protocol: "openai-responses",
        credential_revision: 1,
        option_values: { requested: {}, applied: {} },
        limits: {
          context_limit: 100_000,
          input_limit: 50_000,
          output_limit: 4_000,
          supports_tools: true,
        },
        catalog_basis: {},
        price_basis: null,
        billing_route: "api",
      },
      endpoint: "http://fake",
      usageRevision: "1",
      invoke: (req: unknown) => {
        invokedBodies.push(req);
        invokedGuards.push(
          (
            req as {
              ephemeralBodyGuard?: { allowLiveBody: () => Promise<boolean> };
            }
          ).ephemeralBodyGuard,
        );
        return Promise.resolve(
          ok({
            outcome: {
              kind: "complete",
              code: null,
              retry_at: null,
              finish_reason: "tool_calls",
              http_status: 200,
              provider_code: null,
            },
            text: "checking window",
            toolCalls: [
              {
                key: "tc_win",
                name: "window_click_button",
                args: '{"ref":"wref_secret_live_1"}',
              },
              {
                key: "tc_reg",
                name: "demo_echo",
                args: '{"text":"keep_regular_arg"}',
              },
            ],
            usage: {
              definition_revision: "1",
              input: 10,
              output: 5,
              cache_read: null,
              cache_write: null,
              reasoning: null,
              cache_in_input: null,
              reasoning_in_output: null,
            },
            durationMs: 10,
            firstOutputMs: 5,
          }),
        );
      },
    },
    turnInputs: {
      settled: () => Promise.resolve(ok(undefined)),
    },
    tools: {
      listed: [windowClickTool, regularTool],
      context: () =>
        ({
          listed: [windowClickTool, regularTool],
          core: () =>
            Promise.resolve(
              ok({
                share:
                  activeShareId !== null
                    ? {
                        share_id: activeShareId,
                        session: "ses_00000000000000000000000000",
                        message: "msg_00000000000000000000000000",
                        turn: "trn_00000000000000000000000000",
                        state: "active",
                        app_name: "Demo",
                        process_name: "Demo",
                        title: "Demo",
                        invoked: false,
                      }
                    : null,
              }),
            ),
          gate: { check: () => Promise.resolve(ok({ kind: "run" })) },
          questions: { ask: () => Promise.resolve(ok([])) },
        }) as never,
    },
    events: { publish() {}, output() {} },
  } as never);

  const callRes = await ports.model.call(
    {
      prompt: {
        basis: {},
        diff: null,
        cache_boundaries: [],
        input_budget: 100,
        measured_tokens: null,
      },
      body: {
        messages: [
          { role: "user", content: "LIVE_SHARED_WINDOW_PNG_AND_TITLE" },
        ],
      },
      persistedBody: {
        messages: [{ role: "user", content: "[machine] sanitized_body_only" }],
      },
      windowShareGrantId: "nws_1",
      applied: [],
      kind: "initial",
      retry_of: null,
    } as never,
    new AbortController().signal,
  );
  assert.equal(
    callRes.ok,
    true,
    callRes.ok ? "" : `${callRes.error.code}: ${callRes.error.message}`,
  );
  // 실제 모델 호출은 활성 공유 원본과 grant에 묶인 ephemeralBodyGuard를 받고, model_call_input 영속 blob에는 persistedBody만 저장된다.
  assert.ok(
    JSON.stringify(invokedBodies[0]).includes(
      "LIVE_SHARED_WINDOW_PNG_AND_TITLE",
    ),
  );
  const firstGuard = invokedGuards[0];
  assert.ok(firstGuard !== undefined);
  assert.equal(await firstGuard.allowLiveBody(), true);
  // 다른 grant(nws_2)로 교체되면 원래 nws_1 grant용 guard는 즉시 false를 반환한다.
  activeShareId = "nws_2";
  assert.equal(await firstGuard.allowLiveBody(), false);
  activeShareId = "nws_1";
  const inputBlob = preparedBlobs.find(
    (b) => b.purpose === TURN_BLOB_PURPOSES.model_call_input,
  );
  assert.ok(inputBlob);
  assert.ok(!inputBlob.text.includes("LIVE_SHARED_WINDOW_PNG_AND_TITLE"));
  assert.ok(inputBlob.text.includes("sanitized_body_only"));

  // model_call_output 영속 blob에서는 window 도구 ref만 제거되고 일반 도구 인자는 보존된다.
  const outputBlob = preparedBlobs.find(
    (b) => b.purpose === TURN_BLOB_PURPOSES.model_call_output,
  );
  assert.ok(outputBlob);
  assert.ok(!outputBlob.text.includes("wref_secret_live_1"));
  assert.ok(outputBlob.text.includes("keep_regular_arg"));
  // 라이브 반환 toolCalls는 현재 turn 실행을 위해 원래 args를 유지한다.
  if (callRes.ok) {
    assert.equal(
      callRes.value.toolCalls[0]?.args,
      '{"ref":"wref_secret_live_1"}',
    );
  }

  // tool_call_input 영속 blob에서도 window.click_button의 ref는 저장되지 않고 일반 도구는 저장된다.
  const pause = { begin() {}, end() {} };
  await ports.tools.attempt(
    {
      model_call: "mcl_00000000000000000000000001",
      key: "tc_win",
      order: 0,
      name: "window_click_button",
      input: { ref: "wref_secret_live_1" },
      retry_of: null,
      attempt: 0,
    },
    new AbortController().signal,
    pause,
  );
  await ports.tools.attempt(
    {
      model_call: "mcl_00000000000000000000000001",
      key: "tc_reg",
      order: 1,
      name: "demo_echo",
      input: { text: "keep_regular_input" },
      retry_of: null,
      attempt: 0,
    },
    new AbortController().signal,
    pause,
  );
  const toolInputBlobs = preparedBlobs.filter(
    (b) => b.purpose === TURN_BLOB_PURPOSES.tool_call_input,
  );
  assert.equal(toolInputBlobs.length, 2);
  assert.ok(!toolInputBlobs[0]?.text.includes("wref_secret_live_1"));
  assert.ok(toolInputBlobs[1]?.text.includes("keep_regular_input"));

  // 비동기 입력 준비(blobs.prepare) 대기 중 공유가 해제되면 provider 전송 직전 재검증으로 비원본 본문만 전송된다.
  let releasePrep!: () => void;
  const prepGate = new Promise<void>((resolve) => {
    releasePrep = resolve;
  });
  onPrepareBlob = async () => {
    await prepGate;
  };
  const revokedCallP = ports.model.call(
    {
      prompt: {
        basis: {},
        diff: null,
        cache_boundaries: [],
        input_budget: 100,
        measured_tokens: null,
      },
      body: {
        messages: [
          { role: "user", content: "LIVE_SHARED_WINDOW_PNG_AND_TITLE" },
        ],
      },
      persistedBody: {
        messages: [{ role: "user", content: "[machine] sanitized_body_only" }],
      },
      windowShareGrantId: "nws_1",
      applied: [],
      kind: "retry",
      retry_of: "mcl_00000000000000000000000001",
    } as never,
    new AbortController().signal,
  );
  // 대기 도중 공유가 해제된 뒤 준비를 풀어준다.
  activeShareId = null;
  releasePrep();
  onPrepareBlob = null;
  const revokedRes = await revokedCallP;
  assert.equal(revokedRes.ok, true);
  assert.equal(invokedBodies.length, 2);
  const secondInvokedJson = JSON.stringify(invokedBodies[1]);
  assert.ok(!secondInvokedJson.includes("LIVE_SHARED_WINDOW_PNG_AND_TITLE"));
  assert.ok(secondInvokedJson.includes("sanitized_body_only"));

  // 공유가 활성이더라도 준비 도중 signal이 취소됐으면 원본 본문을 전송하지 않는다.
  activeShareId = "nws_1";
  const abortedController = new AbortController();
  abortedController.abort();
  await ports.model.call(
    {
      prompt: {
        basis: {},
        diff: null,
        cache_boundaries: [],
        input_budget: 100,
        measured_tokens: null,
      },
      body: {
        messages: [
          { role: "user", content: "LIVE_SHARED_WINDOW_PNG_AND_TITLE" },
        ],
      },
      persistedBody: {
        messages: [{ role: "user", content: "[machine] sanitized_body_only" }],
      },
      windowShareGrantId: "nws_1",
      applied: [],
      kind: "retry",
      retry_of: "mcl_00000000000000000000000001",
    } as never,
    abortedController.signal,
  );
  assert.equal(invokedBodies.length, 3);
  const thirdInvokedJson = JSON.stringify(invokedBodies[2]);
  assert.ok(!thirdInvokedJson.includes("LIVE_SHARED_WINDOW_PNG_AND_TITLE"));
  assert.ok(thirdInvokedJson.includes("sanitized_body_only"));
});
