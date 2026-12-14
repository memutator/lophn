import assert from "node:assert/strict";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { err, ok } from "../../../base/mod.ts";
import type { ControlIdentity, WindowIdentity } from "./types.ts";
import { createWindowsNativeBackend } from "./windows-backend.ts";

const WIN: WindowIdentity = {
  hwnd: "0x1001",
  pid: 4100,
  process_start_time: "133500000000000001",
  process_name: "DemoApp",
  app_name: "Demo App",
  class_name: "WindowsForms10.Window.8",
  title: "Demo App",
};

const CTRL: ControlIdentity = {
  runtime_id: [42, 4097, 1],
  automation_id: "btnOk",
  name: "OK",
  class_name: "Button",
  tree_path: [0, 1],
};

function createFakeChild(
  behavior: (ctx: {
    stdinLines: string[];
    stdout: PassThrough;
    close: (code: number | null) => void;
    onLine: (cb: (line: string) => void) => void;
  }) => void,
) {
  const emitter = new EventEmitter();
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const stdinLines: string[] = [];
  let lineCb: ((line: string) => void) | null = null;
  let buf = "";
  let killed = false;

  stdin.on("data", (chunk: Buffer) => {
    buf += chunk.toString("utf8");
    for (;;) {
      const idx = buf.indexOf("\n");
      if (idx === -1) break;
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line !== "") {
        stdinLines.push(line);
        lineCb?.(line);
      }
    }
  });

  const close = (code: number | null) => {
    stdout.end();
    stderr.end();
    emitter.emit("close", code);
  };

  const child = Object.assign(emitter, {
    stdin,
    stdout,
    stderr,
    kill() {
      killed = true;
      return true;
    },
  }) as unknown as ChildProcessWithoutNullStreams;

  behavior({
    stdinLines,
    stdout,
    close,
    onLine: (cb) => {
      lineCb = cb;
    },
  });

  return {
    child,
    stdinLines,
    wasKilled: () => killed,
  };
}

test("invoke COMMIT 전 beforeCommit 취소 시 ABORT를 보내고 확실히 미전달(dispatched: false)로 종료한다", async () => {
  const received: string[] = [];
  const backend = createWindowsNativeBackend({
    platform: "win32",
    arch: "x64",
    helperPath: "fake-helper.exe",
    timeoutMs: 2000,
    spawnProcess: () => {
      const fake = createFakeChild(({ stdout, close, onLine }) => {
        onLine((line) => {
          received.push(line);
          if (line.startsWith("{")) {
            stdout.write('{"phase":"ready_to_invoke"}\n');
          } else if (line === "ABORT") {
            stdout.write(
              '{"ok":false,"dispatched":false,"code":"forbidden","message":"aborted"}\n',
            );
            close(0);
          }
        });
      });
      return fake.child;
    },
  });

  const result = await backend.invoke(WIN, CTRL, undefined, {
    beforeCommit: () => err({ code: "forbidden", message: "share revoked" }),
  });

  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.dispatched, false);
  assert.strictEqual(result.code, "forbidden");
  assert.ok(received.includes("ABORT"));
  assert.ok(!received.includes("COMMIT"));
});

test("invoke COMMIT 이후 helper timeout과 응답 파싱 오류는 모두 dispatched: true(불확실)로 판정한다", async () => {
  // 1) COMMIT 이후 timeout
  const timeoutBackend = createWindowsNativeBackend({
    platform: "win32",
    arch: "x64",
    helperPath: "fake-helper.exe",
    timeoutMs: 60,
    spawnProcess: () =>
      createFakeChild(({ stdout, onLine }) => {
        onLine((line) => {
          if (line.startsWith("{")) {
            stdout.write('{"phase":"ready_to_invoke"}\n');
          }
          // COMMIT을 받고 응답 없이 멈춤
        });
      }).child,
  });

  const timedOut = await timeoutBackend.invoke(WIN, CTRL, undefined, {
    beforeCommit: () => ok(undefined),
  });
  assert.strictEqual(timedOut.ok, false);
  assert.strictEqual(timedOut.dispatched, true);
  assert.strictEqual(timedOut.code, "unavailable");

  // 2) COMMIT 이후 깨진 JSON 응답
  const parseErrBackend = createWindowsNativeBackend({
    platform: "win32",
    arch: "x64",
    helperPath: "fake-helper.exe",
    timeoutMs: 2000,
    spawnProcess: () =>
      createFakeChild(({ stdout, close, onLine }) => {
        onLine((line) => {
          if (line.startsWith("{")) {
            stdout.write('{"phase":"ready_to_invoke"}\n');
          } else if (line === "COMMIT") {
            stdout.write("{truncated-json\n");
            close(0);
          }
        });
      }).child,
  });

  const unreadable = await parseErrBackend.invoke(WIN, CTRL, undefined, {
    beforeCommit: () => ok(undefined),
  });
  assert.strictEqual(unreadable.ok, false);
  assert.strictEqual(unreadable.dispatched, true);
  assert.strictEqual(unreadable.code, "unavailable");

  // 3) COMMIT 이후 helper 내부 최종 재검증이 stage: "pre_invoke" + dispatched: false로 중단한 경우만 미전달이다.
  const preInvokeFailBackend = createWindowsNativeBackend({
    platform: "win32",
    arch: "x64",
    helperPath: "fake-helper.exe",
    timeoutMs: 2000,
    spawnProcess: () =>
      createFakeChild(({ stdout, close, onLine }) => {
        onLine((line) => {
          if (line.startsWith("{")) {
            stdout.write('{"phase":"ready_to_invoke"}\n');
          } else if (line === "COMMIT") {
            stdout.write(
              '{"ok":false,"dispatched":false,"stage":"pre_invoke","code":"conflict","message":"button changed before invoke"}\n',
            );
            close(0);
          }
        });
      }).child,
  });

  const notDispatched = await preInvokeFailBackend.invoke(
    WIN,
    CTRL,
    undefined,
    { beforeCommit: () => ok(undefined) },
  );
  assert.strictEqual(notDispatched.ok, false);
  assert.strictEqual(notDispatched.dispatched, false);
  assert.strictEqual(notDispatched.code, "conflict");

  // 4) Invoke 진입 후 예외(stage: "invoke")나 stage 누락 응답은 전달 여부를 배제할 수 없으므로 반드시 dispatched: true다.
  for (const line of [
    '{"ok":false,"dispatched":true,"stage":"invoke","code":"not_found","message":"element unavailable after invoke started"}\n',
    '{"ok":false,"dispatched":false,"code":"unavailable","message":"missing pre_invoke stage marker"}\n',
  ]) {
    const postInvokeErrBackend = createWindowsNativeBackend({
      platform: "win32",
      arch: "x64",
      helperPath: "fake-helper.exe",
      timeoutMs: 2000,
      spawnProcess: () =>
        createFakeChild(({ stdout, close, onLine }) => {
          onLine((reqLine) => {
            if (reqLine.startsWith("{")) {
              stdout.write('{"phase":"ready_to_invoke"}\n');
            } else if (reqLine === "COMMIT") {
              stdout.write(line);
              close(0);
            }
          });
        }).child,
    });

    const uncertain = await postInvokeErrBackend.invoke(WIN, CTRL, undefined, {
      beforeCommit: () => ok(undefined),
    });
    assert.strictEqual(uncertain.ok, false);
    assert.strictEqual(uncertain.dispatched, true);
  }

  // 5) Invoke 진입 후 직렬화/stdout 오류로 helper가 응답 없이 비정상 종료(exit code 1)해도 dispatched: true(불확실)다.
  const crashAfterCommitBackend = createWindowsNativeBackend({
    platform: "win32",
    arch: "x64",
    helperPath: "fake-helper.exe",
    timeoutMs: 2000,
    spawnProcess: () =>
      createFakeChild(({ stdout, close, onLine }) => {
        onLine((reqLine) => {
          if (reqLine.startsWith("{")) {
            stdout.write('{"phase":"ready_to_invoke"}\n');
          } else if (reqLine === "COMMIT") {
            close(1);
          }
        });
      }).child,
  });
  const crashed = await crashAfterCommitBackend.invoke(WIN, CTRL, undefined, {
    beforeCommit: () => ok(undefined),
  });
  assert.strictEqual(crashed.ok, false);
  assert.strictEqual(crashed.dispatched, true);
});
