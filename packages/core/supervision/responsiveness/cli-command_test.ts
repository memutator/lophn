import assert from "node:assert/strict";
import { win32 } from "node:path";
import { test } from "node:test";
import {
  mergeCliEnv,
  resolveCliCommand,
} from "../../../base/os/cli-command.ts";

// npm cmd-shim 8.0.0, 생성할 때 node shebang을 사용했다.
const npmShim = String.raw`@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0

IF EXIST "%dp0%\node.exe" (
  SET "_prog=%dp0%\node.exe"
) ELSE (
  SET "_prog=node"
  SET PATHEXT=%PATHEXT:;.JS;=;%
)

endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\node_modules\@openai\코드 도구\bin\codex.js" %*
`.replaceAll("\n", "\r\n");

const bin = String.raw`C:\프로그램 파일\npm`;
const node = String.raw`C:\Program Files\nodejs\node.exe`;
const cmd = win32.join(bin, "codex.cmd");
const target = win32.join(
  bin,
  "node_modules",
  "@openai",
  "코드 도구",
  "bin",
  "codex.js",
);

function files(entries: Record<string, string>) {
  return {
    platform: "win32",
    cwd: String.raw`D:\project`,
    path: win32,
    env: mergeCliEnv(
      "win32",
      { PATH: "C:\\old" },
      {
        Path: `"${bin}";${win32.dirname(node)}`,
        Pathext: ".CMD;.EXE",
      },
    ),
    isFile: (path: string) => Object.hasOwn(entries, path),
    readText: (path: string) => entries[path],
  };
}

test("Windows resolves the npm shim and passes literal argument values to node", () => {
  const args = ["", "한글 경로", 'x"y', "%MY_VAR%", "&|^", "line\nbreak"];
  const deps = files({
    [cmd]: npmShim,
    [target]: "",
    [node]: "",
    [win32.join(bin, "codex.exe")]: "",
  });
  assert.deepEqual(resolveCliCommand("codex", args, deps), {
    ok: true,
    value: { command: node, args: [target, ...args] },
  });
});

test("a missing CLI and a missing npm launcher target have distinct results", () => {
  const missing = resolveCliCommand("codex", [], files({}));
  const broken = resolveCliCommand("codex", [], files({ [cmd]: npmShim }));
  assert.equal(!missing.ok && missing.error.code, "not_found");
  assert.equal(!broken.ok && broken.error.code, "unavailable");
});

test("a custom batch script keeps its launcher and rejects line breaks in its argv", () => {
  const bat = win32.join(bin, "configured.bat");
  const deps = files({ [bat]: '@ECHO off\r\nECHO "%~1"\r\n' });
  const launch = resolveCliCommand(bat, ["not a shell token &"], deps);
  assert.equal(launch.ok && launch.value.command, "cmd.exe");
  assert.equal(launch.ok && launch.value.windowsVerbatimArguments, true);
  const invalid = resolveCliCommand(bat, ["text\nnew line"], deps);
  assert.equal(!invalid.ok && invalid.error.code, "invalid_input");
});
