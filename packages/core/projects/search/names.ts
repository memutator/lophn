import { realpath } from "node:fs/promises";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import type { Clock } from "../../../base/mod.ts";
import {
  MENTION_SEARCH_LIMIT_MAX,
  type MentionCandidate,
} from "../../../protocol/acp/mod.ts";
import { normalizeQuery } from "./model.ts";
import { entries } from "./work.ts";

// 화면 기한(5초)보다 짧게 끊어 큰 저장소에서도 타자를 막지 않는다.
export const SEARCH_DEADLINE_MS = 1_500;
export const SEARCH_MAX_ENTRIES = 20_000;

const ID_MAX = 4096;
const NAME_MAX = 1024;
const URI_MAX = 4096;
const DETAIL_MAX = 200;

export type SearchNamesInput = {
  folders: readonly string[];
  query: string;
  limit: number;
  signal?: AbortSignal | undefined;
};

export type SearchNamesDeps = {
  clock: Clock;
};

type Hit = {
  rank: number;
  depth: number;
  id: string;
  uri: string;
  name: string;
  kind: "file" | "folder";
  parent: string;
  folderLabel: string;
};

function compareStr(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function depthOf(rel: string): number {
  let depth = 0;
  for (let i = 0; i < rel.length; i++) {
    if (rel.charCodeAt(i) === 47) depth++;
  }
  return depth;
}

function rankOf(
  base: string,
  name: string,
  dir: boolean,
  needle: string,
): number {
  const normBase = normalizeQuery(base);
  if (normBase === needle || (dir && `${normBase}/` === needle)) return 0;
  if (normBase.startsWith(needle)) return 1;
  if (normBase.includes(needle)) return 2;
  if (normalizeQuery(name).includes(needle)) return 3;
  return -1;
}

function clipDetail(value: string): string {
  return value.length <= DETAIL_MAX
    ? value
    : `…${value.slice(-(DETAIL_MAX - 1))}`;
}

// 색인·캐시 없이 폴더 아래의 file과 폴더를 이름으로 찾는다. 걷기 규칙(.gitignore, .git, symlink)은 work.ts 하나다.
export async function searchNames(
  input: SearchNamesInput,
  deps: SearchNamesDeps,
): Promise<{ candidates: MentionCandidate[] }> {
  const limit = Math.min(Math.max(0, input.limit), MENTION_SEARCH_LIMIT_MAX);
  if (limit === 0 || input.folders.length === 0 || input.signal?.aborted) {
    return { candidates: [] };
  }
  const needle = normalizeQuery(input.query);
  const deadline = deps.clock.nowMs() + SEARCH_DEADLINE_MS;
  const seenRoots = new Set<string>();
  const hits: Hit[] = [];
  let visited = 0;

  outer: for (const folder of input.folders) {
    if (
      input.signal?.aborted ||
      visited >= SEARCH_MAX_ENTRIES ||
      deps.clock.nowMs() >= deadline
    ) {
      break;
    }
    let realRoot: string;
    try {
      realRoot = await realpath(folder);
    } catch {
      continue;
    }
    if (seenRoots.has(realRoot)) continue;
    seenRoots.add(realRoot);
    const folderLabel = basename(folder) || folder;

    for await (const entry of entries(
      { root: realRoot, signal: input.signal },
      folder,
      "",
      [],
    )) {
      visited++;
      const slash = entry.rel.lastIndexOf("/");
      const base = slash < 0 ? entry.rel : entry.rel.slice(slash + 1);
      const parent = slash < 0 ? "" : entry.rel.slice(0, slash);
      const name = entry.dir ? `${entry.rel}/` : entry.rel;
      const rank = needle === "" ? 0 : rankOf(base, name, entry.dir, needle);
      if (rank >= 0) {
        const id = entry.abs;
        const uri = pathToFileURL(id).href;
        if (
          id.length <= ID_MAX &&
          name.length <= NAME_MAX &&
          uri.length <= URI_MAX
        ) {
          hits.push({
            rank,
            depth: depthOf(entry.rel),
            id,
            uri,
            name,
            kind: entry.dir ? "folder" : "file",
            parent,
            folderLabel,
          });
        }
      }
      if (
        input.signal?.aborted ||
        visited >= SEARCH_MAX_ENTRIES ||
        deps.clock.nowMs() >= deadline
      ) {
        break outer;
      }
    }
  }

  if (needle === "") {
    hits.sort(
      (left, right) =>
        left.depth - right.depth ||
        compareStr(left.name, right.name) ||
        compareStr(left.id, right.id),
    );
  } else {
    hits.sort(
      (left, right) =>
        left.rank - right.rank ||
        left.name.length - right.name.length ||
        compareStr(left.name, right.name) ||
        compareStr(left.id, right.id),
    );
  }

  const top = hits.slice(0, limit);
  const nameCounts = new Map<string, number>();
  if (input.folders.length > 1) {
    for (const hit of top) {
      nameCounts.set(hit.name, (nameCounts.get(hit.name) ?? 0) + 1);
    }
  }

  const candidates: MentionCandidate[] = top.map((hit) => {
    const duplicate = (nameCounts.get(hit.name) ?? 0) > 1;
    const rawDetail = duplicate
      ? hit.parent === ""
        ? hit.folderLabel
        : `${hit.folderLabel}/${hit.parent}`
      : hit.parent;
    return {
      id: hit.id,
      name: hit.name,
      kind: hit.kind,
      uri: hit.uri,
      ...(rawDetail === "" ? {} : { detail: clipDetail(rawDetail) }),
    };
  });

  return { candidates };
}
