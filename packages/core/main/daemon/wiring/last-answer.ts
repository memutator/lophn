// session의 마지막 agent 메시지 글의 앞 160자다. `lophn session list`가 팀원마다 보인다(coordinator가 자식의 진행을 이것으로 본다).
import { readFileSync } from "node:fs";
import { createProductRedactor } from "../../../../base/redaction/mod.ts";
import { MESSAGE_CONTENT_MAX_BYTES } from "../../../../protocol/lophn-agent/mod.ts";
import type { ReadSnapshot, Sql } from "../../../../protocol/server/mod.ts";
import { dataRootOf } from "../../../lophn-agent/agents/mod.ts";
import {
  MESSAGE_BODY_FIELD,
  MESSAGE_BODY_OWNER_KIND,
} from "../../../../protocol/lophn-agent/mod.ts";
import { bodyContentOf } from "../../../lophn-agent/session/mod.ts";
import { objectPathFor } from "../../../storage/blobs/mod.ts";
import {
  KNOWN_SECRETS,
  type KnownSecretMatch,
} from "../../../storage/ledger/mod.ts";

type Query = Pick<Sql, "get" | "all">;

const CANDIDATES = 5;
const MAX_CHARS = 160;
const SOURCE = {
  concern: "router",
  revision: "1",
  scope: "session-preview",
};

const hasTable = (sql: Query, name: string): boolean =>
  sql.get(
    "SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?",
    [name],
  ) !== undefined;

function knownSecretsOf(
  view: Partial<Pick<ReadSnapshot, "port">>,
): KnownSecretMatch | undefined {
  if (typeof view.port !== "function") return undefined;
  try {
    return view.port(KNOWN_SECRETS);
  } catch {
    return undefined;
  }
}

// 공백과 줄바꿈을 한 칸으로 접고 자른다(UTF-16 서로게이트 쌍 중간에서 자르지 않는다).
function truncate(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= MAX_CHARS) return flat;
  let end = MAX_CHARS - 1;
  const code = flat.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return `${flat.slice(0, end)}…`;
}

// 읽을 수 없으면 null이다.
export function lastAnswerOf(
  view: { sql: Query } & Partial<Pick<ReadSnapshot, "port">>,
  session: string,
): string | null {
  if (!hasTable(view.sql, "messages") || !hasTable(view.sql, "blob_refs")) {
    return null;
  }
  const root = dataRootOf(view.sql, undefined);
  if (!root.ok) return null;
  const redact = createProductRedactor(knownSecretsOf(view));
  const rows = view.sql.all(
    `SELECT m.body AS hash, r.size_bytes AS size_bytes
     FROM messages m
     JOIN blob_refs r
       ON r.owner_kind = ? AND r.owner_key = m.id AND r.field = ?
     WHERE m.session = ? AND m.from_kind = 'agent' AND m.from_ref = ?
     ORDER BY m.created_seq DESC LIMIT ?`,
    [MESSAGE_BODY_OWNER_KIND, MESSAGE_BODY_FIELD, session, session, CANDIDATES],
  );
  for (const row of rows) {
    const hash = row["hash"];
    const size = Number(row["size_bytes"]);
    if (typeof hash !== "string" || !(size >= 1)) continue;
    if (size > MESSAGE_CONTENT_MAX_BYTES) continue;
    let bytes: Uint8Array;
    try {
      bytes = readFileSync(objectPathFor(root.value, hash));
    } catch {
      continue;
    }
    const content = bodyContentOf(bytes);
    if (!content.ok) continue;
    const raw = content.value.parts
      .flatMap((part) => (part.kind === "text" ? [part.text] : []))
      .join("\n");
    if (raw.trim() === "") continue;
    // 자르기 전에 redaction해야 잘린 secret 앞부분이 새지 않는다.
    const safe = redact(SOURCE, "text/plain", raw);
    if (safe === null) return null;
    const preview = truncate(safe);
    if (preview !== "") return preview;
  }
  return null;
}
