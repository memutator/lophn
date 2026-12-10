import { mascot } from "./mascot.ts";
import declaration from "./plugin.json";
import portrait from "./portrait.webp";

type BackgroundProps = {
  session: object | null;
  settings: Record<string, unknown>;
};

type ProfileProps = {
  agent: { name: string };
  settings: Record<string, unknown>;
  part?: "avatar";
};

const { name, accent, glow, face } = mascot;
const defaultProfileSize = Number(
  declaration.contributes.find(({ id }) => id === "profile-size")?.default,
);

export function MascotBackground({ session, settings }: BackgroundProps) {
  const setting = settings["background-opacity"];
  const strength =
    typeof setting === "number" && Number.isFinite(setting)
      ? Math.max(0, Math.min(42, setting)) / 100
      : 0.18;
  if (strength === 0) return null;
  const opacity = session === null ? Math.min(0.55, strength * 1.55) : strength;
  const vignette =
    "linear-gradient(to top, transparent 2%, #000 24%, #000 85%, transparent 100%)";

  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        userSelect: "none",
        containerType: "size",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: Math.min(0.78, opacity * 2.5),
          background: `radial-gradient(ellipse at 94% 62%, ${accent}38, transparent 48%), radial-gradient(ellipse at 100% 86%, ${glow}32, transparent 39%)`,
        }}
      />
      <img
        src={portrait}
        alt=""
        draggable={false}
        style={{
          position: "absolute",
          display: "block",
          right: "clamp(4px, 2cqw, 26px)",
          bottom: "clamp(32px, 7cqh, 82px)",
          width: "min(43cqw, 51cqh, 490px)",
          height: "auto",
          maxWidth: "none",
          opacity,
          maskImage: vignette,
          filter: `drop-shadow(0 7px 22px ${accent}50)`,
        }}
      />
    </div>
  );
}

const avatarStyle = {
  display: "inline-block",
  flexShrink: 0,
  boxSizing: "border-box",
  border: `1px solid ${accent}9c`,
  backgroundColor: `${accent}20`,
  backgroundImage: `url("${portrait}")`,
  backgroundRepeat: "no-repeat",
  backgroundSize: "205% auto",
  backgroundPosition: face,
} as const;

export function MascotProfile({ agent, settings, part }: ProfileProps) {
  const preferredSize = settings["profile-size"];
  const size =
    typeof preferredSize === "number" ? preferredSize : defaultProfileSize;
  const avatar = (
    <span
      aria-hidden="true"
      style={{
        ...avatarStyle,
        width: size,
        height: size,
        borderRadius: Math.round((size * 9) / 28),
      }}
    />
  );
  if (part === "avatar") return avatar;
  return (
    <span
      title={`${name} · 비공식 팬아트`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        minWidth: 0,
        maxWidth: "100%",
      }}
    >
      {avatar}
      <span
        style={{
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontWeight: 600,
        }}
      >
        {agent.name}
      </span>
    </span>
  );
}
