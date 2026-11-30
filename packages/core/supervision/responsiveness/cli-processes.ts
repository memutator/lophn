import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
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
    const spawnChild = () =>
      spawn(run.value.command, run.value.args, {
        ...treeSpawnOptions(platform),
        cwd,
        env,
        ...(run.value.windowsVerbatimArguments === undefined
          ? {}
          : { windowsVerbatimArguments: run.value.windowsVerbatimArguments }),
      });
    let child: ReturnType<typeof spawnChild>;
    try {
      child = spawnChild();
    } catch (cause) {
      return failed(startError(command, cwd, env, cause));
    }

    // 죽는 사이 pipe에 쓰면 EPIPE가 온다.
    for (const stream of [child.stdin, child.stdout, child.stderr]) {
      stream.on("error", () => {});
    }
    const pid = child.pid;
    let exited: { code: number | null } | undefined;
    let cleanup: Promise<unknown> | undefined;
    let cancelGrace: AbortController | undefined;
    const exits: Array<(code: number | null) => void> = [];
    const stderrs: Array<(text: string) => void> = [];
    const startFailure =
      pid === undefined ? Promise.withResolvers<LophnError>() : null;

    function exit(code: number | null) {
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

    child.on("error", (cause) => {
      if (startFailure === null || exited !== undefined) return;
      const error = startError(command, cwd, env, cause);
      startFailure.resolve(error);
      for (const listener of stderrs) listener(error.message);
      exit(null);
    });
    child.once("exit", (code) => {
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
      void Promise.all([cleanup, drained]).then(() => exit(code));
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      if (exited === undefined) {
        for (const listener of stderrs) listener(text);
      }
    });
    live.add(forceStop);
    return {
      pid,
      ...(startFailure === null ? {} : { startError: startFailure.promise }),
      write(text) {
        if (child.stdin.writable) child.stdin.write(text);
      },
      end() {
        if (child.stdin.writable) child.stdin.end();
      },
      kill,
      onStdout(listener) {
        child.stdout.setEncoding("utf8").on("data", (text: string) => {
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
