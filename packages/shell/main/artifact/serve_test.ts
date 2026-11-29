// artifact partition이 agy의 Tailwind URL을 다루는 규칙: 고정한 URL 하나에만 품은 file로 답하고, 그 URL은 agy 대화 폴더 안의
// file source 응답의 CSP에만 든다. 깨지면 모든 artifact가 바깥 script를 부를 수 있거나, 다른 `https` 요청이 답을 받는다.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { agyBrainRoot, isAgyFolder } from "../harness-widget/agy-folder.ts";
import { TAILWIND_URL } from "../harness-widget/tailwind.ts";
import { createArtifactRoots } from "./roots.ts";
import { createArtifactServer } from "./serve.ts";

test("only an agy conversation folder's file source gets the Tailwind URL in its CSP and the agy theme pairs", async () => {
  const home = await mkdtemp(join(tmpdir(), "lophn-artifact-agy-"));
  const agy = join(agyBrainRoot(home), "conv-1");
  const other = join(home, "other");
  await mkdir(agy, { recursive: true });
  await mkdir(other, { recursive: true });
  const page = "<!DOCTYPE html><html><head></head><body>x</body></html>";
  await writeFile(join(agy, "widget.html"), page);
  await writeFile(join(other, "widget.html"), page);
  const roots = createArtifactRoots();
  const agyHost = roots.register(agy);
  const otherHost = roots.register(other);
  const serve = createArtifactServer({
    rootOf: roots.rootOf,
    scopeOf: roots.scopeOf,
    remoteOf: roots.remoteOf,
    readRemote: () => Promise.resolve(null),
    readInstance: () => Promise.resolve(null),
    kit: () => Promise.resolve(null),
    tailwind: () => Promise.resolve(new TextEncoder().encode("/*tailwind*/")),
    agyFolder: (root) => isAgyFolder(root, home),
    maxBytes: 1024,
  });
  const get = (url: string) => serve(new Request(url));

  const mine = await get(`lophn-artifact://${agyHost}/widget.html`);
  assert.equal(mine.status, 200);
  assert.match(
    mine.headers.get("content-security-policy") ?? "",
    new RegExp(`script-src 'self' 'unsafe-inline' ${TAILWIND_URL}`),
  );
  const body = await mine.text();
  assert.match(
    body,
    /^<!DOCTYPE html><html><head><style data-lophn-agy-theme>/,
  );
  assert.match(body, /--card: var\(--color-surface-subtle\)/);

  const plain = await get(`lophn-artifact://${otherHost}/widget.html`);
  assert.equal(plain.status, 200);
  const csp = plain.headers.get("content-security-policy") ?? "";
  assert.match(csp, /script-src 'self' 'unsafe-inline'(;|$)/);
  assert.ok(!csp.includes("gstatic"));
  assert.equal(await plain.text(), page);

  const script = await get(TAILWIND_URL);
  assert.equal(script.status, 200);
  assert.equal(await script.text(), "/*tailwind*/");
  for (const url of [
    `${TAILWIND_URL}?x=1`,
    "https://www.gstatic.com/antigravity/web/dev/other.js",
    "https://example.com/",
  ]) {
    assert.equal((await get(url)).status, 404, url);
  }
});

test("only a root inside brain/<conversation> counts as an agy folder, even when $HOME is a symlink", async () => {
  const home = "/tmp/x";
  const brain = `${home}/.gemini/antigravity-cli/brain`;
  for (const [root, expected] of [
    [`${brain}/c`, true],
    [`${brain}/c/sub`, true],
    [`${home}/.gemini/antigravity-cli/brain-evil/c`, false],
    [brain, false],
    [`${brain}/`, false],
    [`${home}/other${brain}/c`, false],
    [`${brain}/c/../../..`, false],
    [`${brain}/..`, false],
    [`${brain}/./c`, false],
  ] as const) {
    assert.equal(isAgyFolder(root, home), expected, root);
  }

  // /home -> /var/home 같은 symlink home: file source의 root는 realpath라 brain도 realpath로 풀어 맞춘다.
  const real = await mkdtemp(join(tmpdir(), "lophn-agy-real-"));
  const link = join(await mkdtemp(join(tmpdir(), "lophn-agy-link-")), "home");
  await symlink(real, link);
  await mkdir(join(real, ".gemini", "antigravity-cli", "brain", "c"), {
    recursive: true,
  });
  assert.equal(
    isAgyFolder(
      join(await realpath(link), ".gemini/antigravity-cli/brain/c"),
      link,
    ),
    true,
  );
});
