import { execFile, fork, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { nodeTreeDeps, signalAttachedTree } from "../../base/os/mod.ts";
import { platformEntry } from "../install-and-update/mod.ts";
import {
  type BackendChild,
  backendEnv,
  type LaunchBackend,
} from "./backends.ts";

const HOST_ENTRY = platformEntry(import.meta.url, "pluginBackendHost");

// backend 자식 process를 `fork`로 띄운다. 폴더(승인한 사본)가 cwd이고, env는 사람의 login shell env(`base`)에서 core의 내부 이름을 뺀 것이다:
// plugin이 띄우는 CLI가 사람의 PATH에서 찾혀야 한다.
export function nodeLaunchBackend(
  base: () => Promise<Readonly<Record<string, string | undefined>>>,
): LaunchBackend {
  return async ({ dir, entry }): Promise<BackendChild> => {
    const child = fork(HOST_ENTRY, [dir, entry], {
      cwd: dir,
      env: backendEnv(await base()),
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    return {
      send: (message) => {
        if (child.connected) child.send(message as never);
      },
      onMessage: (handler) => child.on("message", handler),
      onLine(handler) {
        for (const stream of ["stdout", "stderr"] as const) {
          const source = child[stream];
          if (source !== null) {
            createInterface({ input: source }).on("line", (text) =>
              handler(stream, text),
            );
          }
        }
      },
      onExit(handler) {
        let done = false;
        const once = (code: number | null, signal: string | null) => {
          if (done) return;
          done = true;
          handler({ code, signal });
        };
        child.on("exit", once);
        child.on("error", (thrown) => {
          // 띄우지 못했거나 보내다 끊긴 것이다. 끝난 것으로 센다.
          if (child.exitCode === null && child.signalCode === null) {
            once(null, thrown.message);
          }
        });
      },
      async kill() {
        if (
          child.pid === undefined ||
          child.exitCode !== null ||
          child.signalCode !== null
        )
          return;
        const result = await signalAttachedTree(
          child.pid,
          "SIGKILL",
          process.platform,
          {
            ...nodeTreeDeps(spawn),
            list: async () =>
              (
                await promisify(execFile)("ps", ["-A", "-o", "pid=,ppid="], {
                  timeout: 1000,
                })
              ).stdout,
          },
        );
        if (
          result === "failed" &&
          child.exitCode === null &&
          child.signalCode === null
        ) {
          child.kill("SIGKILL");
        }
      },
    };
  };
}
