import { constants } from "node:fs";
import { lstat, mkdir, open, realpath, rename, rm } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import process from "node:process";
import { errorCode, type OsPlatform } from "../../base/mod.ts";

const LOG_FILE_MAX_BYTES = 10 * 1024 * 1024;
const LOG_FILE_COUNT = 5;
// 매 줄마다 realpath + 6 lstat을 돌리면 trace가 켜진 느린 VPS에서 CPU를 많이 쓴다.
// open(O_NOFOLLOW) + fstat(isFile·nlink·size)은 매 쓰기마다 지키고, 전체 디렉터리·회전 file 점검은 이 간격과 회전 직전에만 돈다.
const GUARD_INTERVAL_MS = 5_000;

// H is fixed nonsecret installation input; filenames never come from a report.
// prefix는 file 이름의 앞(`platform-0.jsonl`, `core-0.jsonl`)이고 고정 값만 받는다.
export async function createLogFiles(
  root: string,
  platform: OsPlatform = process.platform,
  prefix: "platform" | "core" = "platform",
): Promise<{
  write(bytes: Uint8Array): Promise<void>;
}> {
  if (
    !isAbsolute(root) ||
    root.split(/[\\/]/).some((p) => p === "." || p === "..")
  ) {
    throw new Error("invalid log root");
  }
  const canonical = await realpath(root);
  // Windows는 `/`와 `\`를 섞어 쓰므로 resolve로 모양을 맞춰 비교한다.
  const expected =
    platform === "win32" ? resolve(root) : root.replace(/\/$/, "");
  if (canonical !== expected) throw new Error("unsafe log root");
  const directory = `${canonical}/logs`;
  try {
    await mkdir(directory, { mode: 0o700 });
  } catch (error) {
    if (errorCode(error) !== "EEXIST") throw error;
  }
  const rootInfo = await lstat(canonical);
  const directoryInfo = await lstat(directory);
  if (
    !rootInfo.isDirectory() ||
    !directoryInfo.isDirectory() ||
    directoryInfo.isSymbolicLink()
  ) {
    throw new Error("unsafe log directory");
  }
  const paths = Array.from(
    { length: LOG_FILE_COUNT },
    (_, i) => `${directory}/${prefix}-${i}.jsonl`,
  );
  async function guard() {
    if ((await realpath(canonical)) !== canonical) {
      throw new Error("unsafe root");
    }
    const current = await lstat(directory);
    if (
      !current.isDirectory() ||
      current.isSymbolicLink() ||
      current.ino !== directoryInfo.ino ||
      current.dev !== directoryInfo.dev
    )
      throw new Error("log directory changed");
    for (const path of paths) {
      try {
        const info = await lstat(path);
        if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) {
          throw new Error("unsafe log file");
        }
      } catch (error) {
        if (errorCode(error) !== "ENOENT") throw error;
      }
    }
  }
  async function remove(path: string) {
    try {
      await rm(path);
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }
  }
  await guard();
  let lastGuardAt = Date.now();
  // Repair only the fixed operational files, never ledger or arbitrary contents.
  for (const path of paths) {
    try {
      if ((await lstat(path)).size > LOG_FILE_MAX_BYTES) {
        await remove(path);
      }
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }
  }
  let knownSize = 0;
  try {
    knownSize = (await lstat(paths[0])).size;
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
  async function rotate() {
    await remove(paths[LOG_FILE_COUNT - 1]);
    for (let i = LOG_FILE_COUNT - 2; i >= 0; i--) {
      try {
        await rename(paths[i], paths[i + 1]);
      } catch (error) {
        if (errorCode(error) !== "ENOENT") throw error;
      }
    }
    knownSize = 0;
  }
  let writing = false;
  return {
    async write(bytes) {
      if (writing || bytes.length > LOG_FILE_MAX_BYTES) {
        throw new Error("invalid log write");
      }
      writing = true;
      let file: Awaited<ReturnType<typeof open>> | undefined;
      try {
        let guarded = false;
        const ensureGuard = async () => {
          if (guarded) return;
          await guard();
          lastGuardAt = Date.now();
          guarded = true;
        };
        if (Date.now() - lastGuardAt >= GUARD_INTERVAL_MS) {
          await ensureGuard();
        }
        if (knownSize + bytes.length > LOG_FILE_MAX_BYTES) {
          await ensureGuard();
          let size = 0;
          try {
            size = (await lstat(paths[0])).size;
          } catch (error) {
            if (errorCode(error) !== "ENOENT") throw error;
          }
          knownSize = size;
          if (size + bytes.length > LOG_FILE_MAX_BYTES) {
            await rotate();
          }
        }
        const openCurrent = () =>
          open(
            paths[0],
            constants.O_WRONLY |
              constants.O_APPEND |
              constants.O_CREAT |
              constants.O_NOFOLLOW,
            0o600,
          );
        file = await openCurrent();
        let info = await file.stat();
        if (!info.isFile() || info.nlink !== 1) {
          throw new Error("unsafe log file");
        }
        if (info.size + bytes.length > LOG_FILE_MAX_BYTES) {
          await file.close();
          file = undefined;
          await ensureGuard();
          await rotate();
          file = await openCurrent();
          info = await file.stat();
          if (
            !info.isFile() ||
            info.nlink !== 1 ||
            info.size + bytes.length > LOG_FILE_MAX_BYTES
          ) {
            throw new Error("unsafe log file");
          }
        }
        let offset = 0;
        while (offset < bytes.length) {
          const { bytesWritten } = await file.write(
            bytes,
            offset,
            bytes.length - offset,
          );
          if (
            !Number.isSafeInteger(bytesWritten) ||
            bytesWritten < 1 ||
            bytesWritten > bytes.length - offset
          )
            throw new Error("invalid log write count");
          offset += bytesWritten;
        }
        knownSize = info.size + bytes.length;
      } finally {
        await file?.close();
        writing = false;
      }
    },
  };
}
