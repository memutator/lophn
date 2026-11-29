// binary가 명령에 끼우는 사람의 터미널이다(`CommandTerminal`). node 전용이라 명령 표(`commands/`)는 이 file을 import하지 않는다.
// 묻는 글과 안내는 stderr로 쓴다: `--json`이면 stdout에는 결과 JSON 하나만 있어야 한다.
import { Buffer } from "node:buffer";
import process from "node:process";
import { createInterface } from "node:readline/promises";
import { err, ok, type Result } from "../base/mod.ts";
import { SECRET_INPUT_MAX_BYTES } from "../protocol/secrets/secrets.ts";
import type { CommandTerminal } from "./commands/types.ts";

export function processTerminal(env: {
  get(name: string): string | undefined;
}): CommandTerminal {
  const interactive = process.stdin.isTTY === true;
  const handlers = new Set<() => void>();
  const interrupt = () => {
    for (const handler of handlers) handler();
  };
  return {
    interactive,
    print(text) {
      process.stderr.write(`${text}\n`);
    },
    secret(prompt) {
      if (!interactive) {
        return Promise.resolve(
          err({
            code: "invalid_input",
            message: "there is no terminal to type the value into",
          }),
        );
      }
      const stdin = process.stdin;
      const { promise, resolve } = Promise.withResolvers<Result<string>>();
      let value = "";
      const finish = (result: Result<string>) => {
        stdin.off("data", onData);
        stdin.setRawMode(false);
        stdin.pause();
        process.stderr.write("\n");
        resolve(result);
      };
      // raw mode라 echo가 없고 Ctrl-C도 글자로 온다.
      const onData = (chunk: Buffer) => {
        for (const char of chunk.toString("utf8")) {
          if (char === "\r" || char === "\n" || char === "\u0004") {
            return finish(ok(value));
          }
          if (char === "\u0003") {
            return finish(err({ code: "invalid_input", message: "cancelled" }));
          }
          if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
          else if (char >= " ") value += char;
        }
      };
      process.stderr.write(prompt);
      stdin.setRawMode(true);
      stdin.resume();
      stdin.on("data", onData);
      return promise;
    },
    async line(prompt, signal) {
      if (!interactive || signal?.aborted) return null;
      const reader = createInterface({
        input: process.stdin,
        output: process.stderr,
      });
      // readline이 TTY를 raw mode로 두는 동안 Ctrl-C는 process가 아니라 여기로 온다.
      reader.on("SIGINT", interrupt);
      try {
        return await reader.question(prompt, signal ? { signal } : {});
      } catch {
        return null;
      } finally {
        reader.close();
      }
    },
    async stdin() {
      const chunks: Uint8Array[] = [];
      let total = 0;
      for await (const chunk of process.stdin) {
        chunks.push(chunk);
        total += chunk.length;
        // 받는 route의 상한을 넘으면 넘은 것을 알 만큼만 읽고 멈춘다.
        if (total > SECRET_INPUT_MAX_BYTES) break;
      }
      return new Uint8Array(Buffer.concat(chunks));
    },
    env: (name) => env.get(name),
    onInterrupt(handler) {
      if (handlers.size === 0) process.on("SIGINT", interrupt);
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
        if (handlers.size === 0) process.off("SIGINT", interrupt);
      };
    },
  };
}
