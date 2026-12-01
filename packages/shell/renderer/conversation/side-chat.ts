import { t } from "@lophn/i18n";
import type { AcpCommand, SideChatKind } from "../../../protocol/acp/mod.ts";
import type { SlashEntryView } from "./slash-menu/types.ts";

export interface SideChatHost {
  canSplit(): boolean;
  open(kind: SideChatKind, prompt: string): Promise<boolean>;
}

export function sideChatCommands(): AcpCommand[] {
  const kinds: SideChatKind[] = ["side", "btw"];
  return kinds.map((name) => ({
    name,
    aliases: [],
    source: "app",
    opens: null,
    description: t(
      name === "side"
        ? "conversation.command.side"
        : "conversation.command.btw",
    ),
    argument_hint: t("conversation.command.side-argument"),
  }));
}

export function sideChatKind(entry: SlashEntryView): SideChatKind | null {
  return entry.source === "app" &&
    (entry.name === "side" || entry.name === "btw")
    ? entry.name
    : null;
}
