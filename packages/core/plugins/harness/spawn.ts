import { spawn } from "node:child_process";
import process from "node:process";
import type { CliSpawn } from "../../../protocol/acp/mod.ts";

const DRAIN_MS = 250;

// backend 자식 process가 harness CLI를 띄우는 spawn이다. env는 이 process의 env(사람의 login env에서 core 내부 이름을 뺀 것) 위에 그 run의
// env를 얹는다. CLI는 자기 process group으로 띄우고 group째 끈다: CLI가 띄운 명령이 CLI가 죽은 뒤에도 남지 않게 한다.
export const spawnCli: CliSpawn = (command, args, options) => {
  const child = spawn(command, [...args], {
    cwd: options?.cwd,
    env: { ...process.env, ...options?.env },
    detached: process.platform !== "win32",
  });
  // 죽는 사이 쓰면 EPIPE 같은 'error'가 오고, 처리하지 않으면 process가 죽는다.
  for (const stream of [child.stdin, child.stdout, child.stderr]) {
    stream.on("error", () => {});
  }
  const exits: Array<(code: number | null) => void> = [];
  const stderrs: Array<(text: string) => void> = [];
  let exited = false;
  const exit = (code: number | null) => {
    if (exited) return;
    exited = true;
    exits.forEach((listener) => listener(code));
  };
  // 시작하지 못하면 'error'가 오고 원인(ENOENT, EACCES)은 stderr로 먼저 보낸다.
  child.on("error", (error) => {
    if (child.pid !== undefined) return;
    stderrs.forEach((listener) => listener(error.message));
    exit(null);
  });
  // `exit`는 stdout을 다 읽기 전에 올 수 있어 `close`(다 읽음)나 잠깐 뒤 중 먼저 온 때에 알린다.
  child.on("exit", (code) => {
    const timer = setTimeout(() => exit(code), DRAIN_MS);
    child.once("close", () => {
      clearTimeout(timer);
      exit(code);
    });
  });
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    if (!exited) stderrs.forEach((listener) => listener(text));
  });
  return {
    pid: child.pid,
    write(text) {
      if (child.stdin.writable) child.stdin.write(text);
    },
    end() {
      if (child.stdin.writable) child.stdin.end();
    },
    kill() {
      if (child.pid === undefined || process.platform === "win32") {
        child.kill("SIGTERM");
        return;
      }
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // 이미 끝난 group이다.
      }
    },
    onStdout(listener) {
      child.stdout.setEncoding("utf8").on("data", (text: string) => {
        if (!exited) listener(text);
      });
    },
    onStderr: (listener) => void stderrs.push(listener),
    onExit: (listener) => void exits.push(listener),
  };
};
