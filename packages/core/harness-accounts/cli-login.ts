// Claude Code·Codex 로그인 명령을 계정 폴더로 띄우는 부품이다. secret(token)은 읽지 않는다: 계정을 가르는 이메일과 조직·워크스페이스만
// 읽는다. Codex id_token은 서명을 보지 않는다: CLI가 방금 발급자에게서 받아 이 폴더에 쓴 것이고 계정 이름표로만 쓴다.
import { spawn } from "node:child_process";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { err, ok, type Result } from "../../base/mod.ts";
import type { HarnessAccountHarness } from "../../protocol/coding-agent/harness-accounts.ts";
import type { Identity, LoginProcess } from "./sign-in.ts";

const URL_FILE = ".login-url";
const BROWSER_SCRIPT = ".login-browser";

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

async function json(path: string): Promise<Record<string, unknown> | null> {
  try {
    const value = JSON.parse(await readFile(path, "utf8")) as unknown;
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function jwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (part === undefined) return null;
  try {
    const value = JSON.parse(
      Buffer.from(part, "base64url").toString("utf8"),
    ) as unknown;
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

// Claude는 `.claude.json`의 oauthAccount, Codex는 auth.json `tokens.id_token`의 email과 ChatGPT 워크스페이스다.
export async function readIdentity(
  harness: HarnessAccountHarness,
  folder: string,
): Promise<Identity | null> {
  if (harness === "claude-code") {
    const file = await json(join(folder, ".claude.json"));
    const account = file?.["oauthAccount"] as
      | Record<string, unknown>
      | undefined;
    const email = text(account?.["emailAddress"]);
    if (email === null) return null;
    return {
      email,
      organization_id: text(account?.["organizationUuid"]),
      organization_name: text(account?.["organizationName"]),
    };
  }
  const auth = await json(join(folder, "auth.json"));
  const tokens = auth?.["tokens"] as Record<string, unknown> | undefined;
  const idToken = text(tokens?.["id_token"]);
  const claims = idToken === null ? null : jwtPayload(idToken);
  const email = text(claims?.["email"]);
  if (email === null) return null;
  const openai = claims?.["https://api.openai.com/auth"] as
    | Record<string, unknown>
    | undefined;
  const workspace = text(openai?.["chatgpt_account_id"]);
  const organizations = Array.isArray(openai?.["organizations"])
    ? (openai["organizations"] as Record<string, unknown>[])
    : [];
  const named =
    organizations.find((one) => one["is_default"] === true) ??
    organizations[0];
  return {
    email,
    organization_id: workspace,
    organization_name: text(named?.["title"]),
  };
}

// lophn이 띄우는 그 CLI가 계정 폴더를 설정 폴더로 쓰게 하는 env다. Claude는 HOME을 바꾸지 않는다(macOS Keychain이 HOME에 묶인다).
export function accountEnvOf(
  harness: HarnessAccountHarness,
  folder: string,
): Record<string, string> {
  return harness === "claude-code"
    ? { CLAUDE_CONFIG_DIR: folder }
    : { CODEX_HOME: folder };
}

// Claude 로그인은 BROWSER로 링크를 연다. 그 자리에 링크를 파일에 적는 script를 두어 화면이 "Copy sign-in link"로 보이고
// 사람이 고른 browser(시크릿 창)에서 열게 한다. Windows host는 BROWSER를 따르지 않아 CLI 출력의 링크만 쓴다.
export async function loginEnv(
  harness: HarnessAccountHarness,
  folder: string,
  platform: NodeJS.Platform,
): Promise<{ env: Record<string, string>; urlFile: string | null }> {
  const home = accountEnvOf(harness, folder);
  if (harness !== "claude-code" || platform === "win32") {
    return { env: home, urlFile: null };
  }
  const script = join(folder, BROWSER_SCRIPT);
  const urlFile = join(folder, URL_FILE);
  await writeFile(
    script,
    `#!/bin/sh\nprintf '%s\\n' "$1" > '${urlFile.replaceAll("'", "'\\''")}'\n`,
    { mode: 0o700 },
  );
  await chmod(script, 0o700);
  await writeFile(urlFile, "", { mode: 0o600 });
  return { env: { ...home, BROWSER: script }, urlFile };
}

// 로그인 명령이다. Claude는 claude.ai 구독 로그인, Codex는 ChatGPT 로그인이다. 다른 기기가 시작했으면 Codex는 device code로 한다.
export function spawnLogin(
  harness: HarnessAccountHarness,
  env: Record<string, string>,
  headless: boolean,
): Result<LoginProcess> {
  const [command, args] =
    harness === "claude-code"
      ? ["claude", ["auth", "login", "--claudeai"]]
      : ["codex", headless ? ["login", "--device-auth"] : ["login"]];
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(command, args, {
      env: { ...process.env, ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch {
    return err({
      code: "unavailable",
      message: `\`${command}\` could not be started.`,
    });
  }
  const listeners: ((text: string) => void)[] = [];
  const emit = (chunk: Buffer | string) => {
    const value = chunk.toString();
    for (const listener of listeners) listener(value);
  };
  child.stdout?.on("data", emit);
  child.stderr?.on("data", emit);
  const exited = new Promise<number | null>((resolve) => {
    child.on("error", () => resolve(null));
    child.on("exit", (code) => resolve(code));
  });
  return ok({
    onOutput(listener) {
      listeners.push(listener);
    },
    write(value) {
      child.stdin?.write(value);
    },
    kill() {
      child.kill("SIGTERM");
    },
    exited,
  });
}

// 그 계정 폴더를 설정 폴더로 쓰는 process가 도는가. env에 그 폴더가 든 process를 찾는다(lophn이 띄운 CLI는 env로만 계정을 안다).
// 읽지 못하면 도는 것으로 본다: 지우기를 멈추는 쪽이 안전하다.
export async function folderInUse(
  harness: HarnessAccountHarness,
  folder: string,
  platform: NodeJS.Platform,
): Promise<boolean> {
  if (platform === "win32") return false;
  const name = harness === "claude-code" ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME";
  const needle = `${name}=${folder}`;
  if (platform === "linux") {
    const { readdir } = await import("node:fs/promises");
    let pids: string[];
    try {
      pids = (await readdir("/proc")).filter((one) => /^\d+$/.test(one));
    } catch {
      return true;
    }
    for (const pid of pids) {
      let environ: string;
      try {
        environ = await readFile(`/proc/${pid}/environ`, "utf8");
      } catch {
        continue;
      }
      if (environ.split("\0").includes(needle)) return true;
    }
    return false;
  }
  return await new Promise<boolean>((resolve) => {
    const child = spawn("ps", ["eww", "-x", "-o", "command="], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
    });
    child.on("error", () => resolve(true));
    child.on("exit", (code) =>
      resolve(code !== 0 || out.split(/\s/).includes(needle)),
    );
  });
}
