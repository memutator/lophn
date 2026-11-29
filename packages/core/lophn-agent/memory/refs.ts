import type { MemoryEntry } from "../../../protocol/lophn-agent/memory.ts";

// 글 안의 app·project·agent id다. 쓰기와 옮기기와 싣는 글이 같은 규칙을 쓴다. sqlite·fs를 import하지 않는다
// (agent runtime child가 싣는 글을 만들 때도 쓴다).
export const ID_PATTERN = /\b(?:app|prj|agt)_[0-9a-z]{26}\b/g;

const KIND_OF_PREFIX = { app: "app", prj: "project", agt: "agent" } as const;

export type MemoryRef = MemoryEntry["refs"][number];

// 겹치지 않게, 글에 나온 순서로 뽑는다.
export function refsOf(text: string): MemoryRef[] {
  const seen = new Set<string>();
  const refs: MemoryRef[] = [];
  for (const id of text.match(ID_PATTERN) ?? []) {
    if (seen.has(id)) continue;
    seen.add(id);
    refs.push({
      kind: KIND_OF_PREFIX[id.slice(0, 3) as keyof typeof KIND_OF_PREFIX],
      id,
    });
  }
  return refs;
}

export const sizeOf = (text: string): number =>
  new TextEncoder().encode(text).length;
