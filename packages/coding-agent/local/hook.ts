// `lophn hook <harness> <event>`: harness hook이 부르는 명령이다. stdin JSON을 터미널의 hook socket(shell main)에
// 한 줄로 쓴다. core는 부르지 않는다. 전역 hook이라 lophn과 상관없는 harness 실행에서도 불린다.
// `LPN_TERMINAL_HOOK`이 없으면 stdin도 읽지 않고 성공한다. hook은 사용자의 harness 안에서 동기로 돌므로
// 어떤 실패도 내지 않는다. stdout은 harness가 요구하는 것(`hookStdout`)만 쓰고 나머지는 비운다(harness가 model context로
// 읽을 수 있다). launcher가 env 없이 일찍 끝날 때도 같은 표를 쓴다.
import { readFileSync } from "node:fs";
import { appendFile, readFile } from "node:fs/promises";
import { connect, type Socket } from "node:net";
import { z } from "zod";
import type { LophnError } from "../../base/mod.ts";
import { err, ok, type Result } from "../../base/mod.ts";
import {
  HARNESS_ADAPTERS,
  HOOK_EVENT_MAX_CHARS,
  HOOK_PAYLOAD_MAX_BYTES,
  HOOK_STDIN_MAX_BYTES,
  HOOK_TEXT_FIELD_MAX_CHARS,
  harnessIdSchema,
  harnessOfProcess,
  hookStdout,
  parseGuiLaunchArgs,
  TERMINAL_GUI_EVENT,
  TERMINAL_HOOK_ENV,
  terminalHookEnvSchema,
  terminalHookLineSchema,
  terminalTuiCommandSchema,
  terminalTuiIdSchema,
} from "../../protocol/coding-agent/mod.ts";
import type { LocalCommand, LocalContext } from "./types.ts";

// 느린 shell main이나 닫히지 않는 stdin이 harness를 붙잡지 않게 한다. stdin 읽기와 socket 쓰기가 이 하나를 나눠 쓴다.
const HOOK_DEADLINE_MS = 1_000;
const ANCESTOR_MAX_HOPS = 16;

// Linux `/proc`에서 이 hook을 부른 가장 가까운 harness 조상 process의 pid를 찾는다.
// 중첩 실행(`claude` → `bash` → `claude -p` → `lophn hook`)이면 안쪽 `claude -p`의 pid가 나와 탭의 foreground pid와 달라진다.
export function harnessAncestorPid(
  startPid: number,
  readProcFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
): number | undefined {
  let pid = startPid;
  for (let hop = 0; hop < ANCESTOR_MAX_HOPS && pid > 1; hop++) {
    try {
      const argv = readProcFile(`/proc/${pid}/cmdline`).split("\0");
      argv.pop();
      if (
        argv[0] !== undefined &&
        argv[0] !== "" &&
        harnessOfProcess(argv) !== null
      ) {
        return pid;
      }
      const stat = readProcFile(`/proc/${pid}/stat`);
      const rest = stat
        .slice(stat.lastIndexOf(")") + 1)
        .trim()
        .split(" ");
      const ppid = Number(rest[1]);
      if (!Number.isInteger(ppid) || ppid <= 1 || ppid === pid)
        return undefined;
      pid = ppid;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

// Claude Code는 `SessionStart`에 넘긴 `CLAUDE_ENV_FILE`을 Bash tool shell마다 읽는다.
// 여기서 `LPN_TERMINAL_HOOK`을 지우면 tool 안에서 띄운 중첩 `claude -p` 등이 바깥 탭의 hook socket으로 쏘지 않는다.
export async function stripTerminalHookFromClaudeEnvFile(
  env: LocalContext["env"],
): Promise<void> {
  const path = env.get("CLAUDE_ENV_FILE");
  if (path === undefined || path === "") return;
  const directive = `unset ${TERMINAL_HOOK_ENV}`;
  try {
    let existing = "";
    try {
      existing = await readFile(path, "utf8");
    } catch {
      // 아직 없으면 appendFile이 만든다.
    }
    if (existing.includes(directive)) return;
    const prefix = existing.length > 0 && !existing.endsWith("\n") ? "\n" : "";
    await appendFile(path, `${prefix}${directive}\n`, "utf8");
  } catch {
    // hook 실패가 harness를 멈추게 하지 않는다.
  }
}

function terminalHookOf(env: LocalContext["env"]) {
  const raw = env.get(TERMINAL_HOOK_ENV);
  if (raw === undefined || raw === "") return null;
  try {
    const parsed = terminalHookEnvSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Node `connect({ path })`는 POSIX unix socket과 Windows named pipe를 같은 API로 연다.
function connectSocket(path: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect({ path });
    socket.once("error", reject);
    socket.once("connect", () => {
      socket.off("error", reject);
      // 처리하지 않은 'error' event는 process를 죽인다. 연결 뒤의 실패는 보낸 것으로 친다.
      socket.on("error", () => {});
      resolve(socket);
    });
  });
}

async function writeLine(
  path: string,
  line: string,
  deadlineMs: number,
): Promise<void> {
  let socket: Socket | undefined;
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const send = (async () => {
    const connected = await connectSocket(path);
    if (done) {
      connected.destroy();
      return;
    }
    socket = connected;
    await new Promise<void>((resolve, reject) => {
      connected.write(`${line}\n`, (error) =>
        error ? reject(error) : resolve(),
      );
    });
  })().catch(() => {});
  try {
    await Promise.race([
      send,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, deadlineMs);
      }),
    ]);
  } finally {
    done = true;
    clearTimeout(timer);
    socket?.destroy();
  }
}

// 긴 마지막 답 하나가 turn 끝 신호째 버려지면 안 되어 최상위 글 field만 자른다.
function shortened(payload: unknown): unknown {
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return payload;
  }
  return Object.fromEntries(
    Object.entries(payload).map(([key, value]) => [
      key,
      typeof value === "string"
        ? value.slice(0, HOOK_TEXT_FIELD_MAX_CHARS)
        : value,
    ]),
  );
}

async function runTuiHook(
  id: unknown,
  ctx: LocalContext,
): Promise<Result<void>> {
  const target = terminalHookOf(ctx.env);
  const launch = terminalTuiIdSchema.safeParse(id);
  if (target === null || !launch.success || ctx.launchTui === undefined) {
    return err({
      code: "invalid_input",
      message: "A TUI launch requires a request from this terminal tab.",
    });
  }
  const failed = (): Result<never> =>
    err({
      code: "unavailable",
      message: "The terminal tab did not send a TUI launch command.",
    });
  const socket = connect({ path: target.socket });
  const disconnected = new AbortController();
  socket.once("close", () => disconnected.abort());
  socket.on("error", () => socket.destroy());
  socket.setTimeout(3_000, () => socket.destroy());
  try {
    const command = await new Promise<unknown>((resolve) => {
      let received = "";
      let waiting = true;
      socket.once("close", () => resolve(undefined));
      socket.once("connect", () =>
        socket.write(
          `${JSON.stringify({ key: target.key, launch: launch.data })}\n`,
        ),
      );
      socket.setEncoding("utf8");
      socket.on("data", (chunk: string) => {
        received += chunk;
        if (received.length > HOOK_PAYLOAD_MAX_BYTES) {
          socket.destroy();
          return;
        }
        let end = received.indexOf("\n");
        while (end !== -1) {
          const line = received.slice(0, end);
          received = received.slice(end + 1);
          if (waiting) {
            waiting = false;
            socket.setTimeout(0);
            try {
              resolve(JSON.parse(line));
            } catch {
              resolve(undefined);
            }
          } else if (line === "stop") {
            disconnected.abort();
          }
          end = received.indexOf("\n");
        }
      });
    });
    const parsed = terminalTuiCommandSchema.safeParse(command);
    if (!parsed.success) return failed();
    let status: Result<void> = failed();
    try {
      await ctx.launchTui(parsed.data, disconnected.signal, (result) => {
        status = result;
        socket.write(`${JSON.stringify(result.ok ? { ok: true } : result)}\n`);
      });
    } catch {
      return err({
        code: "unavailable",
        message: "The TUI process tree did not confirm shutdown.",
      });
    }
    await new Promise<void>((resolve) => {
      if (socket.destroyed) resolve();
      else socket.end(status.ok ? "exit\n" : "", resolve);
    });
    return status;
  } finally {
    socket.destroy();
  }
}

async function runHook(
  input: Record<string, unknown>,
  ctx: LocalContext,
): Promise<Result<unknown, LophnError>> {
  if (input.harness === "tui") return runTuiHook(input.event, ctx);
  const rawStdout = hookStdout(String(input.harness), String(input.event));
  // 빈 문자열("")은 stdout에 아무것도 쓰지 않아야 하므로 undefined로 넘긴다(CLI output은 ""을 `""\n`으로 찍는다).
  const stdout = rawStdout === null || rawStdout === "" ? undefined : rawStdout;
  const target = terminalHookOf(ctx.env);
  if (target === null) return ok(stdout);
  if (input.harness === "claude" && input.event === "SessionStart") {
    await stripTerminalHookFromClaudeEnvFile(ctx.env);
  }
  const startedAt = Date.parse(ctx.now());
  // `--gui` shell 함수는 `--` 뒤에 CLI 인자들을 그대로 넘긴다. 잘못된 resume id는 바로 알려 준다.
  let guiExtra: { resume?: string; args: string[] } | undefined;
  if (
    input.event === TERMINAL_GUI_EVENT &&
    ctx.extraArgs !== undefined &&
    ctx.extraArgs.length > 0
  ) {
    // plugin harness의 표는 이 process에 없다. 인자는 풀지 않고 넘기고 core가 등록의 `session.resume`으로 푼다.
    if (!Object.hasOwn(HARNESS_ADAPTERS, String(input.harness))) {
      guiExtra = { args: [...ctx.extraArgs] };
    } else {
      const parsedArgs = parseGuiLaunchArgs(
        String(input.harness),
        ctx.extraArgs,
      );
      if (!parsedArgs.ok) {
        return err({ code: "invalid_input", message: parsedArgs.message });
      }
      guiExtra = parsedArgs;
    }
  }
  try {
    let parsed: unknown = {};
    if (guiExtra === undefined) {
      // 기한 뒤 매달린 읽기는 그대로 둔다. cliMain이 끝에서 process.exit하므로 process를 붙잡지 않는다.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const text = await Promise.race([
        ctx.stdin(),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), HOOK_DEADLINE_MS);
        }),
      ]).finally(() => clearTimeout(timer));
      if (text === null) return ok(stdout);
      // 읽다 만 JSON은 못 읽는다.
      if (new TextEncoder().encode(text).length > HOOK_STDIN_MAX_BYTES) {
        return ok(stdout);
      }
      // PowerShell은 `$OutputEncoding`이 BOM 있는 UTF-8이면 native 명령에 파이프로 넘긴 글 앞에 BOM을 붙인다.
      // 그대로 두면 GUI 요청이 JSON parse에서 조용히 버려진다.
      const body = text.replace(/^﻿/, "");
      parsed = shortened(body.trim() === "" ? {} : JSON.parse(body));
    }
    // main은 shell이 `cd`한 뒤의 폴더를 모르므로 gui 요청에는 이 함수를 친 폴더를 더한다.
    const payload =
      input.event === TERMINAL_GUI_EVENT
        ? {
            ...(parsed as object),
            cwd: ctx.cwd,
            ...(guiExtra?.resume === undefined
              ? {}
              : { resume: guiExtra.resume }),
            ...(guiExtra !== undefined && guiExtra.args.length > 0
              ? { args: guiExtra.args }
              : {}),
          }
        : parsed;
    if (
      new TextEncoder().encode(JSON.stringify(payload)).length >
      HOOK_PAYLOAD_MAX_BYTES
    )
      return ok(stdout);
    const pid =
      input.event !== TERMINAL_GUI_EVENT && process.platform === "linux"
        ? harnessAncestorPid(process.ppid)
        : undefined;
    const line = terminalHookLineSchema.safeParse({
      v: 1,
      key: target.key,
      harness: input.harness,
      event: input.event,
      payload,
      ...(pid === undefined ? {} : { pid }),
    });
    if (line.success) {
      await writeLine(
        target.socket,
        JSON.stringify(line.data),
        Math.max(0, HOOK_DEADLINE_MS - (Date.parse(ctx.now()) - startedAt)),
      );
    }
  } catch {
    // payload가 JSON이 아니거나 socket이 없다. hook 실패가 harness를 멈추게 하지 않는다.
  }
  return ok(stdout);
}

export const HOOK_COMMANDS: readonly LocalCommand[] = [
  {
    name: "hook",
    summary: "Forward a harness hook event to the terminal hook socket",
    description:
      "Forwards harness hook JSON to the terminal socket. The terminal shell uses hook tui <id> to run a one-time TUI launch received over that socket.",
    input: z.strictObject({
      harness: z.union([harnessIdSchema, z.literal("tui")]),
      event: z.string().min(1).max(HOOK_EVENT_MAX_CHARS),
    }),
    positional: ["harness", "event"],
    effect: "write",
    run: runHook,
  },
];
