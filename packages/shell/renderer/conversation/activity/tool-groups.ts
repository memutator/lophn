// tool call을 줄로 묶는다. 순수 함수이고 문구는 그리는 쪽이 정한다.
import type { ToolCallView } from "./model.ts";

const SHELL_SEND = /\blophn(?:\.exe|\.cmd)?\s+send\b/i;
const SHELL_SEND_SUB =
  /\blophn(?:\.exe|\.cmd)?\s+send\s+(?:list|status|clear|place)\b/i;

export function isTransferSendCall(call: ToolCallView): boolean {
  if (call.tool === "send") return true;
  if (call.category === "command") {
    return SHELL_SEND.test(call.title) && !SHELL_SEND_SUB.test(call.title);
  }
  return false;
}

/** 묶는 열쇠: 탐색(read·list·search)은 하나이고 other는 tool 이름까지 같아야 한다. `lophn send`는 개별 카드로 그린다. */
function groupKeyOf(call: ToolCallView): string {
  if (isTransferSendCall(call)) return `transfer:${call.id}`;
  switch (call.category) {
    case "read":
    case "list":
    case "search":
      return "explore";
    case "other":
      return `other:${call.tool}`;
    default:
      return call.category;
  }
}

/** 차례를 지키고 열쇠가 같은 이웃 call을 한 묶음으로 둔다. */
export function groupToolCalls(
  calls: readonly ToolCallView[],
): ToolCallView[][] {
  const groups: ToolCallView[][] = [];
  let key: string | null = null;
  for (const call of calls) {
    const next = groupKeyOf(call);
    if (next === key) groups.at(-1)!.push(call);
    else groups.push([call]);
    key = next;
  }
  return groups;
}
