// 대화의 옛 주소를 그 대화의 기록(`ses_`)으로 옮기는 data step이다. 옛 주소는 둘이다.
// - 가짜 `ses_<탭 ULID>`: 탭의 GUI 화면이 대화 id처럼 쓰던 값(layout 탭의 `owner`와 `fields.session`).
// - `<harness>:<harness session id>`: thread bookmark의 harness 대화 key.
// 못 찾는 것은 지우지 않고 남긴다(그 탭이나 대화를 core가 아직 모르는 때, 다음 기동이 다시 한다). 옮길 것이 없으면 아무것도 쓰지 않는다.
import { readdir } from "node:fs/promises";
import { join } from "node:path";

import {
  defaultStoreDeps,
  type StoreDeps,
  writeFileAtomic,
} from "./atomic-file.ts";

export type AddressLookup = {
  /** 가짜 `ses_<탭 ULID>`가 가리키던 탭이 지금 쥔 기록. 모르면 null이다. */
  ofTab(fake: string): string | null;
  /** `<harness>:<harness session id>`의 기록. 모르면 null이다. */
  ofHarness(key: string): string | null;
};

type Deps = StoreDeps & {
  readdir(path: string): Promise<string[]>;
};

const defaultDeps: Deps = { ...defaultStoreDeps, readdir };

const RECORD = /^ses_[0-7][0-9a-hjkmnp-tv-z]{25}$/;

// 탭의 layout에서 가짜 id를 쓰는 자리는 `owner`와 `fields.session`이다. 어느 desk 아래에 있든 같은 규칙이라 통째로 걷는다.
function walk(node: unknown, lookup: AddressLookup): number {
  if (Array.isArray(node)) {
    return node.reduce((sum: number, one) => sum + walk(one, lookup), 0);
  }
  if (typeof node !== "object" || node === null) return 0;
  const object = node as Record<string, unknown>;
  let moved = 0;
  const owner = object["owner"];
  if (typeof owner === "string" && RECORD.test(owner)) {
    const found = lookup.ofTab(owner);
    if (found !== null && found !== owner) {
      object["owner"] = found;
      moved += 1;
    }
  }
  const fields = object["fields"];
  if (typeof fields === "object" && fields !== null) {
    const record = fields as Record<string, unknown>;
    const session = record["session"];
    if (typeof session === "string" && RECORD.test(session)) {
      const found = lookup.ofTab(session);
      if (found !== null && found !== session) {
        record["session"] = found;
        moved += 1;
      }
    }
  }
  for (const value of Object.values(object)) moved += walk(value, lookup);
  return moved;
}

async function readJson(file: string, deps: Deps): Promise<unknown | null> {
  try {
    return JSON.parse(new TextDecoder().decode(await deps.readFile(file)));
  } catch {
    // 없거나 깨진 파일은 이 단계가 건드리지 않는다.
    return null;
  }
}

/** 옮긴 주소의 수. 옮긴 것이 없으면 파일을 쓰지 않는다. */
export async function moveSessionAddresses(input: {
  dataRoot: string;
  lookup: AddressLookup;
  fs?: Partial<Deps>;
}): Promise<number> {
  const deps: Deps = { ...defaultDeps, ...input.fs };
  const shell = join(input.dataRoot, "shell");
  let total = 0;

  const marks = join(shell, "thread-bookmarks.json");
  const bookmarks = await readJson(marks, deps);
  if (
    typeof bookmarks === "object" &&
    bookmarks !== null &&
    !Array.isArray(bookmarks)
  ) {
    const file = bookmarks as Record<string, { message: string; at: string }[]>;
    let moved = 0;
    for (const key of Object.keys(file)) {
      if (RECORD.test(key) || !key.includes(":")) continue;
      const record = input.lookup.ofHarness(key);
      if (record === null) continue;
      const have = new Set((file[record] ?? []).map((one) => one.message));
      file[record] = [
        ...(file[record] ?? []),
        ...file[key]!.filter((one) => !have.has(one.message)),
      ];
      delete file[key];
      moved += 1;
    }
    if (moved > 0) {
      await writeFileAtomic(marks, JSON.stringify(file), deps);
      total += moved;
    }
  }

  const folder = join(shell, "workspaces");
  const names = await deps.readdir(folder).catch((): string[] => []);
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const file = join(folder, name);
    const layout = await readJson(file, deps);
    if (layout === null) continue;
    const moved = walk(layout, input.lookup);
    if (moved === 0) continue;
    await writeFileAtomic(file, JSON.stringify(layout), deps);
    total += moved;
  }
  return total;
}
