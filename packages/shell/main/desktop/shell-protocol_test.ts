import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { createShellHandler } from "./shell-protocol.ts";

const SHA = "a".repeat(64);

// dist에는 무엇이든 있다고 답하는 가짜 fs. plugin 주소가 dist로 새면 200이 되어 드러난다.
const everything = {
  lstat: async () => ({
    isSymbolicLink: () => false,
    isFile: () => true,
    size: 10,
  }),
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

test("창 바탕 그림 주소는 themes 폴더 바로 아래의 그림 file만 내주고 dist로 가지 않는다", async () => {
  const folder = resolve("/data/themes");
  const files: Record<
    string,
    { link?: boolean; dir?: boolean; size?: number }
  > = {
    [folder]: { dir: true },
    [join(folder, "my wall.jpg")]: {},
    [join(folder, "big.png")]: { size: 8 * 1024 * 1024 + 1 },
    [join(folder, "linked.png")]: { link: true },
    [join(folder, "folder.png")]: { dir: true },
    [join(folder, "secrets.json")]: {},
  };
  const read: string[] = [];
  const serve = createShellHandler({
    distDir: "/dist",
    themesDir: folder,
    fs: {
      lstat: async (path) => {
        const file = files[path];
        if (file === undefined) throw new Error("ENOENT");
        return {
          isSymbolicLink: () => file.link === true,
          isFile: () => file.dir !== true,
          size: file.size ?? 10,
        };
      },
      realpath: async (path) => path,
      readFile: async (path) => {
        read.push(path);
        return new TextEncoder().encode("image");
      },
    },
  });
  const ok = await serve(get("/themes/my%20wall.jpg?v=1-10"));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers["content-type"], "image/jpeg");
  assert.deepEqual(read, [join(folder, "my wall.jpg")]);
  for (const path of [
    "/themes/big.png",
    "/themes/linked.png",
    "/themes/folder.png",
    "/themes/secrets.json",
    "/themes/missing.png",
    "/themes/..%2Fsettings.json",
    "/themes/%2E%2E%2Fx.png",
    "/themes/sub/x.png",
    "/themes/.hidden.png",
    "/themes/%E0%A4%A.png",
    "/themes/",
  ]) {
    assert.equal((await serve(get(path))).status, 404, path);
  }
  assert.equal(read.length, 1);
  files[folder] = { link: true, dir: true };
  assert.equal((await serve(get("/themes/my%20wall.jpg"))).status, 404);
  assert.equal(read.length, 1);
  // themes 폴더를 모르면 그림 주소는 모두 404다.
  const without = createShellHandler({ distDir: "/dist", fs: everything });
  assert.equal((await without(get("/themes/my%20wall.jpg"))).status, 404);
});

test("HTML 응답은 script-src를 약화하지 않고 style-src에 요청별 nonce와 meta 태그를 싣는다", async () => {
  let count = 0;
  const serve = createShellHandler({
    distDir: "/dist",
    nonce: () => `nonce-${++count}`,
    fs: {
      lstat: async () => ({
        isSymbolicLink: () => false,
        isFile: () => true,
        size: 64,
      }),
      realpath: async (path: string) => path,
      readFile: async (path: string) =>
        new TextEncoder().encode(
          path.endsWith(".html")
            ? "<!doctype html><html><head><title>x</title></head><body></body></html>"
            : "console.log(1);",
        ),
    },
  });
  const first = await serve(get("/index.html"));
  const second = await serve(get("/index.html"));
  assert.equal(first.status, 200);
  const csp1 = first.headers["content-security-policy"] ?? "";
  const csp2 = second.headers["content-security-policy"] ?? "";
  assert.match(csp1, /style-src 'self' 'nonce-nonce-1';/);
  assert.match(csp2, /style-src 'self' 'nonce-nonce-2';/);
  assert.match(csp1, /script-src 'self';/);
  assert.doesNotMatch(csp1, /script-src[^;]*unsafe-inline/);
  assert.doesNotMatch(csp1, /style-src 'self'[^;]*unsafe-inline/);
  const html1 = new TextDecoder().decode(first.body ?? new Uint8Array());
  assert.ok(
    html1.includes(
      '<meta name="lophn-style-nonce" content="nonce-1" /></head>',
    ),
  );
  // JS 등 비-HTML 응답은 nonce 없이 정적 style-src 'self'를 유지한다.
  const js = await serve(get("/desktop.js"));
  assert.equal(js.status, 200);
  assert.match(
    js.headers["content-security-policy"] ?? "",
    /style-src 'self';/,
  );
  assert.doesNotMatch(js.headers["content-security-policy"] ?? "", /nonce-/);
});
