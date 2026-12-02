import { spawn } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  readFileSync,
  statSync,
} from "node:fs";
import { resolve, win32 } from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { errorCode, type LophnError } from "../../../base/errors.ts";
import {
  nodeTreeDeps,
  resolveCliCommand,
  signalTree,
  treeGone,
} from "../../../base/os/mod.ts";
import type { CliProcess, CliSpawn } from "../../../protocol/acp/mod.ts";
import { treeSpawnOptions } from "../security/tree-kill.ts";

const DRAIN_MS = 250;
const KILL_GRACE_MS = 3000;
const GROUP_CHECK_MS = 50;

// core와 coding agent CLI 사이에 끼는 작은 watchdog이다.
// - stdin/stdout/stderr은 CLI가 그대로 물려받아(inherit) 바이트 복사·지연이 없다.
// - core가 crash·SIGKILL로 죽으면 IPC 채널이 닫혀(`disconnect`) POSIX는 같은 process group(-pid) 전체를,
//   Windows는 `taskkill /PID <cli> /T /F`로 CLI 트리를 즉시 끝낸다.
// - inline 스크립트라 개발·e2e·번들 설치본 모두 별도 entry 없이 같은 길로 돈다.
const WATCHDOG_SCRIPT = `
const { spawn, spawnSync } = require("node:child_process");
const win = process.platform === "win32";
let cli = null;
let killing = false;
function exitWith(code) {
  process.exit(code !== null && code !== undefined ? code : 1);
}
function killTree() {
  if (killing) return;
  killing = true;
  if (!cli || !cli.pid) {
    process.exit(1);
    return;
  }
  if (win) {
    try {
      spawnSync("taskkill", ["/PID", String(cli.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } catch {}
    process.exit(1);
    return;
  }
  try { process.kill(-process.pid, "SIGTERM"); } catch {}
  setTimeout(() => {
    try { process.kill(-process.pid, "SIGKILL"); } catch {}
    process.exit(1);
  }, 1500).unref();
}
if (!win) {
  // core가 process group(-pid)에 보낸 SIGTERM에 watchdog이 CLI보다 먼저 죽지 않게 붙든다.
  process.on("SIGTERM", () => {
    if (!cli) {
      killing = true;
      process.exit(1);
    }
  });
}
process.on("disconnect", killTree);
process.once("message", (msg) => {
  if (killing) {
    process.exit(1);
    return;
  }
  const fail = (err) => {
    const code = err && typeof err.code === "string" ? err.code : undefined;
    if (process.connected) {
      try {
        process.send({ type: "error", code }, () => process.exit(1));
        setTimeout(() => process.exit(1), 200).unref();
        return;
      } catch {}
    }
    process.exit(1);
  };
  try {
    cli = spawn(msg.command, msg.args, {
      cwd: msg.cwd,
      env: msg.env,
      stdio: ["inherit", "inherit", "inherit"],
      windowsHide: true,
      ...(msg.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    });
  } catch (err) {
    fail(err);
    return;
  }
  cli.on("error", fail);
  cli.on("exit", (code, signal) => {
    if (killing && !win) {
      try { process.kill(-process.pid, "SIGKILL"); } catch {}
      process.exit(1);
      return;
    }
    if (process.connected) {
      try {
        process.send({ type: "exit", code, signal }, () => exitWith(code));
        setTimeout(() => exitWith(code), 200).unref();
        return;
      } catch {}
    }
    exitWith(code);
  });
  if (killing) killTree();
});
`;

type WatchdogMessage =
  | { type: "error"; code?: string }
  | { type: "exit"; code: number | null; signal?: string | null };

type Env = Readonly<Record<string, string | undefined>>;

function startError(
  command: string,
  cwd: string,
  env: Env,
  cause: unknown,
): LophnError {
  const code = errorCode(cause);
  if (code === "ENOENT" && process.platform !== "win32" && existsSync(cwd)) {
    const directories = command.includes("/")
      ? [cwd]
      : (env.PATH ?? "/usr/bin:/bin").split(":");
    // Node도 interpreter나 dynamic loader가 없으면 ENOENT를 낸다.
    if (!directories.some((dir) => existsSync(resolve(cwd, dir, command)))) {
      return {
        code: "not_found",
        message: `\`${command}\` was not found on PATH.`,
      };
    }
  }
  return {
    code: "unavailable",
    message: `Could not start \`${command}\`${code ? ` (${code})` : ""}.`,
  };
}

// watchdog을 띄우기 전에 동기 검증으로 없는 명령·cwd를 바로 거른다(호출자가 pid === undefined와 startError를 동기로 본다).
function preflightCommand(
  platform: NodeJS.Platform,
  command: string,
  resolvedCommand: string,
  cwd: string,
  env: Env,
): LophnError | null {
  const cwdStat = statSync(cwd, { throwIfNoEntry: false });
  if (!cwdStat?.isDirectory()) {
    return startError(command, cwd, env, { code: "ENOENT" });
  }
  if (platform === "win32") return null;
  const candidates = resolvedCommand.includes("/")
    ? [resolve(cwd, resolvedCommand)]
    : (env.PATH ?? "/usr/bin:/bin")
        .split(":")
        .map((dir) => resolve(cwd, dir || ".", resolvedCommand));
  const found = candidates.find((candidate) =>
    statSync(candidate, { throwIfNoEntry: false })?.isFile(),
  );
  if (found === undefined) {
    return {
      code: "not_found",
      message: `\`${command}\` was not found on PATH.`,
    };
  }
  try {
    accessSync(found, constants.X_OK);
  } catch (cause) {
    return startError(command, cwd, env, cause);
  }
  return null;
}

function watchdogEnvFor(
  cliEnv: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined) out[name] = value;
  }
  // e2e의 `processesOf(home)`이 같은 data root의 자식으로 추적할 수 있게 LOPHN_HOME을 맞춘다.
  if (cliEnv.LOPHN_HOME !== undefined) out.LOPHN_HOME = cliEnv.LOPHN_HOME;
  out.ELECTRON_RUN_AS_NODE = "1";
  delete out.NODE_OPTIONS;
  delete out.NODE_CHANNEL_FD;
  delete out.NODE_CHANNEL_SERIALIZATION_MODE;
  return out;
}

function failed(error: LophnError): CliProcess {
  return {
    pid: undefined,
    startError: Promise.resolve(error),
    write() {},
    end() {},
    kill() {},
    onStdout() {},
    onStderr: (listener) => queueMicrotask(() => listener(error.message)),
    onExit: (listener) => queueMicrotask(() => listener(null)),
  };
}

export function createCliProcesses(
  envFor: (
    given: Readonly<Record<string, string>> | undefined,
  ) => Record<string, string>,
): {
  spawn: CliSpawn;
  stopAll(): Promise<void>;
} {
  const platform = process.platform;
  const tree = nodeTreeDeps(spawn);
  const live = new Set<() => Promise<void>>();
  let stopping = false;

  const start: CliSpawn = (command, args, options) => {
    if (stopping) {
      return failed({
        code: "unavailable",
        message: "The harness host is stopping.",
      });
    }
    const cwd = options?.cwd ?? process.cwd();
    const env = envFor(options?.env);
    const run = resolveCliCommand(command, args, {
      platform,
      cwd,
      env,
      path: win32,
      isFile: (path) =>
        statSync(path, { throwIfNoEntry: false })?.isFile() ?? false,
      readText: (path) => readFileSync(path, "utf8"),
    });
    if (!run.ok) return failed(run.error);
    const preflight = preflightCommand(
      platform,
      command,
      run.value.command,
      cwd,
      env,
    );
    if (preflight !== null) return failed(preflight);
    const spawnWatchdog = () =>
      spawn(process.execPath, ["-e", WATCHDOG_SCRIPT], {
        ...treeSpawnOptions(platform),
        stdio: ["pipe", "pipe", "pipe", "ipc"],
        cwd,
        env: watchdogEnvFor(env),
      });
    let child: ReturnType<typeof spawnWatchdog>;
    try {
      child = spawnWatchdog();
    } catch (cause) {
      return failed(startError(command, cwd, env, cause));
    }

    // 죽는 사이 pipe에 쓰면 EPIPE가 온다.
    const stdin = child.stdin!;
    const stdout = child.stdout!;
    const stderr = child.stderr!;
    for (const stream of [stdin, stdout, stderr]) {
      stream.on("error", () => {});
    }
    const pid = child.pid;
    let exited: { code: number | null } | undefined;
    let reportedExit: { code: number | null } | undefined;
    let cleanup: Promise<unknown> | undefined;
    let cancelGrace: AbortController | undefined;
    const exits: Array<(code: number | null) => void> = [];
    const stderrs: Array<(text: string) => void> = [];
    let startFailure: Promise<LophnError> | undefined;
    const initialFailure =
      pid === undefined ? Promise.withResolvers<LophnError>() : null;
    if (initialFailure !== null) startFailure = initialFailure.promise;

    if (pid !== undefined && child.connected) {
      child.send(
        {
          command: run.value.command,
          args: run.value.args,
          cwd,
          env,
          ...(run.value.windowsVerbatimArguments === undefined
            ? {}
            : {
                windowsVerbatimArguments: run.value.windowsVerbatimArguments,
              }),
        },
        () => {},
      );
    }

    function exit(code: number | null) {
      if (exited !== undefined) return;
      exited = { code };
      live.delete(forceStop);
      for (const listener of exits) listener(code);
    }
    const winChildGone = () =>
      platform === "win32" &&
      (child.exitCode !== null || child.signalCode !== null);
    function kill(): void {
      if (
        exited !== undefined ||
        pid === undefined ||
        cleanup !== undefined ||
        winChildGone()
      )
        return;
      cancelGrace = new AbortController();
      const signal = cancelGrace.signal;
      cleanup = (async () => {
        const sent = await signalTree(pid, "SIGTERM", platform, tree);
        if (sent === "absent" || platform === "win32") return;
        for (let waited = 0; waited < KILL_GRACE_MS; waited += GROUP_CHECK_MS) {
          if (treeGone(pid, platform, tree) || signal.aborted) return;
          await delay(GROUP_CHECK_MS, undefined, { signal }).catch(() => {});
        }
        await signalTree(pid, "SIGKILL", platform, tree);
      })();
    }
    async function forceStop(): Promise<void> {
      if (exited !== undefined || pid === undefined) return;
      if (platform !== "win32") {
        cancelGrace?.abort();
        await signalTree(pid, "SIGKILL", platform, tree);
        return;
      }
      if (!winChildGone())
        cleanup ??= signalTree(pid, "SIGKILL", platform, tree);
      await cleanup;
    }

    child.on("message", (raw) => {
      const msg = raw as WatchdogMessage | null;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "error" && exited === undefined) {
        const error = startError(command, cwd, env, { code: msg.code });
        startFailure = Promise.resolve(error);
        reportedExit = { code: null };
        for (const listener of stderrs) listener(error.message);
      } else if (msg.type === "exit") {
        reportedExit = { code: msg.code };
      }
    });
    child.on("error", (cause) => {
      if (initialFailure === null || exited !== undefined) return;
      const error = startError(command, cwd, env, cause);
      initialFailure.resolve(error);
      for (const listener of stderrs) listener(error.message);
      exit(null);
    });
    child.once("exit", (code) => {
      const finalCode = reportedExit !== undefined ? reportedExit.code : code;
      // POSIX group은 leader가 먼저 끝나도 남을 수 있다.
      if (platform !== "win32") kill();
      // 손자가 pipe를 물려받은 경우 close를 기다리다 멈추지 않는다.
      const drained = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, DRAIN_MS);
        child.once("close", () => {
          clearTimeout(timer);
          resolve();
        });
      });
      void Promise.all([cleanup, drained]).then(() => exit(finalCode));
    });
    stderr.setEncoding("utf8").on("data", (text: string) => {
      if (exited === undefined) {
        for (const listener of stderrs) listener(text);
      }
    });
    live.add(forceStop);
    return {
      pid,
      get startError() {
        return startFailure;
      },
      write(text) {
        if (stdin.writable) stdin.write(text);
      },
      end() {
        if (stdin.writable) stdin.end();
      },
      kill,
      onStdout(listener) {
        stdout.setEncoding("utf8").on("data", (text: string) => {
          if (exited === undefined) listener(text);
        });
      },
      onStderr: (listener) => void stderrs.push(listener),
      onExit(listener) {
        if (exited === undefined) exits.push(listener);
        else {
          const { code } = exited;
          queueMicrotask(() => listener(code));
        }
      },
    };
  };

  return {
    spawn: start,
    async stopAll() {
      stopping = true;
      await Promise.all([...live].map((stop) => stop()));
    },
  };
}
