import { roleTokens, stateTokens } from "./surface-roles.ts";
import { tokens } from "./tokens.ts";

export const desktopTokens = {
  ...tokens,
  role: roleTokens,
  state: {
    ...stateTokens,
    selectedAccentLayer:
      "color-mix(in srgb, var(--color-ink-background) calc(var(--state-selected-strength) * 100%), transparent)",
  },
  shadow: {
    ...tokens.shadow,
    card: "var(--role-card-elevation, none)",
    raised: "var(--role-raised-elevation)",
    inset: "var(--role-inset-elevation)",
  },
} as const;

export type DesktopTokens = typeof desktopTokens;
