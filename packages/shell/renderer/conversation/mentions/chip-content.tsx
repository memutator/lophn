import type { MentionChipItem } from "../../../../protocol/plugins/slots.ts";
import { Slot } from "../../plugins/slot.tsx";

export function MentionChipContent({
  mention: { source, id, name, uri, truncated },
  surface,
}: {
  mention: MentionChipItem;
  surface: "composer" | "transcript";
}) {
  return (
    <Slot
      name="conversation.mention_chip"
      slotKey={source}
      props={{ item: { source, id, name, uri, truncated }, surface }}
    />
  );
}
