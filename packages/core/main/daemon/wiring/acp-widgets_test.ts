// 화면이 아무 path나 물어 widget을 읽지 못하게 하는 규칙: 그 대화가 낸 `widgets`에 있고 그 대화의 artifact 폴더 안 일반 file만 읽는다.
// 깨지면 대화 화면이 사람의 임의 file(`~/.ssh`, 다른 대화의 artifact)을 봉한 view로 읽어 낸다.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ok } from "../../../../base/mod.ts";
import type { AcpState } from "../../../../protocol/acp/mod.ts";
import { readWidget } from "./acp-widgets.ts";

test("widget_read reads only listed html files inside the conversation's own folder", async () => {
  const home = mkdtempSync(join(tmpdir(), "lophn-widget-"));
  const brain = join(home, ".gemini", "antigravity-cli", "brain");
  const mine = join(brain, "conv-a");
  const other = join(brain, "conv-b");
  mkdirSync(mine, { recursive: true });
  mkdirSync(other, { recursive: true });
  const secret = join(home, "secret.html");
  writeFileSync(secret, "secret");
  writeFileSync(join(mine, "ok.html"), "<p>ok</p>");
  writeFileSync(join(mine, "unlisted.html"), "unlisted");
  writeFileSync(join(other, "theirs.html"), "theirs");
  writeFileSync(join(mine, "big.html"), Buffer.alloc(4 * 1024 * 1024 + 1));
  symlinkSync(secret, join(mine, "link.html"));
  symlinkSync(other, join(mine, "dir"));
  // 열면 영영 막히는 FIFO. 일반 file이 아니라 열기 전에 거절해야 한다(Windows에는 없다).
  const fifo = process.platform === "win32" ? null : join(mine, "pipe.html");
  if (fifo !== null) execFileSync("mkfifo", [fifo]);
  const listed = [
    "ok.html",
    "big.html",
    "link.html",
    "dir/theirs.html",
    ...(fifo === null ? [] : ["pipe.html"]),
  ].map((name) => ({ path: join(mine, name), title: null }));
  listed.push({ path: join(other, "theirs.html"), title: null });
  listed.push({ path: secret, title: null });
  const state = {
    session: { cli_session: "conv-a" },
    items: [{ kind: "message", widgets: listed }],
  } as unknown as AcpState;
  const deps = { snapshot: () => ok(state), home };
  const read = (path: string) => readWidget(deps, "ses_x", path);

  const good = await read(join(mine, "ok.html"));
  assert.ok(good.ok);
  assert.equal(new TextDecoder().decode(good.value), "<p>ok</p>");

  for (const path of [
    join(mine, "unlisted.html"),
    join(other, "theirs.html"),
    secret,
    join(mine, "link.html"),
    join(mine, "dir", "theirs.html"),
    join(mine, "..", "conv-b", "theirs.html"),
    join(mine, "big.html"),
    ...(fifo === null ? [] : [fifo]),
  ]) {
    const result = await read(path);
    assert.ok(!result.ok, path);
    assert.equal(result.error.code, "not_found", path);
  }
  assert.equal(
    (
      await readWidget(
        { ...deps, snapshot: () => undefined },
        "ses_x",
        join(mine, "ok.html"),
      )
    ).ok,
    false,
  );

  // 쓸 수 없는 conversation id(`""`, `.`, `..`)는 폴더가 brain 자신이나 그 부모가 되어 다른 대화의 file이 열린다.
  const agyRoot = join(home, ".gemini", "antigravity-cli");
  for (const [id, file] of [
    ["", join(brain, "root.html")],
    [".", join(brain, "root.html")],
    ["..", join(agyRoot, "parent.html")],
  ] as const) {
    writeFileSync(file, "x");
    const odd = {
      session: { cli_session: id },
      items: [{ kind: "message", widgets: [{ path: file, title: null }] }],
    } as unknown as AcpState;
    const result = await readWidget(
      { snapshot: () => ok(odd), home },
      "ses_x",
      file,
    );
    assert.ok(!result.ok, `conversation ${JSON.stringify(id)}`);
  }
});
