import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, posix, resolve } from "node:path";
import { err, errorCode, ok, type Result } from "../../base/mod.ts";
import { WORKFLOW_FLOW_FILE } from "../../protocol/workflows/mod.ts";
import { isSha256Hash, objectPathFor } from "../storage/blobs/mod.ts";
import { WORKFLOW_SNAPSHOT_BLOB_PURPOSE } from "./checkpoint-schema.ts";

// 빈 파일(0 bytes)의 sha256. blob store는 0-byte prepare를 거절하므로 manifest에만 기록하고 materialize 시 빈 파일로 복원한다.
export const EMPTY_FILE_SHA256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const SNAPSHOT_VERSION = 1 as const;
const MAX_SNAPSHOT_FILES = 200;
const MAX_SNAPSHOT_FILE_BYTES = 4 * 1024 * 1024;

const ALLOWED_EXTENSIONS = new Set([
  ".ts",
  ".mts",
  ".cts",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".yaml",
  ".yml",
  ".md",
]);

const EXCLUDED_DIRS = new Set(["artifacts", "node_modules", ".git"]);

export type WorkflowSnapshotFile = {
  path: string;
  blob_id: string;
  size_bytes?: number;
};

export type WorkflowSnapshotManifest = {
  version: 1;
  files: WorkflowSnapshotFile[];
};

export type SnapshotBlobStore = {
  put(
    bytes: Uint8Array,
    purpose: string,
  ): Promise<Result<{ hash: string; sizeBytes: number }>>;
  get?(hash: string): Promise<Result<Uint8Array>>;
};

function isSafeRelativePath(rel: string): boolean {
  if (rel.length === 0 || rel.includes("\0") || rel.includes("\\")) {
    return false;
  }
  if (rel.startsWith("/") || rel.endsWith("/")) return false;
  const parts = rel.split("/");
  return parts.every((part) => part !== "" && part !== "." && part !== "..");
}

export function parseSnapshotManifest(
  manifestJson: string,
): Result<WorkflowSnapshotManifest> {
  let raw: unknown;
  try {
    raw = JSON.parse(manifestJson);
  } catch {
    return err({
      code: "invalid_input",
      message: "invalid workflow code snapshot manifest JSON",
    });
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return err({
      code: "invalid_input",
      message: "workflow code snapshot manifest must be an object",
    });
  }
  const obj = raw as Record<string, unknown>;
  if (obj["version"] !== SNAPSHOT_VERSION || !Array.isArray(obj["files"])) {
    return err({
      code: "invalid_input",
      message: "unsupported workflow code snapshot manifest version",
    });
  }
  const files: WorkflowSnapshotFile[] = [];
  const seen = new Set<string>();
  for (const item of obj["files"]) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      return err({
        code: "invalid_input",
        message: "invalid file entry in workflow code snapshot manifest",
      });
    }
    const entry = item as Record<string, unknown>;
    const filePath = entry["path"];
    const blobId = entry["blob_id"];
    const sizeBytes = entry["size_bytes"];
    if (
      typeof filePath !== "string" ||
      !isSafeRelativePath(filePath) ||
      typeof blobId !== "string" ||
      !isSha256Hash(blobId)
    ) {
      return err({
        code: "invalid_input",
        message: "invalid path or blob_id in workflow code snapshot manifest",
      });
    }
    if (
      sizeBytes !== undefined &&
      (typeof sizeBytes !== "number" ||
        !Number.isInteger(sizeBytes) ||
        sizeBytes < 0)
    ) {
      return err({
        code: "invalid_input",
        message: "invalid size_bytes in workflow code snapshot manifest",
      });
    }
    if (seen.has(filePath)) {
      return err({
        code: "invalid_input",
        message: "duplicate path in workflow code snapshot manifest",
      });
    }
    seen.add(filePath);
    files.push({
      path: filePath,
      blob_id: blobId,
      ...(sizeBytes !== undefined ? { size_bytes: sizeBytes } : {}),
    });
  }
  return ok({ version: SNAPSHOT_VERSION, files });
}

// workflow 폴더의 source 파일들을 content-addressed blob으로 고정하고 결정론적 manifest JSON을 돌려준다.
// symlink와 artifacts/·node_modules/는 제외한다.
export async function captureWorkflowSnapshot(
  workflowDir: string,
  blobStore: SnapshotBlobStore,
): Promise<Result<string>> {
  const discovered: { rel: string; abs: string }[] = [];

  async function walk(relDir: string, absDir: string): Promise<Result<void>> {
    let entries;
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch (e) {
      if (errorCode(e) === "ENOENT") {
        return err({
          code: "not_found",
          message: "workflow folder not found",
        });
      }
      return err({
        code: "unavailable",
        message: "workflow folder could not be read",
      });
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name)) continue;
        const nextRel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
        const nested = await walk(nextRel, `${absDir}/${entry.name}`);
        if (!nested.ok) return nested;
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) continue;
      if (discovered.length >= MAX_SNAPSHOT_FILES) {
        return err({
          code: "invalid_input",
          message: `workflow snapshot exceeds maximum of ${MAX_SNAPSHOT_FILES} files`,
        });
      }
      const rel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
      discovered.push({
        rel: posix.normalize(rel),
        abs: `${absDir}/${entry.name}`,
      });
    }
    return ok(undefined);
  }

  const walked = await walk("", workflowDir);
  if (!walked.ok) return walked;
  discovered.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  if (!discovered.some((f) => f.rel === WORKFLOW_FLOW_FILE)) {
    return err({
      code: "invalid_input",
      message: `${WORKFLOW_FLOW_FILE} is missing`,
    });
  }

  const files: WorkflowSnapshotFile[] = [];
  for (const item of discovered) {
    let info;
    try {
      info = await stat(item.abs);
    } catch {
      return err({
        code: "unavailable",
        message: `could not stat workflow file ${item.rel}`,
      });
    }
    if (info.size > MAX_SNAPSHOT_FILE_BYTES) {
      return err({
        code: "invalid_input",
        message: `workflow file ${item.rel} exceeds maximum snapshot size`,
      });
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await readFile(item.abs));
    } catch {
      return err({
        code: "unavailable",
        message: `could not read workflow file ${item.rel}`,
      });
    }
    if (bytes.byteLength === 0) {
      files.push({
        path: item.rel,
        blob_id: EMPTY_FILE_SHA256,
        size_bytes: 0,
      });
      continue;
    }
    const stored = await blobStore.put(bytes, WORKFLOW_SNAPSHOT_BLOB_PURPOSE);
    if (!stored.ok) return stored;
    files.push({
      path: item.rel,
      blob_id: stored.value.hash,
      size_bytes: stored.value.sizeBytes,
    });
  }

  const manifest: WorkflowSnapshotManifest = {
    version: SNAPSHOT_VERSION,
    files,
  };
  return ok(JSON.stringify(manifest));
}

export type MaterializeSnapshotOptions =
  | {
      readBlob(hash: string): Promise<Result<Uint8Array>>;
      dataRoot?: never;
    }
  | {
      dataRoot: string;
      readBlob?: never;
    };

async function readBlobFromDataRoot(
  dataRoot: string,
  hash: string,
): Promise<Result<Uint8Array>> {
  try {
    return ok(new Uint8Array(await readFile(objectPathFor(dataRoot, hash))));
  } catch (e) {
    if (errorCode(e) === "ENOENT") {
      return err({
        code: "not_found",
        message: `workflow snapshot blob ${hash} is missing`,
      });
    }
    return err({
      code: "unavailable",
      message: `workflow snapshot blob ${hash} could not be read`,
    });
  }
}

export async function readWorkflowFolderFiles(
  workflowDir: string,
): Promise<Result<Record<string, string>>> {
  const discovered: { rel: string; abs: string }[] = [];

  async function walk(relDir: string, absDir: string): Promise<Result<void>> {
    let entries;
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch (e) {
      if (errorCode(e) === "ENOENT") {
        return err({
          code: "not_found",
          message: "workflow folder not found",
        });
      }
      return err({
        code: "unavailable",
        message: "workflow folder could not be read",
      });
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name)) continue;
        const nextRel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
        const nested = await walk(nextRel, `${absDir}/${entry.name}`);
        if (!nested.ok) return nested;
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) continue;
      if (discovered.length >= MAX_SNAPSHOT_FILES) {
        return err({
          code: "invalid_input",
          message: `workflow snapshot exceeds maximum of ${MAX_SNAPSHOT_FILES} files`,
        });
      }
      const rel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
      discovered.push({
        rel: posix.normalize(rel),
        abs: `${absDir}/${entry.name}`,
      });
    }
    return ok(undefined);
  }

  const walked = await walk("", workflowDir);
  if (!walked.ok) return walked;
  discovered.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  const out: Record<string, string> = {};
  for (const item of discovered) {
    let info;
    try {
      info = await stat(item.abs);
    } catch {
      return err({
        code: "unavailable",
        message: `could not stat workflow file ${item.rel}`,
      });
    }
    if (info.size > MAX_SNAPSHOT_FILE_BYTES) {
      return err({
        code: "invalid_input",
        message: `workflow file ${item.rel} exceeds maximum snapshot size`,
      });
    }
    try {
      out[item.rel] = await readFile(item.abs, "utf8");
    } catch {
      return err({
        code: "unavailable",
        message: `could not read workflow file ${item.rel}`,
      });
    }
  }
  return ok(out);
}

export function mergeWorkflowFiles(
  base: Readonly<Record<string, string>>,
  patches: Readonly<Record<string, string | null>>,
): Result<Record<string, string>> {
  const merged: Record<string, string> = { ...base };
  for (const [rawPath, content] of Object.entries(patches)) {
    if (!isSafeRelativePath(rawPath)) {
      return err({
        code: "invalid_input",
        message: `invalid workflow file path: ${rawPath}`,
      });
    }
    const normalized = posix.normalize(rawPath);
    if (normalized !== rawPath) {
      return err({
        code: "invalid_input",
        message: `non-canonical workflow file path: ${rawPath}`,
      });
    }
    const top = normalized.split("/")[0]!;
    if (EXCLUDED_DIRS.has(top)) {
      return err({
        code: "invalid_input",
        message: `workflow file path is in excluded directory: ${rawPath}`,
      });
    }
    if (content === null) {
      delete merged[normalized];
      continue;
    }
    const ext = extname(normalized).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return err({
        code: "invalid_input",
        message: `unsupported workflow file extension: ${rawPath}`,
      });
    }
    merged[normalized] = content;
  }
  if (Object.keys(merged).length > MAX_SNAPSHOT_FILES) {
    return err({
      code: "invalid_input",
      message: `workflow snapshot exceeds maximum of ${MAX_SNAPSHOT_FILES} files`,
    });
  }
  return ok(merged);
}

// 인라인 파일 맵을 content-addressed blob으로 고정해 manifest JSON을 만든다(일회성·instance override flow용).
export async function captureWorkflowFilesSnapshot(
  inputFiles: Readonly<Record<string, string>>,
  blobStore: SnapshotBlobStore,
): Promise<Result<string>> {
  const checked = mergeWorkflowFiles({}, inputFiles);
  if (!checked.ok) return checked;
  const entries = Object.entries(checked.value).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  if (!entries.some(([rel]) => rel === WORKFLOW_FLOW_FILE)) {
    return err({
      code: "invalid_input",
      message: `${WORKFLOW_FLOW_FILE} is missing`,
    });
  }
  const encoder = new TextEncoder();
  const files: WorkflowSnapshotFile[] = [];
  for (const [rel, content] of entries) {
    const bytes = encoder.encode(content);
    if (bytes.byteLength > MAX_SNAPSHOT_FILE_BYTES) {
      return err({
        code: "invalid_input",
        message: `workflow file ${rel} exceeds maximum snapshot size`,
      });
    }
    if (bytes.byteLength === 0) {
      files.push({
        path: rel,
        blob_id: EMPTY_FILE_SHA256,
        size_bytes: 0,
      });
      continue;
    }
    const stored = await blobStore.put(bytes, WORKFLOW_SNAPSHOT_BLOB_PURPOSE);
    if (!stored.ok) return stored;
    files.push({
      path: rel,
      blob_id: stored.value.hash,
      size_bytes: stored.value.sizeBytes,
    });
  }
  const manifest: WorkflowSnapshotManifest = {
    version: SNAPSHOT_VERSION,
    files,
  };
  return ok(JSON.stringify(manifest));
}

// 저장된 code_snapshot manifest JSON에서 모든 파일의 UTF-8 본문을 읽는다(override-code 병합·workflow save용).
export async function readSnapshotFiles(
  manifestJson: string,
  options: MaterializeSnapshotOptions,
): Promise<Result<Record<string, string>>> {
  const parsed = parseSnapshotManifest(manifestJson);
  if (!parsed.ok) return parsed;
  const readBlob =
    options.readBlob !== undefined
      ? options.readBlob
      : (hash: string) => readBlobFromDataRoot(options.dataRoot, hash);
  const decoder = new TextDecoder();
  const out: Record<string, string> = {};
  for (const file of parsed.value.files) {
    if (file.blob_id === EMPTY_FILE_SHA256 && (file.size_bytes ?? 0) === 0) {
      out[file.path] = "";
      continue;
    }
    const fetched = await readBlob(file.blob_id);
    if (!fetched.ok) return fetched;
    out[file.path] = decoder.decode(fetched.value);
  }
  return ok(out);
}

// 저장된 code_snapshot manifest JSON을 targetDir 아래에 복원한다(flow-host replay가 실행할 임시 폴더용).
export async function materializeSnapshot(
  manifestJson: string,
  targetDir: string,
  options: MaterializeSnapshotOptions,
): Promise<Result<{ dir: string; files: string[] }>> {
  const parsed = parseSnapshotManifest(manifestJson);
  if (!parsed.ok) return parsed;
  const rootAbs = resolve(targetDir);
  try {
    await mkdir(rootAbs, { recursive: true, mode: 0o700 });
  } catch {
    return err({
      code: "unavailable",
      message: "could not create snapshot target directory",
    });
  }
  const readBlob =
    options.readBlob !== undefined
      ? options.readBlob
      : (hash: string) => readBlobFromDataRoot(options.dataRoot, hash);
  const written: string[] = [];
  for (const file of parsed.value.files) {
    const dest = resolve(rootAbs, file.path);
    if (
      dest !== rootAbs &&
      !dest.startsWith(`${rootAbs}/`) &&
      !dest.startsWith(`${rootAbs}\\`)
    ) {
      return err({
        code: "invalid_input",
        message: `snapshot file escapes target directory: ${file.path}`,
      });
    }
    let bytes: Uint8Array;
    if (file.blob_id === EMPTY_FILE_SHA256 && (file.size_bytes ?? 0) === 0) {
      bytes = new Uint8Array(0);
    } else {
      const fetched = await readBlob(file.blob_id);
      if (!fetched.ok) return fetched;
      bytes = fetched.value;
    }
    try {
      await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
      await writeFile(dest, bytes, { mode: 0o600 });
    } catch {
      return err({
        code: "unavailable",
        message: `could not materialize snapshot file ${file.path}`,
      });
    }
    written.push(file.path);
  }
  return ok({ dir: rootAbs, files: written });
}

// 실행 중인 flow instance의 저장된 code_snapshot manifest와 디스크 workflow 폴더의 현재 source 파일이 달라졌는지 비교한다.
// 폴더가 없거나 읽지 못하면 undefined, 같으면 false, 하나라도 추가·삭제·수정됐으면 true다.
export function hasWorkflowSnapshotChanged(
  workflowDir: string,
  manifestJson: string,
): boolean | undefined {
  const parsed = parseSnapshotManifest(manifestJson);
  if (!parsed.ok) return undefined;
  const discovered: { rel: string; abs: string }[] = [];

  function walkSync(relDir: string, absDir: string): boolean {
    let entries;
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      return false;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name)) continue;
        const nextRel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
        if (!walkSync(nextRel, `${absDir}/${entry.name}`)) return false;
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) continue;
      if (discovered.length >= MAX_SNAPSHOT_FILES) return true;
      const rel = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
      discovered.push({
        rel: posix.normalize(rel),
        abs: `${absDir}/${entry.name}`,
      });
    }
    return true;
  }

  if (!walkSync("", workflowDir)) return undefined;
  discovered.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  const expected = [...parsed.value.files].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
  if (discovered.length !== expected.length) return true;

  for (let i = 0; i < discovered.length; i += 1) {
    const item = discovered[i]!;
    const exp = expected[i]!;
    if (item.rel !== exp.path) return true;
    let size: number;
    try {
      size = statSync(item.abs).size;
    } catch {
      return undefined;
    }
    if (exp.size_bytes !== undefined && size !== exp.size_bytes) return true;
    if (size === 0) {
      if (exp.blob_id !== EMPTY_FILE_SHA256) return true;
      continue;
    }
    let hash: string;
    try {
      hash = createHash("sha256").update(readFileSync(item.abs)).digest("hex");
    } catch {
      return undefined;
    }
    if (hash !== exp.blob_id) return true;
  }
  return false;
}
