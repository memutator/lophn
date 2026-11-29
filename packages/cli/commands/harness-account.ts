// `lophn harness account list|use|add|rename|reauth|remove`: lophn이 띄우는 Claude Code·Codex가 쓸 계정을 터미널에서 다룬다.
// 사람의 기본 로그인(System default)은 늘 있고 지울 수 없다. `list`와 `use`는 agent도 부른다. 등록·이름·다시 로그인·삭제는 사람만이라
// agent의 명령 표에 없다(`workspaces: []`). 로그인은 core가 그 CLI의 로그인 명령을 계정 폴더로 띄워서 하고, token은 CLI가 그 폴더에 쓴다: 이 명령도 core도 token을 보지 않는다.
// `packages/coding-agent/local`의 `harness detect|install|…`은 core를 부르지 않는 local 명령이고 낱말이 겹치지 않는다.
import { z } from "zod";
import { err, ok, type Result } from "../../base/mod.ts";
import {
  ACCOUNT_HARNESSES,
  type HarnessAccount,
  type HarnessAccountHarness,
  type HarnessSignInState,
  harnessAccountHarnessSchema,
  harnessAccountList,
  harnessAccountSignIn,
  harnessAccountSignInCancel,
  harnessAccountSignInCode,
  harnessAccountSignInState,
  removeHarnessAccount,
  renameHarnessAccount,
  useHarnessAccount,
} from "../../protocol/coding-agent/harness-accounts.ts";
import { pickAccount } from "../../protocol/lophn-agent/account-ref.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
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

const DEFAULT_NAME = "System default";

const harnessField = harnessAccountHarnessSchema.optional();
const accountField = z
  .string()
  .min(1)
  .max(200)
  .describe(
    "An account: its hac_ id, the start of the id, its label or its email",
  );

function viewOf(account: HarnessAccount) {
  return {
    id: account.id,
    harness: account.harness,
    label: account.label,
    email: account.email,
    organization_name: account.organization_name,
    active: account.active,
  };
}

function nameOf(account: HarnessAccount): string {
  const who = accountText(account) ?? account.id;
  return account.label === null ? who : `${account.label} · ${who}`;
}

const list = defineCommand({
  name: "harness.account.list",
  summary: "List the Claude Code and Codex accounts lophn can run with",
  description:
    "List the accounts lophn can start Claude Code and Codex with. `System default` (id null) is the person's own CLI sign-in; the others were added in lophn, in the order they were added: id, label, email, organization (Claude) or workspace (Codex), active. " +
    "The active account (marked *) is the one new sessions of that coding agent start with; a session keeps the account it started with. --harness lists one coding agent. Switch with `lophn harness account use`.",
  input: z.strictObject({ harness: harnessField }),
  effect: "read",
  routes: [harnessAccountList],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const read = await ctx.core.read(harnessAccountList, input);
    if (!read.ok) return read;
    const harnesses = (
      input.harness === undefined ? ACCOUNT_HARNESSES : [input.harness]
    ).map((harness) => {
      const accounts = read.value.accounts.filter(
        (account) => account.harness === harness,
      );
      return {
        harness,
        accounts: [
          {
            id: null,
            harness,
            label: DEFAULT_NAME,
            email: null,
            organization_name: null,
            // active 행이 없으면 사람의 기본 로그인이 쓰인다.
            active: accounts.every((account) => !account.active),
          },
          ...accounts.map(viewOf),
        ],
        names: [DEFAULT_NAME, ...accounts.map(nameOf)],
      };
    });
    return ok({
      summary: `${read.value.accounts.length} added accounts`,
      content: {
        harnesses: harnesses.map(({ names: _names, ...rest }) => rest),
      },
      text: harnesses
        .flatMap(({ harness, accounts, names }) => [
          harness,
          ...accounts.map(
            (account, at) =>
              `  ${account.active ? "*" : " "} ${account.id === null ? "" : `${account.id}  `}${names[at]}`,
          ),
        ])
        .join("\n"),
    });
  },
});

const use = defineCommand({
  name: "harness.account.use",
  summary: "Switch the account a coding agent starts with",
  description:
    "Make one account the active one for its coding agent. New Claude Code or Codex sessions that lophn starts use it; a session that already started keeps its own account. " +
    "`default` is the person's own CLI sign-in and needs --harness. Without --harness the account is looked up across both coding agents; when an email matches an account of each, pass --harness or the id. lophn never switches by itself: a rotation policy is yours to write.",
  input: z.strictObject({
    account: accountField.describe(
      "An account (hac_ id, the start of the id, label or email), or `default` for the person's own CLI sign-in",
    ),
    harness: harnessField,
  }),
  positional: ["account"],
  effect: "write",
  routes: [harnessAccountList, useHarnessAccount],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    let harness = input.harness;
    let account: HarnessAccount | null = null;
    if (input.account === "default") {
      if (harness === undefined) {
        return err({
          code: "invalid_input",
          message: `say which coding agent with --harness ${ACCOUNT_HARNESSES.join("|")}`,
        });
      }
    } else {
      const found = await accountOf(ctx, input.account, harness);
      if (!found.ok) return found;
      account = found.value;
      harness = account.harness;
    }
    const done = await ctx.core.command(
      useHarnessAccount,
      { harness, account: account?.id ?? null },
      { key: ctx.key },
    );
    if (!done.ok) return done;
    const text = `${done.value.harness}: now using ${account === null ? DEFAULT_NAME : nameOf(account)}`;
    return ok({
      summary: text,
      content: { harness: done.value.harness, active: done.value.active },
      text,
    });
  },
});

// 계정 지정 값(id, id 앞머리, 이름, 이메일)을 계정 하나로 푼다. 같은 이메일을 Claude와 ChatGPT에 같이 쓰는 일이 흔해서
// `--harness`로 좁힐 수 있게 여기서 풀고 core에는 id를 보낸다. 둘 이상 맞으면 고르지 않고 후보를 돌려준다.
async function accountOf(
  ctx: CommandContext,
  ref: string,
  harness: HarnessAccountHarness | undefined,
): Promise<Result<HarnessAccount>> {
  const read = await ctx.core.read(
    harnessAccountList,
    harness === undefined ? {} : { harness },
  );
  if (!read.ok) return read;
  const picked = pickAccount(
    read.value.accounts.map((row) => ({
      id: row.id,
      label: row.label,
      email: row.email,
      hint: `${row.harness}: ${accountText(row)}`,
      row,
    })),
    ref,
    "account",
  );
  return picked.ok ? ok(picked.value.row) : picked;
}

const rename = defineCommand({
  name: "harness.account.rename",
  summary: "Name a coding agent account",
  description:
    'Set the label of one added account (up to 64 characters). An empty label ("") clears it. The sign-in and running sessions are not touched.',
  input: z.strictObject({
    account: accountField,
    label: z.string().max(1000),
    harness: harnessField,
  }),
  positional: ["account", "label"],
  effect: "write",
  routes: [harnessAccountList, renameHarnessAccount],
  workspaces: [],
  run: async (input, ctx) => {
    const found = await accountOf(ctx, input.account, input.harness);
    if (!found.ok) return found;
    const done = await ctx.core.command(
      renameHarnessAccount,
      { account: found.value.id, label: input.label },
      { key: ctx.key },
    );
    if (!done.ok) return done;
    const account = done.value.account;
    const text =
      account.label === null
        ? `Cleared the label of ${nameOf(account)}`
        : `Renamed to ${nameOf(account)}`;
    return ok({ summary: text, content: { account: viewOf(account) }, text });
  },
});

const remove = defineCommand({
  name: "harness.account.remove",
  summary: "Remove a coding agent account",
  description:
    "Remove one added account and its sign-in. The person's own CLI folder and the shared conversation history stay. If it was the active account, the coding agent goes back to `System default`. " +
    "It is refused (conflict) while a session of that account is running.",
  input: z.strictObject({ account: accountField, harness: harnessField }),
  positional: ["account"],
  effect: "write",
  routes: [harnessAccountList, removeHarnessAccount],
  workspaces: [],
  run: async (input, ctx) => {
    const found = await accountOf(ctx, input.account, input.harness);
    if (!found.ok) return found;
    const done = await ctx.core.command(
      removeHarnessAccount,
      { account: found.value.id },
      { key: ctx.key },
    );
    if (!done.ok) return done;
    const text = `Removed ${nameOf(found.value)} from ${found.value.harness}.${found.value.active ? ` ${found.value.harness} now uses ${DEFAULT_NAME}.` : ""}`;
    return ok({
      summary: text,
      content: { removed: done.value.removed },
      text,
    });
  },
});

function stepOf(state: HarnessSignInState): SignInStep {
  switch (state.state) {
    case "waiting":
      return {
        done: false,
        url: state.url,
        user_code: state.user_code,
        paste:
          state.flow === "code" ? "Paste the code the browser shows: " : null,
      };
    case "connected":
      return {
        done: true,
        result: connectedResult(state.outcome, accountText(state.account), {
          harness: state.harness,
          outcome: state.outcome,
          account: viewOf(state.account),
        }),
      };
    case "failed":
      return {
        done: true,
        result: failedResult(
          state.reason,
          accountText(state.account, "dot"),
          state.message,
          {
            harness: state.harness,
            code: state.code,
            reason: state.reason,
          },
        ),
      };
    case "cancelled":
      return { done: true, result: cancelledResult() };
  }
}

async function signIn(
  ctx: CommandContext,
  terminal: CommandTerminal,
  input: z.input<typeof harnessAccountSignIn.input>,
  note?: string,
): Promise<Result<CommandResult>> {
  const started = await ctx.core.read(harnessAccountSignIn, input);
  if (!started.ok) return started;
  if (note !== undefined) terminal.print(note);
  const login = { login: started.value.login };
  return waitForSignIn(terminal, {
    read: async () => {
      const state = await ctx.core.read(harnessAccountSignInState, login);
      return state.ok ? ok(stepOf(state.value)) : state;
    },
    deliver: (code) =>
      ctx.core.read(harnessAccountSignInCode, { ...login, code }),
    cancel: () => ctx.core.read(harnessAccountSignInCancel, login),
  });
}

const add = defineCommand({
  name: "harness.account.add",
  summary: "Add a Claude Code or Codex account",
  description:
    "Sign in to another Claude Code or Codex account that lophn can start that coding agent with. lophn runs the CLI's own sign-in in a separate account folder; the person's own CLI sign-in is not touched, and skills, settings, MCP servers and conversation history stay shared with it. " +
    "Prints the sign-in link (and a code, when the CLI gives one) and waits; when the browser shows a code to paste, paste it here. Ctrl-C cancels. " +
    "To add a second account, open the link in a private window or another browser profile: an account that is already added is refused. " +
    "The added account does not become the active one unless you pass --activate. --label names it.",
  input: z.strictObject({
    harness: harnessAccountHarnessSchema,
    label: z.string().max(64).optional(),
    activate: z.boolean().optional(),
  }),
  effect: "write",
  routes: [
    harnessAccountSignIn,
    harnessAccountSignInState,
    harnessAccountSignInCode,
    harnessAccountSignInCancel,
  ],
  workspaces: [],
  run: async (input, ctx) => {
    const terminal = terminalOf(ctx, "harness account add");
    if (!terminal.ok) return terminal;
    // 기본 로그인이 첫 계정이라 더하는 계정은 늘 둘째 이후다.
    return signIn(ctx, terminal.value, input, STORED_HERE);
  },
});

const reauth = defineCommand({
  name: "harness.account.reauth",
  summary: "Sign in again to one coding agent account",
  description:
    "Sign in again to one added account. Prints the sign-in link and waits like `lophn harness account add`. " +
    "The stored sign-in is replaced only when the same account signs in; signing in to a different account changes nothing.",
  input: z.strictObject({ account: accountField, harness: harnessField }),
  positional: ["account"],
  effect: "write",
  routes: [
    harnessAccountList,
    harnessAccountSignIn,
    harnessAccountSignInState,
    harnessAccountSignInCode,
    harnessAccountSignInCancel,
  ],
  workspaces: [],
  run: async (input, ctx) => {
    const terminal = terminalOf(ctx, "harness account reauth");
    if (!terminal.ok) return terminal;
    const found = await accountOf(ctx, input.account, input.harness);
    if (!found.ok) return found;
    return signIn(ctx, terminal.value, { account: found.value.id });
  },
});

export const HARNESS_ACCOUNT_COMMANDS = [
  list,
  add,
  use,
  rename,
  reauth,
  remove,
];
