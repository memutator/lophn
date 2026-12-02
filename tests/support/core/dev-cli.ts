import { randomUUID } from "node:crypto";
import {
  chmod,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { normalize } from "node:path";
import process from "node:process";
import { devCliLauncher } from "../../../packages/base/install/linux-install.ts";
import { winDevCliLauncher } from "../../../packages/base/install/win-install.ts";
import { hookStdoutRows } from "../../../packages/protocol/coding-agent/mod.ts";

// 설치본과 같이 shell main이 도는 Electron binary를 Node로 쓴다.
const ELECTRON = createRequire(import.meta.url)("electron") as string;

async function writeAtomicIfChanged(
  target: string,
  content: string,
  mode?: number,
): Promise<void> {
  try {
    const existing = await readFile(target, "utf8");
    if (existing === content) {
      if (mode !== undefined && process.platform !== "win32") {
        const info = await stat(target);
        if ((info.mode & 0o777) !== mode) await chmod(target, mode);
      }
      return;
    }
  } catch {
    // 없거나 못 읽으면 새로 쓴다.
  }
  // e2e와 dev가 같은 checkout에서 동시에 불러도 임시 파일이 부딪히지 않게 고유 이름을 쓴다.
  const tmp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(tmp, content, mode === undefined ? undefined : { mode });
  try {
    await rename(tmp, target);
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {});
    // Windows에서 다른 process가 같은 내용으로 방금 바꿨을 수 있다. 내용이 같으면 성공으로 본다.
    try {
      if ((await readFile(target, "utf8")) === content) return;
    } catch {
      // 원래 오류를 그대로 낸다.
    }
    throw error;
  }
}

/**
 * 개발·e2e 실행의 `lophn` launcher를 쓰고 경로를 돌려준다. 전역 hook 설정(~/.claude/settings.json 등)에 이
 * 경로가 command로 남으므로 .dev-data(schema가 바뀌면 지운다)가 아니라 저장소의 .cache/에 둔다.
 * 내용이 달라졌을 때만 rename으로 바꿔, 돌고 있는 hook이나 병렬 e2e가 반쯤 쓴 file을 읽지 않는다.
 */
export async function writeDevCli(root: string): Promise<string> {
  const dir = `${root}/.cache/dev-cli`;
  const path = `${dir}/lophn`;
  const rows = hookStdoutRows();
  await mkdir(dir, { recursive: true });
  await writeAtomicIfChanged(
    path,
    devCliLauncher(
      {
        electron:
          process.platform === "win32"
            ? ELECTRON.replaceAll("\\", "/")
            : ELECTRON,
        platform:
          process.platform === "win32" ? root.replaceAll("\\", "/") : root,
      },
      rows,
    ),
    0o755,
  );
  // Windows의 cmd·PowerShell 터미널과 harness 감지(execFile)는 sh launcher를 못 돌린다. 같은 폴더에 .cmd를 같이 두고
  // Windows의 core는 그것을 찾아 쓴다(lophnCliPath). Git Bash 터미널은 확장자 없는 sh launcher를 쓴다.
  if (process.platform !== "win32") return path;
  const cmd = `${path}.cmd`;
  await writeAtomicIfChanged(
    cmd,
    winDevCliLauncher({ electron: ELECTRON, platform: normalize(root) }, rows),
  );
  return cmd;
}
