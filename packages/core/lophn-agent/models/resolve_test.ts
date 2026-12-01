import assert from "node:assert/strict";
import { test } from "node:test";
import { err, ok } from "../../../base/mod.ts";
import { routePath } from "../../../protocol/base/mod.ts";
import {
  providerRead,
  type ProviderRecord,
  userModelInfoRead,
} from "../../../protocol/lophn-agent/mod.ts";
import { builtinProviderDefinition } from "../providers/definitions.ts";
import { bundledSnapshot } from "./snapshot-catalog.ts";
import { createModelResolver } from "./resolve.ts";

type Account = {
  kind: "none" | "oauth";
  reported_models: string[] | null;
  reported_model_limits?: ProviderRecord["credential"]["reported_model_limits"];
};

function resolverFor(
  definitionKey: string,
  account: Account = { kind: "none", reported_models: null },
) {
  // 구독 OAuth provider는 내장 ChatGPT 정의를 쓴다(record 모양 검사가 oauth 정의를 요구한다).
  const subscription =
    account.kind === "oauth" ? builtinProviderDefinition("openai") : null;
  if (subscription && !subscription.ok) throw new Error("no openai definition");
  const provider: ProviderRecord = {
    id: "pvd_00000000000000000000000000",
    name: "mine",
    definition: subscription?.ok
      ? subscription.value
      : {
          key: definitionKey,
          display_name: definitionKey,
          protocols: ["openai-chat-completions"],
          auth_kinds: ["none"],
          models_endpoint: null,
          oauth: null,
          revision: "test",
        },
    endpoint: subscription
      ? "https://chatgpt.example/v1"
      : "http://127.0.0.1:1",
    protocol: subscription
      ? subscription.value.protocols[0]
      : "openai-chat-completions",
    credential: {
      id: "crd_00000000000000000000000000",
      active: true,
      kind: account.kind,
      secret_ref: account.kind === "oauth" ? ({ name: "sub" } as never) : null,
      label: null,
      key_hint: null,
      revision: 1,
      state: "available",
      unavailable_reason: null,
      until: null,
      expires_at: null,
      logged_in_at: null,
      refreshed_at: null,
      model_blocks: [],
      reported_models: account.reported_models,
      ...(account.reported_model_limits === undefined
        ? {}
        : { reported_model_limits: account.reported_model_limits }),
      account: null,
    },
    credentials: [
      {
        id: "crd_00000000000000000000000000",
        active: true,
        kind: account.kind,
        secret_ref:
          account.kind === "oauth" ? ({ name: "sub" } as never) : null,
        label: null,
        key_hint: null,
        revision: 1,
        state: "available",
        unavailable_reason: null,
        until: null,
        expires_at: null,
        logged_in_at: null,
        refreshed_at: null,
        model_blocks: [],
        reported_models: account.reported_models,
        ...(account.reported_model_limits === undefined
          ? {}
          : { reported_model_limits: account.reported_model_limits }),
        account: null,
      },
    ],
    revision: 1,
  };
  return createModelResolver({
    machine: (path) =>
      Promise.resolve(
        path === routePath(providerRead)
          ? ok({ provider, as_of_seq: "0", next_cursor: null })
          : path === routePath(userModelInfoRead)
            ? ok({ seq: "0", items: [], as_of_seq: "0", next_cursor: null })
            : err({ code: "not_found", message: path }),
      ),
    attach: {} as never,
    catalog: () => Promise.resolve(ok(bundledSnapshot.entries)),
  });
}

const choice = (model_name: string) => ({
  provider: "pvd_00000000000000000000000000",
  model_name,
  option_values: {},
});

// 직접 적은 이름은 provider가 알려 준 목록이 찾기용일 때 받고 기본 한계로 돈다. 구독 계정의 허락 목록만
// 그 밖의 이름을 거절한다. 이 규칙이 틀리면 사람이 적은 model이 막히거나 계정이 못 쓰는 model로 turn이 간다.
test("직접 적은 이름은 받고, 구독 OAuth 계정의 허락 목록 밖 이름만 거절한다", async () => {
  const cases: {
    definition: string;
    account: Account;
    name: string;
    accepted: boolean;
    // 직접 적은 이름은 어느 목록에도 없으면 미확인으로 기록한다.
    listed?: "provider_list" | "unknown";
  }[] = [
    // catalog만 있는 provider의 catalog 밖 이름
    {
      definition: "anthropic",
      account: { kind: "none", reported_models: null },
      name: "claude-typed",
      accepted: true,
      listed: "unknown",
    },
    // custom provider가 알려 준 목록 밖 이름
    {
      definition: "my-local",
      account: { kind: "none", reported_models: ["other:7b"] },
      name: "whatever:7b",
      accepted: true,
    },
    // 구독 OAuth 허락 목록 밖 이름은 거절, 안은 받는다
    {
      definition: "my-sub",
      account: { kind: "oauth", reported_models: ["allowed"] },
      name: "denied",
      accepted: false,
    },
    {
      definition: "my-sub",
      account: { kind: "oauth", reported_models: ["allowed"] },
      name: "allowed",
      accepted: true,
      listed: "provider_list",
    },
  ];
  for (const row of cases) {
    const bound = await resolverFor(
      row.definition,
      row.account,
    )({
      model: choice(row.name),
    });
    assert.deepStrictEqual(bound.ok, row.accepted, JSON.stringify(bound));
    if (bound.ok) {
      if (row.listed !== undefined) {
        assert.deepStrictEqual(
          (bound.value.call.catalog_basis as Record<string, string>)
            .model_listed,
          row.listed,
        );
      }
    } else {
      assert.deepStrictEqual(bound.error.code, "not_found");
    }
  }
});

test("Codex가 보고한 Fast를 고르면 Responses body에 priority를 싣는다", async () => {
  const name = "codex-listed-model";
  const resolve = resolverFor("openai", {
    kind: "oauth",
    reported_models: [name],
    reported_model_limits: {
      [name]: {
        context_limit: null,
        max_context_limit: null,
        output_limit: null,
        service_tiers: [{ id: "priority", name: "Fast" }],
      },
    },
  });
  for (const [options, tier] of [
    [{ speed: "priority" }, "priority"],
    [{ speed: "default" }, "default"],
    [{}, undefined],
  ] as const) {
    const bound = await resolve({
      model: { ...choice(name), option_values: options },
    });
    assert.ok(bound.ok);
    const { body } = bound.value.pack({ system: [], messages: [], tools: [] });
    assert.equal((body as Record<string, unknown>).service_tier, tier);
  }
});

// OpenCode Go는 provider 하나이고 model마다 catalog가 정한 native wire로 간다: 그 wire의 경로와 요청 모양,
// `x-opencode-session`, 자기 User-Agent. OpenAI·Anthropic wire는 body의 stream=true, Gemini는 경로가 stream을 고른다.
// session header가 빠지면 gateway가 거절한다.
test("OpenCode Go provider 하나가 model마다 catalog의 wire로 gateway 요청을 만든다", async () => {
  const cases = [
    ["glm-5.3", "openai-chat-completions", "/openai/v1/chat/completions"],
    ["gpt-6-luna", "openai-responses", "/openai/v1/responses"],
    ["claude-haiku-5-5", "anthropic-messages", "/anthropic/v1/messages"],
    [
      "gemini-4-argon",
      "gemini-generate-content",
      "/google/v1beta/models/gemini-4-argon:streamGenerateContent?alt=sse",
    ],
  ] as const;
  const definition = builtinProviderDefinition("opencode-go");
  assert.ok(definition.ok);
  for (const [model, protocol, path] of cases) {
    const provider: ProviderRecord = {
      id: "pvd_00000000000000000000000000",
      name: "go",
      definition: definition.value,
      endpoint: "https://opencode.ai/inference/go/openai/v1",
      protocol: "openai-chat-completions",
      credential: {
        id: "crd_00000000000000000000000000",
        active: true,
        kind: "api_key",
        secret_ref: { name: "provider.x" },
        label: null,
        key_hint: null,
        revision: 1,
        state: "available",
        unavailable_reason: null,
        until: null,
        expires_at: null,
        logged_in_at: null,
        refreshed_at: null,
        model_blocks: [],
        reported_models: null,
        account: null,
      },
      credentials: [
        {
          id: "crd_00000000000000000000000000",
          active: true,
          kind: "api_key",
          secret_ref: { name: "provider.x" },
          label: null,
          key_hint: null,
          revision: 1,
          state: "available",
          unavailable_reason: null,
          until: null,
          expires_at: null,
          logged_in_at: null,
          refreshed_at: null,
          model_blocks: [],
          reported_models: null,
          account: null,
        },
      ],
      revision: 1,
    };
    const sent: {
      url: string;
      headers: Record<string, string>;
      body: unknown;
    }[] = [];
    const resolve = createModelResolver({
      machine: (route) =>
        Promise.resolve(
          route === routePath(providerRead)
            ? ok({ provider, as_of_seq: "0", next_cursor: null })
            : route === routePath(userModelInfoRead)
              ? ok({ seq: "0", items: [], as_of_seq: "0", next_cursor: null })
              : err({ code: "not_found", message: route }),
        ),
      attach: {
        send: (_input, transmit) => transmit("sk-test"),
      },
      catalog: () => Promise.resolve(ok(bundledSnapshot.entries)),
      // 전송은 transport가 부르는 fetch 하나다. SSE 본문은 이 검사에 필요 없다.
      fetch: (url, init) => {
        sent.push({
          url: String(url),
          headers: { ...((init?.headers ?? {}) as Record<string, string>) },
          body: JSON.parse(String(init?.body)),
        });
        return Promise.resolve(
          new Response("data: [DONE]\n\n", {
            status: 200,
            headers: { "content-type": "text/event-stream" },
          }),
        );
      },
    });
    const bound = await resolve({
      model: {
        provider: provider.id,
        model_name: model,
        option_values: {},
      },
    });
    assert.ok(bound.ok, JSON.stringify(bound));
    assert.equal(bound.value.call.protocol, protocol, model);
    const signal = new AbortController().signal;
    const packed = bound.value.pack({
      system: [],
      messages: [],
      tools: [],
    } as never);
    await bound.value.invoke(
      {
        callId: "mcl_1",
        turn: "trn_1",
        session: "ses_1",
        purpose: "judgment",
        model: bound.value.call,
        endpoint: bound.value.endpoint,
        inputHash: "h",
        contextBasisHash: "h",
        body: packed.body as Record<string, unknown>,
        usageRevision: bound.value.usageRevision,
      },
      signal,
    );
    const call = sent.at(-1);
    assert.ok(call !== undefined, model);
    assert.equal(call.url, `https://opencode.ai/inference/go${path}`, model);
    assert.equal(call.headers["user-agent"], "lophn", model);
    assert.match(
      call.headers["x-opencode-session"]!,
      /^ses_[0-9a-f]{32}$/,
      model,
    );
    // OpenCode Go gateway는 wire와 상관없이 Bearer 하나를 문서에 둔다.
    assert.equal(call.headers.authorization, "Bearer sk-test", model);
    const body = call.body as { stream?: boolean; contents?: unknown };
    if (protocol === "gemini-generate-content") {
      assert.equal(body.stream, undefined, model);
      assert.ok(Array.isArray(body.contents), model);
    } else {
      assert.equal(body.stream, true, model);
    }
  }
});

// session이 고정한 계정이 아닌 계정으로 요청이 나가면 회사 대화가 개인 유료 키로 새고 prompt cache가 깨진다.
test("session이 고정한 credential만 쓰고, 그 credential을 못 쓰면 active로 넘어가지 않고 사유와 함께 멈춘다", async () => {
  const openai = builtinProviderDefinition("openai");
  assert.ok(openai.ok);
  const key = (id: string, active: boolean, wait: boolean) => ({
    id,
    active,
    kind: "api_key" as const,
    secret_ref: { name: `provider.${id}` } as never,
    label: id.endsWith("2") ? "work" : null,
    key_hint: "sk-…1111",
    revision: 1,
    state: wait ? ("usage_wait" as const) : ("available" as const),
    unavailable_reason: wait ? ("quota" as const) : null,
    until: wait ? "2999-01-01T00:00:00.000Z" : null,
    expires_at: null,
    logged_in_at: "2026-01-01T00:00:00.000Z",
    refreshed_at: null,
    model_blocks: [],
    reported_models: null,
    account: null,
  });
  const ACTIVE = "crd_00000000000000000000000001";
  const PINNED = "crd_00000000000000000000000002";
  const resolveWith = (pinnedWaits: boolean) => {
    const credentials = [
      key(ACTIVE, true, false),
      key(PINNED, false, pinnedWaits),
    ];
    const provider = {
      id: "pvd_00000000000000000000000000",
      name: "OpenAI",
      definition: openai.value,
      endpoint: "https://api.openai.com/v1",
      protocol: "openai-responses",
      credential: credentials[0],
      credentials,
      revision: 1,
    } as unknown as ProviderRecord;
    return createModelResolver({
      machine: (path) =>
        Promise.resolve(
          path === routePath(providerRead)
            ? ok({ provider, as_of_seq: "0", next_cursor: null })
            : path === routePath(userModelInfoRead)
              ? ok({ seq: "0", items: [], as_of_seq: "0", next_cursor: null })
              : err({ code: "not_found", message: path }),
        ),
      attach: {} as never,
      catalog: () => Promise.resolve(ok(bundledSnapshot.entries)),
    });
  };
  const pin = (credential: string) => [
    { provider: "pvd_00000000000000000000000000", credential },
  ];

  const used = await resolveWith(false)({
    model: choice("gpt-5"),
    credentials: pin(PINNED),
  });
  assert.ok(used.ok, used.ok ? "" : used.error.message);
  assert.deepStrictEqual(used.value.credential?.credential, PINNED);
  assert.ok(await used.value.available());

  const unpinned = await resolveWith(false)({ model: choice("gpt-5") });
  assert.ok(unpinned.ok);
  assert.deepStrictEqual(unpinned.value.credential?.credential, ACTIVE);

  const waiting = await resolveWith(true)({
    model: choice("gpt-5"),
    credentials: pin(PINNED),
  });
  assert.ok(!waiting.ok);
  assert.deepStrictEqual(
    [waiting.error.code, (waiting.error.details as { reason: string }).reason],
    ["unavailable", "usage_wait"],
  );
  assert.match(waiting.error.message, /work .*2999-01-01/);

  const removed = await resolveWith(false)({
    model: choice("gpt-5"),
    credentials: pin("crd_00000000000000000000000009"),
  });
  assert.ok(!removed.ok);
  assert.deepStrictEqual(
    (removed.error.details as { reason: string }).reason,
    "credential_removed",
  );
});
