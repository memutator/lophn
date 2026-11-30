import assert from "node:assert/strict";
import { test } from "node:test";

import { signalAttachedTree, signalTree, type TreeDeps } from "./tree.ts";

function fake(options: { killError?: string; taskkillCode?: number }) {
  const calls: unknown[][] = [];
  const deps: TreeDeps = {
    kill: (pid, signal) => {
      calls.push(["kill", pid, signal]);
      if (options.killError) {
        throw Object.assign(new Error("kill"), { code: options.killError });
      }
    },
    run: async (command, args) => {
      calls.push(["run", command, ...args]);
      return { code: options.taskkillCode ?? 0 };
    },
  };
  return { deps, calls };
}

test("signalTree sends to the process group on POSIX and counts ESRCH as absent", async () => {
  const sent = fake({});
  assert.equal(await signalTree(42, "SIGTERM", "linux", sent.deps), "ok");
  assert.deepEqual(sent.calls, [["kill", -42, "SIGTERM"]]);
  assert.equal(
    await signalTree(
      42,
      "SIGKILL",
      "darwin",
      fake({ killError: "ESRCH" }).deps,
    ),
    "absent",
  );
  assert.equal(
    await signalTree(42, "SIGKILL", "linux", fake({ killError: "EPERM" }).deps),
    "failed",
  );
  assert.equal(await signalTree(1, "SIGKILL", "linux", sent.deps), "failed");
});

test("signalTree runs taskkill on win32 and counts code 128 as absent", async () => {
  const ran = fake({});
  assert.equal(await signalTree(42, "SIGTERM", "win32", ran.deps), "ok");
  assert.deepEqual(ran.calls, [["run", "taskkill", "/PID", "42", "/T", "/F"]]);
  assert.equal(
    await signalTree(42, "SIGKILL", "win32", fake({ taskkillCode: 128 }).deps),
    "absent",
  );
  assert.equal(
    await signalTree(42, "SIGKILL", "win32", fake({ taskkillCode: 1 }).deps),
    "failed",
  );
});

test("attached cleanup signals the child and its descendants without touching the shell group", async () => {
  const ran = fake({});
  const list = async () => " 21 20\n 23 22\n 22 21\n 30 20\n 20 1\n";
  assert.equal(
    await signalAttachedTree(21, "SIGKILL", "darwin", { ...ran.deps, list }),
    "ok",
  );
  assert.deepEqual(ran.calls, [
    ["kill", 23, "SIGKILL"],
    ["kill", 22, "SIGKILL"],
    ["kill", 21, "SIGKILL"],
  ]);
});

test("Windows attached cleanup uses taskkill rather than looking up POSIX PIDs", async () => {
  const ran = fake({});
  const list = async () => {
    assert.fail("Windows does not enumerate processes with ps.");
  };
  assert.equal(
    await signalAttachedTree(42, "SIGKILL", "win32", { ...ran.deps, list }),
    "ok",
  );
  assert.deepEqual(ran.calls, [["run", "taskkill", "/PID", "42", "/T", "/F"]]);
});

test("attached tree cleanup follows reparented children without signaling a reused pid", async () => {
  const killed: [number, NodeJS.Signals | 0][] = [];
  const remembered = new Map<number, string>();
  let listing = "21 20 start-a\n22 21 start-b\n23 22 start-c";
  const deps: TreeDeps & {
    list(): Promise<string>;
    remembered: Map<number, string>;
  } = {
    kill(pid, signal) {
      killed.push([pid, signal]);
    },
    run: async () => ({ code: 0 }),
    list: async () => listing,
    remembered,
  };
  assert.equal(await signalAttachedTree(21, "SIGTERM", "linux", deps), "ok");
  listing = "21 99 new-process\n22 1 start-b\n24 22 start-d";
  assert.equal(await signalAttachedTree(21, "SIGKILL", "linux", deps), "ok");
  assert.deepEqual(killed, [
    [23, "SIGTERM"],
    [22, "SIGTERM"],
    [21, "SIGTERM"],
    [24, "SIGKILL"],
    [22, "SIGKILL"],
  ]);
});
