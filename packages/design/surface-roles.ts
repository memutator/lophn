export const SURFACE_ROLES = {
  window: { color: "var(--color-surface-shell)", minimum: 0 },
  chrome: { color: "var(--role-window-color)", minimum: 0 },
  card: { color: "var(--color-surface-base)", minimum: 0 },
  cardHeader: { color: "var(--role-card-color)", minimum: 0.8 },
  inset: { color: "var(--color-surface-subtle)", minimum: 0 },
  field: { color: "var(--color-surface-base)", minimum: 0.85 },
  raised: { color: "var(--color-surface-base)", minimum: 0 },
  chip: { color: "var(--color-surface-muted)", minimum: 0 },
  segment: { color: "var(--color-surface-muted)", minimum: 0 },
  floating: { color: "var(--floating-surface)", minimum: 0.85 },
  panel: {
    color: "rgb(from var(--floating-surface) r g b / 1)",
    minimum: 0.95,
  },
} as const;

export const STATE_STRENGTHS = {
  hover: 0.07,
  pressed: 0.13,
  selected: 0.1,
  disabled: 0.05,
} as const;

export const roleName = (key: keyof typeof SURFACE_ROLES): SurfaceRole =>
  key === "cardHeader" ? "card-header" : key;

export type SurfaceRole =
  | Exclude<keyof typeof SURFACE_ROLES, "cardHeader">
  | "card-header";
export type SurfaceState = keyof typeof STATE_STRENGTHS;

function roleToken(key: keyof typeof SURFACE_ROLES) {
  const prefix = `--role-${roleName(key)}`;
  const { minimum, color } = SURFACE_ROLES[key];
  const source = `var(${prefix}-color)`;
  const opacity = `var(${prefix}-opacity)`;
  return {
    color,
    opacity:
      key === "chrome"
        ? "0"
        : key === "cardHeader"
          ? "var(--role-card-opacity)"
          : "1",
    paint:
      minimum > 0
        ? `rgb(from ${source} r g b / max(alpha * ${opacity}, ${minimum}))`
        : `color-mix(in srgb, ${source} calc(${opacity} * 100%), transparent)`,
    background: `var(${prefix}-texture), var(${prefix}-fill) var(${prefix}-paint)`,
    backdrop: key === "cardHeader" ? "var(--role-card-backdrop)" : "none",
    fill: key === "cardHeader" ? "var(--role-card-fill)" : "none",
    texture: key === "cardHeader" ? "var(--role-card-texture)" : "none",
    blend: key === "cardHeader" ? "var(--role-card-blend)" : "normal",
    border: "initial",
    elevation:
      key === "floating"
        ? "var(--shadow-popover)"
        : key === "panel"
          ? "var(--shadow-dialog)"
          : "initial",
  };
}

export const surfaceRoleKeys = Object.keys(
  SURFACE_ROLES,
) as (keyof typeof SURFACE_ROLES)[];

export const roleTokens = {
  ...(Object.fromEntries(
    surfaceRoleKeys.map((key) => [key, roleToken(key)]),
  ) as {
    readonly [K in keyof typeof SURFACE_ROLES]: ReturnType<typeof roleToken>;
  }),
  segmentThumbColor: "var(--color-surface-base)",
  segmentThumb:
    "color-mix(in srgb, var(--role-segment-thumb-color) calc(var(--role-segment-opacity) * 100%), transparent)",
};

const stateKeys = Object.keys(STATE_STRENGTHS) as SurfaceState[];

export const stateTokens = Object.fromEntries(
  stateKeys.map((state) => [
    state,
    {
      strength: STATE_STRENGTHS[state],
      layer: `color-mix(in srgb, var(--color-text-primary) calc(var(--state-${state}-strength) * 100%), transparent)`,
    },
  ]),
) as {
  readonly [K in SurfaceState]: {
    readonly strength: number;
    readonly layer: string;
  };
};

export function reducedTransparencyCss(): string[] {
  return [
    "@media (prefers-reduced-transparency: reduce) {",
    "  :root {",
    ...surfaceRoleKeys
      .map(roleName)
      .flatMap((role) => [
        `    --role-${role}-paint: ${role === "chrome" ? "transparent" : `rgb(from var(--role-${role}-color) r g b / 1)`};`,
        `    --role-${role}-backdrop: none !important;`,
      ]),
    "    --role-segment-thumb: rgb(from var(--role-segment-thumb-color) r g b / 1);",
    "  }",
    "}",
  ];
}
