import { Tooltip } from "@lophn/ui/overlay";
import { IconButton } from "@lophn/ui/primitives";
import type { ReactNode } from "react";
import { useKeyLabel } from "../../commands/react.tsx";
import { browserIcons, shellIcons, workspaceIcons } from "../../icons/mod.ts";
import { type HoverItem, Keyed } from "../agent-sections.tsx";
import { HoverList } from "../hover-list.tsx";
import styles from "./tray.module.css";

interface LauncherAction {
  readonly label: string;
  readonly run?: () => void;
  readonly items?: readonly HoverItem[];
  readonly extra?: ReactNode;
  readonly leading?: ReactNode;
}

const buttons = {
  terminal: { icon: workspaceIcons.terminal, binding: "new.terminal" },
  browser: { icon: browserIcons.globe, binding: "new.browser" },
  app: { icon: workspaceIcons.appPanel, binding: null },
  search: { icon: shellIcons.search, binding: "search.open" },
} as const;

export type TrayLaunchers = Partial<
  Record<keyof typeof buttons, LauncherAction>
>;

export function TrayLauncherButton({
  kind,
  action,
}: {
  kind: keyof TrayLaunchers;
  action: LauncherAction;
}) {
  const keyLabel = useKeyLabel();
  const { icon, binding } = buttons[kind];
  const keys = binding === null ? null : keyLabel(binding);
  if (action.leading !== undefined) {
    return (
      <Tooltip content={action.label}>
        <button
          type="button"
          className={styles.shortcut}
          aria-label={action.label}
          onClick={action.run}
        >
          {action.leading}
        </button>
      </Tooltip>
    );
  }
  return (
    <HoverList
      trigger={
        <IconButton
          icon={icon}
          label={action.label}
          size="sm"
          {...(action.run === undefined ? {} : { onClick: action.run })}
          data-tray-launcher={kind}
        />
      }
      sections={[
        { id: kind, heading: action.label, keys, items: action.items ?? [] },
      ]}
      extraContent={action.extra}
      tip={
        keys === null ? (
          action.label
        ) : (
          <Keyed label={action.label} keys={keys} />
        )
      }
    />
  );
}
