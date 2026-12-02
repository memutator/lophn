// `.docx`(OOXML ZIP)에서 `word/document.xml` 본문 텍스트를 뽑는다.
// 외부 의존성 없이 Node 내장 `node:zlib`만 쓰고, zip bomb을 막으려 푼 XML 크기에 상한을 둔다.
import { inflateRawSync } from "node:zlib";

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_EOCD_SCAN = 65_557;
const MAX_XML_BYTES = 20 * 1024 * 1024;
const DOCUMENT_XML = "word/document.xml";

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeXmlEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (match, body: string) => {
      if (body.startsWith("#x") || body.startsWith("#X")) {
        const code = Number.parseInt(body.slice(2), 16);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      if (body.startsWith("#")) {
        const code = Number.parseInt(body.slice(1), 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      return NAMED_ENTITIES[body] ?? match;
    },
  );
}

function findEocd(bytes: Uint8Array, view: DataView): number {
  const min = Math.max(0, bytes.length - MAX_EOCD_SCAN);
  for (let offset = bytes.length - 22; offset >= min; offset -= 1) {
    if (view.getUint32(offset, true) !== EOCD_SIG) continue;
    const commentLen = view.getUint16(offset + 20, true);
    if (offset + 22 + commentLen === bytes.length) return offset;
  }
  return -1;
}

function readZipEntry(bytes: Uint8Array, target: string): Uint8Array | null {
  if (bytes.length < 22) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(bytes, view);
  if (eocd < 0) return null;

  const entryCount = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (cdOffset + cdSize > eocd) return null;

  const utf8 = new TextDecoder("utf-8");
  let pos = cdOffset;
  for (let i = 0; i < entryCount && pos + 46 <= cdOffset + cdSize; i += 1) {
    if (view.getUint32(pos, true) !== CD_SIG) return null;
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const uncompressedSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const nameEnd = pos + 46 + nameLen;
    if (nameEnd > cdOffset + cdSize) return null;
    const name = utf8
      .decode(bytes.subarray(pos + 46, nameEnd))
      .replaceAll("\\", "/");
    pos = nameEnd + extraLen + commentLen;

    if (name !== target) continue;
    if (uncompressedSize > MAX_XML_BYTES) {
      throw new Error("docx xml exceeds limit");
    }
    if (localOffset + 30 > bytes.length) return null;
    if (view.getUint32(localOffset, true) !== LOCAL_SIG) return null;
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) return null;

    const payload = bytes.subarray(dataStart, dataEnd);
    if (method === 0) {
      if (payload.length > MAX_XML_BYTES) {
        throw new Error("docx xml exceeds limit");
      }
      return payload;
    }
    if (method === 8) {
      return inflateRawSync(payload, { maxOutputLength: MAX_XML_BYTES });
    }
    throw new Error(`unsupported zip compression method ${method}`);
  }
  return null;
}

export function extractDocxXmlText(xml: string): string {
  const lines: string[] = [];
  let paraParts: string[] = [];
  let rowCells: string[] = [];
  let cellLines: string[] = [];

  let inDeleted = 0;
  let inInstr = 0;
  let inText = false;
  let inTableRow = 0;
  let inTableCell = 0;

  const tagPattern = /<[^>]+>/g;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(xml)) !== null) {
    if (inText && inDeleted === 0 && inInstr === 0 && match.index > cursor) {
      paraParts.push(decodeXmlEntities(xml.slice(cursor, match.index)));
    }
    cursor = match.index + match[0].length;
    const raw = match[0];
    if (raw.startsWith("<?") || raw.startsWith("<!")) continue;

    const closing = raw.startsWith("</");
    const selfClosing = !closing && raw.endsWith("/>");
    const nameMatch = /^<\/?([^\s/>]+)/.exec(raw);
    if (nameMatch === null) continue;
    const tag = nameMatch[1];

    if (closing) {
      if (tag === "w:del") inDeleted = Math.max(0, inDeleted - 1);
      else if (tag === "w:instrText") inInstr = Math.max(0, inInstr - 1);
      else if (tag === "w:t") inText = false;
      else if (tag === "w:p") {
        const text = paraParts.join("");
        paraParts = [];
        if (inTableCell > 0) {
          if (text !== "") cellLines.push(text);
        } else {
          lines.push(text);
        }
      } else if (tag === "w:tc") {
        inTableCell = Math.max(0, inTableCell - 1);
        if (inTableCell === 0) {
          rowCells.push(cellLines.join(" "));
          cellLines = [];
        }
      } else if (tag === "w:tr") {
        inTableRow = Math.max(0, inTableRow - 1);
        if (inTableRow === 0) {
          lines.push(rowCells.join("\t"));
          rowCells = [];
        }
      }
      continue;
    }

    if (tag === "w:tab" && inDeleted === 0 && inInstr === 0) {
      paraParts.push("\t");
    } else if (
      (tag === "w:br" || tag === "w:cr") &&
      inDeleted === 0 &&
      inInstr === 0
    ) {
      paraParts.push("\n");
    } else if (selfClosing) {
      if (tag === "w:p" && inTableCell === 0) lines.push("");
    } else if (tag === "w:del") {
      inDeleted += 1;
    } else if (tag === "w:instrText") {
      inInstr += 1;
    } else if (tag === "w:t") {
      inText = true;
    } else if (tag === "w:p") {
      paraParts = [];
    } else if (tag === "w:tc") {
      if (inTableCell === 0) cellLines = [];
      inTableCell += 1;
    } else if (tag === "w:tr") {
      if (inTableRow === 0) rowCells = [];
      inTableRow += 1;
    }
  }

  return lines.join("\n");
}

export function extractDocxText(bytes: Uint8Array): string {
  const xmlBytes = readZipEntry(bytes, DOCUMENT_XML);
  if (xmlBytes === null) {
    throw new Error("missing word/document.xml");
  }
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(xmlBytes);
  return extractDocxXmlText(xml);
}
