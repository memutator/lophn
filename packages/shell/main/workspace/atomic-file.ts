// shell main이 json 파일을 원자 교체로 쓰는 하나뿐인 길이다(workspaces/<workspace>.json, bookmarks.json).
// temp 파일 뒤 rename이고, 폴더 0700·파일 0600(Windows는 mode bit가 없어 기본 ACL이
// 사용자 limit이다)을 유지한다.
import { chmod, mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export type StoreError =
  | { code: "not_a_directory"; message: string }
  | { code: "unreadable"; message: string }
  | { code: "unwritable"; message: string }
  | { code: "internal"; message: string };

export type StoreResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: StoreError };

/** chmod까지 store가 쓰는 최소 fs 폭. 테스트가 가짜를 끼운다. */
export interface StoreDeps {
  chmod(path: string, mode: number): Promise<void>;
  mkdir(
    path: string,
    options: { recursive: true; mode: number },
  ): Promise<string | undefined>;
  open(path: string, flags: string, mode: number): Promise<FileHandleLike>;
  readFile(path: string): Promise<Uint8Array>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
}

/** open이 돌려주는 최소 handle 폭. */
interface FileHandleLike {
  writeFile(data: string, options: { encoding: "utf8" }): Promise<void>;
  chmod(mode: number): Promise<void>;
  close(): Promise<void>;
}

/** Linux·macOS 0700 폴더·0600 파일. Windows는 동등 ACL이 사용자 limit이다. */
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

const INTERNAL = "storage is not accessible";
// Windows에서 방금 닫힌 파일이나 인덱서·동시 읽기와 겹친 rename은 잠깐 EPERM·EBUSY·EACCES를 낸다.
const RENAME_RETRY_DELAYS_MS = [15, 30, 60, 120, 240] as const;
const TRANSIENT_RENAME_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

let tempSeq = 0;
// 같은 파일에 겹쳐 들어온 쓰기가 같은 대상에서 경쟁하지 않게 파일 경로별로 직렬화한다.
const fileQueues = new Map<string, Promise<unknown>>();

export function fsError(code: StoreError["code"]): StoreError {
  return { code, message: INTERNAL };
}

export const defaultStoreDeps: StoreDeps = {
  chmod,
  mkdir,
  open,
  readFile,
  rename,
  unlink,
};

function sleep(ms: number): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, ms);
    timer.unref?.();
  });
}

async function renameWithRetry(
  impl: StoreDeps,
  from: string,
  to: string,
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await impl.rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const delay = RENAME_RETRY_DELAYS_MS[attempt];
      if (
        process.platform !== "win32" ||
        delay === undefined ||
        code === undefined ||
        !TRANSIENT_RENAME_CODES.has(code)
      ) {
        throw error;
      }
      await sleep(delay);
    }
  }
}

async function writeOnce(
  file: string,
  content: string,
  impl: StoreDeps,
): Promise<StoreResult<null>> {
  // 매 쓰기마다 고유 임시 이름을 써 동시 프로세스나 잔여 핸들과 충돌하지 않는다.
  const temp = `${file}.${process.pid}.${++tempSeq}.tmp`;
  try {
    await impl.mkdir(dirname(file), { recursive: true, mode: DIR_MODE });
    const handle = await impl.open(temp, "w", FILE_MODE);
    try {
      await handle.writeFile(content, { encoding: "utf8" });
      await handle.chmod(FILE_MODE);
    } finally {
      await handle.close();
    }
    await renameWithRetry(impl, temp, file);
    // umask가 mode를 좁혔을 수 있다. rename 뒤 파일 mode를 고정한다.
    await impl.chmod(file, FILE_MODE).catch(() => {});
    return { ok: true, value: null };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // 직전 파일을 그대로 둔다. temp만 뺀다.
    await impl.unlink(temp).catch(() => {});
    if (code === "ENOTDIR" || code === "EEXIST" || code === "EISDIR") {
      return { ok: false, error: fsError("not_a_directory") };
    }
    if (
      code === "EACCES" ||
      code === "EPERM" ||
      code === "EBUSY" ||
      code === "EROFS"
    ) {
      return { ok: false, error: fsError("unwritable") };
    }
    return { ok: false, error: fsError("internal") };
  }
}

/** 원자 교체로 쓴다. 같은 경로의 동시 쓰기는 순서대로 처리하고 실패하면 기존 파일을 그대로 둔다. */
export async function writeFileAtomic(
  file: string,
  content: string,
  deps: Partial<StoreDeps> = {},
): Promise<StoreResult<null>> {
  const impl: StoreDeps = { ...defaultStoreDeps, ...deps };
  const key = resolve(file);
  const previous = fileQueues.get(key) ?? Promise.resolve();
  const next = previous
    .catch(() => {})
    .then(() => writeOnce(file, content, impl));
  fileQueues.set(key, next);
  try {
    return await next;
  } finally {
    if (fileQueues.get(key) === next) fileQueues.delete(key);
  }
}
