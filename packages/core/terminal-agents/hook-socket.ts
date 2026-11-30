// hook의 socket 서버. TUI launcher만 응답을 받고 CLI가 끝날 때까지 연결을 둔다. POSIX는 listen 뒤
// 0600으로 좁히고, Windows named pipe는 mode가 없어 server close가 곧 정리다.

import { chmod } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { err, ok, type Result } from "../../base/mod.ts";
import type { OsPlatform } from "../../base/os/mod.ts";
import {
  terminalTuiRequestSchema,
  terminalTuiStartedSchema,
} from "../../protocol/coding-agent/terminal-hook.ts";
import type { TuiLauncher } from "./tui-launch.ts";

const SOCKET_TIMEOUT_MS = 3000;

export async function listenHooks(options: {
  socket: string;
  platform: OsPlatform;
  maxBytes: number;
  handleLine(line: string): void;
  launch?(key: string, id: string, peer: TuiLauncher): boolean;
  log(message: string): void;
}): Promise<{ stop(): Promise<void> }> {
  const open = new Set<Socket>();
  const server = createServer((connection) => {
    open.add(connection);
    connection.on("close", () => open.delete(connection));
    connection.setTimeout(SOCKET_TIMEOUT_MS, () => connection.destroy());
    connection.on("error", () => connection.destroy());
    let received = Buffer.alloc(0);
    let handled = false;
    connection.on("data", (chunk) => {
      if (handled) return;
      received = Buffer.concat([received, chunk]);
      if (received.length > options.maxBytes + 1) {
        connection.destroy();
        return;
      }
      const end = received.indexOf(0x0a);
      if (end === -1) return;
      handled = true;
      try {
        const line = received.subarray(0, end).toString("utf8");
        if (options.launch !== undefined) {
          const request = tuiRequest(line);
          if (request !== null) {
            if (
              !options.launch(
                request.key,
                request.launch,
                launcherPeer(connection),
              )
            )
              connection.end();
            return;
          }
        }
        options.handleLine(line);
      } catch {
        options.log("terminal hook line failed");
      }
      connection.end();
    });
  });
  server.on("error", () => options.log("terminal hook socket error"));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.socket, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const stop = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      for (const connection of open) connection.destroy();
    });
  if (options.platform !== "win32") {
    try {
      await chmod(options.socket, 0o600);
    } catch (cause) {
      await stop();
      throw cause;
    }
  }
  return { stop };
}

function launcherPeer(connection: Socket): TuiLauncher {
  const exited = new Set<() => void>();
  return {
    start(command) {
      return new Promise<Result<void>>((resolve) => {
        connection.setEncoding("utf8");
        let received = "";
        let starting = true;
        let started = false;
        const failed = (): Result<never> =>
          err({
            code: "unavailable",
            message:
              "The TUI launcher did not confirm that the coding agent started.",
          });
        const gone = () => resolve(failed());
        connection.once("close", gone);
        connection.on("data", (chunk: string) => {
          received += chunk;
          if (received.length > 4096) {
            connection.destroy();
            return;
          }
          let end = received.indexOf("\n");
          while (end !== -1) {
            const line = received.slice(0, end);
            received = received.slice(end + 1);
            if (starting) {
              starting = false;
              connection.off("close", gone);
              connection.setTimeout(0);
              try {
                const parsed = terminalTuiStartedSchema.safeParse(
                  JSON.parse(line),
                );
                started = parsed.success && parsed.data.ok;
                resolve(
                  parsed.success
                    ? parsed.data.ok
                      ? ok(undefined)
                      : err(parsed.data.error)
                    : failed(),
                );
              } catch {
                resolve(failed());
              }
            } else if (started && line === "exit") {
              for (const listener of exited) listener();
              return;
            }
            end = received.indexOf("\n");
          }
        });
        connection.write(`${JSON.stringify(command)}\n`);
      });
    },
    requestStop: () => {
      if (connection.writable) connection.write("stop\n");
    },
    onExit: (listener) => void exited.add(listener),
    onClose: (listener) => void connection.once("close", listener),
    close: () => void connection.destroy(),
  };
}

function tuiRequest(line: string) {
  try {
    const request = terminalTuiRequestSchema.safeParse(JSON.parse(line));
    return request.success ? request.data : null;
  } catch {
    return null;
  }
}
