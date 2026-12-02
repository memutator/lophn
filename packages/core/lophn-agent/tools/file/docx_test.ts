import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import type { ToolContext } from "../tool-context.ts";
import { readFile } from "./read.ts";

// 최소 ZIP(store 또는 deflate)을 만들어 .docx fixture로 쓴다.
function makeZip(
  entries: readonly { name: string; content: string; deflate?: boolean }[],
): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, "utf8");
    const raw = Buffer.from(entry.content, "utf8");
    const method = entry.deflate ? 8 : 0;
    const payload = entry.deflate ? deflateRawSync(raw) : raw;

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    nameBytes.copy(local, 30);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);

    locals.push(local, payload);
    centrals.push(central);
    offset += local.length + payload.length;
  }

  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

function makeCtx(root: string): ToolContext {
  return {
    scope: {
      read: [root],
      write: [root],
    },
  } as unknown as ToolContext;
}

test("file.read가 .docx의 문단·표·entity를 줄 단위로 읽고 offset/limit pagination을 지원한다", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lophn-docx-"));
  try {
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      "<w:document><w:body>" +
      "<w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r><w:del><w:r><w:delText>removed</w:delText></w:r></w:del></w:p>" +
      '<w:p><w:r><w:t xml:space="preserve">한글 줄</w:t><w:tab/><w:t>둘째 칸</w:t></w:r></w:p>' +
      "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B1</w:t></w:r></w:p></w:tc></w:tr></w:tbl>" +
      "</w:body></w:document>";
    writeFileSync(
      join(dir, "spec.docx"),
      makeZip([
        { name: "[Content_Types].xml", content: "<Types/>", deflate: true },
        { name: "word/document.xml", content: xml, deflate: true },
      ]),
    );

    const full = await readFile({ path: "spec.docx" }, makeCtx(dir));
    assert.equal(full.ok, true);
    if (!full.ok) return;
    const content = full.value.content as {
      text: string;
      start_line: number;
      end_line: number;
      total_lines: number;
    };
    assert.equal(content.text, "Hello & welcome\n한글 줄\t둘째 칸\nA1\tB1");
    assert.equal(content.total_lines, 3);
    assert.equal(full.value.complete, true);

    const paged = await readFile(
      { path: "spec.docx", offset: 2, limit: 1 },
      makeCtx(dir),
    );
    assert.equal(paged.ok, true);
    if (!paged.ok) return;
    assert.equal(
      (paged.value.content as { text: string }).text,
      "한글 줄\t둘째 칸",
    );
    assert.equal(paged.value.complete, false);
    assert.equal(paged.value.continuation?.read_next, "offset=3");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("file.read가 깨졌거나 word/document.xml이 없는 .docx를 invalid_input으로 거절한다", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lophn-docx-bad-"));
  try {
    writeFileSync(join(dir, "broken.docx"), Buffer.from("not a zip"));
    writeFileSync(
      join(dir, "empty.docx"),
      makeZip([{ name: "other.txt", content: "hi" }]),
    );

    const broken = await readFile({ path: "broken.docx" }, makeCtx(dir));
    assert.equal(broken.ok, false);
    if (!broken.ok) {
      assert.equal(broken.error.code, "invalid_input");
      assert.equal(broken.error.message, "cannot read this docx");
    }

    const empty = await readFile({ path: "empty.docx" }, makeCtx(dir));
    assert.equal(empty.ok, false);
    if (!empty.ok) {
      assert.equal(empty.error.code, "invalid_input");
      assert.equal(empty.error.message, "cannot read this docx");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
