import {
  readdir,
  readFile,
  rename,
  rmdir,
  stat,
  unlink,
} from "node:fs/promises";
import {
  err,
  errorCode,
  type IdSource,
  ok,
  type Result,
} from "../../../base/mod.ts";
import type { LedgerConnection } from "../../storage/ledger/mod.ts";
import { insertEntry, nextSeq, type ScopeColumns } from "./store.ts";

// 옛 memory file(`home/memory.md`, `projects/<prj>/memory.md`, `apps/<app>/memory.md`, `agent-memory/<agt>.md`)을 항목으로 옮긴다.
// 경로는 옛 모양의 자리라 바뀌지 않으므로 글자로 둔다.
type Source = { path: string; columns: ScopeColumns };

type Log = (event: string, fields: Record<string, unknown>) => void;

// 시작을 막지 않는다: 읽지 못하는 폴더는 없는 것으로 보고 알린다.
async function namesIn(folder: string, log: Log): Promise<string[]> {
  try {
    return await readdir(folder);
  } catch (thrown) {
    if (errorCode(thrown) !== "ENOENT") {
      log("memory_folder_unreadable", { folder, error: String(thrown) });
    }
    return [];
  }
}

async function sourcesOf(root: string, log: Log): Promise<Source[]> {
  const sources: Source[] = [
    {
      path: `${root}/home/memory.md`,
      columns: { scope: "global", owner: null },
    },
  ];
  for (const [area, prefix] of [
    ["projects", "prj_"],
    ["apps", "app_"],
  ] as const) {
    for (const name of await namesIn(`${root}/${area}`, log)) {
      if (!name.startsWith(prefix)) continue;
      sources.push({
        path: `${root}/${area}/${name}/memory.md`,
        columns: { scope: "workspace", owner: name },
      });
    }
  }
  for (const name of await namesIn(`${root}/agent-memory`, log)) {
    if (!name.endsWith(".md")) continue;
    // 내장 coding agent처럼 agt_가 아닌 id의 memory는 항목으로 둘 자리(agent 범위는 agt_ id)가 없고 읽어 싣는 길도 없다.
    // 글을 잃지 않게 file 그대로 둔다.
    if (!name.startsWith("agt_")) {
      log("memory_file_left", { path: `${root}/agent-memory/${name}` });
      continue;
    }
    sources.push({
      path: `${root}/agent-memory/${name}`,
      columns: { scope: "agent", owner: name.slice(0, -".md".length) },
    });
  }
  return sources;
}

const LIST_LINE = /^(\s*)(?:[-*+]|\d+[.)])\s/;

// 빈 줄로 문단을 가르고, 문단 안의 맨 바깥 들여쓰기 목록 줄마다 그 뒤 이어진 줄(더 깊은 들여쓰기 포함)까지를 한 항목으로 한다.
// 목록 앞 줄들은 한 항목이고 목록이 없는 문단은 문단 하나가 한 항목이다. 줄의 글자는 바꾸지 않고 비지 않은 줄은 꼭 한 항목에 든다.
export function splitNotes(text: string): string[] {
  const paragraphs: string[][] = [[]];
  for (const line of text.split("\n")) {
    if (line.trim() === "") paragraphs.push([]);
    else paragraphs[paragraphs.length - 1]!.push(line);
  }
  const notes: string[] = [];
  for (const lines of paragraphs) {
    if (lines.length === 0) continue;
    // 큰 file의 문단이 spread 인자 한도를 넘지 않게 loop로 센다.
    let outer = Number.POSITIVE_INFINITY;
    for (const line of lines) {
      const match = LIST_LINE.exec(line);
      if (match !== null && match[1]!.length < outer) outer = match[1]!.length;
    }
    let current: string[] = [];
    for (const line of lines) {
      const match = LIST_LINE.exec(line);
      if (match !== null && match[1]!.length === outer && current.length > 0) {
        notes.push(current.join("\n"));
        current = [];
      }
      current.push(line);
    }
    notes.push(current.join("\n"));
  }
  return notes;
}

// 읽지 못하거나 UTF-8이 아니거나 넣지 못한 file은 `<name>.unmigrated`로 이름을 바꿔 두고(바꾸지 못하면 그대로 둔다) 알린 뒤 다음 file로
// 간다: 사람의 글을 한 바이트도 잃지 않고 시작도 막지 않는다. 범위 하나를 tx 하나로 넣고 commit한 뒤 file을 지운다. 이미 항목이 있는
// 범위는 넣지 않고 file만 지운다(넣은 뒤 file을 지우기 전에 멈췄다가 다시 돈 경우: data step은 runtime이 열리기 전에 돌아 그사이 다른
// 쓰기가 없다). 8 KiB를 넘는 file도 다 옮긴다: 한도는 그 뒤 쓰기에만 걸린다.
export async function importMemoryFiles(
  root: string,
  db: Pick<LedgerConnection, "sql" | "exec">,
  ids: IdSource,
  log: Log = () => undefined,
): Promise<Result<void>> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const keep = async (path: string, thrown: unknown) => {
    const kept = await rename(path, `${path}.unmigrated`).then(
      () => `${path}.unmigrated`,
      () => path,
    );
    log("memory_file_kept", { path, kept, error: String(thrown) });
  };
  try {
    for (const source of await sourcesOf(root, log)) {
      let text: string;
      let written_at: string;
      try {
        text = decoder.decode(await readFile(source.path));
        written_at = (await stat(source.path)).mtime.toISOString();
      } catch (thrown) {
        if (errorCode(thrown) === "ENOENT") continue;
        await keep(source.path, thrown);
        continue;
      }
      const { sql } = db;
      const { scope, owner } = source.columns;
      try {
        const had = sql.get(
          "select 1 as found from memory_entries where scope = ? and owner is ? limit 1",
          [scope, owner],
        );
        if (had === undefined) {
          db.exec("begin immediate");
          try {
            for (const note of splitNotes(text)) {
              insertEntry(sql, {
                id: ids.newId("mem"),
                ...source.columns,
                text: note,
                written_at,
                session: null,
                version: 1,
                seq: nextSeq(sql),
              });
            }
            db.exec("commit");
          } catch (thrown) {
            db.exec("rollback");
            throw thrown;
          }
        }
        await unlink(source.path);
      } catch (thrown) {
        await keep(source.path, thrown);
      }
    }
    // 비게 된 폴더만 지운다.
    await rmdir(`${root}/agent-memory`).catch(() => undefined);
    return ok(undefined);
  } catch (thrown) {
    return err({
      code: "unavailable",
      message: `memory files could not be moved into entries: ${thrown instanceof Error ? thrown.message : String(thrown)}`,
    });
  }
}
