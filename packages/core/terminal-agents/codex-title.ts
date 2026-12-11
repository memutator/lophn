import { DatabaseSync } from "node:sqlite";
import { promptTitleLine } from "../../protocol/coding-agent/prompt-title.ts";
import { cleanAgentTitle } from "./agent-state.ts";

export function codexTitlesFromIndex(
  index: string,
  ids: ReadonlySet<string>,
): ReadonlyMap<string, string> {
  const lines = index.split("\n");
  const names = new Map<string, string>();
  const seen = new Set<string>();
  // Codex appends renames. Ignore an incomplete last line if it is writing one now.
  for (let i = lines.length - 2; i >= 0 && seen.size < ids.size; i -= 1) {
    try {
      const row: { id?: unknown; thread_name?: unknown } | null = JSON.parse(
        lines[i]!,
      );
      if (
        typeof row?.id !== "string" ||
        typeof row.thread_name !== "string" ||
        !ids.has(row.id) ||
        seen.has(row.id)
      ) {
        continue;
      }
      seen.add(row.id);
      const name = cleanAgentTitle(row.thread_name, "codex");
      if (name !== null) names.set(row.id, name);
    } catch {
      // Codex skips malformed index entries too.
    }
  }
  return names;
}

export type CodexTitle = {
  readonly name: string | null;
  readonly prompt: string | null;
};

export function codexTitlesFromState(
  path: string,
  ids: ReadonlySet<string>,
  redact: (value: string) => string | null,
): ReadonlyMap<string, CodexTitle> {
  const titles = new Map<string, CodexTitle>();
  if (ids.size === 0) return titles;
  try {
    using db = new DatabaseSync(path, { readOnly: true });
    const columns = new Set(
      db
        .prepare("pragma table_info(threads)")
        .all()
        .map((column) => column.name),
    );
    const name = columns.has("name") ? "name" : "null as name";
    const preview = columns.has("preview")
      ? "coalesce(nullif(preview, ''), title)"
      : "title";
    const thread = db.prepare(
      `select ${name}, ${preview} as prompt from threads where id = ?`,
    );
    for (const id of ids) {
      const row = thread.get(id);
      if (row === undefined) continue;
      const name = typeof row.name === "string" ? redact(row.name) : null;
      const prompt = typeof row.prompt === "string" ? redact(row.prompt) : null;
      titles.set(id, {
        name: cleanAgentTitle(name, "codex"),
        prompt: cleanAgentTitle(
          prompt === null ? null : promptTitleLine(prompt)?.slice(0, 160),
          "codex",
        ),
      });
    }
  } catch {
    // The user's Codex state database may be unavailable or use a different schema.
  }
  return titles;
}

export type ReadCodexTitles = (
  account: string | null,
  ids: ReadonlySet<string>,
) => Promise<ReadonlyMap<string, CodexTitle>>;
