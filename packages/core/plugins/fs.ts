import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname } from "node:path";
import { errorCode } from "../../base/mod.ts";

// plugin 폴더와 log file이 닿는 파일 시스템이다. code는 이 port로만 읽고 쓴다(test는 임시 폴더 위의 node 구현을 쓴다).
export type DirEntry = {
  name: string;
  kind: "file" | "dir" | "symlink" | "other";
};

export type PluginFs = {
  // 폴더가 없으면 null이다.
  list(dir: string): Promise<DirEntry[] | null>;
  // symlink를 따라간 종류다. 없으면 null이다.
  kindOf(path: string): Promise<"file" | "dir" | "other" | null>;
  readFile(path: string): Promise<Uint8Array>;
  realpath(path: string): Promise<string>;
  // 없으면 null이다.
  readText(path: string): Promise<string | null>;
  appendText(path: string, text: string): Promise<void>;
  // 없으면 0이다.
  size(path: string): Promise<number>;
  rename(from: string, to: string): Promise<void>;
  // 폴더가 없으면 만든다(중간 폴더까지).
  mkdir(path: string): Promise<void>;
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  // file과 폴더를 아래까지 지운다. 없으면 그대로다.
  remove(path: string): Promise<void>;
};

const missing = (thrown: unknown) =>
  errorCode(thrown) === "ENOENT" || errorCode(thrown) === "ENOTDIR";

export const nodePluginFs: PluginFs = {
  async list(dir) {
    try {
      return (await readdir(dir, { withFileTypes: true })).map((entry) => ({
        name: entry.name,
        kind: entry.isSymbolicLink()
          ? "symlink"
          : entry.isDirectory()
            ? "dir"
            : entry.isFile()
              ? "file"
              : "other",
      }));
    } catch (thrown) {
      if (missing(thrown)) return null;
      throw thrown;
    }
  },
  async kindOf(path) {
    try {
      const info = await stat(path);
      return info.isFile() ? "file" : info.isDirectory() ? "dir" : "other";
    } catch (thrown) {
      if (missing(thrown)) return null;
      throw thrown;
    }
  },
  readFile: (path) => readFile(path),
  realpath: (path) => realpath(path),
  async readText(path) {
    try {
      return await readFile(path, "utf8");
    } catch (thrown) {
      if (missing(thrown)) return null;
      throw thrown;
    }
  },
  async appendText(path, text) {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await appendFile(path, text, { mode: 0o600 });
  },
  async size(path) {
    try {
      return (await stat(path)).size;
    } catch (thrown) {
      if (missing(thrown)) return 0;
      throw thrown;
    }
  },
  rename: (from, to) => rename(from, to),
  async mkdir(path) {
    await mkdir(path, { recursive: true, mode: 0o700 });
  },
  writeFile: (path, bytes) => writeFile(path, bytes, { mode: 0o600 }),
  remove: (path) => rm(path, { recursive: true, force: true }),
};
