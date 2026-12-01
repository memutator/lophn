// 연락처 file의 bytes. 같은 card 목록이면 같은 bytes가 나온다(정렬 고정, 시각 없음): lophn 먼저, 그다음 handle 순.
import {
  type AgentCard,
  isHarnessRuntime,
} from "../../protocol/lophn-agent/mod.ts";
import { CONTACTS_MARK } from "../../protocol/projects/lophn-files.ts";
import { LOPHN_AGENT_HANDLE } from "../../protocol/lophn-agent/agent-values.ts";

function kindOf(card: AgentCard): string {
  if (card.runtime === "lophn") return "lophn agent";
  if (isHarnessRuntime(card.runtime)) return `coding agent (${card.runtime})`;
  return "custom agent";
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function byHandle(a: AgentCard, b: AgentCard): number {
  const first =
    Number(b.handle === LOPHN_AGENT_HANDLE) -
    Number(a.handle === LOPHN_AGENT_HANDLE);
  if (first !== 0) return first;
  return a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0;
}

export function contactsText(cards: readonly AgentCard[]): string {
  const lines = [
    CONTACTS_MARK,
    "# lophn contacts",
    "",
    "The lophn agents and coding agents you can call from here. Live sessions: `lophn session list`. Agents on the person's other computers: `lophn agent list --on <computer>`.",
    "",
  ];
  for (const card of cards.toSorted(byHandle)) {
    lines.push(`## ${card.handle}`, "");
    lines.push(`- name: ${oneLine(card.name)}`);
    if (card.description !== undefined && oneLine(card.description) !== "") {
      lines.push(`- about: ${oneLine(card.description)}`);
    }
    lines.push(`- kind: ${kindOf(card)}`);
    if (card.workspace !== null) lines.push("- scope: this workspace only");
    lines.push(`- call: \`lophn spawn ${card.handle} --body "..."\``, "");
  }
  return lines.join("\n");
}
