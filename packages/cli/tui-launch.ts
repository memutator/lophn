import { execFile, spawn } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { win32 } from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { err, ok, type Result } from "../base/mod.ts";
import {
  mergeCliEnv,
  nodeTreeDeps,
  resolveCliCommand,
  signalAttachedTree,
} from "../base/os/mod.ts";
import type { TuiLaunch } from "../protocol/acp/gui-session.ts";

export async function launchTui(
  launch: TuiLaunch,
  stopRequested: AbortSignal,
  started: (result: Result<void>) => void,
): Promise<void> {
  if (stopRequested.aborted) return;
  const cwd = launch.cwd ?? process.cwd();
  // The launcher uses Electron's embedded Node. The harness does not need this setting.
  const env = mergeCliEnv(process.platform, process.env, launch.env);
  delete env.ELECTRON_RUN_AS_NODE;
  const resolved = resolveCliCommand(launch.command, launch.args, {
    platform: process.platform,
    cwd,
    env,
    path: win32,
    isFile: (path) =>
      statSync(path, { throwIfNoEntry: false })?.isFile() ?? false,
    readText: (path) => readFileSync(path, "utf8"),
  });
  if (!resolved.ok) return started(resolved);
  const command = resolved.value;
  const failure = (cause: unknown) => {
    const missing =
      process.platform !== "win32" &&
      (cause as NodeJS.ErrnoException)?.code === "ENOENT" &&
      isDirectory(cwd);
    started(
      err(
        missing
          ? {
              code: "not_found",
              message: "The coding agent executable was not found.",
            }
          : {
              code: "unavailable",
              message: "The coding agent executable could not be started.",
            },
      ),
    );
  };

  const exec = promisify(execFile);
  const tty =
    process.platform !== "win32" && process.stdin.isTTY
      ? await ttyMode()
      : null;
  if (stopRequested.aborted) return;
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(command.command, command.args, {
      cwd,
      env,
      stdio: "inherit",
      windowsVerbatimArguments: command.windowsVerbatimArguments,
    });
  } catch (cause) {
    return failure(cause);
  }

  let cleanup: Promise<void> | undefined;
  const kill = () => {
    const { pid } = child;
    if (
      pid === undefined ||
      child.exitCode !== null ||
      child.signalCode !== null
    )
      return;
    cleanup ??= (async () => {
      const deps = {
        ...nodeTreeDeps(spawn),
        list: async () =>
          (
            await exec("ps", ["-A", "-o", "pid=,ppid=,lstart="], {
              timeout: 750,
            })
          ).stdout,
        remembered: new Map<number, string>(),
      };
      if (process.platform !== "win32") {
        await signalAttachedTree(pid, "SIGTERM", process.platform, deps);
        await delay(750);
      }
      const tree = await signalAttachedTree(
        pid,
        "SIGKILL",
        process.platform,
        deps,
      );
      if (tree === "failed") {
        child.kill("SIGKILL");
        throw new Error("The TUI process tree did not confirm shutdown.");
      }
    })();
    void cleanup.catch(() => {});
  };
  // The child shares the shell's foreground group. A cooked Ctrl+C can also reach Node.
  const ignoreInterrupt = () => {};
  process.on("SIGINT", ignoreInterrupt);
  process.on("SIGHUP", kill);
  process.on("SIGTERM", kill);
  stopRequested.addEventListener("abort", kill, { once: true });
  if (stopRequested.aborted) kill();
  try {
    await new Promise<void>((resolve) => {
      child.once("spawn", () => started(ok(undefined)));
      child.once("error", failure);
      child.once("close", () => resolve());
    });
  } finally {
    process.off("SIGINT", ignoreInterrupt);
    process.off("SIGHUP", kill);
    process.off("SIGTERM", kill);
    stopRequested.removeEventListener("abort", kill);
    if (cleanup !== undefined) {
      try {
        await cleanup;
      } finally {
        if (tty !== null) await stty([tty]);
        if (process.stdout.isTTY) {
          process.stdout.write("\x1b[?1049l\x1b[?25h");
        }
      }
    }
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

async function ttyMode(): Promise<string | null> {
  return (await stty(["-g"]))?.trim() || null;
}

function stty(args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const proc = spawn("stty", args, {
      stdio: ["inherit", "pipe", "ignore"],
      timeout: 500,
    });
    let output = "";
    proc.stdout.setEncoding("utf8").on("data", (text: string) => {
      output += text;
    });
    proc.once("error", () => resolve(null));
    proc.once("close", (code) => resolve(code === 0 ? output : null));
  });
}
