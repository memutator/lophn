// `lophn provider list|use|add|rename|reauth|remove|disconnect`: model provider에 등록한 계정과 key를 터미널에서 다룬다.
// `list`와 `use`는 agent도 부른다(사람이 계정 돌려쓰기를 workflow·agent로 짠다). 등록·이름·다시 로그인·삭제·끊기는 사람만이라
// agent의 명령 표에 없다(`workspaces: []`). API key는 argv로 받지 않고 어떤 출력에도 싣지 않는다: 숨김 입력·stdin·env에서 읽어
// upload body로만 보낸다. OAuth token은 core가 받아 저장하고 이 명령을 지나지 않는다.
import { z } from "zod";
import { err, ok, type Result } from "../../base/mod.ts";
import { pickAccount } from "../../protocol/lophn-agent/account-ref.ts";
import type { ProviderSignInState } from "../../protocol/lophn-agent/provider-inputs.ts";
import type {
  ProviderDefinition,
  ProviderRecord,
} from "../../protocol/lophn-agent/provider-values.ts";
import {
  activateProviderCredential,
  disconnectProvider,
  loginCancel,
  providerConnectKey,
  providerDefinitions,
  providerList,
  providerRead,
  providerSignIn,
  providerSignInCallback,
  providerSignInState,
  removeProviderCredential,
  renameProviderCredential,
} from "../../protocol/lophn-agent/providers.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import { SECRET_INPUT_MAX_BYTES } from "../../protocol/secrets/secrets.ts";
import {
  accountText,
  cancelledResult,
  connectedResult,
  failedResult,
  type SignInStep,
  STORED_HERE,
  terminalOf,
  waitForSignIn,
} from "./sign-in.ts";
import {
  type CommandContext,
  type CommandResult,
  type CommandTerminal,
  defineCommand,
} from "./types.ts";

type Provider = ProviderRecord;
type Credential = Provider["credentials"][number];

const providerField = z
  .string()
  .min(1)
  .max(200)
  .describe("A connected provider: its pvd_ id, name or definition key");
const credentialField = z
  .string()
  .min(1)
  .max(200)
  .describe(
    "One credential of that provider: its crd_ id, the start of the id, its label or its account email",
  );

// 사람과 agent가 보는 credential이다. secret 이름과 token 시각은 싣지 않는다.
function viewOf(credential: Credential) {
  return {
    id: credential.id,
    label: credential.label,
    kind: credential.kind,
    account:
      credential.account === null
        ? null
        : {
            email: credential.account.email,
            organization_name: credential.account.organization_name,
          },
    key_hint: credential.key_hint,
    active: credential.active,
    state: credential.state,
    unavailable_reason: credential.unavailable_reason,
    until: credential.until,
  };
}

// 이름이 있어도 계정(또는 key hint)을 늘 함께 보인다. 이름만으로는 어느 계정인지 모른다.
function nameOf(credential: Credential): string {
  const who = accountText(credential.account) ?? credential.key_hint;
  if (credential.label === null) return who ?? credential.id;
  return who === null ? credential.label : `${credential.label} · ${who}`;
}

function lineOf(credential: Credential): string {
  const state =
    credential.until === null
      ? credential.state
      : `${credential.state} until ${credential.until}`;
  return `  ${credential.active ? "*" : " "} ${credential.id}  ${credential.kind.padEnd(7)}  ${nameOf(credential)}  ${state}`;
}

async function readProviders(ctx: CommandContext): Promise<Result<Provider[]>> {
  const providers: Provider[] = [];
  let cursor: string | undefined;
  do {
    const page = await ctx.core.read(
      providerList,
      cursor === undefined ? {} : { cursor },
    );
    if (!page.ok) return page;
    providers.push(...page.value.providers);
    cursor = page.value.next_cursor ?? undefined;
  } while (cursor !== undefined);
  return ok(providers);
}

// id가 정확히 맞으면 그것이고, 아니면 이름(대소문자 무시)이나 정의 key가 맞는 것이 하나일 때만이다.
function pickProvider(
  rows: readonly Provider[],
  ref: string,
): Result<Provider> {
  const exact = rows.find((row) => row.id === ref);
  if (exact !== undefined) return ok(exact);
  const lower = ref.toLowerCase();
  const matched = rows.filter(
    (row) => row.name.toLowerCase() === lower || row.definition.key === ref,
  );
  if (matched.length === 1) return ok(matched[0]!);
  if (matched.length === 0) {
    return err({ code: "not_found", message: `provider not found: ${ref}` });
  }
  return err({
    code: "invalid_input",
    message: `${ref} matches more than one provider; use the id`,
    details: {
      reason: "ambiguous",
      candidates: matched.map((row) => ({
        id: row.id,
        name: row.name,
        definition: row.definition.key,
      })),
    },
  });
}

function pickCredential(provider: Provider, ref: string): Result<Credential> {
  const picked = pickAccount(
    provider.credentials.map((credential) => ({
      id: credential.id,
      label: credential.label,
      email: credential.account?.email ?? null,
      hint: accountText(credential.account) ?? credential.key_hint,
      credential,
    })),
    ref,
    "credential",
  );
  return picked.ok ? ok(picked.value.credential) : picked;
}

// 쓰기 앞에 늘 새로 읽는다: compare에 실을 revision과 지금의 credential 목록이 여기서 나온다.
async function targetOf(
  ctx: CommandContext,
  providerRef: string,
  credentialRef: string,
): Promise<Result<{ provider: Provider; credential: Credential }>> {
  const providers = await readProviders(ctx);
  if (!providers.ok) return providers;
  const provider = pickProvider(providers.value, providerRef);
  if (!provider.ok) return provider;
  const credential = pickCredential(provider.value, credentialRef);
  if (!credential.ok) return credential;
  return ok({ provider: provider.value, credential: credential.value });
}

const list = defineCommand({
  name: "provider.list",
  summary: "List connected model providers with their accounts and keys",
  description:
    "List each connected model provider and its credentials (account sign-ins and API keys) in the order they were added: id, label, kind (oauth or api_key), account email and organization or the masked key hint, active, state (available, usage_wait, rejected, revoked) and until (when a usage wait ends). " +
    "The active credential (marked *) is the one new sessions use; a session keeps the credential it started with. No key or token is ever shown. Switch with `lophn provider use`.",
  input: z.strictObject({}),
  effect: "read",
  routes: [providerList],
  workspaces: WORKSPACE_KINDS,
  run: async (_input, ctx) => {
    const providers = await readProviders(ctx);
    if (!providers.ok) return providers;
    const lines = providers.value.flatMap((provider) => [
      `${provider.name}  ${provider.id}  (${provider.definition.key})`,
      ...provider.credentials.map(lineOf),
    ]);
    return ok({
      summary: `${providers.value.length} providers`,
      content: {
        providers: providers.value.map((provider) => ({
          id: provider.id,
          name: provider.name,
          definition: provider.definition.key,
          credentials: provider.credentials.map(viewOf),
        })),
      },
      arrayKeys: ["providers"],
      text:
        lines.length === 0
          ? "No provider is connected. Connect one with `lophn provider add <definition>`."
          : lines.join("\n"),
    });
  },
});

const use = defineCommand({
  name: "provider.use",
  summary: "Switch the credential a provider uses for new sessions",
  description:
    "Make one credential of a provider the active one. New sessions use it from their first turn; a session that already started keeps its own credential. " +
    "Read `lophn provider list` for the ids, states and `until`. lophn never switches by itself: a rotation policy is yours to write.",
  input: z.strictObject({
    provider: providerField,
    credential: credentialField,
  }),
  positional: ["provider", "credential"],
  effect: "write",
  routes: [providerList, activateProviderCredential],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const found = await targetOf(ctx, input.provider, input.credential);
    if (!found.ok) return found;
    const { provider, credential } = found.value;
    if (credential.active) {
      const text = `${provider.name} already uses ${nameOf(credential)}`;
      return ok({
        summary: text,
        content: { provider: provider.id, active: viewOf(credential) },
        text,
      });
    }
    const done = await ctx.core.command(
      activateProviderCredential,
      { provider: provider.id, credential: credential.id },
      { key: ctx.key, compare: { revision: provider.revision } },
    );
    if (!done.ok) return done;
    const text = `${provider.name}: now using ${nameOf(credential)} (was ${nameOf(provider.credential)})`;
    return ok({
      summary: text,
      content: {
        provider: provider.id,
        active: viewOf(done.value.provider.credential),
        previous: provider.credential.id,
      },
      text,
    });
  },
});

const rename = defineCommand({
  name: "provider.rename",
  summary: "Name a credential",
  description:
    'Set the label of one credential (up to 64 characters). An empty label ("") clears it. Sessions and the stored key or sign-in are not touched.',
  input: z.strictObject({
    provider: providerField,
    credential: credentialField,
    label: z.string().max(1000),
  }),
  positional: ["provider", "credential", "label"],
  effect: "write",
  routes: [providerList, renameProviderCredential],
  workspaces: [],
  run: async (input, ctx) => {
    const found = await targetOf(ctx, input.provider, input.credential);
    if (!found.ok) return found;
    const { provider, credential } = found.value;
    const done = await ctx.core.command(
      renameProviderCredential,
      {
        provider: provider.id,
        credential: credential.id,
        label: input.label,
      },
      { key: ctx.key, compare: { revision: provider.revision } },
    );
    if (!done.ok) return done;
    const renamed =
      done.value.provider.credentials.find(
        (item) => item.id === credential.id,
      ) ?? credential;
    const text =
      renamed.label === null
        ? `Cleared the label of ${nameOf(renamed)}`
        : `Renamed to ${nameOf(renamed)}`;
    return ok({
      summary: text,
      content: { provider: provider.id, credential: viewOf(renamed) },
      text,
    });
  },
});

const remove = defineCommand({
  name: "provider.remove",
  summary: "Remove one credential from a provider",
  description:
    "Remove one credential and delete its stored key or sign-in. If it was the active one, the next credential becomes active and is printed. " +
    "The last credential cannot be removed: disconnect the provider with `lophn provider disconnect`.",
  input: z.strictObject({
    provider: providerField,
    credential: credentialField,
  }),
  positional: ["provider", "credential"],
  effect: "write",
  routes: [providerList, removeProviderCredential],
  workspaces: [],
  run: async (input, ctx) => {
    const found = await targetOf(ctx, input.provider, input.credential);
    if (!found.ok) return found;
    const { provider, credential } = found.value;
    if (provider.credentials.length === 1) {
      return err({
        code: "conflict",
        message: `${nameOf(credential)} is the last credential of ${provider.name}; to disconnect the provider run \`lophn provider disconnect ${provider.id}\``,
      });
    }
    const done = await ctx.core.command(
      removeProviderCredential,
      { provider: provider.id, credential: credential.id },
      { key: ctx.key, compare: { revision: provider.revision } },
    );
    if (!done.ok) return done;
    const active = done.value.provider.credential;
    const text = `Removed ${nameOf(credential)} from ${provider.name}.${credential.active ? ` Now using ${nameOf(active)}.` : ""}`;
    return ok({
      summary: text,
      content: {
        provider: provider.id,
        removed: credential.id,
        active: viewOf(active),
      },
      text,
    });
  },
});

const disconnect = defineCommand({
  name: "provider.disconnect",
  summary: "Disconnect a provider and delete all its credentials",
  description:
    "Disconnect a provider: every credential and its stored key or sign-in is deleted, and its models leave the model picker. Asks y/N first; --yes skips the question.",
  input: z.strictObject({
    provider: providerField,
    yes: z.boolean().optional(),
  }),
  positional: ["provider"],
  effect: "write",
  routes: [providerList, disconnectProvider],
  workspaces: [],
  run: async (input, ctx) => {
    const providers = await readProviders(ctx);
    if (!providers.ok) return providers;
    const picked = pickProvider(providers.value, input.provider);
    if (!picked.ok) return picked;
    const provider = picked.value;
    if (input.yes !== true) {
      if (ctx.terminal === undefined || !ctx.terminal.interactive) {
        return err({
          code: "invalid_input",
          message: "there is no terminal to ask in; pass --yes to disconnect",
        });
      }
      const count = provider.credentials.length;
      const answer = await ctx.terminal.line(
        `Disconnect ${provider.name}? Its ${count} credential${count === 1 ? "" : "s"} and the stored keys and sign-ins are deleted. [y/N] `,
      );
      if (!/^y(es)?$/i.test((answer ?? "").trim())) {
        return ok({
          summary: "not disconnected",
          content: { provider: provider.id, disconnected: false },
          text: "Not disconnected.",
        });
      }
    }
    const done = await ctx.core.command(
      disconnectProvider,
      { provider: provider.id },
      { key: ctx.key, compare: { revision: provider.revision } },
    );
    if (!done.ok) {
      // DisconnectProvider는 lophn 창이 받아 주는 확인 handle이 있어야 하는 command다. handle은 shell capability로만 발급되어
      // CLI는 받을 길이 없다. core가 그 길을 열 때까지는 거절의 이유를 사람에게 그대로 알린다.
      if (
        done.error.code === "invalid_input" ||
        done.error.code === "forbidden"
      ) {
        return err({
          code: "forbidden",
          message: `core takes a provider disconnect only with a confirmation issued to a lophn window, which the CLI cannot get (${done.error.message}). Disconnect ${provider.name} in Settings › Providers.`,
        });
      }
      return done;
    }
    const text = `Disconnected ${provider.name}.`;
    return ok({
      summary: text,
      content: { provider: provider.id, disconnected: true },
      text,
    });
  },
});

const encoder = new TextEncoder();

// key는 argv로 오지 않는다: process 목록과 shell history에 남기 때문이다.
async function readKey(
  input: { api_key_stdin?: boolean; api_key_env?: string },
  terminal: CommandTerminal,
  prompt: string,
): Promise<Result<Uint8Array>> {
  let text: string;
  if (input.api_key_stdin === true) {
    text = new TextDecoder().decode(await terminal.stdin());
  } else if (input.api_key_env !== undefined) {
    const value = terminal.env(input.api_key_env);
    if (value === undefined) {
      return err({
        code: "invalid_input",
        message: `environment variable ${input.api_key_env} is not set`,
      });
    }
    text = value;
  } else {
    if (!terminal.interactive) {
      return err({
        code: "invalid_input",
        message:
          "there is no terminal to type the API key into; pass it with --api-key-stdin or --api-key-env <VAR>",
      });
    }
    const typed = await terminal.secret(prompt);
    if (!typed.ok) return typed;
    text = typed.value;
  }
  const bytes = encoder.encode(text.trim());
  if (bytes.byteLength === 0 || bytes.byteLength > SECRET_INPUT_MAX_BYTES) {
    return err({
      code: "invalid_input",
      message:
        bytes.byteLength === 0
          ? "the API key is empty"
          : "the API key is too long",
    });
  }
  return ok(bytes);
}

function stepOf(state: ProviderSignInState, remote: boolean): SignInStep {
  switch (state.state) {
    case "waiting":
      return {
        done: false,
        url: state.sign_in.url,
        user_code: state.sign_in.user_code,
        paste:
          state.flow !== "pkce_loopback"
            ? null
            : remote
              ? "Paste the address the browser ended on: "
              : "If the browser does not come back here, paste the address it ended on: ",
      };
    case "connected":
      return {
        done: true,
        result: connectedResult(state.outcome, accountText(state.account), {
          provider: state.provider,
          credential: state.credential,
          outcome: state.outcome,
          account: state.account,
        }),
      };
    case "failed":
      return {
        done: true,
        result: failedResult(
          state.reason,
          accountText(state.account, "dot"),
          `Sign-in failed (${state.code}).`,
          {
            provider: state.provider,
            code: state.code,
            reason: state.reason,
            account: state.account,
          },
        ),
      };
    case "cancelled":
      return { done: true, result: cancelledResult() };
  }
}

// 로그인을 시작하고 끝까지 기다린다. 주소를 열고 돌아오는 것은 사람의 browser와 core 사이의 일이다.
async function signIn(
  ctx: CommandContext,
  terminal: CommandTerminal,
  input: z.input<typeof providerSignIn.input>,
  note?: string,
): Promise<Result<CommandResult>> {
  const started = await ctx.core.read(providerSignIn, input);
  if (!started.ok) return started;
  const { provider, login } = started.value;
  if (note !== undefined) terminal.print(note);
  const remote = started.value.callback_mode === "remote_handoff";
  return waitForSignIn(terminal, {
    read: async () => {
      const state = await ctx.core.read(providerSignInState, { login });
      return state.ok ? ok(stepOf(state.value, remote)) : state;
    },
    deliver: (text) =>
      ctx.core.read(providerSignInCallback, {
        provider,
        login,
        callback_url: text,
      }),
    cancel: () =>
      ctx.core.command(
        loginCancel,
        { provider, login },
        { key: `${ctx.key}:cancel` },
      ),
  });
}

// 첫 연결의 입력에는 이름 칸이 없어서 연결한 뒤 이름을 붙인다. 붙이지 못해도 연결은 된 것이라 실패로 돌리지 않고 알린다.
async function labelAfterConnect(
  ctx: CommandContext,
  result: CommandResult,
  provider: string,
  credential: string,
  label: string | undefined,
): Promise<CommandResult> {
  if (label === undefined || label.trim() === "") return result;
  const read = await ctx.core.read(providerRead, { provider });
  const named = !read.ok
    ? read
    : await ctx.core.command(
        renameProviderCredential,
        { provider, credential, label },
        {
          key: `${ctx.key}:label`,
          compare: { revision: read.value.provider.revision },
        },
      );
  return named.ok
    ? result
    : {
        ...result,
        note: `The label was not saved (${named.error.code}: ${named.error.message}); set it with \`lophn provider rename\`.`,
      };
}

function methodOf(
  input: { api_key_stdin?: boolean; api_key_env?: string; oauth?: boolean },
  definition: Pick<ProviderDefinition, "display_name" | "auth_kinds" | "oauth">,
): Result<"key" | "oauth"> {
  const invalid = (message: string) =>
    err({ code: "invalid_input" as const, message });
  const given = [
    input.api_key_stdin === true,
    input.api_key_env !== undefined,
    input.oauth === true,
  ].filter(Boolean).length;
  if (given > 1) {
    return invalid("use one of --api-key-stdin, --api-key-env and --oauth");
  }
  const takesKey = definition.auth_kinds.includes("api_key");
  const takesOAuth = definition.oauth !== null;
  if (input.oauth === true) {
    return takesOAuth
      ? ok("oauth")
      : invalid(`${definition.display_name} has no account sign-in`);
  }
  if (given === 1 && !takesKey) {
    return invalid(
      `${definition.display_name} takes no API key${takesOAuth ? "; sign in with --oauth" : ""}`,
    );
  }
  if (takesKey) return ok("key");
  if (takesOAuth) return ok("oauth");
  return invalid(`${definition.display_name} takes no key or sign-in`);
}

const add = defineCommand({
  name: "provider.add",
  summary: "Connect a provider, or add an account or key to one",
  description:
    "Name a connected provider (pvd_ id, name or definition key) to add another credential to it, or a built-in definition key to connect it for the first time. " +
    "API key: typed at a hidden prompt, or read from stdin (--api-key-stdin) or from an environment variable (--api-key-env VAR). A key is never taken as an argument and is never printed. " +
    "Account sign-in (--oauth; the default when the provider takes no API key): prints the sign-in link (and the code, for a device-code sign-in) and waits. If the browser cannot come back to this computer, paste the address it ended on. Ctrl-C cancels. " +
    "To add a second account, open the link in a private window or another browser profile: a browser that is already signed in returns the same account, which is refused as already added. " +
    "An added credential does not become the active one unless you pass --activate; a first connection is always active. --label names the credential.",
  input: z.strictObject({
    provider: z
      .string()
      .min(1)
      .max(200)
      .describe(
        "A connected provider (pvd_ id, name or definition key) or a built-in definition key",
      ),
    label: z.string().max(64).optional(),
    activate: z.boolean().optional(),
    api_key_stdin: z
      .boolean()
      .optional()
      .describe("Read the API key from stdin"),
    api_key_env: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
      .optional()
      .describe("Name of the environment variable that holds the API key"),
    oauth: z.boolean().optional().describe("Sign in with an account"),
  }),
  positional: ["provider"],
  effect: "write",
  routes: [
    providerList,
    providerDefinitions,
    providerRead,
    providerConnectKey,
    providerSignIn,
    providerSignInState,
    providerSignInCallback,
    loginCancel,
    renameProviderCredential,
  ],
  workspaces: [],
  run: async (input, ctx) => {
    const terminal = terminalOf(ctx, "provider add");
    if (!terminal.ok) return terminal;
    const providers = await readProviders(ctx);
    if (!providers.ok) return providers;
    const picked = pickProvider(providers.value, input.provider);
    if (!picked.ok && picked.error.code !== "not_found") return picked;
    const existing = picked.ok ? picked.value : undefined;
    let definition: Pick<
      ProviderDefinition,
      "key" | "display_name" | "auth_kinds" | "oauth"
    >;
    if (existing !== undefined) definition = existing.definition;
    else {
      const read = await ctx.core.read(providerDefinitions, {});
      if (!read.ok) return read;
      const lower = input.provider.toLowerCase();
      const found = read.value.definitions.find(
        (item) =>
          item.key === input.provider ||
          item.display_name.toLowerCase() === lower,
      );
      if (found === undefined) {
        return err({
          code: "not_found",
          message: `no connected provider or built-in definition is named ${input.provider}; definitions: ${read.value.definitions.map((item) => item.key).join(", ")}`,
        });
      }
      definition = found;
    }
    const method = methodOf(input, definition);
    if (!method.ok) return method;
    const name = existing?.name ?? definition.display_name;
    const options = {
      ...(input.label === undefined ? {} : { label: input.label }),
      ...(input.activate === undefined ? {} : { activate: input.activate }),
    };

    if (method.value === "oauth") {
      // 둘째 구독 계정부터 알린다. 막지 않는다.
      const second = existing?.credentials.some(
        (credential) => credential.kind === "oauth",
      );
      const result = await signIn(
        ctx,
        terminal.value,
        existing === undefined
          ? { definition: definition.key }
          : { provider: existing.id, ...options },
        second === true ? STORED_HERE : undefined,
      );
      if (!result.ok || existing !== undefined) return result;
      const { state, provider, credential } = result.value.content as {
        state: string;
        provider?: string;
        credential?: string;
      };
      return ok(
        state === "connected" &&
          provider !== undefined &&
          credential !== undefined
          ? await labelAfterConnect(
              ctx,
              result.value,
              provider,
              credential,
              input.label,
            )
          : result.value,
      );
    }

    if (ctx.core.upload === undefined) {
      return err({
        code: "invalid_input",
        message: "lophn provider add runs only in a person's terminal",
      });
    }
    const key = await readKey(
      input,
      terminal.value,
      `API key for ${name}${definition.oauth === null ? "" : " (to sign in with an account instead, run again with --oauth)"}: `,
    );
    if (!key.ok) return key;
    const done = await ctx.core.upload(
      providerConnectKey,
      {
        target:
          existing === undefined
            ? { definition: definition.key }
            : { provider: existing.id, ...options },
        bytes: key.value.byteLength,
      },
      key.value,
    );
    if (!done.ok) return done;
    const provider = done.value.provider;
    const before = new Set(existing?.credentials.map((item) => item.id));
    const added =
      provider.credentials.find((item) => !before.has(item.id)) ??
      provider.credential;
    const text =
      existing === undefined
        ? `Connected ${provider.name} with ${nameOf(added)}.`
        : `Added ${nameOf(added)} to ${provider.name}.${
            added.active
              ? " It is now the active credential."
              : ` ${nameOf(provider.credential)} stays active; switch with \`lophn provider use ${provider.id} ${added.id}\`.`
          }`;
    const result: CommandResult = {
      summary: text,
      content: {
        state: "connected",
        provider: provider.id,
        outcome: "added",
        credential: viewOf(added),
      },
      text,
    };
    return ok(
      existing === undefined
        ? await labelAfterConnect(
            ctx,
            result,
            provider.id,
            added.id,
            input.label,
          )
        : result,
    );
  },
});

const reauth = defineCommand({
  name: "provider.reauth",
  summary: "Sign in again to one account",
  description:
    "Sign in again to one account sign-in of a provider, for example after it was revoked. Prints the sign-in link and waits like `lophn provider add --oauth`. " +
    "The stored sign-in is replaced only when the same account signs in; signing in to a different account changes nothing. The label and the order stay.",
  input: z.strictObject({
    provider: providerField,
    credential: credentialField,
  }),
  positional: ["provider", "credential"],
  effect: "write",
  routes: [
    providerList,
    providerSignIn,
    providerSignInState,
    providerSignInCallback,
    loginCancel,
  ],
  workspaces: [],
  run: async (input, ctx) => {
    const terminal = terminalOf(ctx, "provider reauth");
    if (!terminal.ok) return terminal;
    const found = await targetOf(ctx, input.provider, input.credential);
    if (!found.ok) return found;
    const { provider, credential } = found.value;
    if (credential.kind !== "oauth") {
      return err({
        code: "invalid_input",
        message: `${nameOf(credential)} is not an account sign-in; add the new key with \`lophn provider add ${provider.id}\` and remove this one`,
      });
    }
    return signIn(ctx, terminal.value, {
      provider: provider.id,
      credential: credential.id,
    });
  },
});

export const PROVIDER_COMMANDS = [
  list,
  add,
  use,
  rename,
  reauth,
  remove,
  disconnect,
];
