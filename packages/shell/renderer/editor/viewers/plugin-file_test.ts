import assert from "node:assert/strict";
import { test } from "node:test";

import type { FileReply, FileText, FileWritten } from "../../../ipc/files.ts";
import type { EditorFiles } from "../source.ts";
import { pluginFileAccess } from "./plugin-file.ts";

// 디스크 하나를 흉내 낸다. 쓰기는 base_hash가 지금 hash와 다르면 conflict이고 글은 그대로다(main의 file adapter와 같은 규칙).
function disk(text: string) {
  const state = { text, hash: "h0" };
  const files = {
    read: (): Promise<FileReply<FileText>> =>
      Promise.resolve({
        ok: true,
        value: { text: state.text, hash: state.hash, modified_at: 0 },
      }),
    write: (input: {
      base_hash: string | null;
      text: string;
    }): Promise<FileReply<FileWritten>> => {
      if (input.base_hash !== state.hash) {
        return Promise.resolve({ ok: false, code: "conflict" });
      }
      state.text = input.text;
      state.hash = `h${Number(state.hash.slice(1)) + 1}`;
      return Promise.resolve({ ok: true, value: { hash: state.hash } });
    },
  } as unknown as EditorFiles;
  return { state, sessions: { files, watch: () => () => {} } };
}

test("plugin file: writing after the disk changed since the read is a conflict and the disk keeps its text", async () => {
  const { state, sessions } = disk("one");
  const file = pluginFileAccess({ path: "/a.md", readOnly: false, sessions });
  await file.read();
  state.text = "changed outside";
  state.hash = "h9";
  const reply = await file.write?.("mine");
  assert.deepEqual(reply, { ok: false, code: "conflict" });
  assert.equal(state.text, "changed outside");
  // 다시 읽으면 새 hash를 base로 쓴다.
  await file.read();
  assert.equal((await file.write?.("mine"))?.ok, true);
  assert.equal(state.text, "mine");
});

test("plugin file: a read-only file gives the plugin no way to write", () => {
  const { sessions } = disk("one");
  const file = pluginFileAccess({ path: "/a.md", readOnly: true, sessions });
  assert.equal("write" in file, false);
});
