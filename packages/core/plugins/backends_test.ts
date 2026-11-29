import assert from "node:assert/strict";
import { test } from "node:test";
import { backendEnv } from "./backends.ts";

test("the backend env drops lophn and electron internals and keeps the person's env", () => {
  const env = backendEnv({
    LOPHN_HOME: "/home/person/.lophn",
    LOPHN_AGENT_CREDENTIAL: "secret",
    ELECTRON_RUN_AS_NODE: "1",
    ELECTRON_NO_ATTACH_CONSOLE: "1",
    NODE_CHANNEL_FD: "3",
    PATH: "/usr/bin",
    OPENAI_API_KEY: "kept",
  });
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.OPENAI_API_KEY, "kept");
  assert.equal(env.NODE_CHANNEL_FD, undefined);
  assert.equal(
    Object.keys(env).some((name) => name.startsWith("LOPHN_")),
    false,
  );
  // Node로 돌리는 표지만 남는다.
  assert.deepEqual(
    Object.keys(env).filter((name) => name.startsWith("ELECTRON_")),
    ["ELECTRON_RUN_AS_NODE"],
  );
  assert.equal(env.ELECTRON_RUN_AS_NODE, "1");
});
