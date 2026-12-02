import { roleTokens, stateTokens } from "./surface-roles.ts";
import { tokens } from "./tokens.ts";

export const desktopTokens = {
  ...tokens,
  surface: {
    ...tokens.surface,
    opacity: "var(--role-card-opacity)",
    backdrop: "var(--role-card-backdrop)",
    card: "var(--role-card-paint)",
    cardFill: "var(--role-card-fill)",
    floating: "var(--role-floating-paint)",
    floatingBackdrop: "var(--role-floating-backdrop)",
  },
  role: roleTokens,
  state: stateTokens,
  shadow: {
    ...tokens.shadow,
    card: "var(--role-card-elevation, none)",
    raised: "var(--role-raised-elevation)",
    inset: "var(--role-inset-elevation)",
  },
  theme: {
    ...tokens.theme,
    texture: {
      window: "var(--role-window-texture)",
      card: "var(--role-card-texture)",
      blend: "var(--role-card-blend)",
    },
    border: {
      card: { color: "var(--role-card-border)" },
      raised: { color: "var(--role-raised-border)" },
      floating: { color: "var(--role-floating-border)" },
      inset: { color: "var(--role-inset-border)" },
    },
  },
} as const;

export type DesktopTokens = typeof desktopTokens;
