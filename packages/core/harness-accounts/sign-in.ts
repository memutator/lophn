// Claude Code·Codex 추가 계정의 등록·다시 로그인·지우기다. secret은 lophn을 지나지 않는다: core는 그 CLI의 로그인 명령을 계정
// 폴더로 띄우고(`CLAUDE_CONFIG_DIR`·`CODEX_HOME`), 끝나면 CLI가 그 폴더에 쓴 계정 정보(이메일, 조직·워크스페이스)만 읽는다.
// - 새 계정: 새 폴더 준비 → 로그인 → 계정 확인 → 레지스트리(RecordHarnessAccount). 같은 계정이면 폴더를 지우고 duplicate_account.
// - 다시 로그인: 옛 로그인을 새 로그인이 확인될 때까지 둔다. Codex는 로그인이 시작하자마자 auth.json을 지우므로 staging 폴더에서
//   로그인하고, Claude는 시작 전에 로그인 파일을 떠 두었다가 다른 계정이면 되돌린다. 다른 계정이면 account_mismatch.
// - 지우기: 그 계정으로 도는 CLI가 있으면 profile_in_use, 아니면 폴더(공유 link는 하나씩 unlink) → 레지스트리 순이다.
// 등록·다시 로그인·지우기는 한 줄로 돈다. 새 로그인 요청이 오면 기다리던 로그인을 먼저 취소한다.

import { err, ok, type ErrorCode, type Result } from "../../base/mod.ts";
import type { CliProcess } from "../../protocol/acp/mod.ts";
import {
  type HarnessAccount,
  type HarnessAccountHarness,
  harnessAccountSignIn,
  type HarnessSignInState,
  recordHarnessAccount,
  removeHarnessAccount,
  useHarnessAccount,
} from "../../protocol/coding-agent/harness-accounts.ts";
import type { AuthenticatedContext } from "../../protocol/server/mod.ts";
import type { CommandSuccess, Writer } from "../storage/ledger/mod.ts";
import { pickAccount } from "../../protocol/lophn-agent/account-ref.ts";
import { sameHarnessIdentity } from "./commands.ts";

export type Identity = {
  email: string;
  organization_id: string | null;
  organization_name: string | null;
};

// 계정 폴더 작업(layout.ts). 사람의 기본 폴더는 쓰지도 지우지도 않는다.
export type AccountLayout = {
  folderOf(harness: HarnessAccountHarness, id: string): string;
  prepare(harness: HarnessAccountHarness, id: string): Promise<Result<void>>;
  remove(harness: HarnessAccountHarness, id: string): Promise<Result<void>>;
  // 로그인한 계정. CLI가 쓴 파일을 읽는다(Claude `.claude.json`의 oauthAccount, Codex auth.json의 id_token).
  identity(
    harness: HarnessAccountHarness,
    folder: string,
  ): Promise<Identity | null>;
  // 다시 로그인 준비. Codex는 staging 폴더 경로를, Claude는 계정 폴더를 돌려준다. undo는 실패·불일치 때 옛 로그인을 되돌리고,
  // commit은 성공 때 새 로그인을 계정 폴더에 둔다.
  reauth(
    harness: HarnessAccountHarness,
    id: string,
  ): Promise<
    Result<{
      folder: string;
      commit(): Promise<Result<void>>;
      undo(): Promise<void>;
    }>
  >;
  // OAuth 로그인을 시작해도 되는가(Codex 기본 config.toml이 API key 전용 provider면 안 된다).
  blocked(harness: HarnessAccountHarness): Promise<string | null>;
  // 링크를 잡는 가짜 BROWSER 같은, 그 로그인 명령에 줄 env와 링크가 적힐 파일이다.
  loginEnv(
    harness: HarnessAccountHarness,
    folder: string,
  ): Promise<{ env: Record<string, string>; urlFile: string | null }>;
  readText(path: string): Promise<string | null>;
  // 그 계정 폴더로 도는 process가 있는가.
  inUse(harness: HarnessAccountHarness, id: string): Promise<boolean>;
};

export type SignInDeps = {
  layout: AccountLayout;
  // 로그인 명령을 띄운다. headless는 다른 기기가 시작한 로그인이다(이 기계에 browser가 없을 수 있다).
  spawn(
    harness: HarnessAccountHarness,
    env: Record<string, string>,
    headless: boolean,
  ): Result<CliProcess>;
  accounts(who: AuthenticatedContext): Promise<Result<HarnessAccount[]>>;
  newId(): string;
  newKey(): string;
  changed(): void;
  // 다음 확인까지 쉰다(링크 파일을 다시 본다).
  wait?: (ms: number) => Promise<void>;
};

const URL_PATTERN = /https:\/\/[^\s"'<>]+/;
// Codex device code(`ABCD-1234`)다.
const DEVICE_CODE = /\b[A-Z0-9]{4}-[A-Z0-9]{4,5}\b/;
const URL_CHECK_MS = 250;

type Login = {
  id: string;
  harness: HarnessAccountHarness;
  state: HarnessSignInState;
  process: CliProcess | null;
  cancelled: boolean;
};

export function withHarnessAccounts(
  writer: Writer,
  deps: SignInDeps,
): Writer & {
  signIn(who: AuthenticatedContext, input: unknown): Promise<Result<unknown>>;
  signInState(input: unknown): Result<unknown>;
  signInCode(input: unknown): Result<unknown>;
  signInCancel(input: unknown): Result<unknown>;
  endAll(): void;
} {
  const logins = new Map<string, Login>();
  let line: Promise<unknown> = Promise.resolve();
  const wait =
    deps.wait ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  // 한 줄로 돌린다: 두 로그인이 같은 계정 폴더나 레지스트리를 동시에 바꾸지 않게.
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = line.then(work, work);
    line = next.catch(() => undefined);
    return next;
  };

  function cancelWaiting(): void {
    for (const entry of logins.values()) {
      if (entry.state.state !== "waiting") continue;
      entry.cancelled = true;
      entry.process?.kill();
      entry.state = { state: "cancelled", harness: entry.harness };
    }
    deps.changed();
  }

  function fail(
    entry: Login,
    code: ErrorCode,
    message: string,
    reason: "duplicate_account" | "account_mismatch" | null = null,
    account: {
      email: string | null;
      organization_name: string | null;
    } | null = null,
  ): void {
    if (entry.cancelled) return;
    entry.state = {
      state: "failed",
      harness: entry.harness,
      code,
      message,
      reason,
      account,
    };
    deps.changed();
  }

  // 로그인 명령을 끝까지 따라간다. 링크·device code가 나오면 상태에 싣고, 끝나면 그 폴더의 계정을 읽는다.
  async function follow(
    entry: Login,
    folder: string,
    headless: boolean,
  ): Promise<Identity | null> {
    const prepared = await deps.layout.loginEnv(entry.harness, folder);
    if (entry.cancelled) return null;
    const spawned = deps.spawn(entry.harness, prepared.env, headless);
    if (!spawned.ok) {
      fail(entry, spawned.error.code, spawned.error.message);
      return null;
    }
    const proc = spawned.value;
    entry.process = proc;
    const show = (url: string | null, code: string | null) => {
      if (entry.state.state !== "waiting") return;
      const next = {
        ...entry.state,
        url: entry.state.url ?? url,
        user_code: entry.state.user_code ?? code,
      };
      if (
        next.url !== entry.state.url ||
        next.user_code !== entry.state.user_code
      ) {
        entry.state = next;
        deps.changed();
      }
    };
    // 가짜 BROWSER가 링크 파일을 쓰는 로그인이면 stdout의 링크는 코드 붙여넣기용이라 쓰지 않는다. 그 화면에는 코드 칸이 없다.
    const showOutput = (text: string) => {
      show(
        prepared.urlFile === null
          ? (URL_PATTERN.exec(text)?.[0] ?? null)
          : null,
        entry.harness === "codex"
          ? (DEVICE_CODE.exec(text)?.[0] ?? null)
          : null,
      );
    };
    proc.onStdout(showOutput);
    proc.onStderr(showOutput);
    let done = false;
    const exited = new Promise<number | null>((resolve) => {
      proc.onExit((code) => {
        done = true;
        resolve(code);
      });
    });
    // 가짜 BROWSER가 링크를 파일에 쓴다. CLI가 끝날 때까지 본다.
    while (
      !done &&
      prepared.urlFile !== null &&
      entry.state.state === "waiting"
    ) {
      const text = await deps.layout.readText(prepared.urlFile);
      const url = text === null ? null : (URL_PATTERN.exec(text)?.[0] ?? null);
      if (url !== null) {
        show(url, null);
        break;
      }
      await wait(URL_CHECK_MS);
    }
    const code = await exited;
    entry.process = null;
    if (entry.cancelled) return null;
    if (code !== 0) {
      const error = await proc.startError;
      fail(
        entry,
        error?.code ?? "unavailable",
        error?.message ?? "The sign-in did not finish.",
      );
      return null;
    }
    const identity = await deps.layout.identity(entry.harness, folder);
    if (identity === null) {
      fail(
        entry,
        "unavailable",
        "The sign-in finished but the account email could not be read.",
      );
      return null;
    }
    return identity;
  }

  async function add(
    who: AuthenticatedContext,
    entry: Login,
    options: { label: string | null; activate: boolean; headless: boolean },
  ): Promise<void> {
    const id = deps.newId();
    const prepared = await deps.layout.prepare(entry.harness, id);
    if (!prepared.ok) {
      fail(entry, prepared.error.code, prepared.error.message);
      return;
    }
    const folder = deps.layout.folderOf(entry.harness, id);
    const identity = await follow(entry, folder, options.headless);
    if (identity === null) {
      await deps.layout.remove(entry.harness, id);
      return;
    }
    const recorded = await writer.command(who, {
      command: recordHarnessAccount.name,
      input: {
        id,
        harness: entry.harness,
        label: options.label ?? "",
        ...identity,
        activate: options.activate,
      },
      idempotency_key: deps.newKey(),
      compare: {},
      prepared: [],
    });
    if (!recorded.ok) {
      await deps.layout.remove(entry.harness, id);
      const details = recorded.error.details as
        | { reason?: string; email?: string; organization_name?: string | null }
        | undefined;
      if (details?.reason === "duplicate_account") {
        const org =
          details.organization_name == null
            ? ""
            : ` · ${details.organization_name}`;
        return fail(
          entry,
          "conflict",
          `This account is already added (${details.email ?? identity.email}${org}). To add another account, open the link in a private window.`,
          "duplicate_account",
          {
            email: details.email ?? identity.email,
            organization_name:
              details.organization_name === undefined
                ? identity.organization_name
                : details.organization_name,
          },
        );
      }
      return fail(entry, recorded.error.code, recorded.error.message);
    }
    entry.state = {
      state: "connected",
      harness: entry.harness,
      outcome: "added",
      account: (recorded.value.result as { account: HarnessAccount }).account,
    };
    deps.changed();
  }

  async function reauth(
    entry: Login,
    account: HarnessAccount,
    headless: boolean,
  ): Promise<void> {
    const ready = await deps.layout.reauth(account.harness, account.id);
    if (!ready.ok) {
      fail(entry, ready.error.code, ready.error.message);
      return;
    }
    const identity = await follow(entry, ready.value.folder, headless);
    if (identity === null) {
      await ready.value.undo();
      return;
    }
    if (!sameHarnessIdentity(account, identity)) {
      await ready.value.undo();
      const org =
        identity.organization_name === null
          ? ""
          : ` · ${identity.organization_name}`;
      return fail(
        entry,
        "conflict",
        `Signed in to a different account (${identity.email}${org}); the old sign-in is unchanged.`,
        "account_mismatch",
        {
          email: identity.email,
          organization_name: identity.organization_name,
        },
      );
    }
    const committed = await ready.value.commit();
    if (!committed.ok) {
      await ready.value.undo();
      return fail(entry, committed.error.code, committed.error.message);
    }
    entry.state = {
      state: "connected",
      harness: entry.harness,
      outcome: "updated",
      account,
    };
    deps.changed();
  }

  async function signIn(
    who: AuthenticatedContext,
    raw: unknown,
  ): Promise<Result<{ login: string }>> {
    const parsed = harnessAccountSignIn.input.safeParse(raw);
    if (!parsed.success) {
      return err({ code: "invalid_input", message: "sign-in input is wrong" });
    }
    const headless = who.principal.startsWith("device:");
    let account: HarnessAccount | null = null;
    let harness: HarnessAccountHarness;
    if ("account" in parsed.data) {
      const listed = await deps.accounts(who);
      if (!listed.ok) return listed;
      const found = pickAccount(
        listed.value.map((one) => ({ ...one, hint: one.email })),
        parsed.data.account,
        "account",
      );
      if (!found.ok) return found;
      account = found.value;
      harness = account.harness;
    } else {
      harness = parsed.data.harness;
      const blocked = await deps.layout.blocked(harness);
      if (blocked !== null) {
        return err({ code: "invalid_input", message: blocked });
      }
    }
    cancelWaiting();
    const id = deps.newKey();
    const entry: Login = {
      id,
      harness,
      process: null,
      cancelled: false,
      state: {
        state: "waiting",
        harness,
        flow: headless ? (harness === "codex" ? "device" : "code") : "browser",
        url: null,
        user_code: null,
      },
    };
    logins.set(id, entry);
    deps.changed();
    const data = parsed.data;
    void serial(() =>
      account !== null
        ? reauth(entry, account, headless)
        : add(who, entry, {
            label: "label" in data ? (data.label ?? null) : null,
            activate: "activate" in data && data.activate === true,
            headless,
          }),
    ).catch(() => fail(entry, "internal", "The sign-in did not finish."));
    return ok({ login: id });
  }

  function find(raw: unknown): Result<Login> {
    const login =
      typeof raw === "object" && raw !== null
        ? (raw as { login?: unknown }).login
        : undefined;
    const entry = typeof login === "string" ? logins.get(login) : undefined;
    return entry === undefined
      ? err({ code: "not_found", message: "login not found" })
      : ok(entry);
  }

  async function remove(
    ctx: Parameters<Writer["command"]>[0],
    envelope: Parameters<Writer["command"]>[1],
  ): Promise<Result<CommandSuccess>> {
    return await serial(async () => {
      const parsed = removeHarnessAccount.input.safeParse(envelope.input);
      if (!parsed.success) return await writer.command(ctx, envelope);
      const listed = await deps.accounts(ctx);
      if (!listed.ok) return listed;
      const found = pickAccount(
        listed.value.map((one) => ({ ...one, hint: one.email })),
        parsed.data.account,
        "account",
      );
      if (!found.ok) return found;
      const account = found.value;
      if (await deps.layout.inUse(account.harness, account.id)) {
        return err({
          code: "conflict",
          message:
            "A session is running with this account. Close it and try again.",
          details: { reason: "profile_in_use" },
        });
      }
      // 먼저 쓸 계정을 사람의 기본 로그인으로 내린다. 폴더를 지우다 멈춰도 새 session이 반쯤 지운 폴더로 뜨지 않는다.
      if (account.active) {
        const lowered = await writer.command(ctx, {
          command: useHarnessAccount.name,
          input: { harness: account.harness, account: null },
          idempotency_key: deps.newKey(),
          compare: {},
          prepared: [],
        });
        if (!lowered.ok) return lowered;
      }
      const removed = await deps.layout.remove(account.harness, account.id);
      if (!removed.ok) return removed;
      return await writer.command(ctx, {
        ...envelope,
        input: { account: account.id },
      });
    });
  }

  return {
    ...writer,
    async command(ctx, envelope) {
      if (envelope.command === removeHarnessAccount.name) {
        return await remove(ctx, envelope);
      }
      return await writer.command(ctx, envelope);
    },
    signIn,
    signInState(raw) {
      const found = find(raw);
      return found.ok ? ok(found.value.state) : found;
    },
    signInCode(raw) {
      const found = find(raw);
      if (!found.ok) return found;
      const code =
        typeof (raw as { code?: unknown }).code === "string"
          ? (raw as { code: string }).code.trim()
          : "";
      if (
        found.value.state.state !== "waiting" ||
        found.value.process === null ||
        code === ""
      ) {
        return err({ code: "conflict", message: "the sign-in is not waiting" });
      }
      found.value.process.write(`${code}\n`);
      return ok({ accepted: true });
    },
    signInCancel(raw) {
      const found = find(raw);
      if (!found.ok) return found;
      const entry = found.value;
      if (entry.state.state !== "waiting") return ok({ cancelled: false });
      entry.cancelled = true;
      entry.process?.kill();
      entry.state = { state: "cancelled", harness: entry.harness };
      deps.changed();
      return ok({ cancelled: true });
    },
    endAll() {
      for (const entry of logins.values()) {
        entry.cancelled = true;
        entry.process?.kill();
      }
    },
  };
}
