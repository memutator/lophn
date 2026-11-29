// `lophn provider add|reauth`와 `lophn harness account add|reauth`가 같이 쓰는 로그인 기다림이다. 로그인을 쥐고 발급자를 기다리는 것은
// core이고, 여기는 주소를 보이고 상태를 읽고 사람이 붙여 넣은 값을 건네기만 한다. token은 이 길을 지나지 않는다.
import { err, ok, type Result } from "../../base/mod.ts";
import type {
  CommandContext,
  CommandResult,
  CommandTerminal,
} from "./types.ts";

const POLL_MS = 1_000;

const ANOTHER_ACCOUNT =
  "To sign in with another account, open the link in a private window or another browser profile.";
export const STORED_HERE =
  "Account sign-ins are stored only on this computer, and lophn never switches accounts by itself.";

export type SignInStep =
  | {
      done: false;
      // 사람이 열 주소와 device code. core가 아직 모르면 null이다.
      url: string | null;
      user_code: string | null;
      // 붙여 넣을 값을 묻는 글. null이면 받지 않는다.
      paste: string | null;
    }
  | { done: true; result: CommandResult };

export function terminalOf(
  ctx: CommandContext,
  command: string,
): Result<CommandTerminal> {
  return ctx.terminal === undefined
    ? err({
        code: "invalid_input",
        message: `lophn ${command} runs only in a person's terminal`,
      })
    : ok(ctx.terminal);
}

// 계정을 한 줄로. 조직은 구분자 뒤에 붙인다("a@b.c (Org)", "a@b.c · Org").
export function accountText(
  account: { email: string | null; organization_name: string | null } | null,
  join: "paren" | "dot" = "paren",
): string | null {
  if (account === null || account.email === null) {
    return account?.organization_name ?? null;
  }
  if (account.organization_name === null) return account.email;
  return join === "paren"
    ? `${account.email} (${account.organization_name})`
    : `${account.email} · ${account.organization_name}`;
}

export function connectedResult(
  outcome: "added" | "updated",
  account: string | null,
  content: Record<string, unknown>,
): CommandResult {
  const word = outcome === "added" ? "Added" : "Updated";
  const text = account === null ? `${word}.` : `${word}: ${account}`;
  return { summary: text, content: { state: "connected", ...content }, text };
}

export function failedResult(
  reason: "duplicate_account" | "account_mismatch" | null,
  account: string | null,
  fallback: string,
  content: Record<string, unknown>,
): CommandResult {
  const failed =
    reason === "duplicate_account"
      ? `Already added${account === null ? "" : `: ${account}`}. To add another account, open the link in a private window.`
      : reason === "account_mismatch"
        ? "Signed in to a different account; the old sign-in is unchanged."
        : fallback;
  return {
    summary: failed,
    content: { state: "failed", ...content },
    failed,
  };
}

export function cancelledResult(): CommandResult {
  return {
    summary: "sign-in cancelled",
    content: { state: "cancelled" },
    failed: "Sign-in cancelled.",
  };
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });
}

// 로그인이 끝날 때까지 상태를 읽는다. 그동안 사람이 붙여 넣은 줄은 `deliver`로 건네고(틀린 값은 알리고 계속 기다린다),
// Ctrl-C면 `cancel`을 부르고 끝낸다.
export async function waitForSignIn(
  terminal: CommandTerminal,
  login: {
    read(): Promise<Result<SignInStep>>;
    deliver(text: string): Promise<Result<unknown>>;
    cancel(): Promise<unknown>;
  },
): Promise<Result<CommandResult>> {
  const stop = new AbortController();
  let interrupted = false;
  const off = terminal.onInterrupt(() => {
    interrupted = true;
    stop.abort();
  });
  const paste = async (prompt: string) => {
    while (!stop.signal.aborted) {
      const line = await terminal.line(prompt, stop.signal);
      if (line === null) return;
      if (line.trim() === "") continue;
      const sent = await login.deliver(line.trim());
      if (!sent.ok) {
        terminal.print(`${sent.error.code}: ${sent.error.message}`);
      }
    }
  };
  let url: string | null = null;
  let code: string | null = null;
  let pasting = false;
  try {
    for (;;) {
      if (interrupted) {
        await login.cancel();
        return ok(cancelledResult());
      }
      const step = await login.read();
      if (!step.ok) return step;
      if (step.value.done) return ok(step.value.result);
      if (step.value.url !== null && step.value.url !== url) {
        url = step.value.url;
        terminal.print(`Open this link to sign in:\n\n  ${url}\n`);
        terminal.print(ANOTHER_ACCOUNT);
      }
      if (step.value.user_code !== null && step.value.user_code !== code) {
        code = step.value.user_code;
        terminal.print(`Code: ${code}`);
      }
      if (step.value.paste !== null && !pasting && terminal.interactive) {
        pasting = true;
        void paste(step.value.paste);
      }
      await sleep(POLL_MS, stop.signal);
    }
  } finally {
    stop.abort();
    off();
  }
}
