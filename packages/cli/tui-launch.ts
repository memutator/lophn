import { execFile, spawn } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { win32 } from "node:path";
import process from "node:process";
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
  disconnected: AbortSignal,
  started: (result: Result<void>) => void,
): Promise<void> {
  if (disconnected.aborted) return;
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
      const tree = await signalAttachedTree(pid, "SIGKILL", process.platform, {
        ...nodeTreeDeps(spawn),
        list: async () =>
          (
            await promisify(execFile)("ps", ["-A", "-o", "pid=,ppid="], {
              timeout: 2_000,
            })
          ).stdout,
      });
      if (
        tree === "failed" &&
        child.exitCode === null &&
        child.signalCode === null
      ) {
        child.kill("SIGKILL");
      }
    })();
  };
  // The child shares the shell's foreground group. A cooked Ctrl+C can also reach Node.
  const ignoreInterrupt = () => {};
  process.on("SIGINT", ignoreInterrupt);
  process.on("SIGHUP", kill);
  process.on("SIGTERM", kill);
  disconnected.addEventListener("abort", kill, { once: true });
  if (disconnected.aborted) kill();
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
    disconnected.removeEventListener("abort", kill);
    await cleanup;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
