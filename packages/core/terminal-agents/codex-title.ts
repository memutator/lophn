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

export type ReadCodexTitles = (
  account: string | null,
  ids: ReadonlySet<string>,
) => Promise<ReadonlyMap<string, string>>;
