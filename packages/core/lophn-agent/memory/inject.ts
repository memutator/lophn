import type { MemoryEntry } from "../../../protocol/lophn-agent/memory.ts";
import { ID_PATTERN } from "./refs.ts";

// 글 안의 id 하나의 지금 모습이다. line은 "app Mahas, slug mahas"나 "deleted app"이고, null은 읽지 못한 id다.
export type MemoryNames = ReadonlyMap<
  string,
  { line: string; archived: boolean } | null
>;

// 범위 하나의 항목을 prompt에 싣는 글로 만든다. 항목마다 `[<항목 id>] <글>`이고 글 안의 id 바로 뒤에 지금 이름을 붙인다:
// 이름과 slug는 바뀌거나 지운 뒤 다시 쓰이므로 싣는 때 푼다. 읽지 못한 id는 아무것도 붙이지 않는다(지운 것으로 잘못 알리면 agent가
// 맞는 항목을 지운다). ref가 하나뿐이고 그 대상이 보관된 항목은 싣지 않는다(되살리면 다시 보인다).
// sqlite·fs를 import하지 않는다: agent runtime child가 만든다.
export function memoryText(
  entries: readonly MemoryEntry[],
  names: MemoryNames,
): string {
  const lines: string[] = [];
  for (const entry of entries) {
    if (entry.refs.length === 1 && names.get(entry.refs[0]!.id)?.archived) {
      continue;
    }
    const text = entry.text.replace(ID_PATTERN, (id) => {
      const name = names.get(id);
      if (name === undefined || name === null) return id;
      return `${id} (now: ${name.line}${name.archived ? ", archived" : ""})`;
    });
    lines.push(`[${entry.id}] ${text}`);
  }
  return lines.join("\n\n");
}
