import assert from "node:assert/strict";
import { test } from "node:test";
import { err, ok } from "../../../base/mod.ts";
import { WINDOW_TOOLS } from "../tools/bundles/window.ts";
import { executeToolCall } from "../tools/work.ts";
import { responsesPacker } from "../models/binding.ts";
import {
  createAuthTransport,
  createFetchTransport,
  createInvokeModelCall,
} from "../providers/mod.ts";
import { createCorePorts } from "./core-ports.ts";
import type { HistoryPart, HistoryMessage } from "../prompt-assembly/mod.ts";
import {
  EPHEMERAL_WINDOW_RESULT,
  historyResultParts,
  type WindowSources,
  ephemeralWindowPersistedInput,
  ephemeralWindowPersistedResult,
  OMITTED_RESULT,
  omitOldImages,
  omitOldToolResults,
  sanitizeEphemeralToolCalls,
  sanitizeEphemeralWindowHistory,
} from "./history.ts";
import { TurnLimiter } from "./limits.ts";
import type { TurnPorts } from "./ports.ts";
import { type LoopState, runTurn } from "./turn.ts";

// n번 tool 호출이 각각 이미지 하나를 낸 history다.
function historyWith(images: number): HistoryMessage[] {
  const history: HistoryMessage[] = [];
  for (let i = 0; i < images; i++) {
    history.push(
      {
        role: "assistant",
        parts: [{ kind: "tool_use", id: `t${i}`, name: "read", input: {} }],
      },
      {
        role: "user",
        parts: [
          { kind: "tool_result", id: `t${i}`, text: `r${i}` },
          {
            kind: "tool_result_image",
            id: `t${i}`,
            media_type: "image/png",
            data_base64: `img${i}`,
          },
        ],
      },
    );
  }
  return history;
}

test("이미지 base64 합계가 상한을 넘으면 오래된 것부터 빠지고 짝 글에 표시가 붙는다", () => {
  for (const count of [0, 2, 3, 5]) {
    const input = historyWith(count);
    const before = structuredClone(input);
    const out = omitOldImages(input, 8);
    assert.deepStrictEqual(input, before);

    const omitted = Math.max(0, count - 2);
    const parts = out.flatMap((m) => m.parts);
    const images = parts.filter((p) => p.kind === "tool_result_image");
    assert.deepStrictEqual(
      images.map((p) => p.id),
      Array.from({ length: count - omitted }, (_, i) => `t${omitted + i}`),
    );
    for (let i = 0; i < count; i++) {
      assert.deepStrictEqual(
        parts.filter((p) => p.kind === "tool_use" && p.id === `t${i}`).length,
        1,
      );
      assert.deepStrictEqual(
        parts.filter(
          (p) =>
            p.kind === "tool_result" &&
            p.id === `t${i}` &&
            p.text === (i < omitted ? `r${i}\n[image omitted]` : `r${i}`),
        ).length,
        1,
      );
    }
  }
});

// 요청 body가 blob 상한을 넘으면 그 session의 뒤 turn이 모두 실패한다. 사람이 보낸 이미지도 같은 상한으로 센다.
test("사람이 보낸 이미지도 합계가 상한을 넘으면 오래된 것이 자리에서 고정 글이 되고 tool 이미지와 함께 센다", () => {
  const user = (data: string): HistoryMessage => ({
    role: "user",
    parts: [
      { kind: "text", text: "head" },
      { kind: "image", media_type: "image/png", data_base64: data },
      { kind: "text", text: "tail" },
    ],
  });
  const input = [user("aaaa"), ...historyWith(1), user("bbbb")];
  const out = omitOldImages(input, 8);
  assert.deepStrictEqual(out[0].parts, [
    { kind: "text", text: "head" },
    { kind: "text", text: "[image]" },
    { kind: "text", text: "tail" },
  ]);
  // 새 두 개(tool 결과 img0 4자와 user bbbb 4자)는 상한 안이다.
  assert.deepStrictEqual(out[2].parts[1].kind, "tool_result_image");
  assert.deepStrictEqual(out[3].parts[1].kind, "image");
  assert.deepStrictEqual(omitOldImages(input, 100), input);
});

// tool 묶음 n개. 각 결과 본문은 약 1,000 token이고 t1은 skill 본문이다.
function batches(count: number): HistoryMessage[] {
  const history: HistoryMessage[] = [];
  for (let i = 0; i < count; i++) {
    const name = i === 1 ? "skill_read" : "file_read";
    history.push(
      {
        role: "assistant",
        parts: [{ kind: "tool_use", id: `t${i}`, name, input: {} }],
      },
      {
        role: "user",
        parts: [{ kind: "tool_result", id: `t${i}`, text: "x".repeat(3000) }],
      },
    );
  }
  return history;
}

test("오래된 tool 결과를 줄여도 짝은 남고, 최근 두 묶음과 skill 본문은 그대로이고, 같은 입력은 같은 결과다", () => {
  const input = batches(6);
  const before = structuredClone(input);
  const first = omitOldToolResults(input, 1_000_000);
  assert.deepStrictEqual(input, before);
  assert.deepStrictEqual(omitOldToolResults(input, 1_000_000), first);

  const results = first.history.flatMap((m) =>
    m.parts.filter((p) => p.kind === "tool_result"),
  );
  assert.deepStrictEqual(
    results.map((p) => (p.text === OMITTED_RESULT ? "omitted" : p.id)),
    ["omitted", "t1", "omitted", "omitted", "t4", "t5"],
  );
  for (let i = 0; i < 6; i++) {
    const parts = first.history.flatMap((m) => m.parts);
    assert.ok(parts.some((p) => p.kind === "tool_use" && p.id === `t${i}`));
    assert.ok(parts.some((p) => p.kind === "tool_result" && p.id === `t${i}`));
  }

  // 필요한 만큼만, 오래된 것부터 줄인다. 이미 줄인 것은 다시 세지 않는다.
  const one = omitOldToolResults(input, 500);
  assert.deepStrictEqual(
    one.history
      .flatMap((m) => m.parts)
      .flatMap((p) =>
        p.kind === "tool_result" && p.text === OMITTED_RESULT ? [p.id] : [],
      ),
    ["t0"],
  );
  assert.deepStrictEqual(omitOldToolResults(one.history, 0).freed, 0);
  assert.deepStrictEqual(omitOldToolResults(first.history, 1_000_000).freed, 0);
});

test("공유 창 관찰·실행 결과는 영속 이력·blob에서 이미지·제목·버튼이 제거되고 일반 도구와 tool 짝은 보존된다", () => {
  const history: HistoryMessage[] = [
    {
      role: "assistant",
      parts: [
        { kind: "tool_use", id: "w1", name: "window.observe", input: {} },
        {
          kind: "tool_use",
          id: "f1",
          name: "file.read",
          input: { path: "readme.md" },
        },
      ],
    },
    {
      role: "user",
      parts: [
        {
          kind: "tool_result",
          id: "w1",
          text: '{"window_title":"Secret App","buttons":[{"ref":"wref_1","name":"Transfer"}]}',
        },
        {
          kind: "tool_result_image",
          id: "w1",
          media_type: "image/png",
          data_base64: "SECRET_PNG_BYTES",
        },
        { kind: "tool_result", id: "f1", text: '{"content":"normal file"}' },
        {
          kind: "tool_result_image",
          id: "f1",
          media_type: "image/png",
          data_base64: "NORMAL_IMG",
        },
      ],
    },
    {
      role: "assistant",
      parts: [
        {
          kind: "tool_use",
          id: "w2",
          name: "window_click_button",
          input: { ref: "wref_1" },
        },
      ],
    },
    {
      role: "user",
      parts: [
        {
          kind: "tool_result",
          id: "w2",
          text: '{"window_title":"Secret App After"}',
        },
        {
          kind: "tool_result_image",
          id: "w2",
          media_type: "image/png",
          data_base64: "SECRET_AFTER_PNG",
        },
      ],
    },
  ];

  const before = structuredClone(history);
  const sanitized = sanitizeEphemeralWindowHistory(history);
  assert.deepStrictEqual(history, before);

  const serialized = JSON.stringify(sanitized);
  assert.ok(!serialized.includes("SECRET_PNG_BYTES"));
  assert.ok(!serialized.includes("SECRET_AFTER_PNG"));
  assert.ok(!serialized.includes("Secret App"));
  assert.ok(!serialized.includes("Transfer"));
  // window 도구의 ref 입력도 영속 이력에서 제거된다.
  assert.ok(!serialized.includes("wref_1"));
  // 일반 도구 결과·입력·이미지 및 모든 tool_use/tool_result 짝은 그대로 유지된다.
  assert.ok(serialized.includes("readme.md"));
  assert.ok(serialized.includes("normal file"));
  assert.ok(serialized.includes("NORMAL_IMG"));
  const assistantParts = sanitized.flatMap((m) =>
    m.role === "assistant" ? m.parts : [],
  );
  const w2Use = assistantParts.find(
    (p) => p.kind === "tool_use" && p.id === "w2",
  );
  assert.ok(w2Use !== undefined && w2Use.kind === "tool_use");
  assert.deepStrictEqual(w2Use.input, {});

  assert.deepStrictEqual(
    ephemeralWindowPersistedInput("window.click_button", { ref: "wref_1" }),
    {},
  );
  assert.deepStrictEqual(
    ephemeralWindowPersistedInput("file.read", { path: "readme.md" }),
    { path: "readme.md" },
  );
  assert.deepStrictEqual(
    sanitizeEphemeralToolCalls([
      { id: "c1", name: "window_click_button", args: '{"ref":"wref_1"}' },
      { id: "c2", name: "file_read", args: '{"path":"a.txt"}' },
    ]),
    [
      { id: "c1", name: "window_click_button", args: "{}" },
      { id: "c2", name: "file_read", args: '{"path":"a.txt"}' },
    ],
  );
  const userParts = sanitized.flatMap((m) =>
    m.role === "user" ? m.parts : [],
  );
  assert.ok(
    userParts.some(
      (p) =>
        p.kind === "tool_result" &&
        p.id === "w1" &&
        p.text === EPHEMERAL_WINDOW_RESULT,
    ),
  );
  assert.ok(
    userParts.some(
      (p) =>
        p.kind === "tool_result" &&
        p.id === "w2" &&
        p.text === EPHEMERAL_WINDOW_RESULT,
    ),
  );
  assert.strictEqual(
    userParts.filter((p) => p.kind === "tool_result_image").length,
    1,
  );

  // tool_call_output/ledger 영속 기록용 결과도 원본 이미지·제목·버튼을 담지 않는다.
  const persisted = ephemeralWindowPersistedResult("window.observe", {
    status: "success",
    summary: 'Observed "Secret App"',
    content: {
      window_title: "Secret App",
      buttons: [{ ref: "wref_1", name: "Transfer" }],
      image: { media_type: "image/png", data_base64: "SECRET_PNG_BYTES" },
    },
    complete: true,
    source: null,
    continuation: null,
    pending: [],
  });
  const persistedJson = JSON.stringify(persisted);
  assert.ok(!persistedJson.includes("SECRET_PNG_BYTES"));
  assert.ok(!persistedJson.includes("Secret App"));
  assert.ok(!persistedJson.includes("Transfer"));
});

test("창 원본은 발급된 짝과 현재 공유가 같을 때만 인증·401 갱신·연속 retry를 거쳐 송신된다", async () => {
  const sentBodies: string[] = [];
  const blobs: string[] = [];
  const grant = "nws_grant_1";
  let activeGrant: string | null = grant;
  let lookupUnavailable = false;
  let statuses: number[] = [];
  let duringAuth = (_refresh: boolean) => {};
  const clock = {
    now: () => "2026-12-12T00:00:00.000Z",
    nowMs: () => 1_700_000_000_000,
  };
  const transport = createAuthTransport({
    attach: {
      async send(_input, transmit, options) {
        await Promise.resolve();
        duringAuth(options?.refresh === true);
        return transmit("synthetic");
      },
    },
    context: {} as never,
    use: {
      name: "provider.test",
      destination: { kind: "https", origin: "https://provider.test" },
    },
    operation: "model.call",
    headerName: "authorization",
    kind: "bearer",
    transport: createFetchTransport(async (_url, init) => {
      sentBodies.push(String(init?.body));
      const status = statuses.shift() ?? 200;
      if (status !== 200) return new Response("{}", { status });
      return new Response(
        'data: {"type":"response.output_text.delta","delta":"done"}\n\ndata: {"type":"response.completed","response":{"status":"completed"}}\n\n',
        { headers: { "content-type": "text/event-stream" } },
      );
    }),
  });
  let seq = 0;
  const seat = {
    session: "ses_00000000000000000000000000",
    turn: "trn_00000000000000000000000000",
  };
  const core = createCorePorts({
    seat,
    clock,
    agentHash: "a".repeat(64),
    ids: {
      newId: (prefix: string) => prefix + "_" + String(++seq).padStart(26, "0"),
    },
    machine: async (_path: string, body: { input: { call: unknown } }) =>
      ok({ call: body.input.call }),
    blobs: {
      prepare: async (_purpose: string, bytes: Uint8Array) => {
        blobs.push(new TextDecoder().decode(bytes));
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
          context_limit: 100000,
          input_limit: 50000,
          output_limit: 4000,
          supports_tools: true,
        },
        catalog_basis: {},
        price_basis: null,
        billing_route: "api",
      },
      usageRevision: "1",
      endpoint: "https://provider.test/v1",
      pack: responsesPacker({ model: "fake-1", maxTokens: 4000, images: true }),
      available: async () => true,
      invoke: createInvokeModelCall({
        transport,
        nowMs: clock.nowMs,
        at: (ms) => new Date(ms).toISOString(),
      }),
    },
    tools: {
      listed: [],
      context: () => ({
        core: async () =>
          lookupUnavailable
            ? err({ code: "unavailable", message: "busy" })
            : ok({
                share:
                  activeGrant === null
                    ? null
                    : {
                        ...seat,
                        share_id: activeGrant,
                        state: "active",
                        message: "msg_00000000000000000000000000",
                        app_name: "Demo",
                        process_name: "Demo",
                        title: "Demo",
                        invoked: false,
                      },
              }),
      }),
    },
    events: { publish() {}, output() {} },
  } as never);
  const ports: TurnPorts = {
    stop: async () => ({ stopped: false }),
    inputs: async () =>
      ok({
        request: [{ kind: "text", text: "click after checking" }],
        steering: [],
      }),
    context: async () =>
      ok({
        prompt: {
          workspace_kind_prompt: "test",
          tools: [],
          instructions: {
            global: "",
            home: "",
            project: "",
            app: "",
            agent: "",
            files: {},
          },
          memory: { global: "", workspace: "", agent: "" },
          skills: [],
          workspace: { text: "", agents: [] },
          limits: {
            context_limit: 100_000,
            input_limit: 50_000,
            output_limit: 4_000,
          },
          reserved_output: 4_000,
        },
        session: { compaction: null, messages: [] },
        notices: [],
        keep() {},
      }),
    model: core.model,
    tools: {
      info: () => undefined,
      names: () => [],
      attempt: async () => {
        throw new Error("unused");
      },
      close: async () => {
        throw new Error("unused");
      },
    },
    checkpoint: async () => {},
    answer: async () => ok(undefined),
    finish: async () => ok({ finished: true }),
    windowShareGrant: core.windowShareGrant,
  };

  async function issue(
    shareId: string | null,
    invalid?: string,
    bytes = "LIVE_PNG_SECRET",
  ) {
    const { result } = await executeToolCall(
      {
        ...seat,
        listed: WINDOW_TOOLS,
        core: async () =>
          ok({
            ...(shareId === null ? {} : { share_id: shareId }),
            observation_id:
              (invalid === "wrong observation" ? "nws_other" : shareId) +
              ":obs:1",
            app_name: "Demo",
            window_title: "Live Secret Window",
            buttons: [
              {
                ref:
                  "wref_" +
                  (invalid === "wrong button" ? "nws_other" : shareId) +
                  "_1_0",
                name: "Approve",
              },
            ],
            non_invokable_button_count: 0,
            image: { media_type: "image/png", data_base64: bytes },
          }),
      } as never,
      "window_observe",
      {},
    );
    return result;
  }
  async function observe(
    sources: WindowSources,
    key: string,
    shareId: string | null,
    invalid?: string,
  ) {
    const result = await issue(shareId, invalid);
    return historyResultParts(
      {
        key,
        name: "window_observe",
        status: result.status,
        code: "ok",
        result: invalid === "reconstructed" ? structuredClone(result) : result,
      },
      sources,
    );
  }
  const makeState = async (sources: WindowSources): Promise<LoopState> => ({
    windowSources: sources,
    deps: {
      clock,
      timeZone: "UTC",
      wait: async () => "elapsed",
      random: () => 0.5,
      ports,
    },
    input: {
      ...seat,
      limits: { stall_ms: 60_000 },
      elapsed: { active_ms: 0, stall_ms: 0, checkpoint_at: null },
      attempts: 0,
    },
    limiter: new TurnLimiter({
      limits: { stall_ms: 60_000 },
      elapsed: { active_ms: 0, stall_ms: 0, checkpoint_at: null },
      attempts: 0,
      nowMs: clock.nowMs,
    }),
    pause: { begin() {}, end() {} },
    control: new AbortController(),
    flags: { stop: null, providerRevoked: false },
    modelCalls: new Set(),
    history: [
      {
        role: "assistant",
        parts: [
          { kind: "tool_use", id: "w1", name: "window.observe", input: {} },
          {
            kind: "tool_use",
            id: "f1",
            name: "file.read",
            input: { path: "note.txt" },
          },
        ],
      },
      {
        role: "user",
        parts: [
          ...(await observe(sources, "w1", grant)),
          {
            kind: "image",
            media_type: "image/png",
            data_base64: "USER_ATTACHMENT",
          },
          {
            kind: "tool_result_image",
            id: "f1",
            media_type: "image/png",
            data_base64: "ORDINARY_IMAGE",
          },
          { kind: "tool_result", id: "f1", text: '{"content":"general note"}' },
        ],
      },
    ],
    dated: true,
    closing: null,
    partialRun: 0,
    partialFailure: null,
    emptyRun: 0,
    repeat: null,
    anchor: null,
    sessionTokens: null,
    opening: null,
    overflowRecoveries: 0,
    dropImages: false,
    midTurnCompactions: 0,
    compactNext: false,
    facts: { changes: [], unexecuted: [], unknown_effects: [] },
  });

  async function check(state: LoopState, expected: boolean[]) {
    sentBodies.length = 0;
    blobs.length = 0;
    await runTurn(state);
    assert.equal(sentBodies.length, expected.length);
    for (const [i, body] of sentBodies.entries()) {
      for (const marker of [
        "LIVE_PNG_SECRET",
        "Live Secret Window",
        "wref_nws_grant_1_1_0",
      ]) {
        assert.equal(body.includes(marker), expected[i], marker + " #" + i);
        assert.ok(!blobs.some((blob) => blob.includes(marker)));
      }
      for (const kept of [
        "general note",
        "USER_ATTACHMENT",
        "ORDINARY_IMAGE",
        "note.txt",
      ])
        assert.ok(body.includes(kept));
    }
  }

  // 같은 grant의 다른 관찰도 이번 결과의 이미지나 버튼을 대신할 수 없다.
  for (const other of [grant, "nws_other"]) {
    const donor = await issue(other, undefined, "FOREIGN_BYTES");
    const { image } = donor.content as { image: { data_base64: string } };
    for (const change of ["image", "bytes", "button", "ref"]) {
      const result = await issue(grant);
      const original = result.content as {
        image: { data_base64: string };
        buttons: { name: string; ref: string }[];
      };
      function replace(content: typeof original) {
        if (change === "image") content.image = image;
        if (change === "bytes") content.image.data_base64 = image.data_base64;
        if (change === "button") content.buttons[0]!.name = "FOREIGN_BUTTON";
        if (change === "ref")
          content.buttons[0]!.ref = "wref_" + other + "_1_9";
      }
      assert.throws(() => replace(original), TypeError);
      const copy = structuredClone(original);
      replace(copy);
      const modified = { ...result, content: copy };
      const shallow = Object.freeze(structuredClone(modified));
      const reconstructed = { ...shallow };
      for (const symbol of Object.getOwnPropertySymbols(result)) {
        Object.defineProperty(reconstructed, symbol, {
          value: Object.freeze({ grant, original: shallow }),
        });
      }
      for (const candidate of [result, modified, reconstructed]) {
        const intact = candidate === result;
        const sources: WindowSources = new WeakMap();
        const state = await makeState(sources);
        const parts = historyResultParts(
          {
            key: "w2",
            name: "window_observe",
            status: result.status,
            code: "ok",
            result: candidate,
          },
          sources,
        );
        state.history.push(
          {
            role: "assistant",
            parts: [
              { kind: "tool_use", id: "w2", name: "window.observe", input: {} },
            ],
          },
          { role: "user", parts },
        );
        await check(state, [intact]);
        if (intact)
          assert.equal(sentBodies[0]!.split("LIVE_PNG_SECRET").length, 3);
        for (const body of [...sentBodies, ...blobs])
          assert.doesNotMatch(
            body,
            /FOREIGN_BYTES|FOREIGN_BUTTON|wref_\w+_1_9/,
          );
      }
    }
  }
  for (const invalid of [
    "reconstructed",
    "wrong button",
    "wrong observation",
    "missing",
    "malformed",
    "placeholder",
    "omitted",
    "orphan",
    "mixed",
    "copied",
    "foreign image",
  ]) {
    const sources: WindowSources = new WeakMap();
    const state = await makeState(sources);
    const second = await observe(
      sources,
      "w2",
      invalid === "missing" ? null : invalid === "mixed" ? "nws_other" : grant,
      invalid,
    );
    let parts: HistoryPart[] = second;
    if (
      invalid === "malformed" ||
      invalid === "placeholder" ||
      invalid === "omitted"
    ) {
      parts = [
        {
          kind: "tool_result",
          id: "w2",
          text:
            invalid === "placeholder"
              ? EPHEMERAL_WINDOW_RESULT
              : invalid === "omitted"
                ? OMITTED_RESULT
                : '{"share_id":"nws_grant_1" broken',
        },
        second[1]!,
      ];
    }
    if (invalid === "copied") parts = structuredClone(second);
    if (invalid === "foreign image")
      parts = [second[0]!, (await observe(sources, "w2", grant))[1]!];
    if (invalid === "orphan") parts = [second[1]!];
    else
      state.history.push({
        role: "assistant",
        parts: [
          { kind: "tool_use", id: "w2", name: "window.observe", input: {} },
        ],
      });
    state.history.push({ role: "user", parts });
    await check(state, [false]);
  }
  for (const replacement of [null, "nws_other"]) {
    activeGrant = replacement;
    await check(await makeState(new WeakMap()), [false]);
    activeGrant = grant;
    duringAuth = () => {
      activeGrant = replacement;
    };
    await check(await makeState(new WeakMap()), [false]);
    activeGrant = grant;
    statuses = [401, 503, 503, 200];
    duringAuth = (refresh) => {
      activeGrant = refresh ? replacement : grant;
    };
    await check(await makeState(new WeakMap()), [true, false, false, false]);
    duringAuth = () => {};
  }
  let authCount = 0;
  duringAuth = () => {
    lookupUnavailable = ++authCount === 1;
  };
  statuses = [503, 200];
  await check(await makeState(new WeakMap()), [false, false]);
  duringAuth = () => {};
  lookupUnavailable = false;
  statuses = [401, 503, 503, 200];
  await check(await makeState(new WeakMap()), [true, true, true, true]);
});
