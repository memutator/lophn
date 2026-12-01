// lophn이 띄우는 Claude Code·Codex 추가 계정의 설정 폴더(`<data>/harness-accounts/<claude|codex>/<id>/`) 배치다.
// 로그인과 실행 상태만 계정 폴더에 따로 두고 skill·설정·MCP·대화 기록은 사람의 기본 폴더(`~/.claude`·`~/.codex`)로 link한다.
// 기본 폴더는 읽기만 한다: 여기서 쓰고 지우는 경로는 모두 계정 폴더 안이거나 그 옆 형제 file이고, link는 따라가지 않는다.
import { createHash } from "node:crypto";
import {
  chmod,
  constants,
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";
import {
  canonicalize,
  type ErrorCode,
  err,
  errorCode,
  fingerprint,
  internalError,
  ok,
  type Result,
} from "../../base/mod.ts";
import type { HarnessAccountHarness } from "../../protocol/coding-agent/harness-accounts.ts";
import { SHARED_MARKER } from "../../protocol/projects/lophn-files.ts";

export type AccountFolderInput = {
  harness: HarnessAccountHarness;
  id: string;
  folder: string;
  /** 사람의 기본 폴더(`~/.claude`·`~/.codex` 또는 사람이 정한 곳). 읽기만 한다. */
  defaultFolder: string;
  home: string;
  now: string;
  platform?: NodeJS.Platform;
};

export type Ownership = "owned" | "untrusted" | "indeterminate";

type Json = Record<string, unknown>;

const FOLDER_NAMES = { "claude-code": "claude", codex: "codex" } as const;

const MARKER = "profile-owner.json";
// Windows에서는 junction을 만들기 전에 표시를 이 이름으로 둔다. junction을 따라가지 않는 지우기를 모르는 판은
// `profile-owner.json`만 찾으므로 이 폴더를 자기 것으로 보지 않고, 재귀 삭제가 junction을 타고 기본 폴더로 들어가지 않는다.
const LINKED_MARKER = "profile-owner.linked.json";
const MARKERS = [MARKER, LINKED_MARKER];
const COPIES = ".lophn-copies.json";
const REAUTH_STAGING = ".reauth-staging";
// 기본 폴더에 같은 이름이 있어도 link하지 않는다. lophn이 계정 폴더에 직접 쓰는 것들이다.
const OWN_NAMES = new Set([...MARKERS, COPIES, REAUTH_STAGING]);

// 계정마다 따로 두는 Claude 항목이다. 숨김 항목 전부와 `daemon*`·`agent-memory*`도 따로다. `sessions`는 살아 있는
// process 목록이라 같이 쓰면 다른 계정의 process를 자기 것으로 본다.
const CLAUDE_PRIVATE = new Set([
  "sessions",
  "cache",
  "debug",
  "ide",
  "logs",
  "statsig",
  "telemetry",
  "server.lock",
  "remote-control",
]);
const CLAUDE_STATE_KEYS = [
  "theme",
  "mcpServers",
  "env",
  "hasCompletedOnboarding",
];
const CLAUDE_PROJECT_KEYS = [
  "allowedTools",
  "hasTrustDialogAccepted",
  "hasClaudeMdExternalIncludesApproved",
  "hasClaudeMdExternalIncludesWarningShown",
  "mcpServers",
  "enabledMcpjsonServers",
  "disabledMcpjsonServers",
];

const CODEX_PRIVATE = new Set([
  "auth.json",
  "auth.lock",
  "models_cache.json",
  "log",
  "memories",
  "tmp",
]);
const CODEX_LOCK_DIRS = new Set(["mcp-oauth-locks", "thread-writer-locks"]);

// 백신·잠금·권한처럼 잠깐 뒤에 풀릴 수 있는 오류다. 이때는 소유를 알 수 없다고 보고 아무것도 지우지 않는다.
const TRANSIENT = new Set(["EACCES", "EBUSY", "EPERM"]);

export function accountFolder(
  dataRoot: string,
  harness: HarnessAccountHarness,
  id: string,
): string {
  return join(dataRoot, "harness-accounts", FOLDER_NAMES[harness], id);
}

function fail(
  code: ErrorCode,
  message: string,
  details?: Record<string, unknown>,
): Result<never> {
  return err({ code, message, ...(details === undefined ? {} : { details }) });
}

async function guarded<T>(run: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await run();
  } catch (thrown) {
    return TRANSIENT.has(errorCode(thrown) ?? "")
      ? fail("unavailable", "account folder is busy or unreadable")
      : err(internalError());
  }
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function missingAsNull<T>(run: Promise<T>): Promise<T | null> {
  try {
    return await run;
  } catch (thrown) {
    if (errorCode(thrown) === "ENOENT") return null;
    throw thrown;
  }
}

// 없으면 빈 object, object가 아니거나 깨진 JSON이면 null이다.
async function readJsonObject(path: string): Promise<Json | null> {
  const text = await missingAsNull(readFile(path, "utf8"));
  if (text === null) return {};
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

// rename은 자리에 있던 link를 따라가지 않고 link 자체를 바꾼다. tmp도 `wx`로 열어 누가 둔 link를 타고 쓰지 않는다.
async function writeAtomic(path: string, text: string): Promise<void> {
  const tmp = `${path}.lophn-tmp`;
  await rm(tmp, { force: true });
  await writeFile(tmp, text, { flag: "wx", mode: 0o600 });
  await rename(tmp, path);
}

function matchesAccount(
  folder: string,
  harness: HarnessAccountHarness,
  id: string,
): boolean {
  return (
    basename(folder) === id &&
    basename(dirname(folder)) === FOLDER_NAMES[harness]
  );
}

function levels(folder: string): string[] {
  const abs = resolve(folder);
  return [dirname(dirname(abs)), dirname(abs), abs];
}

// data root 아래 세 칸(`harness-accounts/<claude|codex>/<id>`)이 모두 진짜 폴더인지 본다. 한 칸이라도 link면 그 아래에
// 쓰고 지우는 것이 다른 곳(기본 폴더일 수도 있다)에 닿는다.
async function plainLevels(folder: string): Promise<boolean> {
  for (const dir of levels(folder)) {
    if (!(await lstat(dir)).isDirectory()) return false;
  }
  return true;
}

function inside(child: string, parent: string): boolean {
  return (
    child === parent ||
    child.startsWith(parent.endsWith(sep) ? parent : parent + sep)
  );
}

// 겹침은 폴더를 만들기 전에 본다: data root가 기본 폴더 안이면 만드는 것부터가 기본 폴더에 쓰는 일이다.
async function checkPaths(
  input: Pick<AccountFolderInput, "folder" | "defaultFolder">,
  create: boolean,
): Promise<Result<void>> {
  const abs = resolve(input.folder);
  const root = dirname(levels(abs)[0] as string);
  const real = join(await realpath(root), relative(root, abs));
  const defaultReal =
    (await missingAsNull(realpath(input.defaultFolder))) ??
    resolve(input.defaultFolder);
  if (inside(real, defaultReal) || inside(defaultReal, real)) {
    return fail("forbidden", "account folder overlaps the default folder", {
      reason: "overlaps_default",
    });
  }
  for (const dir of levels(abs)) {
    if (create) {
      try {
        await mkdir(dir, { mode: 0o700 });
      } catch (thrown) {
        if (errorCode(thrown) !== "EEXIST") throw thrown;
      }
    }
    // 칸마다 바로 본다. link인 칸을 지나 다음 칸을 만들면 이미 link 너머에 쓴 것이다.
    if (!(await lstat(dir)).isDirectory()) {
      return fail("forbidden", "account folder path goes through a link", {
        reason: "link_in_path",
      });
    }
  }
  return ok(undefined);
}

export async function ownership(
  folder: string,
  harness: HarnessAccountHarness,
  id: string,
): Promise<Ownership> {
  if (!matchesAccount(folder, harness, id)) return "untrusted";
  try {
    if (!(await plainLevels(folder))) return "untrusted";
    for (const name of MARKERS) {
      const path = join(folder, name);
      const info = await missingAsNull(lstat(path));
      if (info === null) continue;
      if (!info.isFile()) return "untrusted";
      const marker: unknown = JSON.parse(await readFile(path, "utf8"));
      return isObject(marker) &&
        marker["harness"] === harness &&
        marker["account_id"] === id
        ? "owned"
        : "untrusted";
    }
    return "untrusted";
  } catch (thrown) {
    return TRANSIENT.has(errorCode(thrown) ?? "")
      ? "indeterminate"
      : "untrusted";
  }
}

async function requireOwned(
  folder: string,
  harness: HarnessAccountHarness,
  id: string,
): Promise<Result<void>> {
  const state = await ownership(folder, harness, id);
  if (state === "owned") return ok(undefined);
  return state === "indeterminate"
    ? fail("unavailable", "account folder ownership could not be read")
    : fail("forbidden", "account folder is not owned by this account", {
        reason: "not_owned",
      });
}

// link는 기본 폴더를 가리킨다. lstat로만 보고 link 자체를 지우며, 안으로 들어가지 않는다.
async function unlinkLinks(dir: string): Promise<void> {
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    const info = await lstat(path);
    if (info.isSymbolicLink()) await unlink(path);
    else if (info.isDirectory()) await unlinkLinks(path);
  }
}

// `rm -r`에 맡기지 않는다: 지우는 도중 생긴 link나 platform마다 다른 junction 처리에 기대지 않으려고 직접 내려간다.
async function removeTree(path: string): Promise<void> {
  const info = await lstat(path);
  if (!info.isDirectory()) {
    await unlink(path);
    return;
  }
  for (const name of await readdir(path)) await removeTree(join(path, name));
  await rmdir(path);
}

const syncStatePath = (folder: string) =>
  `${resolve(folder)}.settings-sync.json`;

async function discard(folder: string): Promise<void> {
  await unlinkLinks(folder);
  const names = await readdir(folder);
  // 표시는 맨 끝에 지운다. 중간에 멈춰도 다음 시도가 이 폴더를 자기 것으로 알아보고 마저 지운다.
  for (const name of [
    ...names.filter((name) => !MARKERS.includes(name)),
    ...names.filter((name) => MARKERS.includes(name)),
  ]) {
    await removeTree(join(folder, name));
  }
  await rmdir(folder);
  await rm(syncStatePath(folder), { force: true });
}

async function readCopies(folder: string): Promise<Set<string>> {
  const value = await readJsonObject(join(folder, COPIES));
  const names = value?.["names"];
  return new Set(
    Array.isArray(names)
      ? names.filter((name): name is string => typeof name === "string")
      : [],
  );
}

type Shares = (name: string, isDirectory: boolean) => boolean;
// 계정 폴더에 이미 진짜 file·폴더가 있을 때 그것을 지우고 link로 바꿔도 되는지.
type Replaceable = (name: string, path: string) => Promise<boolean>;

async function linkShared(
  input: AccountFolderInput,
  shares: Shares,
  replaceable: Replaceable = async () => false,
): Promise<void> {
  const { folder } = input;
  const platform = input.platform ?? process.platform;
  const from = resolve(input.defaultFolder);
  const copies = await readCopies(folder);
  const recorded = copies.size;
  for (const name of (await missingAsNull(readdir(from))) ?? []) {
    if (OWN_NAMES.has(name)) continue;
    const target = join(from, name);
    // 끊긴 link나 읽을 수 없는 항목은 건너뛴다. 사람 폴더의 한 항목 때문에 실행을 막지 않는다.
    const targetInfo = await stat(target).catch(() => null);
    if (targetInfo === null) continue;
    const isDirectory = targetInfo.isDirectory();
    if (!shares(name, isDirectory)) continue;
    const path = join(folder, name);
    const info = await missingAsNull(lstat(path));
    if (info?.isSymbolicLink()) {
      if (resolve(folder, await readlink(path)) === target) continue;
      await unlink(path);
    } else if (info !== null) {
      if (copies.has(name) && info.isFile()) {
        if (targetInfo.mtimeMs > info.mtimeMs) await copyFile(target, path);
        continue;
      }
      // 계정이 먼저 만든 것은 그 계정의 data다. 정해 둔 것만 link로 바꾼다.
      if (!isDirectory || !info.isDirectory()) continue;
      if (!(await replaceable(name, path))) continue;
      await removeTree(path);
    }
    try {
      await symlink(
        target,
        path,
        isDirectory ? (platform === "win32" ? "junction" : "dir") : "file",
      );
    } catch (thrown) {
      // Windows는 개발자 모드가 아니면 file symlink를 못 만든다. 복사하고, 다음 동기화가 다시 맞추도록 적어 둔다.
      if (isDirectory || platform !== "win32" || errorCode(thrown) !== "EPERM")
        throw thrown;
      await copyFile(target, path, constants.COPYFILE_EXCL);
      copies.add(name);
    }
  }
  if (copies.size !== recorded) {
    await writeAtomic(
      join(folder, COPIES),
      `${JSON.stringify({ names: [...copies].sort() })}\n`,
    );
  }
  // 기본 폴더에서 사라진 것을 가리키는 link는 지운다. 끊긴 link 자리에는 CLI가 폴더를 만들지 못한다.
  for (const name of await readdir(folder)) {
    const path = join(folder, name);
    if (!(await lstat(path)).isSymbolicLink()) continue;
    const target = resolve(folder, await readlink(path));
    if (dirname(target) !== from) continue;
    if ((await missingAsNull(stat(path))) === null) await unlink(path);
  }
}

const SKILLS = "skills";

/**
 * 계정 폴더의 `skills`를 진짜 폴더로 두고 기본 폴더의 skill(`defaultSkills`)마다 link를 건다. 폴더째 link하면 계정마다 따로 두는 lophn 사본이
 * 기본 폴더로 새어 나가 다른 계정과 사람의 폴더가 섞인다. 표시(`.lophn-shared`)가 있는 기본 폴더 항목은 lophn 사본이라 link하지 않는다:
 * 계정마다 `sync-skills`가 자기 사본을 둔다. 계정 폴더 안의 진짜 항목(lophn 사본, 계정이 만든 skill)은 건드리지 않고, 옛 판의 통째 link만 지운다.
 */
export async function linkSkillsFolder(
  folder: string,
  defaultSkills: string,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const path = join(folder, SKILLS);
  const info = await missingAsNull(lstat(path));
  if (info !== null && !info.isSymbolicLink() && !info.isDirectory()) return;
  if (info?.isSymbolicLink()) await unlink(path);
  if (info === null || info.isSymbolicLink()) await mkdir(path);
  const from = resolve(defaultSkills);
  for (const name of (await missingAsNull(readdir(from))) ?? []) {
    const target = join(from, name);
    const targetInfo = await stat(target).catch(() => null);
    if (targetInfo === null || !targetInfo.isDirectory()) continue;
    if ((await missingAsNull(stat(join(target, SHARED_MARKER)))) !== null) {
      continue;
    }
    const link = join(path, name);
    const held = await missingAsNull(lstat(link));
    if (held?.isSymbolicLink()) {
      if (resolve(path, await readlink(link)) === target) continue;
      await unlink(link);
    } else if (held !== null) continue;
    await symlink(target, link, platform === "win32" ? "junction" : "dir");
  }
  // 기본 폴더에서 사라졌거나 lophn 사본이 된 항목을 가리키는 link는 지운다.
  for (const name of await readdir(path)) {
    const link = join(path, name);
    if (!(await lstat(link)).isSymbolicLink()) continue;
    const target = resolve(path, await readlink(link));
    if (dirname(target) !== from) continue;
    const alive = await missingAsNull(stat(link));
    if (
      alive === null ||
      (await missingAsNull(stat(join(link, SHARED_MARKER)))) !== null
    ) {
      await unlink(link);
    }
  }
}

function claudePrivate(name: string): boolean {
  return (
    name.startsWith(".") ||
    name.startsWith("daemon") ||
    name.startsWith("agent-memory") ||
    CLAUDE_PRIVATE.has(name)
  );
}

// 내용을 복사하면 기본 CLAUDE.md가 바뀔 때 어긋난다. import 한 줄만 두고, 사람이 그 뒤에 덧붙인 것은 건드리지 않는다.
async function writeClaudeMemoryImport(
  input: AccountFolderInput,
): Promise<void> {
  const from = resolve(input.defaultFolder);
  const path = join(input.folder, "CLAUDE.md");
  if ((await missingAsNull(lstat(path))) !== null) return;
  if ((await missingAsNull(stat(join(from, "CLAUDE.md")))) === null) return;
  const source =
    from === join(input.home, ".claude")
      ? "~/.claude/CLAUDE.md"
      : join(from, "CLAUDE.md");
  await writeFile(path, `@${source}\n`, { flag: "wx", mode: 0o600 });
}

// settings.json은 link하지 않는다: 계정에서 바꾼 것(예: `/model`)이 기본 폴더에 쓰이면 안 된다. 형제 file에는 기본
// settings.json의 키별 hash만 둔다(값을 두면 proxy key 같은 secret이 한 곳 더 생긴다). 지난 동기화 뒤 기본에서 바뀐
// 키만 계정에 덮고 나머지는 계정 것을 둔다.
async function mergeClaudeSettings(input: AccountFolderInput): Promise<void> {
  const path = join(input.folder, "settings.json");
  const source = await readJsonObject(
    join(input.defaultFolder, "settings.json"),
  );
  const mine = await readJsonObject(path);
  // 깨진 쪽이 있으면 그대로 둔다. 빈 것으로 읽으면 기본에서 지워진 것으로 보고 계정 설정을 지운다.
  if (source === null || mine === null) return;
  const before = canonicalize(mine);
  const last = await lastSync(input.folder);
  const next = await mergeChangedKeys(source, mine, last);
  if (canonicalize(mine) !== before) {
    await writeAtomic(path, `${JSON.stringify(mine, null, 2)}\n`);
  }
  await saveSync(input.folder, last, next);
}

async function lastSync(folder: string): Promise<Json> {
  const state = await readJsonObject(syncStatePath(folder));
  return isObject(state?.["keys"]) ? state["keys"] : {};
}

async function saveSync(folder: string, last: Json, next: Json): Promise<void> {
  if (canonicalize(next) === canonicalize(last)) return;
  await writeAtomic(
    syncStatePath(folder),
    `${JSON.stringify({ version: 1, keys: next })}\n`,
  );
}

// TOML의 날짜·시각 값은 Date(TomlDate)로 읽힌다. canonical JSON은 plain object만 받으므로 비교할 때만 표시를 단 글로 바꾼다.
function plainToml(value: unknown): unknown {
  if (value instanceof Date) return { "toml-date": value.toISOString() };
  if (Array.isArray(value)) return value.map(plainToml);
  if (isObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, plainToml(item)]),
    );
  }
  return value;
}

// 지난 동기화 뒤 기본에서 바뀐 최상위 키만 계정 쪽(mine)에 덮거나 지운다. 다음 비교에 쓸 키별 hash를 돌려준다.
async function mergeChangedKeys(
  source: Json,
  mine: Json,
  last: Json,
): Promise<Json> {
  const next: Json = {};
  for (const key of new Set([...Object.keys(source), ...Object.keys(last)])) {
    const has = Object.hasOwn(source, key);
    if (has) next[key] = await fingerprint(plainToml(source[key]));
    if (next[key] === last[key]) continue;
    if (has) mine[key] = source[key];
    else delete mine[key];
  }
  return next;
}

// Codex는 hook trust 기록을 hooks.json의 경로 문자열(`$CODEX_HOME/hooks.json`)로 찾는다. 계정 폴더의 hooks.json은
// 기본 것과 같은 file(link)이므로 기본에서 trust한 hook은 계정 경로의 key로도 trust한다.
async function mirrorHookTrust(
  input: AccountFolderInput,
  source: Json,
  mine: Json,
): Promise<void> {
  const hooks = source["hooks"];
  const state = isObject(hooks) ? hooks["state"] : undefined;
  if (!isObject(state)) return;
  const real = (path: string) => realpath(path).catch(() => resolve(path));
  const from = new Set([
    resolve(input.defaultFolder, "hooks.json"),
    join(await real(input.defaultFolder), "hooks.json"),
  ]);
  // Codex가 CODEX_HOME을 풀어 쓰는지와 상관없이 맞도록 두 경로 모두로 적는다.
  const to = new Set([
    join(resolve(input.folder), "hooks.json"),
    join(await real(input.folder), "hooks.json"),
  ]);
  // 병합이 기본 것을 그대로 옮겨 왔을 수 있다. 기본 쪽 값을 고치지 않게 복사해 고친다.
  const ownHooks = isObject(mine["hooks"]) ? { ...mine["hooks"] } : {};
  const own = isObject(ownHooks["state"]) ? { ...ownHooks["state"] } : {};
  let added = false;
  for (const [key, value] of Object.entries(state)) {
    // key는 `<경로>:<event>:<group>:<handler>`다. 경로에 `:`가 있을 수 있어(Windows) 뒤에서 자른다.
    const parts = key.split(":");
    if (parts.length < 4) continue;
    if (!from.has(resolve(parts.slice(0, -3).join(":")))) continue;
    for (const path of to) {
      own[[path, ...parts.slice(-3)].join(":")] = value;
      added = true;
    }
  }
  if (!added) return;
  ownHooks["state"] = own;
  mine["hooks"] = ownHooks;
}

// config.toml은 link하지 않는다: 계정 폴더의 hook trust key가 기본 file에 쓰이면 안 되고, Codex가 계정에서 쓴 것
// (`/model` 등)이 기본에 쓰여도 안 된다. Claude settings.json처럼 기본에서 바뀐 최상위 키만 덮는다.
async function mergeCodexConfig(input: AccountFolderInput): Promise<void> {
  const path = join(input.folder, "config.toml");
  let source: Json;
  try {
    const text = await missingAsNull(
      readFile(join(input.defaultFolder, "config.toml"), "utf8"),
    );
    source = text === null ? {} : parseToml(text);
  } catch {
    // 깨진 기본 config는 계정 것을 그대로 둔다. 깨진 것은 codex가 스스로 알린다.
    return;
  }
  const info = await missingAsNull(lstat(path));
  // 처음이거나 기본 file로 가는 link(이전 배치)면 기본 내용에서 새로 만든다.
  const fresh = info === null || info.isSymbolicLink();
  let mine: Json = {};
  if (!fresh) {
    try {
      mine = parseToml(await readFile(path, "utf8"));
    } catch {
      return;
    }
  }
  const before = canonicalize(plainToml(mine));
  const last = fresh ? {} : await lastSync(input.folder);
  const next = await mergeChangedKeys(source, mine, last);
  await mirrorHookTrust(input, source, mine);
  if (fresh || canonicalize(plainToml(mine)) !== before) {
    await writeAtomic(path, stringifyToml(mine));
  }
  await saveSync(input.folder, fresh ? {} : last, next);
}

// `.claude.json`은 계정(oauthAccount 등)과 화면·MCP 설정이 한 file에 섞여 있다. 계정과 무관한 키만 기본에서 가져온다.
async function importClaudeState(input: AccountFolderInput): Promise<void> {
  const from = resolve(input.defaultFolder);
  // CLAUDE_CONFIG_DIR 없이 도는 Claude Code는 이 file을 설정 폴더 안이 아니라 home에 둔다.
  const source = await readJsonObject(
    from === join(input.home, ".claude")
      ? join(input.home, ".claude.json")
      : join(from, ".claude.json"),
  );
  const path = join(input.folder, ".claude.json");
  const mine = await readJsonObject(path);
  if (source === null || mine === null) return;
  const before = canonicalize(mine);
  for (const key of CLAUDE_STATE_KEYS) {
    if (Object.hasOwn(source, key)) mine[key] = source[key];
  }
  if (isObject(source["projects"])) {
    const projects = isObject(mine["projects"]) ? mine["projects"] : {};
    for (const [cwd, project] of Object.entries(source["projects"])) {
      if (!isObject(project)) continue;
      const picked = Object.fromEntries(
        CLAUDE_PROJECT_KEYS.filter((key) => Object.hasOwn(project, key)).map(
          (key) => [key, project[key]],
        ),
      );
      if (Object.keys(picked).length === 0) continue;
      const own = projects[cwd];
      projects[cwd] = { ...(isObject(own) ? own : {}), ...picked };
    }
    if (Object.keys(projects).length > 0) mine["projects"] = projects;
  }
  // 바뀐 것이 없으면 쓰지 않는다. 같은 계정으로 도는 CLI가 이 file을 쓰는 사이에 옛 내용으로 덮는 일을 줄인다.
  if (canonicalize(mine) !== before) {
    await writeAtomic(path, `${JSON.stringify(mine, null, 2)}\n`);
  }
}

/**
 * 기본 `config.toml`이 OAuth 로그인을 쓰지 않는 `model_provider`를 골랐으면 그 이름, 아니면 null이다. 계정 폴더의
 * `config.toml`은 기본에서 바뀐 키를 받으므로 이때 계정을 더해도 그 계정으로 돌지 않는다.
 */
export async function codexOAuthBlocked(
  defaultFolder: string,
): Promise<string | null> {
  let config: Json;
  try {
    config = parseToml(
      await readFile(join(defaultFolder, "config.toml"), "utf8"),
    );
  } catch {
    // 없거나 깨진 config는 기본 provider다. 깨진 것은 codex가 스스로 알린다.
    return null;
  }
  const provider = config["model_provider"];
  if (typeof provider !== "string" || provider === "openai") return null;
  const providers = config["model_providers"];
  const entry = isObject(providers) ? providers[provider] : undefined;
  return isObject(entry) && entry["requires_openai_auth"] === true
    ? null
    : provider;
}

// 기본 폴더에 lock 폴더가 없을 때 계정이 먼저 만든 것은 기본 것이 생기면 link로 바꾼다(같은 대화를 두 계정이 같이 쓰지
// 않게 lock을 한곳에 둔다). `thread-writer-locks`에 `*.lock`이 남아 있으면 쓰는 process가 있을 수 있어 다음 기동으로 미룬다.
async function codexLockReplaceable(
  name: string,
  path: string,
): Promise<boolean> {
  if (!CODEX_LOCK_DIRS.has(name)) return false;
  if (name !== "thread-writer-locks") return true;
  return !(await readdir(path)).some((entry) => entry.endsWith(".lock"));
}

async function syncShared(input: AccountFolderInput): Promise<Result<void>> {
  if (input.harness === "claude-code") {
    // 대화 기록(`projects`·`todos` 등)과 `plugins` 같은 일반 폴더는 모두 "따로 두는 목록 밖의 폴더"다.
    await linkShared(
      input,
      (name, isDirectory) =>
        name !== SKILLS &&
        !claudePrivate(name) &&
        (isDirectory || name === "history.jsonl"),
    );
    await linkSkillsFolder(
      input.folder,
      join(input.defaultFolder, SKILLS),
      input.platform,
    );
    await writeClaudeMemoryImport(input);
    await mergeClaudeSettings(input);
    await importClaudeState(input);
    return ok(undefined);
  }
  // 로그인 file이 link면 이 계정의 로그인이 다른 곳(기본 폴더일 수 있다)에 쓰인다.
  const auth = await missingAsNull(lstat(join(input.folder, "auth.json")));
  if (auth?.isSymbolicLink()) {
    return fail("forbidden", "codex auth.json is a symlink", {
      reason: "auth_symlink",
    });
  }
  const blocked = await codexOAuthBlocked(input.defaultFolder);
  if (blocked !== null) {
    return fail(
      "invalid_input",
      `the default config.toml selects model_provider "${blocked}", which does not use the account login`,
      { reason: "custom_model_provider", model_provider: blocked },
    );
  }
  await linkShared(
    input,
    (name) =>
      !CODEX_PRIVATE.has(name) && name !== "config.toml" && name !== SKILLS,
    codexLockReplaceable,
  );
  await linkSkillsFolder(
    input.folder,
    join(input.defaultFolder, SKILLS),
    input.platform,
  );
  await mergeCodexConfig(input);
  return ok(undefined);
}

/**
 * 새 계정 폴더를 만든다. 소유 표시는 맨 끝에 쓴다: 표시가 있으면 다 만든 폴더다(Windows는 junction 앞에 쓴다).
 * 실패하면 이번에 만든 것을 지운다. 표시가 없는 반쯤 만든 폴더는 뒤에 아무도 지울 수 없다.
 */
export function prepareAccountFolder(
  input: AccountFolderInput,
): Promise<Result<void>> {
  return guarded(async () => {
    const { folder, harness, id } = input;
    if (!matchesAccount(folder, harness, id)) {
      return fail("invalid_input", "account folder does not match the account");
    }
    const paths = await checkPaths(input, true);
    if (!paths.ok) return paths;
    if ((await readdir(folder)).length > 0) {
      return fail("conflict", "account folder already exists");
    }
    const windows = (input.platform ?? process.platform) === "win32";
    const writeMarker = () =>
      writeAtomic(
        join(folder, windows ? LINKED_MARKER : MARKER),
        `${JSON.stringify({ version: 1, harness, account_id: id, created_at: input.now })}\n`,
      );
    let built: Result<void>;
    try {
      await chmod(folder, 0o700);
      if (windows) await writeMarker();
      built = await syncShared(input);
      if (built.ok && !windows) await writeMarker();
    } catch (thrown) {
      await discard(folder).catch(() => undefined);
      throw thrown;
    }
    if (!built.ok) await discard(folder).catch(() => undefined);
    return built;
  });
}

/** 띄우기 전마다 부른다. 기본 폴더에 새로 생긴 것을 link하고 설정을 맞춘다. */
export function syncAccountFolder(
  input: AccountFolderInput,
): Promise<Result<void>> {
  return guarded(async () => {
    const owned = await requireOwned(input.folder, input.harness, input.id);
    if (!owned.ok) return owned;
    const paths = await checkPaths(input, false);
    if (!paths.ok) return paths;
    return syncShared(input);
  });
}

/** 계정 폴더를 지운다. 기본 폴더로 가는 link는 link만 지우므로 같이 쓰던 대화 기록·skill은 기본 폴더에 남는다. */
export function removeAccountFolder(input: {
  folder: string;
  harness: HarnessAccountHarness;
  id: string;
}): Promise<Result<void>> {
  return guarded(async () => {
    const { folder, harness, id } = input;
    if (!matchesAccount(folder, harness, id)) {
      return fail("invalid_input", "account folder does not match the account");
    }
    // 이미 없으면 끝난 일이다(지운 뒤 레지스트리를 못 지우고 멈춘 경우).
    if ((await missingAsNull(lstat(folder))) === null) {
      await rm(syncStatePath(folder), { force: true });
      return ok(undefined);
    }
    const owned = await requireOwned(folder, harness, id);
    if (!owned.ok) return owned;
    try {
      await discard(folder);
    } catch (thrown) {
      const code = errorCode(thrown) ?? "";
      // 도는 CLI가 file을 잡고 있거나 지우는 사이에 새로 썼다. 표시가 남아 있어 닫은 뒤 다시 지울 수 있다.
      if (TRANSIENT.has(code) || code === "ENOTEMPTY") {
        return fail("conflict", "account folder is in use", {
          reason: "profile_in_use",
        });
      }
      throw thrown;
    }
    return ok(undefined);
  });
}

/**
 * `codex login`은 시작하자마자 그 폴더의 `auth.json`을 지운다. 다시 로그인이 실패하거나 다른 계정이면 옛 로그인이
 * 남아야 하므로 `config.toml`만 든 staging 폴더에서 로그인하게 한다. 그 폴더(`CODEX_HOME`으로 줄 경로)를 돌려준다.
 */
export function prepareCodexReauth(folder: string): Promise<Result<string>> {
  return guarded(async () => {
    const owned = await requireOwned(folder, "codex", basename(folder));
    if (!owned.ok) return owned;
    const staging = join(folder, REAUTH_STAGING);
    if ((await missingAsNull(lstat(staging))) !== null) {
      await removeTree(staging);
    }
    await mkdir(staging, { mode: 0o700 });
    // staging의 로그인이 계정 설정(model provider 등)을 그대로 쓰게 한다.
    await missingAsNull(
      copyFile(join(folder, "config.toml"), join(staging, "config.toml")),
    );
    return ok(staging);
  });
}

/** staging의 로그인을 계정 폴더로 올린다. 로그인이 끝났고 같은 계정인 것을 확인한 뒤에만 부른다. */
export function promoteCodexAuth(folder: string): Promise<Result<void>> {
  return guarded(async () => {
    const owned = await requireOwned(folder, "codex", basename(folder));
    if (!owned.ok) return owned;
    const staged = join(folder, REAUTH_STAGING, "auth.json");
    const info = await missingAsNull(lstat(staged));
    if (info === null || !info.isFile()) {
      return fail("not_found", "the staged codex login has no auth.json");
    }
    await writeAtomic(
      join(folder, "auth.json"),
      await readFile(staged, "utf8"),
    );
    await removeTree(join(folder, REAUTH_STAGING));
    return ok(undefined);
  });
}

/** 실패했거나 다른 계정으로 끝난 staging 로그인을 버린다. 그 token을 디스크에 남기지 않는다. */
export function discardCodexReauth(folder: string): Promise<Result<void>> {
  return guarded(async () => {
    const owned = await requireOwned(folder, "codex", basename(folder));
    if (!owned.ok) return owned;
    const staging = join(folder, REAUTH_STAGING);
    if ((await missingAsNull(lstat(staging))) !== null) {
      await removeTree(staging);
    }
    return ok(undefined);
  });
}

// `claude auth login`은 계정 폴더에 바로 쓴다. token(`.credentials.json`)과 누구인지(`.claude.json`의 `oauthAccount`)를
// 같이 떠 둔다. token만 되돌리면 옛 token으로 돌면서 새 계정으로 표시된다.
export type ClaudeCredentialSnapshot = {
  credentials: string | null;
  oauthAccount: unknown;
};

export function snapshotClaudeCredentials(
  folder: string,
): Promise<Result<ClaudeCredentialSnapshot>> {
  return guarded(async () => {
    const state = await readJsonObject(join(folder, ".claude.json"));
    return ok({
      credentials: await missingAsNull(
        readFile(join(folder, ".credentials.json"), "utf8"),
      ),
      oauthAccount: state?.["oauthAccount"],
    });
  });
}

export function restoreClaudeCredentials(
  folder: string,
  snapshot: ClaudeCredentialSnapshot,
): Promise<Result<void>> {
  return guarded(async () => {
    const owned = await requireOwned(folder, "claude-code", basename(folder));
    if (!owned.ok) return owned;
    const path = join(folder, ".credentials.json");
    if (snapshot.credentials === null) await rm(path, { force: true });
    else await writeAtomic(path, snapshot.credentials);
    const statePath = join(folder, ".claude.json");
    const state = await readJsonObject(statePath);
    if (state === null) return ok(undefined);
    const before = canonicalize(state);
    if (snapshot.oauthAccount === undefined) delete state["oauthAccount"];
    else state["oauthAccount"] = snapshot.oauthAccount;
    if (canonicalize(state) !== before) {
      await writeAtomic(statePath, `${JSON.stringify(state, null, 2)}\n`);
    }
    return ok(undefined);
  });
}

/**
 * macOS에서 Claude Code가 이 계정 폴더의 로그인을 두는 Keychain 항목 이름들이다. 이름은 `CLAUDE_CONFIG_DIR`에 적힌
 * 글자 그대로의 hash라 같은 폴더도 표기마다 다르다. 지울 때 남는 항목이 없게 표기 변형을 모두 낸다.
 */
export function claudeKeychainServices(
  folder: string,
  home: string,
  realFolder: string = folder,
): string[] {
  const root = home.replace(/\/+$/, "");
  const spellings = new Set<string>();
  for (const path of [folder, realFolder]) {
    const bare = path.replace(/\/+$/, "");
    const forms = [bare];
    if (bare === root || bare.startsWith(`${root}/`)) {
      const rest = bare.slice(root.length);
      forms.push(`~${rest}`, `$HOME${rest}`);
    }
    for (const form of forms) spellings.add(form).add(`${form}/`);
  }
  return [...spellings].map(
    (spelling) =>
      `Claude Code-credentials-${createHash("sha256")
        .update(spelling.normalize("NFC"))
        .digest("hex")
        .slice(0, 8)}`,
  );
}
