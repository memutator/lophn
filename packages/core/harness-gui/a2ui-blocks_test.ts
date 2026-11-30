import assert from "node:assert/strict";
import { test } from "node:test";
import { type A2uiMessage, appCatalogId } from "../../protocol/a2ui/mod.ts";
import type { AcpSurface } from "../../protocol/acp/items.ts";
import {
  createSurfaceBook,
  readAction,
  takeAction,
  takeBlocks,
  takePosted,
} from "./a2ui-blocks.ts";

// harness 대화는 ledger에 없다. 답 글의 블록이 검사를 거쳐 surface가 되고, 판 번호와 "답했나"는 책이 쥔다. 사람 화면에
// 깨진 surface가 가거나, 같은 판의 단추가 CLI에 두 번 가면 안 된다.

const create = (id: string, text = "hi") =>
  JSON.stringify({
    version: "1.0",
    createSurface: {
      surfaceId: id,
      components: [{ id: "root", component: "Text", text }],
    },
  });
const update = (id: string, text: string) =>
  JSON.stringify({
    version: "1.0",
    updateComponents: {
      surfaceId: id,
      components: [{ id: "root", component: "Text", text }],
    },
  });
const block = (...lines: string[]) => `<a2ui>\n${lines.join("\n")}\n</a2ui>`;

test("검사를 지나지 못한 블록은 글에 남고, 지난 블록은 글에서 빠져 이어진 판 번호의 surface가 된다", () => {
  const book = createSurfaceBook();
  const first = takeBlocks(`Here.\n\n${block(create("s1"))}\n\nDone.`, book);
  assert.equal(first.text, "Here.\n\nDone.");
  assert.deepStrictEqual(
    first.surfaces.map((one) => [one.surface_id, one.revision]),
    [["s1", 1]],
  );
  // 같은 surface의 update는 마지막 판에 접혀 판이 오른다.
  const next = takeBlocks(block(update("s1", "two")), book);
  assert.deepStrictEqual(
    next.surfaces.map((one) => [one.surface_id, one.revision]),
    [["s1", 2]],
  );
  assert.equal(next.text, "");

  // 한 줄에 메시지 하나(JSONL)인 블록도 하나의 surface다.
  const lines = takeBlocks(block(create("s9"), update("s9", "x")), book);
  assert.deepStrictEqual(
    lines.surfaces.map((one) => one.revision),
    [1],
  );

  const bad = [
    block('{"version":"1.0","createSurface":{"surfaceId":"s2"}}'),
    block(create("s1")),
    block("not json"),
    "```\n" + block(create("s3")) + "\n```",
  ];
  for (const text of bad) {
    const taken = takeBlocks(text, book);
    assert.equal(taken.text, text);
    assert.deepStrictEqual(taken.surfaces, []);
  }
  // 못 지난 블록은 책을 바꾸지 않아 다음 판은 3판이다.
  assert.equal(
    takeBlocks(block(update("s1", "three")), book).surfaces[0]?.revision,
    3,
  );
});

test("마지막 판이 아니거나 이미 답한 판의 action은 버려지고 마지막 판의 첫 action만 받는다", () => {
  const book = createSurfaceBook();
  takeBlocks(block(create("s1")), book);
  takeBlocks(block(update("s1", "two")), book);
  const send = (revision: number, surface = "s1") => ({
    content: [{ type: "text" as const, text: "Pick · a: 1" }],
    ui_action: {
      surface,
      revision,
      component: "btn",
      action: "pick",
      context: { a: 1 },
    },
  });
  assert.equal(takeAction(send(1), book, "t"), null);
  assert.equal(takeAction(send(2, "other"), book, "t"), null);
  const taken = takeAction(send(2), book, "2026-01-01T00:00:00.000Z");
  assert.deepStrictEqual(taken?.ui_action, {
    surface: "s1",
    revision: 2,
    component: "btn",
    action: "pick",
  });
  assert.equal(takeAction(send(2), book, "t"), null);

  // CLI 글은 한 줄 뒤에 tag이고, 지난 대화를 읽으면 한 줄과 표시로 돌아가 그 판을 답한 판으로 적는다.
  const again = createSurfaceBook();
  const read = readAction(taken?.cliText ?? "", again);
  assert.equal(read?.text, "Pick · a: 1");
  assert.deepStrictEqual(read?.ui_action, taken?.ui_action);
  assert.ok(again.answered.has("s1:2"));
});

test("post_surface는 이어진 판이나 1판(rewind 뒤 새 surface)만 받고 1판은 책의 옛 항목을 바꾼다", () => {
  const book = createSurfaceBook();
  const surface = (revision: number, text: string) => ({
    surface_id: "s1",
    revision,
    messages: [JSON.parse(create("s1", text))],
  });
  assert.equal(takePosted(surface(2, "a"), book), null);
  assert.equal(takePosted(surface(1, "a"), book)?.revision, 1);
  assert.equal(takePosted(surface(2, "b"), book)?.revision, 2);
  assert.equal(takePosted(surface(5, "c"), book), null);
  // 옛 판을 숨긴 rewind 뒤 core가 같은 id를 1판으로 올린다. 책이 새 판에서 이어진다.
  assert.equal(takePosted(surface(1, "d"), book)?.revision, 1);
  assert.equal(takePosted(surface(2, "e"), book)?.revision, 2);
});

test("앱 부품은 답 글에 남고 core가 넘긴 판만 책에 접힌다", () => {
  const book = createSurfaceBook();
  const message: A2uiMessage = {
    version: "1.0",
    createSurface: {
      surfaceId: "s1",
      catalogId: appCatalogId("app_orders"),
      components: [{ id: "root", component: "run", number: 42 }],
      dataModel: {},
    },
  };
  const text = block(JSON.stringify(message));
  assert.deepEqual(takeBlocks(text, book), { text, surfaces: [] });
  for (const revision of [1, 2]) {
    const posted: AcpSurface = {
      surface_id: "s1",
      revision,
      messages: [message],
    };
    assert.deepEqual(takePosted(posted, book), posted);
    assert.equal(book.latest.get("s1")?.revision, revision);
  }
  assert.deepEqual(
    takeBlocks(block(update("s1", "inline edit")), book).surfaces,
    [],
  );
});
