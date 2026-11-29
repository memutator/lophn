import { fork } from "node:child_process";
import { createInterface } from "node:readline";
import { platformEntry } from "../install-and-update/mod.ts";
import {
  type BackendChild,
  backendEnv,
  type LaunchBackend,
} from "./backends.ts";

const HOST_ENTRY = platformEntry(import.meta.url, "pluginBackendHost");

// backend 자식 process를 `fork`로 띄운다. 폴더가 cwd이고, env에서 core의 내부 이름은 뺀다.
export function nodeLaunchBackend(
  base: Readonly<Record<string, string | undefined>> = process.env,
): LaunchBackend {
  return ({ dir, entry }): BackendChild => {
    const child = fork(HOST_ENTRY, [dir, entry], {
      cwd: dir,
      env: backendEnv(base),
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
      kill: () => {
        child.kill("SIGKILL");
      },
    };
  };
}
