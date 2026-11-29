// agy 답 글의 `<agent-embed>`는 그 대화의 artifact 폴더 안 `.html`일 때만 widget이 되고, 그 밖 경로는 글에 남는다.
// 깨지면 agent 글 한 줄이 폴더 밖 file을 대화 안 view로 열게 만든다.
import assert from "node:assert/strict";
import { test } from "node:test";

import { brainFolder, takeEmbeds } from "./agent-embed.ts";

const folder = brainFolder("/home/u", "conv-1") ?? "";

test("agent-embed becomes a widget only inside the conversation folder", () => {
  const inside = `file://${folder}/widget.html`;
  const taken = takeEmbeds(
    `Here:\n<agent-embed src="${inside}"></agent-embed>\nDone`,
    folder,
  );
  assert.deepEqual(taken.widgets, [
    { path: `${folder}/widget.html`, title: null },
  ]);
  assert.equal(taken.text, "Here:\n\nDone");

  for (const src of [
    "file:///etc/passwd.html",
    `file://${folder}/../conv-2/widget.html`,
    `file://${folder}/%2e%2e/%2e%2e/secret.html`,
    "file:///home/u/.gemini/antigravity-cli/brain/conv-10/widget.html",
    `file://${folder}/notes.txt`,
    "https://example.com/widget.html",
  ]) {
    const text = `<agent-embed src="${src}"></agent-embed>`;
    const kept = takeEmbeds(text, folder);
    assert.deepEqual(kept.widgets, [], src);
    assert.equal(kept.text, text, src);
  }
});
