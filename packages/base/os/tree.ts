import type { OsPlatform } from "./home.ts";

export type TreeResult = "ok" | "absent" | "failed";

export type TreeDeps = {
  kill(pid: number, signal: NodeJS.Signals | 0): void;
  run(command: string, args: string[]): Promise<{ code: number | null }>;
};

const TASKKILL_NOT_FOUND = 128;
const RUN_TIMEOUT_MS = 1000;

function codeOf(thrown: unknown): unknown {
  return (thrown as { code?: unknown } | null)?.code;
}

// POSIX는 process group(pid가 group leader)에 신호를 보내고, Windows는 신호 구분 없이 taskkill로 트리를 끈다.
export async function signalTree(
  pid: number,
  signal: "SIGTERM" | "SIGKILL",
  platform: OsPlatform,
  deps: TreeDeps,
): Promise<TreeResult> {
  if (!Number.isInteger(pid) || pid <= 1) return "failed";
  if (platform === "win32") {
    const { code } = await deps.run("taskkill", [
      "/PID",
      String(pid),
      "/T",
      "/F",
    ]);
    if (code === 0) return "ok";
    return code === TASKKILL_NOT_FOUND ? "absent" : "failed";
  }
  try {
    deps.kill(-pid, signal);
    return "ok";
  } catch (thrown) {
    return codeOf(thrown) === "ESRCH" ? "absent" : "failed";
  }
}

// Foreground TUI는 shell과 process group을 공유한다. 양수 PID만 골라 신호를 보낸다.
export async function signalAttachedTree(
  pid: number,
  signal: "SIGTERM" | "SIGKILL",
  platform: OsPlatform,
  deps: TreeDeps & { list(): Promise<string> },
): Promise<TreeResult> {
  if (!Number.isInteger(pid) || pid <= 1) return "failed";
  if (platform === "win32") return signalTree(pid, signal, platform, deps);
  const children = new Map<number, number[]>();
  let failed = false;
  try {
    const listing = await deps.list();
    for (const line of listing.split("\n")) {
      const match = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
      if (match === null) continue;
      const child = Number(match[1]);
      const parent = Number(match[2]);
      if (child <= 1 || child === parent) continue;
      const siblings = children.get(parent) ?? [];
      siblings.push(child);
      children.set(parent, siblings);
    }
  } catch {
    failed = true;
  }
  const tree = new Set([pid]);
  for (const parent of tree) {
    for (const child of children.get(parent) ?? []) tree.add(child);
  }
  let signaled = false;
  for (const child of [...tree].reverse()) {
    try {
      deps.kill(child, signal);
      signaled = true;
    } catch (thrown) {
      if (codeOf(thrown) !== "ESRCH") failed = true;
    }
  }
  return failed ? "failed" : signaled ? "ok" : "absent";
}

// 신호 0으로 트리가 남았는지 본다. Windows에는 group이 없어 root pid만 본다.
export function treeGone(
  pid: number,
  platform: OsPlatform,
  deps: Pick<TreeDeps, "kill">,
): boolean {
  try {
    deps.kill(platform === "win32" ? pid : -pid, 0);
    return false;
  } catch (thrown) {
    return codeOf(thrown) === "ESRCH";
  }
}

// node:child_process의 spawn 꼴 중 쓰는 것만. base는 node: import를 못 해서 조립하는 곳이 `nodeTreeDeps(spawn)`으로 넘긴다.
export type TreeChild = {
  kill(): unknown;
  once(event: "error", listener: () => void): unknown;
  once(event: "close", listener: (code: number | null) => void): unknown;
};

export function nodeTreeDeps(
  spawn: (
    command: string,
    args: string[],
    options: { stdio: "ignore"; windowsHide: true },
  ) => TreeChild,
): TreeDeps {
  return {
    kill: (pid, signal) => {
      process.kill(pid, signal);
    },
    run: (command, args) =>
      new Promise((resolve) => {
        const child = spawn(command, args, {
          stdio: "ignore",
          windowsHide: true,
        });
        const timer = setTimeout(() => {
          child.kill();
          resolve({ code: null });
        }, RUN_TIMEOUT_MS);
        child.once("error", () => {
          clearTimeout(timer);
          resolve({ code: null });
        });
        child.once("close", (code) => {
          clearTimeout(timer);
          resolve({ code });
        });
      }),
  };
}
