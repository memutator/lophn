// The coding agents of the computer in the new session screen's agent sheet (tools/wireframes/drafts/phone/coding.tsx
// Pick), under the lophn agents. Only in a project. The rows are the harnesses with a GUI in the computer's own
// `coding_agents/list` (built-in ones and the plugins it has on). If the computer does not answer that route to this phone,
// the five built-in GUI harnesses stand instead, so the sheet is never empty. The computer's coding sessions list only
// says that it answers, and until it comes a row cannot be picked. Picking one opens
// nothing: the new session's first message does. Terminal, the last row, opens a shell in the project at once
// (tools/wireframes/drafts/phone/terminal.tsx).
import { t } from "@lophn/i18n";
import { Icon, Label, Row } from "@lophn/ui-native";
import { Check, SquareTerminal } from "lucide-react-native";
import { GUI_HARNESSES, type GuiHarness } from "../../../../protocol/acp/mod.ts";
import { codingAgentsList } from "../../../../protocol/coding-agent/coding-agents.ts";
import { HARNESS_ADAPTERS } from "../../../../protocol/coding-agent/harness-adapter.ts";
import { useCoreRead } from "../../../../shell/renderer/desktop/connection/core-read.ts";
import { useCodingSessions, useCurrentComputer } from "../../data/mod.ts";
import { Face } from "../../parts/mod.ts";
import { harnessAvatar, ReadFailed } from "./parts.tsx";

/** A coding agent that can be picked: its harness id and its name. */
export interface CodingAgentRow {
  readonly harness: GuiHarness;
  readonly label: string;
}

/** The computer's harnesses with a GUI (plugins included). The built-in five until the computer's list is read, and when it cannot be. */
export function useCodingAgents(): {
  readonly rows: readonly CodingAgentRow[];
  labelOf(harness: string): string;
} {
  const { loaded } = useCoreRead(codingAgentsList, {});
  const rows: readonly CodingAgentRow[] =
    loaded.state === "ready"
      ? loaded.value.harnesses
          .filter((one) => one.gui !== null)
          .map((one) => ({ harness: one.harness_id, label: one.label }))
      : GUI_HARNESSES.map((harness) => ({ harness, label: HARNESS_ADAPTERS[harness].label }));
  return {
    rows,
    labelOf: (harness) => rows.find((one) => one.harness === harness)?.label ?? harness,
  };
}

export function CodingAgentGroup({
  project,
  picked,
  onPick,
  onTerminal,
}: {
  project: string;
  /** The harness picked now, if any. */
  picked: GuiHarness | null;
  onPick: (harness: GuiHarness) => void;
  onTerminal: () => void;
}) {
  const { status, reload } = useCodingSessions(project);
  const computer = useCurrentComputer()?.name ?? "";
  const ready = status === "ready";
  const { rows } = useCodingAgents();
  return (
    <>
      <Label>{t("mobile.ops.agents.coding", { computer })}</Label>
      {rows.map(({ harness, label }) => {
        return (
          <Row
            key={harness}
            lead={<Face look={harnessAvatar(harness, label)} size={30} />}
            title={label}
            strong
            dim={!ready}
            end={picked === harness ? <Icon icon={Check} /> : undefined}
            onPress={ready ? () => onPick(harness) : undefined}
          />
        );
      })}
      <Row
        lead={<Icon icon={SquareTerminal} />}
        title={t("terminal.label.output")}
        strong
        dim={!ready}
        onPress={ready ? onTerminal : undefined}
      />
      {status === "failed" && <ReadFailed computer={computer} onRetry={reload} />}
    </>
  );
}
