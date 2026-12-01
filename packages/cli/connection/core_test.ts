import assert from "node:assert/strict";
import { test } from "node:test";

import { agentCredential } from "./client/token.ts";
import { openConnection, stopCore } from "./core.ts";

const env = (values: Record<string, string>) => ({
  get: (name: string) => values[name],
});

test("자격 없는 agent shell 안의 CLI는 core에 붙지도, core를 띄우지도, 멈추지도 않는다", async () => {
  const touched: string[] = [];
  const io = {
    env: env({ LOPHN_AGENT_SHELL: "1" }),
    dataRoot: "/data",
    platform: "linux" as const,
    platformRoot: "/platform",
    productVersion: "0.0.0",
    dial: (() => {
      touched.push("dial");
      throw new Error("dialed");
    }) as never,
    spawnDetached: (() => {
      touched.push("spawn");
      throw new Error("spawned");
    }) as never,
  };
  const opened = await openConnection(io);
  assert.equal(opened.ok, false);
  assert.equal(!opened.ok && opened.error.code, "forbidden");
  const stopped = await stopCore(io);
  assert.equal(!stopped.ok && stopped.error.code, "forbidden");
  assert.deepStrictEqual(touched, []);
});

test("turn 자격 file이 비었을 때 GUI 탭의 CLI는 사람 자격으로 바꾸지 않고, 차 있으면 사람 자격을 받지 않는다", async () => {
  const touched: string[] = [];
  let file: string | null = null;
  const io = {
    env: env({ LOPHN_AGENT_CREDENTIAL_FILE: "/run/credentials/trm_1" }),
    dataRoot: "/data",
    platform: "linux" as const,
    platformRoot: "/platform",
    productVersion: "0.0.0",
    readCredential: () => file,
    credentialWaitMs: 0,
    dial: (async (request: string) => {
      touched.push(String(JSON.parse(request).type));
      return { ok: false, error: { code: "unavailable", message: "no core" } };
    }) as never,
    spawnDetached: (() => {
      touched.push("spawn");
      throw new Error("spawned");
    }) as never,
  };
  const outside = await openConnection(io);
  assert.equal(!outside.ok && outside.error.code, "unauthorized");
  const stopped = await stopCore(io);
  assert.equal(!stopped.ok && stopped.error.code, "forbidden");
  assert.deepStrictEqual(touched, []);
  // turn 안: 그 core를 찾기만 하고(identify) 사람 token을 받는 connect나 core 띄우기는 하지 않는다.
  file = "agent-token\n";
  await openConnection(io);
  assert.deepStrictEqual(touched, ["identify"]);
});

test("a command at the very start of a turn waits briefly for the turn credential file instead of failing", async () => {
  const touched: string[] = [];
  let reads = 0;
  const opened = await openConnection({
    env: env({ LOPHN_AGENT_CREDENTIAL_FILE: "/run/credentials/trm_1" }),
    dataRoot: "/data",
    platform: "linux" as const,
    platformRoot: "/platform",
    productVersion: "0.0.0",
    // core가 file을 쓰기 전에 한 번 읽는다.
    readCredential: () => (++reads === 1 ? null : "agent-token"),
    credentialWaitMs: 1_000,
    dial: (async (request: string) => {
      touched.push(String(JSON.parse(request).type));
      return { ok: false, error: { code: "unavailable", message: "no core" } };
    }) as never,
    spawnDetached: (() => {
      throw new Error("spawned");
    }) as never,
  });
  assert.equal(!opened.ok && opened.error.code, "unavailable");
  assert.deepStrictEqual(touched, ["identify"]);
});

// 탭 shell의 env에는 자격 file 경로가 있고 그 탭의 harness가 물려받는다. 사람이 shell에서 직접 친 `lophn`(부모 process가 탭 shell)은 file이 차
// 있어도 사람 자격이어야 한다. 아니면 사람이 자기 명령을 agent 자격으로 부른다.
test("a lophn the person typed in the tab shell (parent is the tab shell) is not an agent even when the credential file is full", () => {
  const values = {
    LOPHN_AGENT_CREDENTIAL_FILE: "/run/credentials/key",
    LOPHN_SHELL_PID: "4242",
  };
  const read = () => "agent-token";
  assert.equal(agentCredential(env(values), read, 4242), undefined);
  assert.deepEqual(agentCredential(env(values), read, 4243), {
    token: "agent-token",
  });
  // 시작 층이 없으면 가릴 수 없어 agent다.
  assert.deepEqual(
    agentCredential(
      env({ LOPHN_AGENT_CREDENTIAL_FILE: "/run/credentials/key" }),
      read,
      4242,
    ),
    { token: "agent-token" },
  );
});
