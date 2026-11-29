import assert from "node:assert/strict";
import { test } from "node:test";

import { createShellHandler } from "./shell-protocol.ts";

const SHA = "a".repeat(64);

// dist에는 무엇이든 있다고 답하는 가짜 fs. plugin 주소가 dist로 새면 200이 되어 드러난다.
const everything = {
  lstat: async () => ({ isSymbolicLink: () => false }),
  realpath: async (path: string) => path,
  readFile: async () => new TextEncoder().encode("from dist"),
};

function setup(bundle: string | null) {
  const calls: unknown[] = [];
  const serve = createShellHandler({
    distDir: "/dist",
    fs: everything,
    pluginBundle: async (input) => {
      calls.push(input);
      return bundle;
    },
  });
  return { serve, calls };
}

const get = (path: string, method = "GET") =>
  new Request(`lophn-shell://desktop${path}`, { method });

test("plugin 주소는 꼴이 맞을 때만 core가 준 글을 내준다", async () => {
  const { serve, calls } = setup("export const x = 1;");
  const js = await serve(get(`/plugins/notes/${SHA}/ui.js`));
  assert.equal(js.status, 200);
  assert.equal(js.headers["content-type"], "text/javascript; charset=utf-8");
  assert.equal(
    new TextDecoder().decode(js.body ?? new Uint8Array()),
    "export const x = 1;",
  );
  const css = await serve(get(`/plugins/notes/${SHA}/ui.css`));
  assert.equal(css.headers["content-type"], "text/css; charset=utf-8");
  const head = await serve(get(`/plugins/notes/${SHA}/ui.js`, "HEAD"));
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.deepEqual(calls[0], { plugin: "notes", sha256: SHA, file: "ui.js" });
});

test("틀린 plugin 주소는 core를 부르지 않고 404이며 dist의 file도 내주지 않는다", async () => {
  const { serve, calls } = setup("text");
  for (const path of [
    `/plugins/notes/${SHA}/other.js`,
    `/plugins/notes/${SHA}/sub/ui.js`,
    `/plugins/notes/${"A".repeat(64)}/ui.js`,
    `/plugins/notes/${"a".repeat(63)}/ui.js`,
    `/plugins/Notes/${SHA}/ui.js`,
    `/plugins/notes/%2e%2e/ui.js`,
    `/plugins/notes/ui.js`,
    `/plugins/`,
  ]) {
    const res = await serve(get(path));
    assert.equal(res.status, 404, path);
  }
  assert.equal(calls.length, 0);
  // 옳은 꼴이어도 core가 내주지 않으면 dist로 가지 않고 404다.
  const refused = setup(null);
  const res = await refused.serve(get(`/plugins/notes/${SHA}/ui.js`));
  assert.equal(res.status, 404);
  // plugin 주소가 아니면 지금처럼 dist를 본다.
  assert.equal((await serve(get("/index.html"))).status, 200);
});
