import assert from "node:assert/strict";
import { test } from "node:test";
import { ok, type Result } from "../../base/mod.ts";
import { parseCommandLine } from "../parser.ts";
import { PROVIDER_COMMANDS } from "./provider.ts";
import type { CommandContext, CommandTerminal } from "./types.ts";

const KEY = "sk-KEY_CANARY_0123456789";

function credential(id: string, more: Record<string, unknown> = {}) {
  return {
    id,
    active: false,
    kind: "oauth",
    secret_ref: { name: `provider.${id}.SECRET_NAME_CANARY` },
    label: null,
    key_hint: null,
    state: "available",
    unavailable_reason: null,
    until: null,
    account: null,
    ...more,
  };
}

function provider(credentials: ReturnType<typeof credential>[]) {
  return {
    id: "pvd_1",
    name: "Anthropic",
    definition: {
      key: "anthropic",
      display_name: "Anthropic",
      auth_kinds: ["api_key", "oauth"],
      oauth: { product: "claude", client_secret: "CLIENT_SECRET_CANARY" },
    },
    credential: credentials.find((item) => item.active),
    credentials,
    revision: 3,
  };
}

function command(name: string) {
  return PROVIDER_COMMANDS.find((item) => item.name === name)!;
}

type Call = { kind: string; route: string; input: unknown; bytes?: Uint8Array };

function fakeCore(answer: (call: Call) => Result<unknown>) {
  const calls: Call[] = [];
  const take = (call: Call) => {
    calls.push(call);
    return Promise.resolve(answer(call));
  };
  return {
    calls,
    core: {
      read: (route: { name: string }, input: unknown) =>
        take({ kind: "read", route: route.name, input }),
      command: (route: { name: string }, input: unknown) =>
        take({ kind: "command", route: route.name, input }),
      upload: (route: { name: string }, input: unknown, bytes: Uint8Array) =>
        take({ kind: "upload", route: route.name, input, bytes }),
    },
  };
}

// 같은 이메일의 두 조직처럼 지정 값이 둘에 맞으면 어느 쪽도 고르지 않아야 한다. 틀린 계정으로 전환·삭제하면 되돌릴 길이 없다.
test("둘 이상 맞는 <cred>는 고르지 않고 후보를 돌려주며 쓰기를 보내지 않는다", async () => {
  const account = (organization_name: string) => ({
    account: { email: "me@example.com", organization_name },
  });
  const fake = fakeCore(() =>
    ok({
      providers: [
        provider([
          credential("crd_a", { active: true, ...account("Personal") }),
          credential("crd_b", account("Work")),
          credential("crd_c", account("Other")),
        ]),
      ],
      next_cursor: null,
    }),
  );
  for (const name of ["provider.use", "provider.remove"]) {
    const ran = await command(name).run(
      { provider: "anthropic", credential: "ME@example.com" },
      { core: fake.core, key: "k" } as unknown as CommandContext,
    );
    assert.equal(ran.ok, false);
    if (ran.ok) return;
    assert.equal(ran.error.code, "invalid_input");
    assert.equal(ran.error.details?.reason, "ambiguous");
    assert.deepEqual(
      (ran.error.details?.candidates as { id: string }[]).map(
        (item) => item.id,
      ),
      ["crd_a", "crd_b", "crd_c"],
    );
  }
  assert.ok(fake.calls.every((call) => call.kind === "read"));
});

test("API key는 argv로 받지 않고 upload body로만 가며 결과 어디에도 없다", async () => {
  const add = command("provider.add");
  // key를 싣는 flag가 없다: `--api-key <값>`은 모르는 flag다.
  assert.equal(
    parseCommandLine(["provider", "add", "anthropic", "--api-key", KEY], [add])
      .ok,
    false,
  );
  const before = credential("crd_a", { active: true });
  const fake = fakeCore((call) =>
    call.kind === "upload"
      ? ok({
          provider: provider([
            before,
            credential("crd_b", { kind: "api_key", key_hint: "sk-…6789" }),
          ]),
        })
      : ok({ providers: [provider([before])], next_cursor: null }),
  );
  const printed: string[] = [];
  const terminal = {
    interactive: false,
    print: (text: string) => printed.push(text),
    env: (name: string) => (name === "MY_KEY" ? `${KEY}\n` : undefined),
  } as unknown as CommandTerminal;
  const ran = await add.run({ provider: "anthropic", api_key_env: "MY_KEY" }, {
    core: fake.core,
    key: "k",
    terminal,
  } as unknown as CommandContext);
  assert.ok(ran.ok);
  const upload = fake.calls.find((call) => call.kind === "upload")!;
  assert.equal(new TextDecoder().decode(upload.bytes), KEY);
  assert.deepEqual(upload.input, {
    target: { provider: "pvd_1" },
    bytes: KEY.length,
  });
  const shown = JSON.stringify([ran.value, printed]);
  assert.equal(shown.includes(KEY), false);
  assert.equal(shown.includes("CANARY"), false);
});

test("provider list는 secret 이름과 정의의 client 값을 싣지 않는다", async () => {
  const fake = fakeCore(() =>
    ok({
      providers: [
        provider([
          credential("crd_a", { active: true, label: "work" }),
          credential("crd_b", { kind: "api_key", key_hint: "sk-…6789" }),
        ]),
      ],
      next_cursor: null,
    }),
  );
  const ran = await command("provider.list").run({}, {
    core: fake.core,
  } as unknown as CommandContext);
  assert.ok(ran.ok);
  const shown = JSON.stringify(ran.value);
  assert.equal(shown.includes("CANARY"), false);
  assert.match(ran.value.text ?? "", /\* crd_a +oauth +work/);
  assert.match(shown, /sk-…6789/);
});
