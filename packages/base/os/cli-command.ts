import { errorCode } from "../errors.ts";
import { err, ok, type Result } from "../result.ts";
import { cmdShimCommand } from "./cmd-shim.ts";
import type { OsPlatform } from "./home.ts";

type Env = Readonly<Record<string, string | undefined>>;

export type CliCommand = {
  command: string;
  args: string[];
  windowsVerbatimArguments?: true;
};

type CommandDeps = {
  platform: OsPlatform;
  cwd: string;
  env: Env;
  path: {
    dirname(path: string): string;
    extname(path: string): string;
    resolve(...paths: string[]): string;
  };
  isFile(path: string): boolean;
  readText(path: string): string;
};

export function windowsExecutableExtensions(
  value: string | undefined,
): string[] {
  return (value || ".COM;.EXE;.BAT;.CMD")
    .split(";")
    .filter((ext) => ext !== "")
    .map((ext) => ext.toLowerCase());
}

// Windows 환경 이름은 case-insensitive다. 같은 이름이 여럿이면 Node spawn은 정렬상 첫 이름을
// 쓰므로, 합친 순서대로 마지막으로 지정한 값만 남긴다.
export function mergeCliEnv(
  platform: OsPlatform,
  base: Env,
  given: Env | undefined,
): Record<string, string> {
  const entries = [...Object.entries(base), ...Object.entries(given ?? {})];
  return Object.fromEntries(
    entries
      .filter((entry): entry is [string, string] => entry[1] !== undefined)
      .map(([name, value]) => [
        platform === "win32" ? name.toUpperCase() : name,
        value,
      ]),
  );
}

function windowsEnv(env: Env, name: string): string | undefined {
  return Object.entries(env).find(([key]) => key.toUpperCase() === name)?.[1];
}

function findWindowsCommand(
  command: string,
  deps: CommandDeps,
): string | undefined {
  const explicit = /[:\\/]/.test(command);
  const directories = explicit
    ? [deps.cwd]
    : (windowsEnv(deps.env, "PATH") ?? "")
        .split(";")
        .map((dir) => dir.trim().replace(/^"(.*)"$/, "$1"))
        .filter(Boolean);
  const extensions = deps.path.extname(command)
    ? [""]
    : windowsExecutableExtensions(windowsEnv(deps.env, "PATHEXT"));
  let unreadable: unknown;
  for (const dir of directories) {
    for (const ext of extensions) {
      const path = deps.path.resolve(deps.cwd, dir, command + ext);
      try {
        if (deps.isFile(path)) return path;
      } catch (cause) {
        const code = errorCode(cause);
        if (code !== "ENOENT" && code !== "ENOTDIR") unreadable ??= cause;
      }
    }
  }
  if (unreadable !== undefined) throw unreadable;
  return undefined;
}

// npm cmd-shim의 기본 템플릿이다. shebang이 node인 shim과 native bin shim만 직접 연다.
// 설치자나 사람이 명령을 더 넣은 batch 파일은 템플릿의 일부가 닮아도 그대로 실행한다.
const NPM_HEADER = [
  "@echo off",
  "goto start",
  ":find_dp0",
  "set dp0=%~dp0",
  "exit /b",
  ":start",
  "setlocal",
  "call :find_dp0",
];
const NPM_NODE_PREFIX = [
  'if exist "%dp0%\\node.exe" (',
  'set "_prog=%dp0%\\node.exe"',
  ") else (",
  'set "_prog=node"',
  "set pathext=%pathext:;.js;=;%",
  ")",
];
const NPM_NODE_RUN =
  'endlocal & goto #_undefined_# 2>nul || title %comspec% & "%_prog%"';

function npmTarget(
  source: string,
): { relative: string; node: boolean } | undefined {
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!NPM_HEADER.every((line, i) => lines[i]?.toLowerCase() === line)) return;
  const body = lines.slice(NPM_HEADER.length);
  const matchTarget = (line: string) =>
    /^"%dp0%\\([^"%]+)" %\*$/i.exec(line)?.[1];
  const [first] = body;
  if (body.length === 1 && first !== undefined) {
    const relative = matchTarget(first);
    return relative && /\.(exe|com)$/i.test(relative)
      ? { relative, node: false }
      : undefined;
  }
  if (
    body.length !== NPM_NODE_PREFIX.length + 1 ||
    !NPM_NODE_PREFIX.every((line, i) => body[i]?.toLowerCase() === line)
  )
    return;
  const run = body[NPM_NODE_PREFIX.length];
  if (run === undefined || !run.toLowerCase().startsWith(NPM_NODE_RUN + " "))
    return;
  const relative = matchTarget(run.slice(NPM_NODE_RUN.length).trimStart());
  return relative ? { relative, node: true } : undefined;
}

export function resolveCliCommand(
  command: string,
  args: readonly string[],
  deps: CommandDeps,
): Result<CliCommand> {
  if (deps.platform !== "win32") return ok({ command, args: [...args] });
  try {
    const file = findWindowsCommand(command, deps);
    if (file === undefined) {
      return err({
        code: "not_found",
        message: `\`${command}\` was not found on PATH.`,
      });
    }
    if (!/\.(cmd|bat)$/i.test(file))
      return ok({ command: file, args: [...args] });
    const shim = npmTarget(deps.readText(file));
    if (shim !== undefined) {
      const dir = deps.path.dirname(file);
      const target = deps.path.resolve(dir, shim.relative);
      if (!deps.isFile(target)) {
        return err({
          code: "unavailable",
          message: `Could not start \`${command}\`. Its npm launcher target does not exist.`,
        });
      }
      if (!shim.node) return ok({ command: target, args: [...args] });
      const localNode = deps.path.resolve(dir, "node.exe");
      const node = deps.isFile(localNode)
        ? localNode
        : findWindowsCommand("node.exe", deps);
      return node === undefined
        ? err({
            code: "unavailable",
            message: `Could not start \`${command}\`. Its npm launcher needs node.exe.`,
          })
        : ok({ command: node, args: [target, ...args] });
    }
    if ([file, ...args].some((arg) => /[\r\n\0]/.test(arg))) {
      return err({
        code: "invalid_input",
        message: "A Windows batch command cannot contain a line break or NUL.",
      });
    }
    return ok({
      ...cmdShimCommand(
        windowsEnv(deps.env, "COMSPEC") || "cmd.exe",
        file,
        args,
      ),
      windowsVerbatimArguments: true,
    });
  } catch {
    return err({
      code: "unavailable",
      message: `Could not read the launcher for \`${command}\`.`,
    });
  }
}
