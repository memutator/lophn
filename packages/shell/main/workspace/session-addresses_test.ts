import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { moveSessionAddresses } from "./session-addresses.ts";

const FAKE = "ses_01hzx3k4m5n6p7q8r9s0t1v2w3";
const OTHER = "ses_01hzx3k4m5n6p7q8r9s0t1v2w4";
const RECORD = "ses_01j0000000000000000000000a";

const lookup = {
  ofTab: (fake: string) => (fake === FAKE ? RECORD : null),
  ofHarness: (key: string) => (key === "claude:abc" ? RECORD : null),
};

async function withRoot(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "lophn-addresses-"));
  try {
    await mkdir(join(root, "shell", "workspaces"), { recursive: true });
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("the old tab id and harness key become the record; what is not found stays", async () => {
  await withRoot(async (root) => {
    const layout = join(root, "shell", "workspaces", "home.json");
    await writeFile(
      layout,
      JSON.stringify({
        desks: [
          {
            tabs: [
              {
                kind: "terminal",
                key: "a",
                owner: FAKE,
                fields: { session: FAKE },
              },
              {
                kind: "terminal",
                key: "b",
                owner: OTHER,
                fields: { session: OTHER },
              },
            ],
          },
        ],
      }),
    );
    const marks = join(root, "shell", "thread-bookmarks.json");
    await writeFile(
      marks,
      JSON.stringify({
        "claude:abc": [{ message: "m1", at: "t" }],
        "codex:zzz": [{ message: "m2", at: "t" }],
        [RECORD]: [{ message: "m3", at: "t" }],
      }),
    );
    assert.equal(await moveSessionAddresses({ dataRoot: root, lookup }), 3);
    const tabs = JSON.parse(await readFile(layout, "utf8")).desks[0].tabs;
    assert.deepEqual([tabs[0].owner, tabs[0].fields.session], [RECORD, RECORD]);
    assert.deepEqual([tabs[1].owner, tabs[1].fields.session], [OTHER, OTHER]);
    const kept = JSON.parse(await readFile(marks, "utf8"));
    assert.deepEqual(
      kept[RECORD].map((one: { message: string }) => one.message),
      ["m3", "m1"],
    );
    assert.equal(kept["claude:abc"], undefined);
    assert.equal(kept["codex:zzz"].length, 1);
  });
});

test("with nothing to move, no file is written", async () => {
  await withRoot(async (root) => {
    assert.equal(await moveSessionAddresses({ dataRoot: root, lookup }), 0);
    await assert.rejects(stat(join(root, "shell", "thread-bookmarks.json")));
    const layout = join(root, "shell", "workspaces", "home.json");
    await writeFile(layout, JSON.stringify({ desks: [] }));
    const before = (await stat(layout)).mtimeMs;
    assert.equal(await moveSessionAddresses({ dataRoot: root, lookup }), 0);
    assert.equal((await stat(layout)).mtimeMs, before);
  });
});
