import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdir, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { type ErrorCode, err, ok, type Result } from "../../../base/mod.ts";
import type {
  BackendInvokeResult,
  BackendListResult,
  BackendObservation,
  BackendVerifyResult,
  ControlIdentity,
  InvokeBackendOptions,
  NativeWindowBackend,
  WindowIdentity,
} from "./types.ts";
import { WIN32_HELPER_SOURCE } from "./win32-helper-source.ts";

const HELPER_TIMEOUT_MS = 12_000;
const COMPILE_TIMEOUT_MS = 30_000;

const KNOWN_CODES: ReadonlySet<ErrorCode> = new Set([
  "invalid_input",
  "not_found",
  "forbidden",
  "unauthorized",
  "conflict",
  "unavailable",
  "internal",
]);

function normalizeCode(raw: unknown): ErrorCode {
  return typeof raw === "string" && KNOWN_CODES.has(raw as ErrorCode)
    ? (raw as ErrorCode)
    : "unavailable";
}

function unsupportedEnvironmentReason(
  platform: NodeJS.Platform,
  arch: string,
): string | null {
  if (platform !== "win32" || arch !== "x64") {
    return "Native window sharing is supported only on local Windows x64.";
  }
  return null;
}

export type HelperSpawner = (
  command: string,
  args: readonly string[],
) => ChildProcessWithoutNullStreams;

function defaultSpawner(
  command: string,
  args: readonly string[],
): ChildProcessWithoutNullStreams {
  return spawn(command, [...args], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });
}

function runProcess(
  spawner: HelperSpawner,
  command: string,
  args: readonly string[],
  options: {
    stdin?: string;
    timeoutMs: number;
    signal?: AbortSignal;
  },
): Promise<
  Result<{ stdout: string; stderr: string; exitCode: number | null }>
> {
  return new Promise((resolve) => {
    if (options.signal?.aborted) {
      resolve(
        err({
          code: "forbidden",
          message:
            "The native window operation was cancelled before execution.",
        }),
      );
      return;
    }

    let settled = false;
    const finish = (
      result: Result<{
        stdout: string;
        stderr: string;
        exitCode: number | null;
      }>,
    ) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (onAbort !== undefined) {
        options.signal?.removeEventListener("abort", onAbort);
      }
      resolve(result);
    };

    const child = spawner(command, args);

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // 이미 종료됨
      }
      finish(
        err({
          code: "unavailable",
          message: "The Windows automation helper timed out.",
        }),
      );
    }, options.timeoutMs);

    const onAbort =
      options.signal === undefined
        ? undefined
        : () => {
            try {
              child.kill();
            } catch {
              // 이미 종료됨
            }
            finish(
              err({
                code: "forbidden",
                message: "The native window operation was cancelled.",
              }),
            );
          };
    if (onAbort !== undefined) {
      options.signal?.addEventListener("abort", onAbort, { once: true });
    }

    child.on("error", (error) => {
      finish(
        err({
          code: "unavailable",
          message: `Failed to launch Windows automation helper: ${error.message}`,
        }),
      );
    });

    child.on("close", (exitCode) => {
      finish(
        ok({
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: Buffer.concat(stderrChunks).toString("utf8"),
          exitCode,
        }),
      );
    });

    if (options.stdin !== undefined) {
      child.stdin.end(`${options.stdin}\n`, "utf8");
    } else {
      child.stdin.end();
    }
  });
}

// invoke 전용 2단계 commit 프로토콜:
// 1) helper가 UIA 탐색·사전 검증을 마치고 `{"phase":"ready_to_invoke"}`를 보낼 때까지는 COMMIT 전이므로
//    취소·timeout·크래시가 나도 확실히 미전달(dispatched: false)이다.
// 2) `beforeCommit()`이 활성 공유·turn·최신 참조·승인을 마지막으로 통과하면 `COMMIT\n`을 보낸다.
//    거절/취소되면 `ABORT\n`을 보내 helper가 Invoke 없이 종료하게 한다.
// 3) `COMMIT`을 보낸 뒤 timeout·abort·응답 파싱 오류·비정상 종료가 발생하면 실제 Invoke가 실행됐을
//    가능성이 있으므로 반드시 `dispatched: true`(uncertain)로 보고한다.
function runInvokeHandshake(
  spawner: HelperSpawner,
  helperPath: string,
  requestJson: string,
  options: {
    timeoutMs: number;
    signal?: AbortSignal;
    beforeCommit?: () => Promise<Result<void>> | Result<void>;
  },
): Promise<BackendInvokeResult> {
  return new Promise((resolve) => {
    if (options.signal?.aborted) {
      resolve({
        ok: false,
        dispatched: false,
        code: "forbidden",
        message: "The native window action was cancelled before execution.",
      });
      return;
    }

    let settled = false;
    let commitSent = false;
    let decisionStarted = false;
    let stdoutBuf = "";
    let finalLine: string | null = null;
    let child: ChildProcessWithoutNullStreams;

    const finish = (result: BackendInvokeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (onAbort !== undefined) {
        options.signal?.removeEventListener("abort", onAbort);
      }
      resolve(result);
    };

    const sendAbortToHelper = () => {
      try {
        if (!child.stdin.destroyed && child.stdin.writable) {
          child.stdin.end("ABORT\n", "utf8");
        }
      } catch {
        // 이미 종료됨
      }
    };

    try {
      child = spawner(helperPath, []);
    } catch (error) {
      finish({
        ok: false,
        dispatched: false,
        code: "unavailable",
        message: `Failed to launch Windows automation helper: ${error instanceof Error ? error.message : String(error)}`,
      });
      return;
    }

    const timer = setTimeout(() => {
      if (!commitSent) {
        sendAbortToHelper();
      }
      try {
        child.kill();
      } catch {
        // 이미 종료됨
      }
      finish(
        commitSent
          ? {
              ok: false,
              dispatched: true,
              code: "unavailable",
              message:
                "The Windows automation helper timed out after dispatch was committed; the action outcome is uncertain.",
            }
          : {
              ok: false,
              dispatched: false,
              code: "unavailable",
              message:
                "The Windows automation helper timed out before dispatch.",
            },
      );
    }, options.timeoutMs);

    const onAbort =
      options.signal === undefined
        ? undefined
        : () => {
            if (!commitSent) {
              // COMMIT 전송 전이면 ABORT를 보내 helper가 Invoke하지 않고 종료하게 한다.
              sendAbortToHelper();
              try {
                child.kill();
              } catch {
                // 이미 종료됨
              }
              finish({
                ok: false,
                dispatched: false,
                code: "forbidden",
                message:
                  "The native window action was cancelled before dispatch.",
              });
              return;
            }
            try {
              child.kill();
            } catch {
              // 이미 종료됨
            }
            finish({
              ok: false,
              dispatched: true,
              code: "unavailable",
              message:
                "Window sharing or the turn ended after dispatch was committed; the action outcome is uncertain.",
            });
          };
    if (onAbort !== undefined) {
      options.signal?.addEventListener("abort", onAbort, { once: true });
    }

    const handleReadyToInvoke = async () => {
      if (decisionStarted || settled) return;
      decisionStarted = true;
      if (options.signal?.aborted) {
        sendAbortToHelper();
        finish({
          ok: false,
          dispatched: false,
          code: "forbidden",
          message: "The native window action was cancelled before dispatch.",
        });
        return;
      }
      if (options.beforeCommit !== undefined) {
        let checked: Result<void>;
        try {
          checked = await options.beforeCommit();
        } catch (error) {
          sendAbortToHelper();
          finish({
            ok: false,
            dispatched: false,
            code: "unavailable",
            message: `Pre-dispatch verification failed: ${error instanceof Error ? error.message : String(error)}`,
          });
          return;
        }
        if (settled) return;
        if (!checked.ok || options.signal?.aborted) {
          sendAbortToHelper();
          finish({
            ok: false,
            dispatched: false,
            code: checked.ok ? "forbidden" : checked.error.code,
            message: checked.ok
              ? "The native window action was cancelled before dispatch."
              : checked.error.message,
          });
          return;
        }
      }
      if (settled || options.signal?.aborted) {
        sendAbortToHelper();
        return;
      }
      commitSent = true;
      try {
        child.stdin.end("COMMIT\n", "utf8");
      } catch (error) {
        // 쓰기 실패 시 helper가 일부/전체를 받았을 수 있으므로 불확실로 fail closed.
        finish({
          ok: false,
          dispatched: true,
          code: "unavailable",
          message: `Failed to commit dispatch to Windows helper: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    };

    const consumeLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (line === "") return;
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        if (parsed["phase"] === "ready_to_invoke" && !decisionStarted) {
          void handleReadyToInvoke();
          return;
        }
      } catch {
        // 최종 close 시 parse 오류로 판정한다.
      }
      finalLine = line;
    };

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBuf += chunk.toString("utf8");
      for (;;) {
        const nl = stdoutBuf.indexOf("\n");
        if (nl === -1) break;
        const line = stdoutBuf.slice(0, nl);
        stdoutBuf = stdoutBuf.slice(nl + 1);
        consumeLine(line);
      }
    });

    child.stdin.on("error", () => {
      // helper가 사전 검증 실패로 먼저 종료한 경우 EPIPE를 무시하고 close에서 응답을 해석한다.
    });

    child.on("error", (error) => {
      finish({
        ok: false,
        dispatched: commitSent,
        code: "unavailable",
        message: commitSent
          ? `Windows automation helper errored after dispatch was committed: ${error.message}`
          : `Failed to launch Windows automation helper: ${error.message}`,
      });
    });

    child.on("close", () => {
      if (stdoutBuf.trim() !== "") {
        consumeLine(stdoutBuf);
        stdoutBuf = "";
      }
      if (settled) return;

      if (finalLine === null) {
        finish({
          ok: false,
          dispatched: commitSent,
          code: "unavailable",
          message: commitSent
            ? "Windows automation helper exited without a final status after dispatch was committed; outcome is uncertain."
            : "Windows automation helper exited before dispatch without a response.",
        });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        const raw = JSON.parse(finalLine) as unknown;
        if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
          throw new Error("not an object");
        }
        parsed = raw as Record<string, unknown>;
      } catch {
        finish({
          ok: false,
          dispatched: commitSent,
          code: "unavailable",
          message: commitSent
            ? "Windows automation helper returned an unreadable response after dispatch was committed; outcome is uncertain."
            : "Windows automation helper returned an unreadable response before dispatch.",
        });
        return;
      }

      if (parsed["ok"] === true) {
        finish({
          ok: true,
          dispatched: true,
          window_title: String(parsed["window_title"] ?? ""),
          control_name: String(parsed["control_name"] ?? ""),
        });
        return;
      }

      // COMMIT 이후에는 helper가 Invoke 진입 전 단계(`stage: "pre_invoke"`)에서
      // 명시적으로 `dispatched: false`를 반환한 경우만 미전달로 본다.
      // Invoke 진입 후 예외(`stage: "invoke"`)나 stage 누락은 모두 전달 가능성(uncertain)으로 처리한다.
      const explicitlyPreInvokeNotDispatched =
        parsed["dispatched"] === false && parsed["stage"] === "pre_invoke";
      const dispatched = commitSent
        ? !explicitlyPreInvokeNotDispatched
        : parsed["dispatched"] === true;

      finish({
        ok: false,
        dispatched,
        code: normalizeCode(parsed["code"]),
        message: String(
          parsed["message"] ??
            (dispatched
              ? "Target button invocation outcome is uncertain."
              : "Target button invocation failed before dispatch."),
        ),
      });
    });

    try {
      child.stdin.write(`${requestJson}\n`, "utf8");
    } catch (error) {
      finish({
        ok: false,
        dispatched: false,
        code: "unavailable",
        message: `Failed to send invoke request to Windows helper: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  });
}

export type WindowsBackendOptions = {
  readonly cacheDir?: string;
  readonly excludePids?: () => readonly number[];
  readonly platform?: NodeJS.Platform;
  readonly arch?: string;
  readonly timeoutMs?: number;
  readonly helperPath?: string;
  readonly spawnProcess?: HelperSpawner;
};

export function createWindowsNativeBackend(
  options: WindowsBackendOptions = {},
): NativeWindowBackend {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const timeoutMs = options.timeoutMs ?? HELPER_TIMEOUT_MS;
  const spawner = options.spawnProcess ?? defaultSpawner;
  const cacheDir =
    options.cacheDir ?? join(tmpdir(), "lophn-native-window-helper");
  const sourceHash = createHash("sha256")
    .update(WIN32_HELPER_SOURCE, "utf8")
    .digest("hex")
    .slice(0, 16);

  let compiledExePromise: Promise<Result<string>> | null = null;

  const ensureHelper = async (): Promise<Result<string>> => {
    const unsupported = unsupportedEnvironmentReason(platform, arch);
    if (unsupported !== null) {
      return err({ code: "unavailable", message: unsupported });
    }
    if (options.helperPath !== undefined) {
      return ok(options.helperPath);
    }
    if (compiledExePromise !== null) return compiledExePromise;

    compiledExePromise = (async () => {
      const exePath = join(cacheDir, `lophn-win-uia-${sourceHash}.exe`);
      try {
        await access(exePath);
        return ok(exePath);
      } catch {
        // 아직 컴파일되지 않았다. 아래에서 한 번만 컴파일한다.
      }

      const systemRoot = process.env["SystemRoot"] ?? "C:\\Windows";
      const fxDir = join(
        systemRoot,
        "Microsoft.NET",
        "Framework64",
        "v4.0.30319",
      );
      const cscPath = join(fxDir, "csc.exe");
      const wpfDir = join(fxDir, "WPF");

      try {
        await access(cscPath);
      } catch {
        return err({
          code: "unavailable",
          message:
            "Windows .NET Framework x64 compiler (csc.exe) is unavailable.",
        });
      }

      await mkdir(cacheDir, { recursive: true });
      const unique = `${process.pid}-${Date.now()}`;
      const csPath = join(cacheDir, `lophn-win-uia-${sourceHash}-${unique}.cs`);
      const tempExePath = join(
        cacheDir,
        `lophn-win-uia-${sourceHash}-${unique}.exe`,
      );
      await writeFile(csPath, WIN32_HELPER_SOURCE, "utf8");

      const compiled = await runProcess(
        spawner,
        cscPath,
        [
          "/nologo",
          "/platform:x64",
          "/optimize+",
          "/target:exe",
          `/out:${tempExePath}`,
          `/r:${join(wpfDir, "UIAutomationClient.dll")}`,
          `/r:${join(wpfDir, "UIAutomationTypes.dll")}`,
          `/r:${join(wpfDir, "WindowsBase.dll")}`,
          `/r:${join(fxDir, "System.Drawing.dll")}`,
          `/r:${join(fxDir, "System.Web.Extensions.dll")}`,
          `/r:${join(fxDir, "System.Core.dll")}`,
          csPath,
        ],
        { timeoutMs: COMPILE_TIMEOUT_MS },
      );
      if (!compiled.ok) return compiled;
      if (compiled.value.exitCode !== 0) {
        const detail = (compiled.value.stderr || compiled.value.stdout).trim();
        return err({
          code: "unavailable",
          message: `Failed to compile Windows UI Automation helper: ${detail.slice(0, 300)}`,
        });
      }

      try {
        await rename(tempExePath, exePath);
      } catch {
        // 다른 프로세스가 동시에 같은 hash 파일을 옮겼으면 기존 파일을 쓴다.
        try {
          await access(exePath);
        } catch {
          return ok(tempExePath);
        }
      }
      return ok(exePath);
    })();

    const result = await compiledExePromise;
    if (!result.ok) {
      compiledExePromise = null;
    }
    return result;
  };

  const excludePids = (): number[] => {
    const pids = new Set<number>([process.pid]);
    if (process.ppid > 0) pids.add(process.ppid);
    if (options.excludePids !== undefined) {
      for (const pid of options.excludePids()) {
        if (Number.isInteger(pid) && pid > 0) pids.add(pid);
      }
    }
    return [...pids];
  };

  const callHelper = async (
    payload: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Result<Record<string, unknown>>> => {
    const helper = await ensureHelper();
    if (!helper.ok) return helper;
    const ran = await runProcess(spawner, helper.value, [], {
      stdin: JSON.stringify({ ...payload, exclude_pids: excludePids() }),
      timeoutMs,
      signal,
    });
    if (!ran.ok) return ran;
    try {
      const parsed = JSON.parse(ran.value.stdout) as Record<string, unknown>;
      return ok(parsed);
    } catch {
      return err({
        code: "unavailable",
        message: "Windows automation helper returned an unreadable response.",
      });
    }
  };

  return {
    async list(signal): Promise<Result<BackendListResult>> {
      const unsupported = unsupportedEnvironmentReason(platform, arch);
      if (unsupported !== null) {
        return ok({ available: false, reason: unsupported });
      }
      const reply = await callHelper({ command: "list" }, signal);
      if (!reply.ok) {
        return reply.error.code === "unavailable"
          ? ok({ available: false, reason: reply.error.message })
          : reply;
      }
      if (reply.value["ok"] !== true) {
        const code = normalizeCode(reply.value["code"]);
        const message = String(
          reply.value["message"] ?? "Unable to list native windows.",
        );
        return code === "unavailable"
          ? ok({ available: false, reason: message })
          : err({ code, message });
      }
      return ok({
        available: true,
        windows: (reply.value["windows"] as WindowIdentity[]) ?? [],
      });
    },

    async observe(window, signal): Promise<Result<BackendObservation>> {
      const reply = await callHelper({ command: "observe", window }, signal);
      if (!reply.ok) return reply;
      if (reply.value["ok"] !== true) {
        return err({
          code: normalizeCode(reply.value["code"]),
          message: String(
            reply.value["message"] ?? "Unable to observe shared window.",
          ),
        });
      }
      return ok({
        window_title: String(reply.value["window_title"] ?? ""),
        screenshot_png_base64: String(
          reply.value["screenshot_png_base64"] ?? "",
        ),
        screenshot_sha256: String(reply.value["screenshot_sha256"] ?? ""),
        buttons: (reply.value["buttons"] as ControlIdentity[]) ?? [],
        non_invokable_button_count: Number(
          reply.value["non_invokable_button_count"] ?? 0,
        ),
      });
    },

    async verify(
      window,
      control,
      signal,
    ): Promise<Result<BackendVerifyResult>> {
      const reply = await callHelper(
        { command: "verify", window, control },
        signal,
      );
      if (!reply.ok) return reply;
      if (reply.value["ok"] !== true) {
        return err({
          code: normalizeCode(reply.value["code"]),
          message: String(
            reply.value["message"] ?? "Target button verification failed.",
          ),
        });
      }
      return ok({
        window_title: String(reply.value["window_title"] ?? ""),
        control_name: String(reply.value["control_name"] ?? ""),
      });
    },

    async invoke(
      window,
      control,
      signal,
      invokeOptions?: InvokeBackendOptions,
    ): Promise<BackendInvokeResult> {
      const helper = await ensureHelper();
      if (!helper.ok) {
        return {
          ok: false,
          dispatched: false,
          code: helper.error.code,
          message: helper.error.message,
        };
      }
      return await runInvokeHandshake(
        spawner,
        helper.value,
        JSON.stringify({
          command: "invoke",
          window,
          control,
          exclude_pids: excludePids(),
        }),
        {
          timeoutMs,
          signal,
          beforeCommit: invokeOptions?.beforeCommit,
        },
      );
    },
  };
}
