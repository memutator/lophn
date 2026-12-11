import { createContext, type ReactNode, useContext } from "react";
import type { SlotRegistration } from "../../../../protocol/plugins/mod.ts";
import { Slot } from "../../plugins/slot.tsx";

const names = ["conversation.composer", "conversation.composer_input"] as const;
const BuiltinComposer = createContext<ReactNode>(null);

export function ComposerSlot({
  name,
  props,
  builtin,
}: {
  name: (typeof names)[number];
  props: Record<string, unknown>;
  builtin: ReactNode;
}) {
  return (
    <BuiltinComposer.Provider value={builtin}>
      <Slot name={name} props={props} fallback={builtin} />
    </BuiltinComposer.Provider>
  );
}

function BuiltinComposerView() {
  return useContext(BuiltinComposer);
}

export const COMPOSER_BUILTIN_REGISTRATIONS = names.map(
  (slot): SlotRegistration => ({
    slot,
    contribution: `builtin:${slot}`,
    owner: { kind: "builtin" },
    priority: 0,
    render: BuiltinComposerView,
  }),
);
