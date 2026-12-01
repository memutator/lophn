// release 준비의 git extract. 연결된 실제 source 경계에서 지정한
// commit의 tree object만 읽는다. working tree 변경·uncommitted 파일·symlink 자체·
// git 관리 정보·개발 credential·agent 도구·임시 설정은 bundle에 넣지 않는다.
// git 권한은 source 경계의 read뿐이다. argv 배열만 쓰고 shell은 쓰지 않는다.
import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import type { Stats } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { err, ok, type Result } from "../../../../base/mod.ts";
import { RELEASE_BUNDLE_MAX_BYTES } from "../../../../protocol/apps/releases.ts";
import { lophnCreatedPaths } from "../../../../protocol/projects/lophn-files.ts";

type ExtractedFile = {
  path: string;
  bytes: Uint8Array;
};

type ExtractFailure = {
  code: "invalid_input";
  reason:
    | "git_not_found"
    | "source_outside_boundary"
    | "commit_unknown"
    | "working_tree_changed"
    | "uncommitted_file"
    | "symlink_itself"
    | "git_metadata"
    | "git_failed";
};

// extract는 git 실행을 직접 하지 않는다. git 실행은 주입한다(테스트와 어댑터).
export type GitRunner = {
  // argv 전체를 받아 stdout을 돌려준다. 실패면 err이다. shell을 쓰지 않는다.
  run(args: readonly string[]): Promise<Result<Uint8Array>>;
};

type ExtractInput = {
  // 연결된 실제 source 경계(app.source_path). 밖의 경로는 거절이다.
  sourceRoot: string;
  // 완전한 40-hex commit ID다. 단축 hash는 받지 않는다.
  commit: string;
  // source가 실제 디렉터리·git root인지 확인한다. 없으면 realpath와 git로 본다.
  // 스크립트 테스트는 이미 안쪽이라고 답하는 함수를 넣는다.
  boundary?: (root: string) => Promise<Result<string, ExtractFailure>>;
};

const ISOCT = /^[0-9a-f]{40}$/;

function validCommit(commit: string): boolean {
  return ISOCT.test(commit);
}

function fail(reason: ExtractFailure["reason"]): Result<never, ExtractFailure> {
  return err({ code: "invalid_input", reason });
}

function decode(result: Result<Uint8Array, unknown>): string {
  if (!result.ok) return "";
  return new TextDecoder().decode(result.value);
}

export const GIT_NOT_FOUND =
  "git was not found; install git and make sure it is on PATH";

// 실제 git. argv 배열만 넘기고 shell은 쓰지 않는다. spawn 실패는 `unavailable`, git의 실패 종료는 `invalid_input`이다.
export function gitCommandRunner(): GitRunner {
  return {
    async run(args) {
      const child = spawn("git", [...args], {
        stdio: ["ignore", "pipe", "ignore"],
      });
      const chunks: Buffer[] = [];
      let size = 0;
      // bundle 상한보다 큰 blob은 어차피 bundle에 들 수 없다.
      let tooLarge = false;
      child.stdout.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > RELEASE_BUNDLE_MAX_BYTES) {
          tooLarge = true;
          child.kill();
          return;
        }
        chunks.push(chunk);
      });
      // spawn 실패(ENOENT 등)를 듣지 않으면 unhandled 'error'로 process가 죽는다.
      const code = await new Promise<number | Error>((resolve) => {
        child.on("error", resolve);
        child.on("close", (code) => resolve(code ?? 1));
      });
      if (code instanceof Error) {
        return err({
          code: "unavailable",
          message:
            (code as NodeJS.ErrnoException).code === "ENOENT"
              ? GIT_NOT_FOUND
              : code.message,
        });
      }
      if (tooLarge) {
        return err({
          code: "invalid_input",
          message: "git output is too large",
        });
      }
      if (code !== 0) {
        return err({ code: "invalid_input", message: "git failed" });
      }
      return ok(new Uint8Array(Buffer.concat(chunks)));
    },
  };
}

// source 경계가 실제 디렉터리이고 git 저장소인지 확인한다. 밖 경로는 거절이다.
async function requireRepository(
  git: GitRunner,
  root: string,
): Promise<Result<string, ExtractFailure>> {
  let info: Stats;
  try {
    info = await stat(root);
  } catch {
    return fail("source_outside_boundary");
  }
  if (!info.isDirectory()) return fail("source_outside_boundary");
  // symlink로 들어온 root도 realpath가 git root와 같으면 같은 경계다.
  let real: string;
  try {
    real = await realpath(root);
  } catch {
    return fail("source_outside_boundary");
  }
  const rev = await git.run(["-C", real, "rev-parse", "--is-inside-work-tree"]);
  if (!rev.ok && rev.error.code === "unavailable") return fail("git_not_found");
  // 디렉터리인데 work tree가 아니면 git 저장소가 아니다. 경계 밖이다.
  if (!rev.ok || decode(rev).trim() !== "true") {
    return fail("source_outside_boundary");
  }
  const top = await git.run(["-C", real, "rev-parse", "--show-toplevel"]);
  if (!top.ok) return fail("git_failed");
  let topReal: string;
  try {
    topReal = await realpath(decode(top).trim());
  } catch {
    return fail("source_outside_boundary");
  }
  if (topReal !== real) return fail("source_outside_boundary");
  return ok(real);
}

type TreeEntry = { mode: string; path: string };

// `ls-tree -r -z` 출력을 path별로 나눈다. -z라 NUL이 경계다.
function parseLsTree(output: string): TreeEntry[] {
  const entries: TreeEntry[] = [];
  for (const record of output.split("\0")) {
    if (record === "") continue;
    const tab = record.indexOf("\t");
    if (tab < 0) continue;
    const meta = record.slice(0, tab);
    const path = record.slice(tab + 1);
    const [mode] = meta.split(" ");
    if (!mode || !path) continue;
    entries.push({ mode, path });
  }
  return entries;
}

type StatusRecord = { status: string; path: string };

// `status --porcelain -z`는 `XY path\0` 형식이다. rename은 XY path\0to\0으로
// 두 record가 나오고 to가 두 번째 record다.
function parseStatusRecords(output: string): StatusRecord[] {
  const records = output.split("\0").filter((record) => record !== "");
  const parsed: StatusRecord[] = [];
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    const status = record.slice(0, 2);
    const path = record.slice(3);
    parsed.push({ status, path });
    const renamed = status.includes("R") || status.includes("C");
    if (renamed && records[index + 1] !== undefined) {
      parsed.push({ status: "", path: records[index + 1] });
      index += 1;
    }
  }
  return parsed;
}

// commit과 working tree가 다르면 거절이다. tracked 변경은
// working_tree_changed, untracked(uncommitted) 파일은 uncommitted_file이다.
// lophn이 만든 file(연락처 file, skill 사본)은 사람의 변경이 아니다. untracked 폴더가 한 줄로 접히면 그 안을 볼 수 없어 `all`로 낱낱이 본다.
async function rejectDirtyTree(
  git: GitRunner,
  root: string,
): Promise<Result<void, ExtractFailure>> {
  const status = await git.run([
    "-C",
    root,
    "status",
    "--porcelain",
    "--untracked-files=all",
    "-z",
  ]);
  if (!status.ok) return fail("git_failed");
  const all = parseStatusRecords(decode(status));
  const lophn = await lophnCreatedPaths(
    all.map((record) => record.path),
    async (path) => await readFile(join(root, path), "utf8").catch(() => null),
  );
  const records = all.filter((record) => !lophn.has(record.path));
  if (records.length === 0) return ok(undefined);
  const tracked = records.some((record) => record.status !== "??");
  return fail(tracked ? "working_tree_changed" : "uncommitted_file");
}

// 지정 commit에 파일이 없으면 단축 hash처럼 commit을 몰라도 같은 거절이다.
export async function extractCommit(
  git: GitRunner,
  input: ExtractInput,
): Promise<Result<ExtractedFile[], ExtractFailure>> {
  if (!validCommit(input.commit)) return fail("commit_unknown");
  const inside = await (
    input.boundary ?? ((root) => requireRepository(git, root))
  )(input.sourceRoot);
  if (!inside.ok) return inside;
  const root = inside.value;
  const tree = await git.run(["-C", root, "ls-tree", "-r", "-z", input.commit]);
  if (!tree.ok) return fail("commit_unknown");
  const clean = await rejectDirtyTree(git, root);
  if (!clean.ok) return clean;
  const entries = parseLsTree(decode(tree));
  const files: ExtractedFile[] = [];
  for (const entry of entries) {
    if (entry.mode === "120000") return fail("symlink_itself");
    if (entry.mode !== "100644" && entry.mode !== "100755") {
      return fail("git_metadata");
    }
    if (entry.path.split("/").some((part) => part === ".." || part === "")) {
      return fail("source_outside_boundary");
    }
    const blob = await git.run([
      "-C",
      root,
      "cat-file",
      "blob",
      `${input.commit}:${entry.path}`,
    ]);
    if (!blob.ok) return fail("commit_unknown");
    files.push({ path: entry.path, bytes: blob.value });
  }
  // commit에 든 lophn file(사람이 연락처 file을 commit한 경우)도 bundle에는 넣지 않는다.
  const text = new Map(
    files.map((file) => [file.path, new TextDecoder().decode(file.bytes)]),
  );
  const lophn = await lophnCreatedPaths(
    files.map((file) => file.path),
    async (path) => text.get(path) ?? null,
  );
  return ok(files.filter((file) => !lophn.has(file.path)));
}
